# 🐳 Docker Deployment Guide

This guide explains how to deploy YUI using Docker on a new machine.

## 📋 Prerequisites

- Docker installed
- Docker Compose installed
- Your video library accessible on the host machine

## 🚀 Quick Start

### 1. Clone the Repository

```bash
git clone <your-repo-url>
cd yui
```

### 2. Configure Your Library Paths

Edit `docker-compose.yml` and update the volume mounts to point to your actual video libraries:

```yaml
volumes:
  # Map your video library to /media in the container
  - /path/to/your/videos:/media       # writable download destination
  # Use :ro instead for a scan-only library

  # For multiple libraries, add more volumes:
  # - /path/to/liked/videos:/media/liked:ro
```

Download destinations must be existing, writable directories. Keep read-only mounts
for libraries used only for scanning/browsing. The Compose service uses `init: true`
and a 30-second stop grace period so download/postprocessing children can stop cleanly.
Downloader state persists under `./config/.downloads` alongside configuration; back it
up with SQLite. Do not run a separate cron downloader against the same destinations.

See [Downloads setup and cutover](docs/feature/downloader/README.md).

### 3. Configure the Application

Edit `config/config.json` to match your mounted paths:

```json
{
  "libraries": [
    {
      "path": "/media/channels",
      "name": "Main Archive",
      "mediaType": "channel_archive",
      "skip": false
    }
  ]
}
```

**Note**: Use the paths as they appear **inside** the container (e.g., `/media/channels`), not the host paths.

### 4. Build and Start

```bash
# Build the Docker image
docker-compose build

# Start the container
docker-compose up -d

# View logs
docker-compose logs -f
```

Docker builds use pnpm **10.15.1**, matching both package manifests. Keep that
version aligned across the manifests and all three Docker stages when upgrading.
Each application's `pnpm-workspace.yaml` explicitly permits its required install
scripts. These files are copied before dependency installation, including in the
production stage. See [pnpm's build-script settings](https://pnpm.io/10.x/settings#onlybuiltdependencies).

### 5. Access the Application

Open your browser and navigate to:
```
http://localhost:3001
```

## 📁 Directory Structure

The Docker setup creates these directories on your host:

```
yui/
├── config/           # Application configuration (editable)
│   └── config.json
├── data/            # SQLite database (auto-created)
│   └── yui.db
├── thumbnails/      # Generated thumbnails (auto-created)
│   └── {videoId}/
│       ├── thumb_small.jpg
│       └── thumb_large.jpg
└── metadata/        # Fetched metadata (auto-created)
    └── {videoId}/
        ├── info.json
        └── {videoId}.webp
```

## 🔄 Database Migrations

**Good news**: Migrations run automatically on container startup!

The `docker-entrypoint.sh` script:
1. ✅ Runs `prisma migrate deploy` to apply any pending migrations
2. ✅ Regenerates Prisma Client if needed
3. ✅ Starts the application

### On a Fresh Install

When you start the container for the first time:
- All migrations in `backend/prisma/migrations/` run in order
- Database is created at `/data/yui.db` (persisted on host)
- Ready to use!

### After Pulling New Code

```bash
# Pull latest changes (includes new migration files)
git pull

# Rebuild and restart container
docker-compose down
docker-compose build
docker-compose up -d

# Migrations run automatically on startup
docker-compose logs -f
```

You'll see output like:
```
🔄 Running database migrations...
Applying migration `20251112030128_init`
Applying migration `20251119224043_add_thumbnail_tracking`
✓ Database migrations complete
🚀 Starting application...
```

## 🖼️ Thumbnail Generation

The Docker image includes **ffmpeg** for thumbnail generation.

On startup, the entrypoint script checks:
```
✓ ffmpeg available (ffmpeg version 6.0)
```

Thumbnails are generated automatically during scans:
- **From original images**: Resizes existing `.webp`, `.jpg`, `.png` files
- **From video frames**: Extracts frames using ffmpeg if no thumbnail exists

## 📊 Metadata Fetching

The Docker image uses Node 24, ffmpeg, and a Python virtual environment with the
**latest yt-dlp** (with its matching yt-dlp-ejs) for downloads and metadata. It is not
pinned: the container updates yt-dlp on every start and once a day while running, because
YouTube breaks older versions often. An update failure (e.g. no network) keeps the
installed version. Node is the JS runtime. Check Downloads → Tools for the current version.

On startup, the entrypoint script checks:
```
✓ yt-dlp available (2024.11.04)
```

Metadata fetching can be triggered:
- **Manually**: On the Manage page, click **Fetch** next to "Video details"
- **During scans**: Enable `fetchMetadata: true` in config.json

What gets fetched:
- **info.json**: Complete video metadata (title, uploader, description, etc.)
- **Thumbnails**: Original YouTube thumbnails (if missing or extracted via ffmpeg)

Fetched metadata is saved to `./metadata/{videoId}/` for easy access and portability.

## ⚙️ Configuration

### Environment Variables

You can customize these in `docker-compose.yml`:

```yaml
environment:
  - NODE_ENV=production
  - CONFIG_PATH=/config/config.json         # Path to config file
  - DATABASE_URL=file:/data/yui.db          # Database location
  - NODE_OPTIONS=--max-old-space-size=4096  # Increase memory for large libraries
```

### Config File Options

Edit `config/config.json`:

```json
{
  "libraries": [
    {
      "path": "/media/channels",      // Path inside container
      "name": "Main Archive",         // Display name
      "mediaType": "channel_archive", // or "liked_videos"
      "skip": false                   // Set true to skip scanning
    }
  ],
  "thumbnailDir": "/app/.thumbnails", // Where to store generated thumbnails
  "metadataDir": "/app/.metadata",    // Where to store fetched metadata
  "databaseUrl": "file:/data/yui.db", // Database path (matches volume)
  "scanOptions": {
    "parallelism": 4,                 // Concurrent file scans
    "followSymlinks": false,          // Follow symbolic links?
    "generateThumbnails": true,       // Auto-generate thumbnails?
    "thumbnailConcurrency": 2,        // Concurrent ffmpeg processes
    "fetchMetadata": false,           // Auto-fetch missing metadata?
    "metadataConcurrency": 2          // Concurrent yt-dlp processes
  }
}
```

## 🔧 Troubleshooting

### Check Container Logs

```bash
docker-compose logs -f
```

### Migration Failed?

If migrations fail on startup:

```bash
# Check migration logs
docker-compose logs yui | grep -A 10 "migration"

# Try manual migration
docker-compose exec yui pnpm prisma migrate deploy
```

### Database Issues

Reset the database (⚠️ **deletes all data**):

```bash
docker-compose down
rm -rf data/yui.db
docker-compose up -d
```

### Thumbnail Generation Not Working?

Check if ffmpeg is available:

```bash
docker-compose exec yui ffmpeg -version
```

### Metadata Fetching Not Working?

Check if yt-dlp is available:

```bash
docker-compose exec yui yt-dlp --version
```

Test metadata fetching manually:

```bash
docker-compose exec yui yt-dlp --write-info-json --skip-download "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

### Permission Issues

Ensure Docker has read access to your video library:

```bash
# On Linux, you may need to set permissions
chmod -R 755 /path/to/your/videos

# Or run container as specific user
docker-compose run --user $(id -u):$(id -g) yui
```

## 🔄 Updates and Maintenance

### Update to Latest Version

```bash
# Pull latest code
git pull

# Rebuild image
docker-compose build

# Restart with new image
docker-compose down
docker-compose up -d
```

### Backup Your Data

```bash
# Backup database
cp data/yui.db data/yui.db.backup

# Backup config
cp config/config.json config/config.json.backup

# Optional: Backup thumbnails (can be regenerated)
tar -czf thumbnails-backup.tar.gz thumbnails/

# Optional: Backup fetched metadata (can be re-fetched from YouTube)
tar -czf metadata-backup.tar.gz metadata/
```

### View Resource Usage

```bash
# Container stats
docker stats yui

# Disk usage
docker system df
```

## 🎯 Production Recommendations

### 1. Use Named Volumes (Optional)

For better portability:

```yaml
volumes:
  - yui-data:/data
  - yui-thumbnails:/app/.thumbnails
  - yui-config:/config

volumes:
  yui-data:
  yui-thumbnails:
  yui-config:
```

### 2. Set Resource Limits

```yaml
deploy:
  resources:
    limits:
      cpus: '2.0'
      memory: 4G
    reservations:
      cpus: '1.0'
      memory: 2G
```

### 3. Use Reverse Proxy

For HTTPS and domain access:

```nginx
# nginx.conf
server {
    listen 443 ssl;
    server_name yui.example.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### 4. Schedule Automatic Scans

Use cron to trigger scans:

```bash
# crontab -e
0 2 * * * docker-compose exec -T yui curl -X POST http://localhost:3001/api/scan
```

## 📚 Additional Resources

- [Prisma Migrations Guide](https://www.prisma.io/docs/guides/migrate)
- [Docker Compose Reference](https://docs.docker.com/compose/)
- [FFmpeg Documentation](https://ffmpeg.org/documentation.html)
- [yt-dlp Documentation](https://github.com/yt-dlp/yt-dlp#readme)

## 🆘 Getting Help

If you encounter issues:

1. Check logs: `docker-compose logs -f`
2. Verify config: `cat config/config.json`
3. Test health: `curl http://localhost:3001/api/health`
4. Check migrations: `docker-compose exec yui pnpm prisma migrate status`

Happy archiving! 🎬
