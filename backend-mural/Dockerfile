# Estágio 1: Build do binário estático em Go
FROM golang:1.23-alpine AS builder

WORKDIR /app

RUN apk add --no-cache ca-certificates git

COPY go.mod ./
COPY *.go ./

RUN go mod tidy && \
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /mural-server .

# Estágio 2: Imagem final mínima e segura (scratch)
FROM scratch

COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /mural-server /mural-server

ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["/mural-server"]
