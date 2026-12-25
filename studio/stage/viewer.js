// The live 3D view. It runs in a frame without an origin or a network, gets its scene by message, and only answers by message.
import * as THREE from './three.module.js'
import { Film } from './film.js'
for (const n of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport', 'WebSocket', 'EventSource', 'open']) { try { delete window[n] } catch {} }
const canvas = document.getElementById('c'), say = m => parent.postMessage({ from: 'stage', ...m }, '*'), V = THREE.Vector3
let film, job, t = 0, last = 0, playing = false, free = null, dirty = 0, dragging = null, wait = 0, size = [0, 0], pointers = new Map(), slow = 0, pace = []
const LONG = 600
const orbit = (yaw, pitch, far, at, fov = 34) => ({ yaw, pitch, far, at: new V(...at), fov })
function place(o) { // a camera on a sphere round what is looked at, never below the ground
  const c = Math.cos(o.pitch), pos = new V(o.at.x + Math.sin(o.yaw) * c * o.far, o.at.y + Math.sin(o.pitch) * o.far, o.at.z + Math.cos(o.yaw) * c * o.far)
  pos.y = Math.max(pos.y, film.floor(pos) + .08); return { pos, at: o.at.clone(), fov: o.fov, focus: pos.distanceTo(o.at), H: o.far * .6, sharp: 1 }
}
const STAND = `function direct(k, s) { const A = Object.values(s.actors)[0]; A.place(0, 0, 0); A.look(0, 'camera'); s.shot(0, { size: 'full' }) }`
function load(m) {
  job = m; const s = { ...m.spec, quick: m.quick !== false, lines: m.spec.lines ?? [], talk: m.spec.talk ?? {} }
  if (m.kind === 'character') Object.assign(s, { scene: STAND, duration: LONG, move: 'still', air: 'none' })
  if (m.kind === 'place') Object.assign(s, { scene: 'function direct(k, s) { s.shot(0, { from: [0, 1.7, 8], at: [0, 1.2, 0] }) }', duration: LONG, move: 'still', air: 'none' })
  film.load(s)
  const keep = m.keep && free
  if (m.kind === 'character') { const a = film.list[0], h = a.tall; if (!keep) free = orbit(.42, .06, h * 2.15, [0, h * .5, 0]); film.stage = null }
  if (m.kind === 'place' && !keep) free = film.kit.inside ? orbit(.05, .12, film.kit.inside.d * .55, [0, 1.2, 0], 58) : orbit(.05, .12, 9, [0, 1.3, 0], 44)
  if (m.kind === 'scene' && !keep) { free = null; t = Math.min(m.at ?? 0, s.duration - .05) } else if (m.kind !== 'scene') playing = true
  const c = film.controls, controls = m.kind === 'character' ? Object.values(c.cast)[0] : m.kind === 'place' ? c.world : c.scene
  say({ type: 'loaded', controls, shots: c.shots, duration: m.kind === 'scene' ? s.duration : 0, card: film.info }); dirty = 3; pace = []
}
const act = {
  load, seek: m => { t = m.t; dirty = 2 }, play: m => { playing = m.on; last = performance.now(); pace = []; if (slow) resize() },
  mood: m => { const a = film.list[0]; a.events.mood = [[-9, a.events.mood.at(-1)[1]], [t, m.mood]] },
  act: m => { const a = film.list[0]; a.events.act = []; a.do(t + .05, m.act, m.act === 'sit' ? { for: 3, on: a.tall * .26 } : {}) },
  view: m => { const a = film.list[0]; if (m.view === 'film') free = null; else if (a && m.view === 'face') { const h = a.headAt(t); free = orbit(.3, .02, a.tall * .95, [h.x, h.y, h.z], 30) } else if (a && m.view === 'back') free = orbit(3.14, .06, a.tall * 2.15, [0, a.tall * .5, 0]); else if (a && m.view === 'body') free = orbit(.42, .06, a.tall * 2.15, [0, a.tall * .5, 0]); else if (m.view === 'free') fromFilm(); dirty = 3 },
}
function fromFilm() { const c = film.camAt(t), d = c.pos.clone().sub(c.at), far = d.length(); free = orbit(Math.atan2(d.x, d.z), Math.asin(d.y / far), far, c.at.toArray(), c.fov) }
addEventListener('message', async e => {
  const m = e.data; if (e.source !== parent || !m || !(m.type in act)) return
  try { if (!film) { size = fit(); film = new Film(canvas, ...size) } if (m.type !== 'load' && !job) return; act[m.type](m) } catch (x) { say({ type: 'error', text: String(x.message ?? x).slice(0, 500) }) }
})
const fit = () => { const k = Math.min(devicePixelRatio || 1, 1.6) * (slow && playing ? .7 : 1), m = Math.min(1, 1400 / (innerWidth * k)); return [Math.max(64, Math.round(innerWidth * k * m)), Math.max(64, Math.round(innerHeight * k * m))] }
const resize = () => { const s = fit(); if (film && (s[0] !== size[0] || s[1] !== size[1])) { size = s; film.size(...s); dirty = 3 } }
addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(resize, 200) })
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); if (film && job && !free) { fromFilm(); say({ type: 'free' }) } })
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId); if (!p || !free) return
  const dx = e.clientX - p[0], dy = e.clientY - p[1]
  if (pointers.size === 1) { if (e.shiftKey || e.buttons === 2) pan(dx, dy); else { free.yaw -= dx * .008; free.pitch = Math.min(1.45, Math.max(-.35, free.pitch + dy * .006)) } }
  else { const [a, b] = [...pointers.values()], other = a === p ? b : a, was = Math.hypot(p[0] - other[0], p[1] - other[1]), now = Math.hypot(e.clientX - other[0], e.clientY - other[1]); zoom(was / Math.max(8, now)); pan(dx / 2, dy / 2) }
  p[0] = e.clientX; p[1] = e.clientY; dirty = 2
})
const pan = (dx, dy) => { const k = free.far * .0016, r = new V(Math.cos(free.yaw), 0, -Math.sin(free.yaw)); free.at.addScaledVector(r, -dx * k); free.at.y = Math.max(.05, free.at.y + dy * k) }
const zoom = k => { free.far = Math.min(60, Math.max(.25, free.far * k)); dirty = 2 }
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => pointers.delete(e.pointerId))
canvas.addEventListener('contextmenu', e => e.preventDefault())
canvas.addEventListener('wheel', e => { e.preventDefault(); if (film && job) { if (!free) { fromFilm(); say({ type: 'free' }) } zoom(Math.exp(Math.sign(e.deltaY) * .09)) } }, { passive: false })
canvas.addEventListener('keydown', e => { if (!film || !job) return; const k = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .08], ArrowDown: [0, -.08] }[e.key]; if (k) { if (!free) fromFilm(); free.yaw += k[0]; free.pitch = Math.min(1.45, Math.max(-.35, free.pitch + k[1])); dirty = 2; e.preventDefault() } else if (e.key === '+' || e.key === '-') { if (!free) fromFilm(); zoom(e.key === '+' ? .88 : 1.14) } })
let told = 0, broken = 0
function frame(now) {
  requestAnimationFrame(frame); if (!film || !job || broken) return
  const dt = Math.min(.12, (now - last) / 1000); if (!playing && !dirty) return
  if (now - last < 30 && !dirty) return
  if (playing && !slow && pace.push(now - last) > 14) { if (pace.slice(6).reduce((a, b) => a + b, 0) / (pace.length - 6) > 110) { slow = 1; resize() } else pace = pace.slice(0, 6) } // a weak card draws fewer dots
  last = now; if (playing) { t += dt; const T = film.spec.duration; if (t >= T - .02) { t = job.kind === 'scene' ? 0 : 1; if (job.kind === 'scene') { playing = false; resize(); say({ type: 'ended' }) } } }
  try { film.render(t, free ? place(free) : undefined) } catch (x) { broken = 1; say({ type: 'error', text: String(x.message ?? x).slice(0, 500) }) }
  if (dirty) dirty--; if (job.kind === 'scene' && now - told > 90) { told = now; say({ type: 'time', t }) }
}
requestAnimationFrame(frame); say({ type: 'ready' })
