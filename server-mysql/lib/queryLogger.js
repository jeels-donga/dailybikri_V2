import { getQueryLogCount, runWithQueryLogContext } from '../config/db.js';

export function enableQueryLogging(app, env = process.env) {
  const flag = String(env.MYSQL_DEBUG || env.QUERY_LOG || '').trim().toLowerCase();
  if (!['1', 'true', 'yes', 'on'].includes(flag)) return false;

  if (app && typeof app.use === 'function') {
    app.use((req, res, next) => {
      runWithQueryLogContext(() => {
        const startedAt = Date.now();
        res.on('finish', () => {
          console.log(
            `[mysql-query-count] ${req.method} ${req.originalUrl} status=${res.statusCode} queries=${getQueryLogCount()} ms=${Date.now() - startedAt}`
          );
        });
        next();
      });
    });
  }
  return true;
}
