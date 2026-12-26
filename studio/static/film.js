// One film: the finished cut, and every part of it on its own page.
import { $, $$, S, SPEEDS, act, api, app, busy, cap, clock, count, engineOptions, esc, media, option, picks, take, toast, usd, wait } from './lib.js';
import { openPart } from './part.js';

let poll, tab = 'film', item = '', drawn = '', settings, again, prices = {};
const three = p => p.engines.image === 'claude-3d';
const tabs = p => [['film', 'Film'], ['story', 'Story'], ['cast', 'Cast'], ...(p.places.length || three(p) ? [['places', 'Places']] : []), ['scenes', 'Scenes'], ['sound', 'Sound'],
  ...(three(p) ? [['crew', 'Crew']] : []), ['look', 'Settings']];
const link = (p, t, i = '') => `#/film/${p.id}/${t}${i ? '/' + i : ''}`;

export function setup(hooks) { ({ settings, again } = hooks); }
export function leave() { clearTimeout(poll); S.film = null; drawn = ''; }

export async function openFilm(id, to = 'film', which = '') {
  if (S.film?.id !== id) drawn = '';
  tab = to; item = which;
  const p = await api(`/projects/${id}`);
  if (location.hash.split('/')[2] !== id) return;
  show(p);
}
function show(p, keep) {
  clearTimeout(poll);
  if (p.error && busy(S.film ?? p) && S.film?.id === p.id) toast(p.error);
  if (busy(p)) poll = setTimeout(() => openFilm(p.id, tab, item).catch(e => { toast(e.message); poll = setTimeout(() => show(p), 5000); }), 1200);
  S.film = p;
  if (!tabs(p).some(([id]) => id === tab)) tab = 'film';
  if (tab === 'scenes' && !p.scenes.some(s => s.id === item)) item = p.scenes[0]?.id ?? '';
  if (['cast', 'places'].includes(tab) && item !== 'new') { const list = tab === 'cast' ? p.characters : p.places; if (!list.some(x => x.id === item)) item = list[0]?.id ?? ''; }
  document.title = `${p.scenes.length ? p.title : 'New film'} · Story Studio`;
  if (!$('.film-page')) app.innerHTML = '<div class="film-page"><div id="head"></div><nav class="tabs" aria-label="Parts of the film"></nav><div id="banner"></div><div id="body"></div></div>';
  $('.film-page').className = `film-page ${p.aspect}`;
  put('#head', head(p)); put('.tabs', tabs(p).map(([id, l]) => `<a href="${link(p, id)}" ${id === tab ? 'aria-current="page"' : ''}>${l}</a>`).join(''));
  const here = $('.tabs [aria-current]'), row = $('.tabs'); if (here && row.dataset.at !== tab) { row.dataset.at = tab; row.scrollLeft = here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2; }
  put('#banner', banner(p)); progress(p);
  // Redraw a page only when something on it changed, so that nobody loses what they are typing, playing or looking at.
  const key = JSON.stringify([tab, item, p.id, { ...p, progress: 0, step: 0, detail: 0, status: 0, error: 0, spent: 0, quote: 0, limit: 0, scenes: p.scenes.map(s => ({ ...s, status: 0 })) }, tab === 'film' && busy(p)]);
  if (key !== drawn && !keep) body(p);
  drawn = key;
  $$('#body .work').forEach(f => { f.disabled = busy(p); });
}
/** Change part of the page only if it is different. */
function put(sel, html) { const el = $(sel); if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; } }

function head(p) {
  return `<div class="head"><div><h1>${esc(p.scenes.length ? p.title : 'Your new film')}</h1>
      <p class="soft">${p.film ? `${clock(p.film_seconds)} · ` : ''}${p.spent ? `${usd(p.spent)} spent` : 'Free so far'}</p></div>
    <div class="actions">${p.film ? `<a class="button" href="/media/${p.id}/${p.film}?download=true">Download</a>` : ''}
      <details class="menu"><summary>More</summary><div>
        ${p.film ? `<a href="/api/projects/${p.id}/captions.srt">Captions file</a>` : ''}<button data-do="again">Make another version</button>
        ${p.characters.length ? '<button data-do="sequel">New story, same cast</button>' : ''}<button class="danger" data-do="delete" ${busy(p) ? 'disabled' : ''}>Delete</button></div></details></div></div>`;
}
function banner(p) {
  if (busy(p)) return `<div class="working"><p class="now"></p><div class="bar" role="progressbar" aria-label="Progress"><i></i></div><div class="between"><span class="soft small detail"></span><button class="small" data-do="cancel">Stop</button></div></div>`;
  const cost = p.quote.likely ? ` · up to ${usd(p.quote.limit)}` : '', time = p.quote.minutes ? ` It takes ${wait(p.quote.minutes)}.` : '';
  const go = label => `<button class="primary" data-do="build">${label}${cost}</button>`, late = p.scenes.filter(s => s.stale).length;
  let out = '';
  if (p.error) out += `<div class="notice" role="alert"><p>${esc(p.error)}</p><div class="actions"><button ${p.status === 'error' ? 'class="quiet"' : ''} data-do="seen">Close</button>${p.status === 'error' ? go('Continue') : ''}</div></div>`;
  if (p.status === 'review') out += `<div class="notice"><p>Look through the story, cast and places, and change anything you like. Happy with them?${time}</p>${go('Make the film')}</div>`;
  else if (!p.film && !(p.error && p.status === 'error')) out += `<div class="notice"><p>Pick up where it stopped.${time}</p>${go('Continue')}</div>`;
  if (p.film && (p.outdated || late)) out += `<div class="notice"><p>You've made changes since this version${late ? `, and ${count(late, 'scene')} will be drawn again` : ''}.${time}</p>${go('Update film')}</div>`;
  if (p.warnings.length) out += `<div class="notice"><ul>${p.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
  return out;
}
function progress(p) {
  if (!busy(p) || !$('.working .now')) return;
  $('.working .now').textContent = p.step || 'Starting';
  $('.working .detail').textContent = p.detail || 'You can leave this page. The work goes on.';
  $('.bar i').style.width = `${p.progress * 100}%`;
  $('.bar').setAttribute('aria-valuenow', Math.round(p.progress * 100));
}

function body(p) {
  const scroll = $('.strip')?.scrollLeft || 0, box = $('#body');
  box.innerHTML = { film: filmTab, story: storyTab, cast: castTab, places: placesTab, scenes: scenesTab, sound: soundTab, crew: crewTab, look: lookTab }[tab](p);
  if ($('.strip')) $('.strip').scrollLeft = scroll;
  const slot = $('[data-slot]', box);
  if (slot) openPart(slot, p, slot.dataset.slot, slot.dataset.id, { extra: $('template', slot)?.innerHTML ?? '', done: (q, keep) => show(q, keep) }).then(() => { $$('#body .work').forEach(f => { f.disabled = busy(S.film ?? p); }); });
  if (tab === 'scenes' && !three(p)) loadPrices(p, item);
  if (tab === 'crew') crewLog(p);
}
const work = (inner, cls = '') => `<fieldset class="work ${cls}">${inner}</fieldset>`;

// ---------------------------------------------------------------- the film and what it is made of

function filmTab(p) {
  const cover = p.scenes.map(s => take(s, 'image')).find(Boolean);
  const screen = p.film ? `<video controls playsinline ${cover ? `poster="${media(p, cover)}"` : ''} src="${media(p, p.film)}"></video>`
    : `<div class="wait"><p class="now">${busy(p) ? 'Your film is being made' : p.status === 'review' ? 'The story is ready' : p.status === 'cancelled' ? 'Stopped' : 'This film is not finished yet'}</p>
      <p class="soft">${busy(p) ? 'Open the other pages to see each part as soon as it exists.' : p.status === 'review' ? 'Meet your cast, walk through the places and read each scene.' : 'Everything made so far is kept.'}</p></div>`;
  const pic = (file, contain) => `<span class="pic ${contain ? 'contain' : ''}" ${file ? `style="background-image:url(${media(p, file)})"` : ''}></span>`;
  const score = take(p.score, 'score'), words = p.scenes.reduce((n, s) => n + s.narration.split(/\s+/).filter(Boolean).length, 0);
  const card = (t, title, text, art, i = '') => `<a class="card" href="${link(p, t, i)}">${art}<span><b>${title}</b><br><span class="soft small">${text}</span></span></a>`;
  return `<div class="stage">${screen}</div>
    ${strip(p, '')}
    <h2 class="gap">What it is made of</h2><div class="cards">
      ${card('story', 'Story', `${count(p.scenes.length, 'scene')}, ${count(words, 'word')}`, pic(cover))}
      ${p.characters.map(c => card('cast', esc(c.name), c.changed ? 'Described differently since' : `In ${count(c.scenes.length, 'scene')}`, pic(take(c, 'portrait')), c.id)).join('')}
      ${p.places.map(x => card('places', esc(x.name), x.changed ? 'Described differently since' : 'Place', pic(take(x, 'set')), x.id)).join('')}
      ${card('sound', 'Music and sound', score ? 'Composed by Claude' : `Mood: ${esc(p.chapters[0]?.mood ?? p.mood)}`, pic(score ? score.file.replace(/\.\w+$/, '.jpg') : null, true))}</div>`;
}
function strip(p, on) {
  return p.scenes.length ? `<div class="strip" role="group" aria-label="Scenes">${p.scenes.map((s, i) => {
    const pic = take(s, 'image'), [, long] = p.timing[i] ?? [0, 0];
    return `<a class="frame ${s.status ? 'busy' : ''}" href="${link(p, 'scenes', s.id)}" ${s.id === on ? 'aria-current="true"' : ''} aria-label="Scene ${i + 1}">
      <span class="shot" ${pic ? `style="background-image:url(${media(p, pic)})"` : ''}>${pic ? '' : 'No picture yet'}</span>
      <small>${i + 1} · ${long.toFixed(0)} s${s.locked ? ' · locked' : ''}${s.stale ? ' · <b>to draw again</b>' : ''}${s.changed ? ' · <b>text changed</b>' : ''}</small></a>`;
  }).join('')}</div>` : '';
}

// ---------------------------------------------------------------- story

function storyTab(p) {
  if (!p.scenes.length) return '<p class="soft gap">The story is still being written.</p>';
  return `<div class="story">${p.scenes.map((s, i) => { const v = take(s, 'voice'); return work(`<form class="panel line" data-line="${s.id}"><div class="between"><h2>Scene ${i + 1}</h2>
      <span class="soft small">${esc([p.chapters.length > 1 && p.chapters[s.chapter]?.title, s.place, `${(p.timing[i]?.[1] ?? 0).toFixed(1)} s`].filter(Boolean).join(' · '))}</span></div>
      <div class="editor"><label class="field"><span>What is said</span><textarea name="narration" maxlength="1500">${esc(s.narration)}</textarea></label>
      <label class="field"><span>What we see</span><textarea name="visual" maxlength="1500">${esc(s.visual)}</textarea></label></div>
      <div class="between"><div class="actions"><button>Save</button><a class="button" href="${link(p, 'scenes', s.id)}">Open scene</a></div>
      ${v?.file ? `<audio controls preload="none" src="${media(p, v)}"></audio>` : ''}</div></form>`); }).join('')}</div>
    ${p.characters.length ? `<p class="soft small gap">For a spoken line, start a new line with the name, like "${esc(p.characters[0].name)}: Wait for me!"</p>` : ''}`;
}

// ---------------------------------------------------------------- cast and places

const tiles = (p, list, kind, t, more = '') => `<div class="people">${list.map(c => { const pic = take(c, kind); return `<a class="person ${t}" href="${link(p, t, c.id)}" ${item === c.id ? 'aria-current="true"' : ''}>
    <span class="face" ${pic ? `style="background-image:url(${media(p, pic)})"` : ''}>${pic ? '' : 'Not made yet'}</span><b>${esc(c.name)}</b>
    <span class="soft small">${c.locked ? 'Locked' : c.changed ? 'Description changed' : t === 'cast' ? (c.scenes.length ? `In ${count(c.scenes.length, 'scene')}` : 'Not in any scene') : ''}</span></a>`; }).join('')}${more}</div>`;

function castTab(p) {
  const c = p.characters.find(x => x.id === item), steady = S.catalog.engines.image[p.engines.image]?.consistent;
  return `<section class="panel stack"><p class="soft small">${three(p) ? 'Each character is one 3D model, so they look the same in every scene. A change here is drawn into every scene they are in, for free.'
    : steady ? 'Every picture is drawn from these portraits, so characters look the same in each scene.'
      : 'This picture engine only reads words. Each description goes into every picture, but faces and clothes will still vary. Pick an engine marked "same characters" in Settings to lock them.'}</p>
    ${tiles(p, p.characters, 'portrait', 'cast', `<a class="person new" href="${link(p, 'cast', 'new')}" ${item === 'new' ? 'aria-current="true"' : ''}><span class="face">Add</span><b>New character</b></a>`)}
    ${item === 'new' || c ? person(p, c) : ''}</section>`;
}
function person(p, c) {
  const isNew = !c;
  c ??= { name: '', look: '', noun: '', kind: '', voice: '', takes: [], chosen: {}, scenes: [] };
  const voices = S.catalog.narrators[p.engines.voice], able = Object.entries(S.catalog.engines.image).filter(([id]) => id !== 'backdrop');
  const current = able.some(([id]) => id === p.engines.image) ? p.engines.image : 'pollinations';
  const form = `<form class="stack" id="person">
      ${c.changed ? '<p class="mark small">The description changed since this version was made. Send it to the crew to bring the model up to date.</p>' : ''}
      <label class="field"><span>Name</span><input type="text" name="name" maxlength="40" required value="${esc(c.name)}"></label>
      <label class="field"><span>What they are</span><input type="text" name="noun" maxlength="40" placeholder="fox, old man, robot" value="${esc(c.noun)}"></label>
      <label class="field"><span>Exactly how they look</span><textarea name="look" maxlength="600" minlength="3" required placeholder="A small red fox with a white chin, green eyes and a blue wool scarf">${esc(c.look)}</textarea></label>
      <label class="field"><span>Voice when they speak</span><select name="voice">${option('', c.speaks_as && !c.voice ? `Automatic: ${voices[c.speaks_as]}` : 'Automatic', !c.voice)}${picks(voices, c.voice)}</select></label>
      ${!three(p) && c.scenes.some(n => take(p.scenes[n - 1], 'image')) ? '<label class="check"><input type="checkbox" name="redraw"> Draw their scenes again too</label>' : ''}
      <div class="actions"><button>${isNew ? 'Add character' : 'Save'}</button>${isNew ? '' : '<button type="button" class="quiet danger" data-do="uncast">Remove</button>'}</div></form>`;
  if (isNew) return work(form, 'person-form narrow');
  if (three(p)) return `<div class="person-form" data-slot="character" data-id="${c.id}"><template>${detail('Description and voice', form, !take(c, 'portrait') || c.changed)}</template></div>`;
  return work(`<div class="editor">${form}<div class="stack"><h3>Portraits</h3>${takeList(p, c, 'portrait')}
      <input type="text" id="portrait-note" maxlength="500" aria-label="What should change?" placeholder="What should change? (optional)">
      <div class="try"><select aria-label="Portrait engine" id="portrait-engine">${able.map(([id, e]) => option(id, `${e.label} · ${usd(e.cost)}`, id === current)).join('')}</select>
      <button data-do="portrait">Draw portrait</button></div>
      <p class="soft small">Changing the portrait does not change pictures already made. Tick "Draw their scenes again too" and save for that.</p></div></div>`, 'person-form');
}
const detail = (title, inner, on) => `<details class="about" ${on ? 'open' : ''}><summary>${title}</summary>${inner}</details>`;

function placesTab(p) {
  const x = p.places.find(q => q.id === item);
  const form = x && `<form class="stack" data-place="${p.places.indexOf(x)}">${x.changed ? '<p class="mark small">The description changed since this set was built. Send it to the crew to bring it up to date.</p>' : ''}
    <label class="field"><span>What it looks like</span><textarea name="look" maxlength="600">${esc(x.look)}</textarea></label><div><button>Save</button></div></form>`;
  return `<section class="panel stack"><p class="soft small">${three(p) ? 'Each place is one real set. Every scene there is filmed in it, from any side.' : 'These descriptions go into every picture made there.'}</p>
    ${tiles(p, p.places, 'set', 'places')}
    ${!x ? '' : three(p) ? `<div class="person-form" data-slot="place" data-id="${x.id}"><template>${detail('Description', form, !take(x, 'set') || x.changed)}</template></div>` : work(form, 'person-form narrow')}</section>`;
}

// ---------------------------------------------------------------- scenes

function scenesTab(p) {
  const i = p.scenes.findIndex(s => s.id === item), s = p.scenes[i];
  if (!s) return '<p class="soft gap">There are no scenes yet.</p>';
  const clip = take(s, 'clip'), v = take(s, 'voice'), moving = clip && `<video controls playsinline preload="none" ${take(s, 'image') ? `poster="${media(p, take(s, 'image'))}"` : ''} src="${media(p, clip)}"></video>`;
  const words = `<form class="stack" id="words">
      ${s.changed ? '<p class="mark small">This text changed since the scene was directed. Send it to the crew to act it out again.</p>' : ''}
      <label class="field"><span>What is said</span><textarea name="narration" maxlength="1500">${esc(s.narration)}</textarea></label>
      ${v?.file ? `<audio controls preload="none" src="${media(p, v)}"></audio>` : ''}
      <label class="field"><span>What we see</span><textarea name="visual" maxlength="1500">${esc(s.visual)}</textarea></label>
      <label class="field"><span>What moves</span><textarea name="motion" maxlength="600">${esc(s.motion)}</textarea></label>
      ${p.characters.length ? `<fieldset><legend class="small">Who is in it</legend><div class="checks">${p.characters.map(c =>
    `<label class="check"><input type="checkbox" name="who" value="${esc(c.name)}" ${c.scenes.includes(i + 1) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div></fieldset>` : ''}
      <div class="grid tight">
        <label class="field"><span>${three(p) ? 'Usual camera move' : 'Camera'}</span><select name="camera">${s.camera ? '' : option('', 'Automatic', true)}${picks(S.catalog.cameras, s.camera)}</select></label>
        <label class="field"><span>In the air</span><select name="atmosphere">${picks(S.catalog.atmospheres, s.atmosphere)}</select></label>
        <label class="field"><span>Background sound</span><select name="ambience">${picks(S.catalog.ambiences, s.ambience)}</select></label></div>
      <div><button>Save scene</button></div></form>`;
  const top = work(`<div class="between"><h2>Scene ${i + 1}</h2><div class="actions"><button class="quiet small" data-move="-1" ${i ? '' : 'disabled'}>Move earlier</button>
      <button class="quiet small" data-move="1" ${i < p.scenes.length - 1 ? '' : 'disabled'}>Move later</button><button class="quiet small" data-do="add">Add scene after</button>
      ${p.scenes.length > 1 ? '<button class="quiet danger small" data-do="drop">Remove scene</button>' : ''}</div></div>
      ${s.place || s.shot ? `<p class="soft small">${esc([p.chapters.length > 1 && p.chapters[s.chapter]?.title, s.place, cap(s.shot)].filter(Boolean).join(' · '))}</p>` : ''}`);
  if (three(p)) {
    const n = i + 1, built = s.built;
    return `${strip(p, item)}<section class="panel stack">${top}
      <div data-slot="scene" data-id="${s.id}"><template>${detail('Words and settings', words, !built || s.changed)}</template></div>
      ${moving ? `<h3>${s.stale ? 'Finished clip, from before your changes' : 'Finished clip'}</h3><div class="clip">${moving}</div>` : ''}
      ${built ? work(`<div class="actions"><button data-do="render">Draw this clip again${s.render_minutes >= 1 ? ` · ${wait(s.render_minutes)}` : ''}</button><button data-do="look">See one picture in film light</button>
        <button data-do="blend">Save as Blender file</button>${p.files?.includes(`scene-${n}.blend`) ? `<a class="button" href="/media/${p.id}/scene-${n}.blend?download=true">Download scene-${n}.blend</a>` : ''}</div>
        <p class="soft small">All three run on this computer and are free. The last two use Blender.</p>`) : ''}
      ${p.files?.includes(`look-${s.id}.jpg`) ? `<img class="wide-still" alt="Scene ${n} in film light" src="${media(p, `look-${s.id}.jpg`)}?${p.files_at}">` : ''}</section>`;
  }
  const attempt = (kind, group, label) => `${kind === 'image' && take(s, 'image') ? '<input type="text" data-note="image" maxlength="500" aria-label="What should change in the picture?" placeholder="What should change? (optional)">' : ''}
    <div class="try"><select aria-label="${label} engine" data-engine="${kind}">${engineOptions(group, p.engines[group])}</select><button data-retake="${kind}">Try it</button></div>`;
  return `${strip(p, item)}<section class="panel stack">${top}${work(`<div class="editor">${words}<div class="stack">
      <h2>Pictures</h2>${takeList(p, s, 'image')}${attempt('image', 'image', 'Picture')}
      <h2>Clips</h2>${takeList(p, s, 'clip')}${take(s, 'image') ? attempt('clip', 'video', 'Clip') : '<p class="soft small">Make a picture first.</p>'}</div></div>`)}</section>`;
}
function takeList(p, s, kind) {
  const list = s.takes.filter(t => t.kind === kind);
  if (!list.length) return '';
  const group = kind === 'clip' ? 'video' : 'image', from = t => s.takes.find(x => x.id === t.source);
  return `<div class="takes">${list.map(t => { const on = s.chosen[kind] === t.id; return `<div class="take ${on ? 'on' : ''}">
    ${kind === 'clip' ? `<video controls muted loop playsinline preload="none" ${from(t) ? `poster="${media(p, from(t))}"` : ''} src="${media(p, t)}"></video>` : `<img alt="${esc(s.visual || s.look)}" loading="lazy" src="${media(p, t)}">`}
    <span class="small"><b>${esc(S.catalog.engines[group][t.engine]?.label || t.engine)}</b> <span class="soft">${usd(t.cost)}</span></span>
    ${t.note ? `<span class="soft small">${esc(t.note)}</span>` : ''}
    ${on ? `<span class="good small">${kind === 'portrait' ? 'In use' : 'In the film'}</span>` : `<button data-choose="${t.id}">Use this one</button>`}</div>`; }).join('')}</div>`;
}
async function loadPrices(p, sid) {
  if (!sid) return;
  prices = {};
  const got = await api(`/projects/${p.id}/scenes/${sid}/prices`).catch(() => null);
  if (!got || item !== sid) return;
  prices = got; labelRetakes();
}
function labelRetakes() {
  for (const b of $$('[data-retake]')) {
    const kind = b.dataset.retake, engine = $(`[data-engine="${kind}"]`).value;
    b.textContent = prices[kind] ? `Try it · ${usd(prices[kind][engine])}` : 'Try it';
  }
}

// ---------------------------------------------------------------- sound

function soundTab(p) {
  const voices = S.catalog.narrators[p.engines.voice], names = { voice: 'Voices', music: 'Music', effects: 'Sound effects', places: 'Background' };
  const mixed = new Set(p.chapters.map(c => c.mood)).size > 1;
  return `<section class="panel stack"><h2>The mix</h2><p class="soft small">Listen to each layer of the finished film on its own, and set how loud it is. Music steps back by itself while people speak.</p>
      ${work(`<form id="levels" class="stems">${Object.entries(names).map(([k, l]) => `<div class="stem"><b>${l}</b>${p.stems[k] ? `<audio controls preload="none" src="${media(p, `stem-${k}.m4a`)}"></audio>` : '<span class="soft small">Not in this film yet</span>'}
        <label class="level"><input type="range" name="${k}" min="0" max="2" step="0.05" value="${p.levels[k] ?? 1}" aria-label="${l} loudness"><output class="small">${Math.round((p.levels[k] ?? 1) * 100)}%</output></label></div>`).join('')}
        <div><button>Save loudness</button></div></form>`)}</section>
    ${three(p) ? `<section class="panel stack"><h2>Music</h2><p class="soft small">Claude writes the score note by note, to fit each scene. Recorded instruments play it on this computer.</p>
      <div data-slot="score" data-id="score"><template><form id="wish" data-part="score/score" class="stack"><label class="field"><span>What the music should always be like</span><input type="text" name="wish" maxlength="600" placeholder="A sea shanty feel, with accordion and fiddle" value="${esc(p.score.wish)}"></label><div><button>Save</button></div></form></template></div></section>` : ''}
    <section class="panel stack"><h2>Voices</h2>${work(`<form id="voices" class="stack"><div class="grid tight">
      <label class="field"><span>Voice engine</span><select name="engine-voice">${engineOptions('voice', p.engines.voice)}</select></label>
      <label class="field"><span>Narrator</span><select name="narrator">${Object.entries(voices).map(([v, l]) => option(v, l, v === p.narrator)).join('')}</select></label>
      <label class="field"><span>Speaking speed</span><select name="voice_speed">${SPEEDS.map(([v, l]) => option(v, l, v === p.voice_speed)).join('')}</select></label>
      ${three(p) ? '' : `<label class="field"><span>Music mood</span><select name="mood">${mixed ? option('', 'Follows the story', true) + picks(S.catalog.moods, '') : picks(S.catalog.moods, p.chapters[0]?.mood ?? p.mood)}</select></label>`}</div>
      <div><button>Save</button></div></form>`)}
      <div class="stack">${p.scenes.map((s, i) => { const v = take(s, 'voice'); return v?.file ? `<div class="between said"><span><b>Scene ${i + 1}</b> <span class="soft">${esc(s.narration.slice(0, 110))}${s.narration.length > 110 ? '...' : ''}</span></span><audio controls preload="none" src="${media(p, v)}"></audio></div>` : ''; }).join('')}</div></section>`;
}

// ---------------------------------------------------------------- the crew's log

async function crewLog(p) {
  const box = $('#log'), rows = await api(`/projects/${p.id}/crew`).catch(e => { toast(e.message); return []; });
  if (!box?.isConnected) return;
  if (!rows.length) { box.innerHTML = '<p class="soft">Nothing yet. The crew writes down every step here as soon as it starts.</p>'; return; }
  const jobs = new Map();
  for (const e of rows) { const k = `${e.work}/${e.run}`; if (!jobs.has(k)) jobs.set(k, []); jobs.get(k).push(e); }
  const title = w => { const [kind, id] = w.split(':'); return kind === 'score' ? 'Music' : kind === 'look' ? 'Design type' : kind === 'scene' ? `Scene ${p.scenes.findIndex(s => s.id === id) + 1 || '(removed)'}` : [...p.characters, ...p.places].find(x => x.id === id)?.name ?? 'Removed'; };
  box.innerHTML = [...jobs.values()].reverse().map((list, i) => `<details class="panel job" ${i ? '' : 'open'}><summary><b>${esc(title(list[0].work))}</b> <span class="soft small">${count(list.length, 'step')}, ${new Date(list[0].t * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span></summary>
    <ol class="log">${list.map(e => `<li class="${esc(e.role)}"><b>${esc(e.who)}</b><div><p>${esc(e.text)}</p>
      ${e.picture ? `<a href="/media/${p.id}/${e.picture}" target="_blank"><img alt="What was seen" loading="lazy" src="/media/${p.id}/${e.picture}"></a>` : ''}
      ${e.code ? `<div class="actions"><a class="small" href="/media/${p.id}/${e.code}" target="_blank">Read the code</a><button class="small" data-draft="${esc(e.code)}" data-work="${esc(e.work)}">Use this draft</button></div>` : ''}</div></li>`).join('')}</ol></details>`).join('');
}
const crewTab = () => `<p class="soft gap">Separate Claude agents design, inspect, repair and compare every part. Inspectors only see pictures and measurements, never the code, and a repair only counts if it is clearly better. This is what they did.</p>${work('<div id="log"><p class="soft">Loading</p></div>')}`;

// ---------------------------------------------------------------- settings

function lookTab(p) {
  const c = S.catalog, t = three(p), field = (label, inner, hint = '') => `<label class="field"><span>${label}</span>${inner}${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  const named = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v.label]));
  return `<section class="panel">${work(`<form id="film-settings"><div class="grid">
    ${field('Title', `<input type="text" name="title" maxlength="80" value="${esc(p.title)}">`)}
    ${field('Look', `<select name="style">${picks(c.styles, p.style)}</select>`, t ? 'Changes light, lines and colors. Free' : 'For new pictures')}
    ${t ? field('Design type', `<select name="design">${picks(named(c.designs), p.design)}</select>`, 'What the characters and sets are made of. Free') : ''}
    ${t ? field('How thorough the crew is', `<select name="care">${picks(named(c.care), p.care)}</select>`, esc(c.care[p.care].blurb)) : ''}
    ${t ? field('Drawn by', `<select name="renderer">${picks({ quick: 'Browser: quick', film: 'Blender: real light and fur' }, p.renderer)}</select>`, 'Blender is a free download of 400 MB and takes much longer') : ''}
    ${t ? field('Blender quality', `<select name="quality">${picks(named(c.quality), p.quality)}</select>`, p.renderer === 'film' && p.quote.minutes > 1 ? `Now ${wait(p.quote.minutes)} for what is missing` : '') : ''}
    ${field('Picture size', `<select name="resolution">${[[720, '720p'], [1080, '1080p, Full HD']].map(([v, l]) => option(v, l, v === p.resolution)).join('')}</select>`)}
    ${field(t ? 'Who builds new scenes' : 'Pictures for new scenes', `<select name="engine-image">${engineOptions('image', p.engines.image)}</select>`)}
    ${field('Movement for new scenes', `<select name="engine-video">${engineOptions('video', p.engines.video)}</select>`)}
    ${field('Caption style', `<select name="caption_style">${picks(c.captions, p.caption_style)}</select>`)}
    <div class="stack">${[['captions', 'Show captions'], ['music', 'Add music'], ['sounds', 'Add sounds']].map(([k, l]) => `<label class="check"><input type="checkbox" name="${k}" ${p[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    </div><p class="gap"><button>Save settings</button></p></form>`)}</section>
    ${t && p.design === 'own' ? `<section class="panel stack"><h2>Your design type</h2><p class="soft small">It applies to every character, place and scene. Changing it never needs new models, so all scenes can be drawn again for free.</p>
      <div data-slot="look" data-id="look"><template><form id="wish" data-part="look/look" class="stack"><label class="field"><span>What everything should be made of and look like</span><textarea name="wish" maxlength="600" placeholder="Carved wooden toys with painted faces, in a world of felt and paper">${esc(p.look.wish)}</textarea></label><div><button>Save</button></div></form></template></div></section>` : ''}`;
}

// ---------------------------------------------------------------- what the buttons do

const sceneForm = f => ({ narration: f.narration.value, visual: f.visual.value, motion: f.motion.value, atmosphere: f.atmosphere.value, ambience: f.ambience.value,
  ...(f.camera.value && { camera: f.camera.value }), characters: $$('[name=who]:checked', f).map(c => c.value) });
/** Typing in a scene that was not saved would be lost by most buttons, so save it first. */
async function saveWords() {
  const p = S.film, f = $('#words'), i = p.scenes.findIndex(s => s.id === item), s = p.scenes[i];
  if (!f || !s || busy(p)) return;
  const now = sceneForm(f), was = p.characters.filter(c => c.scenes.includes(i + 1)).map(c => c.name);
  if (Object.keys(now).some(k => k === 'characters' ? String(now[k]) !== String(was) : now[k] !== s[k]))
    S.film = await api(`/projects/${p.id}/scenes/${item}`, 'PATCH', now);
}

app.addEventListener('input', ev => { const o = ev.target.closest('.level')?.querySelector('output'); if (o) o.textContent = `${Math.round(ev.target.value * 100)}%`; });
app.addEventListener('change', ev => {
  if (ev.target.dataset.engine) labelRetakes();
  if (ev.target.name === 'engine-voice' && ev.target.form?.id === 'voices')
    ev.target.form.narrator.innerHTML = Object.entries(S.catalog.narrators[ev.target.value]).map(([v, l]) => option(v, l)).join('');
});
app.addEventListener('submit', ev => {
  const f = ev.target, p = S.film, d = f.dataset;
  if (!p) return;
  ev.preventDefault();
  const base = `/projects/${p.id}`, save = async () => {
    if (f.id === 'words') return api(`${base}/scenes/${item}`, 'PATCH', sceneForm(f));
    if (d.line) return api(`${base}/scenes/${d.line}`, 'PATCH', { narration: f.narration.value, visual: f.visual.value });
    if (d.place !== undefined) return api(`${base}/places/${d.place}`, 'PATCH', { look: f.look.value });
    if (f.id === 'wish') return api(`${base}/parts/${d.part}`, 'PATCH', { wish: f.wish.value });
    if (f.id === 'levels') return api(base, 'PATCH', { levels: Object.fromEntries($$('input', f).map(x => [x.name, +x.value])) });
    if (f.id === 'voices') return api(base, 'PATCH', { engines: { ...p.engines, voice: f['engine-voice'].value }, narrator: f.narrator.value, voice_speed: +f.voice_speed.value,
      ...(f.mood?.value && f.mood.value !== p.chapters[0]?.mood && { mood: f.mood.value }) });
    if (f.id === 'person') {
      const old = p.characters.find(c => c.id === item);
      const q = await api(`${base}/cast${old ? `/${old.id}` : ''}`, old ? 'PATCH' : 'POST',
        { name: f.name.value, look: f.look.value, noun: f.noun.value, voice: f.voice.value, kind: old?.kind ?? '', redraw: !!f.redraw?.checked });
      if (!old) history.replaceState(null, '', link(q, 'cast', item = q.characters.at(-1).id));
      return q;
    }
    if (f.id === 'film-settings') {
      const values = Object.fromEntries(['title', 'style', 'design', 'care', 'renderer', 'quality', 'caption_style'].filter(k => f[k]).map(k => [k, f[k].value]));
      return api(base, 'PATCH', { ...values, resolution: +f.resolution.value, captions: f.captions.checked, music: f.music.checked, sounds: f.sounds.checked,
        engines: { ...p.engines, image: f['engine-image'].value, video: f['engine-video'].value } });
    }
  };
  act($('button:not([type])', f), async () => { const q = await save(); if (q) { show(q); toast('Saved.'); } });
});

app.addEventListener('click', ev => {
  const b = ev.target.closest('button'), p = S.film;
  if (!b || !p) return;
  const base = `/projects/${p.id}`, d = b.dataset, at = `${base}/scenes/${item}`;
  const step = (path, sent, method = 'POST') => act(b, async () => { await saveWords(); show(await api(path, method, sent)); });
  if (d.move) step(`${at}/move`, { by: +d.move });
  else if (d.choose) step(tab === 'cast' ? `${base}/cast/${item}/choose` : `${at}/choose`, { take: d.choose });
  else if (d.draft) act(b, async () => {
    const [kind, id] = d.work.split(':'), code = await (await fetch(`/media/${p.id}/${d.draft}`)).text();
    show(await api(`${base}/parts/${kind}/${id}/code`, 'POST', { code })); toast('Trying this draft. If it runs, it becomes a new version.');
  });
  else if (d.retake) act(b, async () => {
    const engine = $(`[data-engine="${d.retake}"]`).value, agreed = prices[d.retake]?.[engine];
    if (agreed === undefined) throw new Error('Still checking the price. Try again in a moment.');
    const paid = S.catalog.engines[d.retake === 'clip' ? 'video' : 'image'][engine];
    if (paid.key && !S.catalog.keys[paid.key].ready) return settings();
    const note = $(`[data-note="${d.retake}"]`)?.value ?? '';
    await saveWords();
    show(await api(`${at}/retake`, 'POST', { kind: d.retake, engine, note, approve: agreed }));
  });
  else if (d.do === 'build') act(b, async () => {
    const agreed = p.quote.limit;
    await saveWords();
    if (S.film.quote.limit > agreed) { show(S.film); throw new Error('Your edit changed the price. Check it, then press the button again.'); }
    show(await api(`${base}/build`, 'POST', { approve: agreed }));
  });
  else if (d.do === 'seen') act(b, async () => show(await api(`${base}/seen`, 'POST')));
  else if (d.do === 'again') again(p, false);
  else if (d.do === 'sequel') again(p, true);
  else if (d.do === 'add') act(b, async () => { await saveWords(); const q = await api(`${base}/scenes`, 'POST', { after: item }); location.hash = link(q, 'scenes', q.added); });
  else if (d.do === 'uncast') { if (confirm('Remove this character from the film?')) act(b, async () => { const q = await api(`${base}/cast/${item}`, 'DELETE'); item = ''; show(q); }); }
  else if (d.do === 'portrait') {
    const engine = $('#portrait-engine').value, note = $('#portrait-note').value, e = S.catalog.engines.image[engine];
    if (e.key && !S.catalog.keys[e.key].ready) return settings();
    step(`${base}/cast/${item}/portrait`, { engine, note, approve: e.cost });
  } else if (d.do === 'cancel') act(b, async () => { await api(`${base}/cancel`, 'POST'); toast('Stopping after the current step.'); });
  else if (['render', 'look', 'blend'].includes(d.do)) step(`${at}/${d.do}`);
  else if (d.do === 'drop') { if (confirm('Remove this scene from the film?')) act(b, async () => { const q = await api(at, 'DELETE'); item = ''; show(q); }); }
  else if (d.do === 'delete') { if (confirm('Delete this film and everything made for it? This cannot be undone.')) act(b, async () => { await api(base, 'DELETE'); location.hash = '#/'; }); }
});
