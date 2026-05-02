# NOC Monitor

## Overview
The NOC Monitor is a comprehensive website monitoring and incident detection system designed for hosting companies. It provides NOC-grade surveillance, classifying website statuses, detecting incidents, and offering diagnostic tools. The system ensures high availability and performance of monitored websites, providing real-time alerts and detailed insights into site health.

## User Preferences
- Strings shown to the user MUST go through `t("…")`. Tech terms stay English in both locales.
- After modifying `lib/db/src/schema/*`: run `pnpm --filter @workspace/db run push --force` to apply DB changes.
- Restart the affected workflow after backend changes.
- The frontend is built once with `BASE_PATH=/ PORT=5000 pnpm --filter @workspace/noc-monitor run build` and served statically by the api-server.
- The "Start application" workflow runs only the api-server (`PORT=5000 pnpm --filter @workspace/api-server run dev`) on port 5000, which serves both the API and the built frontend.
- After frontend code changes, rebuild with `BASE_PATH=/ PORT=5000 pnpm --filter @workspace/noc-monitor run build` then restart "Start application".

## System Architecture
The project is structured as a pnpm monorepo.

**Backend:**
- Node.js + Express + TypeScript API server (`artifacts/api-server`) running on port `5000`.
- Auth: httpOnly cookie `noc_token` + optional Bearer header. SHA-256 token hash stored in `sessionsTable`. 7-day TTL.
- `requireAuth` checks cookie first, then Authorization header.
- `requireRole` checks role rank: founder (40) > admin (30) > operator (20) > viewer (10).
- Passwords hashed with bcrypt (12 rounds). Never double-hashed.
- `loginUser` searches by username first, then email. Includes dummy bcrypt call for timing safety when user not found.

**Frontend:**
- React + Vite + TypeScript + Tailwind + shadcn/ui (`artifacts/noc-monitor`).
- Auth context (`contexts/auth.tsx`): calls `/api/auth/me` on startup via cookie — no localStorage token needed.
- Session persists across page refreshes via httpOnly cookie.
- Internationalization with English and Farsi (defaults to Farsi).
- Setup page (`pages/setup.tsx`): shown only when user count = 0.
- Login page (`pages/login.tsx`): shown when setup is done but user is not authenticated.

**Database:**
- PostgreSQL via Drizzle ORM (`lib/db`).
- `users` table: id, firstName, lastName, displayName, email, username, passwordHash, role, **isFounder**, status, lastLoginAt, createdAt, updatedAt.
- `sessions` table: id, userId (FK→users), tokenHash (SHA-256), expiresAt, createdAt.
- `isFounder = true` → user cannot be deleted or disabled. Set on the first user created at setup.

## Auth System (Rebuilt)

### Flow
1. App loads → GET `/api/auth/setup-status`
2. If `setupRequired: true` → show Setup page (founder creation)
3. If `setupRequired: false` → GET `/api/auth/me` (cookie sent automatically)
4. If `/me` returns 401 → show Login page
5. If `/me` returns user → show app

### Endpoints
- `GET /api/auth/setup-status` — returns `{ setupRequired: bool }`
- `POST /api/auth/setup` — creates first founder account, sets cookie, auto-logs in
- `POST /api/auth/login` — authenticates, sets `noc_token` cookie
- `POST /api/auth/logout` — deletes session, clears cookie
- `GET /api/auth/me` — returns current user from cookie
- `POST /api/auth/change-password` — changes own password (requires current password)

### Roles
- `founder` (isFounder=true): Full access, cannot be deleted/disabled, created at setup
- `admin`: Manage users and settings
- `operator`: Dashboard, run checks, manage incidents
- `viewer`: Read-only

### Current Users (dev credentials)
- `behnia` / `NOCAdmin2024!` — admin, isFounder=true
- `morteza` / `NOCAdmin2024!` — admin
- `mahdi` — operator

## Key Files
- `lib/db/src/schema/users.ts` — users and sessions schema (includes isFounder boolean)
- `artifacts/api-server/src/services/auth.ts` — hashPassword, verifyPassword, loginUser, validateToken, createUser, updateUser
- `artifacts/api-server/src/middlewares/auth.ts` — requireAuth (cookie-first), requireRole (rank-based)
- `artifacts/api-server/src/routes/auth.ts` — setup, login, logout, me, change-password
- `artifacts/api-server/src/routes/users.ts` — CRUD (founder-protected)
- `artifacts/noc-monitor/src/contexts/auth.tsx` — cookie-based auth context (no localStorage)
- `artifacts/noc-monitor/src/pages/setup.tsx` — founder setup page
- `artifacts/noc-monitor/src/pages/login.tsx` — login page
- `artifacts/noc-monitor/src/pages/users.tsx` — user management (reset password, toggle status)
- `artifacts/noc-monitor/src/pages/profile.tsx` — profile + change password
- `artifacts/noc-monitor/src/components/layout.tsx` — sidebar + user dropdown
- `artifacts/noc-monitor/src/i18n/translations.ts` — EN + FA translations
- `artifacts/api-server/src/monitoring/engine.ts` — monitoring scheduler
- `artifacts/api-server/src/routes/dns-performance.ts` — DNS performance analytics

## External Dependencies
- **PostgreSQL**: Primary database.
- **Nextcloud Talk**: Company-level alerts via OCS API.
- **Cloudflare / Google / Quad9**: DNS resolvers.
- **Tailwind CSS + shadcn/ui**: Styling and UI components.
- **React Query**: Data fetching/caching.
- **Vite**: Frontend build tool.
- **Express + TypeScript**: Backend framework.
- **Drizzle ORM**: Database ORM.
- **bcryptjs**: Password hashing.
