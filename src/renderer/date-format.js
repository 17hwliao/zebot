const SECONDS_CUTOFF = 100_000_000_000;

export function formatThreadDate(
  value,
  { locale = 'zh-CN', timeZone } = {},
) {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  if (typeof value === 'string' && !value.trim()) return '';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return '';
  const milliseconds = Math.abs(numeric) < SECONDS_CUTOFF ? numeric * 1000 : numeric;
  const date = new Date(milliseconds);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  });
}
