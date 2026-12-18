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
- Admin tools for users, roles, active access, departments, manager registration/department assignment, request reassignment, and request history.
- Request status history and activity history with actor and timestamp.
- Zod validation, a centralized workflow policy, separate service and authorization modules, and single-process in-memory storage.
- Responsive interface based on the existing RequestFlow dashboard design.

## Technology

Next.js App Router and Route Handlers, TypeScript, React, Tailwind CSS, Zod, Vitest, PostgreSQL (`pg`) for persistent production sessions, and in-memory Maps for demo business records.

## Install and run

Requires Node.js 20.9 or later and npm.

~~~bash
npm ci
npm run dev
~~~

Open [http://localhost:3000](http://localhost:3000). The root route opens the protected dashboard; signed-out visitors are sent to `/login`. Run a production build with `npm run build`, then launch it with `npm start`.

## Deployment environment configuration

Production requires two server-only environment variables:

- `DATABASE_URL`: PostgreSQL connection string. Use the provider's pooled connection URL with TLS enabled (for example, a Neon pooled URL with `sslmode=require`).
- `REQUESTFLOW_DEMO_PASSWORD`: a strong shared demo password. It is not an individual identity credential and must not be exposed in client-side variables.

For local development, copy `.env.example` to `.env.local`, create a local PostgreSQL database (or use a development database), apply `db/schema.sql`, and set a private demo password. `NODE_ENV` is set by Next.js/Vercel; do not override it. Production uses PostgreSQL for session records; local development uses a process-local store unless `NODE_ENV=production`. Never use a `NEXT_PUBLIC_` prefix for either value. Configure the values in Vercel Project Settings → Environment Variables for each environment, then redeploy.

### PostgreSQL session setup

1. Create a PostgreSQL database using a provider such as Neon or Supabase. Copy its **pooled** connection string and ensure SSL/TLS is enabled.
2. Run the SQL in `db/schema.sql` once against that database. It creates the `requestflow_sessions` table and expiry index; it does not create tables for business records.
3. In Vercel, open the project’s **Settings → Environment Variables**. Add `DATABASE_URL` with the pooled PostgreSQL URL and `REQUESTFLOW_DEMO_PASSWORD` with a long random shared demo password. Scope them to Production and Preview as needed. Keep both server-side, and never prefix them with `NEXT_PUBLIC_`.
4. Redeploy after saving the variables. Verify sign-in, refresh `/dashboard`, and sign out. A missing/unavailable database returns a safe 503 rather than silently falling back to an instance-local production session.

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
- Submission routes the request to the assigned Manager and creates an in-app notification. Only that Manager can start review, approve, or reject; rejection requires a reason.
- Approval means the request is approved for fulfillment; it does **not** mean the item or service has been provided. The Manager or Admin routes an approved request to an active Department Handler in the request's department.
- The assigned Handler accepts responsibility, which starts `PROCESSING`. The Handler can record progress and expected completion, put work `ON_HOLD` with an explanation, resume it, and mark it `FULFILLED` only with completion details.
- The Creator can confirm receipt after fulfillment. The confirmation records its actor and timestamp in the activity history.
- Status path: `DRAFT → SUBMITTED → UNDER_REVIEW (optional) → APPROVED → PROCESSING ↔ ON_HOLD → FULFILLED`. A Manager may decide directly from `SUBMITTED`. Rejection and cancellation are separate terminal paths; a Creator may cancel only eligible pre-approval requests.
- Request conversations are shared only with the Creator, assigned Manager, assigned Handler, and Admin. Messages and activity updates create in-app notifications; no email or push delivery exists.
- Admins can assign/reassign Managers and Handlers, manage users and departments, view all requests, and review manager/handler assignment, status, and activity histories.
- Status changes use the centralized `validateStatusTransition()` policy. Ownership, role, and assignment checks run in backend services.

## Security design

The server resolves each opaque session cookie against the session registry and retrieves the current role from the server-side user registry. In production the registry is PostgreSQL: it stores only a SHA-256 hash of the random cookie token, along with user ID, CSRF token, and expiration. Logout deletes the session row. Cookies are HttpOnly, SameSite=Lax, path `/`, expire after 30 minutes, and include Secure in production. The browser cannot choose its own identity or role. All mutating API routes require same-origin validation and a session-bound CSRF token. Zod schemas reject unexpected payload fields. Admin-only APIs enforce Admin role; manager decisions enforce the request's actual `assignedManagerId`; Creator operations enforce ownership.

This is demo authentication, not production identity management. It uses one shared demo password for seeded accounts, does not provide individual password provisioning/reset, rate limiting, or an external identity provider. Session persistence is provided by PostgreSQL in production, but users, departments, requests, conversations, notifications, and histories remain in memory. Those business records are not shared reliably across Vercel instances and can reset on restart; move all business stores to a durable database before relying on this app for real workflows.

## API

All business routes require the session cookie. Mutations additionally require the `Origin` header and `x-csrf-token` returned at login. JSON responses use `{ "success": true, "data": ... }` or `{ "success": false, "error": { "message": ..., "details": ... } }`.

| Method | Endpoint | Access and purpose |
|---|---|---|
| POST | `/api/auth/login` | Public; email and password, creates demo session |
| GET | `/api/auth/session` | Current session and CSRF token |
| POST | `/api/auth/logout` | CSRF-protected session invalidation |
| GET | `/api/directory` | Authenticated manager, handler, Creator and department choices |
| GET, POST | `/api/requests` | List accessible requests; Creator creates with `title`, `description`, `assignedManagerId`, `departmentId`, optional `category` and `priority` (default `General` and `NORMAL`) |
| GET, PATCH | `/api/requests/:id` | View accessible request; owning Creator may edit Draft with same create payload |
| POST | `/api/requests/:id/submit` | Owning Creator submits a Draft |
| POST | `/api/requests/:id/approve` | Assigned Manager approves a Submitted or Under Review request |
| POST | `/api/requests/:id/reject` | Assigned Manager rejects with required `{ "reason": "..." }` |
| POST | `/api/requests/:id/cancel` | Owning Creator cancels an eligible request |
| POST | `/api/requests/:id/review` | Assigned Manager starts review (`SUBMITTED` → `UNDER_REVIEW`) |
| POST | `/api/requests/:id/route-to-handler` | Assigned Manager routes an approved request to a registered Handler |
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

1. Sign in as `creator@requestflow.demo`, create a request, choose Operations, select Demo Manager, set category and priority, then submit it.
2. Sign in as `manager@requestflow.demo`; open the request, start review, exchange a message if needed, and approve it. Select Operations Handler and forward the approved request.
3. Sign in as `handler.operations@requestflow.demo`; accept responsibility, add a progress note and expected date, optionally put the request on hold and resume it, then mark it fulfilled with delivery or service completion details.
4. Sign back in as the Creator, open the fulfilled request, inspect its activity and conversation, and confirm receipt.
5. As Admin, create another Operations Handler, open an approved or active request, reassign the handler, and inspect handler assignment history.
6. Try signing in as another manager or handler and verify they cannot review or update a request assigned to someone else. API mutations also require the session's CSRF token.

## Limitations and assumptions

- Users, departments, requests, conversations, notifications, and histories live in process memory. **These business records reset when the server restarts and are not shared reliably between Vercel instances.** Production session records are stored persistently in PostgreSQL.
- Request data is not shared between server processes or instances; the compare-and-set guard only protects single-process writes.
- Added demo accounts use the same shared demo password; no invitation email or email/push delivery exists.
- A request's Manager must be active, have the Reviewer role, and belong to the selected department. The Handler must be active and belong to the request department.
- Manager routing is allowed after approval. Admin may reassign Managers before fulfillment and Handlers while a request is approved, processing, or on hold. Fulfilled and Cancelled requests are terminal.
- The Manager currently routes to a Handler in the department selected by the Creator; cross-department fulfillment routing is not supported.
- Admin escalation queues or escalation timers are not implemented; Admin can monitor all request history and perform reassignment.
