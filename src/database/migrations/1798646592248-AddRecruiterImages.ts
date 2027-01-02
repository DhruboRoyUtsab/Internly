import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRecruiterImages1798646592248 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'AddRecruiterImages1798646592248';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "recruiter_images" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "recruiter_profile_id" uuid NOT NULL, "mime_type" character varying(50) NOT NULL, "size" integer NOT NULL, "data" bytea NOT NULL, "uploaded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_30529476a349743687f3acd6b7" UNIQUE ("recruiter_profile_id"), CONSTRAINT "PK_0ff6e5f0ae8e33037cd8e1cedae" PRIMARY KEY ("id"))`);
    await queryRunner.query(`ALTER TABLE "recruiter_images" ADD CONSTRAINT "FK_30529476a349743687f3acd6b7b" FOREIGN KEY ("recruiter_profile_id") REFERENCES "recruiter_profile"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "recruiter_images" DROP CONSTRAINT "FK_30529476a349743687f3acd6b7b"`);
    await queryRunner.query(`DROP TABLE "recruiter_images"`);
  }
}
