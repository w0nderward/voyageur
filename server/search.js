// Search over a person's own activities: every word has to match the name, sport, date or month. A word that
// names a month ("mar", "march") finds that month's activities and also names that contain it ("Marathon").
// `filter` narrows the list before the limit, so filters on the page never cut results short.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function searchActivities(list, text, { limit = 100, filter = null } = {}) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const out = [];
  for (let i = list.length - 1; i >= 0 && out.length < limit; i--) {
    const a = list[i];
    if (filter && !filter(a)) continue;
    const hay = `${a.name || ''} ${a.sport} ${a.sport_raw || ''} ${a.local_date}`.toLowerCase();
    const month = Number(a.local_date.slice(5, 7)) - 1;
    const ok = words.every((w) => {
      const m = FULL.indexOf(w) >= 0 ? FULL.indexOf(w) : MONTHS.indexOf(w);
      return (m >= 0 && m === month) || hay.includes(w);
    });
    if (ok) out.push(a);
  }
  return out;
}

// "Imported from" filter as two substrings that must both appear in an activity's sources ('' matches anything).
export function sourcePair(source) {
  return { garmin: ['garmin', ''], apple: ['apple', ''], manual: ['manual', ''], both: ['garmin', 'apple'] }[source] || ['', ''];
}
