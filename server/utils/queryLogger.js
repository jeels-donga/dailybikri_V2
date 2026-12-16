import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

const queryContext = new AsyncLocalStorage();
let queryLoggingEnabled = false;

function parseEnabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

export function isQueryLoggingEnabled(env = process.env) {
  return parseEnabled(env.MONGOOSE_DEBUG) || parseEnabled(env.QUERY_LOG);
}

function formatArgs(methodArgs) {
  return methodArgs
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      try {
        const json = JSON.stringify(arg);
        return json && json.length > 240 ? `${json.slice(0, 240)}...` : json;
      } catch {
        return String(arg);
      }
    })
    .filter(Boolean)
    .join(' ');
}

export function enableQueryLogging(app, env = process.env) {
  if (!isQueryLoggingEnabled(env)) return false;
  if (queryLoggingEnabled) return true;
  queryLoggingEnabled = true;

  mongoose.set('debug', (collectionName, methodName, ...methodArgs) => {
    const ctx = queryContext.getStore();
    if (ctx) ctx.count += 1;
    const detail = formatArgs(methodArgs);
    console.log(`[mongo] ${collectionName}.${methodName}${detail ? ` ${detail}` : ''}`);
  });

  if (app && typeof app.use === 'function') {
    app.use((req, res, next) => {
      queryContext.run({ count: 0 }, () => {
        const startedAt = Date.now();
        res.on('finish', () => {
          const ctx = queryContext.getStore();
          const count = ctx ? ctx.count : 0;
          console.log(
            `[query-count] ${req.method} ${req.originalUrl} status=${res.statusCode} queries=${count} ms=${Date.now() - startedAt}`
          );
        });
        next();
      });
    });
  }

  return true;
}
