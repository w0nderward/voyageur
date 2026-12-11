// The app's areas. Each one owns a row of views at the top of its pages. The tab bar shows the areas a
// person has pinned (up to 4), and everything else sits under More.
export const AREAS = {
  today: { label: 'Today', icon: 'home', home: '/', hint: 'Your day and the latest scores', views: [] },
  trends: { label: 'Trends', icon: 'chart', home: '/trends', hint: 'Your year, month and week in charts', views: [] },
  activity: { label: 'Activity', icon: 'act', home: '/activities', hint: 'Workouts, calendar, progress and strength', views: [['/activities', 'List'], ['/progress', 'Progress'], ['/strength', 'Strength']] },
  journal: { label: 'Journal', icon: 'list', home: '/journal', hint: 'Daily habits, mood and notes', views: [] },
  body: { label: 'Body', icon: 'heart', home: '/body', hint: 'Weight, blood pressure and measurements', views: [] },
  nutrition: { label: 'Nutrition', icon: 'chart', home: '/nutrition', hint: 'Calories, macros and net energy', views: [] },
  friends: { label: 'Friends', icon: 'friends', home: '/friends', hint: 'Friends, challenges, compare', views: [['/friends', 'Friends'], ['/challenges', 'Challenges'], ['/compare', 'Compare'], ['/friends/people', 'Find people']] },
  journey: { label: 'Journey', icon: 'trophy', home: '/journey', hint: 'Levels, badges, weekly quests and the friends league', views: [] },
  plan: { label: 'Plan', icon: 'plan', home: '/plan', hint: 'Goals, races and the training week', views: [] },
  sync: { label: 'Sync', icon: 'sync', home: '/sync', hint: 'Last synced, resync, data health', views: [] },
  profile: { label: 'Profile', icon: 'profile', home: '/profile', hint: 'Account, preferences, goals, data', views: [] },
};
// The year in review shows from December 15 to the end of the year, then goes away.
export const reviewOn = (d = new Date()) => d.getMonth() === 11 && d.getDate() >= 15;
export const NAV_KEYS = Object.keys(AREAS);
export const NAV_DEFAULT = ['today', 'activity', 'friends', 'plan'];

const EXTRA = { '/history': 'today', '/month': 'today', '/settings': 'profile', '/records': 'profile', '/more': 'more', '/admin': 'admin', '/wrapped': 'more', '/about': 'more', '/whats-new': 'profile', '/guides': 'profile' };
export function areaOf(route) {
  if (route === '/') return 'today';
  if (route.startsWith('/activities/')) return 'activity';
  if (EXTRA[route]) return EXTRA[route];
  for (const [key, a] of Object.entries(AREAS)) if (a.home === route || a.views.some(([href]) => href === route)) return key;
  return 'today';
}

// A tab opens the view you last used in that area, like most apps do. Activity is the exception: its other
// views sit behind a link on the list, with no row of tabs, so landing on one of them from the tab bar is a
// surprise (a visit through "Edit in the strength log" used to make the Activity tab open Strength later).
const KEY = 'vy.view.';
const keepsView = (area) => area !== 'activity';
export function remember(route) {
  const area = areaOf(route);
  if (!keepsView(area) || !AREAS[area]?.views.some(([href]) => href === route)) return;
  try { localStorage.setItem(KEY + area, route); } catch { /* no storage */ }
}
export function areaHref(key) {
  const a = AREAS[key];
  if (!keepsView(key)) return a.home;
  try {
    const last = localStorage.getItem(KEY + key);
    if (last && a.views.some(([href]) => href === last)) return last;
  } catch { /* no storage */ }
  return a.home;
}

// The row of views for whichever area `current` belongs to. Areas with one page show nothing.
export function areaTabs({ h, nav }, current) {
  const area = AREAS[areaOf(current)];
  if (!area || area.views.length < 2) return null;
  remember(current);
  // Activity keeps its other views behind one Explore row on the list, so they show a way back instead of a row of tabs.
  if (areaOf(current) === 'activity') return current === '/activities' ? null : h('a', { class: 'back', href: '/activities', onclick: nav }, '‹ Activities');
  const links = area.views.map(([href, label]) => h('a', { href, onclick: nav, 'aria-current': current === href ? 'page' : null }, label));
  // On a narrow screen the row scrolls, so bring the current view into sight.
  queueMicrotask(() => links.find((a) => a.getAttribute('aria-current'))?.scrollIntoView?.({ inline: 'center', block: 'nearest' }));
  return h('nav', { class: 'subtabs seg view-row', 'aria-label': `${area.label} views` }, links);
}

// Keeps a saved choice honest: known pages only, no repeats, 1 to 4 of them.
export function cleanNav(list) {
  const seen = new Set();
  const out = (Array.isArray(list) ? list : []).filter((k) => k !== 'health').filter((k) => NAV_KEYS.includes(k) && !seen.has(k) && seen.add(k)).slice(0, 4);
  return out.length ? out : NAV_DEFAULT;
}
