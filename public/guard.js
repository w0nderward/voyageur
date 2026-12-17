// Unsaved changes: remembers which forms have been edited and asks before the person leaves them.
// Forms are found automatically (any form with a Save-style button outside a pop-up). A form that is not a <form>
// can register itself with watch(). Mark a form data-noguard to leave it out.
const baselines = new WeakMap();
const touched = new Set();
const extras = new Map();
const SAVEY = /\b(save|add|log|create|update|send|change|apply|invite|post)\b/i;

const fields = (u) => [...u.querySelectorAll('input, select, textarea')].filter((e) => !['submit', 'button', 'reset', 'file'].includes(e.type) && !e.closest('dialog') && !e.hasAttribute('data-noguard'));
const snap = (u) => JSON.stringify(fields(u).map((e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)));
const saveBtn = (u) => [...u.querySelectorAll('button')].find((b) => /^\s*save\b/i.test(b.textContent) || (b.type === 'submit' && SAVEY.test(b.textContent)));
// The part of the page a field belongs to: its form, or else the nearest block that holds a Save button.
function unitOf(el) {
  if (!el || el.closest('dialog') || el.closest('[data-noguard]')) return null;
  const f = el.closest('form');
  if (f && saveBtn(f)) return f;
  for (let a = el.parentElement; a && a.tagName !== 'MAIN' && a !== document.body; a = a.parentElement) if (saveBtn(a)) return a;
  return null;
}

// A press that can change a field starts watching its part: the field itself, its label, or a button that steps
// it (a +/− stepper, or any button marked data-guard).
const changesField = (t) => ['INPUT', 'SELECT', 'TEXTAREA', 'LABEL'].includes(t?.tagName) || !!t?.closest?.('label, .stepper, [data-guard]');
function begin(e) {
  if (!changesField(e.target)) return;
  const u = unitOf(e.target);
  if (!u || baselines.has(u)) return;
  baselines.set(u, snap(u));
  touched.add(u);
}
// Saving starts the part again from what it holds now.
const settle = (u) => { if (u) { baselines.delete(u); touched.delete(u); } };
// Pressing Save settles the part the button sits in, and every watched part that holds the button. A field's part can be
// bigger than the button's own block (a Save button inside a row or wrapper), and settling only the block left the
// bigger part marked as edited, so the question came back after a save. A form that fails its checks is not saved: keep it.
function saved(b) {
  if (b.form && !b.form.checkValidity()) return;
  for (const u of [...touched]) if (u.contains(b)) settle(u);
  settle(unitOf(b) || b.closest('form'));
}
// Only in a browser: the tests load pages that import this file.
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', begin, true);
  document.addEventListener('pointerdown', begin, true);
  document.addEventListener('keydown', begin, true);
  document.addEventListener('submit', (e) => settle(e.target), true);
  document.addEventListener('click', (e) => { const b = e.target.closest?.('button'); if (b && /\bsave\b/i.test(b.textContent)) saved(b); }, true);
}

// For a part that the page fills in again (another day, say): what it now holds is the new starting point.
export const forget = settle;

// For a pane that is not a <form>: say when it has changes. `key` replaces an earlier watch of the same pane.
export function watch(key, el, dirty) { extras.set(key, { el, dirty }); }

export function dirtyForms() {
  const out = [];
  for (const f of [...touched]) {
    if (!f.isConnected) { touched.delete(f); continue; }
    if (baselines.get(f) !== snap(f)) out.push(f);
  }
  for (const [k, x] of [...extras]) {
    if (!x.el.isConnected) { extras.delete(k); continue; }
    if (x.dirty()) out.push(x.el);
  }
  return out;
}
export const hasUnsaved = () => dirtyForms().length > 0;
// Called once the person has left, or chosen to discard.
export function clearGuards() { touched.clear(); extras.clear(); }

let asking = null;
export function confirmLeave() {
  const dirty = dirtyForms();
  if (!dirty.length) return Promise.resolve(true);
  if (asking) return asking;
  asking = new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal unsaved';
    d.setAttribute('aria-labelledby', 'unsaved-title');
    const done = (leave) => { d.close(); d.remove(); asking = null; if (leave) clearGuards(); resolve(leave); };
    const mk = (cls, text, fn) => { const b = document.createElement('button'); b.type = 'button'; if (cls) b.className = cls; b.textContent = text; b.onclick = fn; return b; };
    const title = document.createElement('h2'); title.id = 'unsaved-title'; title.textContent = 'Leave without saving?';
    const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'You have changes that are not saved yet.';
    const row = document.createElement('div'); row.className = 'row wrap';
    const target = dirty.find((x) => x.tagName === 'FORM') || dirty.find((x) => saveBtn(x));
    const save = mk('primary', 'Save changes', () => {
      if (target.tagName === 'FORM') { if (!target.checkValidity()) { target.reportValidity(); return done(false); } target.requestSubmit(); } else saveBtn(target)?.click();
      done(false);
    });
    row.append(target ? save : '', mk('', 'Keep editing', () => done(false)), mk('danger', 'Discard changes', () => done(true)));
    d.append(title, p, row);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    document.body.append(d);
    d.showModal();
  });
  return asking;
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });
