// Small text helpers shared by the pages. They touch no page, so the tests can load them.
const pad = (n) => String(n).padStart(2, '0');

// Whole hours and minutes, with the minutes rounded before the hours are split off, so 7,190 s is 2 h 0 min
// and never 1 h 60 min.
export function hoursMinutes(sec) {
  const total = Math.round(Math.max(0, sec) / 60);
  return [Math.floor(total / 60), total % 60];
}

// "1h 05m", or "45 min" under an hour.
export function fmtDuration(sec) {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const [hrs, mins] = hoursMinutes(sec);
  return hrs ? `${hrs}h ${pad(mins)}m` : `${mins} min`;
}

// "7h 30m" even under an hour ("0h 45m"), for sleep and other nightly figures.
export function fmtHm(sec) {
  const [hrs, mins] = hoursMinutes(sec);
  return `${hrs}h ${pad(mins)}m`;
}

// The same time read aloud: "7 hours 30 minutes".
export function spokenHm(sec) {
  const [hrs, mins] = hoursMinutes(sec);
  return [hrs ? count(hrs, 'hour') : null, mins || !hrs ? count(mins, 'minute') : null].filter(Boolean).join(' ');
}

// h:mm:ss, with the seconds rounded first so 4,079.7 s is 1:08:00 and never 1:07:60.
export function clock(sec) {
  if (sec == null || !Number.isFinite(sec)) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

// m:ss, with the seconds rounded first.
export function minSec(sec) {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

// The word for a number of things: plural(1, 'day') is "day", plural(3, 'day') is "days".
export const plural = (n, one, many = `${one}s`) => (Number(n) === 1 ? one : many);
// The number and its word: count(1, 'activity', 'activities') is "1 activity".
export const count = (n, one, many) => `${typeof n === 'number' ? n.toLocaleString() : n} ${plural(n, one, many)}`;

// Up to two initials for a stand-in picture: "Maya Rivera" is "MR", "theo" is "T".
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
  return picked.map((w) => [...w][0].toUpperCase()).join('');
}

// A workout's time as a stopwatch shows it: "49:36", or "1:02:15" from an hour up.
export const stopwatch = (sec) => (sec >= 3600 ? clock(sec) : minSec(sec));

// When a workout happened, as a feed card says it: "Today at 7:05 AM", "Yesterday", "Wed at 12:30 PM",
// or the date for anything a week old or more. `date` is the local day (YYYY-MM-DD), `time` its local
// start (HH:MM), when it is known.
export function feedWhen(date, time, { now = new Date(), locale, fmtDate = (d) => d } = {}) {
  const [y, m, d] = String(date).split('-').map(Number);
  const day = new Date(y, m - 1, d, 12);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const ago = Math.round((today - day) / 86400000);
  const label = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago > 1 && ago < 7 ? day.toLocaleDateString(locale, { weekday: 'short' }) : fmtDate(date);
  const hm = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!hm) return label;
  return `${label} at ${new Date(y, m - 1, d, Number(hm[1]), Number(hm[2])).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`;
}
