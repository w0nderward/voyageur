// A picture to share for a badge, a level or a milestone. Only the name and the date are on it, nothing about health.
const APP = 'Voyageur';
async function draw({ kicker, emoji, title, sub, foot }) {
  const W = 1080; const H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f3d33'); bg.addColorStop(0.6, '#1d6b57'); bg.addColorStop(1, '#e0874a');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const ridge = (pts, color) => { g.beginPath(); g.moveTo(0, H); for (const [x, y] of pts) g.lineTo((x / 400) * W, H - 420 + (y / 200) * 420); g.lineTo(W, H); g.closePath(); g.fillStyle = color; g.fill(); };
  ridge([[0, 150], [40, 120], [80, 140], [130, 90], [170, 125], [220, 70], [270, 115], [310, 95], [360, 130], [400, 110]], 'rgba(255,255,255,0.10)');
  ridge([[0, 170], [50, 145], [100, 160], [150, 125], [200, 155], [250, 120], [300, 150], [350, 135], [400, 155]], 'rgba(0,0,0,0.18)');
  const font = (size, weight = 700) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = font(44, 600); g.globalAlpha = 0.85; g.fillText(kicker.toUpperCase(), W / 2, 190); g.globalAlpha = 1;
  g.font = '320px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; g.fillText(emoji, W / 2, 620);
  // Long titles shrink to fit.
  let size = 96; g.font = font(size, 800);
  while (g.measureText(title).width > W - 140 && size > 44) { size -= 4; g.font = font(size, 800); }
  g.fillText(title, W / 2, 800);
  g.font = font(44, 500); g.globalAlpha = 0.9;
  const words = (sub || '').split(' '); let line = ''; let y = 880;
  for (const w of words) { if (g.measureText(`${line} ${w}`).width > W - 180) { g.fillText(line.trim(), W / 2, y); line = w; y += 58; } else line += ` ${w}`; }
  g.fillText(line.trim(), W / 2, y);
  if (foot) { g.font = font(38, 600); g.fillText(foot, W / 2, y + 100); }
  g.globalAlpha = 0.85; g.font = font(34, 600); g.fillText(APP, W / 2, H - 40);
  return new Promise((resolve) => cv.toBlob(resolve, 'image/png'));
}

// Opens a small pop-up with the picture and a Share (or Save) button.
export async function shareCard(c, spec) {
  const { h } = c;
  const blob = await draw(spec);
  const file = new File([blob], `${spec.title.replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'voyageur'}.png`, { type: 'image/png' });
  const status = h('p', { class: 'muted small', role: 'status' });
  const dlg = h('dialog', { class: 'modal', 'aria-label': 'Share card', onclick: (e) => { if (e.target === dlg) dlg.close(); } },
    h('div', { class: 'stack' },
      h('div', { class: 'modal-head' }, h('h2', {}, 'Share'), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => dlg.close() }, '✕')),
      h('img', { class: 'w-share-img', alt: `${spec.title} card`, src: URL.createObjectURL(blob) }),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: async () => {
        if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: spec.title }); } catch { /* cancelled */ } return; }
        const a = h('a', { href: URL.createObjectURL(blob), download: file.name }); document.body.append(a); a.click(); a.remove(); status.textContent = 'Saved.';
      } }, navigator.canShare ? 'Share' : 'Save image')),
      status));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
