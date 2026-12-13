package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/checkout/session"
	"github.com/stripe/stripe-go/v81/webhook"
)

const (
	pricePerBlockCents int64 = 200
	maxCheckoutBody          = 8 << 20 // 8 MB
	maxWebhookBody           = 1 << 20 // 1 MB
	maxPNGBytes              = 5 << 20 // 5 MB
)

type Config struct {
	Port                string
	StripeSecretKey     string
	StripeWebhookSecret string
	DriveFolderID       string
	FrontendURL         string
}

type Server struct {
	cfg   Config
	store *DriveStore
}

type CheckoutRequest struct {
	X           int    `json:"x"`
	Y           int    `json:"y"`
	W           int    `json:"w"`
	H           int    `json:"h"`
	ImageBase64 string `json:"imageBase64"`
	Link        string `json:"link"`
}

type CheckoutResponse struct {
	CheckoutURL string `json:"checkoutUrl"`
}

type ErrorResponse struct {
	Error string `json:"error"`
}

func loadConfig() (Config, error) {
	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8080"
	}

	cfg := Config{
		Port:                port,
		StripeSecretKey:     strings.TrimSpace(os.Getenv("STRIPE_SECRET_KEY")),
		StripeWebhookSecret: strings.TrimSpace(os.Getenv("STRIPE_WEBHOOK_SECRET")),
		DriveFolderID:       strings.TrimSpace(os.Getenv("DRIVE_FOLDER_ID")),
		FrontendURL:         strings.TrimSpace(os.Getenv("FRONTEND_URL")),
	}

	if cfg.StripeSecretKey == "" {
		return Config{}, errors.New("variável STRIPE_SECRET_KEY obrigatória")
	}
	if cfg.StripeWebhookSecret == "" {
		return Config{}, errors.New("variável STRIPE_WEBHOOK_SECRET obrigatória")
	}
	if cfg.DriveFolderID == "" {
		return Config{}, errors.New("variável DRIVE_FOLDER_ID obrigatória")
	}
	if cfg.FrontendURL == "" {
		cfg.FrontendURL = "*"
	}

	return cfg, nil
}

func main() {
	cfg, err := loadConfig()
	if err != nil {
		log.Fatalf("Configuração inválida: %v", err)
	}

	stripe.Key = cfg.StripeSecretKey

	initCtx, cancelInit := context.WithTimeout(context.Background(), 20*time.Second)
	store, err := NewDriveStore(initCtx, cfg.DriveFolderID)
	cancelInit()
	if err != nil {
		log.Fatalf("Falha ao inicializar Google Drive: %v", err)
	}

	srvApp := &Server{
		cfg:   cfg,
		store: store,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/checkout", srvApp.handleCheckout)
	mux.HandleFunc("POST /api/webhook", srvApp.handleWebhook)
	mux.HandleFunc("GET /api/stickers", srvApp.handleListStickers)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srvApp.corsMiddleware(mux),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("Servidor iniciado na porta %s", cfg.Port)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Erro no servidor HTTP: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelShutdown()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Printf("Erro durante shutdown gracioso: %v", err)
	}
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	allowedOrigin := strings.TrimRight(s.cfg.FrontendURL, "/")
	if allowedOrigin == "" {
		allowedOrigin = "*"
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", allowedOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Stripe-Signature")
		if allowedOrigin != "*" {
			w.Header().Set("Vary", "Origin")
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleCheckout(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxCheckoutBody)

	var req CheckoutRequest
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido no corpo da requisição")
		return
	}

	if err := validateCoordinates(req.X, req.Y, req.W, req.H); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	cleanLink, err := validateLink(req.Link)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	pngBytes, err := decodeAndValidatePNG(req.ImageBase64)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	stickerID, err := generateStickerID()
	if err != nil {
		log.Printf("Erro ao gerar ID do sticker: %v", err)
		writeError(w, http.StatusInternalServerError, "erro interno ao gerar identificador")
		return
	}

	blocks := int64(req.W/2) * int64(req.H/2)
	amountCents := blocks * pricePerBlockCents

	candidate := Sticker{
		ID:   stickerID,
		X:    req.X,
		Y:    req.Y,
		W:    req.W,
		H:    req.H,
		Link: cleanLink,
	}

	reserved, uploadedFileID, err := s.store.ReserveSticker(r.Context(), candidate, pngBytes)
	if err != nil {
		if errors.Is(err, ErrCollision) {
			writeError(w, http.StatusConflict, err.Error())
			return
		}
		log.Printf("Erro ao reservar sticker no Drive: %v", err)
		writeError(w, http.StatusInternalServerError, "não foi possível reservar o espaço no mural")
		return
	}

	baseRedirectURL := s.redirectBaseURL()
	successURL := fmt.Sprintf("%s/?pagamento=sucesso&stickerId=%s", baseRedirectURL, url.QueryEscape(reserved.ID))
	cancelURL := fmt.Sprintf("%s/?pagamento=cancelado&stickerId=%s", baseRedirectURL, url.QueryEscape(reserved.ID))

	params := &stripe.CheckoutSessionParams{
		Mode:       stripe.String(string(stripe.CheckoutSessionModePayment)),
		SuccessURL: stripe.String(successURL),
		CancelURL:  stripe.String(cancelURL),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				PriceData: &stripe.CheckoutSessionLineItemPriceDataParams{
					Currency:   stripe.String("brl"),
					UnitAmount: stripe.Int64(amountCents),
					ProductData: &stripe.CheckoutSessionLineItemPriceDataProductDataParams{
						Name: stripe.String(fmt.Sprintf("Sticker no Mural (%dx%d em %d,%d)", reserved.W, reserved.H, reserved.X, reserved.Y)),
						Description: stripe.String(fmt.Sprintf("%d bloco(s) 2x2 no mural interativo", blocks)),
					},
				},
				Quantity: stripe.Int64(1),
			},
		},
		Metadata: map[string]string{
			"stickerId": reserved.ID,
		},
	}

	sess, err := session.New(params)
	if err != nil {
		log.Printf("Erro ao criar Checkout Session no Stripe (sticker %s): %v", reserved.ID, err)
		rollbackCtx, cancelRollback := context.WithTimeout(context.Background(), 15*time.Second)
		_ = s.store.CancelReservation(rollbackCtx, reserved.ID, uploadedFileID)
		cancelRollback()
		writeError(w, http.StatusBadGateway, "erro ao criar sessão de pagamento no Stripe")
		return
	}

	writeJSON(w, http.StatusCreated, CheckoutResponse{CheckoutURL: sess.URL})
}

func (s *Server) handleWebhook(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxWebhookBody)
	payload, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "não foi possível ler o corpo do webhook")
		return
	}

	sigHeader := r.Header.Get("Stripe-Signature")
	event, err := webhook.ConstructEvent(payload, sigHeader, s.cfg.StripeWebhookSecret)
	if err != nil {
		log.Printf("Assinatura de webhook Stripe inválida: %v", err)
		writeError(w, http.StatusBadRequest, "assinatura inválida")
		return
	}

	if event.Type == "checkout.session.completed" {
		var sess stripe.CheckoutSession
		if err := json.Unmarshal(event.Data.Raw, &sess); err != nil {
			log.Printf("Erro ao decodificar CheckoutSession do webhook: %v", err)
			writeError(w, http.StatusBadRequest, "payload de sessão inválido")
			return
		}

		stickerID := strings.TrimSpace(sess.Metadata["stickerId"])
		if stickerID == "" {
			log.Printf("Webhook checkout.session.completed sem stickerId no Metadata (session %s)", sess.ID)
			writeError(w, http.StatusBadRequest, "stickerId ausente nos metadados")
			return
		}

		if err := s.store.ActivateSticker(r.Context(), stickerID); err != nil {
			if errors.Is(err, ErrStickerNotFound) {
				log.Printf("Sticker %s não encontrado ao ativar via webhook", stickerID)
				writeError(w, http.StatusNotFound, "sticker não encontrado")
				return
			}
			log.Printf("Erro ao ativar sticker %s no Drive: %v", stickerID, err)
			writeError(w, http.StatusInternalServerError, "erro ao ativar sticker")
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]bool{"received": true})
}

func (s *Server) handleListStickers(w http.ResponseWriter, r *http.Request) {
	stickers, err := s.store.ListActiveStickers(r.Context())
	if err != nil {
		log.Printf("Erro ao listar stickers ativos: %v", err)
		writeError(w, http.StatusInternalServerError, "erro ao carregar mural")
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=30")
	writeJSON(w, http.StatusOK, stickers)
}

func (s *Server) redirectBaseURL() string {
	trimmed := strings.TrimRight(strings.TrimSpace(s.cfg.FrontendURL), "/")
	if trimmed == "" || trimmed == "*" {
		return "http://localhost:3000"
	}
	return trimmed
}

func validateCoordinates(x, y, w, h int) error {
	if x < 0 || y < 0 || w < 2 || h < 2 {
		return errors.New("dimensões inválidas: exija x >= 0, y >= 0, w >= 2 e h >= 2")
	}
	if x%2 != 0 || y%2 != 0 || w%2 != 0 || h%2 != 0 {
		return errors.New("x, y, w e h devem ser números pares (blocos 2x2)")
	}
	return nil
}

func validateLink(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	parsed, err := url.ParseRequestURI(trimmed)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", errors.New("link inválido: utilize uma URL http:// ou https://")
	}
	return parsed.String(), nil
}

func decodeAndValidatePNG(rawBase64 string) ([]byte, error) {
	cleaned := strings.TrimSpace(rawBase64)
	if cleaned == "" {
		return nil, errors.New("imageBase64 é obrigatório")
	}

	if idx := strings.Index(cleaned, ","); idx != -1 && strings.HasPrefix(cleaned[:idx], "data:") {
		if !strings.Contains(cleaned[:idx], "image/png") {
			return nil, errors.New("a imagem deve estar no formato PNG")
		}
		cleaned = cleaned[idx+1:]
	}

	pngBytes, err := base64.StdEncoding.DecodeString(cleaned)
	if err != nil {
		pngBytes, err = base64.RawStdEncoding.DecodeString(cleaned)
		if err != nil {
			return nil, errors.New("imageBase64 não está codificado em Base64 válido")
		}
	}

	if len(pngBytes) == 0 || len(pngBytes) > maxPNGBytes {
		return nil, errors.New("a imagem PNG deve ter entre 1 byte e 5 MB")
	}

	if _, err := png.DecodeConfig(bytes.NewReader(pngBytes)); err != nil {
		return nil, errors.New("o arquivo enviado não é um PNG válido")
	}

	return pngBytes, nil
}

func generateStickerID() (string, error) {
	buf := make([]byte, 12)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, ErrorResponse{Error: message})
}
