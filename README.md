# Internly

Internship platform API built with [NestJS](https://nestjs.com/), TypeORM and PostgreSQL.

- Students browse internships, save them and searches, set alerts, and apply.
- Recruiters post internships and manage applicants.
- Admins verify students and manage users, plans, payments and audit logs.
- A $4.99/month Premium subscription unlocks full internship details, Premium-only internships, recommendations and applicant-pool insights.

## Tech stack

- NestJS 12 (ES modules), TypeScript
- PostgreSQL via TypeORM, with migrations that run on start
- JWT auth (Passport), bcrypt password hashing
- Stripe payments, with a built-in simulation for demos
- Nodemailer for verification and notification emails
- Swagger UI for API docs
- Vitest for tests

## Getting started

### Prerequisites

- Node.js 20+
- PostgreSQL running locally (or reachable from the app)

### Install and configure

```bash
npm install
cp .env.example .env   # then edit the values
```

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3000`) |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection. Create the database first. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Token signing secrets: two different values, each from `openssl rand -hex 32`. In production and Docker the app does not start with short or equal ones. |
| `JWT_ACCESS_EXPIRES`, `JWT_REFRESH_EXPIRES` | Token lifetimes (e.g. `15m`, `7d`) |
| `FRONTEND_URL` | Browser origins allowed by CORS, separated by commas (default `http://localhost:3001`). Links in emails use the first one. |
| `TRUST_PROXY` | Proxies whose `X-Forwarded-For` header is believed (default `loopback`). Rate limits need it to see the real client address. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Outgoing mail. Without `SMTP_HOST`, mails are printed to the console. |
| `STRIPE_SECRET_KEY` | Stripe key. Empty, or containing `demo` / `placeholder` (e.g. `sk_test_demo_mode`), switches to the built-in payment simulation. |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_FULL_NAME` | Credentials for the admin seed script |

The currency comes from the subscription plan. After checkout, students return to `/payment/success` or `/payment/cancel` on the first address in `FRONTEND_URL`, unless the request body has other URLs on one of those addresses. `PAYMENT_MODE` and `STRIPE_CURRENCY` in `.env.example` are not read by the app.

### Run

```bash
npm run start:dev      # watch mode
npm run start          # single run
npm run build && npm run start:prod
```

- API base URL: `http://localhost:3000/api/v1`
- Swagger UI: `http://localhost:3000/api/docs`

### Run everything with Docker

Starts the database, the API and the website together. It needs Docker, `.env`, and the [frontend repository](https://github.com/DhruboRoyUtsab/Internly_Frontend) in the folder next to this one.

```bash
docker compose up --build        # website: http://localhost:3001
docker compose exec api node scripts/seed-admin.mjs   # create the admin account, once
docker compose down              # stop; add --volumes to delete the data too
```

- The settings come from `.env`. The database runs in Docker with its own data, so `DB_HOST` and `DB_PORT` are ignored and your local PostgreSQL is not used.
- Set `FRONTEND_DIR` if the frontend is somewhere else, and `API_PORT` or `WEB_PORT` if a port is taken.
- The containers run without root, and the images contain no secrets.

### Changing the database

The tables change only through the migrations in `src/database/migrations`. They run when the app starts, so there is nothing to do after pulling. After you change an entity:

```bash
npm run migration:generate -- AddPhoneToUsers   # name it after the change
```

This compares the entities with the existing migrations on a Postgres in memory; your own database is not used. Read the new file before you commit it. A renamed column shows up as "drop" and "add", which loses its data, so change that to `RENAME COLUMN` by hand. A new required column needs a default if the table already has rows.

The e2e tests fail when an entity and the migrations do not match.

Databases from before migrations are adopted on the first start: missing tables are added and nothing is removed.

### Seed and maintenance scripts

```bash
npm run seed:admin                  # create the admin account from ADMIN_* in .env
npm run backfill:student-profiles   # create missing profiles for older student accounts
```

## Authentication and roles

Send `Authorization: Bearer <accessToken>` from `POST /auth/login`. Roles are `STUDENT`, `RECRUITER` and `ADMIN`.

- Registering a student or recruiter also creates their empty profile.
- A verification token is emailed at signup. If the email fails, the account is still created; use `POST /auth/resend-verification`.
- Password reset tokens (`POST /auth/forgot-password`) are separate from email-verification tokens and expire after 1 hour.
- Each login is a session. `POST /auth/logout` with the refresh token ends it, and its access tokens stop working immediately. A password reset ends every session; a password change ends all but the current one.
- A refresh token works once: `POST /auth/refresh` returns a new one. If an old one is used again more than a minute later, it may be stolen, so that session ends. Within that minute it still works, because a browser can send several requests at once.
- Every signed-in user can make 300 requests per minute, and so can every address without a login. Login and registration allow 5 attempts per minute for one email and address, and 30 per address. Changing the password allows 5 attempts per minute per user. Routes that send an email allow 3 per email every 15 minutes. Beyond that they return `429`. Stripe webhooks have no limit. The counts are in memory, so they are right for one running copy of the API only; several copies would need a shared store such as Redis.
- Suspended users (`PATCH /admin/users/:id/suspend`) cannot log in or refresh, and their existing access tokens stop working immediately.
- Changing a user's role to `RECRUITER` or `STUDENT` creates the matching profile if it is missing. Students no longer see the internships of somebody who stopped being a recruiter.
- Suspending or hiding a student, or giving them another role, stops their subscription from renewing, also in Stripe. Erasing the account ends it at once.
- Students must be approved through student verification before they can apply. They upload a PDF, JPG or PNG (max 5 MB) as the `document` field of a multipart form. It is stored in the database, and only that student and admins can open it.
- Students can add a resume when they apply (PDF, max 5 MB): send the application as a multipart form with the file in the `resume` field. It is stored in the database. Only that student, the recruiter who posted the internship and admins can open it.
- Students choose in their alert preferences what they hear about and how. `applicationUpdates` covers sent applications and status changes, `internshipAlerts` covers saved searches, and `emailEnabled` and `inAppEnabled` switch each channel. Account emails, such as verification and password reset, are always sent.
- Deleting an internship tells its applicants in the app (part of `applicationUpdates`), and they can still open their application. A reviewed verification document always gives the student an in-app notification.
- While a recruiter is suspended or hidden, their internships are off the public pages and recommendations and take no applications.
- A recruiter gets an in-app notification for each new application to their internships.
- A saved search takes the filters of `GET /public/internships`: `search`, `location`, `workMode` and `sortBy`. With `alertEnabled`, the student hears about each newly posted internship that matches, once per internship.
- Applications and saved internships include a short summary of the internship, and applicant lists include the student and the resume's name and size. Premium-only internship details are left out.
- Suspending, reactivating, changing the role of or deleting a user, approving, rejecting or deleting a verification, and deleting a student profile are written to the audit log.
- Admins cannot suspend, demote or delete themselves.
- Premium is active while a student has an `ACTIVE` subscription whose period has not ended. A Stripe subscription that renews gets one day more, because Stripe charges about an hour after the period ends.
  - In demo mode, `POST /payments/demo-pay` activates it instantly with a simulated payment. The endpoint returns `403` once a real Stripe key is configured.
  - With a real Stripe key, webhooks must carry a valid `stripe-signature` and `STRIPE_WEBHOOK_SECRET` must be set. Cancelling a subscription also cancels it in Stripe.
  - In demo mode, `POST /webhooks/stripe` accepts unsigned events only when `NODE_ENV` is `development` or `test`, so never in Docker or on a server.
  - Only students with a verified email can pay, and only when they have no running subscription. After a failed renewal, `POST /subscriptions/cancel` ends the subscription at once, and the student can subscribe again.
  - A full refund (`POST /admin/payments/:id/refund`) ends Premium at once, also in Stripe. A partial refund does not, and neither does refunding an older month when a later payment covers the current period.

## API overview

All paths are relative to `/api/v1`. Successful responses are wrapped as `{ success, message, data, meta }`. Errors are returned as `{ success: false, statusCode, error, message, path, timestamp }`.

### Public internships (no login needed)

| Method | Path | Description |
|---|---|---|
| GET | `/public/internships` | Active internships whose deadline has not passed. Query: `page`, `limit` (max 50), `search` (title/company/skills), `location`, `workMode` (`ONSITE`/`REMOTE`/`HYBRID`), `sortBy` (`NEWEST`/`DEADLINE`) |
| GET | `/public/internships/:id` | One active internship |

The bearer token is optional, but a token that is sent and invalid returns `401`. What a viewer sees depends on who they are:

| Viewer | `access.tier` | Gets |
|---|---|---|
| No token | `GUEST` | Preview: title, company, location, work mode, duration, deadline, visibility, `isPremiumExclusive`, first ~160 characters of the description (`descriptionPreview`) |
| Student without Premium | `FREE` | Same preview |
| Student with Premium | `PREMIUM` | Everything: full description, stipend, openings, skills, recruiter name/bio/photo |
| Recruiter or admin | `STAFF` | Everything |

- Locked items have `isLocked: true` and a `lockedFields` list.
- The access info is in `meta.access` for the list and `data.access` for the detail, with an `upgradeMessage` when content is locked.

### Main endpoint groups

| Area | Paths | Who |
|---|---|---|
| Auth | `/auth/register/student`, `/auth/register/recruiter`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password` | Anyone |
| Current user | `GET /users/me` | Signed in |
| Internships | `POST /internships`, `GET/PATCH/DELETE /internships/:id`. `PATCH` accepts `status: INACTIVE` to close one. | Recruiter (own) / admin |
| My internships | `GET /internships/mine` with `page`, `limit`, `search`, `status`, `workMode`, `visibility`, `sortBy`. Each has `applicantCount`; `meta.summary` has `all`, `open`, `closed`, `applicants`. | Recruiter |
| All internships | `GET /internships`, same query and answer as above, for every recruiter | Admin |
| Recruiter dashboard | `GET /recruiters/dashboard`: open, closed, applicants, waiting, applications per week and by status | Recruiter |
| Recruiter profile | `GET/PATCH /recruiters/profile/:userId` | That recruiter / admin |
| Recruiter photo | `POST /recruiters/profile/:userId/image` (form field `image`, JPG or PNG up to 2 MB), `DELETE` the same path | That recruiter / admin |
| Photo file | `GET /public/recruiter-images/:imageId`. An uploaded photo's `ImageURL` is this path. | Anyone |
| Student profile | `POST /student-profile`, `GET /student-profile/me`, `GET/PATCH/PUT /student-profile/:id` | Owning student / admin. A recruiter can `GET` a profile if that student applied to one of their internships. |
| Student profile admin | `GET /student-profile`, `DELETE /student-profile/:id`, `DELETE /student-profile/soft/:id` | Admin |
| Student verification | `POST /student-verification`, `GET /student-verification/me`, `GET /student-verification/:id`, `GET /student-verification/:id/document`, `GET /student-verification/user/:userId` | Owning student / admin |
| Verification admin | `GET /student-verification`, `PATCH /student-verification/:id/review`, `DELETE` routes | Admin |
| Applications | `POST /internships/:id/applications`, `GET /applications/me`, `GET /applications/me/progress`, `GET /applications/:id`, `GET /applications/:id/history`, `GET /applications/:id/resume` | Students |
| Reply times | `GET /internships/:id/reply-stats`: how often and how fast the recruiter answers, from applications sent 7 to 180 days ago | Signed in |
| Applicant management | `GET /internships/:id/applications`, `PATCH /applications/:id/status` (`REJECTED` needs a `reason`, which the student sees). Applications that wait 7 days for a first reply are put in one reminder a day, as a notification. | Owning recruiter (listing also admin) |
| Saved internships | `/saved-internships` | Students |
| Saved searches | `/saved-searches` (CRUD, `PATCH /:id/alert-toggle`) | Students |
| Alert preferences | `GET/PATCH /alert-preferences` | Students |
| Notifications | `/notifications`, `/notifications/unread-count`, `PATCH /notifications/read-all`, `PATCH /notifications/:id/read` | Signed in |
| Plans | `GET /subscription-plans`, `GET /subscription-plans/:id` (admin can create/update/delete) | Anyone / admin |
| Subscriptions | `GET /subscriptions/my-subscription`, `POST /subscriptions/cancel` | Signed in |
| Payments | `POST /payments/demo-pay`, `POST /payments/checkout-session`, `GET /payments/history`, `GET /payments/:id` (own only) | Signed in; paying is for students |
| Stripe webhook | `POST /webhooks/stripe` | Stripe |
| Premium features | `GET /recommendations`, `GET /internships/:id/insights` | Premium students / admin |
| Admin (revenue is per currency) | `/admin/users`, `/admin/dashboard/sign-ups`, `/admin/dashboard/revenue`, `/admin/payments`, `/admin/subscriptions`, `/admin/analytics/overview`, `/admin/audit-logs` | Admin |

See Swagger UI for request bodies and response shapes.

### Notes

- Premium-only (`PREMIUM_EXCLUSIVE`) internships can be applied to only by students with active Premium.
- `GET /recommendations` compares the skills in the student's profile with the skills of open internships they have not applied to. `matchScore` is the share of the listed skills the student has. `needsSkills` is `true` when the profile has no skills yet.
- `GET /internships/:id/insights` counts the real applications. Universities and skills are shown only when at least 5 applicants filled them in, and never for a group of one.
- Malformed ids in route parameters return `400`, not `500`.
- When creating a student profile or verification request, `userId` is optional for students (it defaults to the logged-in student; another user's id is rejected) and required for admins.

## Tests

```bash
npm test            # unit tests
npm run test:e2e    # the whole API, on an in-memory Postgres
npm run test:cov    # coverage
npm run lint        # oxlint
npm run typecheck   # types, tests included
```

The e2e tests start the real application (`test/support/app.ts`) on a Postgres that lives in memory. They need no setup and never touch the database in `.env`.

GitHub Actions runs lint, type check, unit tests, e2e tests and build on every push and pull request (`.github/workflows/ci.yml`).

## Project structure

```
src/
  auth/                  JWT strategy, guards (incl. optional JWT), auth endpoints
  users/, admin-users/   user entity, /users/me, admin user management
  student-profile/, student-verification/
  recruiters/            recruiter profiles
  internships/           recruiter CRUD + public endpoints with Premium gating
  applications/          applying, status workflow, history
  saved-internships/, saved-searches/, alert-preferences/, notifications/
  subscriptions/         plans, subscriptions, Premium entitlement + guard
  payments/              demo/Stripe payments, webhooks, admin refunds
  recommendations/       Premium recommendations and insights
  audit-logs/            admin audit trail
  common/                decorators, enums, filters, interceptors, middleware
scripts/                 admin seed and profile backfill
```
