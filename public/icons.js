// Home-screen icon choices. The pick is kept on this device, because an installed app's icon is fixed per device.
export const ICONS = [
  { id: 'forest', name: 'Forest' },
  { id: 'day', name: 'Daylight' },
  { id: 'night', name: 'Night' },
  { id: 'gold', name: 'Golden hour' },
];

export function currentIcon() {
  try { const v = localStorage.getItem('vy-icon'); if (ICONS.some((i) => i.id === v)) return v; } catch { /* no storage */ }
  return 'forest';
}

// Points the tab icon, the Apple touch icon and the install manifest at the chosen icon.
export function applyIcon(id = currentIcon()) {
  const set = (sel, href) => { const el = document.querySelector(sel); if (el) el.setAttribute('href', href); };
  set('link[rel="icon"]', `/icons/${id}.svg`);
  set('link[rel="apple-touch-icon"]', `/icons/${id}-180.png`);
  set('link[rel="manifest"]', `/manifest-${id}.webmanifest`);
  document.querySelectorAll('img.brand-icon').forEach((img) => { img.src = `/icons/${id}.svg`; });
}

export function chooseIcon(id) {
  try { localStorage.setItem('vy-icon', id); } catch { /* no storage */ }
  applyIcon(id);
}
