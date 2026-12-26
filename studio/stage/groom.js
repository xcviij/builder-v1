// Hair made of real strands. Guides flow over the head like combed hair, then thousands of strands follow them.
import * as THREE from './three.module.js'
import { clamp, field, mix, noise, rng, sculptGeometry, smooth } from './kit.js'

const { Vector3: V3, Color } = THREE
export const HAIRSTYLES = ['short', 'crop', 'bob', 'long', 'curly', 'afro', 'ponytail', 'pigtails', 'braids', 'bun', 'spiky', 'mohawk', 'wild', 'balding', 'bald']
//                length, volume, gravity, curl, clump, strands (thousands)
const STYLES = {
  short: [.42, .05, .5, 0, .55, 5], crop: [.14, .02, .2, 0, .2, 5], bob: [1.05, .07, 1.1, 0, .6, 6], long: [2.1, .07, 1.2, 0, .6, 6.5], curly: [.8, .13, .5, 1, .85, 6], afro: [.42, .2, 0, 1.6, .5, 8], ponytail: [1.5, .035, .9, 0, .5, 6],
  pigtails: [1.1, .035, .9, 0, .5, 6], braids: [1.35, .035, .9, 0, .4, 6.5], bun: [.9, .035, .6, 0, .4, 6], spiky: [.42, .1, -.5, 0, .97, 5], mohawk: [.5, .1, -.6, 0, .9, 4], wild: [.75, .16, .15, .35, .9, 6], balding: [.3, .03, .6, 0, .4, 3],
}

/** Where hair grows, for a direction from the middle of the skull. Positive inside the hairline. */
export function scalp(x, y, z, o) {
  const front = (o.hairline ?? .5) + (o.style === 'balding' ? .7 : 0), line = z > 0 ? mix(-.02, front, smooth(.05, .8, z)) : mix(-.02, -.52, smooth(0, -.75, z))
  return o.style === 'mohawk' ? Math.min(y - line, (.2 - Math.abs(x)) * 1.2) : y - line - (z > .5 ? .05 * Math.cos(x * 9) : 0)
}

/** A point on a smooth line through points, u from 0 to 1. */
const along = (pts, u) => { const f = clamp(u) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), t = f - i, a = pts[Math.max(0, i - 1)], b = pts[i], c1 = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)], q = (p0, p1, p2, p3) => .5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); return new V3(q(a.x, b.x, c1.x, d.x), q(a.y, b.y, c1.y, d.y), q(a.z, b.z, c1.z, d.z)) }
/** Hair as one solid shape made of locks, like the hair of a clay figure, a vinyl toy or a felt doll. */
function mould({ o, c, h, guides, locks, loose, tied, two, tails, ties, at, swirl, girth, wide, curl, root, under }) {
  const parts = [], base = new Color(o.color ?? '#4a2f20'), tip = new Color(o.tip ?? o.color ?? '#4a2f20'), r = rng(31), hex = q => '#' + q.getHexString(), shade = (v, k) => hex(base.clone().lerp(tip, v).multiplyScalar(k)), bones = c.bones, y0 = c.centre.y
  const hang = 'chest' in bones && !c.free ? (x, y) => { const low = .5 * smooth(y0 - h * .55, y0 - h * 1.6, y); return [['head', 1 - low], ['chest', low]] } : undefined
  const chain = (P, R, extra) => { for (let i = 1; i < P.length; i++) parts.push({ shape: 'limb', from: P[i - 1].toArray(), to: P[i].toArray(), r0: Math.max(h * .006, R[i - 1]), r1: Math.max(h * .006, R[i]), bone: 'head', blend: h * .016, ...extra }) }
  for (let i = 0; i < 300; i++) { // a cap that covers the skull up to the hairline
    const y = 1 - 2 * (i + .5) / 300, a = i * 2.39996, q = Math.sqrt(1 - y * y), d = new V3(Math.cos(a) * q, y, Math.sin(a) * q); if (scalp(d.x, d.y, d.z, o) < .05) continue; const p = root(d); if (under(p)) continue
    const R = h * (o.style === 'afro' ? .15 : .085), out = o.style === 'afro' ? h * mix(.06, .13, r()) : -h * .052; parts.push({ at: p.addScaledVector(d, out).toArray(), size: [R, R, R], bone: 'head', color: shade(0, o.style === 'afro' ? mix(.94, 1.06, r()) : .9), blend: h * (o.style === 'afro' ? .03 : .06) })
  }
  if (tied) { // combed back in soft ridges
    for (const g of guides.filter((_, i) => i % Math.max(1, Math.round(guides.length / 64)) === 0)) { const m = 6, P = [...Array(m + 1)].map((_, i) => at(g.pts, i / m)); chain(P, P.map((_, i) => h * mix(.046, .03, i / m)), { color: shade(0, mix(.95, 1.07, r())), blend: h * .02 }) }
    const main = list => list?.reduce((a, b) => b[1] > a[1] ? b : a)[0], fat = (o.fat ?? 1) * h
    for (const [k, T] of Object.entries(tails)) { const tie = two ? ties[k > 0 ? 0 : 1] : ties[0]
      if (o.style === 'bun') { const R = fat * .185, q = tie.clone().add(new V3(0, R * .72, 0)); parts.push({ at: q.toArray(), size: [R, R * .92, R], bone: 'head', color: shade(0, 1), blend: h * .03 }); const turn = new THREE.Euler(.5, 0, .35), P = [...Array(41)].map((_, i) => { const u = i / 40, a = u * 17, e = mix(-.9, 1.4, u); return q.clone().add(new V3(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R * .92, Math.sin(a) * Math.cos(e) * R).multiplyScalar(.93).applyEuler(turn)) }); chain(P, P.map(() => R * .2), { color: shade(0, 1.05), blend: h * .008 }); continue }
      const plait = o.style === 'braids', n = plait ? 22 : 12; for (let lock = 0; lock < (plait ? 3 : 1); lock++) { const Q = [...Array(n + 1)].map((_, i) => T.at(i / n, lock, 0, 0)), P = Q.map(q => q.p); for (let i = 1; i <= n; i++) { const v = i / n, R = u => fat * (plait ? .062 * .6 * mix(1.05, .7, u) : .1 * (.35 + .75 * Math.sin(Math.PI * Math.min(1, u * 1.15 + .08))) * (1 - .8 * smooth(.8, 1, u))); parts.push({ shape: 'limb', from: P[i - 1].toArray(), to: P[i].toArray(), r0: Math.max(h * .01, R((i - 1) / n)), r1: Math.max(h * .01, R(v)), bone: main(Q[i].w) ?? 'head', color: shade(smooth(.4, 1, v), 1 + (lock - 1) * .05), blend: h * (plait ? .008 : .02) }) } }
      parts.push({ at: tie.toArray(), size: [fat * .055, fat * .055, fat * .055], bone: 'head', color: o.tieColor ?? shade(0, .7), blend: h * .008 }) }
  } else if (o.style !== 'crop' && o.style !== 'afro') {
    const every = Math.max(1, Math.round(locks.length / (curl ? 56 : 60))), m = curl ? 14 : 7
    for (const g of locks.filter((_, i) => i % every === 0)) { if (g.pts.length < 3) continue
      const K = [...Array(m + 1)].map((_, i) => { const p = at(g.pts, i / m); return curl ? p.add(swirl(g, i / m)) : p }), k = mix(.92, 1.08, r()), size = wide * (curl ? 1.12 : .72) * mix(.85, 1.15, r())
      for (let i = 1; i <= m; i++) parts.push({ shape: 'limb', from: K[i - 1].toArray(), to: K[i].toArray(), r0: Math.max(h * .016, size * girth((i - 1) / m * .86)), r1: Math.max(h * .016, size * girth(i / m * .86)), bone: 'head', weigh: hang, color: shade(smooth(.35, 1, i / m), k), blend: h * (curl ? .026 : .018) }) }
  }
  return sculptGeometry(parts, { blend: h * .02, detail: 1.25, bones }).geo
}

/** c: {centre, size (head height), skin: parts, body: parts, bones, home: 'head'} */
export function groom(o, c) {
  const [len0, vol0, grav, curl0, clump0, thousands] = STYLES[o.style] ?? STYLES.short, h = c.size, L = (o.length ?? len0) * h, vol = (o.volume ?? 1) * vol0 * h, curl = o.curl ?? curl0, clump = clamp(o.clump ?? clump0), r = rng(o.seed ?? 11), n = 16
  const solid = [...c.skin, ...c.body], sd = p => field(solid, p.x, p.y, p.z), grad = p => { const e = h * .012; return new V3(field(solid, p.x + e, p.y, p.z) - field(solid, p.x - e, p.y, p.z), field(solid, p.x, p.y + e, p.z) - field(solid, p.x, p.y - e, p.z), field(solid, p.x, p.y, p.z + e) - field(solid, p.x, p.y, p.z - e)).normalize() }
  const root = d => { const p = c.centre.clone().addScaledVector(d, h * 1.1); for (let i = 0; i < 24; i++) { const q = field(c.skin, p.x, p.y, p.z); if (q < h * .002) break; p.addScaledVector(d, -q * .9) } return p }
  const under = p => c.hat && p.y - c.centre.y > h * (.1 + .2 * (p.z - c.centre.z) / h) // hair that a hat covers
  const part = (o.part ?? .25) * .5, tied = ['ponytail', 'pigtails', 'braids', 'bun'].includes(o.style), two = o.style === 'pigtails' || o.style === 'braids', y0 = c.centre.y, ear = h * .42
  const ties = !tied ? [] : two ? [1, -1].map(s => root(new V3(s * .86, o.tie ?? -.3, -.22).normalize()).add(new V3(s * h * .035, 0, 0))) : [root(new V3(0, o.tie ?? (o.style === 'bun' ? 1.5 : .42), -.8).normalize()).add(new V3(0, h * .02, -h * .045))]
  const facing = o.fringe ?? (tied || ['spiky', 'mohawk', 'afro', 'balding'].includes(o.style) ? 'none' : 'side'), brow = c.brow ?? y0

  // ---- guides
  const dirs = [], G = 520; for (let i = 0; i < G * 2.4; i++) { const y = 1 - 2 * (i + .5) / (G * 2.4), a = i * 2.39996, q = Math.sqrt(1 - y * y), d = new V3(Math.cos(a) * q, y, Math.sin(a) * q); if (scalp(d.x, d.y, d.z, o) > -.03) dirs.push(d) }
  const path = d => {
    const a = root(d), side = d.x > part || Math.abs(d.x - part) < .02 && r() > .5 ? 1 : -1, front = smooth(.25, .75, d.z), top = smooth(.2, .8, d.y), pts = [a.clone()], N = d.clone(); let p = a.clone(), dir = new V3(), len = L * mix(.88, 1.06, r()), tie = null, layer = vol * mix(.35, 1, r()) * mix(.6, 1.15, top)
    if (tied) { tie = two ? ties[d.x > 0 ? 0 : 1] : ties[0]; dir.copy(tie).sub(a).normalize() }
    else if (['spiky', 'mohawk', 'afro', 'wild'].includes(o.style)) dir.copy(d).add(new V3((r() - .5) * .5, o.style === 'afro' ? 0 : .35, o.style === 'spiky' ? -.15 + .5 * front : (r() - .5) * .5)).normalize()
    else dir.set(side * mix(.5, 1.25, top), -.35, facing === 'none' ? -1.2 * front - .3 * top : facing === 'straight' ? mix(-.5, 1.6, front) : mix(-.45, .55, front)).normalize()
    if (!tied && grav > 0 && d.z < 0 && !['spiky', 'mohawk', 'afro', 'wild'].includes(o.style)) { const b = smooth(-.05, -.5, d.z); dir.x = dir.x * (1 - b * .94) - d.x * .12 * b * (1 - top); len = Math.max(len * .4, len - Math.min(h * .62, L * .42) * b * (1 - smooth(-.6, .75, d.y))); dir.z -= .7 * b * top; dir.y -= .5 * b; dir.normalize() } // behind the crown hair falls straight down, closes over the nape, and ends in one line
    const fringe = !tied && facing !== 'none' && front > .35 && d.y > .1; if (fringe) len = facing === 'straight' ? 9 : len
    if (tie) { // smooth over the head to the tie
      const D = a.distanceTo(tie), m = 9; for (let i = 1; i <= m; i++) { const u = i / m, q = a.clone().lerp(tie, u); for (let k = 0; k < 3; k++) { const e = sd(q); const w = mix(h * .012, layer + h * .014, Math.sin(u * Math.PI)) - e; if (w > 0) q.addScaledVector(grad(q), w) } pts.push(q) } return { pts, tie, side: two ? (d.x > 0 ? 1 : -1) : 0, D }
    }
    const steps = n, up = new V3(0, 1, 0), way = new V3()
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, st = Math.min(len, 2.6 * h) / steps
      way.set(0, -1, 0); const k = grav > 0 ? .1 + .28 * grav * u : 0; dir.addScaledVector(way, k); if (grav < 0) dir.addScaledVector(up, -.03 * grav)
      if (c.shoulder && p.y < c.shoulder + h * .16 && p.z > -h * .3) dir.z -= d.z > .3 && Math.abs(p.x) > h * .2 && facing === 'side' && front > .5 ? -.05 : .3 // long hair falls behind the shoulders
      const g = grad(p), e = sd(p); if (e < layer * 1.6) dir.addScaledVector(g, -dir.dot(g) * (grav > 0 ? .85 : .1)); dir.normalize(); p = p.clone().addScaledVector(dir, st)
      const want = mix(h * .008, layer, smooth(0, .3, u)), q = sd(p); if (q < want) p.addScaledVector(grad(p), want - q); if (o.style !== 'afro' && grav > 0 && q > want && p.y > c.centre.y - h * .42) p.addScaledVector(grad(p), -(q - want) * .8) // hugs the head until it hangs free
      if (fringe && p.y < (facing === 'straight' ? brow : brow - h * .02) && p.z > c.centre.z + h * .2 && Math.abs(p.x - c.centre.x) < h * .3) { if (facing === 'straight') { pts.push(p); break } dir.x += side * .5; dir.y *= .4 }
      if (facing !== 'straight' && p.z > c.centre.z - h * .05) { const keep = h * mix(.41, .22, smooth(y0 - h * .36, y0 - h * .66, p.y)) * smooth(brow + h * .12, brow - h * .06, p.y), s2 = Math.abs(p.x) > h * .03 ? Math.sign(p.x) : side; if (Math.abs(p.x) < keep) { p.x = s2 * mix(Math.abs(p.x), keep, .7); dir.x = Math.max(0, dir.x * s2) * s2; const e2 = sd(p); if (e2 < want) p.addScaledVector(grad(p), want - e2) } if (p.y < brow && p.y > y0 - h * .75) p.z = Math.min(p.z, mix(p.z, c.centre.z + h * .16, .85 * smooth(brow, brow - h * .3, p.y))) } // hair frames the face, and never crosses it, from the side either
      if (o.cut && p.y < o.cut) { pts.push(p); break }
      pts.push(p)
    }
    for (let k = 0; k < 3; k++) for (let i = 2; i < pts.length - 1; i++) { const q = pts[i - 1].clone().add(pts[i + 1]).multiplyScalar(.25).addScaledVector(pts[i], .5), e = sd(q); if (e < h * .01) q.addScaledVector(grad(q), h * .01 - e); pts[i] = q } // no kinks
    return { pts, side }
  }
  const guides = dirs.filter(d => !under(root(d))).map(d => ({ d, ...path(d) }))
  // Hair gathers into locks: tapered, slightly flattened bundles. Each has a solid core, so the head never shows through.
  const loose = !['crop', 'afro'].includes(o.style) && clump > .15, every = Math.max(1, Math.round(guides.length / (o.locks ?? (c.solid ? 64 : curl ? 150 : 120)))), locks = loose && !tied ? guides.filter((_, i) => i % every === 0) : guides
  const wide = h * (curl ? .046 : o.style === 'spiky' || o.style === 'wild' || o.style === 'mohawk' ? .062 : .074) * (o.lockSize ?? 1) * (c.solid ? 1.32 : 1), flat = curl ? .8 : c.solid ? .62 : .46
  const swirl = (g, v) => { const amp = curl * h * .036 * smooth(.02, .3, v), f = v * L / h * (o.tight ?? (o.style === 'afro' ? 26 : 13)) + g.d.x * 40 + g.d.y * 30; return new V3(Math.cos(f) * amp, Math.sin(f * .5) * amp * .5, Math.sin(f) * amp) }
  const girth = v => (.35 + .65 * smooth(0, .3, v)) * (1 - smooth(.5, 1.02, v) ** 1.5)

  // ---- tails, plaits and buns after the tie
  const bones = c.bones, chain = s => ['1', '2', '3'].map(i => (two ? 'hair' + (s > 0 ? 'L' : 'R') : 'hair') + i).filter(b => b in bones), curveOf = s => { const t = two ? ties[s > 0 ? 0 : 1] : ties[0]; return t && tail(o, t, s, L, h, sd, grad) }
  const tails = tied ? (two ? { 1: curveOf(1), '-1': curveOf(-1) } : { 0: curveOf(0) }) : null

  if (c.solid) return { geo: mould({ o, c, h, guides, locks, loose, tied, two, tails, ties, at: along, swirl, girth, wide, curl, root, under, L }), ties, guides: guides.length, strands: 0 }

  // ---- strands
  const total = Math.round((o.strands ?? thousands) * 1000 * (c.detail ?? 1)), P = [], Nn = [], C = [], SI = [], SW = [], I = [], base = new Color(o.color ?? '#4a2f20'), tipC = new Color(o.tip ?? o.color ?? '#4a2f20'), streak = new Color(o.streak ?? o.color ?? '#4a2f20'), col = new Color(), thin = (o.thick ?? 1) * h * .0042 / Math.sqrt(c.detail ?? 1), seg = tied ? 30 : 22
  const near = d => { let b = null, m = 9; for (const g of locks) { const e = g.d.distanceToSquared(d); if (e < m) { m = e; b = g } } return b }, at = along
  if (loose && !tied) for (const g of locks) { // the cores
    if (g.pts.length < 3) continue; const n1 = 30, m = 9, b0 = P.length / 3, tone = (c.solid ? 1 : .58) * mix(.85, 1.15, r()), K = [...Array(n1 + 1)].map((_, i) => { const v = i / n1; return at(g.pts, v).add(curl ? swirl(g, v) : new V3()) })
    for (let i = 0; i <= n1; i++) { const v = i / n1, p = K[i], t = K[Math.min(n1, i + 1)].clone().sub(K[Math.max(0, i - 1)]).normalize(), out = p.clone().sub(c.centre).normalize(), e1 = new V3().crossVectors(t, out).normalize(), e2 = new V3().crossVectors(e1, t), q = wide * .92 * girth(v); col.copy(base).lerp(tipC, smooth(.35, 1, v)).multiplyScalar(tone * mix(.7, 1.05, smooth(0, .4, v)))
      const low = 'chest' in bones && !c.free ? .5 * smooth(c.centre.y - h * .55, c.centre.y - h * 1.6, p.y) : 0
      for (let j = 0; j < m; j++) { const a = j / m * 6.28319, x = Math.cos(a), y = Math.sin(a) * flat, nn = e1.clone().multiplyScalar(Math.cos(a) * flat).addScaledVector(e2, Math.sin(a)).normalize(); P.push(p.x + (e1.x * x + e2.x * y) * q, p.y + (e1.y * x + e2.y * y) * q, p.z + (e1.z * x + e2.z * y) * q); Nn.push(nn.x, nn.y, nn.z); C.push(col.r, col.g, col.b); SI.push(bones.head, bones.chest ?? bones.head, 0, 0); SW.push(1 - low, low, 0, 0); if (i) { const k = (j + 1) % m, A = b0 + (i - 1) * m; I.push(A + j, A + k, A + m + j, A + k, A + m + k, A + m + j) } } }
  }
  let made = 0; const knot = ties[0]?.clone().add(new V3(0, h * .185 * (o.fat ?? 1) * .7, 0))
  for (let tries = 0; !(c.solid && loose && !tied) && made < total && tries < total * 5; tries++) {
    const y = r() * 2 - 1, a = r() * 6.28319, q = Math.sqrt(1 - y * y), d = new V3(Math.cos(a) * q, y, Math.sin(a) * q), s = scalp(d.x, d.y, d.z, o); if (s < -.02 + r() * .05 || under(root(d))) continue
    const g = near(d); if (!g || g.pts.length < 2) continue; made++
    const start = root(d), off = start.clone().sub(g.pts[0]), stray = r() < .02 ? 1.6 : 1, tone = mix(.78, 1.2, r()) * (.9 + .2 * noise(g.d.x * 9, g.d.y * 9 + g.d.z * 5)), ph = r() * 6.28, cut = mix(.86, 1, r()), wig = h * .006 * stray, lay = r(), pts = [], bone = [], streaky = r() < (o.streak ? .3 : 0)
    const T = tails?.[g.side ?? 0], lock = Math.floor(r() * 3), own = Math.sqrt(r()), spin = r() * 6.283
    for (let i = 0; i <= seg; i++) {
      const u = i / seg; let p, w = null
      if (T) { const k = .36; if (u < k) { const v = u / k; p = at(g.pts, v).addScaledVector(off, 1 - smooth(.2, 1, v)); w = null } else { const v = (u - k) / (1 - k) * cut, z = T.at(v, lock, own, spin); p = z.p; w = z.w; if (v < .12) p.lerp(g.tie, 1 - v / .12) } }
      else {
        const v = u * cut; p = at(g.pts, v)
        if (loose) { const k = smooth(0, .42, v), t = at(g.pts, v + .04).sub(at(g.pts, v - .04)).normalize(), out = p.clone().sub(c.centre).normalize(), e1 = new V3().crossVectors(t, out).normalize(), e2 = new V3().crossVectors(e1, t), q = girth(v) * wide * (stray > 1 ? stray : 1 + .07 * own); p.addScaledVector(off, 1 - k).addScaledVector(e1, Math.cos(spin) * q * k).addScaledVector(e2, Math.sin(spin) * q * flat * k) }
        else p.addScaledVector(off, mix(1, 1 - clump, smooth(0, .8, v)) * (stray > 1 ? 1.2 : 1))
        if (curl) p.add(swirl(g, v)).add(new V3(Math.cos(ph) * .1, 0, Math.sin(ph) * .1).multiplyScalar(curl * h * .036 * v))
        if (p.y < c.centre.y - h * .55) w = 'hang'
      }
      p.x += wig * Math.sin(u * 9 + ph) * u; p.z += wig * Math.cos(u * 7 + ph * 2) * u; p.y += wig * .4 * Math.sin(u * 11 + ph); pts.push(p); bone.push(w)
    }
    const b0 = P.length / 3, t = new V3(), e1 = new V3(), e2 = new V3(), out = new V3()
    for (let i = 0; i <= seg; i++) {
      t.copy(pts[Math.min(seg, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); out.copy(pts[i]).sub(T && o.style === 'bun' && i / seg > .4 ? knot : c.centre).normalize(); e1.crossVectors(t, out).normalize(); e2.crossVectors(e1, t); if (e2.dot(out) < 0) { e1.negate(); e2.negate() }
      const u = i / seg, w = thin * (1 - .7 * smooth(.7, 1, u)) * (o.style === 'spiky' ? 1.2 : 1); col.copy(streaky ? streak : base).lerp(tipC, smooth(.35, 1, u)).multiplyScalar(tone * mix(.62, 1.08, smooth(0, .35, u)) * (T && o.style === 'bun' && u > .4 ? .82 + .3 * Math.abs(Math.sin(u * 14 + lock * 2.1)) : 1))
      for (let j = 0; j < 3; j++) { const an = j * 2.0944 + .5236, nx = Math.cos(an), ny = Math.sin(an); P.push(pts[i].x + (e1.x * nx + e2.x * ny) * w, pts[i].y + (e1.y * nx + e2.y * ny) * w, pts[i].z + (e1.z * nx + e2.z * ny) * w); const m = .55; Nn.push(e2.x * m + (e1.x * nx + e2.x * ny) * (1 - m), e2.y * m + (e1.y * nx + e2.y * ny) * (1 - m), e2.z * m + (e1.z * nx + e2.z * ny) * (1 - m)); C.push(col.r, col.g, col.b)
        const list = bone[i] && bone[i] !== 'hang' ? bone[i] : bone[i] === 'hang' && 'chest' in bones && !c.free ? [['head', 1 - .5 * smooth(c.centre.y - h * .55, c.centre.y - h * 1.6, pts[i].y)], ['chest', .5 * smooth(c.centre.y - h * .55, c.centre.y - h * 1.6, pts[i].y)]] : [['head', 1]]
        for (let q2 = 0; q2 < 4; q2++) { const [nm, v] = list[q2] ?? ['head', 0]; SI.push(bones[nm] ?? bones.head); SW.push(v) } }
      if (i) for (let j = 0; j < 3; j++) { const a0 = b0 + (i - 1) * 3 + j, a1 = b0 + (i - 1) * 3 + (j + 1) % 3; I.push(a0, a1, a0 + 3, a1, a1 + 3, a0 + 3) }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); geo.setIndex(I)
  return { geo, ties, guides: guides.length, strands: made }
}

/** A tail that hangs from a tie: loose, plaited or wound into a bun. */
function tail(o, tie, s, L, h, sd, grad) {
  const pts = [tie.clone()], m = 18, plait = o.style === 'braids', bun = o.style === 'bun', fat = (o.fat ?? 1) * h * (plait ? .062 : .1)
  let p = tie.clone(); const dir = s ? new V3(s * .75, -.05, .1) : new V3(0, .35, -1); dir.normalize()
  if (!bun) for (let i = 1; i <= m; i++) { dir.y -= .5; dir.normalize(); p = p.clone().addScaledVector(dir, L / m); const e = sd(p), w = fat * .75 - e; if (w > 0) p.addScaledVector(grad(p), w); pts.push(p) }
  const c = bun ? null : new THREE.CatmullRomCurve3(pts), names = (s ? ['hair' + (s > 0 ? 'L' : 'R')] : ['hair']).flatMap(x => [x + '1', x + '2', x + '3'])
  return {
    pts, at(v, lock, own, spin) {
      if (bun) { const R = h * .185 * (o.fat ?? 1), a = v * 8 + spin, e = mix(-.75, 1.35, clamp(v * .72 + lock * .13)), q = R * mix(.8, 1.02, own); return { p: tie.clone().add(new V3(Math.cos(a) * Math.cos(e) * q, Math.sin(e) * q * .92 + R * .7, Math.sin(a) * Math.cos(e) * q)), w: null } } // wound round and round, high enough to be seen from the front
      const q = c.getPoint(clamp(v)), t = c.getTangent(clamp(v)), x = new V3().crossVectors(t, new V3(0, 0, 1)).normalize(), z = new V3().crossVectors(x, t).normalize(), end = 1 - .75 * smooth(.86, 1, v)
      if (plait) { const f = v * L / h * 13 + lock * 2.0944, k = fat * mix(1.05, .7, v) * (v > .9 ? 1.25 * (1 - smooth(.94, 1, v) * .6) : 1), loose = smooth(.88, .92, v); q.addScaledVector(x, (Math.sin(f) * .62 * (1 - loose) + Math.cos(spin) * own * mix(.52, .7, loose)) * k).addScaledVector(z, (Math.sin(2 * f) * .34 * (1 - loose) + Math.sin(spin) * own * mix(.44, .7, loose)) * k) }
      else { const k = fat * (.35 + .75 * Math.sin(Math.PI * Math.min(1, v * 1.15 + .08))) * end; q.addScaledVector(x, Math.cos(spin) * own * k + Math.sin(v * 5 + lock) * h * .012).addScaledVector(z, Math.sin(spin) * own * k) }
      const g = v * 3, i = Math.min(2, Math.floor(g)), f = smooth(.55, 1, g - i), w = i < 2 && f ? [[names[i], 1 - f], [names[i + 1], f]] : [[names[i], 1]]; return { p: q, w }
    },
  }
}
/** Where the bones of a tail go, so plaits and ponytails can swing. */
export function hairBones(o, c) {
  if (!['ponytail', 'pigtails', 'braids'].includes(o.style)) return {}
  const two = o.style !== 'ponytail', h = c.size, L = (o.length ?? STYLES[o.style][0]) * h, solid = [...c.skin, ...c.body], sd = p => field(solid, p.x, p.y, p.z), grad = p => { const e = h * .012, f = (a, b, d) => field(solid, p.x + a, p.y + b, p.z + d); return new V3(f(e, 0, 0) - f(-e, 0, 0), f(0, e, 0) - f(0, -e, 0), f(0, 0, e) - f(0, 0, -e)).normalize() }
  const d = (two ? new V3(.86, o.tie ?? -.3, -.22) : new V3(0, o.tie ?? .42, -.8)).normalize(), p = c.centre.clone().addScaledVector(d, h * 1.1); for (let i = 0; i < 24; i++) { const q = field(c.skin, p.x, p.y, p.z); if (q < h * .002) break; p.addScaledVector(d, -q * .9) }
  p.add(two ? new V3(h * .035, 0, 0) : new V3(0, h * .02, -h * .045)); const t = tail(o, p, two ? 1 : 0, L, h, sd, grad).pts, name = two ? 'hairL' : 'hair', out = {}
  for (let i = 0; i < 3; i++) out[name + (i + 1)] = { parent: i ? name + i : 'head', at: t[Math.round(i * 6)].toArray(), trail: .9, sway: .8 }
  return out
}
/** Beards and moustaches: short strands that follow the jaw and leave the lips free. */
export function beard(o, c) {
  const [len, long, on] = { short: [.08, .1, 1], full: [.17, .3, 1], long: [.3, .95, 1], moustache: [.13, .13, 0] }[o.style] ?? [.17, .3, 1], h = c.size, r = rng(5), M = c.mouth, P = [], N = [], C = [], SI = [], SW = [], I = [], base = new Color(o.color), tip = new Color(o.tip ?? o.color), col = new Color(), seg = 7, sd = p => field(c.skin, p.x, p.y, p.z), grad = p => { const e = h * .012, f = (a, b, d) => field(c.skin, p.x + a, p.y + b, p.z + d); return new V3(f(e, 0, 0) - f(-e, 0, 0), f(0, e, 0) - f(0, -e, 0), f(0, 0, e) - f(0, 0, -e)).normalize() }
  const lumps = [], total = c.solid ? 120 : Math.round(3600 * (o.strands ?? 1) * (c.detail ?? 1)); let made = 0
  const lipHairs = Math.round(total * .2) // the moustache is thick and joined in the middle
  for (let t = 0; made < total + lipHairs && t < total * 14; t++) {
    const first = made < lipHairs, d = first ? new V3(0, 0, -1) : new V3((r() - .5) * 1.7, -r() * 1.25 + .12, r() * 1.2 - .15).normalize(), p = first ? new V3((r() + r() - 1) * h * .185, M.y + h * mix(.066, .125, r()), c.centre.z + h * 1.2) : c.centre.clone().addScaledVector(d, h * 1.2); if (first) d.z = 1; for (let i = 0; i < 22; i++) { const q = sd(p); if (q < h * .003) break; p.addScaledVector(d, -q * .9) }
    const x = Math.abs(p.x) / h, y = (p.y - c.chin) / h, my = (M.y - c.chin) / h, lip = Math.hypot(x / .165, (y - my + .016) / .06), mo = first && y < my + .125 - x * .12
    const side = !first && on && y < mix(.2, .47, smooth(.18, .33, x)) + (r() - .5) * .03 && (x > .2 || y < my - .03 || x > .15 && y < my + .05) && lip > 1 && p.z > -h * .06; if (!(mo || side)) continue
    made++; const L = h * (mo ? Math.min(len, .15) * mix(.42, 1, smooth(.01, .13, x)) : 1) * mix(mo ? 1 : len, long, side ? smooth(my + .05, -.02, y) * smooth(.36, .1, x) : 0) * mix(.75, 1.1, r()), cellAt = v => Math.floor(v / (h * .05)), key = cellAt(p.x) * 12.9 + cellAt(p.y) * 78.2 + cellAt(p.z) * 37.7, luck = f => noise(key * f + 3.1, 7.7), heart = new V3(...[p.x, p.y, p.z].map((v, i) => (cellAt(v) + .3 + .4 * luck(1.3 + i)) * h * .05)).sub(p), dir = mo ? new V3(clamp(p.x / (h * .04), -1, 1) * .95 + (r() - .5) * .3, -.3, .2).normalize() : new V3(p.x / h * .5, -.8, .35).normalize(), lift = h * mix(.012, .05, r()), light = (base.r + base.g + base.b) / 3, tone = mix(mix(.75, .92, light), mix(1.2, 1.08, light), r() * .5 + luck(2.1) * .5) * (mo ? 1 + .22 * light : 1), pts = [p.clone()]; let q = p.clone(); const ph = luck(.7) * 9 + r() * .8, bow = h * (o.curl ?? .011)
    for (let i = 1; i <= seg; i++) { const g = grad(q), e = sd(q); if (e < lift) dir.addScaledVector(g, .25 - dir.dot(g) * .6); dir.y += mo ? (i > 3 ? .42 : -.12) : -.12; dir.normalize(); q = q.clone().addScaledVector(dir, L / seg); q.addScaledVector(heart, (mo ? .3 : .75) / seg); q.x += Math.sin(i * 1.15 + ph) * bow * (side ? 1 : .3); q.z += Math.cos(i * 1.15 + ph) * bow * (side ? .7 : .2); q.x *= 1 - .035 * smooth(0, 1, i / seg) * (side ? 1 : 0); const w = lift * smooth(0, .4, i / seg) - sd(q); if (w > 0) q.addScaledVector(grad(q), w); pts.push(q) }
    if (c.solid) { const k = mix(.93, 1.07, r()); for (let i = 1; i <= seg; i++) lumps.push({ shape: 'limb', from: pts[i - 1].toArray(), to: pts[i].toArray(), r0: h * mix(.034, .012, (i - 1) / seg), r1: h * mix(.034, .012, i / seg), bone: 'head', color: '#' + base.clone().lerp(tip, i / seg).multiplyScalar(k).getHexString(), blend: h * .014 }); continue }
    const b0 = P.length / 3, tn = new V3(), e1 = new V3(), e2 = new V3(), out = new V3()
    for (let i = 0; i <= seg; i++) { tn.copy(pts[Math.min(seg, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); out.copy(pts[i]).sub(c.centre).normalize(); e1.crossVectors(tn, out).normalize(); e2.crossVectors(e1, tn); const u = i / seg, w = h * .0042 * (1 - .75 * u); col.copy(base).lerp(tip, u).multiplyScalar(tone * mix(mix(.7, .88, light), 1.05, u))
      for (let j = 0; j < 3; j++) { const a = j * 2.0944 + .5, nx = Math.cos(a), ny = Math.sin(a); P.push(pts[i].x + (e1.x * nx + e2.x * ny) * w, pts[i].y + (e1.y * nx + e2.y * ny) * w, pts[i].z + (e1.z * nx + e2.z * ny) * w); N.push(e2.x * .6 + e1.x * nx * .4, e2.y * .6 + e1.y * nx * .4 + (mo ? .75 : .4), e2.z * .6 + e1.z * nx * .4 + .25); C.push(col.r, col.g, col.b); SI.push(c.bones.head, 0, 0, 0); SW.push(1, 0, 0, 0) }
      if (i) for (let j = 0; j < 3; j++) { const a0 = b0 + (i - 1) * 3 + j, a1 = b0 + (i - 1) * 3 + (j + 1) % 3; I.push(a0, a1, a0 + 3, a1, a1 + 3, a0 + 3) } }
  }
  if (c.solid) return { geo: sculptGeometry(lumps, { detail: 1.1, bones: c.bones }).geo, per: 0 }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); geo.setIndex(I); return { geo, per: (seg + 1) * 3 }
}
/** Loose tufts of long hair, such as the cheeks of a fox: [{ from, to, r, n, color, back }]. `back` is the color that the hair grows out of. */
export function wisps(list, c) {
  const P = [], N = [], C = [], SI = [], SW = [], I = [], r = rng(23), seg = 6, h = c.size, col = new Color()
  for (const t of list) {
    const F = new V3(...t.from), T = new V3(...t.to), way = T.clone().sub(F), L = way.length(), D = way.clone().normalize(), e1 = new V3(0, 0, 1).cross(D).normalize(), e2 = new V3().crossVectors(D, e1), base = new Color(t.color), root = new Color(t.back ?? t.color)
    for (let i = 0, n = Math.round((t.n ?? 90) * (c.detail ?? 1)); i < n; i++) {
      const u0 = r() * .72, a = r() * 6.28319, q = t.r * (1 - u0 * .8), off = e1.clone().multiplyScalar(Math.cos(a) * q).addScaledVector(e2, Math.sin(a) * q), A = F.clone().addScaledVector(way, u0).add(off), behind = smooth(.7, -.75, Math.cos(a) * e1.z + Math.sin(a) * e2.z), end = F.clone().addScaledVector(D, L * mix(.6, 1.12, r()) * mix(.72, 1, behind)).addScaledVector(off, .3 + .45 * r()).add(new V3(0, -L * mix(.12, .34, r()), -L * .16 * r())), own = Math.floor(a / 6.28319 * 5 + u0 * 2.2) % 5 * 1.25664 + .6, lock = F.clone().addScaledVector(D, L * (1 + .16 * Math.sin(own * 3))).addScaledVector(e1, Math.cos(own) * t.r * .62).addScaledVector(e2, Math.sin(own) * t.r * .62).add(new V3(0, -L * .3, -L * .1)), mid = A.clone().lerp(end, .5).addScaledVector(off, .3).addScaledVector(D, L * .1).add(new V3(0, L * .2, 0)), w = h * .0062 * mix(.7, 1.2, r()), dark = mix(.66, .9, r()), from = clamp(behind * 1.25 - .15 + (r() - .5) * .6), // short in front, where they leave the coat, and mixed with its color behind
        whole = behind > .55 && r() < .5 * behind, b0 = P.length / 3, pts = []
      end.lerp(lock, mix(.35, .7, r())) // hairs gather into a few soft points
      for (let j = 0; j <= seg; j++) { const s = j / seg; pts.push(A.clone().multiplyScalar((1 - s) ** 2).addScaledVector(mid, 2 * s * (1 - s)).addScaledVector(end, s * s)) }
      for (let j = 0; j <= seg; j++) { const s = j / seg, tn = pts[Math.min(seg, j + 1)].clone().sub(pts[Math.max(0, j - 1)]).normalize(), out = off.clone().normalize(), x = new V3().crossVectors(tn, out).normalize(), y = new V3().crossVectors(x, tn), W = w * (1 - .88 * s ** 1.4); col.copy(whole ? root : base).lerp(root, from * (1 - s) ** .8).multiplyScalar(dark * mix(.9, 1.04, s))
        for (let k = 0; k < 3; k++) { const f = k * 2.0944 + .5, nx = Math.cos(f), ny = Math.sin(f), g = x.clone().multiplyScalar(nx).addScaledVector(y, ny), p = pts[j]; P.push(p.x + g.x * W, p.y + g.y * W, p.z + g.z * W); N.push(out.x * .6 + g.x * .4, out.y * .6 + g.y * .4 + .35, out.z * .6 + g.z * .4 + .3); C.push(col.r, col.g, col.b); SI.push(c.bones[t.bone ?? 'head'], 0, 0, 0); SW.push(1, 0, 0, 0) }
        if (j) for (let k = 0; k < 3; k++) { const a0 = b0 + (j - 1) * 3 + k, a1 = b0 + (j - 1) * 3 + (k + 1) % 3; I.push(a0, a1, a0 + 3, a1, a1 + 3, a0 + 3) } }
    }
  }
  const geo = new THREE.BufferGeometry(); for (const [n, a] of [['position', P], ['normal', N], ['color', C]]) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, 3)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); geo.setIndex(I); return { geo }
}
