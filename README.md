# RequestFlow

RequestFlow is a full-stack company request routing and review application. Employees create requests and assign them to a registered manager in a department. Assigned managers review submissions, communicate with the Creator, and record an approval or rejection. Admins manage the directory and departments, reassign work, and inspect the audit trail.

## Features

- Role-based Creator, Manager (Reviewer), Department Handler and Admin experiences.
- Server-validated demo login with HTTP-only session cookies and CSRF protection.
- Searchable `@Manager` selection showing each registered manager’s name, email, and department; department routing and ownership-safe request access.
- Structured assignment history records each initial assignment and later change with from/to manager, department, actor, and timestamp.
- Assigned manager-only review, required rejection reasons, and Creator cancellation rules.
- Request conversations for manager clarification and Creator replies.
- In-app notifications for assignment, messages, and review decisions. No email or push notifications are implemented.
- Admin tools for users, roles, active access, departments, request reassignment, staged Admin review, completion, and audit history.
- PostgreSQL-backed production requests, notifications, and audit events, committed with business operations in database transactions.
- Request status history and activity history with actor and timestamp.
- Zod validation, a centralized workflow policy, separate service and authorization modules, and PostgreSQL production storage with in-memory development/test stores.
- Responsive interface based on the existing RequestFlow dashboard design.

## Technology

Next.js App Router and Route Handlers, TypeScript, React, Tailwind CSS, Zod, Vitest, and PostgreSQL (`pg`) for production sessions and business records.

## Install and run

Requires Node.js 20.9 or later and npm.

~~~bash
npm ci
npm run dev
~~~

Open [http://localhost:3000](http://localhost:3000). The landing page offers demo access and separate Login/Sign Up options. Run a production build with `npm run build`, then launch it with `npm start`.

## Deployment environment configuration

Production requires two server-only environment variables:

- `DATABASE_URL`: PostgreSQL connection string. Use the provider's pooled connection URL with TLS enabled (for example, a Neon pooled URL with `sslmode=require`).
- `REQUESTFLOW_DEMO_PASSWORD`: a strong shared demo password. It is not an individual identity credential and must not be exposed in client-side variables.

For local development, copy `.env.example` to `.env.local`, create a local PostgreSQL database (or use a development database), apply `db/schema.sql`, and set a private demo password. `NODE_ENV` is set by Next.js/Vercel; do not override it. Production uses PostgreSQL for session records; local development uses a process-local store unless `NODE_ENV=production`. Never use a `NEXT_PUBLIC_` prefix for either value. Configure the values in Vercel Project Settings → Environment Variables for each environment, then redeploy.

### PostgreSQL setup

1. Create a PostgreSQL database using a provider such as Neon or Supabase. Copy its **pooled** connection string and ensure SSL/TLS is enabled.
2. Run the SQL in `db/schema.sql` against that database. It creates session, user, department, request, notification, and audit tables and seeds demo identities/departments. Review it against any pre-existing populated schema before applying.
3. In Vercel, open the project’s **Settings → Environment Variables**. Add `DATABASE_URL` with the pooled PostgreSQL URL and `REQUESTFLOW_DEMO_PASSWORD` with a long random shared demo password. Scope them to Production and Preview as needed. Keep both server-side, and never prefix them with `NEXT_PUBLIC_`.
4. Redeploy after saving the variables. Verify sign-in, request submission, Manager and Admin decisions, completion, and notification/audit persistence after restart. Missing/unavailable production storage returns a safe 503 rather than falling back to instance-local records.

### Registered account setup

Apply the updated `db/schema.sql` so production also has the `requestflow_users` table for Creator sign-up credentials. Passwords are hashed with Node.js `scrypt`; the database stores no plain-text password. The sign-up flow creates a Creator account only; role elevation and privileged access remain controlled by the existing Admin and server-side authorization paths.

## Demo accounts

All seeded demo identities use the shared password configured in `REQUESTFLOW_DEMO_PASSWORD` (or your private local `.env.local`). Admin-created users also use that shared demo password. Do not publish the value.

| Role | Email | User ID | Department |
|---|---|---|---|
| Creator | creator@requestflow.demo | creator-1 | Operations |
| Design Creator | design.creator@requestflow.demo | creator-2 | Technology |
| Manager / Reviewer | manager@requestflow.demo | reviewer-1 | Operations |
| Manager / Reviewer | finance.manager@requestflow.demo | reviewer-2 | Finance |
| Manager / Reviewer | technology.manager@requestflow.demo | reviewer-3 | Technology |
| Department Handler | handler.operations@requestflow.demo | handler-1 | Operations |
| Department Handler | handler.operations.backup@requestflow.demo | handler-4 | Operations |
| Department Handler | handler.finance@requestflow.demo | handler-2 | Finance |
| Department Handler | handler.technology@requestflow.demo | handler-3 | Technology |
| Admin | admin@requestflow.demo | admin-1 | — |

For compatibility with the earlier demo login, `reviewer@requestflow.demo` also resolves to the Operations manager identity. This remains demo authentication, not production-grade authentication.

## Workflow

- Creators create requests with title, description, category and priority. New requests start as `DRAFT`, with a registered Manager and department assignment.
- The owning Creator can edit and submit a Draft, or cancel Draft, Submitted, Under Review, or Rejected requests.
- Submission routes the request to the assigned Manager and creates a persistent in-app notification. Only that Manager can start review and approve/reject; rejection requires a reason. Manager approval advances the request to Admin review.
- Admin reviews Manager-approved requests, can approve/reject or return them for clarification, and can mark fulfilled work complete. Decisions and comments appear in request history and the audit log.
- Approval is distinct from fulfillment. An Admin or Manager can route an Admin-approved request to an active Department Handler in its department. The Handler accepts responsibility (`IN_PROGRESS`), records progress, may put work `ON_HOLD`, resumes it, and marks it `FULFILLED` with completion details. Admin then marks it `COMPLETED`.
- Status path: `DRAFT → SUBMITTED → MANAGER_REVIEW (optional) → ADMIN_REVIEW → ADMIN_APPROVED → IN_PROGRESS ↔ ON_HOLD → FULFILLED → COMPLETED`. Rejection, clarification, and cancellation are separate paths.
- Request conversations are shared only with the Creator, assigned Manager, assigned Handler, and Admin. Messages and activity updates create in-app notifications; no email or push delivery exists.
- Admins can assign/reassign Managers and Handlers, manage users and departments, review all requests, make the Admin-stage decision, complete fulfilled work, and inspect audit history.
- Status changes use the centralized `validateStatusTransition()` policy. Ownership, role, and assignment checks run in backend services.

## Security design

The server resolves each opaque session cookie against the session registry and retrieves the current role from PostgreSQL in production. Sessions store only a SHA-256 hash of the random cookie token, plus user ID, CSRF token, and expiration. Logout deletes the session row. Cookies are HttpOnly, SameSite=Lax, path `/`, expire after 30 minutes, and include Secure in production. The browser cannot choose its own identity or role. Mutating API routes require same-origin validation and a session-bound CSRF token. Zod schemas reject unexpected payload fields. Admin-only APIs enforce Admin role; Manager decisions enforce the request's actual `assignedManagerId`; Creator operations enforce ownership.

This is demo authentication, not production identity management. It uses one shared demo password for seeded accounts and does not provide individual password provisioning/reset, rate limiting, or an external identity provider. Signup passwords are stored as scrypt hashes. Production business changes persist in PostgreSQL transactions; local development/tests use in-memory stores. Request file uploads/attachments and external email/push delivery are not implemented.

## API

All business routes require the session cookie. Mutations additionally require the `Origin` header and `x-csrf-token` returned at login. JSON responses use `{ "success": true, "data": ... }` or `{ "success": false, "error": { "message": ..., "details": ... } }`.

| Method | Endpoint | Access and purpose |
|---|---|---|
| POST | `/api/auth/login` | Public; email and password, creates demo session |
| POST | `/api/auth/demo` | Public same-origin demo entry point; accepts only a server-approved `CREATOR`, `REVIEWER`, or `ADMIN` role |
| POST | `/api/auth/signup` | Public same-origin Creator registration; accepts `name`, `email`, and a 10-character minimum `password` |
| GET | `/api/auth/session` | Current session and CSRF token |
| POST | `/api/auth/logout` | CSRF-protected session invalidation |
| GET | `/api/directory` | Authenticated manager, handler, Creator and department choices |
| GET, POST | `/api/requests` | List accessible requests; Creator creates with `title`, `description`, `assignedManagerId`, `departmentId`, optional `category` and `priority` (default `General` and `NORMAL`) |
| GET, PATCH | `/api/requests/:id` | View accessible request; owning Creator may edit Draft with same create payload |
| POST | `/api/requests/:id/submit` | Owning Creator submits a Draft |
| POST | `/api/requests/:id/approve` | Assigned Manager approves a submitted request and forwards it to Admin review |
| POST | `/api/requests/:id/reject` | Assigned Manager rejects with required `{ "reason": "..." }` and notifies Creator/Admin |
| POST | `/api/requests/:id/cancel` | Owning Creator cancels an eligible request |
| POST | `/api/requests/:id/review` | Assigned Manager starts review (`SUBMITTED` → `MANAGER_REVIEW`) |
| POST | `/api/requests/:id/route-to-handler` | Assigned Manager routes an Admin-approved request to a registered Handler |
| POST | `/api/requests/:id/fulfillment` | Assigned Handler accepts, adds progress, puts on hold, resumes or fulfills with details |
| POST | `/api/requests/:id/receipt` | Owning Creator confirms receipt after fulfillment |
| GET | `/api/requests/:id/messages` | Creator, assigned Manager, assigned Handler, or Admin reads the request conversation |
| POST | `/api/requests/:id/messages` | Creator, assigned Manager, assigned Handler, or Admin posts `{ "content": "..." }` while conversation is open |
| GET | `/api/notifications` | Lists the current user's in-app notifications |
| POST | `/api/notifications/:id/read` | Marks the current user's notification read |
| GET, POST | `/api/admin/users` | Admin lists users or creates `{ "name", "email", "role", "departmentId?" }` |
| PATCH | `/api/admin/users/:id` | Admin updates name, email, role, department, or active access |
| GET, POST | `/api/admin/departments` | Admin lists or creates `{ "name": "..." }` |
| PATCH | `/api/admin/departments/:id` | Admin renames a department |
| GET | `/api/admin/requests` | Admin views all requests |
| PATCH | `/api/admin/requests/:id/assignment` | Admin reassigns manager with `{ "assignedManagerId", "departmentId" }` |
| PATCH | `/api/admin/requests/:id/handler` | Admin assigns/reassigns a Handler with `{ "handlerId", "expectedCompletionDate?" }` for approved or active fulfillment requests |
| POST | `/api/admin/requests/:id/approve` | Admin approves a Manager-approved request for fulfillment |
| POST | `/api/admin/requests/:id/reject` | Admin rejects a Manager-approved request with required `{ "reason": "..." }` |
| POST | `/api/admin/requests/:id/return` | Admin returns a Manager-approved request for clarification with a required reason |
| POST | `/api/admin/requests/:id/complete` | Admin marks a fulfilled request complete |
| GET | `/api/admin/audit` | Admin reads the audit history |

Example login:

~~~bash
curl -X POST http://localhost:3000/api/auth/login \
  -H 'Origin: http://localhost:3000' -H 'content-type: application/json' \
  -c requestflow.cookies \
  -d '{"email":"creator@requestflow.demo","password":"<your REQUESTFLOW_DEMO_PASSWORD>"}'
~~~

Use `data.csrfToken` from the response, plus the cookie and matching Origin, when creating a routed request:

~~~bash
curl -X POST http://localhost:3000/api/requests \
  -H 'Origin: http://localhost:3000' \
  -H 'x-csrf-token: <csrfToken>' -H 'content-type: application/json' \
  -b requestflow.cookies \
  -d '{"title":"New equipment","description":"Ergonomic keyboards for the design team.","assignedManagerId":"reviewer-1","departmentId":"dept-operations"}'
~~~

## Test and quality checks

~~~bash
npm test
npm run typecheck
npm run lint
npm run build
~~~

Tests cover authentication, CSRF, transitions, input validation, Creator ownership, Manager assignment, Handler routing and reassignment, acceptance, progress, hold/resume, fulfillment details, Creator receipt confirmation, conversation access, notifications, activity history, search, filters, and statistics.


## Manual end-to-end workflow check

1. Sign in as `creator@requestflow.demo`, create and submit an Operations request assigned to Demo Manager.
2. Sign in as `manager@requestflow.demo`; review and approve it. Confirm the request is now waiting in Admin review.
3. Sign in as `admin@requestflow.demo`; inspect the Manager approval and timestamp, then approve the request for fulfillment.
4. As Manager or Admin, route it to the Operations Handler. As `handler.operations@requestflow.demo`, accept, add progress, optionally hold/resume, then mark it fulfilled with completion details.
5. As Admin, mark the fulfilled request complete. Confirm Creator and Manager notifications, and inspect the full request/audit histories.
6. Also try Manager rejection, Admin rejection/clarification, and reassignment; verify another Manager cannot review requests assigned elsewhere. API mutations require the session's CSRF token.

## Limitations and assumptions

- Development and test business records are in memory and reset on restart; production requires PostgreSQL for durable records.
- Supporting-document upload/storage is not implemented. Non-transition activity audit entries record the request status before and after the activity.
- Added demo accounts use the same shared demo password; no invitation email or email/push delivery exists.
- A request's Manager must be active, have the Reviewer role, and belong to the selected department. The Handler must be active and belong to the request department.
- Manager routing is allowed after Admin approval. Admin may reassign Managers before approval and Handlers while work is approved or active. Fulfilled, Completed, and Cancelled requests are terminal for their respective transitions.
- The Manager currently routes to a Handler in the department selected by the Creator; cross-department fulfillment routing is not supported.
- Admin escalation queues or escalation timers are not implemented; Admin can monitor all request history and perform reassignment.
