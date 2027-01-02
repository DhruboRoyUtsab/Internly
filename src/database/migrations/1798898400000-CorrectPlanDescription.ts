import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD =
  'Unlock premium internship recommendations, application insights, and direct recruiter access.';
const NEW = 'See full internship details and get recommendations that match your skills.';

/** The default plan promised recruiter access, which does not exist. Edited texts stay. */
export class CorrectPlanDescription1798898400000 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'CorrectPlanDescription1798898400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "premium_plans" SET "description" = $1 WHERE "description" = $2`, [NEW, OLD]);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "premium_plans" SET "description" = $1 WHERE "description" = $2`, [OLD, NEW]);
  }
}
