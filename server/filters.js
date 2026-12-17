// Saved filters for the Activities list: a name and a choice of sport, source and tag.
import { randomBytes } from 'node:crypto';
import { SPORTS, KINDS } from './sports.js';

const bad = (m) => Object.assign(new Error(m), { status: 400 });
const SOURCES = ['', 'garmin', 'apple', 'strava', 'google_health', 'oura', 'polar', 'whoop', 'withings', 'both', 'manual'];

export function parseFilters(list) {
  if (!Array.isArray(list) || list.length > 12) throw bad('Up to 12 saved filters');
  return list.map((f) => {
    const name = typeof f?.name === 'string' ? f.name.replace(/[\u0000-\u001f]/g, '').trim() : '';
    if (!name || name.length > 30) throw bad('Give each filter a name up to 30 characters');
    const sport = f.sport || '';
    const [sp, kind] = String(sport).split(':');
    if (sport && !(SPORTS.includes(sp) && (!kind || KINDS[sp]?.[kind]))) throw bad('Unknown sport');
    const source = f.source || '';
    if (!SOURCES.includes(source)) throw bad('Unknown source');
    const tag = String(f.tag || '').toLowerCase().replace(/[^a-z0-9 -]/g, '').slice(0, 24);
    if (!sport && !source && !tag) throw bad('Choose at least a sport, a source or a tag to save');
    const id = /^[0-9a-f]{8}$/.test(f.id || '') ? f.id : randomBytes(4).toString('hex');
    return { id, name, sport, source, tag };
  });
}
