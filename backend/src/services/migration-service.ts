// ============================================
// MIGRATION SERVICE
// ============================================
// Handles database migrations including FTS5 setup

import { getPrismaClient } from '../lib/database.js';

export class MigrationService {
  private prisma = getPrismaClient();

  /**
   * Run all necessary migrations
   */
  async runMigrations(): Promise<void> {
    console.log('🔄 Running database migrations...');

    try {
      await this.setupFTS5();
      await this.addChannelImageColumns();
      await this.addMissingInfoStatusColumns();
      await this.setupTranscriptSearch();
      console.log('✅ All migrations completed successfully');
    } catch (error) {
      console.error('❌ Migration failed:', error);
      throw error;
    }
  }

  /**
   * Set up FTS5 virtual tables for search
   */
  async setupFTS5(): Promise<void> {
    console.log('🔍 Setting up FTS5 search tables...');

    // Check if FTS5 tables already exist
    const existingVideosFts = await this.checkTableExists('videos_fts');
    const existingChannelsFts = await this.checkTableExists('channels_fts');

    if (existingVideosFts && existingChannelsFts) {
      console.log('📝 FTS5 tables already exist, skipping creation');
      return;
    }

    // Create FTS5 virtual table for videos
    await this.prisma.$executeRawUnsafe(`
      CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
        video_id,
        title,
        uploader,
        description,
        content='video',
        content_rowid='rowid'
      )
    `);

    // Create FTS5 virtual table for channels
    await this.prisma.$executeRawUnsafe(`
      CREATE VIRTUAL TABLE IF NOT EXISTS channels_fts USING fts5(
        uploader_id,
        name,
        content='channel',
        content_rowid='rowid'
      )
    `);

    // Populate videos_fts with existing data
    console.log('📚 Populating videos FTS5 table...');
    await this.prisma.$executeRawUnsafe(`
      INSERT INTO videos_fts(rowid, video_id, title, uploader, description)
      SELECT rowid, video_id, title, COALESCE(uploader, ''), COALESCE(description, '')
      FROM video 
      WHERE missing_on_disk = false
    `);

    // Populate channels_fts with existing data
    console.log('👥 Populating channels FTS5 table...');
    await this.prisma.$executeRawUnsafe(`
      INSERT INTO channels_fts(rowid, uploader_id, name)
      SELECT rowid, uploader_id, name
      FROM channel
    `);

    console.log('✅ FTS5 setup completed');
  }

  /**
   * Full-text index over transcript_line, kept in step by triggers so code only
   * ever writes the plain table.
   */
  async setupTranscriptSearch(): Promise<void> {
    // Checked piece by piece, so a half-finished setup is completed rather than skipped.
    const [{ count }] = await this.prisma.$queryRawUnsafe<[{ count: number | bigint }]>(
      `SELECT COUNT(*) AS count FROM sqlite_master WHERE name IN ('transcript_fts', 'transcript_line_ai', 'transcript_line_ad')`,
    );
    if (Number(count) === 3) return;
    const statements = [
      `CREATE VIRTUAL TABLE IF NOT EXISTS transcript_fts USING fts5(text, content='transcript_line', content_rowid='id', tokenize='unicode61 remove_diacritics 2')`,
      `CREATE TRIGGER IF NOT EXISTS transcript_line_ai AFTER INSERT ON transcript_line BEGIN
         INSERT INTO transcript_fts(rowid, text) VALUES (new.id, new.text); END`,
      `CREATE TRIGGER IF NOT EXISTS transcript_line_ad AFTER DELETE ON transcript_line BEGIN
         INSERT INTO transcript_fts(transcript_fts, rowid, text) VALUES ('delete', old.id, old.text); END`,
      `INSERT INTO transcript_fts(transcript_fts) VALUES ('rebuild')`,
    ];
    for (const sql of statements) await this.prisma.$executeRawUnsafe(sql);
    console.log('✅ Transcript search index ready');
  }

  /**
   * Add avatar_path and banner_path columns to the channel table if they don't exist.
   *
   * These are additive nullable columns used by the active channel-image
   * downloader. Docker production applies the Prisma migration first, but this
   * startup safety-net keeps older local/dev SQLite databases working too.
   */
  async addChannelImageColumns(): Promise<void> {
    const hasAvatarPath = await this.checkColumnExists('channel', 'avatar_path');
    const hasBannerPath = await this.checkColumnExists('channel', 'banner_path');

    if (hasAvatarPath && hasBannerPath) {
      console.log('📝 channel image columns already exist, skipping');
      return;
    }

    if (!hasAvatarPath) {
      console.log('➕ Adding avatar_path column to channel table...');
      await this.prisma.$executeRawUnsafe(
        `ALTER TABLE "channel" ADD COLUMN "avatar_path" TEXT`
      );
    }

    if (!hasBannerPath) {
      console.log('➕ Adding banner_path column to channel table...');
      await this.prisma.$executeRawUnsafe(
        `ALTER TABLE "channel" ADD COLUMN "banner_path" TEXT`
      );
    }

    console.log('✅ channel image columns added');
  }

  /**
   * Ensure gone_from_youtube / details_status / art_status exist on older local SQLite DBs.
   */
  async addMissingInfoStatusColumns(): Promise<void> {
    const adds: Array<[string, string, string]> = [
      ['video', 'gone_from_youtube', 'BOOLEAN NOT NULL DEFAULT false'],
      ['video', 'details_status', 'TEXT'],
      ['channel', 'gone_from_youtube', 'BOOLEAN NOT NULL DEFAULT false'],
      ['channel', 'art_status', 'TEXT'],
    ];
    for (const [table, column, def] of adds) {
      if (!(await this.checkColumnExists(table, column))) {
        await this.prisma.$executeRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${def}`);
      }
    }
  }

  /**
   * Check if a column exists in a table (SQLite PRAGMA)
   */
  private async checkColumnExists(tableName: string, columnName: string): Promise<boolean> {
    const columns = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(
      `PRAGMA table_info(${tableName})`
    );
    return columns.some((col) => col.name === columnName);
  }

  /**
   * Check if a table exists in the database
   */
  private async checkTableExists(tableName: string): Promise<boolean> {
    try {
      const result = await this.prisma.$queryRawUnsafe<[{ count: number }]>(`
        SELECT COUNT(*) as count 
        FROM sqlite_master 
        WHERE type='table' AND name=?
      `, tableName);
      
      const count = result[0]?.count || 0;
      return (typeof count === 'bigint' ? Number(count) : count) > 0;
    } catch {
      return false;
    }
  }

  /**
   * Rebuild FTS5 tables (useful for data corruption recovery)
   */
  async rebuildFTS5(): Promise<void> {
    console.log('🔄 Rebuilding FTS5 tables...');
    
    // Drop existing tables
    await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS videos_fts`);
    await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS channels_fts`);
    
    // Recreate them
    await this.setupFTS5();
    
    console.log('✅ FTS5 rebuild completed');
  }

  /**
   * Sync FTS5 tables with current data (useful after bulk operations)
   */
  async syncFTS5(): Promise<void> {
    console.log('🔄 Syncing FTS5 tables with current data...');

    // Clear existing FTS5 data
    await this.prisma.$executeRawUnsafe(`DELETE FROM videos_fts`);
    await this.prisma.$executeRawUnsafe(`DELETE FROM channels_fts`);

    // Repopulate
    await this.prisma.$executeRawUnsafe(`
      INSERT INTO videos_fts(rowid, video_id, title, uploader, description)
      SELECT rowid, video_id, title, COALESCE(uploader, ''), COALESCE(description, '')
      FROM video 
      WHERE missing_on_disk = false
    `);

    await this.prisma.$executeRawUnsafe(`
      INSERT INTO channels_fts(rowid, uploader_id, name)
      SELECT rowid, uploader_id, name
      FROM channel
    `);

    console.log('✅ FTS5 sync completed');
  }
}
