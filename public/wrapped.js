// Year in review: a full-screen story you tap through, ending in a shareable image.
// Tap right / left (or arrow keys) to move, hold to pause, Esc to close.
import { framed } from './axes.js';
import { count as countOf } from './format.js';

const APP_NAME = document.title || 'Voyageur';
const SPORT = { run: 'Running', ride: 'Cycling', swim: 'Swimming', walk: 'Walking', hike: 'Hiking', strength: 'Strength', yoga: 'Yoga', row: 'Paddling', ski: 'Snow sports', cardio: 'Cardio', other: 'Other' };
const SPORT_ICON = { run: '🏃', ride: '🚴', swim: '🏊', walk: '🚶', hike: '🥾', strength: '🏋️', yoga: '🧘', row: '🚣', ski: '⛷️', cardio: '❤️', other: '✨' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
const TIME_LABEL = {
  morning: ['🌅', 'Morning person', 'Most of your sessions started before 11am.'],
  afternoon: ['☀️', 'Afternoon regular', 'The middle of the day was your favourite time to move.'],
  evening: ['🌇', 'Golden-hour crew', 'You did most of your training between 5 and 9pm.'],
  night: ['🌙', 'After-dark athlete', 'While others slept, you trained.'],
};
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

// A number that counts up when its slide appears.
function count(value, fmt = (n) => Math.round(n).toLocaleString()) {
  const el = h('span', { class: 'w-count' }, fmt(value));
  el.dataset.count = String(value);
  el._fmt = fmt;
  return el;
}
function runCounters(root) {
  for (const el of root.querySelectorAll('.w-count')) {
    const to = Number(el.dataset.count);
    if (reduceMotion || !Number.isFinite(to)) { el.textContent = el._fmt(to); continue; }
    const t0 = performance.now();
    const dur = 1400;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - (1 - p) ** 3;
      el.textContent = el._fmt(to * e);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

const ridges = () => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 400 200');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'w-ridges');
  svg.setAttribute('aria-hidden', 'true');
  for (const [i, d] of [
    'M0 150 L40 120 L80 140 L130 90 L170 125 L220 70 L270 115 L310 95 L360 130 L400 110 L400 200 L0 200 Z',
    'M0 170 L50 145 L100 160 L150 125 L200 155 L250 120 L300 150 L350 135 L400 155 L400 200 L0 200 Z',
    'M0 185 L60 170 L120 180 L180 160 L240 178 L300 165 L360 180 L400 172 L400 200 L0 200 Z',
  ].entries()) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', `w-ridge w-ridge-${i + 1}`);
    svg.append(p);
  }
  return svg;
};

function bars(values, { labels = [], highlight = -1, x, y, top } = {}) {
  const max = Math.max(1, ...values);
  return framed(h, h('div', { class: 'w-bars' }, values.map((v, i) => h('div', { class: `w-bar${i === highlight ? ' hot' : ''}` },
    h('div', { class: 'w-bar-fill', style: `--h:${Math.max(3, (v / max) * 100).toFixed(1)}%; --d:${i * 60}ms` }),
    h('span', {}, labels[i] || '')))), { x, y: `${y} (tallest bar: ${top(max)})` });
}

const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const plus = (n) => (n > 0 ? `+${n}` : `${n}`);
const DIST_LABEL = { run: 'Run', ride: 'Bike', walk: 'Walk', hike: 'Hike', other: 'Other' };
const DIST_ICON = { run: '🏃', ride: '🚴', walk: '🚶', hike: '🥾', other: '✨' };
const clock = (sec) => {
  const s = Math.round(sec);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};
const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function distanceList(w, f) {
  const rows = w.distanceBySport || [];
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.distance_m));
  return h('ol', { class: 'w-rank w-dist w-rise d3' }, rows.map((r) => h('li', {},
    h('span', {}, `${DIST_ICON[r.sport]} ${DIST_LABEL[r.sport]}`),
    h('span', { class: 'w-rank-bar' }, h('span', { style: `--w:${Math.max(4, (r.distance_m / max) * 100).toFixed(1)}%` })),
    h('span', {}, f.distText(r.distance_m)))));
}

function raceRow(race, i, f) {
  const line = (label, e, badge) => h('div', { class: 'w-race-line' },
    h('span', { class: 'w-card-label' }, label),
    h('span', { class: 'w-race-time' }, `${e.estimated ? '≈' : ''}${clock(e.time_s)}`),
    h('span', { class: 'w-card-sub' }, `${shortDate(e.date)}${e.estimated ? ` · in a ${f.distText(e.distance_m)} run` : ''}`),
    badge ? h('span', { class: 'w-badge' }, badge) : null);
  return h('div', { class: `w-card w-race w-rise d${i + 1}` },
    h('div', { class: 'w-race-head' }, h('strong', {}, race.label), h('span', { class: 'w-card-sub' }, `${race.count} ${race.count === 1 ? 'run' : 'runs'}`)),
    line('First', race.first, race.first.firstOnRecord ? 'First on record' : null),
    line('Fastest', race.fastest, race.fastest.bestOnRecord ? 'Best on record' : null));
}

export function buildSlides(w, f) {
  const t = w.totals;
  const S = [];
  const slide = (theme, ...kids) => S.push({ theme, node: h('div', { class: 'w-inner' }, ...kids) });
  const km = t.distance_m / 1000;
  const hours = t.duration_s / 3600;

  slide(1,
    h('p', { class: 'w-kicker' }, w.name ? `${w.name.split(' ')[0]}’s year` : 'Your year'),
    h('h1', { class: 'w-huge w-rise' }, String(w.year)),
    h('p', { class: 'w-lead w-rise d2' }, w.complete ? 'Here’s your year in motion.' : 'Here’s your year in motion so far.'),
    h('p', { class: 'w-hint w-rise d4' }, 'Tap to continue'));

  slide(2,
    h('p', { class: 'w-kicker' }, 'You showed up'),
    h('div', { class: 'w-big' }, count(t.active_days), h('small', {}, ' days')),
    h('p', { class: 'w-lead w-rise d2' }, `for ${countOf(t.sessions, 'session')}.`),
    w.weeksElapsed > 4 ? h('p', { class: 'w-note w-rise d3' }, `You were active in ${w.activeWeeks} of ${w.weeksElapsed} weeks.`) : null,
    w.sources.merged ? h('p', { class: 'w-fine w-rise d4' }, `${w.sources.merged} of them were recorded by both Garmin and Apple. We counted each once.`) : null);

  if (km >= 1) {
    const dist = f.dist(t.distance_m);
    const line = km >= 4500 ? `Enough to cross the USA coast to coast ${(km / 4500).toFixed(1)} times.`
      : km >= 42.195 ? `That’s ${Math.floor(km / 42.195).toLocaleString()} marathons back to back.`
        : 'Every one of them counted.';
    slide(4,
      h('p', { class: 'w-kicker' }, 'You covered'),
      h('div', { class: 'w-big' }, count(dist.value, (n) => Math.round(n).toLocaleString()), h('small', {}, ` ${dist.unit}`)),
      h('p', { class: 'w-lead w-rise d2' }, line),
      distanceList(w, f));
  }

  const D = w.distance;
  if (D) {
    const mile = f.dist(1609.344).unit === 'mi';
    const unitM = mile ? 1609.344 : 1000;
    const unit = mile ? 'mi' : 'km';
    const bmD = D.bestMonth;
    slide(6,
      h('p', { class: 'w-kicker' }, 'Your farthest month'),
      h('h2', { class: 'w-title w-rise' }, MONTHS[bmD.index]),
      h('p', { class: 'w-lead w-rise d2' }, `${f.distText(bmD.distance_m)} that month. ${f.distText(D.perWeek_m)} in an average active week.`),
      bars(w.months.map((m) => m.distance_m), { labels: MONTHS.map((m) => m[0]), highlight: bmD.index, x: 'Month', y: 'Distance', top: (v) => f.distText(v) }));

    const paceCard = (label, icon, big, ...subs) => h('div', { class: 'w-card w-rise' }, h('div', { class: 'w-card-label' }, `${icon} ${label}`), h('div', { class: 'w-card-value' }, big), subs.filter(Boolean).map((sub) => h('div', { class: 'w-card-sub' }, sub)));
    const weekLine = (kind, e) => (e && e.bestWeek ? `Biggest ${kind} week: ${f.distText(e.bestWeek.distance_m)}, week of ${shortDate(e.bestWeek.start)}` : null);
    const cards = [];
    if (D.run && D.run.distance_m >= 1000) {
      const pace = D.run.duration_s / (D.run.distance_m / unitM);
      cards.push(paceCard('Running', '🏃', `${clock(pace)} /${unit}`, `average pace over ${f.distText(D.run.distance_m)} · longest run ${f.distText(D.run.longest_m)}`, weekLine('running', D.run)));
    }
    if (D.ride && D.ride.distance_m >= 1000) {
      const speed = (D.ride.distance_m / unitM) / (D.ride.duration_s / 3600);
      cards.push(paceCard('Cycling', '🚴', `${speed.toFixed(1)} ${mile ? 'mph' : 'km/h'}`, `average speed over ${f.distText(D.ride.distance_m)} · longest ride ${f.distText(D.ride.longest_m)}`, weekLine('riding', D.ride)));
    }
    if (cards.length) slide(7, h('p', { class: 'w-kicker' }, 'Pace and power'), h('div', { class: 'w-cards' }, cards));

    const marks = [100, 250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000].filter((n) => n * unitM <= D.total_m)
      .map((n) => ({ n, date: D.cumulative.find(([, m]) => m >= n * unitM)?.[0] })).filter((x) => x.date).slice(-5);
    if (marks.length) {
      slide(2,
        h('p', { class: 'w-kicker' }, 'Distance milestones'),
        h('ol', { class: 'w-rank w-dist w-rise d2' }, marks.map((x) => h('li', {},
          h('span', { style: 'white-space:nowrap' }, `🏁 ${x.n.toLocaleString()}\u00a0${unit}`),
          h('span', { class: 'w-rank-bar' }, h('span', { style: `--w:${Math.max(4, ((x.n * unitM) / D.total_m) * 100).toFixed(1)}%` })),
          h('span', {}, shortDate(x.date))))),
        h('p', { class: 'w-fine w-rise d4' }, 'The day your total distance, all sports together, passed each round number.'));
    }
  }

  const finish = new Date(Date.UTC(w.year, 0, 1) + t.duration_s * 1000);
  slide(3,
    h('p', { class: 'w-kicker' }, 'Time on the move'),
    h('div', { class: 'w-big' }, count(hours), h('small', {}, ' hours')),
    h('p', { class: 'w-lead w-rise d2' }, hours >= 24
      ? `Done in one go, starting New Year’s Day at midnight, you’d have finished on ${finish.toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })}.`
      : `That’s ${Math.round(t.duration_s / 60).toLocaleString()} minutes you chose to move.`));

  if (t.elevation_m >= 100) {
    const e = f.elev(t.elevation_m);
    const ev = t.elevation_m / 8849;
    slide(5,
      h('p', { class: 'w-kicker' }, 'And you climbed'),
      h('div', { class: 'w-big' }, count(e.value), h('small', {}, ` ${e.unit}`)),
      h('p', { class: 'w-lead w-rise d2' }, ev >= 1 ? `That’s Mount Everest ${ev.toFixed(1)} times. 🏔️` : `That’s ${Math.max(1, Math.round(t.elevation_m / 330))} Eiffel Towers stacked up.`));
  }

  if (w.topSports.length) {
    const top = w.topSports[0];
    slide(6,
      h('p', { class: 'w-kicker' }, 'Your number one'),
      h('div', { class: 'w-emoji w-pop' }, SPORT_ICON[top.sport] || '✨'),
      h('h2', { class: 'w-title w-rise' }, SPORT[top.sport] || top.sport),
      h('p', { class: 'w-lead w-rise d2' }, `${Math.round(top.share * 100)}% of your training time · ${countOf(top.sessions, 'session')}`),
      w.topSports.length > 1 ? h('ol', { class: 'w-rank w-rise d3' }, w.topSports.slice(0, 4).map((s) => h('li', {},
        h('span', {}, `${SPORT_ICON[s.sport] || ''} ${SPORT[s.sport] || s.sport}`),
        h('span', { class: 'w-rank-bar' }, h('span', { style: `--w:${Math.max(4, (s.share / top.share) * 100).toFixed(1)}%` })),
        h('span', {}, `${Math.round(s.duration_s / 3600)} h`)))) : null);
  }

  const bm = w.bestMonth;
  slide(7,
    h('p', { class: 'w-kicker' }, 'Your biggest month'),
    h('h2', { class: 'w-title w-rise' }, MONTHS[bm.index]),
    h('p', { class: 'w-lead w-rise d2' }, `${countOf(bm.sessions, 'session')} · ${countOf(Math.round(bm.duration_s / 3600), 'hour')}`),
    bars(w.months.map((m) => m.duration_s), { labels: MONTHS.map((m) => m[0]), highlight: bm.index, x: 'Month', y: 'Training time', top: (v) => `${Math.round(v / 3600)} h` }));

  const bw = w.biggestWeek;
  if (bw && bw.sessions >= 2) {
    const hot = bw.days.indexOf(Math.max(...bw.days));
    slide(8,
      h('p', { class: 'w-kicker' }, 'Your biggest week'),
      h('h2', { class: 'w-title w-rise' }, `Week of ${shortDate(bw.start)}`),
      h('p', { class: 'w-lead w-rise d2' }, `${countOf(bw.sessions, 'session')} · ${countOf(Math.round(bw.duration_s / 3600), 'hour')}${bw.distance_m > 0 ? ` · ${f.distText(bw.distance_m)}, all sports` : ''}`),
      bars(bw.days, { labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], highlight: hot, x: 'Day of the week', y: 'Training time', top: (v) => `${Math.round((v / 3600) * 10) / 10} h` }));
  }

  const tod = w.timeOfDay && TIME_LABEL[w.timeOfDay.favorite];
  slide(8,
    h('p', { class: 'w-kicker' }, 'Your rhythm'),
    h('h2', { class: 'w-title w-rise' }, `${WEEKDAYS[w.favoriteWeekday]} were your day`),
    bars(w.weekdays, { labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], highlight: w.favoriteWeekday, x: 'Day of the week', y: 'Sessions', top: (v) => `${v}` }),
    tod ? h('div', { class: 'w-pill w-rise d4' }, h('span', { class: 'w-emoji-sm' }, tod[0]), h('div', {}, h('strong', {}, tod[1]), h('div', {}, tod[2]))) : null);

  if (w.streak.days >= 2) {
    slide(2,
      h('p', { class: 'w-kicker' }, 'Longest streak'),
      h('div', { class: 'w-big' }, count(w.streak.days), h('small', {}, ' days in a row')),
      h('p', { class: 'w-lead w-rise d2' }, `${shortDate(w.streak.start)} – ${shortDate(w.streak.end)}. No days off. 🔥`));
  }

  const hl = w.highlights;
  const card = (label, a, value) => (a ? h('div', { class: 'w-card w-rise' },
    h('div', { class: 'w-card-label' }, label),
    h('div', { class: 'w-card-value' }, value),
    h('div', { class: 'w-card-sub' }, `${SPORT_ICON[a.sport] || ''} ${a.name || SPORT[a.sport] || ''} · ${shortDate(a.date)}`)) : null);
  if (hl.longest || hl.farthest || hl.highest) {
    slide(4,
      h('p', { class: 'w-kicker' }, 'Your big days'),
      h('div', { class: 'w-cards' },
        card('Longest session', hl.longest, f.duration(hl.longest?.duration_s)),
        card('Farthest', hl.farthest, hl.farthest ? f.distText(hl.farthest.distance_m) : ''),
        card('Most climbing', hl.highest, hl.highest ? f.elevText(hl.highest.elevation_m) : '')));
  }

  // Two distances to a slide, so they fit on a small phone.
  const races = w.races || [];
  for (let i = 0; i < races.length; i += 2) {
    const pair = races.slice(i, i + 2);
    slide(i ? 7 : 6,
      h('p', { class: 'w-kicker' }, i ? 'Going long' : 'Your running milestones'),
      h('div', { class: 'w-cards' }, pair.map((r, k) => raceRow(r, k, f))),
      pair.some((r) => r.first.estimated || r.fastest.estimated)
        ? h('p', { class: 'w-fine' }, '≈ means estimated from the average pace of a longer run.') : null);
  }

  const b = w.body;
  if (b.restingHr || b.sleepAvg_s || b.stepsTotal) {
    const rows = [];
    if (b.restingHr) {
      const d = b.restingHr.end - b.restingHr.start;
      rows.push(['❤️', 'Resting heart rate', `${b.restingHr.start} → ${b.restingHr.end} bpm`, d < 0 ? 'Your heart got more efficient.' : d === 0 ? 'Rock steady all year.' : 'A little higher than in January.']);
    }
    if (b.sleepAvg_s) rows.push(['😴', 'Average sleep', f.duration(b.sleepAvg_s), 'a night']);
    if (b.stepsTotal) rows.push(['👟', 'Steps', b.stepsTotal.toLocaleString(), `best day ${b.stepsBestDay[1].toLocaleString()} on ${shortDate(b.stepsBestDay[0])}`]);
    slide(5,
      h('p', { class: 'w-kicker' }, 'Behind the scenes'),
      h('div', { class: 'w-body' }, rows.map(([icon, label, value, sub], i) => h('div', { class: `w-body-row w-rise d${i + 1}` },
        h('span', { class: 'w-emoji-sm' }, icon), h('div', {}, h('div', { class: 'w-card-label' }, label), h('div', { class: 'w-card-value' }, value), h('div', { class: 'w-card-sub' }, sub))))),
      h('p', { class: 'w-fine' }, 'These stay private. They are never on your share image.'));
  }

  const v = w.vsLastYear;
  if (v && v.duration_s > 0) {
    const pt = pct(t.duration_s, v.duration_s);
    const ps = pct(t.sessions, v.sessions);
    const pd = v.distance_m > 0 && t.distance_m > 0 ? pct(t.distance_m, v.distance_m) : null;
    const lead = pd ?? pt;
    slide(3,
      h('p', { class: 'w-kicker' }, v.sameSpan ? `Compared with this point in ${w.year - 1}` : `Compared with ${w.year - 1}`),
      h('div', { class: 'w-big' }, `${plus(lead)}%`, h('small', {}, pd === null ? ' time' : ' distance')),
      h('p', { class: 'w-lead w-rise d2' }, lead >= 0 ? 'You did more than last year. 📈' : 'Less than last year, and that’s fine. Every year has its own shape.'),
      h('p', { class: 'w-note w-rise d3' }, pd === null ? `${plus(ps)}% sessions · ${plus(pct(t.distance_m, v.distance_m) ?? 0)}% distance` : `${plus(pt)}% time · ${plus(ps)}% sessions`));
  }

  slide(9,
    h('p', { class: 'w-kicker' }, `Your ${w.year} training personality`),
    h('h2', { class: 'w-title w-reveal' }, w.persona.title),
    h('p', { class: 'w-lead w-rise d3' }, w.persona.line));

  return S;
}

// ---------- share image ----------
export async function drawShareCard(w, f) {
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f3d33');
  bg.addColorStop(0.55, '#1d6b57');
  bg.addColorStop(1, '#e0874a');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const ridge = (pts, color) => {
    g.beginPath();
    g.moveTo(0, H);
    for (const [x, y] of pts) g.lineTo((x / 400) * W, H - 520 + (y / 200) * 520);
    g.lineTo(W, H);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };
  ridge([[0, 150], [40, 120], [80, 140], [130, 90], [170, 125], [220, 70], [270, 115], [310, 95], [360, 130], [400, 110]], 'rgba(255,255,255,0.10)');
  ridge([[0, 170], [50, 145], [100, 160], [150, 125], [200, 155], [250, 120], [300, 150], [350, 135], [400, 155]], 'rgba(0,0,0,0.18)');

  const font = (size, weight = 700) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  g.font = font(44, 600);
  g.globalAlpha = 0.85;
  g.fillText('MY YEAR IN MOTION', 90, 180);
  g.globalAlpha = 1;
  g.font = font(260, 800);
  g.fillText(String(w.year), 80, 420);
  g.font = font(64, 750);
  g.fillText(w.persona.title, 90, 540);

  const t = w.totals;
  const top = w.topSports[0];
  const stats = [
    ['Sessions', t.sessions.toLocaleString()],
    ['Active days', t.active_days.toLocaleString()],
    [f.dist(t.distance_m).unit === 'mi' ? 'Miles' : 'Kilometres', Math.round(f.dist(t.distance_m).value).toLocaleString()],
    ['Hours', Math.round(t.duration_s / 3600).toLocaleString()],
    ['Climbed', f.elevText(t.elevation_m)],
    ['Longest streak', countOf(w.streak.days, 'day')],
  ];
  stats.forEach(([label, value], i) => {
    const x = 90 + (i % 2) * 470;
    const y = 700 + Math.floor(i / 2) * 230;
    g.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(g, x - 20, y - 70, 440, 200, 28);
    g.fill();
    g.fillStyle = '#fff';
    g.globalAlpha = 0.8;
    g.font = font(36, 600);
    g.fillText(label, x + 10, y);
    g.globalAlpha = 1;
    g.font = font(84, 800);
    g.fillText(value, x + 10, y + 95, 400);
  });
  if (top) {
    g.font = font(48, 650);
    g.fillText(`Top sport: ${SPORT[top.sport] || top.sport} · ${Math.round(top.share * 100)}% of my time`, 90, 1430, 900);
  }
  const split = (w.distanceBySport || []).filter((r) => r.sport !== 'other');
  if (split.length) {
    g.font = font(36, 600);
    g.fillText(split.map((r) => `${DIST_LABEL[r.sport]} ${Math.round(f.dist(r.distance_m).value).toLocaleString()} ${f.dist(r.distance_m).unit}`).join('  ·  '), 90, 1495, 900);
  }
  // Month by month: distance when there is any, otherwise time spent.
  const byDistance = !!w.distance;
  const monthVal = (m) => (byDistance ? m.distance_m : m.duration_s);
  const barBest = byDistance ? w.distance.bestMonth.index : w.bestMonth.index;
  const maxM = Math.max(1, ...w.months.map(monthVal));
  const bw = 900 / 12;
  w.months.forEach((m, k) => {
    const bh = Math.max(6, (monthVal(m) / maxM) * 230);
    g.fillStyle = k === barBest ? '#ffffff' : 'rgba(255,255,255,0.45)';
    roundRect(g, 90 + k * bw + 8, 1760 - bh, bw - 16, bh, 10);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = font(28, 650);
    g.textAlign = 'center';
    g.fillText(MONTHS[k][0], 90 + k * bw + bw / 2, 1800);
    g.textAlign = 'left';
  });
  g.font = font(26, 600);
  g.globalAlpha = 0.8;
  g.fillText(byDistance ? `Distance by month, tallest bar ${f.distText(maxM)}` : 'Training time by month', 90, 1843);
  g.font = font(34, 600);
  g.globalAlpha = 0.85;
  g.fillText(APP_NAME, 90, H - 40);
  g.globalAlpha = 1;
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

function roundRect(g, x, y, w, hgt, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hgt, r);
  g.arcTo(x + w, y + hgt, x, y + hgt, r);
  g.arcTo(x, y + hgt, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function shareSlide(w, f) {
  const status = h('p', { class: 'w-fine' });
  const preview = h('img', { class: 'w-share-img', alt: `${w.year} year in review card` });
  let blob = null;
  drawShareCard(w, f).then((b) => {
    blob = b;
    preview.src = URL.createObjectURL(b);
  });
  const file = () => new File([blob], `year-in-review-${w.year}.png`, { type: 'image/png' });
  const shareBtn = h('button', { class: 'w-btn', onclick: async (e) => {
    e.stopPropagation();
    if (!blob) return;
    const fl = file();
    if (navigator.canShare && navigator.canShare({ files: [fl] })) {
      try { await navigator.share({ files: [fl], title: `My ${w.year} in motion` }); } catch { /* cancelled */ }
    } else {
      const a = h('a', { href: URL.createObjectURL(blob), download: fl.name });
      document.body.append(a);
      a.click();
      a.remove();
      status.textContent = 'Saved.';
    }
  } }, navigator.canShare ? 'Share' : 'Save image');
  return {
    theme: 10,
    share: true,
    node: h('div', { class: 'w-inner w-share' },
      h('p', { class: 'w-kicker' }, 'That’s a wrap'),
      preview,
      h('div', { class: 'w-actions' }, shareBtn, h('button', { class: 'w-btn ghost' }, 'Watch again')),
      h('p', { class: 'w-fine' }, 'Only training totals are on the image. No heart rate, sleep or weight.'),
      status),
  };
}

// ---------- player ----------
export function playWrapped(w, f, { onClose }) {
  const slides = [...buildSlides(w, f), shareSlide(w, f)];
  let i = 0;
  let timer = null;
  let started = 0;
  let remaining = 0;
  let paused = false;
  const DURATION = 6500;

  const bar = h('div', { class: 'w-progress' }, slides.map(() => h('div', { class: 'w-seg' }, h('div', { class: 'w-seg-fill' }))));
  const stage = h('div', { class: 'w-stage' });
  const close = h('button', { class: 'w-close', 'aria-label': 'Close', onclick: (e) => { e.stopPropagation(); end(); } }, '✕');
  const root = h('div', { class: 'wrapped', role: 'dialog', 'aria-label': `${w.year} year in review`, tabindex: '-1' }, ridges(), bar, close, stage);

  function show(n) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    const s = slides[i];
    root.dataset.theme = String(s.theme);
    const node = s.node;
    // Re-inserting the node restarts its CSS entrance animations.
    stage.replaceChildren();
    void stage.offsetWidth;
    stage.append(node);
    [...bar.children].forEach((seg, k) => {
      seg.classList.toggle('done', k < i);
      seg.classList.toggle('active', k === i);
      seg.firstChild.style.animationDuration = `${DURATION}ms`;
    });
    runCounters(node);
    clearTimeout(timer);
    paused = false;
    root.classList.remove('paused');
    if (!s.share && !reduceMotion) {
      remaining = DURATION;
      started = Date.now();
      timer = setTimeout(() => show(i + 1), remaining);
    }
  }
  function pause() {
    if (paused || slides[i].share || reduceMotion) return;
    paused = true;
    clearTimeout(timer);
    remaining -= Date.now() - started;
    root.classList.add('paused');
  }
  function resume() {
    if (!paused) return;
    paused = false;
    root.classList.remove('paused');
    started = Date.now();
    timer = setTimeout(() => show(i + 1), Math.max(300, remaining));
  }
  function end() {
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    root.remove();
    document.body.classList.remove('w-open');
    onClose?.();
  }
  function onKey(e) {
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight' || e.key === ' ') show(i + 1);
    else if (e.key === 'ArrowLeft') show(i - 1);
  }

  let downAt = 0;
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    downAt = Date.now();
    pause();
  });
  root.addEventListener('pointerup', (e) => {
    if (e.target.closest('button')) return;
    const held = Date.now() - downAt > 300;
    if (held) { resume(); return; }
    const left = e.clientX < root.clientWidth * 0.3;
    if (left) show(i - 1);
    else if (i < slides.length - 1) show(i + 1);
    else resume();
  });
  document.addEventListener('keydown', onKey);
  // "Watch again" lives on the last slide.
  slides[slides.length - 1].node.querySelector('.w-btn.ghost').onclick = (e) => { e.stopPropagation(); show(0); };

  document.body.append(root);
  document.body.classList.add('w-open');
  root.focus();
  show(0);
  return { close: end, show };
}
