// Your data out: every activity as a spreadsheet file, and one route as a GPX track.
const COLUMNS = ['date', 'time', 'sport', 'kind', 'name', 'distance', 'duration_s', 'elevation', 'avg_hr', 'kcal', 'sources', 'tags', 'notes'];

// A cell that starts with = + - or @ would run as a formula in a spreadsheet, so it gets a leading apostrophe.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function csvOf(activities, units = 'mi') {
  const d = units === 'km' ? 1000 : 1609.344;
  const rows = activities.map((a) => [a.local_date, a.local_time, a.sport, a.kind, a.name, a.distance_m == null ? '' : (a.distance_m / d).toFixed(3), a.duration_s == null ? '' : Math.round(a.duration_s),
    a.elevation_m == null ? '' : Math.round(a.elevation_m), a.avg_hr == null ? '' : Math.round(a.avg_hr), a.kcal == null ? '' : Math.round(a.kcal), a.sources, a.tags, a.notes]);
  const head = COLUMNS.map((c) => (c === 'distance' ? `distance_${units}` : c === 'elevation' ? 'elevation_m' : c));
  return `${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

// points are [seconds since start, lat, lon, metres, elevation, heart rate]. Points without a position (indoors,
// or while the watch had no signal) are left out rather than written as 0,0 off the coast of Africa.
export const hasPosition = (p) => p[1] != null && p[2] != null && Number.isFinite(Number(p[1])) && Number.isFinite(Number(p[2]));

export function gpxOf(activity, points) {
  const pts = points.filter(hasPosition).map((p) => {
    const t = new Date((activity.start_utc + p[0]) * 1000).toISOString();
    const hr = p[5] > 0 ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${Math.round(p[5])}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : '';
    const ele = p[4] != null && Number.isFinite(Number(p[4])) ? `<ele>${Number(p[4]).toFixed(1)}</ele>` : '';
    return `<trkpt lat="${Number(p[1]).toFixed(6)}" lon="${Number(p[2]).toFixed(6)}">${ele}<time>${t}</time>${hr}</trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Voyageur" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">\n<trk><name>${esc(activity.name || activity.sport)}</name><trkseg>\n${pts.join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}
