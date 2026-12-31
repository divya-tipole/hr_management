export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(message) {
  throw new HttpError(400, message);
}

// Local server date (set TZ=Asia/Kolkata in production) so "today" matches the office day.
export function today(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function found(rows, label) {
  if (!rows.length) throw new HttpError(404, `${label} not found.`);
  return rows[0];
}

export function requiredText(value, label, max) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) fail(`${label} must have 1-${max} characters.`);
  return text;
}

export function optionalText(value, label, max) {
  if (value == null) return null;
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const text = value.trim();
  if (text.length > max) fail(`${label} must have at most ${max} characters.`);
  return text || null;
}

export function recordId(value, label = 'ID') {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text) || Number(text) > 2147483647) {
    fail(`Invalid ${label}.`);
  }
  return Number(text);
}

export function isoDate(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${label} must be a valid date.`);
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 2000 || year > 2100 || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day
  ) {
    fail(`${label} must be a valid date.`);
  }
  return value;
}

export function daysBetween(start, end) {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
}

export function clockTime(value, label) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    fail(`${label} must be a time like 09:30.`);
  }
  return value;
}

export function choice(value, label, options) {
  if (!options.includes(value)) fail(`${label} must be one of: ${options.join(', ')}.`);
  return value;
}

export function payMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) fail('Month must look like 2026-12.');
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) fail('Month must be between 2000 and 2100.');
  return `${value}-01`;
}

export function amount(value, label) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > 99999999.99) {
    fail(`${label} must be between 0 and 99,999,999.99.`);
  }
  return Math.round(number * 100) / 100;
}

export function optionalDate(value, label) {
  return value == null || value === '' ? null : isoDate(value, label);
}

export function optionalChoice(value, label, options) {
  return value == null || value === '' ? null : choice(value, label, options);
}

// Optional value that must match a pattern after removing spaces (and dashes when strip is set).
export function optionalCode(value, label, pattern, { upper = false, strip = /\s/g } = {}) {
  const text = optionalText(value, label, 40);
  if (text === null) return null;
  const cleaned = upper ? text.replace(strip, '').toUpperCase() : text.replace(strip, '');
  if (!pattern.test(cleaned)) fail(`Enter a valid ${label}.`);
  return cleaned;
}

export function optionalEmail(value, label) {
  const text = optionalText(value, label, 254);
  if (text !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) fail(`Enter a valid ${label.toLowerCase()}.`);
  return text?.toLowerCase() ?? null;
}

export function queryValue(req, name) {
  const value = req.query[name];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') fail(`Invalid ${name} filter.`);
  return value;
}

export function idParam(label) {
  return (req, _res, next, raw) => {
    try {
      req.recordId = recordId(raw, label);
      next();
    } catch (error) {
      next(error);
    }
  };
}
