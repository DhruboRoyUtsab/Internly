import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRejectionReason1798815262127 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'AddRejectionReason1798815262127';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "application_status_history" ADD "reason" character varying(30)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "application_status_history" DROP COLUMN "reason"`);
  }
}
