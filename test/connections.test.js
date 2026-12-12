// Connections: the status line and action of each source row, the Data health line and old addresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, garminState, providerState, appleState, sourceRows, healthLine, rowOf, fromProfile } from '../public/connections.js';

const NOW = 2_000_000_000;

test('how long ago, in plain words', () => {
  assert.equal(ago(NOW - 20, NOW), 'just now');
  assert.equal(ago(NOW - 12 * 60, NOW), '12 min ago');
  assert.equal(ago(NOW - 59 * 60 - 59, NOW), '59 min ago');
  assert.equal(ago(NOW - 2 * 3600 - 100, NOW), '2 h ago');
  assert.equal(ago(NOW - 86400, NOW), '1 day ago');
  assert.equal(ago(NOW - 3 * 86400, NOW), '3 days ago');
  assert.equal(ago(NOW + 50, NOW), 'just now', 'a clock a little ahead is not in the future');
});

test('Garmin: connect, re-sync, or fix', () => {
  assert.deepEqual(garminState({ connected: false }, NOW), { tone: 'off', status: 'Not connected', action: 'connect' });
  assert.deepEqual(garminState({ connected: true, status: 'ok', last_sync_at: NOW - 720 }, NOW), { tone: 'ok', status: 'Synced 12 min ago', action: 'resync' });
  assert.equal(garminState({ connected: true, status: null, last_sync_at: null }, NOW).status, 'Waiting for the first sync');
  assert.equal(garminState({ connected: true, running: true }, NOW).busy, true);
  for (const status of ['auth_error', 'error']) assert.deepEqual(garminState({ connected: true, status, last_sync_at: NOW }, NOW), { tone: 'warn', status: 'Needs attention', action: 'fix' });
});

test('a service: connect only when it can be connected', () => {
  assert.equal(providerState({ connected: false, configured: true }, false, NOW).action, 'connect');
  assert.equal(providerState({ connected: false, configured: false, shared: false }, false, NOW).status, 'Add your own app to connect');
  assert.deepEqual(providerState({ connected: false, configured: false, shared: true }, false, NOW), { tone: 'off', status: 'Not set up by the admin', action: null });
  assert.equal(providerState({ connected: false, configured: false, shared: true }, true, NOW).action, 'connect', 'the admin adds the app');
  assert.equal(providerState({ connected: true, status: 'auth_error' }, false, NOW).action, 'fix');
  assert.equal(providerState({ connected: true, status: 'ok', last_sync_at: NOW - 3600 }, false, NOW).status, 'Synced 1 h ago');
});

test('Apple Health: when data last came, and from which device', () => {
  const none = { log: [], activityRecords: {}, dailyRecords: {} };
  assert.deepEqual(appleState(none, null, [], NOW), { tone: 'off', status: 'Not set up', action: 'setup' });
  const src = { log: [{ source: 'apple', at: NOW - 7200 }], activityRecords: { apple: 3 }, dailyRecords: {} };
  const tokens = [{ scope: 'write', label: 'iPhone', last_used_at: NOW - 7190 }, { scope: 'read', label: 'Dashboard', last_used_at: NOW - 7200 }];
  assert.deepEqual(appleState(src, null, tokens, NOW), { tone: 'ok', status: 'Last data 2 h ago, from iPhone', action: null });
  assert.equal(appleState(src, null, [{ scope: 'write', label: 'Old phone', last_used_at: NOW - 90 * 86400 }], NOW).status, 'Last data 2 h ago', 'a token not used then is not the device');
  const health = { sources: [{ source: 'apple', last_received: NOW - 4 * 86400 }] };
  assert.equal(appleState({ ...src, log: [] }, health, [], NOW).tone, 'warn', 'nothing for days');
});

test('one row per source, ending with the watches that have a guide', () => {
  const src = { garmin: { connected: false }, log: [], activityRecords: {}, dailyRecords: {}, providers: [{ key: 'strava', label: 'Strava', connected: true, status: 'error' }, { key: 'oura', label: 'Oura', connected: false, configured: true }] };
  const rows = sourceRows(src, { now: NOW });
  assert.deepEqual(rows.map((r) => r.key), ['garmin', 'apple', 'strava', 'oura', 'watches']);
  assert.deepEqual(rows.map((r) => r.status), ['Not connected', 'Not set up', 'Needs attention', 'Not connected', 'COROS, Suunto and more']);
});

test('the Data health line', () => {
  const ok = { sources: [{ source: 'garmin' }], issues: [{ level: 'info', text: 'x' }] };
  assert.equal(healthLine(ok, 2), 'All sources arriving. 2 possible duplicates.');
  assert.equal(healthLine(ok, 0), 'All sources arriving.');
  assert.equal(healthLine({ sources: [{}], issues: [{ level: 'warn' }] }, 1), '1 thing to look at. 1 possible duplicate.');
  assert.equal(healthLine({ sources: [], issues: [] }, 0), 'Nothing has come in yet.');
  assert.equal(healthLine(null, 0), 'Could not check right now.');
});

test('old addresses open the right row', () => {
  const keys = ['garmin', 'apple', 'strava', 'watches', 'history', 'files', 'tokens'];
  assert.deepEqual(rowOf('strava', keys), { key: 'strava', guide: false });
  assert.deepEqual(rowOf('shortcuts', keys), { key: 'apple', guide: true });
  assert.deepEqual(rowOf('coros', keys), { key: 'watches', guide: 'coros' });
  assert.equal(rowOf('nope', keys), null);
  assert.equal(rowOf(null, keys), null);
  assert.equal(fromProfile('?tab=connections&c=strava&oauth=ok'), '/connections?c=strava&oauth=ok');
  assert.equal(fromProfile('?tab=connections'), '/connections');
  assert.equal(fromProfile('?tab=connections&x=1'), '/connections');
});
