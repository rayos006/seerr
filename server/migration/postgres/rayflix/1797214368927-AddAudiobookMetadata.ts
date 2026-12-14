import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAudiobookMetadata1797214368927 implements MigrationInterface {
  name = 'AddAudiobookMetadata1797214368927';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "audiobook_metadata" ("id" SERIAL NOT NULL, "hardcoverId" integer NOT NULL, "title" character varying NOT NULL, "subtitle" character varying, "authors" text NOT NULL, "narrators" text NOT NULL, "coverUrl" character varying, "asin" character varying, "durationSeconds" integer, "seriesName" character varying, "seriesPosition" double precision, "releaseYear" integer, "chaptarrBookId" integer, "chaptarrAuthorId" integer, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "mediaId" integer NOT NULL, CONSTRAINT "REL_3c8532f87fe43b8de741d2226a" UNIQUE ("mediaId"), CONSTRAINT "PK_6698e160ec16621d29f143c3dc4" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_fced6cab619b8cfc13857c914b" ON "audiobook_metadata" ("hardcoverId") `
    );
    await queryRunner.query(
      `ALTER TABLE "audiobook_metadata" ADD CONSTRAINT "FK_3c8532f87fe43b8de741d2226ad" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "audiobook_metadata" DROP CONSTRAINT "FK_3c8532f87fe43b8de741d2226ad"`
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fced6cab619b8cfc13857c914b"`
    );
    await queryRunner.query(`DROP TABLE "audiobook_metadata"`);
  }
}
