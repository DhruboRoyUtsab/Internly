import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Every statement with the table it belongs to, in the order an empty database needs. */
const statements: [table: string, sql: string][] = [
  ['users', `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "full_name" character varying(100) NOT NULL, "password_hash" character varying(255) NOT NULL DEFAULT '', "role" character varying(20) NOT NULL DEFAULT 'STUDENT', "status" character varying(20) NOT NULL DEFAULT 'ACTIVE', "email_verified" boolean NOT NULL DEFAULT false, "email_verification_token_hash" character varying(128), "email_verification_expires_at" TIMESTAMP WITH TIME ZONE, "password_reset_token_hash" character varying(128), "password_reset_expires_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`],
  ['audit_logs', `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "actor_id" uuid, "actor_email" character varying(255), "actor_role" character varying(50), "action" character varying(100) NOT NULL, "entity_name" character varying(100) NOT NULL, "entity_id" character varying(100), "old_values" jsonb, "new_values" jsonb, "ip_address" character varying(50), "user_agent" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`],
  ['audit_logs', `CREATE INDEX "IDX_177183f29f438c488b5e8510cd" ON "audit_logs" ("actor_id")`],
  ['audit_logs', `CREATE INDEX "IDX_cee5459245f652b75eb2759b4c" ON "audit_logs" ("action")`],
  ['audit_logs', `CREATE INDEX "IDX_4057c4849108f6d6ccb77a4e91" ON "audit_logs" ("entity_name")`],
  ['audit_logs', `CREATE INDEX "IDX_85c204d8e47769ac183b32bf9c" ON "audit_logs" ("entity_id")`],
  ['recruiter_profile', `CREATE TABLE "recruiter_profile" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "recruiterId" character varying NOT NULL, "phone" character varying(30), "ImageURL" character varying(255), "bio" character varying(1000), "user_id" uuid, CONSTRAINT "PK_4f43878d39ae30eda9db8b845a8" PRIMARY KEY ("id"))`],
  ['student_profiles', `CREATE TABLE "student_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "institution" character varying(150), "degree_program" character varying(100), "department" character varying(100), "study_year" integer, "graduation_year" integer, "skills" character varying(500), "interests" character varying(500), "portfolio_url" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_cef016a0d95e26ae7c0f167ec28" UNIQUE ("user_id"), CONSTRAINT "REL_cef016a0d95e26ae7c0f167ec2" UNIQUE ("user_id"), CONSTRAINT "PK_5ed0a32eeaddfe812fb326177d0" PRIMARY KEY ("id"))`],
  ['sessions', `CREATE TABLE "sessions" ("id" uuid NOT NULL, "user_id" uuid NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3238ef96f18b355b671619111bc" PRIMARY KEY ("id"))`],
  ['sessions', `CREATE INDEX "IDX_085d540d9f418cfbdc7bd55bb1" ON "sessions" ("user_id")`],
  ['applications', `CREATE TABLE "applications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "student_profile_id" uuid NOT NULL, "internship_id" uuid NOT NULL, "cover_letter_text" text NOT NULL, "resume_file_id" uuid, "status" character varying(30) NOT NULL DEFAULT 'APPLIED', "applied_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_938c0a27255637bde919591888f" PRIMARY KEY ("id"))`],
  ['applications', `CREATE UNIQUE INDEX "UQ_applications_student_profile_internship" ON "applications" ("student_profile_id", "internship_id")`],
  ['internships', `CREATE TYPE "public"."internships_workmode_enum" AS ENUM('ONSITE', 'REMOTE', 'HYBRID')`],
  ['internships', `CREATE TYPE "public"."internships_status_enum" AS ENUM('ACTIVE', 'INACTIVE')`],
  ['internships', `CREATE TYPE "public"."internships_visibility_enum" AS ENUM('STANDARD', 'PREMIUM_EXCLUSIVE')`],
  ['internships', `CREATE TABLE "internships" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(150) NOT NULL, "companyName" character varying(150) NOT NULL, "description" text NOT NULL, "location" character varying(100), "workMode" "public"."internships_workmode_enum" NOT NULL DEFAULT 'ONSITE', "duration" character varying(50), "stipend" numeric(10,2), "openings" integer NOT NULL DEFAULT '1', "skills" text, "status" "public"."internships_status_enum" NOT NULL DEFAULT 'ACTIVE', "visibility" "public"."internships_visibility_enum" NOT NULL DEFAULT 'STANDARD', "deadline" TIMESTAMP WITH TIME ZONE NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "recruiter_id" uuid, CONSTRAINT "PK_0a44e3c9dde1f2b92a4eb3c529f" PRIMARY KEY ("id"))`],
  ['verification_documents', `CREATE TABLE "verification_documents" ("verification_id" uuid NOT NULL, "file_name" character varying(120) NOT NULL, "mime_type" character varying(50) NOT NULL, "size" integer NOT NULL, "data" bytea NOT NULL, "uploaded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ca4037ada3d684cf38a50f6c49a" PRIMARY KEY ("verification_id"))`],
  ['student_verifications', `CREATE TABLE "student_verifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "status" character varying(20) NOT NULL DEFAULT 'PENDING', "document_url" character varying(255), "admin_note" character varying(255), "reviewed_by" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_f5483d074475d1f964d46bf7d8a" UNIQUE ("user_id"), CONSTRAINT "REL_f5483d074475d1f964d46bf7d8" UNIQUE ("user_id"), CONSTRAINT "PK_ce3e91ace53268d740453ad4574" PRIMARY KEY ("id"))`],
  ['premium_plans', `CREATE TABLE "premium_plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "description" text, "price" numeric(10,2) NOT NULL DEFAULT '4.99', "currency" character varying(10) NOT NULL DEFAULT 'USD', "billing_cycle" character varying(20) NOT NULL DEFAULT 'MONTHLY', "stripe_price_id" character varying(100), "stripe_product_id" character varying(100), "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d6f9002d160a64b766fa3698ed3" PRIMARY KEY ("id"))`],
  ['subscriptions', `CREATE TYPE "public"."subscriptions_status_enum" AS ENUM('INCOMPLETE', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED')`],
  ['subscriptions', `CREATE TABLE "subscriptions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "plan_id" uuid NOT NULL, "status" "public"."subscriptions_status_enum" NOT NULL DEFAULT 'INCOMPLETE', "stripe_subscription_id" character varying(100), "stripe_customer_id" character varying(100), "current_period_start" TIMESTAMP WITH TIME ZONE, "current_period_end" TIMESTAMP WITH TIME ZONE, "cancel_at_period_end" boolean NOT NULL DEFAULT false, "canceled_at" TIMESTAMP WITH TIME ZONE, "ended_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a87248d73155605cf782be9ee5e" PRIMARY KEY ("id"))`],
  ['subscriptions', `CREATE INDEX "IDX_d0a95ef8a28188364c546eb65c" ON "subscriptions" ("user_id")`],
  ['subscriptions', `CREATE UNIQUE INDEX "IDX_3a2d09d943f39912a01831a927" ON "subscriptions" ("stripe_subscription_id")`],
  ['payments', `CREATE TYPE "public"."payments_status_enum" AS ENUM('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED')`],
  ['payments', `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "subscription_id" uuid, "amount" numeric(10,2) NOT NULL, "currency" character varying(10) NOT NULL DEFAULT 'USD', "status" "public"."payments_status_enum" NOT NULL DEFAULT 'PENDING', "stripe_payment_intent_id" character varying(100), "stripe_invoice_id" character varying(100), "stripe_checkout_session_id" character varying(150), "payment_method" character varying(50) NOT NULL DEFAULT 'card', "receipt_url" text, "failure_reason" text, "refunded_amount" numeric(10,2) NOT NULL DEFAULT '0', "refund_reason" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`],
  ['payments', `CREATE INDEX "IDX_427785468fb7d2733f59e7d7d3" ON "payments" ("user_id")`],
  ['payments', `CREATE UNIQUE INDEX "IDX_94c6e6376625bc6710d7dbb4b6" ON "payments" ("stripe_payment_intent_id")`],
  ['payments', `CREATE INDEX "IDX_7f0fb7e5b7e37b559fc8bb84f7" ON "payments" ("stripe_checkout_session_id")`],
  ['application_status_history', `CREATE TABLE "application_status_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "application_id" uuid, "from_status" character varying(30), "to_status" character varying(30) NOT NULL, "note" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_62f7e8a5533a7db21218f2e2434" PRIMARY KEY ("id"))`],
  ['notifications', `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "recipient_user_id" uuid NOT NULL, "type" character varying(50) NOT NULL, "title" character varying(200) NOT NULL, "message" text NOT NULL, "related_entity_id" uuid, "is_read" boolean NOT NULL DEFAULT false, "read_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`],
  ['notifications', `CREATE INDEX "IDX_notifications_recipient_read" ON "notifications" ("recipient_user_id", "is_read")`],
  ['saved_internships', `CREATE TABLE "saved_internships" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "student_profile_id" uuid NOT NULL, "internship_id" uuid NOT NULL, "saved_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_91c6e7539573a4f28befaeb9137" PRIMARY KEY ("id"))`],
  ['saved_internships', `CREATE UNIQUE INDEX "UQ_saved_internships_student_internship" ON "saved_internships" ("student_profile_id", "internship_id")`],
  ['saved_searches', `CREATE TABLE "saved_searches" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "student_profile_id" uuid NOT NULL, "name" character varying(100) NOT NULL, "filters" jsonb NOT NULL, "alert_enabled" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d9a53c71ccc5cf66dcdc5b33dfe" PRIMARY KEY ("id"))`],
  ['saved_searches', `CREATE INDEX "IDX_saved_searches_student_profile" ON "saved_searches" ("student_profile_id")`],
  ['alert_preferences', `CREATE TABLE "alert_preferences" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "student_profile_id" uuid NOT NULL, "email_enabled" boolean NOT NULL DEFAULT true, "in_app_enabled" boolean NOT NULL DEFAULT true, "application_updates" boolean NOT NULL DEFAULT true, "internship_alerts" boolean NOT NULL DEFAULT true, "marketing_emails" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8cb530172b4bcbf758f31e2d11d" PRIMARY KEY ("id"))`],
  ['alert_preferences', `CREATE UNIQUE INDEX "UQ_alert_preferences_student_profile" ON "alert_preferences" ("student_profile_id")`],
  ['stripe_events', `CREATE TABLE "stripe_events" ("id" character varying(150) NOT NULL, "type" character varying(100) NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'PENDING', "payload" jsonb, "error_message" text, "processed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d3247bd5fc3f66b6982bbcdd897" PRIMARY KEY ("id"))`],
  ['stripe_events', `CREATE INDEX "IDX_245ea167606b38c1e06cf244a7" ON "stripe_events" ("type")`],
  ['recruiter_profile', `ALTER TABLE "recruiter_profile" ADD CONSTRAINT "FK_fa9b564c3c2d1a3fc6305f5e61d" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['student_profiles', `ALTER TABLE "student_profiles" ADD CONSTRAINT "FK_cef016a0d95e26ae7c0f167ec28" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['sessions', `ALTER TABLE "sessions" ADD CONSTRAINT "FK_085d540d9f418cfbdc7bd55bb19" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['internships', `ALTER TABLE "internships" ADD CONSTRAINT "FK_cdc619f7825bf11c2ed73320b78" FOREIGN KEY ("recruiter_id") REFERENCES "recruiter_profile"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['verification_documents', `ALTER TABLE "verification_documents" ADD CONSTRAINT "FK_ca4037ada3d684cf38a50f6c49a" FOREIGN KEY ("verification_id") REFERENCES "student_verifications"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['student_verifications', `ALTER TABLE "student_verifications" ADD CONSTRAINT "FK_f5483d074475d1f964d46bf7d8a" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['subscriptions', `ALTER TABLE "subscriptions" ADD CONSTRAINT "FK_d0a95ef8a28188364c546eb65c1" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['subscriptions', `ALTER TABLE "subscriptions" ADD CONSTRAINT "FK_e45fca5d912c3a2fab512ac25dc" FOREIGN KEY ("plan_id") REFERENCES "premium_plans"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`],
  ['payments', `ALTER TABLE "payments" ADD CONSTRAINT "FK_427785468fb7d2733f59e7d7d39" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
  ['payments', `ALTER TABLE "payments" ADD CONSTRAINT "FK_75848dfef07fd19027e08ca81d2" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`],
  ['application_status_history', `ALTER TABLE "application_status_history" ADD CONSTRAINT "FK_a461ff43395424ebd6e218deb32" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE NO ACTION`],
];

/**
 * The tables as they were when migrations replaced `synchronize: true`.
 *
 * Databases from before that already have most of them. There, only the missing
 * tables are created; existing tables and their rows are left alone.
 */
export class InitialSchema1798552001071 implements MigrationInterface {
  // TypeORM reads the name from here.
  name = 'InitialSchema1798552001071';

  async up(queryRunner: QueryRunner): Promise<void> {
    const columns: { table: string; column: string }[] = await queryRunner.query(
      `SELECT table_name AS "table", column_name AS "column"
       FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const existing = new Set(columns.map(({ table }) => table));
    assertUpToDate(existing, new Set(columns.map(({ table, column }) => `${table}.${column}`)));

    for (const [table, sql] of statements) {
      if (!existing.has(table)) await queryRunner.query(sql);
    }
    // Became optional when file upload replaced links. Changes nothing on a new table.
    await queryRunner.query(
      `ALTER TABLE "student_verifications" ALTER COLUMN "document_url" DROP NOT NULL`,
    );
  }

  async down(): Promise<void> {
    throw new Error('Undoing the first migration would delete every table, so it is not supported.');
  }
}

/** A database too old to continue from would start, then fail on single requests. */
function assertUpToDate(existing: Set<string>, columns: Set<string>): void {
  const missing = statements
    .filter(([table, sql]) => existing.has(table) && sql.startsWith('CREATE TABLE'))
    .flatMap(([table, sql]) =>
      [...sql.matchAll(/[(,] ?"(\w+)" /g)].map(([, column]) => `${table}.${column}`),
    )
    .filter((column) => !columns.has(column));
  if (missing.length > 0) {
    throw new Error(
      `This database is too old to upgrade. Missing: ${missing.join(', ')}. ` +
        'Use a new, empty database, or start commit 74130ab once and then this version.',
    );
  }
}
