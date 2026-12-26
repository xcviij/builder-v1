// Story Studio: the home page, the keys, and which page is open.
import { $, S, SPEEDS, act, api, app, chips, clock, engineOptions, esc, option, picks, span, toast, usd, wait } from './lib.js';
import { leave, openFilm, setup } from './film.js';

const SAMPLES = [
  'A shy lighthouse keeper discovers the light has been guiding a lonely whale home every night.',
  'A tiny robot in a flooded city grows the last sunflower and has to decide who to give it to.',
  'Two rival bakers are snowed in together the night before the village festival.',
  'A young bear is afraid of the dark, until a lost firefly asks her for help.',
];
const LENGTHS = [15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 420, 600];
const defaults = { idea: '', verbatim: false, style: 'storybook', look_notes: '', design_words: '', aspect: 'landscape', resolution: 720, length: 60, pace: 'normal',
  tone: 'auto', audience: 'everyone', view: 'narrator', notes: '', mode: 'free', engines: null, narrator: '', voice_speed: 1,
  captions: true, caption_style: 'classic', music: true, sounds: true, review: false, cast_from: '', cast_names: '',
  design: 'film', care: 'careful', renderer: 'quick', quality: 'good' };
const OPTIONS = Object.keys(defaults).filter(k => !['mode', 'cast_from', 'cast_names'].includes(k));
let draft = { ...defaults };
try { draft = { ...defaults, ...JSON.parse(localStorage.getItem('draft') || '{}') }; } catch { /* start fresh */ }
const keep = () => localStorage.setItem('draft', JSON.stringify(draft));

async function home() {
  const c = S.catalog;
  document.title = 'Story Studio';
  if (!draft.engines) draft.engines = { ...(c.modes[draft.mode] ?? c.modes.free).engines };
  const [films, computer] = await Promise.all([api('/projects'), api('/renderer')]);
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
    ${draft.cast_from ? `<div class="notice flat"><p>Returning characters: <b>${esc(draft.cast_names)}</b></p><button type="button" id="no-cast">Start with a new cast</button></div>` : ''}
    <fieldset id="lengths"><legend>Length: <output id="length-now">${span(draft.length)}</output></legend>
      <input type="range" name="length" min="0" max="${LENGTHS.length - 1}" value="${Math.max(0, LENGTHS.findIndex(l => l >= draft.length))}" aria-valuetext="${span(draft.length)}" aria-label="Length">
      <div class="ends soft small"><span>15 seconds</span><span>10 minutes</span></div></fieldset>
    <fieldset><legend>How it is made</legend><div class="modes" id="modes"></div></fieldset>
    <div id="making" class="stack wide-gap"></div>
    <fieldset><legend>Look</legend>${chips('style', Object.entries(c.styles), draft.style)}</fieldset>
    <div class="pair">
      <fieldset><legend>Pace</legend>${chips('pace', Object.entries(c.paces), draft.pace)}</fieldset>
      <fieldset><legend>Shape</legend>${chips('aspect', [['landscape', 'Wide'], ['portrait', 'Tall, for phones']], draft.aspect)}</fieldset>
    </div>
    <details id="story-options"><summary>Story options</summary><div class="grid">
      <label class="field"><span>Tone</span><select name="tone">${picks(c.tones, draft.tone)}</select></label>
      <label class="field"><span>Made for</span><select name="audience">${picks(c.audiences, draft.audience)}</select></label>
      <label class="field"><span>Told by</span><select name="view">${picks(c.views, draft.view)}</select></label>
      <label class="field wide"><span>Anything it must include?</span><textarea name="notes" maxlength="1000" placeholder="Mia is seven, with curly red hair and yellow boots. End with the two of them dancing.">${esc(draft.notes)}</textarea></label>
      <label class="field wide"><span>Your own style details</span><input type="text" name="look_notes" maxlength="300" placeholder="Autumn colors, thick ink outlines" value="${esc(draft.look_notes)}"></label>
      </div></details>
    <details ${draft.mode === 'custom' ? 'open' : ''}><summary>Engines, voice and sound</summary><div id="engines"></div></details>
    <div class="go"><button class="primary" id="create">Create film</button><p class="soft" id="cost"></p></div>
  </form>
  ${films.length ? `<section class="recent"><h2>Your films</h2><div class="films">${films.map(card).join('')}</div></section>` : ''}`;
  const form = $('form', app);

  /** The choices that only a film built by Claude in 3D has. */
  const drawMaking = () => {
    const on = draft.engines.image === 'claude-3d', named = o => Object.entries(o).map(([k, v]) => [k, v.label, v.blurb]);
    $('#making').hidden = !on;
    if (!on) return;
    $('#making').innerHTML = `<fieldset><legend>What the world is made of</legend>${chips('design', Object.entries(c.designs).map(([k, v]) => [k, ...v]), draft.design)}
        <p class="soft small under">${esc(c.designs[draft.design]?.[1] ?? '')}</p>
        ${draft.design === 'own' ? `<label class="field"><span>Describe it</span><textarea name="design_words" maxlength="600" placeholder="Carved wooden toys with painted faces, in a world of felt and paper">${esc(draft.design_words)}</textarea></label>` : ''}</fieldset>
      <div class="pair"><fieldset><legend>How thorough the crew is</legend>${chips('care', named(c.care), draft.care)}<p class="soft small under">${esc(c.care[draft.care]?.blurb ?? '')}</p></fieldset>
      <fieldset><legend>Drawn with</legend>${chips('renderer', [['quick', 'Browser'], ['film', 'Blender']], draft.renderer)}
        <p class="soft small under">${draft.renderer === 'quick' ? 'Quick. You can draw the same film again in Blender later, for free.'
    : !computer.possible ? 'Blender cannot be downloaded for this kind of computer. Install it yourself, or use the browser.'
      : `Real light, soft shadows and strands of fur. Free, but slow${computer.blender ? '' : '. Blender is downloaded first (about 400 MB)'}${computer.card ? `. Uses your ${esc(computer.card)}` : ''}`}</p></fieldset>
      ${draft.renderer === 'film' ? `<fieldset><legend>Blender quality</legend>${chips('quality', named(computer.quality), draft.quality)}<p class="soft small under">${esc(computer.quality[draft.quality].blurb)}</p></fieldset>` : ''}</div>`;
  };
  const drawModes = async () => {
    const box = $('#modes'), all = Object.entries(c.modes);
    const body = e => ({ engines: e, length: draft.length, pace: draft.pace, voice_speed: draft.voice_speed, idea: draft.idea, verbatim: draft.verbatim,
      care: draft.care, design: draft.design, renderer: draft.renderer, quality: draft.quality, aspect: draft.aspect, resolution: draft.resolution });
    const prices = await Promise.all([...all.map(([, m]) => m.engines), draft.engines].map(e => api('/estimate', 'POST', body(e))));
    if (!box.isConnected) return;
    const tile = (id, label, blurb, p) => `<label class="mode"><input type="radio" name="mode" value="${id}" ${draft.mode === id ? 'checked' : ''}>
      <span class="row"><b>${esc(label)}</b><span class="price">${p.likely ? 'about ' + usd(p.likely) : '$0'}</span></span>
      <span class="soft small">${esc(blurb)}</span></label>`;
    box.innerHTML = all.map(([id, m], i) => tile(id, m.label, m.blurb, prices[i])).join('')
      + (draft.mode === 'custom' ? tile('custom', 'Your mix', 'The engines you chose below', prices.at(-1)) : '');
    const mine = draft.price = prices.at(-1);
    const names = mine.missing.map(k => c.keys[k].label).join(' and ');
    const plan = `${mine.scenes} scenes${draft.verbatim && draft.idea.trim() ? `, ${span(Math.max(1, mine.seconds))} long` : ''}. Takes ${wait(mine.minutes)} to make`;
    $('#cost').innerHTML = names ? `Needs your ${esc(names)} key. <button class="quiet" type="button" data-keys>Add key</button>`
      : mine.likely ? `${plan}, for about ${usd(mine.likely)}. It will never spend more than ${usd(mine.limit)}.` : `${plan}. Nothing to pay.`;
    $('#create').disabled = !!names;
  };
  const drawEngines = () => {
    const e = draft.engines, narrators = c.narrators[e.voice];
    if (!narrators[draft.narrator]) draft.narrator = Object.keys(narrators)[0];
    const pick = (group, label) => `<label class="field"><span>${label}</span><select name="engine-${group}">${engineOptions(group, e[group])}</select>
      <span class="hint">${esc(c.engines[group][e[group]].blurb)}</span></label>`;
    $('#engines').innerHTML = `<div class="grid">${pick('writer', 'Script')}${pick('image', 'Pictures')}${pick('video', 'Movement')}${pick('voice', 'Voice')}
      ${e.voice === 'silent' ? '' : `<label class="field"><span>Narrator</span><select name="narrator">${Object.entries(narrators).map(([v, l]) => option(v, l, v === draft.narrator)).join('')}</select></label>
      <label class="field"><span>Speaking speed</span><select name="voice_speed">${SPEEDS.map(([v, l]) => option(v, l, v === draft.voice_speed)).join('')}</select></label>`}
      <label class="field"><span>Caption style</span><select name="caption_style">${picks(c.captions, draft.caption_style)}</select></label>
      <label class="field"><span>Picture size</span><select name="resolution">${[[720, '720p'], [1080, '1080p, Full HD']].map(([v, l]) => option(v, l, v === draft.resolution)).join('')}</select></label>
      <div class="stack">${[['captions', 'Show captions'], ['music', 'Add music'], ['sounds', 'Add sounds'], ['review', 'Let me check the script and cast first']].map(([k, l]) =>
        `<label class="check"><input type="checkbox" name="${k}" ${draft[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`;
  };
  const changed = () => { keep(); return drawModes().catch(e => toast(e.message)); };
  const lengths = () => { $('#lengths').hidden = draft.verbatim; };
  drawEngines(); drawMaking(); lengths(); changed();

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
        const m = c.modes[value];
        Object.assign(draft, { engines: { ...m.engines }, resolution: m.resolution, review: m.review });
        // Built in 3D, "3D animated film" is the look that fits. Any other look can still be chosen.
        if (value === 'animated' && draft.style === 'storybook') { draft.style = 'animated'; const s = $('[name=style][value=animated]', form); if (s) s.checked = true; }
      }
      drawEngines(); drawMaking();
    } else if (name.startsWith('engine-')) {
      draft.engines[name.slice(7)] = value; draft.mode = 'custom'; drawEngines(); drawMaking();
      $(`[name="${name}"]`, form).focus();
    } else draft[name] = type === 'checkbox' ? checked : ['resolution', 'voice_speed'].includes(name) ? +value : value;
    if (['design', 'care', 'renderer', 'quality'].includes(name)) { drawMaking(); $(`[name="${name}"]:checked`, form)?.focus(); }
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
      draft.idea = draft.notes = draft.cast_from = draft.cast_names = ''; keep();
      location.hash = `#/film/${p.id}`;
    });
  };
}

const LABEL = { queued: 'Waiting', running: 'Being made', review: 'Story ready to check', error: 'Needs attention', cancelled: 'Stopped' };
const card = f => `<a class="film" href="#/film/${f.id}">
  <span class="cover" ${f.cover ? `style="background-image:url(/media/${f.id}/${f.cover})"` : ''}></span>
  <span><b>${esc(f.title)}</b><br><span class="soft small">${f.demo ? 'Example · ' : ''}${f.status === 'ready' ? clock(f.seconds) : LABEL[f.status]}${f.spent ? ` · ${usd(f.spent)}` : ''}</span></span></a>`;

/** Start a new film with the same choices, or with the same cast. */
function again(p, sequel) {
  for (const k of OPTIONS) if (p[k] !== undefined) draft[k] = p[k];
  draft.mode = Object.entries(S.catalog.modes).find(([, m]) => JSON.stringify(m.engines) === JSON.stringify(p.engines))?.[0] ?? 'custom';
  draft.cast_from = sequel ? p.id : ''; draft.cast_names = sequel ? p.characters.map(c => c.name).join(', ') : '';
  if (sequel) { draft.idea = draft.notes = ''; draft.verbatim = false; }
  keep(); location.hash = '#/';
}

// ---------------------------------------------------------------- keys

function settings() {
  const d = $('#settings');
  d.innerHTML = `<div class="stack"><h2 id="settings-title">Settings</h2>
    <p class="soft">Free mode needs no keys. Paid engines bill your own account directly. Keys are stored only on this computer.</p>
    ${Object.entries(S.catalog.keys).map(([id, k]) => `<form class="stack key" data-key="${id}">
      <label class="field"><span>${esc(k.label)} key ${k.ready ? '<span class="good">Connected</span>' : ''}</span>
      <input type="password" name="value" autocomplete="off" placeholder="${k.ready ? 'Paste a new key to replace it' : 'Paste your key'}"></label>
      <div class="between"><span class="soft small">${esc(k.unlocks)}. <a href="${k.url}" target="_blank" rel="noreferrer">Get a key</a></span>
      <span class="actions">${k.ready ? '<button type="button" class="quiet danger small" data-remove>Remove</button>' : ''}<button>Save key</button></span></div></form>`).join('')}
    <p class="soft small">Prices shown were checked on ${esc(S.catalog.prices_checked)}. Your provider's own price always applies, so set a budget there too.</p>
    <label class="check"><input type="checkbox" id="live-view" ${localStorage.getItem('live') === 'off' ? '' : 'checked'}> Open the live 3D view by itself on a computer</label>
    <div><button class="primary" data-close>Done</button></div></div>`;
  if (!d.open) d.showModal();
}
async function setKey(name, value) {
  await api('/keys', 'PUT', { name, value });
  S.catalog = await api('/catalog');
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
$('#settings').addEventListener('change', ev => { if (ev.target.id === 'live-view') localStorage.setItem('live', ev.target.checked ? 'on' : 'off'); });
$('#settings').addEventListener('click', ev => {
  if ('close' in ev.target.dataset) $('#settings').close();
  if ('remove' in ev.target.dataset) act(ev.target, () => setKey(ev.target.closest('form').dataset.key, ''));
});
app.addEventListener('click', ev => { if ('keys' in ev.target.dataset) settings(); });

// ---------------------------------------------------------------- which page

setup({ settings, again });
let open = '';
async function route() {
  const [, id, tab, item] = location.hash.match(/^#\/film\/([0-9a-f]{12})(?:\/([a-z]+))?(?:\/([\w-]+))?$/) ?? [];
  if (!id || id !== open) { leave(); app.innerHTML = ''; scrollTo(0, 0); }
  open = id ?? '';
  try {
    S.catalog ??= await api('/catalog');
    await (id ? openFilm(id, tab, item) : home());
  } catch (e) {
    app.innerHTML = `<div class="notice"><p>${esc(e.message)}</p><a class="button" href="#/">Back to your films</a></div>`;
  }
}
addEventListener('hashchange', route);
route();
