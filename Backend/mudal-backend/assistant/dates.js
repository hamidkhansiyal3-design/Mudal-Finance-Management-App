// Timezone-aware date helpers (no dependencies).

const safeTz = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
};

const partsIn = (date, tz) => {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
};

const offsetMs = (date, tz) => {
  const p = partsIn(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
};

// The instant at which local midnight of y-m-d happens in `tz`. Month/day may overflow.
const zonedMidnight = (y, m, d, tz) => {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(new Date(guess), tz);
  t = guess - offsetMs(new Date(t), tz);
  return new Date(t);
};

const pad = (n) => String(n).padStart(2, '0');
const ymd = (date, tz) => {
  const p = partsIn(date, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
};

const parseYMD = (str) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return { y, m: mo, d };
};

// Stored date for a transaction on a calendar day: "now" if it is today, else local noon.
const dateForDay = (str, now, tz) => {
  const p = parseYMD(str);
  if (!p) return null;
  if (ymd(now, tz) === `${p.y}-${pad(p.m)}-${pad(p.d)}`) return now;
  return new Date(zonedMidnight(p.y, p.m, p.d, tz).getTime() + 12 * 3600 * 1000);
};

const PERIODS = ['today', 'yesterday', 'last_7_days', 'last_30_days', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'last_year', 'all_time'];

// Returns { start: Date|null, end: Date, label }. `end` is exclusive.
const periodRange = (period, now, tz) => {
  const p = partsIn(now, tz);
  const day = (dy, dm, dd) => zonedMidnight(dy, dm, dd, tz);
  const dow = (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7; // Monday = 0
  const monthName = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  switch (period) {
    case 'today': return { start: day(p.y, p.m, p.d), end: day(p.y, p.m, p.d + 1), label: 'today' };
    case 'yesterday': return { start: day(p.y, p.m, p.d - 1), end: day(p.y, p.m, p.d), label: 'yesterday' };
    case 'last_7_days': return { start: day(p.y, p.m, p.d - 6), end: day(p.y, p.m, p.d + 1), label: 'the last 7 days' };
    case 'last_30_days': return { start: day(p.y, p.m, p.d - 29), end: day(p.y, p.m, p.d + 1), label: 'the last 30 days' };
    case 'this_week': return { start: day(p.y, p.m, p.d - dow), end: day(p.y, p.m, p.d - dow + 7), label: 'this week' };
    case 'last_week': return { start: day(p.y, p.m, p.d - dow - 7), end: day(p.y, p.m, p.d - dow), label: 'last week' };
    case 'this_month': return { start: day(p.y, p.m, 1), end: day(p.y, p.m + 1, 1), label: `this month (${monthName(p.y, p.m)})` };
    case 'last_month': {
      const lm = new Date(Date.UTC(p.y, p.m - 2, 1));
      return { start: day(p.y, p.m - 1, 1), end: day(p.y, p.m, 1), label: `last month (${monthName(lm.getUTCFullYear(), lm.getUTCMonth() + 1)})` };
    }
    case 'this_year': return { start: day(p.y, 1, 1), end: day(p.y + 1, 1, 1), label: `this year (${p.y})` };
    case 'last_year': return { start: day(p.y - 1, 1, 1), end: day(p.y, 1, 1), label: `last year (${p.y - 1})` };
    default: return { start: null, end: new Date(now.getTime() + 1), label: 'all time' };
  }
};

module.exports = { safeTz, partsIn, ymd, parseYMD, dateForDay, periodRange, zonedMidnight, PERIODS };
