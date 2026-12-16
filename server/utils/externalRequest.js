export const EXTERNAL_TIMEOUTS = {
  sms: 10000,
  smtp: 10000,
  smtpConnection: 5000,
  smtpGreeting: 5000,
  smtpSocket: 10000,
  clerk: 5000,
  s3Read: 5000,
  s3Delete: 8000,
  s3Write: 15000,
  upstreamApk: 2500,
  remoteImage: 5000
};

export const EXTERNAL_RETRY = {
  attempts: 2,
  baseDelayMs: 300
};

export function createExternalTimeoutError(label, timeoutMs) {
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  const err = new Error(`${label} did not respond within ${seconds} seconds. Please try again.`);
  err.name = 'TimeoutError';
  err.code = 'ETIMEDOUT';
  err.isExternalTimeout = true;
  return err;
}

export function withTimeout(operation, timeoutMs, label = 'External request') {
  const promise = typeof operation === 'function' ? Promise.resolve().then(operation) : Promise.resolve(operation);
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(createExternalTimeoutError(label, timeoutMs)), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function isRetryableExternalError(err) {
  if (!err) return false;
  if (err.isExternalTimeout || err.name === 'TimeoutError' || err.name === 'AbortError') return true;

  const code = String(err.code || err.cause?.code || '').toUpperCase();
  if (
    [
      'ETIMEDOUT',
      'ECONNABORTED',
      'ECONNRESET',
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'EAI_AGAIN',
      'ENOTFOUND',
      'EPIPE',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_SOCKET'
    ].includes(code)
  ) {
    return true;
  }

  const status = Number(err.status || err.statusCode || err.$metadata?.httpStatusCode || 0);
  if (status === 408 || status === 429 || status >= 500) return true;

  const reason = String(err.reason || '').toLowerCase();
  if (reason === 'jwk-remote-failed-to-load' || reason === 'jwk-failed-to-load') return true;

  return false;
}

export async function retryExternalCall(
  operation,
  {
    timeoutMs,
    label = 'External request',
    maxAttempts = EXTERNAL_RETRY.attempts,
    baseDelayMs = EXTERNAL_RETRY.baseDelayMs,
    shouldRetry = isRetryableExternalError,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  } = {}
) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await withTimeout(operation, timeoutMs, label);
    } catch (err) {
      const canRetry = attempt < maxAttempts && shouldRetry(err, attempt);
      if (!canRetry) throw err;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}
