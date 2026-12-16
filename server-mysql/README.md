# DailyBikri MySQL Backend (`server-mysql/`)

Parallel MySQL 8.x backend for DailyBikri running side-by-side with the existing MongoDB backend (`server/`).

**MongoDB code untouched:** `server/`, `server.js`, `api/index.js`, `scripts/migrations/`, `src/`, `mobile/`, and existing `test/` files have **not** been modified or deleted. The MySQL server runs on port **`5002`** by default while MongoDB stays on port **`5001`**.

## 1. Environment Variables

Set either `MYSQL_URL` (preferred for managed MySQL like Railway, PlanetScale, Aiven, RDS) **or** individual variables in `.env`:

```env
# Option A: Connection URI
MYSQL_URL=mysql://root:password@127.0.0.1:3306/dailybikri

# Option B: Individual vars
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=your_password
MYSQL_DATABASE=dailybikri

# Optional
MYSQL_SERVER_PORT=5002      # API server port (overrides PORT=5001 so Mongo & MySQL run side-by-side)
MYSQL_SSL=false             # set true if your host requires TLS
MYSQL_MAX_POOL_SIZE=15      # default: 15 locally, 5 on serverless
MYSQL_DEBUG=false           # set true to log per-request query counts
JWT_SECRET=...              # same secret as Mongo backend for seamless testing
```

## 2. Create Schema (Migrations)

Dry run (no database required):
```bash
node server-mysql/migrations/run.js
```

Apply schema (creates 48 InnoDB `utf8mb4_unicode_ci` tables + `_mysql_migrations` tracker):
```bash
node server-mysql/migrations/run.js --apply
```

## 3. Seed Default Admin (Optional for fresh DB)

```bash
node server-mysql/migrations/seed.js
```

## 4. Copy Existing MongoDB Data (Read-Only)

`mongoToMysql.js` only reads from MongoDB (`.find().lean()`) — it never writes or deletes anything in MongoDB. It preserves 24-hex ObjectIds into `CHAR(24)` keys so web & mobile ID checks keep working unchanged.

```bash
# 1. Inspect counts only (dry run)
node server-mysql/migrations/mongoToMysql.js

# 2. Copy all collections + child tables + verify counts
node server-mysql/migrations/mongoToMysql.js --apply

# 3. Re-verify row counts anytime
node server-mysql/migrations/mongoToMysql.js --verify
```

## 5. Run Side-by-Side on Port `5002`

```bash
node server-mysql/index.js
```

Health check:
- `GET http://localhost:5002/api/health` → `{ success: true, status: "ok", databaseEngine: "mysql" }`
- `GET http://localhost:5002/api/ready` → verifies live MySQL connection with `SELECT 1`

## 6. Verification Tests (No Live MySQL Required)

```bash
node server-mysql/test/schema-and-routes.test.js
```

Checks:
- SQL schema splits cleanly into 48 `CREATE TABLE` statements with `utf8mb4_unicode_ci` and `CHAR(24)` PKs.
- Route parity against `server/index.js` (every `method + path` endpoint matched).
- Core repository/service transactions with an in-memory mock pool.
- Express app boot via HTTP (`GET /api/health`, `/api/pricing`, `/api/support`, `/api/auth/config`, 401 auth checks).

## 7. Cutover Checklist (Only After Live MySQL Verification)

1. Provision MySQL 8.x instance and run `run.js --apply`.
2. Run `mongoToMysql.js --apply` and confirm zero row-count mismatches.
3. Start `node server-mysql/index.js` on `:5002` and test key flows (Login, Products, Units/IMEI, Invoice Create/Edit/Delete, Sell Return, Customer Khata, Purchases, Expenses, Cash & Bank, Chart of Accounts/Journal, Rojgar, Subscriptions).
4. Point frontend/mobile `VITE_API_URL` to `:5002` for staging validation.
5. Only after production verification, update `server.js` / `api/index.js` and decide when to retire MongoDB code.
