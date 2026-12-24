// The app's areas. The tab bar is fixed: Today, Activity, Progress, Friends and More. Every area with
// more than one page shows the same row of views at the top, and a tab always opens its area's first page.
export const AREAS = {
  today: { label: 'Today', icon: 'home', home: '/', hint: 'Your day and the latest scores', views: [] },
  activity: { label: 'Activity', icon: 'act', home: '/activities', hint: 'Workouts, calendar, map and strength', views: [['/activities', 'List'], ['/calendar', 'Calendar'], ['/map', 'Map'], ['/strength', 'Strength']] },
  progress: { label: 'Progress', icon: 'chart', home: '/progress', hint: 'Fitness, records and trends', views: [['/progress', 'Fitness'], ['/records', 'Records'], ['/trends', 'Trends']] },
  friends: { label: 'Friends', icon: 'friends', home: '/friends', hint: 'Friends’ workouts and challenges', views: [['/friends', 'Feed'], ['/challenges', 'Challenges']] },
  more: { label: 'More', icon: 'more', home: '/more', hint: 'Everything else', views: [] },
};
export const TABS = ['today', 'activity', 'progress', 'friends', 'more'];

// What sits under More, in groups. `game` rows hide when the Journey game is switched off, `admin` rows
// show to admins only, and `review` rows only while the year in review is on.
export const MORE = [
  ['Health', [['/journal', 'list', 'Journal', 'Daily habits, mood and notes'], ['/body', 'heart', 'Body', 'Weight, blood pressure and measurements'], ['/nutrition', 'chart', 'Nutrition', 'Calories, macros and net energy']]],
  ['Training', [['/plan', 'plan', 'Plan', 'Goals, races and the training week'], ['/journey', 'trophy', 'Journey', 'Levels, badges and weekly quests', 'game']]],
  ['Account', [['/profile', 'profile', 'Profile', 'Account, appearance and units'], ['/connections', 'sync', 'Connections', 'Garmin, Apple Health, Strava, imports'], ['/wrapped', 'gift', 'Year in review', 'Your Wrapped', 'review']]],
  ['This server', [['/about', 'list', 'About this server', 'Who runs it, what friends see'], ['/admin', 'shield', 'Admin', 'Users, jobs and settings', 'admin']]],
];
export function moreGroups({ admin = false, game = true, review = false } = {}) {
  const keep = (flag) => !flag || (flag === 'admin' && admin) || (flag === 'game' && game) || (flag === 'review' && review);
  return MORE.map(([title, rows]) => [title, rows.filter(([, , , , flag]) => keep(flag))]).filter(([, rows]) => rows.length);
}

// The year in review shows from December 15 to the end of the year, then goes away.
export const reviewOn = (d = new Date()) => d.getMonth() === 11 && d.getDate() >= 15;

// Pages that are not in a row of views, and the tab they light up.
const EXTRA = {
  '/history': 'today', '/month': 'today', '/compare': 'activity', '/friends/people': 'friends',
  '/more': 'more', '/journal': 'more', '/body': 'more', '/nutrition': 'more', '/plan': 'more', '/journey': 'more', '/profile': 'more', '/settings': 'more',
  '/connections': 'more', '/sync': 'more', '/wrapped': 'more', '/about': 'more', '/admin': 'more', '/whats-new': 'more', '/guides': 'more',
};
export function areaOf(route) {
  if (route === '/') return 'today';
  if (route.startsWith('/activities/')) return 'activity';
  if (route.startsWith('/friends/')) return 'friends';
  if (EXTRA[route]) return EXTRA[route];
  for (const [key, a] of Object.entries(AREAS)) if (a.home === route || a.views.some(([href]) => href === route)) return key;
  return 'today';
}

// A tab opens its area's first page, every time.
export const areaHref = (key) => AREAS[key]?.home || '/';

// The row of views for whichever area `current` belongs to. Areas with one page show nothing.
export function areaTabs({ h, nav }, current) {
  const area = AREAS[areaOf(current)];
  if (!area || area.views.length < 2) return null;
  const links = area.views.map(([href, label]) => h('a', { href, onclick: nav, 'aria-current': current === href ? 'page' : null }, label));
  // On a narrow screen the row scrolls, so bring the current view into sight.
  queueMicrotask(() => links.find((a) => a.getAttribute('aria-current'))?.scrollIntoView?.({ inline: 'center', block: 'nearest' }));
  return h('nav', { class: 'subtabs seg view-row', 'aria-label': `${area.label} views` }, links);
}
