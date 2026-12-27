# ---------- build ----------
FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=1 go build -trimpath -ldflags="-s -w" -o /out/server .

# ---------- run ----------
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --create-home --uid 10001 app \
 && mkdir -p /app /data && chown app:app /data
WORKDIR /app
COPY --from=build /out/server /app/server
COPY static /app/static
COPY db/schema.sql /app/db/schema.sql
COPY docker/docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

VOLUME /data
USER app
EXPOSE 8080
ENTRYPOINT ["/app/docker-entrypoint.sh"]