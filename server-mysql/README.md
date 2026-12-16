# DailyBikri MySQL Backend (`server-mysql/`)

MySQL 8.x backend for DailyBikri (active entrypoint via `server.js`, `api/index.js`, and `package.json`).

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
MYSQL_SERVER_PORT=5002      # API server port (overrides PORT)
MYSQL_SSL=false             # set true if your host requires TLS
MYSQL_MAX_POOL_SIZE=15      # default: 15 locally, 5 on serverless
MYSQL_DEBUG=false           # set true to log per-request query counts
JWT_SECRET=...              # required >= 16 chars in production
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

## 4. Run Locally

```bash
node server-mysql/index.js
```

Health check:
- `GET http://localhost:5002/api/health` → `{ success: true, status: "ok", databaseEngine: "mysql" }`
- `GET http://localhost:5002/api/ready` → verifies live MySQL connection with `SELECT 1`

## 5. Verification Tests (No Live MySQL Required)

```bash
node server-mysql/test/schema-and-routes.test.js
```

Checks:
- SQL schema splits cleanly into 48 `CREATE TABLE` statements with `utf8mb4_unicode_ci` and `CHAR(24)` PKs.
- Core repository/service transactions with an in-memory mock pool.
- Express app boot via HTTP (`GET /api/health`, `/api/pricing`, `/api/support`, `/api/auth/config`, 401 auth checks).
