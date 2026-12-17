# বন্ধুত্বের বন্ধন যুব সংঘ (Bondhutter-Bondhon) — Deployment & Migration Guide

## Architecture Overview
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite + `vite-plugin-pwa`
- **Preview / Local Full-Stack Server**: Express (`server.ts`) + Node SQLite (`node:sqlite`) with HMAC-SHA256 Bearer authentication, `scrypt` password hashing, server-enforced RBAC, integer-poisha accounting ledger, and immutable audit logging.
- **Production PostgreSQL / Supabase Migrations**: Located in `/supabase/migrations/` (`001_safe_cooperative_schema.sql`, `002_rls_and_security_functions.sql`, `003_initial_seed.sql`).

## Required Environment Variables
See `.env.example` (never commit real secrets):
- `SESSION_SECRET`: Random 32+ character secret for signing session tokens (server-only).
- `ADMIN_PASSWORD`: Optional initial admin password override (server-only). If omitted on first run, an inline first-run Admin Setup form appears in the app and locks permanently once claimed.
- `VITE_SUPABASE_URL`: Your Supabase Project URL (when connecting to Supabase).
- `VITE_SUPABASE_ANON_KEY`: Your Supabase public anon key (safe for frontend).
- `SUPABASE_SERVICE_ROLE_KEY`: Server-only Supabase admin key (NEVER prefix with `VITE_` or expose in client code).

## Applying Safe Migrations to Existing Supabase Project
1. Open your Supabase Dashboard -> SQL Editor (or run via Supabase CLI `supabase db push`).
2. Run `supabase/migrations/001_safe_cooperative_schema.sql` — uses `CREATE TABLE IF NOT EXISTS` so existing tables and rows are preserved.
3. Run `supabase/migrations/002_rls_and_security_functions.sql` — sets up Row Level Security, anti-self-approval triggers, and immutable audit log protection.
4. Run `supabase/migrations/003_initial_seed.sql` — seeds the 7 default Bangla positions, 17 granular permissions, and financial categories using `ON CONFLICT DO NOTHING`.

## Deploying to Vercel
1. Connect repository `bbzs-2023/bondhutter-bondhon` to Vercel.
2. Add environment variables in Vercel Project Settings -> Environment Variables.
3. Build command: `npm run build`, Output directory: `dist`.
4. `vercel.json` handles SPA routing and Service Worker headers automatically.
