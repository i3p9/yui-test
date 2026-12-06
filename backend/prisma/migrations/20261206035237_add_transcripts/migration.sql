-- CreateTable
CREATE TABLE "transcript" (
    "video_id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "language" TEXT,
    "path" TEXT NOT NULL,
    "file_size" INTEGER,
    "indexed_at" TEXT NOT NULL,
    CONSTRAINT "transcript_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "video" ("video_id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "transcript_line" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "video_id" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    CONSTRAINT "transcript_line_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "transcript" ("video_id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "transcript_line_video_id_idx" ON "transcript_line"("video_id");
