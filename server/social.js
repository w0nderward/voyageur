// Kudos, comments and challenges between friends: monthly races, team goals and one-week duels.
// A friend can react only to a workout they are shown, and a challenge shows a member's total only
// to people who joined it, with a name only to that member's friends.
import { now } from './db.js';
import { HttpError, readJson, RateLimiter } from './security.js';
import { SPORTS } from './sports.js';
import { FEED_DAYS } from './feed.js';
import { iso } from './streaks.js';

const METRICS = { distance: 'distance_m', sessions: null, time: 'duration_s', steps: null };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

export function createSocial({ db, friends, stepsOf }) {
  const q = {
    activity: db.prepare('SELECT id, user_id, hidden, private, local_date FROM activities WHERE id = ?'),
    addKudos: db.prepare('INSERT OR IGNORE INTO kudos (activity_id, user_id, created_at) VALUES (?,?,?)'),
    delKudos: db.prepare('DELETE FROM kudos WHERE activity_id = ? AND user_id = ?'),
    kudos: db.prepare('SELECT user_id FROM kudos WHERE activity_id = ? ORDER BY created_at'),
    addComment: db.prepare('INSERT INTO comments (activity_id, user_id, text, created_at) VALUES (?,?,?,?)'),
    comments: db.prepare('SELECT id, user_id, text, created_at FROM comments WHERE activity_id = ? ORDER BY id'),
    comment: db.prepare('SELECT c.id, c.user_id, a.user_id AS owner FROM comments c JOIN activities a ON a.id = c.activity_id WHERE c.id = ?'),
    delComment: db.prepare('DELETE FROM comments WHERE id = ?'),
    addChallenge: db.prepare('INSERT INTO challenges (creator_id, title, metric, sport, month, created_at, kind, goal, from_date, to_date, opponent_id) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id'),
    challenge: db.prepare('SELECT * FROM challenges WHERE id = ?'),
    challenges: db.prepare('SELECT * FROM challenges WHERE month >= ? ORDER BY month DESC, id DESC'),
    created: db.prepare('SELECT COUNT(*) AS n FROM challenges WHERE creator_id = ? AND month >= ?'),
    delChallenge: db.prepare('DELETE FROM challenges WHERE id = ? AND creator_id = ?'),
    join: db.prepare('INSERT OR IGNORE INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)'),
    leave: db.prepare('DELETE FROM challenge_members WHERE challenge_id = ? AND user_id = ?'),
    members: db.prepare('SELECT user_id FROM challenge_members WHERE challenge_id = ?'),
    kudosOn: db.prepare(`SELECT k.activity_id, k.user_id, k.created_at, a.name, a.sport FROM kudos k JOIN activities a ON a.id = k.activity_id
      WHERE a.user_id = ?1 AND k.user_id != ?1 AND k.created_at > ?2 ORDER BY k.created_at DESC LIMIT 50`),
    commentsOn: db.prepare(`SELECT c.id, c.activity_id, c.user_id, c.text, c.created_at, a.name, a.sport FROM comments c JOIN activities a ON a.id = c.activity_id
      WHERE a.user_id = ?1 AND c.user_id != ?1 AND c.created_at > ?2 ORDER BY c.created_at DESC LIMIT 50`),
    joinedMine: db.prepare(`SELECT cm.challenge_id, cm.user_id, cm.joined_at, c.title FROM challenge_members cm JOIN challenges c ON c.id = cm.challenge_id
      WHERE c.creator_id = ?1 AND cm.user_id != ?1 AND cm.joined_at > ?2 ORDER BY cm.joined_at DESC LIMIT 50`),
    range: db.prepare('SELECT sport, duration_s, distance_m FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ?'),
  };
  const limits = { comment: new RateLimiter(60, 3600_000) };

  // Reactions are only listed from the owner and people who are still their friends.
  const current = (owner, user) => user === owner || friends.areFriends(owner, user);

  function reactions(activityId, owner, viewer) {
    const given = q.kudos.all(activityId).filter((k) => current(owner, k.user_id));
    // The owner reads every comment. A friend reads their own and the owner's.
    const comments = q.comments.all(activityId)
      .filter((c) => current(owner, c.user_id) && (viewer === owner || c.user_id === viewer || c.user_id === owner))
      .map((c) => ({ id: c.id, name: friends.nameOf(c.user_id), mine: c.user_id === viewer, text: c.text, at: c.created_at }));
    return { kudos: given.length, mine: given.some((k) => k.user_id === viewer), from: viewer === owner ? given.map((k) => friends.nameOf(k.user_id)) : undefined, comments };
  }

  function visibleActivity(viewer, id) {
    const a = q.activity.get(id);
    const ok = a && !a.hidden && (a.user_id === viewer
      || (!a.private && friends.areFriends(viewer, a.user_id) && friends.sharesRecent(a.user_id) && a.local_date >= iso(Math.floor(Date.now() / 86400_000) - FEED_DAYS)));
    if (!ok) throw new HttpError(404, 'Activity not found');
    return a;
  }

  // A duel is between two people and nobody else sees it.
  const canSee = (viewer, c) => (c.kind === 'duel' ? viewer === c.creator_id || viewer === c.opponent_id : viewer === c.creator_id || friends.areFriends(viewer, c.creator_id));
  const rangeOf = (c) => [c.from_date || `${c.month}-01`, c.to_date || `${c.month}-31`];

  function describe(c, viewer) {
    const members = q.members.all(c.id).map((m) => m.user_id).filter((u) => current(c.creator_id, u) && friends.nameOf(u) !== null);
    const joined = members.includes(viewer);
    const [from, to] = rangeOf(c);
    // Steps are shown only here, only as a total for the period, and only among people who joined.
    const score = (u) => c.metric === 'steps' ? stepsOf(u, from, to) : q.range.all(u, from, to).filter((a) => !c.sport || a.sport === c.sport)
      .reduce((s, a) => s + (c.metric === 'sessions' ? 1 : a[METRICS[c.metric]] || 0), 0);
    // Someone who joined but is not the viewer's friend shows without a name.
    const nameFor = (u) => (u === viewer || u === c.creator_id || friends.areFriends(viewer, u) ? friends.nameOf(u) : 'Another member');
    const board = joined ? members.map((u) => ({ name: nameFor(u), me: u === viewer, value: score(u) })).sort((a, b) => b.value - a.value) : null;
    return {
      id: c.id, title: c.title, metric: c.metric, sport: c.sport, month: c.month, kind: c.kind || 'race', from, to: c.to_date || null, goal: c.goal ?? null,
      creator: friends.nameOf(c.creator_id), opponent: c.opponent_id ? friends.nameOf(c.opponent_id) : null, mine: c.creator_id === viewer, joined, members: members.length,
      // Only people who joined see what the group has done together.
      total: board && c.kind === 'team' ? board.reduce((n, r) => n + r.value, 0) : null,
      board,
    };
  }

  // What happened to this person since `from` (unix seconds): reactions to their workouts and challenge news.
  function news(viewer, from) {
    const out = [];
    const cur = new Date().toISOString().slice(0, 7);
    const name = (u) => friends.nameOf(u);
    for (const k of q.kudosOn.all(viewer, from)) {
      if (current(viewer, k.user_id) && name(k.user_id)) out.push({ type: 'kudos', key: `k${k.activity_id}-${k.user_id}`, who: name(k.user_id), activityId: k.activity_id, activity: k.name || k.sport, at: k.created_at });
    }
    for (const c of q.commentsOn.all(viewer, from)) {
      if (current(viewer, c.user_id) && name(c.user_id)) out.push({ type: 'comment', key: `c${c.id}`, who: name(c.user_id), activityId: c.activity_id, activity: c.name || c.sport, text: c.text.slice(0, 120), at: c.created_at });
    }
    for (const j of q.joinedMine.all(viewer, from)) {
      if (current(viewer, j.user_id) && name(j.user_id)) out.push({ type: 'challenge_join', key: `j${j.challenge_id}-${j.user_id}`, who: name(j.user_id), challengeId: j.challenge_id, title: j.title, at: j.joined_at });
    }
    const since = new Date(Date.now() - 45 * 86400_000).toISOString().slice(0, 7);
    for (const c of q.challenges.all(since)) {
      if (!canSee(viewer, c)) continue;
      const d = describe(c, viewer);
      // A duel runs over its own dates, which may reach into next month; a monthly challenge over its month.
      const open = c.to_date ? c.to_date >= new Date().toISOString().slice(0, 10) : c.month >= cur;
      if (!d.joined && open && c.creator_id !== viewer && c.created_at > from) {
        out.push({ type: 'challenge_invite', key: `i${c.id}`, challengeId: c.id, title: c.title, who: d.creator, at: c.created_at });
      } else if (d.joined && (c.to_date ? c.to_date < new Date().toISOString().slice(0, 10) : c.month < cur) && d.board) {
        const [y, mo] = c.month.split('-').map(Number);
        const ended = c.to_date ? Date.parse(`${c.to_date}T23:59:59Z`) / 1000 : Date.UTC(y, mo, 1) / 1000;
        if (ended > from) out.push({ type: 'challenge_end', key: `e${c.id}`, challengeId: c.id, title: c.title, place: d.board.findIndex((r) => r.me) + 1, of: d.board.length, at: ended });
      }
    }
    return out;
  }

  async function route(req, res, url, { send, requireSession, mutating }) {
    const p = url.pathname;
    const m = req.method;
    const ok = (body = { ok: true }, status = 200) => { send(res, status, body); return true; };
    const month = new Date().toISOString().slice(0, 7);

    const am = p.match(/^\/api\/activities\/(\d{1,12})\/(kudos|comments|reactions)$/);
    if (am) {
      const id = Number(am[1]);
      if (am[2] === 'reactions' && m === 'GET') {
        const s = requireSession(req);
        const a = visibleActivity(s.userId, id);
        return ok(reactions(a.id, a.user_id, s.userId));
      }
      if (am[2] === 'kudos' && (m === 'POST' || m === 'DELETE')) {
        const s = mutating(req);
        const a = visibleActivity(s.userId, id);
        if (a.user_id === s.userId) throw new HttpError(400, 'Kudos are for your friends');
        if (m === 'POST') q.addKudos.run(id, s.userId, now()); else q.delKudos.run(id, s.userId);
        return ok();
      }
      if (am[2] === 'comments' && m === 'POST') {
        const s = mutating(req);
        visibleActivity(s.userId, id);
        const text = clean((await readJson(req, 4096)).text, 500);
        if (!text) throw new HttpError(400, 'Write something first');
        if (!limits.comment.take(s.userId)) throw new HttpError(429, 'Too many comments. Try again later.');
        q.addComment.run(id, s.userId, text, now());
        return ok({ ok: true }, 201);
      }
    }
    const cm = p.match(/^\/api\/comments\/(\d{1,12})$/);
    if (cm && m === 'DELETE') {
      const s = mutating(req);
      const c = q.comment.get(Number(cm[1]));
      if (!c || (c.user_id !== s.userId && c.owner !== s.userId)) throw new HttpError(404, 'Comment not found');
      q.delComment.run(c.id);
      return ok();
    }

    if (p === '/api/challenges' && m === 'GET') {
      const s = requireSession(req);
      const since = new Date(Date.now() - 45 * 86400_000).toISOString().slice(0, 7);
      return ok({ items: q.challenges.all(since).filter((c) => canSee(s.userId, c)).map((c) => describe(c, s.userId)) });
    }
    if (p === '/api/challenges' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 2048);
      const kind = b.kind === 'team' || b.kind === 'duel' ? b.kind : 'race';
      let title = clean(b.title, 80);
      if (!(b.metric in METRICS)) throw new HttpError(400, 'Choose what to count');
      if (b.sport !== '' && (!SPORTS.includes(b.sport) || b.metric === 'steps')) throw new HttpError(400, 'Unknown sport');
      let challengeMonth = String(b.month);
      let goal = null; let from = null; let to = null; let opponent = null;
      if (kind === 'duel') {
        // One friend, one week (Monday to Sunday), this one or the next.
        opponent = Number(b.opponent);
        if (!Number.isInteger(opponent) || opponent === s.userId || !friends.areFriends(s.userId, opponent)) throw new HttpError(400, 'Choose one of your friends');
        if (b.metric === 'steps') throw new HttpError(400, 'Duels count workouts, not steps');
        const t = new Date(); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + (b.week === 'next' ? 7 : 0));
        from = t.toISOString().slice(0, 10); t.setUTCDate(t.getUTCDate() + 6); to = t.toISOString().slice(0, 10);
        challengeMonth = from.slice(0, 7);
        title = title || `Duel with ${friends.nameOf(opponent)}`;
        if (q.created.get(s.userId, month).n >= 10) throw new HttpError(400, 'You already have 10 running challenges');
      } else {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(challengeMonth) || challengeMonth < month) throw new HttpError(400, 'Choose this month or a later one');
        if (q.created.get(s.userId, month).n >= 10) throw new HttpError(400, 'You already have 10 running challenges');
        if (kind === 'team') {
          goal = Number(b.goal);
          if (!(goal > 0 && goal <= 1e9)) throw new HttpError(400, 'Set a goal for the team to reach');
        }
      }
      if (!title) throw new HttpError(400, 'Name the challenge');
      const { id } = q.addChallenge.get(s.userId, title, b.metric, b.sport, challengeMonth, now(), kind, goal, from, to, opponent);
      q.join.run(id, s.userId, now());
      return ok({ id }, 201);
    }
    const ch = p.match(/^\/api\/challenges\/(\d{1,12})(\/join)?$/);
    if (ch && (m === 'DELETE' || (ch[2] && m === 'POST'))) {
      const s = mutating(req);
      const c = q.challenge.get(Number(ch[1]));
      if (!c || !canSee(s.userId, c)) throw new HttpError(404, 'Challenge not found');
      if (ch[2]) {
        if (m === 'POST') q.join.run(c.id, s.userId, now()); else q.leave.run(c.id, s.userId);
      } else if (!q.delChallenge.run(c.id, s.userId).changes) throw new HttpError(403, 'Only the person who made it can delete it');
      return ok();
    }
    return false;
  }

  return { route, reactions, news };
}
