import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAudiobookMetadata1797214255710 implements MigrationInterface {
  name = 'AddAudiobookMetadata1797214255710';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "audiobook_metadata" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "hardcoverId" integer NOT NULL, "title" varchar NOT NULL, "subtitle" varchar, "authors" text NOT NULL, "narrators" text NOT NULL, "coverUrl" varchar, "asin" varchar, "durationSeconds" integer, "seriesName" varchar, "seriesPosition" float, "releaseYear" integer, "chaptarrBookId" integer, "chaptarrAuthorId" integer, "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "mediaId" integer NOT NULL, CONSTRAINT "REL_3c8532f87fe43b8de741d2226a" UNIQUE ("mediaId"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_fced6cab619b8cfc13857c914b" ON "audiobook_metadata" ("hardcoverId") `
    );
    await queryRunner.query(`DROP INDEX "IDX_fced6cab619b8cfc13857c914b"`);
    await queryRunner.query(
      `CREATE TABLE "temporary_audiobook_metadata" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "hardcoverId" integer NOT NULL, "title" varchar NOT NULL, "subtitle" varchar, "authors" text NOT NULL, "narrators" text NOT NULL, "coverUrl" varchar, "asin" varchar, "durationSeconds" integer, "seriesName" varchar, "seriesPosition" float, "releaseYear" integer, "chaptarrBookId" integer, "chaptarrAuthorId" integer, "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "mediaId" integer NOT NULL, CONSTRAINT "REL_3c8532f87fe43b8de741d2226a" UNIQUE ("mediaId"), CONSTRAINT "FK_3c8532f87fe43b8de741d2226ad" FOREIGN KEY ("mediaId") REFERENCES "media" ("id") ON DELETE CASCADE ON UPDATE NO ACTION)`
    );
    await queryRunner.query(
      `INSERT INTO "temporary_audiobook_metadata"("id", "hardcoverId", "title", "subtitle", "authors", "narrators", "coverUrl", "asin", "durationSeconds", "seriesName", "seriesPosition", "releaseYear", "chaptarrBookId", "chaptarrAuthorId", "updatedAt", "mediaId") SELECT "id", "hardcoverId", "title", "subtitle", "authors", "narrators", "coverUrl", "asin", "durationSeconds", "seriesName", "seriesPosition", "releaseYear", "chaptarrBookId", "chaptarrAuthorId", "updatedAt", "mediaId" FROM "audiobook_metadata"`
    );
    await queryRunner.query(`DROP TABLE "audiobook_metadata"`);
    await queryRunner.query(
      `ALTER TABLE "temporary_audiobook_metadata" RENAME TO "audiobook_metadata"`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_fced6cab619b8cfc13857c914b" ON "audiobook_metadata" ("hardcoverId") `
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_fced6cab619b8cfc13857c914b"`);
    await queryRunner.query(
      `ALTER TABLE "audiobook_metadata" RENAME TO "temporary_audiobook_metadata"`
    );
    await queryRunner.query(
      `CREATE TABLE "audiobook_metadata" ("id" integer PRIMARY KEY AUTOINCREMENT NOT NULL, "hardcoverId" integer NOT NULL, "title" varchar NOT NULL, "subtitle" varchar, "authors" text NOT NULL, "narrators" text NOT NULL, "coverUrl" varchar, "asin" varchar, "durationSeconds" integer, "seriesName" varchar, "seriesPosition" float, "releaseYear" integer, "chaptarrBookId" integer, "chaptarrAuthorId" integer, "updatedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP), "mediaId" integer NOT NULL, CONSTRAINT "REL_3c8532f87fe43b8de741d2226a" UNIQUE ("mediaId"))`
    );
    await queryRunner.query(
      `INSERT INTO "audiobook_metadata"("id", "hardcoverId", "title", "subtitle", "authors", "narrators", "coverUrl", "asin", "durationSeconds", "seriesName", "seriesPosition", "releaseYear", "chaptarrBookId", "chaptarrAuthorId", "updatedAt", "mediaId") SELECT "id", "hardcoverId", "title", "subtitle", "authors", "narrators", "coverUrl", "asin", "durationSeconds", "seriesName", "seriesPosition", "releaseYear", "chaptarrBookId", "chaptarrAuthorId", "updatedAt", "mediaId" FROM "temporary_audiobook_metadata"`
    );
    await queryRunner.query(`DROP TABLE "temporary_audiobook_metadata"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_fced6cab619b8cfc13857c914b" ON "audiobook_metadata" ("hardcoverId") `
    );
    await queryRunner.query(`DROP INDEX "IDX_fced6cab619b8cfc13857c914b"`);
    await queryRunner.query(`DROP TABLE "audiobook_metadata"`);
  }
}
