import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddResumeFiles1798554093274 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'AddResumeFiles1798554093274';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "resume_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "student_profile_id" uuid NOT NULL, "file_name" character varying(120) NOT NULL, "mime_type" character varying(50) NOT NULL, "size" integer NOT NULL, "data" bytea NOT NULL, "uploaded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_13efc66cdf3bf89fffdc27a8502" PRIMARY KEY ("id"))`);
    await queryRunner.query(`ALTER TABLE "applications" ADD CONSTRAINT "UQ_1796bfdd3d2251d3aae912fa042" UNIQUE ("resume_file_id")`);
    await queryRunner.query(`ALTER TABLE "resume_files" ADD CONSTRAINT "FK_21b02f6ba6d25a77a767098a627" FOREIGN KEY ("student_profile_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "applications" ADD CONSTRAINT "FK_1796bfdd3d2251d3aae912fa042" FOREIGN KEY ("resume_file_id") REFERENCES "resume_files"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "applications" DROP CONSTRAINT "FK_1796bfdd3d2251d3aae912fa042"`);
    await queryRunner.query(`ALTER TABLE "resume_files" DROP CONSTRAINT "FK_21b02f6ba6d25a77a767098a627"`);
    await queryRunner.query(`ALTER TABLE "applications" DROP CONSTRAINT "UQ_1796bfdd3d2251d3aae912fa042"`);
    await queryRunner.query(`DROP TABLE "resume_files"`);
  }
}
