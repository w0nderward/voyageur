// Usernames: how friends find each other. 3 to 30 lowercase letters, numbers or dashes, never starting or ending with a dash.
// Stored in lower case, so "Sam" and "sam" are the same name and only one person can hold it.
const SHAPE = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/;
// Names that look like the server or its staff.
const RESERVED = new Set(['admin', 'administrator', 'root', 'support', 'help', 'voyageur', 'system', 'staff', 'moderator', 'security', 'api', 'friend', 'friends', 'me', 'you', 'null', 'undefined']);

export const normalizeUsername = (v) => String(v ?? '').trim().replace(/^@/, '').toLowerCase();

// The reason a username cannot be used, or null when it is fine.
export function usernameProblem(u) {
  if (!SHAPE.test(u) || u.includes('--')) return 'Use 3 to 30 letters, numbers or single dashes (not starting or ending with a dash)';
  if (RESERVED.has(u)) return 'That username is reserved. Try another.';
  return null;
}
