import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddApplicationRemindedAt1798732483605 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'AddApplicationRemindedAt1798732483605';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "applications" ADD "reminded_at" TIMESTAMP WITH TIME ZONE`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "applications" DROP COLUMN "reminded_at"`);
  }
}
