export function isDuplicateKeyError(err) {
  return err?.code === 'ER_DUP_ENTRY' || Number(err?.errno) === 1062;
}

export function isForeignKeyError(err) {
  return (
    err?.code === 'ER_NO_REFERENCED_ROW_2' ||
    err?.code === 'ER_ROW_IS_REFERENCED_2' ||
    Number(err?.errno) === 1451 ||
    Number(err?.errno) === 1452
  );
}

export function createHttpError(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

export function mapDbError(err, fallbackMessage = 'Database operation failed.') {
  if (err?.status) return err;
  if (isDuplicateKeyError(err)) {
    return createHttpError(409, 'A record with the same unique value already exists.', {
      code: 'ER_DUP_ENTRY'
    });
  }
  if (isForeignKeyError(err)) {
    return createHttpError(400, 'Referenced record does not exist or is still in use.');
  }
  return createHttpError(500, err?.message || fallbackMessage);
}
