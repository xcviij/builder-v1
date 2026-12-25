const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const usd = n => !n ? 'Free' : n < 0.1 ? `$${n.toFixed(3).replace(/0$/, '')}` : `$${n.toFixed(2)}`;
const cap = s => s && s[0].toUpperCase() + s.slice(1);
const span = s => s < 60 ? `${s} seconds` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} minute${s > 60 ? 's' : ''}`;
const wait = m => m < 1.5 ? 'about a minute' : m < 90 ? `about ${Math.round(m)} minutes` : `about ${(m / 60).toFixed(1)} hours`;
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

let catalog, poll, film = null, picked = null, seen = '';

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body),
  }).catch(() => { throw new Error('Story Studio is not running. Start it again, then retry.'); });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'That could not be saved. Check what you entered.');
  return data;
}
let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 7000);
}
/** Run an action with its button disabled, and show any failure. */
async function act(button, fn) {
  if (button) button.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message); } finally { if (button?.isConnected) button.disabled = false; }
}

// ---------------------------------------------------------------- home

const SAMPLES = [
  'A shy lighthouse keeper discovers the light has been guiding a lonely whale home every night.',
  'A tiny robot in a flooded city grows the last sunflower and has to decide who to give it to.',
  'Two rival bakers are snowed in together the night before the village festival.',
];
const LENGTHS = [15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 420, 600];
const defaults = { idea: '', verbatim: false, style: 'storybook', look_notes: '', aspect: 'landscape', resolution: 720, length: 60, pace: 'normal',
  tone: 'auto', audience: 'everyone', view: 'narrator', notes: '', mode: 'free', engines: null, narrator: '', voice_speed: 1,
  captions: true, caption_style: 'classic', music: true, sounds: true, review: false, cast_from: '', cast_names: '' };
const OPTIONS = Object.keys(defaults).filter(k => !['mode', 'cast_from', 'cast_names'].includes(k));
const SPEEDS = [[0.85, 'Slower'], [1, 'Normal'], [1.15, 'Faster']];
let draft = { ...defaults };
try { draft = { ...defaults, ...JSON.parse(localStorage.getItem('draft') || '{}') }; } catch { /* start fresh */ }

const option = (value, label, on) => `<option value="${esc(value)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
const engineOptions = (group, current) => Object.entries(catalog.engines[group])
  .map(([id, e]) => option(id, `${e.label} · ${e.price || 'Free'}${e.consistent ? ' · same characters' : ''}`, id === current)).join('');
const picks = (items, current) => (Array.isArray(items) ? items.map(v => [v, cap(v)]) : Object.entries(items)).map(([v, l]) => option(v, l, String(v) === String(current))).join('');
const chips = (name, items, current) => `<div class="chips">${items.map(([v, l]) =>
  `<label class="chip"><input type="radio" name="${name}" value="${v}" ${String(v) === String(current) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;

async function home() {
  document.title = 'Story Studio';
  if (!draft.engines) draft.engines = { ...catalog.modes[draft.mode]?.engines ?? catalog.modes.free.engines };
  const films = await api('/projects');
  app.innerHTML = `
  <h1>What's your story?</h1>
  <form class="composer">
    <div class="idea">
      <textarea name="idea" aria-label="Your story" maxlength="12000" placeholder="One line is enough. Or paste a whole story.">${esc(draft.idea)}</textarea>
      <div class="foot">
        <label class="check"><input type="checkbox" name="verbatim" ${draft.verbatim ? 'checked' : ''}> Narrate my exact words</label>
        <button class="quiet small" type="button" id="sample">Give me an idea</button>
      </div>
    </div>
    ${draft.cast_from ? `<div class="notice" style="margin:0"><p>Returning characters: <b>${esc(draft.cast_names)}</b></p><button type="button" id="no-cast">Start with a new cast</button></div>` : ''}
    <fieldset id="lengths"><legend>Length: <output id="length-now">${span(draft.length)}</output></legend>
      <input type="range" name="length" min="0" max="${LENGTHS.length - 1}" value="${Math.max(0, LENGTHS.findIndex(l => l >= draft.length))}" aria-valuetext="${span(draft.length)}" aria-label="Length">
      <div class="ends soft small"><span>15 seconds</span><span>10 minutes</span></div></fieldset>
    <fieldset><legend>Quality</legend><div class="modes" id="modes"></div></fieldset>
    <fieldset><legend>Look</legend>${chips('style', Object.entries(catalog.styles), draft.style)}</fieldset>
    <div class="pair">
      <fieldset><legend>Pace</legend>${chips('pace', Object.entries(catalog.paces), draft.pace)}</fieldset>
      <fieldset><legend>Shape</legend>${chips('aspect', [['landscape', 'Wide'], ['portrait', 'Tall, for phones']], draft.aspect)}</fieldset>
    </div>
    <details id="story-options"><summary>Story options</summary><div class="grid">
      <label class="field"><span>Tone</span><select name="tone">${picks(catalog.tones, draft.tone)}</select></label>
      <label class="field"><span>Made for</span><select name="audience">${picks(catalog.audiences, draft.audience)}</select></label>
      <label class="field"><span>Told by</span><select name="view">${picks(catalog.views, draft.view)}</select></label>
      <label class="field wide"><span>Anything it must include?</span><textarea name="notes" maxlength="1000" placeholder="Mia is seven, with curly red hair and yellow boots. End with the two of them dancing.">${esc(draft.notes)}</textarea></label>
      <label class="field wide"><span>Your own style details</span><input type="text" name="look_notes" maxlength="300" placeholder="Autumn colors, thick ink outlines" value="${esc(draft.look_notes)}"></label>
      </div></details>
    <details ${draft.mode === 'custom' ? 'open' : ''}><summary>Engines, voice and sound</summary><div id="engines"></div></details>
    <div class="go"><button class="primary" id="create">Create film</button><p class="soft" id="cost"></p></div>
  </form>
  ${films.length ? `<section class="recent"><h2>Your films</h2><div class="films">${films.map(card).join('')}</div></section>` : ''}`;
  const form = $('form', app);

  const drawModes = async () => {
    const box = $('#modes'), all = Object.entries(catalog.modes);
    const body = e => ({ engines: e, length: draft.length, pace: draft.pace, voice_speed: draft.voice_speed, idea: draft.idea, verbatim: draft.verbatim });
    const prices = await Promise.all([...all.map(([, m]) => m.engines), draft.engines].map(e => api('/estimate', 'POST', body(e))));
    if (!box.isConnected) return;
    const tile = (id, label, blurb, p) => `<label class="mode"><input type="radio" name="mode" value="${id}" ${draft.mode === id ? 'checked' : ''}>
      <span class="row"><b>${esc(label)}</b><span class="price">${p.likely ? 'about ' + usd(p.likely) : '$0'}</span></span>
      <span class="soft small">${esc(blurb)}</span></label>`;
    box.innerHTML = all.map(([id, m], i) => tile(id, m.label, m.blurb, prices[i])).join('')
      + (draft.mode === 'custom' ? tile('custom', 'Your mix', 'The engines you chose below', prices.at(-1)) : '');
    const mine = draft.price = prices.at(-1);
    const names = mine.missing.map(k => catalog.keys[k].label).join(' and ');
    const plan = `${mine.scenes} scenes${draft.verbatim && draft.idea.trim() ? `, ${span(Math.max(1, mine.seconds))} long` : ''}. Takes ${wait(mine.minutes)} to make`;
    $('#cost').innerHTML = names ? `Needs your ${esc(names)} key. <button class="quiet" type="button" data-keys>Add key</button>`
      : mine.likely ? `${plan}, for about ${usd(mine.likely)}. It will never spend more than ${usd(mine.limit)}.` : `${plan}. Nothing to pay.`;
    $('#create').disabled = !!names;
  };
  const drawEngines = () => {
    const e = draft.engines, narrators = catalog.narrators[e.voice];
    if (!narrators[draft.narrator]) draft.narrator = Object.keys(narrators)[0];
    const pick = (group, label) => `<label class="field"><span>${label}</span><select name="engine-${group}">${engineOptions(group, e[group])}</select>
      <span class="soft small" style="font-weight:400">${esc(catalog.engines[group][e[group]].blurb)}</span></label>`;
    $('#engines').innerHTML = `<div class="grid">${pick('writer', 'Script')}${pick('image', 'Pictures')}${pick('video', 'Movement')}${pick('voice', 'Voice')}
      ${e.voice === 'silent' ? '' : `<label class="field"><span>Narrator</span><select name="narrator">${Object.entries(narrators).map(([v, l]) => option(v, l, v === draft.narrator)).join('')}</select></label>`}
      ${e.voice === 'silent' ? '' : `<label class="field"><span>Speaking speed</span><select name="voice_speed">${SPEEDS.map(([v, l]) => option(v, l, v === draft.voice_speed)).join('')}</select></label>`}
      <label class="field"><span>Caption style</span><select name="caption_style">${picks(catalog.captions, draft.caption_style)}</select></label>
      <label class="field"><span>Picture size</span><select name="resolution">${[[720, '720p'], [1080, '1080p, Full HD']].map(([v, l]) => option(v, l, v === draft.resolution)).join('')}</select></label>
      <div class="stack">${[['captions', 'Show captions'], ['music', 'Add music'], ['sounds', 'Add background sounds'], ['review', 'Let me check the script and cast first']].map(([k, l]) =>
        `<label class="check"><input type="checkbox" name="${k}" ${draft[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`;
  };
  const changed = () => { localStorage.setItem('draft', JSON.stringify(draft)); return drawModes().catch(e => toast(e.message)); };
  const lengths = () => { $('#lengths').hidden = draft.verbatim; };
  drawEngines(); lengths(); changed();

  let typing;
  form.addEventListener('input', ev => {
    if (ev.target.name === 'length') {
      draft.length = LENGTHS[ev.target.value];
      $('#length-now').textContent = span(draft.length); ev.target.setAttribute('aria-valuetext', span(draft.length));
      clearTimeout(typing); typing = setTimeout(changed, 200);
    }
    if (ev.target.name === 'idea') { draft.idea = ev.target.value; clearTimeout(typing); typing = setTimeout(changed, 350); }
  });
  form.addEventListener('change', ev => {
    const { name, value, checked, type } = ev.target;
    if (name === 'idea' || name === 'length') return;
    if (name === 'mode') {
      draft.mode = value;
      if (value !== 'custom') {
        const m = catalog.modes[value];
        Object.assign(draft, { engines: { ...m.engines }, resolution: m.resolution, review: m.review });
      }
      drawEngines();
    } else if (name.startsWith('engine-')) {
      draft.engines[name.slice(7)] = value; draft.mode = 'custom'; drawEngines();
      $(`[name="${name}"]`, form).focus();
    } else draft[name] = type === 'checkbox' ? checked : ['resolution', 'voice_speed'].includes(name) ? +value : value;
    lengths(); changed();
  });
  if ($('#no-cast')) $('#no-cast').onclick = ev => { draft.cast_from = draft.cast_names = ''; ev.target.closest('.notice').remove(); changed(); };
  $('#sample').onclick = () => {
    const i = SAMPLES.indexOf(draft.idea);
    form.idea.value = draft.idea = SAMPLES[(i + 1) % SAMPLES.length];
    form.verbatim.checked = draft.verbatim = false;
    lengths(); changed();
  };
  form.onsubmit = ev => {
    ev.preventDefault();
    clearTimeout(typing);
    draft.idea = form.idea.value;
    if (draft.idea.trim().length < 3) { form.idea.focus(); return toast('Type a story idea first.'); }
    act($('#create'), async () => {
      await changed();  // the limit must match the text that is sent
      const { mode, price, cast_names, ...body } = draft;
      if (price.missing.length) return settings();
      const p = await api('/projects', 'POST', { ...body, approve: price.limit });
      draft.idea = draft.notes = draft.cast_from = draft.cast_names = ''; localStorage.setItem('draft', JSON.stringify(draft));
      location.hash = `#/film/${p.id}`;
    });
  };
}

const LABEL = { queued: 'Waiting', running: 'Being made', review: 'Script ready to check', error: 'Needs attention', cancelled: 'Stopped' };
const card = f => `<a class="film" href="#/film/${f.id}">
  <span class="cover" ${f.cover ? `style="background-image:url(/media/${f.id}/${f.cover})"` : ''}></span>
  <span><b>${esc(f.title)}</b><br><span class="soft small">${f.status === 'ready' ? clock(f.seconds) : LABEL[f.status]}${f.spent ? ` · ${usd(f.spent)}` : ''}</span></span></a>`;

// ---------------------------------------------------------------- film page

const busy = p => p.status === 'queued' || p.status === 'running';
const take = (s, kind) => s.takes.find(t => t.id === s.chosen[kind]);
const media = (p, t) => `/media/${p.id}/${t.file}`;

async function open(id) {
  const p = await api(`/projects/${id}`);
  if (location.hash !== `#/film/${id}`) return;
  show(p);
}

function show(p, force) {
  clearTimeout(poll);
  if (busy(p)) poll = setTimeout(() => open(p.id).catch(e => { toast(e.message); poll = setTimeout(() => show(p, true), 5000); }), 1200);
  const now = JSON.stringify(p);
  if (now === seen && !force && $('.stage')) return;
  // Moving progress is the only change most of the time: don't rebuild the page for it.
  const same = film && film.id === p.id && $('.stage') && busy(p) && busy(film)
    && JSON.stringify([p.scenes, p.characters, p.title, p.film]) === JSON.stringify([film.scenes, film.characters, film.title, film.film]);
  seen = now; film = p;
  if (same && !force) return progress(p);
  if (!p.scenes.some(s => s.id === picked)) picked = busy(p) ? null : p.scenes[0]?.id ?? null;
  document.title = `${p.scenes.length ? p.title : 'New film'} · Story Studio`;
  const locked = busy(p) ? 'disabled' : '';
  const scroll = $('.strip')?.scrollLeft || 0;
  app.innerHTML = `<div class="${p.aspect}">
    <div class="head"><div><h1>${esc(p.scenes.length ? p.title : 'Your new film')}</h1>
      <p class="soft">${p.film ? `${clock(p.film_seconds)} · ` : ''}${p.spent ? `${usd(p.spent)} spent` : 'Free so far'}</p></div>
      <div class="actions"><button data-do="again">Make another version</button>
      ${p.characters.length ? '<button data-do="sequel">New story, same cast</button>' : ''}
      ${p.film ? `<a class="button" href="/api/projects/${p.id}/captions.srt">Captions file</a><a class="button" href="/media/${p.id}/${p.film}?download=true">Download</a>` : ''}
      <button class="danger" data-do="delete" ${locked}>Delete</button></div></div>
    <div class="stage">${stage(p)}</div>
    ${notices(p)}
    ${castPanel(p, locked)}
    <div class="strip" role="group" aria-label="Scenes">${p.scenes.map((s, i) => frame(p, s, i)).join('')}</div>
    <div id="editor">${editor(p)}</div>
    ${p.scenes.length ? filmSettings(p, locked) : ''}</div>`;
  if ($('.strip')) $('.strip').scrollLeft = scroll;
  progress(p);
  if (picked) loadPrices(p, picked);
}

function stage(p) {
  if (busy(p)) return `<div class="wait"><p class="now"></p><div class="bar" role="progressbar" aria-label="Progress"><i></i></div>
    <p class="soft small">You can leave this page. The film keeps going.</p><button data-do="cancel">Stop</button></div>`;
  const cover = p.scenes.map(s => take(s, 'image')).find(Boolean);
  if (p.film) return `<video controls playsinline ${cover ? `poster="${media(p, cover)}"` : ''} src="/media/${p.id}/${p.film}"></video>`;
  if (p.status === 'review') return '<div class="wait"><p class="now">The script is ready</p><p class="soft">Meet your cast below, read each scene and change anything you like. Then make the film.</p></div>';
  return `<div class="wait"><p class="now">${p.status === 'cancelled' ? 'Stopped' : 'This film is not finished yet'}</p>
    <p class="soft">Everything made so far is kept.</p></div>`;
}
function progress(p) {
  if (!busy(p) || !$('.wait .now')) return;
  $('.wait .now').textContent = p.step || 'Starting';
  $('.bar i').style.width = `${p.progress * 100}%`;
  $('.bar').setAttribute('aria-valuenow', Math.round(p.progress * 100));
}
function notices(p) {
  if (busy(p)) return '';
  const cost = p.quote.likely ? ` · up to ${usd(p.quote.limit)}` : '';
  const time = p.quote.minutes ? ` It takes ${wait(p.quote.minutes)}.` : '';
  const go = label => `<button class="primary" data-do="build">${label}${cost}</button>`;
  let out = '';
  if (p.error) out += `<div class="notice"><p>${esc(p.error)}</p>${p.film ? '' : go('Continue')}</div>`;
  else if (p.status === 'review') out += `<div class="notice"><p>Happy with the cast and script?${time}</p>${go('Make the film')}</div>`;
  else if (!p.film) out += `<div class="notice"><p>Pick up where it stopped.${time}</p>${go('Continue')}</div>`;
  if (p.film && p.outdated) out += `<div class="notice"><p>You've made changes since this version.</p>${go('Update film')}</div>`;
  if (p.warnings.length) out += `<div class="notice"><ul>${p.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
  return out;
}
let openCast = null;
function castPanel(p, locked) {
  if (!p.scenes.length && !p.characters.length) return '';
  const steady = catalog.engines.image[p.engines.image]?.consistent;
  const tile = c => {
    const pic = take(c, 'portrait');
    return `<button class="person" data-person="${c.id}" aria-expanded="${openCast === c.id}">
      <span class="face" ${pic ? `style="background-image:url(${media(p, pic)})"` : ''}>${pic ? '' : 'No portrait'}</span>
      <b>${esc(c.name)}</b><span class="soft small">${c.scenes.length ? `In ${c.scenes.length} scene${c.scenes.length > 1 ? 's' : ''}` : 'Not in any scene'}</span></button>`;
  };
  return `<section class="panel stack" id="cast"><div class="between"><h2>Cast</h2><button class="small" data-person="new" ${locked}>Add a character</button></div>
    <p class="soft small">${steady ? 'Every picture is drawn from these portraits, so characters look the same in each scene.'
      : 'This picture engine only reads words. Each description goes into every picture, but faces and clothes will still vary. Pick an engine marked "same characters" in Film settings to lock them.'}</p>
    ${p.characters.length ? `<div class="people">${p.characters.map(tile).join('')}</div>` : ''}
    ${openCast ? personForm(p, p.characters.find(c => c.id === openCast), locked) : ''}
    ${p.places.length ? `<details ${$('#places')?.open ? 'open' : ''} id="places"><summary>Places</summary><div class="grid">${p.places.map((x, i) =>
      `<form class="field" data-place="${i}"><span>${esc(x.name)}</span><textarea name="look" maxlength="600" ${locked}>${esc(x.look)}</textarea><div><button class="small" ${locked}>Save place</button></div></form>`).join('')}</div></details>` : ''}</section>`;
}
function personForm(p, c, locked) {
  const isNew = !c;
  c ??= { name: '', look: '', noun: '', kind: '', voice: '', takes: [], chosen: {}, scenes: [] };
  const voices = catalog.narrators[p.engines.voice], able = Object.entries(catalog.engines.image).filter(([id]) => id !== 'backdrop');
  const current = able.some(([id]) => id === p.engines.image) ? p.engines.image : 'pollinations';
  const drawn = c.scenes.some(n => take(p.scenes[n - 1], 'image'));
  return `<div class="editor person-form"><form class="stack" id="person">
      <label class="field"><span>Name</span><input type="text" name="name" maxlength="40" required value="${esc(c.name)}" ${locked}></label>
      <label class="field"><span>What they are</span><input type="text" name="noun" maxlength="40" placeholder="fox, old man, robot" value="${esc(c.noun)}" ${locked}></label>
      <label class="field"><span>Exactly how they look</span><textarea name="look" maxlength="600" minlength="3" required placeholder="A small red fox with a white chin, green eyes and a blue wool scarf" ${locked}>${esc(c.look)}</textarea></label>
      <label class="field"><span>Voice when they speak</span><select name="voice" ${locked}>${option('', c.speaks_as && !c.voice ? `Automatic: ${voices[c.speaks_as]}` : 'Automatic', !c.voice)}${picks(voices, c.voice)}</select></label>
      ${drawn ? `<label class="check"><input type="checkbox" name="redraw" ${locked}> Draw their scenes again too</label>` : ''}
      <div class="actions"><button ${locked}>${isNew ? 'Add character' : 'Save character'}</button>
        ${isNew ? '' : `<button type="button" class="quiet danger" data-do="uncast" ${locked}>Remove</button>`}</div></form>
    ${isNew ? '' : `<div class="stack"><h3>Portraits</h3>${takeList(p, c, 'portrait')}
      <input type="text" id="portrait-note" maxlength="500" aria-label="What should change?" placeholder="What should change? (optional)" ${locked}>
      <div class="try"><select aria-label="Portrait engine" id="portrait-engine" ${locked}>${able.map(([id, e]) => option(id, `${e.label} · ${e.price || 'Free'}`, id === current)).join('')}</select>
      <button data-do="portrait" ${locked}>Draw portrait</button></div>
      <p class="soft small">Changing the portrait does not change pictures already made. Tick "Draw their scenes again too" and save for that.</p></div>`}</div>`;
}
function frame(p, s, i) {
  const pic = take(s, 'image');
  return `<button class="frame ${s.status ? 'busy' : ''}" data-scene="${s.id}" aria-pressed="${s.id === picked}" aria-label="Scene ${i + 1}">
    <span class="shot" ${pic ? `style="background-image:url(${media(p, pic)})"` : ''}>${pic ? '' : 'No picture yet'}</span>
    <small>${i + 1}${s.status ? ` · ${esc(s.status)}` : take(s, 'clip') ? ` · ${esc(catalog.engines.video[take(s, 'clip').engine]?.label)}` : ''}</small></button>`;
}
function takeList(p, s, kind) {
  const list = s.takes.filter(t => t.kind === kind);
  if (!list.length) return '';
  const group = kind === 'clip' ? 'video' : 'image';
  const from = t => s.takes.find(x => x.id === t.source);
  return `<div class="takes">${list.map(t => { const on = s.chosen[kind] === t.id; return `<div class="take ${on ? 'on' : ''}">
    ${kind === 'clip' ? `<video controls muted loop playsinline preload="none" ${from(t) ? `poster="${media(p, from(t))}"` : ''} src="${media(p, t)}"></video>` : `<img alt="${esc(s.visual || s.look)}" loading="lazy" src="${media(p, t)}">`}
    <span class="small"><b>${esc(catalog.engines[group][t.engine]?.label || t.engine)}</b> <span class="soft">${usd(t.cost)}</span></span>
    ${t.note ? `<span class="soft small">${esc(t.note)}</span>` : ''}
    ${on ? `<span class="good small">${kind === 'portrait' ? 'In use' : 'In the film'}</span>` : `<button data-choose="${t.id}" ${busy(p) ? 'disabled' : ''}>Use this one</button>`}</div>`; }).join('')}</div>`;
}
function editor(p) {
  const i = p.scenes.findIndex(s => s.id === picked), s = p.scenes[i];
  if (!s) return '';
  const locked = busy(p) ? 'disabled' : '', v = take(s, 'voice');
  const attempt = (kind, group, label) => `${kind === 'image' && take(s, 'image') ? `<input type="text" data-note="image" maxlength="500" aria-label="What should change in the picture?" placeholder="What should change? (optional)" ${locked}>` : ''}
    <div class="try"><select aria-label="${label} engine" data-engine="${kind}" ${locked}>${engineOptions(group, p.engines[group])}</select>
    <button data-retake="${kind}" ${locked}>Try it</button></div>`;
  return `<section class="panel stack"><div class="between"><h2>Scene ${i + 1}</h2>
      <div class="actions"><button class="quiet small" data-move="-1" ${locked || (i ? '' : 'disabled')}>Move earlier</button>
      <button class="quiet small" data-move="1" ${locked || (i < p.scenes.length - 1 ? '' : 'disabled')}>Move later</button>
      <button class="quiet small" data-do="add" ${locked}>Add scene after</button>
      ${p.scenes.length > 1 ? `<button class="quiet danger small" data-do="drop" ${locked}>Remove scene</button>` : ''}</div></div>
    ${s.place || s.shot ? `<p class="soft small">${esc([p.chapters.length > 1 && p.chapters[s.chapter]?.title, s.place, cap(s.shot)].filter(Boolean).join(' · '))}</p>` : ''}
    <div class="editor">
      <form class="stack" id="words">
        <label class="field"><span>Narration</span><textarea name="narration" maxlength="1500" ${locked}>${esc(s.narration)}</textarea>
          ${p.characters.length ? `<span class="hint">For a spoken line, start a new line with the name, like "${esc(p.characters[0].name)}: Wait for me!"</span>` : ''}</label>
        ${v?.file ? `<audio controls preload="none" src="${media(p, v)}" style="width:100%"></audio>` : ''}
        <label class="field"><span>What we see</span><textarea name="visual" maxlength="1500" ${locked}>${esc(s.visual)}</textarea></label>
        ${p.characters.length ? `<fieldset><legend class="small">Who is in it</legend><div class="checks">${p.characters.map(c =>
          `<label class="check"><input type="checkbox" name="who" value="${esc(c.name)}" ${c.scenes.includes(i + 1) ? 'checked' : ''} ${locked}> ${esc(c.name)}</label>`).join('')}</div></fieldset>` : ''}
        <div class="grid tight">
          <label class="field"><span>Camera</span><select name="camera" ${locked}>${s.camera ? '' : option('', 'Automatic', true)}${picks(catalog.cameras, s.camera)}</select></label>
          <label class="field"><span>In the air</span><select name="atmosphere" ${locked}>${picks(catalog.atmospheres, s.atmosphere)}</select></label>
          <label class="field"><span>Background sound</span><select name="ambience" ${locked}>${picks(catalog.ambiences, s.ambience)}</select></label></div>
        <label class="field"><span>Movement (used by AI video)</span><textarea name="motion" maxlength="600" style="min-height:64px" ${locked}>${esc(s.motion)}</textarea></label>
        <div><button ${locked}>Save scene</button></div>
      </form>
      <div class="stack">
        <h2>Pictures</h2>${takeList(p, s, 'image')}${attempt('image', 'image', 'Picture')}
        <h2>Clips</h2>${takeList(p, s, 'clip')}${take(s, 'image') ? attempt('clip', 'video', 'Clip') : '<p class="soft small">Make a picture first.</p>'}
      </div></div></section>`;
}
function filmSettings(p, locked) {
  const voices = catalog.narrators[p.engines.voice];
  return `<details class="panel" ${$('#film-settings')?.closest('details')?.open ? 'open' : ''}><summary>Film settings</summary><form id="film-settings"><div class="grid">
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="80" value="${esc(p.title)}" ${locked}></label>
    <label class="field"><span>Music mood</span><select name="mood" ${locked}>${new Set(p.chapters.map(c => c.mood)).size > 1 ? option('', 'Follows the story', true) + picks(catalog.moods, '') : picks(catalog.moods, p.chapters[0]?.mood ?? p.mood)}</select></label>
    <label class="field"><span>Voice</span><select name="engine-voice" ${locked}>${engineOptions('voice', p.engines.voice)}</select></label>
    <label class="field"><span>Narrator</span><select name="narrator" ${locked}>${Object.entries(voices).map(([v, l]) => option(v, l, v === p.narrator)).join('')}</select></label>
    <label class="field"><span>Pictures for new scenes</span><select name="engine-image" ${locked}>${engineOptions('image', p.engines.image)}</select></label>
    <label class="field"><span>Movement for new scenes</span><select name="engine-video" ${locked}>${engineOptions('video', p.engines.video)}</select></label>
    <label class="field"><span>Speaking speed</span><select name="voice_speed" ${locked}>${SPEEDS.map(([v, l]) => option(v, l, v === p.voice_speed)).join('')}</select></label>
    <label class="field"><span>Caption style</span><select name="caption_style" ${locked}>${picks(catalog.captions, p.caption_style)}</select></label>
    <div class="stack"><label class="check"><input type="checkbox" name="captions" ${p.captions ? 'checked' : ''} ${locked}> Show captions</label>
    <label class="check"><input type="checkbox" name="music" ${p.music ? 'checked' : ''} ${locked}> Add music</label>
    <label class="check"><input type="checkbox" name="sounds" ${p.sounds ? 'checked' : ''} ${locked}> Add background sounds</label></div>
    </div><p style="margin-top:16px"><button ${locked}>Save settings</button></p></form></details>`;
}

let prices = {};
async function loadPrices(p, sid) {
  if (!p.scenes.find(s => s.id === sid)) return;
  prices = {};
  const got = await api(`/projects/${p.id}/scenes/${sid}/prices`).catch(() => null);
  if (!got || picked !== sid) return;
  prices = got;
  labelRetakes();
}
function labelRetakes() {
  for (const b of document.querySelectorAll('[data-retake]')) {
    const kind = b.dataset.retake, engine = $(`[data-engine="${kind}"]`).value;
    b.textContent = prices[kind] ? `Try it · ${usd(prices[kind][engine])}` : 'Try it';
  }
}

app.addEventListener('change', ev => {
  if (ev.target.dataset.engine) labelRetakes();
  if (ev.target.name === 'engine-voice' && ev.target.form?.id === 'film-settings')
    ev.target.form.narrator.innerHTML = Object.entries(catalog.narrators[ev.target.value]).map(([v, l]) => option(v, l)).join('');
});
app.addEventListener('submit', ev => {
  const f = ev.target, place = f.dataset.place;
  if (!['words', 'film-settings', 'person'].includes(f.id) && place === undefined) return;
  ev.preventDefault();
  const base = `/projects/${film.id}`;
  act(f.querySelector('button:not([type])'), async () => {
    if (f.id === 'words') show(await api(`${base}/scenes/${picked}`, 'PATCH', sceneForm(f)));
    else if (place !== undefined) { const look = f.look.value; await saveWords(); show(await api(`${base}/places/${place}`, 'PATCH', { look })); }
    else if (f.id === 'person') {
      const old = film.characters.find(c => c.id === openCast);
      const body = { name: f.name.value, look: f.look.value, noun: f.noun.value, voice: f.voice.value, kind: old?.kind ?? '', redraw: !!f.redraw?.checked };
      await saveWords();
      const p = await api(`${base}/cast${old ? `/${old.id}` : ''}`, old ? 'PATCH' : 'POST', body);
      if (!old) openCast = p.characters.at(-1).id;
      show(p);
    } else {
      await saveWords();
      const engines = { ...film.engines, voice: f['engine-voice'].value, image: f['engine-image'].value, video: f['engine-video'].value };
      const mood = f.mood.value === (film.chapters[0]?.mood ?? film.mood) && new Set(film.chapters.map(c => c.mood)).size < 2 ? '' : f.mood.value;
      show(await api(base, 'PATCH', { title: f.title.value, ...(mood && { mood }), narrator: f.narrator.value, voice_speed: +f.voice_speed.value,
        captions: f.captions.checked, caption_style: f.caption_style.value, music: f.music.checked, sounds: f.sounds.checked, engines }));
    }
    toast('Saved.');
  });
});
const sceneForm = f => ({ narration: f.narration.value, visual: f.visual.value, motion: f.motion.value, atmosphere: f.atmosphere.value, ambience: f.ambience.value,
  ...(f.camera.value && { camera: f.camera.value }),
  characters: [...f.querySelectorAll('[name=who]:checked')].map(c => c.value) });
/** Typing in a scene that was not saved would be lost by most buttons, so save it first. */
async function saveWords() {
  const f = $('#words'), i = film.scenes.findIndex(s => s.id === picked), s = film.scenes[i];
  if (!f || !s || busy(film)) return;
  const body = sceneForm(f), was = film.characters.filter(c => c.scenes.includes(i + 1)).map(c => c.name);
  if (Object.keys(body).some(k => k === 'characters' ? String(body[k]) !== String(was) : body[k] !== s[k]))
    film = await api(`/projects/${film.id}/scenes/${picked}`, 'PATCH', body);
}
function reuse(p) {
  const mode = Object.keys(catalog.modes).find(m => Object.entries(catalog.modes[m].engines).every(([k, v]) => p.engines[k] === v)) || 'custom';
  draft = { ...defaults, ...Object.fromEntries(OPTIONS.map(k => [k, p[k] ?? defaults[k]])), mode };
  localStorage.setItem('draft', JSON.stringify(draft));
  location.hash = '#/';
}
app.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if ('keys' in b.dataset) return settings();
  if (!film) return;
  const base = `/projects/${film.id}`, d = b.dataset;
  if (d.scene) act(null, async () => { await saveWords(); picked = d.scene; show(film, true); });
  else if (d.person) act(null, async () => { await saveWords(); openCast = openCast === d.person ? null : d.person; show(film, true); });
  else if (d.move) act(b, async () => { await saveWords(); show(await api(`${base}/scenes/${picked}/move`, 'POST', { by: +d.move })); });
  else if (d.choose && b.closest('#cast')) act(b, async () => { await saveWords(); show(await api(`${base}/cast/${openCast}/choose`, 'POST', { take: d.choose })); });
  else if (d.choose) act(b, async () => { await saveWords(); show(await api(`${base}/scenes/${picked}/choose`, 'POST', { take: d.choose })); });
  else if (d.retake) {
    const engine = $(`[data-engine="${d.retake}"]`).value;
    act(b, async () => {
      const agreed = prices[d.retake]?.[engine];
      if (agreed === undefined) throw new Error('Still checking the price. Try again in a moment.');
      const paid = catalog.engines[d.retake === 'clip' ? 'video' : 'image'][engine];
      if (paid.key && !catalog.keys[paid.key].ready) return settings();
      const note = $(`[data-note="${d.retake}"]`)?.value ?? '';
      await saveWords();
      show(await api(`${base}/scenes/${picked}/retake`, 'POST', { kind: d.retake, engine, note, approve: agreed }));
    });
  } else if (d.do === 'build') act(b, async () => {
    const agreed = film.quote.limit;
    await saveWords();
    if (film.quote.limit > agreed) { show(film, true); throw new Error('Your edit changed the price. Check it, then press the button again.'); }
    show(await api(`${base}/build`, 'POST', { approve: agreed }));
  });
  else if (d.do === 'again') {
    reuse(film);
  } else if (d.do === 'sequel') {
    reuse(film);
    Object.assign(draft, { idea: '', notes: '', verbatim: false, cast_from: film.id, cast_names: film.characters.map(c => c.name).join(', ') });
    localStorage.setItem('draft', JSON.stringify(draft));
  } else if (d.do === 'add') act(b, async () => { await saveWords(); const p = await api(`${base}/scenes`, 'POST', { after: picked }); picked = p.added; show(p); $('#words').narration.focus(); });
  else if (d.do === 'uncast') { if (confirm('Remove this character from the film?')) act(b, async () => { await saveWords(); const p = await api(`${base}/cast/${openCast}`, 'DELETE'); openCast = null; show(p); }); }
  else if (d.do === 'portrait') {
    const engine = $('#portrait-engine').value, note = $('#portrait-note').value, e = catalog.engines.image[engine];
    if (e.key && !catalog.keys[e.key].ready) return settings();
    act(b, async () => { await saveWords(); show(await api(`${base}/cast/${openCast}/portrait`, 'POST', { engine, note, approve: e.cost })); });
  } else if (d.do === 'cancel') act(b, async () => { await api(`${base}/cancel`, 'POST'); toast('Stopping after the current step.'); });
  else if (d.do === 'drop') { if (confirm('Remove this scene from the film?')) act(b, async () => show(await api(`${base}/scenes/${picked}`, 'DELETE'))); }
  else if (d.do === 'delete') { if (confirm('Delete this film and everything made for it? This cannot be undone.')) act(b, async () => { await api(base, 'DELETE'); location.hash = '#/'; }); }
});

// ---------------------------------------------------------------- settings

function settings() {
  const d = $('#settings');
  d.innerHTML = `<div class="stack"><h2 id="settings-title">Settings</h2>
    <p class="soft">Free mode needs no keys. Paid engines bill your own account directly. Keys are stored only on this computer.</p>
    ${Object.entries(catalog.keys).map(([id, k]) => `<form class="stack" data-key="${id}" style="gap:6px">
      <label class="field"><span>${esc(k.label)} key ${k.ready ? '<span class="good">Connected</span>' : ''}</span>
      <input type="password" name="value" autocomplete="off" placeholder="${k.ready ? 'Paste a new key to replace it' : 'Paste your key'}"></label>
      <div class="between"><span class="soft small">${esc(k.unlocks)}. <a href="${k.url}" target="_blank" rel="noreferrer">Get a key</a></span>
      <span class="actions">${k.ready ? '<button type="button" class="quiet danger small" data-remove>Remove</button>' : ''}<button>Save key</button></span></div></form>`).join('')}
    <p class="soft small">Prices shown were checked on ${esc(catalog.prices_checked)}. Your provider's own price always applies, so set a budget there too.</p>
    <div><button class="primary" data-close>Done</button></div></div>`;
  if (!d.open) d.showModal();
}
async function setKey(name, value) {
  await api('/keys', 'PUT', { name, value });
  catalog = await api('/catalog');
  settings();
  if (location.hash === '' || location.hash === '#/') home();
}
$('#open-settings').onclick = settings;
$('#settings').addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target;
  if (!f.value.value.trim()) return toast('Paste a key first.');
  act(f.querySelector('button:not([type])'), () => setKey(f.dataset.key, f.value.value));
});
$('#settings').addEventListener('click', ev => {
  if ('close' in ev.target.dataset) $('#settings').close();
  if ('remove' in ev.target.dataset) act(ev.target, () => setKey(ev.target.closest('form').dataset.key, ''));
});

// ---------------------------------------------------------------- start

async function route() {
  clearTimeout(poll);
  film = null; picked = null; openCast = null; seen = ''; app.innerHTML = '';
  const id = location.hash.match(/^#\/film\/([0-9a-f]{12})$/)?.[1];
  try {
    catalog ??= await api('/catalog');
    await (id ? open(id) : home());
  } catch (e) {
    app.innerHTML = `<div class="notice"><p>${esc(e.message)}</p><a class="button" href="#/">Back to your films</a></div>`;
  }
}
addEventListener('hashchange', route);
route();
