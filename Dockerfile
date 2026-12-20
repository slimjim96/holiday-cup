# Stage 1: Build React + Phaser 3 client bundle
FROM node:22-slim AS client-builder
WORKDIR /app/client
COPY client/package.json client/package-lock.json* ./
RUN npm ci || npm install
COPY client/ ./
RUN npm run build

# Stage 2: Build Rust Axum server (release)
FROM rust:1-slim AS server-builder
WORKDIR /app/server
COPY server/Cargo.toml server/Cargo.lock* ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs && cargo build --release || true
COPY server/src ./src
RUN touch src/main.rs && cargo build --release

# Stage 3: Minimal production runtime
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=server-builder /app/server/target/release/holiday-cup-server /app/holiday-cup-server
COPY --from=client-builder /app/client/dist /app/static

ENV PORT=8080
ENV STATIC_DIR=/app/static
ENV RUST_LOG=holiday_cup_server=info,tower_http=info

EXPOSE 8080
CMD ["/app/holiday-cup-server"]
