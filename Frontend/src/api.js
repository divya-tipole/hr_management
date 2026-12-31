async function request(path, init) {
  const response = await fetch(`/api${path}`, init);
  const data = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status}).`);
  return data;
}

export function api(path, { body, ...options } = {}) {
  const init = { ...options };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  return request(path, init);
}

// Sends a file as the raw request body (PDF documents, biometric logs).
export function upload(path, file, contentType) {
  return request(path, { method: 'POST', headers: { 'Content-Type': contentType }, body: file });
}

export const documentUrl = (id) => `/api/documents/${id}/file`;
export const maxPdfBytes = 5 * 1024 * 1024;

export function localDate(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const currentMonth = () => localDate().slice(0, 7);

export function shiftDate(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const fullName = (person) => `${person.first_name} ${person.last_name}`;

export function formatDate(iso, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', options);
}

export function formatMonth(month) {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
});
export const money = (value) => currency.format(value);
