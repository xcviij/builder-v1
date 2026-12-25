// Characters: one skeleton, sculpted skin, a living face, and acting that is a pure function of time.
import * as THREE from './three.module.js'
import { mat, sculptGeometry, sdf, prepare, clamp, mix, smooth, noise, rng, look } from './kit.js'

const { Vector3: V3, Quaternion: Q, Matrix4: M4, Color } = THREE, rad = Math.PI / 180
const PARENT = { hips: null, chest: 'hips', neck: 'chest', head: 'neck', jaw: 'head', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR', earL: 'head', earR: 'head' }
const RATE = 60

//          brow up, tilt, upper lid, lower lid, smile, open, wide, head down, ears down, energy
const MOODS = {
  neutral: [0, 0, .12, 0, .12, 0, 1, 0, 0, .5], happy: [.35, -.1, .08, .3, .85, .12, 1.15, -4, 0, 1], joy: [.6, -.1, .05, .5, 1, .55, 1.2, -8, 0, 1.6],
  sad: [.25, -.75, .34, .05, -.75, 0, .85, 14, .8, .2], angry: [-.6, .9, .3, .25, -.55, .05, 1, 6, .7, .8], afraid: [.8, -.6, -.12, 0, -.45, .22, .9, -3, .9, 1.2],
  surprised: [1, -.1, -.2, 0, .05, .5, .65, -6, -.2, .7], tired: [-.1, -.25, .55, .12, -.12, 0, .9, 12, .5, .15], determined: [-.4, .5, .22, .15, .1, 0, 1, 2, -.1, .7],
  curious: [.5, .1, .02, 0, .2, .06, .85, 2, -.3, .6], love: [.35, -.3, .25, .4, .75, 0, 1, 3, .1, .8], proud: [.2, .1, .3, .2, .55, 0, 1, -9, 0, .6],
}
MOODS.scared = MOODS.afraid; MOODS.excited = MOODS.joy; MOODS.sleepy = MOODS.tired; MOODS.worried = MOODS.afraid.map((v, i) => i === 5 ? 0 : v * .6)
export const moods = Object.keys(MOODS)

const eyeMaterial = e => {
  const u = { uGaze: { value: new V3(0, 0, 1) }, uTop: { value: 1 }, uLow: { value: -1 }, uTilt: { value: 0 }, uIris: { value: new Color(e.iris ?? '#6b4423') }, uWhite: { value: new Color(e.white ?? '#fbf7f0') }, uLid: { value: new Color(e.lid ?? '#e8b48f') }, uR: { value: e.kind === 'dot' ? 1.62 : (e.irisSize ?? .62) }, uP: { value: e.kind === 'dot' ? 3 : (e.pupil ?? .5) }, uSlit: { value: e.slit ? 2.6 : 1 } }
  const m = new THREE.MeshStandardMaterial({ color: '#fff', roughness: .1 })
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;uniform float uTop,uLow,uTilt;').replace('#include <begin_vertex>', `#include <begin_vertex>
vE=normalize(position);float ln=vE.y+uTilt*vE.x;if(ln>uTop-.04*vE.x*vE.x||ln<uLow)transformed*=1.05;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;uniform vec3 uGaze,uIris,uWhite,uLid;uniform float uTop,uLow,uTilt,uR,uP,uSlit;float lidOn;')
      .replace('#include <color_fragment>', `vec3 e=normalize(vE);vec3 rx=normalize(cross(vec3(0,1,0),uGaze)),ry=cross(uGaze,rx);float a=acos(clamp(dot(e,uGaze),-1.,1.));vec2 q=vec2(dot(e,rx),dot(e,ry));
float aa=fwidth(a)+.012;float st=.5+.5*sin(atan(q.y,q.x)*23.+sin(atan(q.y,q.x)*7.)*2.);
vec3 iris=uIris*mix(.62,1.5,smoothstep(.25,1.,a/uR))*(.88+.2*st);iris=mix(iris*1.5+.05,iris,smoothstep(-.35,.25,q.y));iris*=mix(1.,.35,smoothstep(.8,1.,a/uR));
vec3 c=mix(iris,uWhite,smoothstep(uR-aa,uR+aa,a));float pa=length(vec2(q.x*uSlit,q.y));c=mix(vec3(.012,.01,.016),c,smoothstep(uR*uP-aa,uR*uP+aa,pa>.99?a:pa+max(0.,a-1.5)));
float ln=e.y+uTilt*e.x,top=uTop-.04*e.x*e.x,w=fwidth(ln)+.01;c*=mix(.55,1.,smoothstep(0.,.35,top-ln));
float hl=smoothstep(.17,.13,distance(e,normalize(vec3(-.36,.46,.82))))+.55*smoothstep(.09,.06,distance(e,normalize(vec3(.3,-.3,.9))));
float up=smoothstep(top-w,top+w,ln),lo=smoothstep(uLow+w,uLow-w,ln);lidOn=max(up,lo);
c=mix(c+hl*(1.-lidOn),uLid*mix(up>lo?.32:.8,1.,smoothstep(0.,.09,max(ln-top,uLow-ln))),lidOn);diffuseColor.rgb=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.7,lidOn);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=hl*(1.-lidOn)*.9+c*(1.-lidOn)*.12;')
  }
  m.userData.u = u
  return m
}

/** Reads and completes the description Claude writes. */
export function character(d) {
  if (!d?.joints || !d?.pieces?.length || !d?.face) throw Error('k.character needs joints, pieces and face')
  const J = { ...d.joints }, kind = d.kind ?? 'biped', extra = { ...d.loose }
  for (const n of Object.keys(J)) if (/L$/.test(n) && !J[n.replace(/L$/, 'R')]) J[n.replace(/L$/, 'R')] = [-J[n][0], J[n][1], J[n][2]]
  for (const n of ['hips', 'chest', 'neck', 'head']) if (!J[n]) throw Error(`joints.${n} is missing`)
  if (kind !== 'floater') for (const n of ['legL', 'shinL', 'footL']) if (!J[n]) throw Error(`joints.${n} is missing (use kind "floater" for a character without legs)`)
  for (const [n, e] of Object.entries({ ...d.loose })) { const r = n.replace(/L(\d*)$/, 'R$1'); if (r !== n && !extra[r]) (d.loose[r] = extra[r] = { ...e, parent: e.parent.replace(/L(\d*)$/, 'R$1'), at: [-e.at[0], e.at[1], e.at[2]] }) }
  const tail = d.tail ?? []; tail.forEach((p, i) => { J['tail' + (i + 1)] = p; extra['tail' + (i + 1)] = { parent: i ? 'tail' + i : 'hips' } })
  for (const [n, e] of Object.entries(d.loose ?? {})) J[n] = e.at
  for (const [n, p] of Object.entries(J)) if (!(p?.length === 3 && p.every(Number.isFinite))) throw Error(`joint ${n} needs [x, y, z]`)
  return { ...d, kind, joints: J, extra, tail }
}

export class Actor {
  constructor(name, def, seed = 1) {
    this.name = name; this.def = def; this.seed = seed; this.root = new THREE.Group(); this.kind = def.kind
    const J = def.joints, names = [], add = n => { if (names.includes(n)) return; const p = def.extra[n]?.parent ?? PARENT[n]; if (p === undefined) throw Error(`joint ${n} is not known. Put free parts in "loose" with a parent`); if (p) { if (!J[p]) throw Error(`joint ${n} needs its parent ${p}`); add(p) } names.push(n) }
    Object.keys(J).forEach(add)
    this.bones = {}; this.parent = {}
    names.forEach(n => { const b = this.bones[n] = new THREE.Bone(), p = this.parent[n] = def.extra[n]?.parent ?? PARENT[n]; b.name = n; b.position.set(...J[n]); if (p) { b.position.sub(new V3(...J[p])); this.bones[p].add(b) } else this.root.add(b); b.userData.rest = b.position.clone() })
    this.root.updateMatrixWorld(true)
    const list = names.map(n => this.bones[n]), index = Object.fromEntries(names.map((n, i) => [n, i])), skeleton = new THREE.Skeleton(list)
    this.box = new THREE.Box3(); this.headParts = []
    for (const p of def.pieces) {
      const { geo, parts, paints } = sculptGeometry(p.parts, { blend: p.blend ?? .04, detail: p.detail ?? 1, bones: index })
      const m = new THREE.SkinnedMesh(geo, mat('#ffffff', p.mat ?? 'skin', { ...p, actor: 1, vertexColors: true, paints }))
      m.bind(skeleton, new M4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.root.add(m)
      const fluff = look.toon || look.clay ? 0 : p.fluff ?? { fur: .012, wool: .004 }[p.mat] ?? 0
      const coat = fluff && sculptGeometry(p.parts, { blend: p.blend ?? .04, detail: (p.detail ?? 1) * .5, bones: index }).geo // fur hides a coarser shape, which draws much faster
      if (coat) coat.setAttribute('aFluff', new THREE.BufferAttribute(this.bare(coat.attributes.position, def.face), 1))
      if (coat) for (let i = 1; i <= 5; i++) { const f = new THREE.SkinnedMesh(coat, mat('#ffffff', p.mat, { ...p, actor: 1, vertexColors: true, paints, shell: i / 5, fluff: fluff * this.box.union(geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox)).max.y, bump: 0 })); f.bind(skeleton, new M4()); f.receiveShadow = true; f.frustumCulled = false; this.root.add(f) }
      geo.computeBoundingBox(); this.box.union(geo.boundingBox)
      if (!p.noFace) this.headParts.push(...parts.filter(x => x.op !== 'paint' && ['head', 'jaw', 'neck'].includes(x.bone)))
    }
    this.height = this.box.max.y; this.length = Math.max(this.box.max.z - this.box.min.z, this.box.max.x - this.box.min.x)
    this.leg = J.legL ? Math.max(.05, J.legL[1] - J.footL[1]) : this.height * .4
    this.face(def.face)
    this.events = { walk: [], face: [], look: [], mood: [[-9, 'neutral']], act: [], hold: [], pose: [], breath: [], scale: 1 }; this.at0 = [0, 0, 0]; this.talk = null; this.ground = () => 0
  }

  // ---------------------------------------------------------------- face

  /** Fur grows everywhere except over the eyes and mouth. */
  bare(pos, f) {
    const out = new Float32Array(pos.count).fill(1), near = [], e = f.eyes, m = f.mouth, p = new V3()
    if (e) { const r = [].concat(e.size ?? .05); for (const a of Array.isArray(e.at[0]) ? e.at : [e.at, [-e.at[0], e.at[1], e.at[2]]]) near.push([new V3(...a), Math.max(...r) * 1.05, Math.max(...r) * 1.8]) }
    if (m) for (const u of [-.4, 0, .4]) near.push([new V3(m.at[0] + u * (m.width ?? .1), m.at[1], m.at[2]), (m.width ?? .1) * .5, (m.width ?? .1) * .85])
    for (let i = 0; i < out.length; i++) { p.fromBufferAttribute(pos, i); for (const [c, a, b] of near) out[i] = Math.min(out[i], smooth(a, b, p.distanceTo(c))) }
    return out
  }
  project(x, y, f, eps) {
    const p = f.at.clone().addScaledVector(f.right, x).addScaledVector(f.up, y).addScaledVector(f.dir, f.reach)
    for (let i = 0; i < 16; i++) { const d = sdf(this.headParts, p.x, p.y, p.z); if (d < eps) break; p.addScaledVector(f.dir, -Math.min(d, f.reach) * .92); if (p.clone().sub(f.at).dot(f.dir) < -f.reach * 2) break }
    return p.addScaledVector(f.dir, eps)
  }
  face(f) {
    const head = this.bones.head, H = new V3(...this.def.joints.head), e = f.eyes, put = (m, p) => { m.position.copy(p).sub(H); head.add(m); return m }
    this.eyes = []; this.brows = []
    if (e) {
      const at = [].concat(Array.isArray(e.at[0]) ? e.at : [e.at, [-e.at[0], e.at[1], e.at[2]]]), size = [].concat(e.size ?? .05), s = [size[0], size[1] ?? size[0], size[2] ?? size[0]]
      const frame = { right: new V3(1, 0, 0), up: new V3(0, 1, 0), dir: new V3(0, 0, 1), reach: s[1] * 4 }
      at.forEach((p, i) => {
        const side = p[0] < 0 ? -1 : 1, g = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), eyeMaterial(e)); g.scale.set(...s); g.rotation.y = side * (e.turn ?? 0) * rad; g.userData.side = at.length > 1 ? side : 0; put(g, new V3(...p)); g.castShadow = false; g.receiveShadow = true; this.eyes.push(g)
        if (f.brows !== false) {
          const b = f.brows ?? {}, w = s[0] * (b.width ?? 1.15), th = s[1] * (b.size ?? .2), pts = [-1, -.5, 0, .5, 1].map(u => [u * w, .22 * w * (1 - u * u), 0]), group = new THREE.Group()
          const geo = sculptGeometry(pts.slice(1).map((q, j) => ({ shape: 'limb', from: pts[j], to: q, r0: th * (j ? 1 : .55), r1: th * (j < 3 ? 1 : .5) })), { blend: th, detail: .8 }).geo; geo.deleteAttribute('color')
          group.add(new THREE.Mesh(geo, mat(b.color ?? '#4a3020', b.mat ?? 'plain'))); group.userData = { side, base: null }
          const c = new V3(p[0], p[1] + s[1] * (b.gap ?? 1.35), p[2]), q = this.project(0, 0, { ...frame, at: c, dir: new V3(Math.sin(side * (e.turn ?? 0) * rad), 0, Math.cos((e.turn ?? 0) * rad)) }, th * .35)
          put(group, q); group.rotation.y = side * ((e.turn ?? 0) + 12) * rad; Object.assign(group.userData, { c, H, th, size: s[1], frame: { ...frame, dir: new V3(Math.sin(side * (e.turn ?? 0) * rad), 0, Math.cos((e.turn ?? 0) * rad)) } }); group.children[0].castShadow = false; this.brows.push(group)
        }
      })
    }
    const m = f.mouth
    if (m) {
      const dir = new V3(...(m.dir ?? [0, 0, 1])).normalize(), right = new V3(1, 0, 0), up = new V3().crossVectors(dir, right).normalize(); if (up.y < 0) up.negate()
      this.mouth = { ...m, at: new V3(...m.at), dir, right, up, w: (m.width ?? .1) / 2, reach: Math.max(.04, (m.width ?? .1) * 1.6), H }
      const NU = 26, NV = 9, grid = new THREE.BufferGeometry(), n = (NU + 1) * (NV + 1), idx = []
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, a + 1, b, b, a + 1, b + 1) }
      grid.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); grid.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); grid.setIndex(idx)
      const lip = new THREE.BufferGeometry(), L = (NU + 1) * 2, ln = L * 2, li = []; for (let i = 0; i < L; i++) { const a = i * 2, b = ((i + 1) % L) * 2; li.push(a, a + 1, b, b, a + 1, b + 1) }
      lip.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ln * 3), 3)); lip.setIndex(li)
      const inner = new THREE.Mesh(grid, new THREE.MeshBasicMaterial({ vertexColors: true, side: 2 })), edge = new THREE.Mesh(lip, new THREE.MeshBasicMaterial({ color: m.lip ?? '#6b2f2a', side: 2 }))
      for (const x of [inner, edge]) { x.frustumCulled = false; x.position.copy(H).negate(); head.add(x) } Object.assign(this.mouth, { NU, NV, inner, edge })
    }
  }
  drawMouth(smile, open, wide) {
    const f = this.mouth; if (!f) return
    const { NU, NV, w } = f, W = w * wide, O = Math.max(0, open) * w * 1.25, eps = Math.max(.0015, w * .03), up = [], low = [], P = f.inner.geometry.attributes.position, C = f.inner.geometry.attributes.color, th = w * (f.lipSize ?? .1)
    for (let i = 0; i <= NU; i++) { const u = i / NU * 2 - 1, b = smile * w * .55 * (u * u - .35), r = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 2.4)); up.push([u * W, b + O * .32 * r]); low.push([u * W, b - O * .78 * r]) }
    const tooth = new Color(f.teeth ?? '#fffaf0'), dark = new Color('#3a0d12'), tongue = new Color('#d9696b'), q = new Color(), gap = O / w
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
      const v = j / NV, u = i / NU * 2 - 1, p = this.project(up[i][0], mix(up[i][1], low[i][1], v), f, eps), k = i * (NV + 1) + j
      P.setXYZ(k, p.x, p.y, p.z); q.copy(dark); if (f.teeth !== false && v < .24 && gap > .22 && Math.abs(u) < .86) q.copy(tooth); else if (v > .62 + .25 * u * u) q.copy(tongue); C.setXYZ(k, q.r, q.g, q.b)
    }
    P.needsUpdate = C.needsUpdate = true; f.inner.visible = gap > .03
    const ring = [...up, ...low.reverse()], E = f.edge.geometry.attributes.position, n = ring.length
    ring.forEach(([x, y], i) => { const u = x / (W || 1), t = th * (1 - .55 * u * u), top = i < n / 2 ? 1 : -1, a = this.project(x, y + top * t, f, eps * 2.2), b = this.project(x, y - top * t * .35, f, eps * 2.2); E.setXYZ(i * 2, a.x, a.y, a.z); E.setXYZ(i * 2 + 1, b.x, b.y, b.z) }); E.needsUpdate = true
  }

  // ---------------------------------------------------------------- directions, called by the scene

  t_(t, what) { if (!Number.isFinite(t)) throw Error(`${this.name}.${what}: the first value must be a time in seconds, got ${t}`); return t }
  place(x, z, facing = 0, y = null) { if (![x, z].every(Number.isFinite)) throw Error(`${this.name}.place needs x and z`); this.at0 = [x, z, facing, y]; return this }
  walk(t0, t1, to, o = {}) { this.t_(t0, 'walk'); this.t_(t1, 'walk'); if (!Array.isArray(to)) throw Error(`${this.name}.walk needs [x, z] or a list of them`); this.events.walk.push({ t0, t1: Math.max(t0 + .2, t1), to: Array.isArray(to[0]) ? to : [to], ...o }); return this }
  run(t0, t1, to, o = {}) { return this.walk(t0, t1, to, { ...o, run: true }) }
  fly(t0, t1, to, o = {}) { return this.walk(t0, t1, (Array.isArray(to[0]) ? to : [to]).map(p => p.length > 2 ? [p[0], p[2], p[1]] : p), { ...o, fly: true }) }
  turn(t, target) { this.events.face.push({ t: this.t_(t, 'turn'), target }); return this }
  look(t, target) { this.events.look.push([this.t_(t, 'look'), target]); return this }
  feel(t, mood) { if (!MOODS[mood]) throw Error(`${this.name}.feel: "${mood}" is not one of ${moods.join(', ')}`); this.events.mood.push([this.t_(t, 'feel'), mood]); return this }
  do(t, act, o = {}) { if (!ACTS[act]) throw Error(`${this.name}.do: "${act}" is not one of ${Object.keys(ACTS).join(', ')}`); this.events.act.push({ t: this.t_(t, 'do'), act, for: o.for ?? ACTS[act].time ?? 1.6, hand: 'R', ...o }); return this }
  pose(t, rot, o = {}) { for (const b in rot) if (!this.bones[b]) throw Error(`${this.name}.pose: no bone "${b}"`); this.events.pose.push({ t: this.t_(t, 'pose'), rot, for: o.for ?? 1.5, ease: o.ease ?? .35 }); return this }
  hold(t, object, o = {}) { if (!object?.isObject3D) throw Error(`${this.name}.hold needs an object made with the kit`); const h = { t0: this.t_(t, 'hold'), t1: o.until ?? 1e9, object, by: o.by ?? (this.kind === 'biped' ? 'R' : 'mouth'), upright: o.upright ?? true, offset: o.offset ?? [0, 0, 0], raise: o.raise ?? .45, scale: object.scale.clone() }; this.events.hold.push(h); return this }

  // ---------------------------------------------------------------- the plan: positions for the whole scene, worked out once

  prepare(T, stage) {
    this.stage = stage; const n = Math.ceil(T * RATE) + 2, E = this.events, [x0, z0, f0, y0] = this.at0
    this.T = T; this.tr = { x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), h: new Float32Array(n), v: new Float32Array(n), ph: new Float32Array(n), run: new Float32Array(n), fly: new Float32Array(n) }
    E.walk.sort((a, b) => a.t0 - b.t0); E.face.sort((a, b) => a.t - b.t); E.look.sort((a, b) => a[0] - b[0]); E.mood.sort((a, b) => a[0] - b[0])
    let x = x0, z = z0, h = f0 * rad, wi = 0, seg = null; const lift = y0 ?? null, tr = this.tr; let alt = lift === null ? 0 : lift - this.ground(x0, z0), a0 = alt
    const raw = []
    for (let i = 0; i < n; i++) {
      const t = i / RATE
      while (E.walk[wi] && E.walk[wi].t0 <= t) { const w = E.walk[wi++], pts = [[x, z, alt], ...w.to.map(p => [p[0], p[1], p[2] ?? (w.fly ? alt : 0)])]; seg = { ...w, c: new THREE.CatmullRomCurve3(pts.map(p => new V3(p[0], p[2], p[1])), false, 'centripetal') } }
      if (seg && t <= seg.t1 + 1 / RATE) {
        const u = clamp((t - seg.t0) / (seg.t1 - seg.t0)), e = Math.min(.25, .35 / (seg.t1 - seg.t0)), k = 1 / (1 - e), s = clamp(u < e ? u * u / (2 * e) * k : u > 1 - e ? 1 - (1 - u) ** 2 / (2 * e) * k : (u - e / 2) * k)
        const p = seg.c.getPointAt(s), q = seg.c.getTangentAt(clamp(s, .001, .999)); x = p.x; z = p.z; alt = p.y; if (Math.hypot(q.x, q.z) > .05 && !seg.strafe) h = Math.atan2(q.x, q.z) + (seg.back ? Math.PI : 0); if (u >= 1) seg = null
      }
      for (const f of E.face) if (f.t <= t && f.t > t - 1 / RATE - 1e-9) h = typeof f.target === 'number' ? f.target * rad : (() => { const p = stage.point(f.target, t); return p ? Math.atan2(p.x - x, p.z - z) : h })()
      const last = raw.at(-1) ?? h; h = last + Math.atan2(Math.sin(h - last), Math.cos(h - last)); raw.push(h)
      tr.x[i] = x; tr.z[i] = z; tr.y[i] = this.ground(x, z) + alt; tr.run[i] = seg?.run ? 1 : 0; tr.fly[i] = seg?.fly || alt > .05 && E.walk.some(w => w.fly) ? 1 : 0
    }
    const blur = (a, r) => { const o = new Float32Array(a.length); let s = 0; const g = i => a[clamp(i, 0, a.length - 1)]; for (let i = -r; i <= r; i++) s += g(i); for (let i = 0; i < a.length; i++) { o[i] = s / (2 * r + 1); s += g(i + r + 1) - g(i - r) } return o }
    tr.h = blur(blur(raw, 9), 7); tr.run = blur(tr.run, 8); tr.fly = blur(tr.fly, 10); tr.y = blur(tr.y, 3)
    let ph = 0; for (let i = 0; i < n; i++) { const j = Math.min(n - 1, i + 1), v = Math.hypot(tr.x[j] - tr.x[Math.max(0, j - 1)], tr.z[j] - tr.z[Math.max(0, j - 1)]) * RATE, turn = Math.abs(tr.h[j] - tr.h[Math.max(0, j - 1)]) * RATE; tr.v[i] = v; ph += Math.max(v, turn > .6 ? turn * .1 * this.leg : 0) / RATE / (2 * this.step(v)); tr.ph[i] = ph }
    tr.w = blur(tr.v, 6)
  }
  step(v) { const L = this.leg * this.root.scale.x; return clamp(L * .62 + v * .16, L * .5, L * (this.kind === 'biped' ? 1.35 : 1.6)) }
  s(name, t) { const a = this.tr[name], f = clamp(t * RATE, 0, a.length - 1.001), i = Math.floor(f); return mix(a[i], a[i + 1], f - i) }
  moodAt(t) { const E = this.events.mood; let i = 0; while (i + 1 < E.length && E[i + 1][0] <= t) i++; const k = smooth(0, .45, t - E[i][0]), a = MOODS[E[Math.max(0, i - 1)][1]], b = MOODS[E[i][1]]; return b.map((v, j) => mix(a[j], v, k)) }
  level(t) { if (!this.talk) return 0; const f = t * this.talk.fps, i = Math.floor(f), a = this.talk.data; return mix(a[i] ?? 0, a[i + 1] ?? 0, f - i) }
  /** Where the mouth is right now, once this moment has been posed. */
  mouthAt(t) { this.root.updateMatrixWorld(true); return this.mouth ? this.bones.head.localToWorld(this.mouth.at.clone().sub(this.mouth.H)) : this.headAt(t) }
  headAt(t) { const y = (this.def.joints.head[1] + this.box.max.y * .06) * this.root.scale.x, z = this.def.joints.head[2] * this.root.scale.x, h = this.s('h', t); let low = 0; for (const a of this.events.act) if (ACTS[a.act].low) { low = Math.max(low, ACTS[a.act].low * env(a, t)) } let up = 0; for (const a of this.events.act) if (a.act === 'jump') { const u = clamp(((t - a.t) / a.for - .22) / .56); up += 4 * u * (1 - u) * (a.high ?? .8) * this.leg * this.root.scale.x } return new V3(this.s('x', t) + Math.sin(h) * z, this.s('y', t) + y * (1 - low) + up, this.s('z', t) + Math.cos(h) * z) }

  // ---------------------------------------------------------------- one moment

  apply(t) {
    const B = this.bones, S = this.root.scale.x, sd = this.seed * 13.7, quad = this.kind === 'quadruped', v = this.s('w', t), run = this.s('run', t), fly = this.s('fly', t), ph = this.s('ph', t), h = this.s('h', t), L = this.leg
    const go = smooth(.05, .35, v / S) * (1 - fly), M = this.moodAt(t), talk = this.level(t), P = this.P = {}, rot = (b, x = 0, y = 0, z = 0) => { const r = P[b] ??= [0, 0, 0]; r[0] += x * rad; r[1] += y * rad; r[2] += z * rad }
    this.root.position.set(this.s('x', t), this.s('y', t), this.s('z', t)); this.root.rotation.set(0, h, 0)
    const acc = (this.s('w', t + .06) - this.s('w', t - .1)) * 3, yaw = (this.s('h', t + .04) - this.s('h', t - .12)) * 6
    const c = { P, rot, hips: new V3(), arm: {}, foot: {}, tilt: new Q(), t, S, L, mood: M, mouth: 0, blink: 0, gaze: null, actor: this, quad, legs: 1 }
    // standing: breath and slow shifts of weight
    const br = Math.sin(t * 1.9 + sd), sway = Math.sin(t * .63 + sd)
    rot('chest', br * .9 * (1 - go), 0, 0); rot('neck', -br * .5); c.hips.y += br * .004 * L; if (!quad) { c.hips.x += sway * .02 * L * (1 - go); rot('hips', 0, 0, sway * .8 * (1 - go)); rot('chest', 0, 0, -sway * 1.2 * (1 - go)) }
    // walking and running
    const two = ph * 2 * Math.PI, bob = quad ? 1 : 2
    c.hips.y += go * L * (-.035 - .05 * run + (.03 + .07 * run) * Math.cos(two * bob + (run > .5 ? Math.PI : 0)))
    if (quad) { rot('hips', go * (1.5 + 5 * run) * Math.sin(two * 2 + 1), go * 3 * Math.sin(two), 0); rot('chest', go * (1.5 + 6 * run) * Math.sin(two * 2 + 2.6), -go * 4 * Math.sin(two)); rot('neck', -go * 4 * Math.sin(two * 2 + 2)); rot('head', go * 2.5 * Math.sin(two * 2 + 1.2)) }
    else { rot('hips', go * (3 + 11 * run) + acc * 4, go * 7 * Math.sin(two), go * 3 * Math.cos(two)); rot('chest', go * 2, -go * 13 * Math.sin(two), -go * 3 * Math.cos(two)); rot('head', -go * (3 + 8 * run), go * 5 * Math.sin(two)); c.hips.x += go * .035 * L * Math.cos(two)
      for (const [s, k] of [['L', 1], ['R', -1]]) { rot('arm' + s, go * k * mix(24, 46, run) * Math.sin(two) + M[9] * 1.5 * br, 0, k * (2 + 2 * M[9])); rot('fore' + s, -go * mix(16, 85, run) - 7) } }
    if (this.kind === 'floater' || fly > .01) { const k = this.kind === 'floater' ? 1 : fly; c.hips.y += k * L * .12 * Math.sin(t * 2.1 + sd); rot('hips', k * v * 5); rot('chest', 0, k * 5 * Math.sin(t * 3.2 + sd)); if (fly > .01) { const f = Math.sin(t * (this.def.flap ?? 15) + sd); for (const [s, q] of [['L', 1], ['R', -1]]) { rot('arm' + s, 0, 0, q * fly * (65 + 55 * f)); rot('fore' + s, 0, 0, q * fly * (-20 + 30 * Math.sin(t * (this.def.flap ?? 15) + sd - 1))) } c.legs = 1 - fly; rot('legL', 40 * fly); rot('legR', 40 * fly); rot('shinL', 50 * fly); rot('shinR', 50 * fly) } }
    // speaking moves more than the mouth
    if (talk > 0) { rot('head', -talk * 3.5 + 2 * Math.sin(t * 5.1 + sd), 2.5 * Math.sin(t * 2.7 + sd), 2 * Math.sin(t * 3.3)); rot('chest', -talk * 1.6); if (!quad && !this.events.act.some(a => env(a, t) > .05)) { rot('foreR', -26 * talk - 14 * smooth(.1, .5, talk), 0, 0); rot('armR', -9 * talk, 0, -4); rot('foreL', -12 * talk) } }
    rot('head', M[7] * .6); rot('neck', M[7] * .4)
    for (const a of this.events.act) { const w = env(a, t); if (w > .001) ACTS[a.act].f(c, w, t - a.t, a) }
    for (const p of this.events.pose) { const w = smooth(0, p.ease, t - p.t) * (1 - smooth(p.for - p.ease, p.for, t - p.t)); if (w > 0) for (const b in p.rot) rot(b, ...p.rot[b].map(x => (x ?? 0) * w)) }

    for (const n in B) { const r = P[n]; B[n].rotation.set(0, 0, 0); if (r) B[n].quaternion.setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ')) }
    this.root.quaternion.multiply(c.tilt)
    B.hips.position.copy(B.hips.userData.rest).add(c.hips)
    this.loose(t, c, acc, yaw, go, M)
    this.aim(t, c, talk)
    this.root.updateMatrixWorld(true)
    this.limbs(t, c, ph, go, run, v)
    this.root.updateMatrixWorld(true)
    for (const o of this.events.hold) { const on = t >= o.t0 && t < o.t1; if (!on) { if (o.shown && this.stage.held.get(o.object) === o) o.object.visible = true; continue }
      const b = o.by === 'mouth' ? B.head : B['hand' + o.by] ?? B.head, p = new V3(...o.offset).multiplyScalar(S); this.stage.held.set(o.object, o); o.shown = true
      if (o.by === 'mouth' && this.mouth) p.add(b.localToWorld(this.mouth.at.clone().sub(new V3(...this.def.joints.head)))); else if (this.tips?.[o.by]) p.add(this.tips[o.by]); else p.add(b.getWorldPosition(new V3()))
      const q = o.upright ? new Q().setFromAxisAngle(new V3(0, 1, 0), h) : b.getWorldQuaternion(new Q()), par = o.object.parent; if (par && par !== this.stage.scene) this.stage.scene.attach(o.object); else if (!par) this.stage.scene.add(o.object)
      o.object.position.copy(p); o.object.quaternion.copy(q) }
    this.expression(t, c, talk, M)
  }
  loose(t, c, acc, yaw, go, M) {
    const B = this.bones, sd = this.seed * 7, n = this.def.tail.length, wag = M[4] > .5 ? 1 : 0
    for (let i = 1; i <= n; i++) { const w = Math.sin(t * (wag ? 9 : 1.7) - i * .75 + sd) * (wag ? 13 : 7 + 5 * go); B['tail' + i].rotation.x += (Math.sin(t * 1.3 - i * .6 + sd) * 4 - acc * 5 + M[8] * (i === 1 ? -22 : -6)) * rad; B['tail' + i].rotation.y += (w - yaw * 6) * rad }
    for (const [s, k] of [['L', 1], ['R', -1]]) if (B['ear' + s]) { const j = Math.floor(t / 2.3 + k * .3 + sd), f = t / 2.3 + k * .3 + sd - j, tw = noise(j * 7.3, k) > .6 ? Math.sin(f * 40) * smooth(.12, 0, f) : 0; B['ear' + s].rotation.x += (-M[8] * 30 - acc * 5 + 3 * Math.sin(t * 2 + sd)) * rad; B['ear' + s].rotation.z -= k * (M[8] * 38 + tw * 12) * rad }
    for (const [name, e] of Object.entries(this.def.loose ?? {})) { const a = (e.sway ?? 1) * (4 * Math.sin(t * 2.1 + name.length + sd) + go * 7 * Math.sin(this.s('ph', t) * 12.57 + name.length)); B[name].rotation.x += ((e.trail ?? 1) * (this.s('w', t) * 13 + acc * 8) + a) * rad; B[name].rotation.z += (a * .4 - yaw * 5) * rad }
  }
  angles(target, t) { const p = target === 'ahead' || target == null ? null : this.stage.point(target, t, true); if (!p) return [0, 0]; const e = this.headAt(t), d = p.sub(e), h = this.s('h', t), y = Math.atan2(d.x, d.z) - h; return [Math.atan2(Math.sin(y), Math.cos(y)), -Math.atan2(d.y, Math.hypot(d.x, d.z))] }
  aim(t, c) {
    const E = this.events.look; let i = -1; while (i + 1 < E.length && E[i + 1][0] <= t) i++
    const auto = () => { const s = this.stage.speaker(t); return s && s !== this ? s : this.stage.partner(this, t) ?? 'ahead' }, now = i < 0 ? auto() : E[i][1], k = i < 0 ? 1 : smooth(0, .4, t - E[i][0]), a = this.angles(now, t), b = k < 1 ? this.angles(i > 0 ? E[i - 1][1] : auto(), t) : a
    const busy = c.gaze ?? 0, back = Math.abs(a[0]) > 2.3 ? .35 : 1, y = mix(b[0], a[0], k) * back, p = mix(b[1], a[1], k), hy = clamp(y, -1.2, 1.2) * .8 * (1 - busy), hp = clamp(p, -.42, .6) * .7 * (1 - busy), nq = (b, x, yy) => { this.bones[b].quaternion.premultiply(new Q().setFromEuler(new THREE.Euler(x, yy, 0, 'YXZ'))) }
    nq('neck', hp * .35, hy * .35); nq('head', hp * .65, hy * .65)
    const j = Math.floor(t * 1.4 + this.seed), dart = (noise(j * 3.1, this.seed) - .5) * .16
    this.eyeDir = [clamp(y - hy, -.55, .55) + dart, clamp(p - hp, -.4, .4) + dart * .4]
  }
  limbs(t, c, ph, go, run, v) {
    const B = this.bones, J = this.def.joints, S = c.S, quad = c.quad, L = this.leg, up = new V3(0, 1, 0), rq = this.root.quaternion.clone(), hq = new Q().setFromAxisAngle(up, this.s('h', t)), base = this.root.position, step = this.step(v) / S
    const foot = (j, phase) => { // where this foot is on the ground, in the character's own space
      const p = ((ph + phase) % 1 + 1) % 1, f = mix(.62, quad ? .5 : .4, run); let z, y = 0, a = 0
      if (p < f) z = step * f * (1 - 2 * p / f); else { const u = (p - f) / (1 - f); z = step * f * (-1 + 2 * (u - Math.sin(u * 6.283) / 6.283 * .6)); y = Math.sin(u * Math.PI) * L * mix(quad ? .16 : .14, .34, run); a = Math.sin(u * 6.283) * mix(16, 32, run) }
      return { p: new V3(J[j][0], J[j][1] + y * go, J[j][2] + z * go), a: a * go }
    }
    const set = (a, b, e, target, pole, w) => solve(B[a], B[b], B[e], target, pole, w)
    const planted = (chain, phase, key) => {
      if (!B[chain[0]] || !B[chain[2]]) return
      const f = foot(chain[2], phase), o = c.foot[key]; if (o) { f.p.lerp(new V3(...o.p), o.w); f.a *= 1 - o.w }
      const w = f.p.clone().multiplyScalar(S); if (c.free) w.applyQuaternion(rq); else w.applyQuaternion(hq); w.add(base); if (!c.free && !c.air) w.y += clamp(this.ground(w.x, w.z) - this.ground(base.x, base.z), -L * S * .6, L * S * .6)
      const rp = bend(J, chain, quad ? null : new V3(0, 0, 1)).applyQuaternion(c.free ? rq : hq)
      set(...chain, w, rp, c.legs); B[chain[0]].updateMatrixWorld(true)
      const q = B[chain[1]].getWorldQuaternion(new Q()).invert().multiply((c.free ? rq : hq).clone().multiply(new Q().setFromAxisAngle(new V3(1, 0, 0), f.a * rad))); B[chain[2]].quaternion.slerp(q, c.legs)
    }
    if (B.legL) { planted(['legL', 'shinL', 'footL'], 0, 'legL'); planted(['legR', 'shinR', 'footR'], .5, 'legR') }
    if (quad && B.armL && B.handL) { const d = mix(.25, .5, run); planted(['armL', 'foreL', 'handL'], d, 'armL'); planted(['armR', 'foreR', 'handR'], d + .5, 'armR') }
    this.tips = {}
    for (const s of ['L', 'R']) {
      if (!B['hand' + s]) continue
      const k = s === 'L' ? 1 : -1, len = (B['fore' + s].position.length() + B['hand' + s].position.length()) * S, sh = B['arm' + s].getWorldPosition(new V3())
      if (!quad) for (const o of this.events.hold) if (o.by === s && t > o.t0 - .3 && t < o.t1 + .2 && !c.arm[s]) c.arm[s] = { local: [k * .1, -1 + o.raise, .35 + o.raise * .55], w: smooth(o.t0 - .3, o.t0, t) * (1 - smooth(o.t1, o.t1 + .2, t)) }
      const a = c.arm[s]
      if (a) { const target = a.world ? a.world.clone() : new V3(...a.local).multiplyScalar(len).applyQuaternion(rq).add(sh); if (a.world) { const d = target.clone().sub(sh); if (d.length() > len * .97) target.copy(sh).addScaledVector(d.normalize(), len * .97) } if (a.shake) target.add(new V3(...a.shake).multiplyScalar(len).applyQuaternion(rq))
        set('arm' + s, 'fore' + s, 'hand' + s, target, new V3(k * .55, -.7, -.6).applyQuaternion(rq), a.w); B['arm' + s].updateMatrixWorld(true) }
      const e = B['hand' + s].getWorldPosition(new V3()), f = B['fore' + s].getWorldPosition(new V3()); this.tips[s] = e.clone().add(e.clone().sub(f).normalize().multiplyScalar((this.def.palm ?? .05) * S))
    }
  }
  expression(t, c, talk, M) {
    const j = Math.floor(t / 2.7 + this.seed * .37), f = (t / 2.7 + this.seed * .37 - j) * 2.7, at = .4 + 1.6 * noise(j * 5.7, this.seed), bl = Math.max(0, 1 - Math.abs(f - at) / .1), twice = noise(j * 9.1, 3) > .7 ? Math.max(0, 1 - Math.abs(f - at - .28) / .1) : 0, shut = this.stage.calm ? c.blink : clamp(Math.max(bl, twice, c.blink))
    for (const e of this.eyes) {
      const u = e.material.userData.u, side = e.userData.side, turn = e.rotation.y, y = this.eyeDir[0] - turn * .82, x = this.eyeDir[1]; u.uGaze.value.set(Math.sin(y) * Math.cos(x), -Math.sin(x), Math.cos(y) * Math.cos(x))
      u.uTop.value = mix(1.02 - M[2] * 1.5, -.42, shut); u.uLow.value = mix(-1.05 + M[3] * 1.15, -.46, shut); u.uTilt.value = side * M[1] * .42 * -1 * (1 - shut)
    }
    for (const b of this.brows) { const { c: at0, H, th, frame, side, size } = b.userData; b.position.copy(this.project(0, 0, { ...frame, at: at0.clone().add(new V3(-side * Math.max(0, M[1]) * size * .22, (M[0] * .5 - Math.max(0, M[1]) * .3 + talk * .12) * size, 0)) }, th * .35)).sub(H); b.rotation.z = side * M[1] * 26 * rad }
    let blow = 0; for (const [a, b] of this.events.breath) blow = Math.max(blow, smooth(a - .2, a, t) * smooth(b + .25, b, t))
    const open = Math.max(blow * .7, M[5] * (1 - .5 * talk), talk * .85, c.mouth), round = talk > .05 ? mix(.72, 1.12, noise(t * 7, this.seed)) : 1
    if (this.bones.jaw) this.bones.jaw.rotation.x = open * 24 * rad
    this.drawMouth(M[4] * (1 - talk * .35), this.bones.jaw && this.def.face.mouth?.jawOnly ? 0 : open, M[6] * round)
  }
}
const env = (a, t) => smooth(0, a.ease ?? .3, t - a.t) * (1 - smooth(a.for - (a.ease ?? .3), a.for, t - a.t))
const bend = (J, [a, b, c], fallback) => { const A = new V3(...J[a]), Bb = new V3(...J[b]), d = new V3(...J[c]).sub(A), l = d.length(), p = Bb.sub(A); p.addScaledVector(d, -p.dot(d) / (l * l || 1)); p.x = 0; return fallback ?? (p.length() > l * .05 ? p.normalize() : new V3(0, 0, a.startsWith('arm') ? -1 : 1)) }
const basis = (d, pole) => { const y = d.clone().normalize(), x = new V3().crossVectors(y, pole).normalize(), z = new V3().crossVectors(x, y); return new Q().setFromRotationMatrix(new M4().makeBasis(x, y, z)) }
function solve(A, B, C, target, pole, w) {
  if (w <= 0) return
  const s = A.getWorldScale(new V3()).x, a = B.position.length() * s, b = C.position.length() * s, o = A.getWorldPosition(new V3()), d = target.clone().sub(o), l = clamp(d.length(), Math.abs(a - b) + 1e-4, (a + b) * .9995); d.normalize()
  const px = pole.clone().addScaledVector(d, -pole.dot(d)); if (px.lengthSq() < 1e-6) px.set(1, 0, 0); px.normalize()
  const ca = clamp((a * a + l * l - b * b) / (2 * a * l), -1, 1), e = o.clone().addScaledVector(d, a * ca).addScaledVector(px, a * Math.sqrt(1 - ca * ca)), end = o.clone().addScaledVector(d, l)
  // Each bone turns from its resting direction to the new one, keeping the hinge the same way round.
  const root = A.parent.getWorldQuaternion(new Q()), hinge = pole.clone().applyQuaternion(root.clone().invert()), local = (rest, dir) => basis(dir, px).multiply(basis(rest, hinge).invert())
  const qa = local(B.position, e.clone().sub(o)), qb = local(C.position, end.sub(e))
  A.quaternion.slerp(root.clone().invert().multiply(qa), w); B.quaternion.slerp(qa.clone().invert().multiply(qb), w)
}

// ------------------------------------------------------------ things a character can do. low: how far the head drops

const both = (c, f) => { f('L', 1); f('R', -1) }
export const ACTS = {
  wave: { time: 2, f: (c, w, u, a) => { const k = a.hand === 'L' ? 1 : -1; c.arm[a.hand] = { local: [k * .45, .72, .3], shake: [.16 * Math.sin(u * 11), 0, 0], w }; c.rot('head', 0, 0, -k * 5 * w) } },
  point: { time: 2, f: (c, w, u, a) => { const p = c.actor.stage.point(a.at, c.t, true); c.arm[a.hand] = p ? { world: p, w } : { local: [0, .05, .97], w }; c.rot('chest', 3 * w) } },
  reach: { time: 1.6, f: (c, w, u, a) => { const p = c.actor.stage.point(a.at, c.t, true); c.arm[a.hand] = p ? { world: p, w } : { local: [0, -.1, .92], w }; c.rot('chest', 14 * w); if (a.both) c.arm[a.hand === 'L' ? 'R' : 'L'] = { ...c.arm[a.hand] } } },
  pickup: { time: 1.8, low: .4, f: (c, w, u, a) => { c.hips.y -= c.L * .42 * w; c.rot('hips', 26 * w); c.rot('chest', 26 * w); c.arm[a.hand] = { local: [0, -.95, .3], w } } },
  cheer: { time: 2, f: (c, w, u) => { both(c, (s, k) => { c.arm[s] = { local: [k * .4, .82, .12], shake: [0, .08 * Math.sin(u * 13), 0], w } }); c.rot('chest', -7 * w); c.hips.y += c.L * .1 * Math.abs(Math.sin(u * 6.5)) * w; c.air = 1 } },
  clap: { time: 2, f: (c, w, u) => both(c, (s, k) => { c.arm[s] = { local: [-k * (.28 - .2 * Math.abs(Math.sin(u * 9))), -.2, .62], w } }) },
  shrug: { time: 1.5, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [k * .5, -.42, .5], w } }); c.rot('head', 0, 0, 9 * w) } },
  think: { time: 2.4, f: (c, w, u, a) => { const k = a.hand === 'L' ? 1 : -1; c.arm[a.hand] = { local: [-k * .28, .16, .42], w }; c.rot('head', -4 * w, 0, k * 8 * w) } },
  hug: { time: 2.4, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [-k * .05, -.12, .8], w } }); c.rot('chest', 8 * w); c.rot('head', 6 * w, 0, 8 * w); c.blink = Math.max(c.blink, w) } },
  give: { time: 2, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [-k * .16, -.22, .82], w } }); c.rot('chest', 6 * w) } },
  hips: { time: 3, f: (c, w) => both(c, (s, k) => { c.arm[s] = { local: [k * .12, -.72, -.02], w } }) },
  cover: { time: 2, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [-k * .16, .26, .42], w } }); c.rot('head', 14 * w) } },
  nod: { time: 1.1, f: (c, w, u) => c.rot('head', 13 * w * Math.sin(u * 11)) },
  shake: { time: 1.3, f: (c, w, u) => c.rot('head', 0, 20 * w * Math.sin(u * 11)) },
  tilt: { time: 2, f: (c, w) => c.rot('head', 0, 0, 16 * w) },
  bow: { time: 1.8, low: .3, f: (c, w) => { c.rot('hips', 30 * w); c.rot('chest', 22 * w); c.gaze = w } },
  laugh: { time: 2, f: (c, w, u) => { const s = Math.sin(u * 19); c.rot('chest', (-7 + 4 * s) * w); c.rot('head', (-11 + 4 * s) * w); c.hips.y += .015 * c.L * s * w; c.mouth = .6 * w * (.75 + .25 * s); c.blink = Math.max(c.blink, .75 * w) } },
  cry: { time: 3, low: .1, f: (c, w, u) => { c.rot('head', 20 * w); c.rot('chest', (10 + 2.5 * Math.sin(u * 13)) * w); if (!c.quad) both(c, (s, k) => { c.arm[s] = { local: [-k * .2, .28, .4], w } }); c.blink = Math.max(c.blink, .9 * w) } },
  tremble: { time: 2, f: (c, w, u) => { c.hips.x += .012 * c.L * Math.sin(u * 47) * w; c.rot('head', 1.5 * Math.sin(u * 53) * w, 1.5 * Math.sin(u * 41) * w); c.hips.y -= .08 * c.L * w } },
  jump: { time: 1, f: (c, w, u, a) => { const T = a.for, n = u / T, up = clamp((n - .22) / .56), H = (a.high ?? .8) * c.L; c.hips.y += n < .22 || n > .78 ? -c.L * .24 * Math.sin((n < .22 ? n / .22 : (1 - n) / .22) * Math.PI) : 0; const y = 4 * up * (1 - up) * H; c.actor.root.position.y += y * c.S; c.air = 1; if (!c.quad) both(c, s => c.rot('arm' + s, -70 * Math.sin(up * 3.14))) } },
  sit: { time: 1e6, low: .28, f: (c, w, u, a) => { const J = c.actor.def.joints, seat = a.on ?? (c.quad ? 0 : .02)
    if (c.quad) { c.hips.y -= c.L * .62 * w; c.hips.z += c.L * .12 * w; c.rot('hips', -38 * w); c.rot('chest', 6 * w); c.rot('neck', 24 * w); c.rot('head', 10 * w); for (const s of ['L', 'R']) c.foot['leg' + s] = { p: [J['foot' + s][0] * 1.35, J['foot' + s][1], J['leg' + s][2] + c.L * .42], w }; if (J.tail1) c.rot('tail1', 40 * w) }
    else { const thigh = Math.hypot(...J.shinL.map((v, i) => v - J.legL[i])), low = J.hips[1] - (seat + (a.pad ?? c.L * .16)); c.hips.y -= low * w; c.rot('hips', -5 * w); for (const s of ['L', 'R']) c.foot['leg' + s] = { p: [J['foot' + s][0], J['foot' + s][1], J['leg' + s][2] + (seat > c.L * .35 ? thigh : c.L * .86)], w } } } },
  crouch: { time: 2, low: .32, f: (c, w) => { c.hips.y -= c.L * .46 * w; c.rot('hips', 18 * w); c.rot('chest', 10 * w); c.rot('head', -20 * w) } },
  kneel: { time: 1e6, low: .32, f: (c, w) => { const J = c.actor.def.joints; if (c.quad) return ACTS.crouch.f(c, w); c.hips.y -= c.L * .5 * w; c.foot.legR = { p: [J.footR[0], J.footR[1], J.legR[2] - c.L * .55], w }; c.foot.legL = { p: [J.footL[0], J.footL[1], J.legL[2] + c.L * .35], w } } },
  sleep: { time: 1e6, low: .65, f: (c, w, u) => { c.blink = Math.max(c.blink, w); c.gaze = w; if (c.quad) { const J = c.actor.def.joints; c.hips.y -= c.L * .8 * w; c.rot('neck', 32 * w); c.rot('head', 8 * w); for (const s of ['L', 'R']) { c.foot['leg' + s] = { p: [J['foot' + s][0] * 1.5, J['foot' + s][1], J['leg' + s][2] + c.L * .4], w }; if (J['hand' + s]) c.foot['arm' + s] = { p: [J['hand' + s][0], J['hand' + s][1], J['arm' + s][2] + c.L * .75], w } } } else lie(c, w); c.rot('chest', 2.5 * Math.sin(u * 1.5) * w) } },
  lie: { time: 1e6, low: .7, f: (c, w) => lie(c, w) },
  fall: { time: 1e6, low: .7, f: (c, w, u, a) => { const n = smooth(0, .55, u); if (c.quad) ACTS.sleep.f(c, w * n, u); else lie(c, w * n); c.mouth = .5 * w * (1 - smooth(.6, 1.2, u)) } },
  dance: { time: 4, f: (c, w, u) => { const b = u * 7.5; c.hips.y -= .07 * c.L * (1 + Math.sin(b * 2)) * w; c.hips.x += .13 * c.L * Math.sin(b) * w; c.rot('hips', 0, 10 * Math.sin(b) * w, 7 * Math.sin(b) * w); c.rot('chest', 0, -14 * Math.sin(b) * w, -9 * Math.sin(b) * w); c.rot('head', 5 * Math.sin(b * 2) * w, 0, 7 * Math.sin(b) * w); if (!c.quad) both(c, (s, k) => { c.arm[s] = { local: [k * .5, .1 + .35 * k * Math.sin(b), .45], w } }) } },
  eat: { time: 2.5, low: .2, f: (c, w, u, a) => { c.mouth = .3 * w * (.5 + .5 * Math.sin(u * 14)); if (c.quad) { c.rot('neck', 45 * w); c.rot('head', 12 * w); c.gaze = w } else c.arm[a.hand] = { local: [a.hand === 'L' ? -.25 : .25, .22, .48], w } } },
  sniff: { time: 2, low: .3, f: (c, w, u) => { c.rot('neck', 34 * w); c.rot('head', (6 + 3 * Math.sin(u * 17)) * w); c.gaze = w } },
  stretch: { time: 2.4, f: (c, w) => { c.rot('chest', -12 * w); c.rot('head', -14 * w); c.mouth = .55 * w; c.blink = Math.max(c.blink, w); if (!c.quad) both(c, (s, k) => { c.arm[s] = { local: [k * .35, .86, -.1], w } }) } },
  swim: { time: 1e6, f: (c, w, u) => { c.free = 1; c.legs = 1 - w; c.tilt.setFromAxisAngle(new V3(1, 0, 0), 1.2 * w); c.rot('head', -50 * w); both(c, (s, k) => { c.rot('leg' + s, k * 22 * Math.sin(u * 7) * w); c.rot('arm' + s, (-90 + k * 60 * Math.sin(u * 3.5)) * w) }) } },
  climb: { time: 3, f: (c, w, u) => { both(c, (s, k) => { c.arm[s] = { local: [k * .2, .45 + .35 * k * Math.sin(u * 5), .5], w }; const J = c.actor.def.joints; c.foot['leg' + s] = { p: [J['foot' + s][0], J['foot' + s][1] + c.L * (.28 - .24 * k * Math.sin(u * 5)), J['foot' + s][2] + c.L * .3], w } }); c.air = 1 } },
  look: { time: 2.4, f: (c, w, u) => { c.rot('head', 0, 42 * Math.sin(u * 2.6) * w); c.rot('chest', 0, 14 * Math.sin(u * 2.6 - .3) * w) } },
}
function lie(c, w) { c.free = 1; const J = c.actor.def.joints; c.tilt.setFromAxisAngle(new V3(1, 0, 0), -1.5 * w); c.actor.root.position.y += w * c.S * (Math.abs(c.actor.box.min.z) * .8); const h = J.hips[1] * c.S * w * .5, a = c.actor.s('h', c.t); c.actor.root.position.x += Math.sin(a) * h; c.actor.root.position.z += Math.cos(a) * h }
