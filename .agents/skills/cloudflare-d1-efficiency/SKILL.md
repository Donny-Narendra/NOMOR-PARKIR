---
name: cloudflare-d1-efficiency
description: Standards and code patterns for minimizing Cloudflare D1 row writes, row reads, and query counts in Cloudflare Workers/Pages Functions and SPAs.
---

# Cloudflare D1 Efficiency Skill

Use this skill whenever writing, reviewing, or optimizing Cloudflare Workers / Pages Functions, SQL migrations, or SPA data-fetching layers backed by Cloudflare D1 (SQLite).

## Core Objectives

Minimize three D1 billing and quota dimensions simultaneously:
1. **Rows Written** — Eliminate periodic writes, redundant updates, `INSERT OR REPLACE`, and index write amplification.
2. **Rows Read** — Avoid full-table scans, `LIKE '%...%'`, unpaginated lists, and correlated subqueries.
3. **Query Count** — Eliminate N+1 loops, deduplicate startup requests, and combine independent reads/writes with `env.DB.batch([...])`.

---

## Mandatory Code Patterns

### 1. Read-Only Auth Middleware & Session Heartbeat

Never write `last_seen_at` or `last_heartbeat_at` on polling or regular API requests. Write session state ONLY 1x on Login and 1x on Logout.

```ts
// Backend: 1 row read by Primary Key, 0 row writes
const row = await context.env.DB.prepare(
  'SELECT active_session_id, is_active FROM users WHERE id = ?'
)
  .bind(userId)
  .first<{ active_session_id: string | null; is_active: number }>();
```

```ts
// Frontend: if session polling is used, enforce >= 60_000-120_000 ms + tab visibility + route cooldown >= 15_000 ms
const POLL_INTERVAL_MS = 120_000;
const ROUTE_COOLDOWN_MS = 15_000;

if (document.visibilityState === 'visible') {
  // run read-only session check
}
```

### 2. Dirty-Check Updates & True Upserts

Never run unconditional `UPDATE` or `INSERT OR REPLACE` (which performs delete + insert = 2x row writes).

```sql
-- Dirty-check conditional UPDATE (0 row writes if unchanged)
UPDATE shifts
SET expected_cash = ?, expected_qris = ?, vip_count = ?
WHERE id = ?
  AND (expected_cash != ? OR expected_qris != ? OR vip_count != ?);
```

```sql
-- True Upsert with dirty-check WHERE clause
INSERT INTO monthly_summaries (
  billing_month, vehicle_type_id, total_vehicles,
  total_cash_count, total_cash_amount,
  total_qris_count, total_qris_amount,
  total_vip_count, closed_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (billing_month, vehicle_type_id) DO UPDATE SET
  total_vehicles = excluded.total_vehicles,
  total_cash_count = excluded.total_cash_count,
  total_cash_amount = excluded.total_cash_amount,
  total_qris_count = excluded.total_qris_count,
  total_qris_amount = excluded.total_qris_amount,
  total_vip_count = excluded.total_vip_count,
  closed_at = excluded.closed_at
WHERE monthly_summaries.total_vehicles != excluded.total_vehicles
   OR monthly_summaries.total_cash_count != excluded.total_cash_count
   OR monthly_summaries.total_cash_amount != excluded.total_cash_amount
   OR monthly_summaries.total_qris_count != excluded.total_qris_count
   OR monthly_summaries.total_qris_amount != excluded.total_qris_amount
   OR monthly_summaries.total_vip_count != excluded.total_vip_count;
```

### 3. Safe `DB.batch()` Chunking

Keep batch chunks at `<= 25-40` statements to stay well below D1's 100 bind-parameter limit per statement and avoid oversized batch payloads.

```ts
const D1_MAX_BATCH_STATEMENTS = 35;

for (let start = 0; start < statements.length; start += D1_MAX_BATCH_STATEMENTS) {
  const chunk = statements.slice(start, start + D1_MAX_BATCH_STATEMENTS);
  await context.env.DB.batch(chunk);
}
```

### 4. Local-First Caching for High-Frequency POS / Lookup Screens

- Load active items/catalog once into memory, IndexedDB (Dexie), or versioned `localStorage`.
- Run text search and barcode/plate filtering 100% locally in React (`useMemo`) = **0 D1 queries per keystroke**.
- Mutate local state optimistically or post-response and provide an explicit **Refresh** button.

### 5. Server-Side Pagination, Debounce, & Anti N+1

- Admin tables MUST debounce search inputs by `>= 400ms` and paginate via `LIMIT ? OFFSET ?` with a batched `SELECT COUNT(*)`.
- Prefer index-friendly prefix range scans (`col >= ? AND col < ? || '\uffff'`) over leading-wildcard `LIKE '%...%'`.
- Replace N+1 loops and per-row correlated subqueries with batched `WHERE fk IN (...) GROUP BY fk` queries executed via `DB.batch()`.
- Support lightweight query modes (e.g. `?active_only=1`) for app startup so boot requests never pull full history tables.

### 6. Index Audit & Local Isolation

- Create ordered composite indexes matching `WHERE` + `ORDER BY` clauses (e.g. `(billing_month, status, entry_time DESC)` and `(exit_shift_id, status)`).
- Drop redundant single-column indexes already covered by a composite index's leading column (e.g. drop `(status)` when `(status, entry_time DESC)` exists) and avoid standalone low-cardinality boolean/status indexes (`is_active`, `review_status`) to prevent index write amplification.
- Always apply and test migrations locally:
  ```powershell
  npx wrangler d1 migrations apply <database_name> --local
  ```
  Never run `--remote` without explicit user authorization.

---

## Empirical Verification Protocol

Before marking any D1 optimization complete, capture empirical output for:
1. Backend type-check: `npm run typecheck:functions`
2. Frontend build & type-check: `npm run build`
3. Local migration apply (when schema/indexes change): `npx wrangler d1 migrations apply <database_name> --local`
4. GSD structure validation (when rules/skills change): `.\scripts\validate-skills.ps1` and `.\scripts\validate-all.ps1` (or `.sh` on Bash)
