// Real faces: eyeballs with iris and cornea, lids with thickness, lips that part over teeth and a tongue.
// Every expression is a mix of shapes, so the quick renderer and the film renderer move the same face.
import * as THREE from './three.module.js'
import { GLINT, GLINT2, mat, sculptGeometry, clamp, mix, smooth, rng, noise } from './kit.js'

const { Vector3: V3, Color } = THREE
export const SHAPES = ['close', 'open', 'wide', 'narrow', 'smileL', 'smileR', 'frown', 'upper', 'lower', 'press', 'bite', 'puff']
const LID = 1.035  // lids clear the cornea, so that no light from it shows through them

// ---------------------------------------------------------------- eyes

const grid = (nu, nv, f, color, flip) => {
  const p = [], c = [], idx = [], q = new Color()
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { p.push(...f(i / nu, j / nv)); if (color) { color(i / nu, j / nv, q); c.push(q.r, q.g, q.b) } }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; flip ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); g.computeVertexNormals(); return g
}
const mesh = (g, m, part) => { const x = new THREE.Mesh(g, m); x.userData.part = part; if (part === 'lid') g.setAttribute('aCalm', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1)); x.castShadow = part === 'lid'; x.receiveShadow = part !== 'cornea'; x.frustumCulled = false; return x }

/** One eye, built looking along +z with radius 1. */
function eyeball(e, side) {
  const g = new THREE.Group(), iris = new Color(e.iris ?? '#6b4423'), white = new Color(e.white ?? '#f7f2ea'), dot = e.kind === 'dot'
  const R = dot ? 1.5 : clamp((e.irisSize ?? .62) * .98, .3, 1.28), pupil = dot ? 1 : clamp(e.pupil ?? .5, .2, .95), slit = e.slit ? .36 : 1, r = rng(7), rays = [...Array(90)].map(() => r()), glow = e.glow ?? 1
  if (dot) { g.add(glintFollows(mesh(new THREE.SphereGeometry(1.01, 40, 20, 0, 6.2832, 0, 1.3).rotateX(Math.PI / 2), mat('#000000', 'cornea', { opacity: .99, rough: .03 }), 'cornea'), true)); g.add(mesh(new THREE.SphereGeometry(1, 48, 36), mat('#' + new Color(e.iris ?? '#0d0a0c').lerp(new Color('#0b0708'), .86).getHexString(), 'eye', { rough: .08 }), 'eye')); return g }
  const at = (a, t, k = 1) => [Math.sin(a) * Math.cos(t) * k, Math.sin(a) * Math.sin(t) * k, Math.cos(a) * k], pink = new Color('#e9b3a4')
  g.add(mesh(grid(72, 30, (u, v) => at(mix(R * .985, Math.PI, v ** 1.4), u * 6.2832), (u, v, c) => { const a = mix(R * .985, Math.PI, v ** 1.4); c.copy(white).multiplyScalar(mix(1, .86, smooth(.2, 1, Math.sin(a) * Math.sin(u * 6.2832)))).lerp(iris, .6 * smooth(R + .09, R, a)).lerp(pink, .4 * smooth(1.05, 1.55, a)) }, true), mat('#ffffff', 'eye', { vertexColors: true, rough: .16 }), 'eye'))
  // The iris is a shallow bowl behind the cornea, darker at its rim and brighter where light gathers at the bottom.
  const depth = a => mix(Math.cos(R), Math.cos(a), .8) * .975 - .04 * (1 - (a / R) ** 2) // it follows the ball, so that its color is also seen from the side
  g.add(mesh(grid(96, 26, (u, v) => { const a = v * R, s = Math.sin(a) * .99; return [Math.cos(u * 6.2832) * s, Math.sin(u * 6.2832) * s, depth(a)] }, (u, v, c) => {
    const t = u * 6.2832, x = Math.cos(t) * v, y = Math.sin(t) * v, p = Math.hypot(x / slit, y), k = rays[Math.floor(u * 89.99)] * .6 + .4 * rays[Math.floor(u * 44.99)]
    // Dark at the top where the lid shades it, a glowing crescent below, soft rays, and a dark ring around the edge.
    c.copy(iris).multiplyScalar(mix(.55, 1.15, smooth(pupil * .8, 1, v)) * (.86 + .28 * k)); c.lerp(new Color('#ffdca0').multiply(iris).multiplyScalar(3), .45 * glow * smooth(pupil * 1.35, pupil, v)); c.multiplyScalar(mix(.62, 1, smooth(.55, -.2, y)) + 1.5 * glow * smooth(.05, -.8, y) * smooth(1, .72, v)); c.multiplyScalar(mix(1, .2, smooth(.74, .98, v))); c.lerp(new Color('#070406'), smooth(pupil + .05, pupil - .02, p))
  }, true), mat('#ffffff', 'iris', { vertexColors: true, rough: .6 }), 'iris'))
  g.add(glintFollows(mesh(grid(48, 14, (u, v) => { const a = v * (R + .12), b = .032 * (1 - smooth(.55, 1, v)); return at(a, u * 6.2832, 1.004 + b) }, null, true), mat('#000000', 'cornea', { opacity: .99, rough: .03 }), 'cornea')))
  return g
}

/** A lid is part of a ball around the eye, turning on the line through the corners. up: 1 for the upper, -1 for the lower.
 *  On a furry face it has the color of the coat beside it (tone) and short fur of its own, or a closed eye looks like a ball stuck on the face. */
function lid(e, up, lashes, tone, wide) {
  const thick = e.lidThick ?? .035, back = 1.75, rim = 7, g = new THREE.Group()
  const shell = mesh(grid(40, 26, (u, v) => {
    const x = Math.sin((u * 2 - 1) * Math.PI / 2), c = Math.sqrt(Math.max(0, 1 - x * x)), k = v * 26
    let phi, r; if (k < rim) { const t = k / rim * Math.PI; phi = -Math.sin(t) * .05; r = LID + thick * (.5 - .5 * Math.cos(t)) - .015 } else { phi = (k - rim) / (26 - rim) * back; r = LID + thick - .015 }
    if (up < 0) { phi -= .42 * c * c * (1 - phi / back); r -= .012 } // a smile lifts the lower lid in an arc, never as a straight shelf
    return [x * r, up * Math.sin(phi) * c * r, Math.cos(phi) * c * r]
  }, (u, v, c) => (tone ? c.copy(tone) : c.set(e.lid ?? '#e8b48f')).lerp(new Color(e.rim ?? '#2b1712'), (up > 0 ? 1 : .3) * ((e.line ?? .1) > 0 ? 1 : 0) * smooth((e.paint === false ? .33 : .36) + (e.lidLine ?? 0), .28 + (e.lidLine ?? 0), v)), up < 0), mat('#ffffff', e.lidMat ?? 'skin', { actor: 1, vertexColors: true, ...(e.fluff ? { fluff: e.fluff, strand: 330 * wide } : {}) }), 'lid')
  g.add(shell)
  if (e.fluff) {
    const h = shell.geometry, F = new Float32Array(h.attributes.position.count).map((_, i) => { const k = i % 27 / 26; return (up > 0 ? smooth(.33, .43, k) : smooth(.36, .56, k)) * smooth(.8, .7, k) }) // none on the edge, and none on what stays inside the head
    h.setAttribute('aFluff', new THREE.BufferAttribute(F, 1)); shell.userData.fluff = ['fur', e.fluff, .8, 1.3]
    for (let i = 1; i <= 4; i++) { const m = new THREE.Mesh(h, mat('#ffffff', e.lidMat, { actor: 1, vertexColors: true, shell: i / 4, fluff: e.fluff, strand: 330 * wide, bump: 0 })); m.receiveShadow = true; m.frustumCulled = false; g.add(m) }
  }
  if (lashes > 0) {
    const p = [], idx = [], n = up > 0 ? 34 : 18, q = rng(up > 0 ? 3 : 4)
    for (let i = 0; i < n; i++) {
      const u = mix(-.72, .74, i / (n - 1)), a = u * Math.PI / 2 * .98, L = lashes * (up > 0 ? .42 : .17) * (.55 + .75 * smooth(-.7, .6, u)) * mix(.8, 1.15, q()), fan = u * .55 + (q() - .5) * .12, w = .021, base = p.length / 3, x = Math.sin(a), c = Math.cos(a), r = LID + thick * .75
      for (let j = 0; j <= 5; j++) { const s = j / 5, lift = up * L * (s * -.42 + s * s * .75), out = L * (s * 1.0 - s * s * .28), W = w * (1 - s * .92), X = x * r + (x * .55 + fan * .5) * out, Z = c * (r + out); p.push(X - W, lift, Z, X + W, lift, Z, X, lift + W * 1.2, Z); if (j) { const b = base + (j - 1) * 3; for (const [m, o] of [[0, 1], [1, 2], [2, 0]]) idx.push(b + m, b + o, b + 3 + m, b + o, b + 3 + o, b + 3 + m) } }
    }
    const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); h.setIndex(idx); h.computeVertexNormals(); g.add(mesh(h, mat(e.lash ?? '#1b120f', 'plain', { double: true, bump: 0, vary: 0, rim: 0, rough: .5 }), 'lash'))
  }
  return g
}

/** Openings in the head for the eyes, with the soft dark line around them that every appealing eye has. */
export const sockets = e => !e || e.kind === 'dot' || e.socket === false ? [] : (Array.isArray(e.at[0]) ? e.at : [e.at, [-e.at[0], e.at[1], e.at[2]]]).flatMap(p => {
  const z = [].concat(e.size ?? .05), s = [z[0], z[1] ?? z[0], z[2] ?? z[0]], side = p[0] < 0 ? -1 : 1, turn = side * (e.turn ?? 0) * Math.PI / 180, deep = Math.max(s[2], Math.min(s[0], s[1]) * .92), k = s[2] - deep + deep * .55, L = e.line ?? .1, rot = [0, turn * 180 / Math.PI, 0]
  const at = (up, out = k) => [p[0] + Math.sin(turn) * out, p[1] + up, p[2] + Math.cos(turn) * out]
  if (e.lids) { // the skin runs over the eyeball as lids, and opens in an almond shape
    const [up, low] = e.lids, tall = (up + low) / 2, mid = (up - low) / 2, tilt = side * (e.tilt ?? 0) * 8 - side * 3, inner = [0, turn * 180 / Math.PI, 0]
    return [{ op: 'add', at: at(s[1] * .02, 0), size: [s[0] * 1.08, s[1] * 1.08, deep * 1.045], rot: inner, blend: s[0] * .6, bone: 'head', color: e.lid },
      { op: 'cut', shape: 'limb', from: [p[0] + Math.sin(turn) * deep - s[0] * .5, p[1] + s[1] * (up + .24), p[2] + Math.cos(turn) * deep * .98 - (side < 0 ? 1 : 0) * Math.sin(Math.abs(turn)) * s[0] * .5 + s[0] * .02], to: [p[0] + Math.sin(turn) * deep + s[0] * .5, p[1] + s[1] * (up + .24), p[2] + Math.cos(turn) * deep * .98 - (side > 0 ? 1 : 0) * Math.sin(Math.abs(turn)) * s[0] * .5 + s[0] * .02], r: s[0] * .03, blend: s[0] * .1, bone: 'head' },
      { op: 'cut', at: at(s[1] * mid), size: [s[0] * .98, s[1] * tall, deep * 1.6], rot: [0, turn * 180 / Math.PI, tilt], blend: s[0] * .09, bone: 'head' },
      { op: 'paint', at: at(s[1] * (mid + .075)), size: [s[0] * 1.08, s[1] * (tall + .05), deep * 1.8], rot: [0, turn * 180 / Math.PI, tilt], color: e.rim ?? '#2b1712', soft: s[0] * .03, bone: 'head' }]
  }
  // nothing, such as a wide muzzle, may stand in front of a big round eye
  const free = { op: 'cut', shape: 'limb', from: at(s[1] * .08, deep * .75), to: at(s[1] * .3, deep * 3.4), r0: Math.min(s[0], s[1]) * .84, r1: Math.min(s[0], s[1]) * 1.05, blend: s[0] * .22, bone: 'head' }
  return [free, { op: 'cut', at: at(0), size: [s[0] * 1.0, s[1] * 1.0, deep * 1.5], rot, blend: Math.min(...s) * (e.soft ?? .16), bone: 'head' }, ...(L > 0 && e.paint !== false ? [{ op: 'paint', at: at(s[1] * L * .95), size: [s[0] * (1 + L * .75), s[1] * (1 + L * .3), deep * 1.7], rot, color: e.rim ?? '#2b1712', soft: s[0] * .05, bone: 'head' }] : [])]
})
export function buildEyes(e, put, tone) {
  const at = [].concat(Array.isArray(e.at[0]) ? e.at : [e.at, [-e.at[0], e.at[1], e.at[2]]]), size = [].concat(e.size ?? .05), s = [size[0], size[1] ?? size[0], size[2] ?? size[0]]
  return at.map(p => {
    const side = p[0] < 0 ? -1 : 1, turn = side * (e.turn ?? 0) * Math.PI / 180, dir = new V3(Math.sin(turn), 0, Math.cos(turn)), dot = e.kind === 'dot', deep = dot ? s[2] : Math.max(s[2], Math.min(s[0], s[1]) * .92)
    const g = new THREE.Group(), c = new V3(...p).addScaledVector(dir, dot ? s[2] * .34 : s[2] - deep); g.scale.set(s[0], s[1], deep); g.rotation.y = turn; put(g, c)
    const ball = eyeball(e, side), coat = tone?.(p), top = lid(e, 1, e.lashes ?? 0, coat, s[0]), low = lid(e, -1, (e.lashes ?? 0) > .4 ? e.lashes : 0, coat, s[0]); g.add(ball, top, low); g.userData.node = 1
    Object.assign(g.userData, { smile: e.smile ?? (e.lids ? .54 : dot ? .12 : .42), rest: dot ? 1.25 : .95, side: at.length > 1 ? side : 0, slant: e.lids ? (e.tilt ?? 0) * .1 : 0, turn, hood: e.lids ? 1 - Math.asin(e.lids[0] * .955) / 1.22 : e.hood ?? 0, ball, top, low, c, R: Math.max(s[0], s[1]), furry: !!e.fluff, dot: e.kind === 'dot', limit: Math.max(.12, 1.02 - (e.irisSize ?? .62) * .75) }); return g
  })
}
/** Points a pair of eyes and sets their lids. lift and rise are how far the lids stand open, from 1 (wide) to -1. */
/** The bright spot in an eye stays below the upper lid, so that eyes never go dead when they are half closed. */
const edge = new V3()
/** Where the bright spots of an eye are, as the camera sees them. They keep to the edge of the pupil wherever the eye looks: right on the pupil they would turn it white. The upper lid never hides the big one. */
function glintFollows(m, dot) {
  const seen = (o, x, y, z, cam) => edge.set(x, y, z).transformDirection(o.matrixWorld).transformDirection(cam.matrixWorldInverse)
  m.userData.glint = cam => {
    const g = m.parent.parent, a = g?.userData.open, lid = a === undefined ? 1 : seen(g, 0, Math.sin(a), Math.cos(a), cam).y, k = dot ? 0 : .85, e = seen(m.parent, 0, 0, 1, cam), x = e.x * k, y = e.y * k
    const top = y + (dot ? .36 : .27), high = Math.min(top, Math.max(lid - .17, y - .05)), seenOn = dot ? 1 : smooth(.02, .3, e.z), on = g.userData.gap === undefined ? 1 : smooth(.12, .5, g.userData.gap)
    const aside = dot ? .27 : .24 * smooth(-.8, -.35, e.x) // an eye that looks far to that side keeps it above the pupil, away from the outline
    return [x - aside, high, .17 * mix(1, .62, smooth(.08, .3, top - high)) * seenOn * on - .03 * (1 - seenOn * on), seenOn * on > .5 ? x + .25 * (dot ? 1 : smooth(.8, .35, e.x)) : 9, y - .29] // none sticks out past the nose from an eye that is turned away, and none is left in an eye that closes
  }
  m.onBeforeRender = (r, s, cam) => { const [x, y, size, u, v] = m.userData.glint(cam); GLINT.value.set(x, y, size); GLINT2.value.set(u, v); m.material.uniformsNeedUpdate = true }; return m
}
export function poseEye(g, yaw, pitch, lift, rise, tilt) {
  const u = g.userData, a = clamp(yaw - u.turn, -u.limit, u.limit), b = clamp(pitch, -u.limit * .8, u.limit * .8)
  u.ball.rotation.set(b, a, 0, 'YXZ')
  // Open lids are out of sight inside the head. A smile closes the eyes upwards, into two happy arcs.
  const arc = .42, H = u.hood, top = mix(mix(-.19, 1.22, clamp((lift + .2) / 1.2, 0, 1.15)) * (1 - H * smooth(0, .5, lift) * (1 - smooth(1, 1.2, lift))) - b * .3 * smooth(-.2, .4, lift), arc - .05, smooth(.45, 1, rise)), low = Math.min(arc, rise * 1.22 * (1 - H * 1.05 * smooth(-.3, -.8, rise)) - .46 * smooth(-.12, -.7, rise)) // first the lower lid rises, then the upper one meets it
  for (const m of u.ball.children) if (m.userData.part === 'cornea') m.visible = top - low > .11 // or its highlight shines through the seam of a closed eye
  if (u.furry) { const k = smooth(.5, .05, top - low), w = 1 + .075 * k; for (const l of [u.top, u.low]) l.scale.set(w, w, 1 - .03 * k) } // a closed eye covers the dark line around it
  u.gap = top - low; u.open = top; u.top.rotation.set(-top, 0, (tilt + u.slant) * u.side, 'ZXY'); u.low.rotation.set(-low + b * .1 * (1 - smooth(-.2, .6, rise)), 0, tilt * .3 * u.side, 'ZXY')
}

// ---------------------------------------------------------------- mouth

/** The shapes a mouth can have. `rest` is the closed line, `part` how far along that line it opens. */
const LINES = {
  soft: { part: .97, round: 2, sharp: .8, rest: (a, c) => c * (a * a - .4) },
  cat: { part: .74, round: 2, sharp: .66, rest: (a, c) => { const q = Math.abs(a); return -.24 * Math.sin(Math.min(1, q / .92) * Math.PI) ** .9 + (c + .1) * smooth(.5, 1.08, q) } }, // two arcs that meet under the nose
}
/** Works out where the mouth goes on a head, and returns what must be added and cut to make it. */
export function planMouth(m, project, inside) {
  const dir = new V3(...(m.dir ?? [0, 0, 1])).normalize(), right = new V3(1, 0, 0), up = new V3().crossVectors(dir, right).normalize(); if (up.y < 0) up.negate()
  const kind = LINES[m.shape] ? m.shape : 'soft', line = LINES[kind], W = (m.width ?? .1) / 2, frame = { at: new V3(...m.at), dir, right, up, reach: Math.max(.04, W * 3.2) }, on = (a, b) => project(a, b, frame, 0)
  const O = on(0, 0), z = p => p.clone().sub(O).dot(dir), rest = m.curve ?? .16, bow = a => line.rest(a, rest) * W, side = (z(on(W * .8, bow(.8))) + z(on(-W * .8, bow(.8)))) / 2, bend = clamp(side / W / .64, -1.3, .2), prof = a => Math.max(0, 1 - Math.abs(a / line.part) ** line.round) ** line.sharp
  const f = { ...frame, kind, prof, gape: m.gape ?? 1, O, W, bow, bend, H: W * .22, wall: W * .22, deep: W * .95, wide: .97, tall: W * .72, lip: m.lip ?? '#b0605a', full: m.lipSize ?? .1, line: m.line ?? '#5a2a26', groove: m.groove ?? .05, color: m.color }
  const world = (a, b, c) => O.clone().addScaledVector(right, a).addScaledVector(up, b).addScaledVector(dir, c + bend * W * (a / W) ** 2)
  for (let i = 0; i < 9; i++) { // the space behind the lips must stay inside the head
    const bad = [[.8, 0, .6], [-.8, 0, .6], [0, 1, .8], [0, -1, .8], [0, 0, 1.9], [.5, -.8, 1], [-.5, -.8, 1], [0, -.75, .35], [.55, -.6, .45], [-.55, -.6, .45], [0, .75, .35]].some(([a, b, c]) => { const p = world(a * W, b * f.tall, -f.wall - c * f.deep * .95); return inside(p.x, p.y, p.z) > -W * .1 })
    if (!bad) break; f.deep *= .84; f.tall *= .86
  }
  for (let i = 0; i < 12 && [[.8, .16, 0], [.97, .5, 0], [.97, .9, 0], [.74, .2, -.6], [.8, .5, -.6], [.8, .9, -.6], [.5, .5, -.86]].some(([a, c, b]) => [1, -1].some(k => { const p = world(k * a * f.wide * W, b * f.tall, -f.wall - c * f.deep); return inside(p.x, p.y, p.z) > -W * .24 })); i++) f.wide *= .94 // a narrow muzzle gets a narrow mouth: the cheeks stay thick
  f.world = world
  const lips = [], T = f.full * W * 1.5, n = 14, s = i => (i / n * 2 - 1) * .985, lipEnd = a => smooth(1, .8, Math.abs(a)), skin = (a, b) => on(a * W, world(a * W, b, 0).sub(O).dot(up))
  if (T > 0) for (let i = 0; i < n; i++) {
    const seg = (sgn, th, off) => { const q = k => { const a = s(k), r = Math.max(W * .004, th(a) * lipEnd(a)); return [skin(a, bow(a) + sgn * (f.H * prof(a) + r * off)).addScaledVector(dir, -r * .42), r] }, [A, ra] = q(i), [B, rb] = q(i + 1); lips.push({ bone: 'head', shape: 'limb', from: A.toArray(), to: B.toArray(), r0: ra, r1: rb, color: f.color ?? f.lip, blend: W * .11 }) }
    seg(1, a => T * .82 * (1 - a * a) ** .55 * (1 - .22 * Math.exp(-((a / .12) ** 2)) + .12 * Math.exp(-(((Math.abs(a) - .3) / .16) ** 2))), .55); seg(-1, a => T * 1.12 * (1 - Math.abs(a) ** 2.6) ** .7, .6)
  }
  // The closed line itself: a fine crease that ends in a small dimple at each corner.
  const crease = []; if (f.groove > 0) for (let i = 0; i < n; i++) { const q = k => { const a = s(k); return [skin(a, bow(a)).toArray(), W * f.groove * mix(1, .45, a * a)] }, [A, ra] = q(i), [B, rb] = q(i + 1); crease.push({ op: 'cut', bone: 'head', shape: 'limb', from: A, to: B, r0: ra, r1: rb, blend: W * .05 }) }
  f.crease = p => { const [a, b, d] = coords(f, p); if (Math.abs(a) > 1.06 || d < -.5) return 0; return smooth(f.groove * 1.7, f.groove * .7, Math.abs(b)) * smooth(1.06, .92, Math.abs(a)) }
  f.parts = [...lips, ...crease, { op: 'cut', shape: 'mouth', mouth: f, blend: W * .08, bone: 'head' }]
  return f
}
/** Distance to the opening between the lips and the space behind them. */
export function mouthDistance(f, x, y, z) {
  const px = x - f.O.x, py = y - f.O.y, pz = z - f.O.z, a = px * f.right.x + py * f.right.y + pz * f.right.z, A = a / f.W, bc = f.bow(clamp(A, -1.2, 1.2)), b = px * f.up.x + py * f.up.y + pz * f.up.z - bc, c = px * f.dir.x + py * f.dir.y + pz * f.dir.z - f.bend * f.W * Math.min(1.6, A * A)
  const h = f.H * f.prof(A), part = LINES[f.kind].part * f.W, dy = Math.abs(b) - h, dx = Math.abs(a) - part, slit = Math.max(dx > 0 ? Math.hypot(dx, Math.max(0, dy)) : dy * .8, -f.wall * 1.7 - c, c - f.W * 1.4)
  const u = a / (f.W * f.wide), v = b / f.tall, w = (c + f.wall + f.deep) / f.deep, k = Math.sqrt(Math.sqrt(u ** 4 + w ** 4)), k0 = Math.hypot(k, v), k1 = k0 < 1e-6 ? 0 : Math.hypot(k < 1e-6 ? 0 : (Math.abs(u) / k) ** 3 * k / (f.W * f.wide), v / f.tall, k < 1e-6 ? 0 : (Math.abs(w) / k) ** 3 * k / f.deep) // wide right behind the lips, so that a whole row of teeth fits
  return Math.min(slit, k1 < 1e-9 ? -f.tall : k0 * (k0 - 1) / k1)
}
/** Where a point lies around the mouth, in half mouth widths: along the line of the lips, above it, in front of it. */
export const coords = (f, p) => { const q = p.clone().sub(f.O), a = q.dot(f.right) / f.W; return [a, (q.dot(f.up) - f.bow(clamp(a, -1.2, 1.2))) / f.W, q.dot(f.dir) / f.W - f.bend * Math.min(1.6, a * a)] }
/** 1 on the walls of the mouth behind the lips, however thin the cheek is there, and 0 on the face. */
export const inMouth = (f, p) => { const d = coords(f, p)[2], w = f.wall / f.W; return d < -w * .8 ? smooth(-w * .8, -w * 1.2, d) * smooth(.08, .04, Math.abs(mouthDistance(f, p.x, p.y, p.z)) / f.W) : 0 }
export const mouthTint = (f, head) => { const inner = new Color('#8a333b'), dark = new Color('#4a121b'), lipC = new Color(f.lip), line = new Color(f.line); return (p, c) => { const k0 = f.groove > 0 ? f.crease(p) : 0; const [la, lb, ld] = coords(f, p), T = f.full * 1.5; if (T > 0 && Math.abs(la) < 1.02 && ld > -.6) { const up = lb > 0, t = up ? T * 1.25 * Math.max(0, 1 - la * la) ** .55 * (1 - .2 * Math.exp(-((la / .13) ** 2))) : T * 1.7 * Math.max(0, 1 - Math.abs(la) ** 2.6) ** .7, e = Math.abs(lb) - f.H / f.W * f.prof(la); c.lerp(lipC, .85 * smooth(t + .05, t - .05, e) * smooth(1.02, .9, Math.abs(la))) } if (k0) c.lerp(line, k0 * .85); const [a, b, d] = coords(f, p), w = f.wall / f.W; if (Math.abs(a) < 1.1 && Math.abs(b) < f.tall / f.W * 1.3 && d < 0) { const k = Math.max(inMouth(f, p), smooth(-.07, -.17, head(p.x, p.y, p.z) / f.W)); if (k) c.lerp(inner, k).lerp(dark, smooth(-w * 1.6, -w - f.deep / f.W * 1.5, d)) } } }

/** How each expression moves a point of the face, in mouth widths: right, up, out. */
const g2 = (a, b, s) => Math.exp(-(a * a + b * b) / (s * s))
export function shift(name, a, b, d, f) {
  const s = b >= 0 ? 1 : -1, B = Math.abs(b), A = Math.abs(a), open = f.prof(a), h = f.H / f.W * open, near = 1 - smooth(0, .8, B - h), sg = Math.sign(a), body = smooth(-3.4, -2.2, d), corner = g2(A - 1, b, .62), k = LINES[f.kind].part
  switch (name) {
    case 'close': return [0, -s * h * near * 1.04, 0]
    // The lower lip drops into a round U and the chin follows; the corners stay closed.
    case 'open': return s < 0 ? [0, -mix(open * 1.12, Math.exp(-((a / 1.25) ** 2)) * .8, smooth(.3, 1.35, B - h)) * (1 - smooth(1.2, 3, B)) * f.gape * body, -.1 * smooth(.1, .8, B) * (1 - smooth(1.2, 3, B))] : [0, .05 * open * near, 0]
    case 'wide': return [sg * .2 * Math.min(1.2, A) * Math.exp(-((Math.max(0, A - 1) / .7) ** 2)) * Math.exp(-((B / 1.2) ** 2)), 0, -.04 * corner]
    case 'narrow': { const q = Math.exp(-((A / 1.35) ** 4)) * Math.exp(-((B / 1.0) ** 2)); return [-.36 * a * q, s * .03 * open * near, .16 * q * smooth(-1.2, 0, d)] }
    // Corners go up and out, and the cheeks above them fill: a smile without cheeks looks false.
    case 'smileL': case 'smileR': { const on = name === 'smileL' ? smooth(-.3, .45, a) : smooth(.3, -.45, a), ch = g2(A - 1.55, b - 1.15, .95), up = Math.min(1.3, A) ** 2 * Math.exp(-((Math.max(0, A - 1) / .8) ** 2)) * Math.exp(-((B / 1.1) ** 2)); return [sg * (.1 * corner + .05 * ch) * on, (.3 * up + .16 * ch) * on, (.2 * ch - .05 * corner) * on] }
    case 'frown': return [-sg * .03 * corner, -.26 * Math.min(1.2, A) ** 2 * Math.exp(-((Math.max(0, A - 1) / .7) ** 2)) * Math.exp(-((B / 1) ** 2)) + .08 * g2(a, b + .5, .6), .03 * corner]
    case 'upper': return s > 0 ? [0, .2 * open * near, .02 * near] : [0, 0, 0]
    case 'lower': return s < 0 ? [0, -.2 * open * near, .04 * near] : [0, 0, 0]
    case 'press': return [0, 0, -.1 * near * open]
    case 'bite': return s < 0 ? [0, .16 * open * near, -.17 * near * open] : [0, .06 * open * near, 0]
    case 'puff': return [sg * .1 * g2(A - 1.4, b + .1, .8), 0, .26 * g2(A - 1.4, b + .1, .8)]
  }
}
/** Adds the expression shapes to a mesh that lies near the mouth. */
export function addShapes(geo, f, eyes = [], above = false, hair = 0) { // hair: points per strand. A whole strand of a beard moves with the skin at its root
  const P = geo.attributes.position, p = new V3(), v = new V3(), hit = []
  for (let i = 0; i < P.count; i += hair || 1) { const [a, b, d] = coords(f, p.fromBufferAttribute(P, i)); if (Math.abs(a) < 3 && b > -3.5 && b < 2.4 && d > -4 && d < 3) hit.push([i, a, b, d]) }
  if (!hit.length) return false
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = SHAPES.map(name => {
    const out = new Float32Array(P.count * 3)
    for (const [i, a, b, d] of hit) { let [x, y, z] = shift(name, a, above ? Math.max(.25, b) : b, d, f); if (eyes.length && (b > 0 || eyes[0][2])) { let k = 1; p.fromBufferAttribute(P, i); for (const [c, r, front = 1] of eyes) k = Math.min(k, smooth(1.02, 1.75, Math.hypot(p.x - c.x, p.y - c.y, (p.z - c.z) * front) / r)); x *= k; y *= k; z *= k } if (x || y || z) { v.set(0, 0, 0).addScaledVector(f.right, x).addScaledVector(f.up, y).addScaledVector(f.dir, z).multiplyScalar(f.W); out.set([v.x, v.y, v.z], i * 3) } }
    if (hair) for (let i = 0; i < P.count; i++) { const q = i % hair, o = (i - q) * 3; if (q) for (let j = 0; j < 3; j++) out[i * 3 + j] = out[o + j] }
    const A = new THREE.BufferAttribute(out, 3); A.name = name; return A
  })
  return true
}
/** Teeth and a tongue. Returns [upper, lower]: the lower ones follow the jaw.
 *  teeth: 'band' one soft row (people), 'buck' two front teeth, 'fangs' two small points, 'sharp' a monster's, false none. */
export function buildTeeth(m, f) {
  const W = f.W, up = new THREE.Group(), low = new THREE.Group(), R = new THREE.Matrix4().makeBasis(f.right, f.up, f.dir), put = (g, parts, o, rough) => { const x = mesh(sculptGeometry(parts, o).geo.applyMatrix4(R).translate(f.O.x, f.O.y, f.O.z), mat('#ffffff', 'wet', { actor: 1, vertexColors: true, rough }), 'teeth'); g.add(x) }
  const kind = m.teeth === true || m.teeth === undefined ? 'band' : m.teeth, color = m.toothColor ?? '#fdf8ee', arch = (x, back = 0) => -f.wall * 1.15 - back - (x / W) ** 2 * W * .2 + f.bend * x * x / W, top = x => f.bow(x / W) + W * (.16 + .2 * (x / W) ** 2)
  if (kind === 'band') { const w = W * Math.min(.93, f.wide * .96), geo = grid(40, 20, (u, v) => { const x = (u * 2 - 1) * w, e = Math.sqrt(Math.max(0, 1 - Math.abs(u * 2 - 1) ** 3.6)), h = W * mix(.23, .13, Math.abs(x / w) ** 2.5) * e, a = v * 6.28319, sq = q => Math.sign(q) * Math.abs(q) ** .45; return [x, top(x) - W * .19 + sq(Math.sin(a)) * h, arch(x) + sq(Math.cos(a)) * W * .045 * e] }, (u, v, c) => c.set(color), true); up.add(mesh(geo.applyMatrix4(R).translate(f.O.x, f.O.y, f.O.z), mat('#ffffff', 'wet', { actor: 1, vertexColors: true, rough: .2 }), 'teeth')) } // one smooth white band
  if (kind === 'buck') put(up, [1, -1].map(k => ({ shape: 'box', at: [k * W * .125, top(0) - W * .22, arch(0) + W * .06], size: [W * .118, W * .22, W * .045], round: W * .07, color })), { blend: W * .008, detail: 1 }, .2)
  if (kind === 'fangs') put(up, [1, -1].map(k => ({ shape: 'limb', from: [k * W * .43, top(W * .43) + W * .02, arch(W * .43) + W * .03], to: [k * W * .42, top(W * .43) - W * .2, arch(W * .43) + W * .05], r0: W * .075, r1: W * .022, color })), { blend: W * .02, detail: 1 }, .2)
  if (kind === 'sharp') { put(up, [-.55, -.33, -.11, .11, .33, .55].map((x, i) => ({ shape: 'limb', from: [x * W, top(x * W) + W * .02, arch(x * W)], to: [x * W, top(x * W) - W * (Math.abs(x) > .5 ? .13 : .2), arch(x * W) + W * .02], r0: W * .085, r1: W * .028, color })), { blend: W * .01, detail: .9 }, .2); put(low, [1, -1].map(k => ({ shape: 'limb', from: [k * W * .4, f.bow(.4) - f.H - W * .05, arch(W * .4)], to: [k * W * .4, f.bow(.4) + W * .17, arch(W * .4) + W * .02], r0: W * .08, r1: W * .026, color })), { blend: W * .01, detail: .9 }, .2) }
  if (m.tongue !== false) { // rests high, so that an open mouth is filled with soft pink and never a black hole
    const w = LINES[f.kind].part * .7, y = f.bow(0) - W * .06, z = -f.wall - W * (f.kind === 'soft' ? .85 : .5), side = f.bend * W * (w * .3) ** 2 * 3
    put(low, [{ at: [-W * w * .3, y, z + side], size: [W * w * .62, W * .3, W * .5], color: '#e8838a' }, { at: [W * w * .3, y, z + side], size: [W * w * .62, W * .3, W * .5], color: '#e8838a' }, { op: 'cut', shape: 'limb', from: [0, y + W * .36, z - W * .4], to: [0, y + W * .3, z + W * .5], r: W * .05, blend: W * .14 }], { blend: W * .16, detail: .8 }, .32)
  }
  return [up, low]
}

/** Eyebrows are made of short hairs, so they never look painted on. Built in the brow's own frame, x running outwards. */
export function buildBrow(b, w, th, solid) {
  if (solid) { const arc = u => (b.arch ?? .24) * w * (1 - (u + .06) ** 2) - (b.kind ?? .13) * w * u, n = 24, m = 11, g = grid(n, m, (v, a) => { const u = v * 2 - 1, q = th * .62 * Math.max(.02, (1 - Math.abs(u) ** 3.2)) ** .5 * mix(1.1, .72, v), t = a * 6.28319; return [u * w * .96, arc(u) + Math.cos(t) * q, -.16 * w * u * u + (Math.sin(t) * .55 + .3) * q] }, (u, v, c) => c.set(b.color ?? '#4a3020'), true); return g }
  const p = [], c = [], idx = [], r = rng(11), base = new Color(b.color ?? '#4a3020'), n = Math.round(130 * (b.dense ?? 1)), tall = u => th * mix(.2, 1, smooth(-1, -.5, u)) * mix(1, .3, smooth(-.1, 1, u)), peak = -.06, arc = u => (b.arch ?? .24) * w * (1 - (u - peak) ** 2) - (b.kind ?? .13) * w * u // they curve evenly and fall a little outwards: with a low inner end they would look stern
  for (let i = 0; i < n; i++) {
    const u = mix(-1, .96, (i + r()) / n), k = r() * 2 - 1, H = tall(u), len = th * mix(1.3, 2, r()) * (b.long ?? 1) * mix(.4, 1, smooth(-1, -.4, u)), lean = mix(1.05, .1, smooth(-1, .3, u)) + k * -.35, x = u * w - (u < -.7 ? r() * th * .95 : 0), y = arc(u) + k * H * .62, z = -.16 * w * u * u + H * .1, d = [Math.cos(lean), Math.sin(lean)], q = th * (b.wide ?? .13) * mix(.55, .95, r()), at = p.length / 3, tone = mix(.6, 1.5, r() ** 1.5)
    for (let j = 0; j <= 4; j++) { const s = j / 4, W = q * (1 - s * .9), out = H * (.34 * Math.sin(s * Math.PI) + .1), cx = x + d[0] * len * s, cy = y + d[1] * len * s * (1 - .3 * s); for (const [nx, nz] of [[-.87, -.5], [.87, -.5], [0, 1]]) { p.push(cx - d[1] * nx * W, cy + d[0] * nx * W, z - .1 * w * s * u + out + nz * W); c.push(...[base.r, base.g, base.b].map(v => v * tone * mix(.75, 1.25, s))) } if (j) { const o = at + (j - 1) * 3; for (const [m, e] of [[0, 1], [1, 2], [2, 0]]) idx.push(o + m, o + e, o + 3 + m, o + e, o + 3 + e, o + 3 + m) } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); g.computeVertexNormals()
  const N = g.attributes.normal, light = (base.r + base.g + base.b) / 3, q = new THREE.Vector3(); for (let i = 0; i < N.count; i++) { q.fromBufferAttribute(N, i); q.y += 1.2 * light; q.z += 1.1 * light; q.normalize(); N.setXYZ(i, q.x, q.y, q.z) } // white hair never turns grey underneath
  return g
}
