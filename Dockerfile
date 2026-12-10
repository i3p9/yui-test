# ============================================
# Build Stage 1: Frontend
# ============================================
FROM node:24-alpine AS frontend-builder

WORKDIR /app/frontend

# Copy frontend package files
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./

# Install pnpm and dependencies
RUN corepack enable && corepack prepare pnpm@10.15.1 --activate
RUN pnpm install --frozen-lockfile

# Copy frontend source
COPY frontend/ ./

# Build frontend
RUN pnpm build

# ============================================
# Build Stage 2: Backend
# ============================================
FROM node:24-alpine AS backend-builder

WORKDIR /app/backend

# Copy backend package files
COPY backend/package.json backend/pnpm-lock.yaml backend/pnpm-workspace.yaml ./
COPY backend/prisma ./prisma/

# Install pnpm and dependencies
RUN corepack enable && corepack prepare pnpm@10.15.1 --activate
RUN pnpm install --frozen-lockfile

# Generate Prisma Client
RUN pnpm prisma generate

# Copy backend source
COPY backend/ ./

# Build backend
RUN pnpm build

# ============================================
# Build Stage 3: whisper.cpp
# ============================================
# Speech to text for videos without captions. Only the program is built in; the model
# is downloaded into the data folder the first time someone turns transcription on.
# Compiled for the CPU of the machine building the image, which is where it runs.
FROM node:24-alpine AS whisper-builder
RUN apk add --no-cache build-base cmake git
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp /src \
    && cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_OPENMP=OFF \
       -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
    && cmake --build /build --target whisper-cli -j

# ============================================
# Production Stage
# ============================================
FROM node:24-alpine

WORKDIR /app

# Install system dependencies
# - ffmpeg: Required for thumbnail generation from videos
# - yt-dlp: Downloads and metadata. Deliberately unpinned: YouTube changes often, so the
#   image installs the latest release and the entrypoint updates it on start and daily.
#   [default] includes the matching yt-dlp-ejs; Node is used as its JS runtime.
#   [curl-cffi] lets yt-dlp look like a browser, which YouTube now requires for captions.
# - python3: Required by yt-dlp
RUN apk add --no-cache ffmpeg python3 py3-pip \
    && python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir --upgrade 'yt-dlp[default,curl-cffi]'
ENV PATH="/opt/yt-dlp/bin:${PATH}"
COPY --from=whisper-builder /build/bin/whisper-cli /usr/local/bin/whisper-cli

# Install pnpm
RUN corepack enable && corepack prepare pnpm@10.15.1 --activate

# Copy backend package files
COPY backend/package.json backend/pnpm-lock.yaml backend/pnpm-workspace.yaml ./
COPY backend/prisma ./prisma/

# Install production dependencies only
RUN pnpm install --prod --frozen-lockfile

# Generate Prisma Client in production
RUN pnpm prisma generate

# Copy built backend from builder
COPY --from=backend-builder /app/backend/dist ./dist

# Copy built frontend from builder
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

# Copy entrypoint script
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Everything yui owns (config, database, thumbnails, downloads) lives here
ENV DATA_DIR=/data
RUN mkdir -p /data

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=60s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3001/api/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Run migrations and start application
ENTRYPOINT ["docker-entrypoint.sh"]
