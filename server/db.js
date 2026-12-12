// SQLite storage (node:sqlite, built into Node 22+). Every data query is scoped by user_id.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

// Figures kept beside each recorded track so pages need not read every route: the highest heart
// rate, seconds at each heart rate, and a thinned outline for the heatmap. `ref` is the points column.
export const trackStatsSql = (ref) => `
  max_hr = COALESCE((SELECT MAX(json_extract(value, '$[5]')) FROM json_each(${ref})), 0),
  hr_hist = COALESCE((SELECT json_group_object(CAST(hr AS TEXT), secs) FROM (
      SELECT CAST(hr AS INTEGER) AS hr, SUM(span) AS secs FROM (
        SELECT json_extract(value, '$[5]') AS hr, json_extract(value, '$[0]') - LAG(json_extract(value, '$[0]')) OVER (ORDER BY key) AS span FROM json_each(${ref}))
      WHERE hr > 0 AND span IS NOT NULL AND span <= 60 GROUP BY CAST(hr AS INTEGER))), '{}'),
  thin = COALESCE((SELECT json_group_array(json_array(lat, lon)) FROM (
      SELECT lat, lon, row_number() OVER (ORDER BY ord) - 1 AS i, count(*) OVER () AS n FROM (
        SELECT json_extract(value, '$[1]') AS lat, json_extract(value, '$[2]') AS lon, key AS ord FROM json_each(${ref}) WHERE json_extract(value, '$[1]') IS NOT NULL AND json_extract(value, '$[2]') IS NOT NULL ORDER BY key))
      WHERE i % MAX(1, (n + 119) / 120) = 0 OR i = n - 1 ORDER BY i), '[]')`;

const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    iss TEXT NOT NULL,
    sub TEXT NOT NULL,
    email TEXT,
    name TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    settings TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    last_login_at INTEGER,
    UNIQUE (iss, sub)
  );
  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    id_token TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE login_flows (
    state_hash TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    verifier TEXT NOT NULL,
    browser_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE api_tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    prefix TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE TABLE garmin_accounts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    key_enc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    last_error TEXT,
    last_sync_at INTEGER,
    last_full_sync_at INTEGER,
    created_at INTEGER NOT NULL
  );
  -- One canonical activity per real-world session, whatever the number of sources.
  CREATE TABLE activities (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_utc INTEGER NOT NULL,
    end_utc INTEGER NOT NULL,
    local_date TEXT NOT NULL,
    local_time TEXT,
    sport TEXT NOT NULL,
    sport_raw TEXT,
    name TEXT,
    duration_s REAL,
    distance_m REAL,
    elevation_m REAL,
    avg_hr REAL,
    kcal REAL,
    sources TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX activities_user_start ON activities(user_id, start_utc);
  CREATE INDEX activities_user_date ON activities(user_id, local_date);
  -- Every raw record from every source, linked to its canonical activity.
  CREATE TABLE activity_sources (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (user_id, source, external_id)
  );
  CREATE INDEX activity_sources_activity ON activity_sources(activity_id);
  -- Daily values are stored per source and never added together across sources.
  CREATE TABLE daily_values (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    metric TEXT NOT NULL,
    source TEXT NOT NULL,
    value REAL NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, date, metric, source)
  ) WITHOUT ROWID;
  CREATE TABLE sync_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    at INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    summary TEXT
  );
  CREATE INDEX sync_log_user ON sync_log(user_id, at);
  `,
  `
  ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN admin_local INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sessions ADD COLUMN user_agent TEXT;
  ALTER TABLE sessions ADD COLUMN ip TEXT;
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    user_id INTEGER,
    actor_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    ip TEXT
  );
  CREATE INDEX audit_at ON audit_log(at);
  CREATE INDEX audit_user ON audit_log(user_id, at);
  CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
  `,
  // v3: local (password) accounts, and sign-in identities that can be linked to an account later.
  `
  ALTER TABLE users ADD COLUMN password_hash TEXT;
  ALTER TABLE users ADD COLUMN password_changed_at INTEGER;
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE login_flows ADD COLUMN link_user INTEGER;
  CREATE TABLE identities (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    iss TEXT NOT NULL,
    sub TEXT NOT NULL,
    email TEXT,
    linked_at INTEGER NOT NULL,
    UNIQUE (iss, sub)
  );
  CREATE INDEX identities_user ON identities(user_id);
  INSERT INTO identities (user_id, iss, sub, email, linked_at) SELECT id, iss, sub, email, created_at FROM users WHERE iss <> 'local';
  CREATE UNIQUE INDEX users_password_email ON users(lower(email)) WHERE password_hash IS NOT NULL OR iss = 'local';
  `,
  // v4: friends, invitations and personal "add me" addresses.
  `
  ALTER TABLE users ADD COLUMN handle TEXT;
  CREATE UNIQUE INDEX users_handle ON users(handle) WHERE handle IS NOT NULL;
  CREATE TABLE friendships (
    user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_a, user_b),
    CHECK (user_a < user_b)
  ) WITHOUT ROWID;
  CREATE INDEX friendships_b ON friendships(user_b);
  CREATE TABLE friend_requests (
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (from_id, to_id)
  ) WITHOUT ROWID;
  CREATE INDEX friend_requests_to ON friend_requests(to_id);
  CREATE TABLE invites (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    email TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    used_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX invites_user ON invites(user_id);
  `,
  // v5: the user's own changes to activities. Kept apart from source data so a re-sync cannot undo them.
  `
  ALTER TABLE activities ADD COLUMN edits TEXT;
  ALTER TABLE activities ADD COLUMN auto_sport TEXT;
  ALTER TABLE activities ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE activities ADD COLUMN notes TEXT;
  ALTER TABLE activities ADD COLUMN effort INTEGER;
  `,
  // v6: kudos, comments and challenges between friends.
  `
  CREATE TABLE kudos (
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (activity_id, user_id)
  ) WITHOUT ROWID;
  CREATE TABLE comments (
    id INTEGER PRIMARY KEY,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX comments_activity ON comments(activity_id);
  CREATE TABLE challenges (
    id INTEGER PRIMARY KEY,
    creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    metric TEXT NOT NULL,
    sport TEXT NOT NULL,
    month TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE challenge_members (
    challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (challenge_id, user_id)
  ) WITHOUT ROWID;
  `,
  // v7: two-step sign-in for password accounts.
  `
  ALTER TABLE users ADD COLUMN totp_secret TEXT;
  ALTER TABLE users ADD COLUMN totp_pending TEXT;
  ALTER TABLE users ADD COLUMN totp_step INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN recovery TEXT;
  `,
  // v8: routes and exact best efforts from imported activity files.
  `
  CREATE TABLE activity_tracks (
    activity_id INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points TEXT NOT NULL,
    efforts TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX activity_tracks_user ON activity_tracks(user_id);
  `,
  // v9: routes also come from the Apple Health export.
  `
  ALTER TABLE activity_tracks ADD COLUMN source TEXT NOT NULL DEFAULT 'file';
  `,
  // v10: weather on a recorded track, and saved segments.
  `
  ALTER TABLE activity_tracks ADD COLUMN weather TEXT;
  CREATE TABLE segments (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sport TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX segments_user ON segments(user_id);
  `,
  // v11: strength sessions and activity photos.
  `
  CREATE TABLE strength (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX strength_user ON strength(user_id, date);
  CREATE TABLE photos (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX photos_activity ON photos(activity_id);
  `,
  // v12: notification devices and private feed keys.
  `
  CREATE TABLE push_subs (
    endpoint TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE feed_tokens (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind)
  ) WITHOUT ROWID;
  `,
  // v13: Garmin activities whose file could not give a route, so they are not asked for forever.
  `
  CREATE TABLE route_tries (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    tries INTEGER NOT NULL,
    PRIMARY KEY (user_id, external_id)
  ) WITHOUT ROWID;
  `,
  // v14: whether a recorded track has GPS positions (indoor recordings do not) and the distance it adds up to.
  `
  ALTER TABLE activity_tracks ADD COLUMN gps INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE activity_tracks ADD COLUMN track_m REAL;
  UPDATE activity_tracks SET gps = (SELECT COUNT(*) FROM json_each(activity_tracks.points) WHERE json_extract(value, '$[1]') IS NOT NULL AND json_extract(value, '$[2]') IS NOT NULL) * 2 >= json_array_length(activity_tracks.points),
      track_m = json_extract(activity_tracks.points, '$[#-1][3]');
  CREATE TRIGGER activity_tracks_added AFTER INSERT ON activity_tracks BEGIN
    UPDATE activity_tracks SET gps = (SELECT COUNT(*) FROM json_each(NEW.points) WHERE json_extract(value, '$[1]') IS NOT NULL AND json_extract(value, '$[2]') IS NOT NULL) * 2 >= json_array_length(NEW.points),
      track_m = json_extract(NEW.points, '$[#-1][3]') WHERE activity_id = NEW.activity_id;
  END;
  CREATE TRIGGER activity_tracks_changed AFTER UPDATE OF points ON activity_tracks BEGIN
    UPDATE activity_tracks SET gps = (SELECT COUNT(*) FROM json_each(NEW.points) WHERE json_extract(value, '$[1]') IS NOT NULL AND json_extract(value, '$[2]') IS NOT NULL) * 2 >= json_array_length(NEW.points),
      track_m = json_extract(NEW.points, '$[#-1][3]') WHERE activity_id = NEW.activity_id;
  END;
  `,
  // v15: strength sessions read from Garmin files, and which files have been read.
  `
  ALTER TABLE strength ADD COLUMN external_id TEXT;
  CREATE UNIQUE INDEX strength_external ON strength(user_id, external_id) WHERE external_id IS NOT NULL;
  CREATE TABLE set_tries (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    tries INTEGER NOT NULL,
    PRIMARY KEY (user_id, external_id)
  );
  `,
  // v: a profile picture, kept small, shown only to the person and their friends.
  `
  CREATE TABLE avatars (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // Miles are the default for new accounts. Accounts that never chose keep the kilometres they have been seeing.
  `
  UPDATE users SET settings = json_set(settings, '$.units', 'km') WHERE json_valid(settings) AND json_extract(settings, '$.units') IS NULL;
  `,
  // The kind of an activity within its sport (trail run, treadmill run, basketball...). NULL until worked out at start-up.
  `
  ALTER TABLE activities ADD COLUMN kind TEXT;
  ALTER TABLE activities ADD COLUMN tags TEXT;
  `,
  // Journal, workout reflections, blood pressure, lab results and cycle days. All private to their owner.
  `
  CREATE TABLE journal (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, date)
  ) WITHOUT ROWID;
  CREATE TABLE reflections (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    feel INTEGER,
    note TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, activity_id)
  ) WITHOUT ROWID;
  CREATE TABLE bp_readings (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT,
    systolic INTEGER NOT NULL,
    diastolic INTEGER NOT NULL,
    pulse INTEGER,
    note TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX bp_user ON bp_readings(user_id, date);
  CREATE TABLE lab_results (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    name TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT,
    low REAL,
    high REAL,
    note TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX lab_user ON lab_results(user_id, name, date);
  CREATE TABLE cycle_days (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    PRIMARY KEY (user_id, date)
  ) WITHOUT ROWID;
  `,
  // Derived figures per track, kept up to date by triggers and filled in for older tracks in the background.
  `
  ALTER TABLE activity_tracks ADD COLUMN max_hr INTEGER;
  ALTER TABLE activity_tracks ADD COLUMN hr_hist TEXT;
  ALTER TABLE activity_tracks ADD COLUMN thin TEXT;
  CREATE TRIGGER activity_tracks_stats_added AFTER INSERT ON activity_tracks BEGIN
    UPDATE activity_tracks SET ${trackStatsSql('NEW.points')} WHERE activity_id = NEW.activity_id;
  END;
  CREATE TRIGGER activity_tracks_stats_changed AFTER UPDATE OF points ON activity_tracks BEGIN
    UPDATE activity_tracks SET ${trackStatsSql('NEW.points')} WHERE activity_id = NEW.activity_id;
  END;
  `,
  // When each person last opened their notifications. Everyone starts caught up.
  `
  ALTER TABLE users ADD COLUMN notif_seen INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET notif_seen = CAST(strftime('%s', 'now') AS INTEGER);
  `,
  // Each source keeps its own route, so one can be checked against another.
  `
  CREATE TABLE source_tracks (
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    points TEXT NOT NULL,
    efforts TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (activity_id, source)
  );
  CREATE INDEX source_tracks_user ON source_tracks(user_id);
  `,
  // Which import brought a recording in, so an import can be undone.
  `
  ALTER TABLE activity_sources ADD COLUMN batch TEXT;
  CREATE INDEX activity_sources_batch ON activity_sources(user_id, batch);
  CREATE TABLE import_batches (
    id TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  `,
  // Pairs of workouts the person said are not the same session.
  `
  CREATE TABLE duplicate_dismissed (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    a_id INTEGER NOT NULL,
    b_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, a_id, b_id)
  ) WITHOUT ROWID;
  `,
  // A token either sends data in (Shortcuts, Health Auto Export) or only reads it (other apps).
  `
  ALTER TABLE api_tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'ingest';
  `,
  // A workout can be kept from friends.
  `
  ALTER TABLE activities ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
  `,
  // A secret address for one workout.
  `
  CREATE TABLE activity_shares (token TEXT PRIMARY KEY, activity_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE UNIQUE INDEX activity_shares_activity ON activity_shares(activity_id);
  `,
  // Weekly quests the person completed; each one earns bonus XP that stays once the week is over.
  `
  CREATE TABLE game_quests (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, week TEXT NOT NULL, quest TEXT NOT NULL, done_at INTEGER NOT NULL, PRIMARY KEY (user_id, week, quest));
  `,
  // Emailed password reset links: stored as a hash, good once, for 15 minutes.
  `
  CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  CREATE INDEX password_resets_user ON password_resets(user_id);
  `,
  // v: sign-ins to Strava, Google Health and Oura. Tokens are sealed; the admin's app id and secret live in meta.
  `
  CREATE TABLE provider_accounts (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    tokens_enc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    last_error TEXT,
    last_sync_at INTEGER,
    last_full_sync_at INTEGER,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider)
  );
  `,
  // v: each person's own Strava, Oura and Polar app (client id + secret). Sealed, and only ever read for that user.
  `
  CREATE TABLE provider_apps (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    creds_enc TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider)
  );
  `,
  // v: team challenges (the group pools toward a goal) and one-week duels between two friends.
  `
  ALTER TABLE challenges ADD COLUMN kind TEXT NOT NULL DEFAULT 'race';
  ALTER TABLE challenges ADD COLUMN goal REAL;
  ALTER TABLE challenges ADD COLUMN from_date TEXT;
  ALTER TABLE challenges ADD COLUMN to_date TEXT;
  ALTER TABLE challenges ADD COLUMN opponent_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
  `,
  // v: how many of the three daily rings were closed on each day, and how many extra laps past 100%, kept so the XP for them never goes down.
  `
  CREATE TABLE game_rings (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    closed INTEGER NOT NULL,
    extra INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, date)
  );
  `,
  // v: a shared address goes with its workout and its owner, so a new workout that gets the same id is never
  // shown on an old address. Addresses left behind by workouts already deleted are dropped.
  `
  CREATE TABLE activity_shares_new (
    token TEXT PRIMARY KEY,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );
  INSERT INTO activity_shares_new (token, activity_id, user_id, created_at)
    SELECT s.token, s.activity_id, s.user_id, s.created_at FROM activity_shares s JOIN activities a ON a.id = s.activity_id AND a.user_id = s.user_id;
  DROP TABLE activity_shares;
  ALTER TABLE activity_shares_new RENAME TO activity_shares;
  CREATE UNIQUE INDEX activity_shares_activity ON activity_shares(activity_id);
  `,
  // v: which import last wrote each daily reading, and what each import wrote over, so undoing an Apple Health
  // import takes back its steps, sleep and other daily numbers too and puts back what was there before.
  `
  ALTER TABLE daily_values ADD COLUMN batch TEXT;
  CREATE TABLE daily_batch (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    batch TEXT NOT NULL,
    date TEXT NOT NULL,
    metric TEXT NOT NULL,
    source TEXT NOT NULL,
    prev REAL,
    prev_batch TEXT,
    PRIMARY KEY (user_id, batch, date, metric, source)
  ) WITHOUT ROWID;
  `,
];

// Works out the figures for tracks that lack them (every older track the first time), a few at a
// time. Returns how many it did, so a caller can keep going until it reaches 0.
export function fillTrackStats(db, { userId = null, limit = 25 } = {}) {
  const ids = db.prepare(`SELECT activity_id FROM activity_tracks WHERE hr_hist IS NULL${userId == null ? '' : ' AND user_id = ?'} LIMIT ?`).all(...(userId == null ? [limit] : [userId, limit])).map((r) => r.activity_id);
  if (!ids.length) return 0;
  const set = db.prepare(`UPDATE activity_tracks SET ${trackStatsSql('points')} WHERE activity_id = ?`);
  db.exec('BEGIN');
  try { for (const id of ids) set.run(id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return ids.length;
}

export function openDb(dataDir) {
  let path = ':memory:';
  if (dataDir !== ':memory:') {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    try { chmodSync(dataDir, 0o700); } catch { /* best effort */ }
    path = join(dataDir, 'voyageur.db');
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
  const row = db.prepare('SELECT v FROM schema_version').get();
  let v = row ? row.v : 0;
  if (!row) db.prepare('INSERT INTO schema_version (v) VALUES (0)').run();
  while (v < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      v += 1;
      db.prepare('UPDATE schema_version SET v = ?').run(v);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (path !== ':memory:') {
    for (const f of ['voyageur.db', 'voyageur.db-wal', 'voyageur.db-shm']) {
      try { chmodSync(join(dataDir, f), 0o600); } catch { /* may not exist yet */ }
    }
  }
  watchChanges(db);
  return db;
}

// Counts writes to the tables that pages are built from, so results worked out earlier can tell when
// they are out of date. `db.changes.gen` goes up on every such write; `db.changes.on(fn)` hears about it.
const WATCHED = /\b(activities|daily_values|activity_sources|activity_tracks|users|journal|reflections|bp_readings|lab_results|cycle_days|strength|photos|segments|route_tries|set_tries)\b/i;
function watchChanges(db) {
  const changes = { gen: 0, listeners: [], on(fn) { this.listeners.push(fn); } };
  const bump = () => { changes.gen += 1; for (const fn of changes.listeners) fn(); };
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const st = prepare(sql);
    if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(sql) && WATCHED.test(sql)) {
      for (const m of ['run', 'get', 'all']) {
        const orig = st[m].bind(st);
        st[m] = (...a) => { const r = orig(...a); bump(); return r; };
      }
    }
    return st;
  };
  db.changes = changes;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const now = () => Math.floor(Date.now() / 1000);
