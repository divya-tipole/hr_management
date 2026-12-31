// Parses attendance logs exported from eSSL devices (USB "attlog.dat") or eTimeTrack CSV/Excel-as-CSV.
// Each useful line starts with the enrollment ID followed by a date and time, e.g.
//   "     12\t2026-12-01 09:58:12\t1\t0\t1\t0"  or  "12,01/12/2026,09:58"

const datePatterns = [
  [/^(\d{4})-(\d{2})-(\d{2})$/, (m) => `${m[1]}-${m[2]}-${m[3]}`],
  [/^(\d{2})[-/.](\d{2})[-/.](\d{4})$/, (m) => `${m[3]}-${m[2]}-${m[1]}`],
];

function parseDate(text) {
  for (const [pattern, format] of datePatterns) {
    const match = pattern.exec(text);
    if (match) return format(match);
  }
  return null;
}

function parseTime(text) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}:${match[3] ?? '00'}`;
}

function validDate(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso);
}

export const normalizeBiometricId = (value) => String(value).trim().replace(/^0+(?=\d)/, '');

export function parseAttendanceLog(text) {
  const punches = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields = line.trim().split(/\t|,|;/).map((field) => field.trim().replace(/^"|"$/g, ''));
    let date = null;
    let time = null;
    const [stamp, maybeTime] = [fields[1] ?? '', fields[2] ?? ''];
    const combined = /^(\S+)[ T](\S+)$/.exec(stamp);
    if (combined) {
      date = parseDate(combined[1]);
      time = parseTime(combined[2]);
    } else {
      date = parseDate(stamp);
      time = parseTime(maybeTime);
    }
    if (!/^\d{1,20}$/.test(fields[0]) || !date || !time || !validDate(date)) {
      skipped += 1;
      continue;
    }
    punches.push({ biometric_id: normalizeBiometricId(fields[0]), punch_time: `${date} ${time}` });
  }
  return { punches, skipped };
}
