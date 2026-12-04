// Asks GitHub for the latest release. Only runs when an admin presses the button.
const parts = (v) => String(v).replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
export function isNewer(latest, current) {
  const [a, b] = [parts(latest), parts(current)];
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}

export async function checkForUpdate({ current, repo = 'w0nderward/voyageur', base = 'https://api.github.com' }) {
  try {
    const res = await fetch(`${base}/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Voyageur' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { current, error: res.status === 404 ? 'No public release found. A private repository cannot be checked from here.' : `GitHub answered ${res.status}. Try again later.` };
    const latest = String((await res.json()).tag_name || '').replace(/^v/, '');
    if (!/^\d+\.\d+\.\d+/.test(latest)) return { current, error: 'GitHub sent no version number.' };
    return { current, latest, newer: isNewer(latest, current) };
  } catch {
    return { current, error: 'Could not reach GitHub from this server.' };
  }
}
