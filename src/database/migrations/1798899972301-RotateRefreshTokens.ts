import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RotateRefreshTokens1798899972301 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'RotateRefreshTokens1798899972301';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sessions" ADD "token_id" uuid`);
    await queryRunner.query(`ALTER TABLE "sessions" ADD "previous_token_id" uuid`);
    await queryRunner.query(`ALTER TABLE "sessions" ADD "rotated_at" TIMESTAMP WITH TIME ZONE`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "sessions" DROP COLUMN "rotated_at"`);
    await queryRunner.query(`ALTER TABLE "sessions" DROP COLUMN "previous_token_id"`);
    await queryRunner.query(`ALTER TABLE "sessions" DROP COLUMN "token_id"`);
  }
}
