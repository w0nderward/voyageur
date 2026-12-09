// The Journey page: levels, badges, this week's quests and a league of friends, built from stored activities.
import { xpFor, levelInfo, badgeFamilies, questsFor, mondayOf, QUEST_XP, applyComeback, streakWithFreezes, FRAMES, titleFor } from './game.js';
import { ROUTE_LIST, tripProgress } from './trips.js';
import { ringXp } from './rings.js';

export function createJourney({ db, friends }) {
  const q = {
    acts: db.prepare('SELECT * FROM activities WHERE user_id = ? AND hidden = 0 ORDER BY start_utc'),
    hists: db.prepare('SELECT activity_id AS id, hr_hist FROM activity_tracks WHERE user_id = ? AND hr_hist IS NOT NULL'),
    topHr: db.prepare('SELECT MAX(max_hr) AS top FROM activity_tracks WHERE user_id = ?'),
    settings: db.prepare('SELECT settings FROM users WHERE id = ?'),
    quests: db.prepare('SELECT week, quest FROM game_quests WHERE user_id = ?'),
    rings: db.prepare('SELECT date, closed, extra FROM game_rings WHERE user_id = ?'),
    saveRing: db.prepare('INSERT INTO game_rings (user_id, date, closed, extra) VALUES (?,?,?,?) ON CONFLICT (user_id, date) DO UPDATE SET closed = MAX(closed, excluded.closed), extra = MAX(extra, excluded.extra)'),
    markQuest: db.prepare('INSERT OR IGNORE INTO game_quests (user_id, week, quest, done_at) VALUES (?,?,?,?)'),
  };
  const settingsOf = (id) => { try { return JSON.parse(q.settings.get(id)?.settings || '{}'); } catch { return {}; } };
  // The person's own maximum, otherwise the highest heart rate seen in a recorded workout (as the zones page does).
  const maxHrOf = (id, settings = settingsOf(id)) => {
    if (settings.maxHr) return settings.maxHr;
    const top = q.topHr.get(id)?.top || 0;
    return top >= 150 ? top : null;
  };

  // Every activity with its XP. `excludePrivate` leaves out what the person keeps from friends.
  function scored(userId, { excludePrivate = false } = {}) {
    const maxHr = maxHrOf(userId);
    const hist = new Map(q.hists.all(userId).map((r) => { try { return [r.id, JSON.parse(r.hr_hist)]; } catch { return [r.id, null]; } }));
    return applyComeback(q.acts.all(userId).filter((a) => !(excludePrivate && a.private)).map((a) => ({ ...a, ...xpFor(a, { hist: hist.get(a.id), maxHr }) })));
  }
  const ringsOf = (id, today) => ringXp(q.rings.all(id), today);
  const sum = (list) => list.reduce((s, a) => s + a.xp, 0);

  return {
    // Remember how many rings were closed on each day (a day's count only ever goes up).
    recordRings(userId, days) { for (const d of days) if (d.closed > 0 || d.extra > 0) q.saveRing.run(userId, d.date, d.closed, d.extra || 0); },

    // The whole page for one person. `planned` is how many sessions their plan has this week.
    own(userId, { today, planned = 0, lite = false }) {
      const rows = scored(userId);
      const week = mondayOf(today);
      const quests = questsFor(rows, week, { planned });
      for (const quest of quests) if (quest.done) q.markQuest.run(userId, week, quest.id, Math.floor(Date.now() / 1000));
      const bonus = q.quests.all(userId).length * QUEST_XP;
      const ring = ringsOf(userId, today);
      const total = sum(rows) + bonus + ring.total;
      const thisWeek = rows.filter((a) => a.local_date >= week);
      const weekBonus = q.quests.all(userId).filter((r) => r.week === week).length * QUEST_XP;
      return {
        maxHr: maxHrOf(userId),
        level: levelInfo(total),
        title: titleFor(levelInfo(total).level),
        frames: FRAMES.map((f) => ({ ...f, unlocked: levelInfo(total).level >= f.level })),
        trip: tripProgress(settingsOf(userId).trip, rows),
        routes: ROUTE_LIST,
        week_xp: sum(thisWeek) + weekBonus + Object.entries(ring.byDate).filter(([d]) => d >= week).reduce((n, [, v]) => n + v, 0),
        rings: { xp: ring.total, run: ring.run, mult: ring.mult, today: ring.byDate[today] || 0 },
        quest_bonus: bonus,
        method: { hr: rows.filter((a) => a.method === 'hr').length, time: rows.filter((a) => a.method === 'time').length },
        recent: rows.slice(-6).reverse().map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, name: a.name, xp: a.xp, method: a.method, comeback: a.comeback || null })),
        ...(lite ? {} : { badges: badgeFamilies(rows, today) }),
        quests: { week, items: quests },
        streak: streakWithFreezes(rows, today, { goal: settingsOf(userId).weeklyGoal, timeOff: settingsOf(userId).timeOff || [] }),
      };
    },

    // This week's XP for you and each friend who shows theirs. Workouts people keep from friends do not count here,
    // so everyone sees the same numbers.
    league(userId, today) {
      const week = mondayOf(today);
      const mine = settingsOf(userId);
      const entry = (id, name, username, me) => {
        const rows = scored(id, { excludePrivate: true });
        const ring = ringsOf(id, today);
        const total = sum(rows) + q.quests.all(id).length * QUEST_XP + ring.total;
        const weekXp = sum(rows.filter((a) => a.local_date >= week)) + q.quests.all(id).filter((r) => r.week === week).length * QUEST_XP + Object.entries(ring.byDate).filter(([d]) => d >= week).reduce((n, [, v]) => n + v, 0);
        return { id, name, username, level: levelInfo(total).level, week_xp: weekXp, me };
      };
      const out = mine.game === false ? [] : [entry(userId, 'You', null, true)];
      for (const f of friends.league(userId)) if (f.game && mine.game !== false) out.push(entry(f.id, f.name, f.username, false));
      return out.sort((a, b) => b.week_xp - a.week_xp || b.level - a.level);
    },
  };
}
