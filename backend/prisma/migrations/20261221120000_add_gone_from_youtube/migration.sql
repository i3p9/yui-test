ALTER TABLE "video" ADD COLUMN "gone_from_youtube" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "channel" ADD COLUMN "gone_from_youtube" BOOLEAN NOT NULL DEFAULT false;
