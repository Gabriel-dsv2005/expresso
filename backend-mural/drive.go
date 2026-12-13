package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"google.golang.org/api/drive/v3"
	"google.golang.org/api/googleapi"
	"google.golang.org/api/option"
)

const (
	muralFileName      = "mural.json"
	statusPending      = "PENDING"
	statusActive       = "ACTIVE"
	pendingReservation = 15 * time.Minute
)

var (
	ErrCollision       = errors.New("as coordenadas selecionadas colidem com outro sticker")
	ErrStickerNotFound = errors.New("sticker não encontrado no mural")
)

type Sticker struct {
	ID        string    `json:"id"`
	X         int       `json:"x"`
	Y         int       `json:"y"`
	W         int       `json:"w"`
	H         int       `json:"h"`
	ImageURL  string    `json:"imageUrl"`
	Link      string    `json:"link"`
	Status    string    `json:"status"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type DriveStore struct {
	service  *drive.Service
	folderID string
	mu       sync.Mutex
}

func NewDriveStore(ctx context.Context, folderID string) (*DriveStore, error) {
	if folderID == "" {
		return nil, errors.New("DRIVE_FOLDER_ID não configurado")
	}

	service, err := drive.NewService(ctx, option.WithScopes(drive.DriveFileScope))
	if err != nil {
		return nil, fmt.Errorf("erro ao inicializar Google Drive API via ADC: %w", err)
	}

	store := &DriveStore{
		service:  service,
		folderID: folderID,
	}

	if _, _, err := store.ensureMuralFile(ctx); err != nil {
		return nil, fmt.Errorf("erro ao preparar %s no Drive: %w", muralFileName, err)
	}

	return store, nil
}

func (d *DriveStore) ensureMuralFile(ctx context.Context) (string, []Sticker, error) {
	query := fmt.Sprintf("name = '%s' and '%s' in parents and trashed = false", muralFileName, d.folderID)
	listResp, err := d.service.Files.List().
		Q(query).
		Spaces("drive").
		Fields("files(id, name)").
		PageSize(1).
		SupportsAllDrives(true).
		IncludeItemsFromAllDrives(true).
		Context(ctx).
		Do()
	if err != nil {
		return "", nil, fmt.Errorf("erro ao buscar %s: %w", muralFileName, err)
	}

	if len(listResp.Files) == 0 {
		meta := &drive.File{
			Name:     muralFileName,
			MimeType: "application/json",
			Parents:  []string{d.folderID},
		}
		created, createErr := d.service.Files.Create(meta).
			Media(bytes.NewReader([]byte("[]")), googleapi.ContentType("application/json")).
			SupportsAllDrives(true).
			Fields("id").
			Context(ctx).
			Do()
		if createErr != nil {
			return "", nil, fmt.Errorf("erro ao criar %s inicial: %w", muralFileName, createErr)
		}
		return created.Id, []Sticker{}, nil
	}

	fileID := listResp.Files[0].Id
	resp, err := d.service.Files.Get(fileID).
		SupportsAllDrives(true).
		Context(ctx).
		Download()
	if err != nil {
		return "", nil, fmt.Errorf("erro ao baixar %s: %w", muralFileName, err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", nil, fmt.Errorf("erro ao ler conteúdo de %s: %w", muralFileName, err)
	}

	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return fileID, []Sticker{}, nil
	}

	var stickers []Sticker
	if err := json.Unmarshal(trimmed, &stickers); err != nil {
		return "", nil, fmt.Errorf("erro ao decodificar %s: %w", muralFileName, err)
	}
	if stickers == nil {
		stickers = []Sticker{}
	}

	return fileID, stickers, nil
}

func (d *DriveStore) writeMuralFile(ctx context.Context, fileID string, stickers []Sticker) error {
	if stickers == nil {
		stickers = []Sticker{}
	}

	payload, err := json.MarshalIndent(stickers, "", "  ")
	if err != nil {
		return fmt.Errorf("erro ao serializar %s: %w", muralFileName, err)
	}

	_, err = d.service.Files.Update(fileID, &drive.File{
		MimeType: "application/json",
	}).
		Media(bytes.NewReader(payload), googleapi.ContentType("application/json")).
		SupportsAllDrives(true).
		Context(ctx).
		Do()
	if err != nil {
		return fmt.Errorf("erro ao atualizar %s no Drive: %w", muralFileName, err)
	}

	return nil
}

func (d *DriveStore) uploadStickerPNG(ctx context.Context, stickerID string, pngBytes []byte) (fileID string, imageURL string, err error) {
	meta := &drive.File{
		Name:     fmt.Sprintf("sticker_%s.png", stickerID),
		MimeType: "image/png",
		Parents:  []string{d.folderID},
	}

	uploaded, err := d.service.Files.Create(meta).
		Media(bytes.NewReader(pngBytes), googleapi.ContentType("image/png")).
		SupportsAllDrives(true).
		Fields("id").
		Context(ctx).
		Do()
	if err != nil {
		return "", "", fmt.Errorf("erro ao enviar PNG para o Drive: %w", err)
	}

	perm := &drive.Permission{
		Type: "anyone",
		Role: "reader",
	}
	if _, permErr := d.service.Permissions.Create(uploaded.Id, perm).
		SupportsAllDrives(true).
		Context(ctx).
		Do(); permErr != nil {
		_ = d.deleteFileBestEffort(ctx, uploaded.Id)
		return "", "", fmt.Errorf("erro ao aplicar permissão pública no arquivo %s: %w", uploaded.Id, permErr)
	}

	return uploaded.Id, fmt.Sprintf("https://drive.google.com/uc?export=view&id=%s", uploaded.Id), nil
}

func (d *DriveStore) deleteFileBestEffort(ctx context.Context, fileID string) error {
	if fileID == "" {
		return nil
	}
	return d.service.Files.Delete(fileID).
		SupportsAllDrives(true).
		Context(ctx).
		Do()
}

func (d *DriveStore) ReserveSticker(ctx context.Context, sticker Sticker, pngBytes []byte) (Sticker, string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()

	fileID, stickers, err := d.ensureMuralFile(ctx)
	if err != nil {
		return Sticker{}, "", err
	}

	now := time.Now().UTC()
	activeOrValid := make([]Sticker, 0, len(stickers)+1)
	for _, existing := range stickers {
		if existing.Status == statusActive {
			if rectsOverlap(sticker.X, sticker.Y, sticker.W, sticker.H, existing.X, existing.Y, existing.W, existing.H) {
				return Sticker{}, "", ErrCollision
			}
			activeOrValid = append(activeOrValid, existing)
			continue
		}

		if existing.Status == statusPending && existing.ExpiresAt.After(now) {
			if rectsOverlap(sticker.X, sticker.Y, sticker.W, sticker.H, existing.X, existing.Y, existing.W, existing.H) {
				return Sticker{}, "", ErrCollision
			}
			activeOrValid = append(activeOrValid, existing)
		}
	}

	uploadedFileID, imageURL, err := d.uploadStickerPNG(ctx, sticker.ID, pngBytes)
	if err != nil {
		return Sticker{}, "", err
	}

	sticker.ImageURL = imageURL
	sticker.Status = statusPending
	sticker.ExpiresAt = now.Add(pendingReservation)

	activeOrValid = append(activeOrValid, sticker)
	if err := d.writeMuralFile(ctx, fileID, activeOrValid); err != nil {
		_ = d.deleteFileBestEffort(ctx, uploadedFileID)
		return Sticker{}, "", err
	}

	return sticker, uploadedFileID, nil
}

func (d *DriveStore) CancelReservation(ctx context.Context, stickerID, uploadedFileID string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	fileID, stickers, err := d.ensureMuralFile(ctx)
	if err != nil {
		return err
	}

	filtered := make([]Sticker, 0, len(stickers))
	changed := false
	for _, existing := range stickers {
		if existing.ID == stickerID && existing.Status == statusPending {
			changed = true
			continue
		}
		filtered = append(filtered, existing)
	}

	if changed {
		if err := d.writeMuralFile(ctx, fileID, filtered); err != nil {
			return err
		}
	}

	return d.deleteFileBestEffort(ctx, uploadedFileID)
}

func (d *DriveStore) ActivateSticker(ctx context.Context, stickerID string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	fileID, stickers, err := d.ensureMuralFile(ctx)
	if err != nil {
		return err
	}

	found := false
	for i := range stickers {
		if stickers[i].ID == stickerID {
			if stickers[i].Status == statusActive {
				return nil
			}
			stickers[i].Status = statusActive
			stickers[i].ExpiresAt = time.Time{}
			found = true
			break
		}
	}

	if !found {
		return ErrStickerNotFound
	}

	return d.writeMuralFile(ctx, fileID, stickers)
}

func (d *DriveStore) ListActiveStickers(ctx context.Context) ([]Sticker, error) {
	d.mu.Lock()
	defer d.mu.Unlock()

	_, stickers, err := d.ensureMuralFile(ctx)
	if err != nil {
		return nil, err
	}

	active := make([]Sticker, 0, len(stickers))
	for _, s := range stickers {
		if s.Status == statusActive {
			active = append(active, s)
		}
	}

	return active, nil
}

func rectsOverlap(x1, y1, w1, h1, x2, y2, w2, h2 int) bool {
	return x1 < x2+w2 && x1+w1 > x2 && y1 < y2+h2 && y1+h1 > y2
}
