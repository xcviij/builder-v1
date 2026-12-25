// Small helpers every page uses.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const app = $('#app');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const usd = n => !n ? 'Free' : n < 0.1 ? `$${n.toFixed(3).replace(/0$/, '')}` : `$${n.toFixed(2)}`;
export const cap = s => s && s[0].toUpperCase() + s.slice(1);
export const span = s => s < 60 ? `${s} seconds` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} minute${s > 60 ? 's' : ''}`;
export const wait = m => m < 1.5 ? 'about a minute' : m < 90 ? `about ${Math.round(m)} minutes` : `about ${(m / 60).toFixed(1)} hours`;
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** What every page shares. */
export const S = { catalog: null, film: null };

export async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body),
  }).catch(() => { throw new Error('Story Studio is not running. Start it again, then retry.'); });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'That could not be saved. Check what you entered.');
  return data;
}
let toastTimer;
export function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 7000);
}
/** Run an action with its button disabled, and show any failure. */
export async function act(button, fn) {
  if (button) button.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message); } finally { if (button?.isConnected) button.disabled = false; }
}

export const option = (value, label, on) => `<option value="${esc(value)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
export const picks = (items, current) => (Array.isArray(items) ? items.map(v => [v, cap(v)]) : Object.entries(items)).map(([v, l]) => option(v, l, String(v) === String(current))).join('');
export const chips = (name, items, current) => `<div class="chips">${items.map(([v, l, title]) =>
  `<label class="chip" ${title ? `title="${esc(title)}"` : ''}><input type="radio" name="${name}" value="${v}" ${String(v) === String(current) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
export const engineOptions = (group, current) => Object.entries(S.catalog.engines[group])
  .map(([id, e]) => option(id, `${e.label} · ${e.price || 'Free'}${e.consistent ? ' · same characters' : ''}`, id === current)).join('');
export const SPEEDS = [[0.85, 'Slower'], [1, 'Normal'], [1.15, 'Faster']];

export const busy = p => p.status === 'queued' || p.status === 'running';
export const take = (s, kind) => s.takes.find(t => t.id === s.chosen[kind]);
export const media = (p, file) => `/media/${p.id}/${typeof file === 'string' ? file : file.file}`;
