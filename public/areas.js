// The app's areas. The tab bar is fixed: Today, Activity, Progress, Friends and More. Every area with
// more than one page shows the same row of views at the top, and a tab always opens its area's first page.
export const AREAS = {
  today: { label: 'Today', icon: 'home', home: '/', hint: 'Your day and the latest scores', views: [] },
  activity: { label: 'Activity', icon: 'act', home: '/activities', hint: 'Workouts, calendar and strength', views: [['/activities', 'List'], ['/calendar', 'Calendar'], ['/strength', 'Strength']] },
  progress: { label: 'Progress', icon: 'chart', home: '/progress', hint: 'Fitness, records and trends', views: [['/progress', 'Fitness'], ['/records', 'Records'], ['/trends', 'Trends']] },
  friends: { label: 'Friends', icon: 'friends', home: '/friends', hint: 'Friends’ workouts and challenges', views: [['/friends', 'Feed'], ['/challenges', 'Challenges']] },
  more: { label: 'You', icon: 'more', home: '/more', hint: 'Everything else', views: [] },
};
export const TABS = ['today', 'activity', 'progress', 'friends', 'more'];

// What sits under You, in groups. `game` rows hide when the Journey game is switched off, `admin` rows
// show to admins only, and `review` rows only while the year in review is on.
export const MORE = [
  ['Health', [['/journal', 'list', 'Journal'], ['/body', 'heart', 'Body'], ['/nutrition', 'chart', 'Nutrition']]],
  ['Training', [['/plan', 'plan', 'Plan'], ['/journey', 'trophy', 'Journey', '', 'game'], ['/wrapped', 'gift', 'Year in review', '', 'review']]],
  ['Settings', [['/profile?tab=account', 'profile', 'Account', 'Name, picture, password and sign-in'], ['/connections', 'sync', 'Connections', 'Garmin, Apple Health, Strava, imports'], ['/profile?tab=preferences', 'list', 'Preferences', 'Units, notifications'],
    ['/profile?tab=appearance', 'grid', 'Appearance'], ['/profile?tab=goals', 'trophy', 'Goals and shoes'], ['/profile?tab=data', 'chart', 'Data and export'], ['/admin', 'shield', 'Admin', '', 'admin']]],
  ['Help', [['/whats-new', 'gift', 'What’s new'], ['/guides', 'list', 'Guides'], ['/about', 'list', 'Privacy and about']]],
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
