// One part of a film that Claude built (a character, a place, a scene or the music), with everything there is to see and change about it.
import { $, $$, S, act, api, cap, clock, count, esc, media, option, picks, toast, usd } from './lib.js';

const MOODS = ['neutral', 'happy', 'joy', 'sad', 'angry', 'afraid', 'worried', 'surprised', 'tired', 'determined', 'curious', 'love', 'proud'];
const ACTS = ['wave', 'point', 'cheer', 'clap', 'shrug', 'think', 'hug', 'give', 'hips', 'cover', 'nod', 'shake', 'bow', 'laugh', 'cry', 'jump', 'sit', 'crouch', 'fall', 'dance', 'eat', 'stretch'];
const ASK = {
  character: 'Make the ears bigger and give her a red raincoat', place: 'Make it night, with lit windows and light rain on the ground',
  scene: 'Start closer on his face, and let her run in from the left', score: 'Slower and warmer, led by a cello', look: 'Bigger eyes, and make the houses of paper',
};

/** Build the panel. `extra` is shown above the other tools, and `done` gets the project after every change. */
export async function openPart(box, p, kind, id, { extra = '', done }) {
  const base = `/projects/${p.id}/parts/${kind}/${id}`;
  let d;
  try { d = await api(base); } catch (e) { box.innerHTML = `<p class="soft">${esc(e.message)}</p>`; return; }
  if (!box.isConnected) return;
  const three = kind !== 'score', built = !!d.take, price = p.part_prices?.[kind] ?? 0, most = Math.ceil(price * 16) / 10;
  const picture = d.file && media(p, three ? d.file : d.file.replace(/\.\w+$/, '.jpg'));
  box.innerHTML = `<div class="part">
    <div class="part-view">
      ${built ? `<div class="live" data-kind="${kind}">${three ? `<img class="still" alt="${esc(d.name)}" src="${picture}"><button class="go-live" data-part="live">Open live 3D view</button>`
        : `<img class="still notes" alt="The score, drawn as notes over time" src="${picture}">`}</div>
      ${three ? toolbar(kind, d) : `<audio controls preload="none" src="${media(p, d.file)}"></audio>`}` : `<div class="live empty"><p class="soft">Not made yet.</p></div>`}
      ${d.versions.length ? `<div class="versions" role="group" aria-label="Versions">${d.versions.map((v, i) => version(p, d, v, i, three)).join('')}</div>` : ''}
      ${notes(d)}
    </div>
    <fieldset class="work part-side">${extra}
      ${built ? `<div class="lock"><label class="check"><input type="checkbox" data-part="lock" ${d.locked ? 'checked' : ''}> Lock this version, so nothing changes it</label></div>` : ''}
      <fieldset class="stack locked" ${d.locked ? 'disabled' : ''}>
      <div class="stack tight-stack"><h3>${built ? 'Ask for a change' : 'Make it'}</h3>
        <textarea data-part="note" maxlength="1500" aria-label="What should change" placeholder="${esc(built ? ASK[kind] : 'Anything special you want? (optional)')}"></textarea>
        <div class="actions"><button data-part="make" class="${built ? '' : 'primary'}">${built ? 'Send to the crew' : 'Make it'}</button>
        ${built ? '<button class="quiet" data-part="fresh">Start over</button>' : ''}</div>
        <p class="soft small">About ${usd(price)}, never more than ${usd(most)}. The version you have is kept.</p></div>
      ${built && three ? `<div class="stack tight-stack"><div class="between"><h3>Adjust it yourself</h3><span class="soft small">Free</span></div><div data-part="sliders">${sliders(d)}</div>
        <div class="actions" data-part="save-row" hidden><button class="primary" data-part="save">Keep these settings</button><button class="quiet" data-part="undo">Undo</button></div></div>` : ''}
      ${built ? `<details class="code"><summary>${kind === 'look' ? 'All values' : three ? 'Program' : 'Written score'}</summary><p class="soft small">${kind === 'look' ? 'The design type as the art director wrote it. If a value is not possible, you are told which one, and nothing is replaced.' : three ? 'This is the JavaScript that Claude wrote. You can change it. If it does not run, nothing is replaced.'
        : 'Notes are pitch:length, bars are divided by |. If something does not add up, you are told where, and nothing is replaced.'}</p>
        <textarea spellcheck="false" data-part="code" aria-label="Code">${esc(d.code)}</textarea><div><button data-part="try">Try my version</button></div></details>` : ''}
      </fieldset></fieldset></div>`;
  wire(box, p, kind, id, d, { base, most, done });
}

const toolbar = (kind, d) => kind === 'scene' ? `<div class="player" hidden><button data-part="play" aria-label="Play">Play</button>
    <input type="range" min="0" max="1" step="0.01" value="0" data-part="seek" aria-label="Moment in the scene"><output class="small">0:00</output>
    <button class="small" data-part="camera" aria-pressed="false">Look around</button></div>
    ${d.shots.length ? `<div class="shots" role="group" aria-label="Shots">${d.shots.map((s, i) => `<button class="small quiet" data-shot="${s.t}">Shot ${i + 1} <span class="soft">${clock(s.t)}${s.size ? ` · ${esc(s.size)}` : ''}${s.on?.length ? ` · ${esc(s.on.join(', '))}` : ''}</span></button>`).join('')}</div>` : ''}`
  : kind === 'character' ? `<div class="player" hidden><button class="small" data-view="body">Body</button><button class="small" data-view="face">Face</button><button class="small" data-view="back">Back</button>
    <select data-part="mood" aria-label="Feeling">${option('', 'Feeling', true)}${picks(MOODS, '')}</select><select data-part="act" aria-label="Action">${option('', 'Action', true)}${picks(ACTS, '')}</select></div>` : '';

const version = (p, d, v, i, three) => `<button class="version" data-version="${v.id}" aria-pressed="${v.id === d.take}" title="${esc(v.by_hand ? 'Your own version' : `Made by Claude for ${usd(v.cost)}`)}">
  <img alt="" loading="lazy" src="${media(p, three ? v.file : v.file.replace(/\.\w+$/, '.jpg'))}"><span class="small">Version ${i + 1}${v.by_hand ? ' · yours' : ''}</span></button>`;

function notes(d) {
  const left = [...d.faults, ...d.issues];
  if (!left.length && !d.good.length && !d.noises.length) return '';
  return `<details class="crew-notes"><summary>What the crew found${left.length ? ` · ${count(left.length, 'open point')}` : ''}</summary>
    ${left.length ? `<h3>Not perfect yet</h3><ul>${left.map(x => `<li>${esc(cap(x))}</li>`).join('')}</ul>` : ''}
    ${d.good.length ? `<h3>Works well</h3><ul>${d.good.map(x => `<li>${esc(cap(x))}</li>`).join('')}</ul>` : ''}
    ${d.noises.length ? `<h3>Sounds</h3><p class="soft small">${esc(d.noises.slice(0, 40).map(n => `${n.t.toFixed(1)} s ${n.kind.replace('_', ' ')}`).join(', '))}</p>` : ''}
    ${d.facts.length ? `<p class="soft small">${esc(d.facts.join('. '))}</p>` : ''}</details>`;
}

const near = v => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
function sliders(d) {
  if (!d.controls.length) return '<p class="soft small">This version has no settings.</p>';
  const groups = {};
  for (const c of d.controls) (groups[c.group ?? 'Settings'] ??= []).push(c);
  return Object.entries(groups).map(([g, list], i) => `<details class="group" ${i < 1 ? 'open' : ''}><summary>${esc(g)} <span class="soft small">${list.length}</span></summary>${list.map(c => control(c, d.tweaks[c.id])).join('')}</details>`).join('');
}
function control(c, set) {
  const v = set ?? c.value, on = set !== undefined;
  const field = c.kind === 'color' ? `<input type="color" value="${esc(v)}">` : c.kind === 'choice' ? `<select>${picks(c.options, v)}</select>`
    : `<input type="range" min="${c.min}" max="${c.max}" step="${(c.max - c.min) / 200}" value="${v}"><output class="small">${near(+v)}</output>`;
  return `<label class="ctl ${c.kind}" data-ctl="${esc(c.id)}"><span class="small">${esc(cap(c.name))}</span>${field}<button type="button" class="reset small quiet" data-reset ${on ? '' : 'hidden'} aria-label="Reset ${esc(c.name)}">Reset</button></label>`;
}

function wire(box, p, kind, id, d, { base, most, done }) {
  const live = $('.live', box), note = $('[data-part=note]', box);
  const was = { ...d.tweaks }, now = { ...d.tweaks };
  let frame = null, stage = null, timer = null, playing = false, free = false, voice = null, length = 0, at = 0;
  const say = m => frame?.contentWindow?.postMessage(m, '*');

  // ---- the live view: a frame without an origin, a network or any way to reach this page
  const load = keep => {
    if (!stage) return;
    const spec = structuredClone(stage.spec);
    if (kind === 'look') spec.design.tweaks = now; else if (kind === 'character') spec.cast[stage.name].tweaks = now; else if (kind === 'place') spec.tweaks = now; else spec.direct = now;
    say({ type: 'load', kind: kind === 'look' ? 'scene' : kind, spec, keep, at });
  };
  const onMessage = e => {
    if (!frame?.isConnected) return removeEventListener('message', onMessage);
    if (e.source !== frame.contentWindow || e.data?.from !== 'stage') return;
    const m = e.data;
    if (m.type === 'ready') load();
    if (m.type === 'loaded') { live.classList.add('on'); if (kind === 'look') say({ type: 'play', on: true }); length = m.duration; const s = $('[data-part=seek]', box); if (s) s.max = length; }
    if (m.type === 'time') tick(+m.t || 0);
    if (m.type === 'ended' && kind === 'scene') setPlaying(false);
    if (m.type === 'free' && kind === 'scene') setFree(true);
    if (m.type === 'error') toast(`The live view stopped: ${String(m.text).slice(0, 200)}`);
  };
  const start = async () => {
    if (frame) return;
    const button = $('.go-live', box);
    button.disabled = true; button.textContent = 'Building it';
    try { stage = await api(`${base}/stage`); } catch (e) { button.disabled = false; button.textContent = 'Open live 3D view'; throw e; }
    if (!live.isConnected) return;
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts'); frame.title = `Live view of ${d.name}`; frame.src = '/stage/viewer.html';
    addEventListener('message', onMessage);
    live.append(frame);
    if (stage.voice) { voice = new Audio(media(p, stage.voice)); voice.preload = 'auto'; }
    $('.player', box)?.removeAttribute('hidden');
  };
  const tick = t => {
    at = t;
    const s = $('[data-part=seek]', box);
    if (s && document.activeElement !== s) s.value = t;
    const o = $('.player output', box); if (o) o.textContent = `${clock(t)} of ${clock(length)}`;
    if (!voice || !playing) return;
    const v = t - (stage.lead ?? 0);
    if (v >= 0 && voice.paused && v < voice.duration) { voice.currentTime = v; voice.play().catch(() => {}); } else if (!voice.paused && Math.abs(voice.currentTime - v) > .35) voice.currentTime = Math.max(0, v);
  };
  const setPlaying = on => { playing = on; $('[data-part=play]', box).textContent = on ? 'Pause' : 'Play'; say({ type: 'play', on }); if (!on) voice?.pause(); };
  const setFree = on => { free = on; const b = $('[data-part=camera]', box); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Film camera' : 'Look around'; };
  const seek = t => { at = t; say({ type: 'seek', t }); voice?.pause(); };

  // ---- sliders
  const changed = () => {
    const dirty = JSON.stringify(Object.entries(was).sort()) !== JSON.stringify(Object.entries(now).sort());
    $('[data-part=save-row]', box).hidden = !dirty;
    clearTimeout(timer); timer = setTimeout(() => load(true), kind === 'character' ? 350 : 500);
    if (!frame) act(null, start);
  };
  $('[data-part=sliders]', box)?.addEventListener('input', ev => {
    const row = ev.target.closest('[data-ctl]'), c = d.controls.find(x => x.id === row.dataset.ctl);
    now[c.id] = c.kind === 'number' ? +ev.target.value : ev.target.value;
    if (c.kind === 'number') $('output', row).textContent = near(now[c.id]);
    $('[data-reset]', row).hidden = false; changed();
  });

  box.onclick = ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    const t = b.dataset;
    if (t.part === 'live') act(null, start);
    else if (t.part === 'play') { if (!playing && at >= length - .1) seek(0); setPlaying(!playing); }
    else if (t.part === 'camera') { say({ type: 'view', view: free ? 'film' : 'free' }); setFree(!free); }
    else if (t.view) say({ type: 'view', view: t.view });
    else if (t.shot) act(null, async () => { await start(); at = +t.shot + .05; seek(at); });
    else if ('reset' in t) { const row = b.closest('[data-ctl]'), c = d.controls.find(x => x.id === row.dataset.ctl); ev.preventDefault(); delete now[c.id]; row.outerHTML = control(c); changed(); }
    else if (t.part === 'undo') { for (const k of Object.keys(now)) delete now[k]; Object.assign(now, was); $('[data-part=sliders]', box).innerHTML = sliders(d); changed(); }
    else if (t.part === 'save') act(b, async () => {
      const tweaks = { ...now }; for (const k of Object.keys(was)) if (!(k in now)) tweaks[k] = null;
      done(await api(base, 'PATCH', { tweaks }));
    });
    else if (t.part === 'make' || t.part === 'fresh') act(b, async () => {
      const text = note.value.trim();
      if (t.part === 'make' && d.take && !text) { note.focus(); throw new Error('Say what should change first.'); }
      if (t.part === 'fresh' && !confirm('Let the crew design it again from the description? The version you have is kept.')) return;
      done(await api(`${base}/make`, 'POST', { note: t.part === 'fresh' ? '' : text, approve: most }));
    });
    else if (t.part === 'try') act(b, async () => done(await api(`${base}/code`, 'POST', { code: $('[data-part=code]', box).value })));
    else if (t.version) compare(p, d, t.version, kind, base, done);
  };
  box.onchange = ev => {
    const t = ev.target.dataset;
    if (t.part === 'lock') act(null, async () => { const q = await api(base, 'PATCH', { locked: ev.target.checked }); $('.locked', box).disabled = ev.target.checked; done(q, true); });
    if (t.part === 'mood' && ev.target.value) say({ type: 'mood', mood: ev.target.value });
    if (t.part === 'act' && ev.target.value) { say({ type: 'act', act: ev.target.value }); ev.target.value = ''; }
  };
  $('[data-part=seek]', box)?.addEventListener('input', ev => seek(+ev.target.value));
  if (d.take && kind !== 'score' && matchMedia('(min-width: 900px) and (pointer: fine)').matches && localStorage.getItem('live') !== 'off') act(null, start);
}

/** Two versions next to each other. */
function compare(p, d, id, kind, base, done) {
  const box = $('#compare'), i = d.versions.findIndex(v => v.id === id), j = d.versions.findIndex(v => v.id === d.take), v = d.versions[i];
  const show = (x, n) => `<figure>${kind === 'score' ? `<img alt="" src="${media(p, x.file.replace(/\.\w+$/, '.jpg'))}"><audio controls preload="none" src="${media(p, x.file)}"></audio>` : `<img alt="Version ${n + 1}" src="${media(p, x.file)}">`}
    <figcaption><b>Version ${n + 1}</b>${x.id === d.take ? ' <span class="good">In use</span>' : ''}${x.issues.length ? `<ul class="small soft">${x.issues.slice(0, 4).map(t => `<li>${esc(cap(t))}</li>`).join('')}</ul>` : ''}</figcaption></figure>`;
  box.innerHTML = `<div class="stack"><h2 tabindex="-1" autofocus>${esc(d.name)}</h2><div class="compare ${id === d.take ? 'one' : ''}">${id === d.take ? '' : show(d.versions[j], j)}${show(v, i)}</div>
    <div class="actions">${id === d.take ? '' : `<button class="primary" data-use>Use version ${i + 1}</button>`}<button data-shut>Close</button></div></div>`;
  box.onclick = ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if ('shut' in b.dataset) box.close();
    if ('use' in b.dataset) act(b, async () => { const q = await api(`${base}/choose`, 'POST', { take: id }); box.close(); done(q); });
  };
  box.showModal();
}
