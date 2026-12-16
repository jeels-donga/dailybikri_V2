export function parseDateOrNow(inputDate) {
  if (!inputDate) return new Date();
  const raw = String(inputDate).trim();
  const d = new Date(raw.includes('T') ? raw : `${raw}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
