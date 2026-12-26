// Characters: one skeleton, sculpted skin, a living face, and acting that is a pure function of time.
import * as THREE from './three.module.js'
import { design } from './designs.js'
import { mat, sculptGeometry, sdf, prepare, clamp, mix, smooth, noise, rng, look, quality } from './kit.js'
import { beard, groom, wisps } from './groom.js'
import { SHAPES, addShapes, buildBrow, buildEyes, buildTeeth, coords, inMouth, mouthDistance, mouthTint, planMouth, poseEye, sockets } from './face.js'

const { Vector3: V3, Quaternion: Q, Matrix4: M4, Color } = THREE, rad = Math.PI / 180
const PARENT = { hips: null, chest: 'hips', neck: 'chest', head: 'neck', jaw: 'head', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR', earL: 'head', earR: 'head' }
const RATE = 60

//          brow up, tilt, upper lid, lower lid, smile, open, wide, head down, ears down, energy
const MOODS = {
  neutral: [0, 0, .04, 0, .16, 0, 1, 0, 0, .5], happy: [.3, -.08, 0, .42, .8, 0, 1.05, -3, 0, 1], joy: [.5, -.12, 0, .8, 1, .62, 1.08, -6, 0, 1.6],
  sad: [.35, -.95, .24, .05, -.9, 0, .85, 14, .8, .2], angry: [-.6, .9, .3, .25, -.55, .05, 1, 6, .7, .8], afraid: [.8, -.6, -.12, 0, -.45, .22, .9, -3, .9, 1.2],
  surprised: [1, -.1, -.2, 0, .05, .5, .65, -6, -.2, .7], tired: [-.1, -.25, .45, .12, -.12, 0, .9, 12, .5, .15], determined: [-.35, .4, .12, .15, .1, 0, 1, 2, -.1, .7],
  curious: [.55, -.2, 0, 0, .2, .06, .85, 2, -.3, .6], love: [.35, -.3, .1, .7, .85, 0, 1, 3, .1, .8], proud: [.25, -.02, .1, .42, .85, 0, 1.15, -9, 0, .6],
}
MOODS.scared = MOODS.afraid; MOODS.excited = MOODS.joy; MOODS.sleepy = MOODS.tired; MOODS.worried = MOODS.afraid.map((v, i) => i === 5 ? 0 : v * .6)
export const moods = Object.keys(MOODS)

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
  for (const [n, e] of Object.entries(d.fingers ?? {})) for (const k of [1, -1]) { const q = s => k > 0 ? s : s.replace(/L$/, 'R'); J[q(n)] = [k * e.at[0], e.at[1], e.at[2]]; extra[q(n)] = { parent: q(e.parent) } }
  for (const [n, p] of Object.entries(J)) if (!(p?.length === 3 && p.every(Number.isFinite))) throw Error(`joint ${n} needs [x, y, z]`)
  return { ...d, kind, joints: J, extra, tail }
}

/** Patches, buttons, stitches, cords and straps: thin things on the trunk that belong to the cloth or fur under them. */
const thin = x => x.shape === 'panel' || Math.max(x.r ?? 0, x.r0 ?? 0, x.r1 ?? 0, Array.isArray(x.size) ? Math.min(...x.size) : x.size ?? 0) < .014
const sewn = p => { const list = p.parts.flat(9).filter(x => x && !x.op); return p.noFace && list.length && list.every(x => /^(chest|hips|neck|arm)/.test(x.bone) && thin(x)) }
/** Folds a finely modelled head into flat panes. Eyes, nose and mouth keep their fine shape. */
function panes(geo, head, eyes, mouth) {
  const skull = head.filter(p => p.bone === 'head' && p.op === 'add'), lo = [0, 1, 2].map(i => Math.min(...skull.map(p => p.lo[i]))), hi = [0, 1, 2].map(i => Math.max(...skull.map(p => p.hi[i]))), mid = new V3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), far = Math.hypot(...hi.map((v, i) => v - lo[i])), ico = new THREE.IcosahedronGeometry(1, 3).attributes.position, faces = [], seen = new Map()
  const reach = v => { const k = [v.x, v.y, v.z].map(q => q.toFixed(3)).join(); if (!seen.has(k)) { const p = mid.clone().addScaledVector(v, far); for (let i = 0; i < 40; i++) { const d = sdf(head, p.x, p.y, p.z); if (d < 1e-4) break; p.addScaledVector(v, -d * .9) } seen.set(k, p) } return seen.get(k) }
  for (let i = 0; i < ico.count; i += 3) { const [a, b, c] = [0, 1, 2].map(j => new V3().fromBufferAttribute(ico, i + j).normalize()), m = a.clone().add(b).add(c).normalize(), n = new V3().subVectors(reach(b), reach(a)).cross(new V3().subVectors(reach(c), reach(a))).normalize(); faces.push([m, n, n.dot(reach(a).clone().sub(mid))]) }
  const P = geo.attributes.position, p = new V3(), d = new V3(), nose = new V3(0, mouth ? mix(mouth.O.y, eyes[0]?.[0].y ?? mouth.O.y, .5) : mid.y, hi[2]), R = (hi[0] - lo[0]) * .1
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); d.copy(p).sub(mid); const r = d.length(); d.multiplyScalar(1 / r); let best = null, m = -2; for (const f of faces) { const q = f[0].dot(d); if (q > m) { m = q; best = f } } const flat = best[2] / Math.max(.2, best[1].dot(d)); if (Math.abs(flat - r) > r * .09) continue
    let k = mouth ? smooth(mouth.W * 1.5, mouth.W * 2.5, p.distanceTo(mouth.O)) : 1; for (const [c, e] of eyes) k = Math.min(k, smooth(1.3, 1.9, p.distanceTo(c) / e)); k = Math.min(k, smooth(R, R * 1.8, p.distanceTo(nose))); const q = mid.clone().addScaledVector(d, mix(r, flat, k)); P.setXYZ(i, q.x, q.y, q.z) }
}
/** Bends a thin thing exactly like the surface under it, so that it never sinks in. A strap over the shoulder stays with the body when the arm goes up. */
function follow(geo, covers, arms) {
  const size = .035, cells = new Map(), P = geo.attributes.position, cell = v => Math.floor(v / size), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512
  for (const g of covers) { const C = g.attributes.position.array, B = g.attributes.skinIndex.array, W = g.attributes.skinWeight.array; for (let i = 0; i < C.length; i += 3) { let arm = 0; for (let j = i / 3 * 4, e = j + 4; j < e; j++) if (arms.has(B[j])) arm += W[j]; if (arm > .08) continue; const k = key(cell(C[i]), cell(C[i + 1]), cell(C[i + 2])); if (!cells.has(k)) cells.set(k, []); cells.get(k).push([C[i], C[i + 1], C[i + 2], g, i / 3]) } }
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i); let best = size * size, n = null
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of cells.get(key(cell(x) + a, cell(y) + b, cell(z) + c)) ?? []) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (d < best) { best = d; n = q } }
    if (n) for (const a of ['skinIndex', 'skinWeight']) geo.attributes[a].array.set(n[3].attributes[a].array.subarray(n[4] * 4, n[4] * 4 + 4), i * 4)
  }
}
/** Spreads the pull of a long reach along the whole arm. armL2 sits at the elbow and foreL2 at the wrist: they turn with the arm but move out when it gets longer, so no gap opens. */
function elastic(geo, J, index) {
  const P = geo.attributes.position, I = geo.attributes.skinIndex, W = geo.attributes.skinWeight, spans = {}, p = new V3()
  for (const s of ['L', 'R']) for (const [b, to] of [['arm', 'fore'], ['fore', 'hand']]) { const a = new V3(...J[b + s]), d = new V3(...J[to + s]).sub(a); spans[index[b + s]] = [a, d.divideScalar(d.lengthSq()), index[b + s + '2']] }
  for (let i = 0; i < P.count; i++) {
    let list = null
    for (let j = 0; j < 4; j++) { const span = spans[I.array[i * 4 + j]], w = W.array[i * 4 + j]; if (!span || !w) continue; const u = clamp(p.fromBufferAttribute(P, i).sub(span[0]).dot(span[1])); if (u > 0) { list ??= [0, 1, 2, 3].map(q => [I.array[i * 4 + q], W.array[i * 4 + q]]); list[j][1] = w * (1 - u); list.push([span[2], w * u]) } }
    if (!list) continue; list.sort((a, b) => b[1] - a[1]); const all = list[0][1] + list[1][1] + list[2][1] + list[3][1]; for (let j = 0; j < 4; j++) { I.array[i * 4 + j] = list[j][0]; W.array[i * 4 + j] = list[j][1] / all }
  }
}
export class Actor {
  constructor(name, def, seed = 1) {
    this.name = name; this.def = def; this.seed = seed; this.root = new THREE.Group(); this.kind = def.kind
    const J = def.joints, names = [], add = n => { if (names.includes(n)) return; const p = def.extra[n]?.parent ?? PARENT[n]; if (p === undefined) throw Error(`joint ${n} is not known. Put free parts in "loose" with a parent`); if (p) { if (!J[p]) throw Error(`joint ${n} needs its parent ${p}`); add(p) } names.push(n) }
    Object.keys(J).forEach(add)
    this.bones = {}; this.parent = {}
    names.forEach(n => { const b = this.bones[n] = new THREE.Bone(), p = this.parent[n] = def.extra[n]?.parent ?? PARENT[n]; b.name = n; b.position.set(...J[n]); if (p) { b.position.sub(new V3(...J[p])); this.bones[p].add(b) } else this.root.add(b); b.userData.rest = b.position.clone() })
    const reach = def.kind !== 'quadruped' && ['armL', 'foreL', 'handL', 'armR', 'foreR', 'handR'].every(n => J[n])
    if (reach) for (const s of ['L', 'R']) for (const [b, to] of [['arm', 'fore'], ['fore', 'hand']]) { const n = b + s + '2', x = this.bones[n] = new THREE.Bone(); x.name = n; x.position.copy(this.bones[to + s].position); x.userData.rest = x.position.clone(); this.bones[b + s].add(x); names.push(n) }
    this.root.updateMatrixWorld(true)
    const list = names.map(n => this.bones[n]), index = Object.fromEntries(names.map((n, i) => [n, i])), skeleton = new THREE.Skeleton(list)
    this.box = new THREE.Box3(); this.headParts = []; this.faces = []; const covers = []
    for (const p of def.pieces) if (!p.noFace && p.parts) this.headParts.push(...p.parts.flat(9).filter(x => x && x.op !== 'paint' && ['head', 'jaw', 'neck'].includes(x.bone)).map(x => prepare({ ...x, blend: Math.max(1e-4, x.blend ?? p.blend ?? .04) })))
    const m0 = def.face.mouth?.jawOnly ? null : def.face.mouth, spot = m0?.at ?? [].concat(def.face.eyes?.at ?? [])[0]?.length ? (m0?.at ?? def.face.eyes.at[0]) : def.face.eyes?.at, home = spot && this.headParts.length ? def.pieces.filter(p => !p.noFace && p.parts?.flat(9).some(x => x?.bone === 'head')).map(p => [Math.abs(sdf(p.parts.flat(9).filter(x => x && x.op !== 'paint').map(x => prepare({ ...x, blend: Math.max(1e-4, x.blend ?? p.blend ?? .04) })), ...spot)), p]).sort((a, b) => a[0] - b[0])[0]?.[1] : null
    const mouth = this.lips = home && m0 ? planMouth(m0, (x, y, f, e) => this.project(x, y, f, e), (x, y, z) => sdf(this.headParts, x, y, z)) : null
    const ez = def.face.eyes, eyeZones = !ez ? [] : (Array.isArray(ez.at[0]) ? ez.at : [ez.at, [-ez.at[0], ez.at[1], ez.at[2]]]).map(q => [new V3(...q), Math.max(...[].concat(ez.size ?? .05))]), cheekZones = ez?.lids ? eyeZones : eyeZones.map(([c, r]) => [c, r * 1.3, .4]) // [middle, size, how much the distance in front counts]
    for (const p of def.pieces) {
      if (p.groom || p.beard || p.wisps) { // hair made of strands
        const c = { ...p.setup, bones: index, detail: quality.hair / (design.yarn ?? 1), solid: !!design.mats?.hair }, { geo, per } = p.groom ? groom(p.groom, c) : p.wisps ? wisps(p.wisps, c) : beard(p.beard, c), moves = p.beard && mouth && addShapes(geo, mouth, [], false, per), m = new THREE.SkinnedMesh(geo, mat('#ffffff', 'strand', { ...p, actor: 1, vertexColors: true }))
        m.bind(skeleton, new M4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.part = p.name ?? 'hair'; this.root.add(m); geo.computeBoundingBox(); this.box.union(geo.boundingBox); if (moves) { m.updateMorphTargets(); this.faces.push(m) } continue
      }
      const here = p === home && (mouth || def.face.eyes), W = mouth?.W
      const color = here && mouth || p.tint ? (q => { const f = here && mouth && mouthTint(mouth, (x, y, z) => eyeZones.some(([c, r]) => Math.hypot(x - c.x, y - c.y, z - c.z) < r * 1.3) && mouthDistance(mouth, x, y, z) > W * .06 ? 1 : sdf(this.headParts, x, y, z)); return (a, c) => { p.tint?.(a, c); f && f(a, c) } })() : null
      const { geo, paints } = sculptGeometry(here ? [p.parts, sockets(def.face.eyes), mouth?.parts ?? []] : p.parts, { blend: p.blend ?? .04, detail: p.detail ?? 1, bones: index, focus: here ? [...(mouth ? [{ at: mouth.O.toArray(), r: W * 1.9, cell: W * .075 }] : []), ...(def.face.eyes?.lids ? eyeZones.map(([q, r]) => ({ at: [q.x, q.y, q.z + r * .35], r: r * 1.12, cell: r * .085 })) : [])] : [], tint: color })
      // Never like a hand that hangs beside it, down to the thumb, nor like the head above it.
      if (sewn(p)) follow(geo, covers, new Set(names.flatMap((n, i) => { for (let b = n; b; b = this.parent[b]) if (/^(arm|wing|head)/.test(b)) return [i]; return [] }))); else covers.push(geo)
      if (here && design.facets) panes(geo, this.headParts, eyeZones, mouth)
      const moves = mouth && p.parts.flat(9).some(x => x?.bone === 'head') && addShapes(geo, mouth, cheekZones, ['nose', 'horns', 'glasses'].includes(p.name))
      if (here && eyeZones.length) { const P = geo.attributes.position, A = new Float32Array(P.count), q = new V3(); for (let i = 0; i < P.count; i++) { q.fromBufferAttribute(P, i); for (const [c, r] of eyeZones) A[i] = Math.max(A[i], smooth(1.45, 1.1, q.distanceTo(c) / r)) } geo.setAttribute('aCalm', new THREE.BufferAttribute(A, 1)) }
      if (here && mouth) { // the inside of the mouth is wet, and never takes the colors painted on the face
        const P = geo.attributes.position, deep = new Uint8Array(P.count), q = new V3(), skin = [], wet = [], I = geo.index.array; for (let i = 0; i < P.count; i++) { q.fromBufferAttribute(P, i); if (q.distanceTo(mouth.O) < W * 3.2 && q.clone().sub(mouth.O).dot(mouth.dir) < W * .3) deep[i] = (sdf(this.headParts, q.x, q.y, q.z) < -W * .11 || inMouth(mouth, q) > .5) && Math.abs(q.clone().sub(mouth.O).dot(mouth.up)) < mouth.tall * 1.4 && Math.abs(q.x - mouth.O.x) < W * 1.1 && !(eyeZones.some(([c, r]) => q.distanceTo(c) < r * 1.3) && mouthDistance(mouth, q.x, q.y, q.z) > W * .06) ? 1 : 0 }
        for (let i = 0; i < I.length; i += 3) (deep[I[i]] && deep[I[i + 1]] && deep[I[i + 2]] ? wet : skin).push(I[i], I[i + 1], I[i + 2])
        if (wet.length) { geo.setIndex(skin); const g = new THREE.BufferGeometry(); Object.assign(g.attributes, geo.attributes); g.morphAttributes = geo.morphAttributes; g.morphTargetsRelative = true; g.setIndex(wet); const x = new THREE.SkinnedMesh(g, mat('#ffffff', 'wet', { vertexColors: true, rough: .4, rim: 0, inside: true })); x.bind(skeleton, new M4()); x.frustumCulled = false; x.castShadow = x.receiveShadow = true; x.userData.part = 'mouth'; x.updateMorphTargets(); this.root.add(x); this.faces.push(x) }
      }
      const m = new THREE.SkinnedMesh(geo, mat('#ffffff', p.mat ?? 'skin', { ...p, actor: 1, vertexColors: true, paints }))
      if (here) this.skin = [geo, paints]
      m.bind(skeleton, new M4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.part = here ? 'face' : p.name ?? p.mat ?? 'skin'; this.root.add(m); if (moves) { m.updateMorphTargets(); this.faces.push(m) }
      const pile = design.mats?.[p.mat ?? 'skin'] === 'plush' ? design.pile : design.mats?.[p.mat ?? 'skin'] ? 0 : null, fluff = look.toon || look.clay || p.fluff === 0 && !pile ? 0 : pile ?? p.fluff ?? { fur: .012, wool: .003 }[p.mat] ?? 0
      const over = fluff ? def.pieces.filter(q => q !== p && q.parts && q.noFace && !['fur', 'wool', 'feather', 'hair'].includes(q.mat)).flatMap(q => q.parts.flat(9).filter(x => x && !x.op).map(x => Object.assign(prepare({ ...x, blend: Math.max(1e-4, x.blend ?? q.blend ?? .04) }), { nose: q.name === 'nose' }))) : []
      const coat = fluff && sculptGeometry(p.parts, { blend: p.blend ?? .04, detail: (p.detail ?? 1) * .5, bones: index, tint: p.tint }).geo // fur hides a coarser shape, which draws much faster
      if (fluff) { geo.setAttribute('aFluff', new THREE.BufferAttribute(this.bare(geo.attributes.position, def.face, over), 1)); m.userData.fluff = [pile ? 'plush' : p.mat, fluff, pile ? .5 : p.comb ?? 1, p.dense ?? 1] }
      if (coat) coat.setAttribute('aFluff', new THREE.BufferAttribute(this.bare(coat.attributes.position, def.face, over), 1)); const sways = coat && moves && addShapes(coat, mouth, cheekZones) // the coat opens with the mouth
      if (coat) for (let i = 1; i <= 5; i++) { const f = new THREE.SkinnedMesh(coat, mat('#ffffff', p.mat, { ...p, actor: 1, vertexColors: true, paints, shell: i / 5, fluff: fluff * this.box.union(geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox)).max.y, bump: 0 })); f.bind(skeleton, new M4()); f.receiveShadow = true; f.frustumCulled = false; this.root.add(f); if (sways) { f.updateMorphTargets(); this.faces.push(f) } }
      geo.computeBoundingBox(); this.box.union(geo.boundingBox)
    }
    if (reach) for (const g of new Map(this.root.children.filter(m => m.isSkinnedMesh).map(m => [m.geometry.attributes.skinIndex, m.geometry])).values()) elastic(g, J, index)
    this.height = this.box.max.y; this.length = Math.max(this.box.max.z - this.box.min.z, this.box.max.x - this.box.min.x)
    this.leg = J.legL ? Math.max(.05, J.legL[1] - J.footL[1]) : this.height * .4
    this.face(def.face)
    this.events = { walk: [], face: [], look: [], mood: [[-9, 'neutral']], act: [], hold: [], pose: [], breath: [], scale: 1 }; this.at0 = [0, 0, 0]; this.talk = null; this.ground = () => 0
  }

  // ---------------------------------------------------------------- face

  /** Fur grows everywhere except over the eyes and mouth. */
  /** How far a foot has to rise when it tips forward by this many degrees, so that the toes stay on the ground. */
  tiptoe(deg) {
    if (!this.sole) {
      const J = this.def.joints.footL, dots = this.sole = [], done = new Set()
      for (const m of this.root.children) { if (!m.isSkinnedMesh || done.has(m.geometry)) continue; done.add(m.geometry); const { position: P, skinIndex: I, skinWeight: W } = m.geometry.attributes, foot = m.skeleton.bones.indexOf(this.bones.footL); for (let i = 0; i < P.count; i++) if (I.array[i * 4] === foot && W.array[i * 4] > .6 && P.getY(i) < J[1]) dots.push([P.getY(i) - J[1], P.getZ(i) - J[2]]) }
    }
    const low = a => this.sole.reduce((m, [y, z]) => Math.min(m, y * Math.cos(a) - z * Math.sin(a)), 9); return this.sole.length ? low(0) - low(deg * rad) : 0
  }
  /** How long the coat may be at each point: short round the eyes and mouth, and pressed flat under straps, scarves and clothes. */
  bare(pos, f, over = []) {
    const out = new Float32Array(pos.count).fill(1), near = [], e = f.eyes, m = f.mouth, p = new V3()
    if (e) { const r = [].concat(e.size ?? .05); for (const a of Array.isArray(e.at[0]) ? e.at : [e.at, [-e.at[0], e.at[1], e.at[2]]]) near.push([new V3(...a), Math.max(...r) * 1.05, Math.max(...r) * 1.8]) }
    if (m) for (const u of [-.4, 0, .4]) near.push([new V3(m.at[0] + u * (m.width ?? .1), m.at[1], m.at[2]), (m.width ?? .1) * .34, (m.width ?? .1) * .9])
    for (let i = 0; i < out.length; i++) { p.fromBufferAttribute(pos, i); for (const [c, a, b] of near) out[i] = Math.min(out[i], smooth(a, b, p.distanceTo(c))); if (out[i] && this.lips) out[i] *= 1 - inMouth(this.lips, p); if (m && out[i] < .42) { const w = m.width ?? .1, [a, b, d] = this.lips ? coords(this.lips, p) : [9, 9, 9], lip = Math.hypot(Math.max(0, Math.abs(a) - 1), b, Math.max(0, -d - 1)); const free = near.slice(0, -3).reduce((k, [c, a]) => Math.min(k, smooth(a * 1.1, a * 1.5, p.distanceTo(c))), 1); if (free) out[i] = Math.max(out[i], .42 * free * smooth(.36, .6, lip) * smooth(-w * .16, -w * .08, sdf(this.headParts, p.x, p.y, p.z))) } /* but never inside the mouth */
      if (e && f.brows && f.brows.gap) { const s = [].concat(e.size ?? .05), at = Array.isArray(e.at[0]) ? e.at[0] : e.at, dx = Math.abs(Math.abs(p.x) - Math.abs(at[0])) / (s[0] * (f.brows.width ?? 1.15) * 1.25), dy = Math.abs(p.y - at[1] - (s[1] ?? s[0]) * f.brows.gap) / ((s[1] ?? s[0]) * .34); if (p.z > 0) out[i] = Math.min(out[i], mix(.25, 1, smooth(.75, 1.15, Math.hypot(dx, dy)))) } /* the coat is short under the brows, so that they lie close */
      if (over.length && out[i]) { const by = over.filter(q => p.x > q.lo[0] - .05 && p.x < q.hi[0] + .05 && p.y > q.lo[1] - .05 && p.y < q.hi[1] + .05 && p.z > q.lo[2] - .05 && p.z < q.hi[2] + .05); const worn = by.filter(q => !q.nose), nose = by.filter(q => q.nose); if (worn.length) out[i] *= smooth(.006, .034, sdf(worn, p.x, p.y, p.z)); if (nose.length) out[i] *= smooth(-.002, .009, sdf(nose, p.x, p.y, p.z)) } }
    return out
  }
  /** The color of the coat just above an eye. Below it is often a white cheek, and a white lid looks like an eye that is half open. */
  beside([X, Y, Z], [w, h]) {
    const [geo, paints] = this.skin, P = geo.attributes.position, C = geo.attributes.color, p = new V3(), c = new Color(), one = new Color(), sum = new Color(0, 0, 0); let n = 0
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i); const x = (p.x - X) / w, y = (p.y - Y) / h, d = Math.hypot(x, y); if (d < 1.3 || d > 1.7 || y < Math.abs(x) || p.z < Z - w) continue
      c.fromBufferAttribute(C, i); for (const q of paints) { const o = p.clone().applyMatrix4(q.m).length() - 1, k = Math.max(.001, q.c.w); c.lerp(one.setRGB(q.c.x, q.c.y, q.c.z), 1 - smooth(-k, k, o)) } sum.add(c); n++
    }
    return n ? sum.multiplyScalar(1 / n) : null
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
      const furry = !e.fluff || look.toon || look.clay ? 0 : design.mats?.fur === 'plush' ? .08 : design.mats?.fur ? 0 : e.fluff
      this.eyes = buildEyes({ ...e, fluff: furry }, put, e.fluff && this.skin ? p => this.beside(p, s) : null)
      at.forEach((p, i) => {
        const side = p[0] < 0 ? -1 : 1
        if (f.brows !== false) {
          const b = f.brows ?? {}, full = u => u < -.6 ? mix(.7, 1, (u + 1) / .4) : mix(1, .22, smooth(-.3, 1, u)), w = s[0] * (b.width ?? 1.15), th = s[1] * (b.size ?? .2), group = new THREE.Group(), moulded = !!design.mats?.hair, geo = buildBrow(b, w, th, moulded)
          if (side < 0) { geo.scale(-1, 1, 1); const I = geo.index.array; for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; geo.computeVertexNormals() }
          group.add(new THREE.Mesh(geo, mat('#ffffff', 'strand', { actor: 1, vertexColors: true }))); group.userData = { side, base: null }
          const c = new V3(p[0], p[1] + s[1] * (b.gap ?? 1.35), p[2]), q = this.project(0, 0, { ...frame, at: c, dir: new V3(Math.sin(side * (e.turn ?? 0) * rad), 0, Math.cos((e.turn ?? 0) * rad)) }, th * .35)
          put(group, q); group.rotation.y = side * ((e.turn ?? 0) + 12) * rad
          { const A = geo.attributes.position, tf = side * (e.turn ?? 0) * rad, fr = { ...frame, at: c, dir: new V3(Math.sin(tf), 0, Math.cos(tf)) }, ry = group.rotation.y, v = new V3(), up = new V3(0, 1, 0), base = this.project(0, 0, fr, 0); fr.right = new V3(Math.cos(tf), 0, -Math.sin(tf))
            for (let i = 0, n = moulded ? 1 : 3; i < A.count; i += n) { v.set(0, 0, 0); for (let j = 0; j < n; j++) v.add(new V3().fromBufferAttribute(A, i + j)); v.multiplyScalar(1 / n); if (moulded) v.z = -.17 * v.x * v.x / w; v.applyAxisAngle(up, ry);  const a = v.dot(fr.right), hit = this.project(a, v.y, fr, 0), gap = clamp(hit.sub(base).dot(fr.dir) - v.dot(fr.dir) + th * (moulded ? .12 : .26), -s[0] * 1.1, s[0] * .35), d = fr.dir.clone().multiplyScalar(gap).applyAxisAngle(up, -ry); for (let j = 0; j < n; j++) A.setXYZ(i + j, A.getX(i + j) + d.x, A.getY(i + j), A.getZ(i + j) + d.z) } if (moulded) geo.computeVertexNormals() }
           Object.assign(group.userData, { c, H, th, raise: b.raise, room: b.room ?? 1, size: s[1], frame: { ...frame, dir: new V3(Math.sin(side * (e.turn ?? 0) * rad), 0, Math.cos((e.turn ?? 0) * rad)) } }); group.children[0].castShadow = false; this.brows.push(group)
        }
      })
    }
    const m = f.mouth
    if (m) {
      this.mouth = { at: this.lips?.O ?? new V3(...m.at), H }
      if (this.lips) { const [up, low] = buildTeeth(m, this.lips), back = this.lips.O.clone().addScaledVector(this.lips.dir, -this.lips.W * 2.4); this.jaw = new THREE.Group(); this.jaw.position.copy(back).sub(H); low.position.copy(back).negate(); this.jaw.add(low); up.traverse(x => { if (x.isMesh && addShapes(x.geometry, this.lips, [], true)) { x.updateMorphTargets(); this.faces.push(x) } }); // the upper teeth stay behind the lip when it smiles
        up.position.copy(H).negate(); head.add(up, this.jaw) }
    }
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
  /** The recorded mouth shape at this moment. */
  spoken(t) { const m = this.talk?.mouth; if (!m) return null; const f = t * this.talk.fps, i = Math.floor(f), a = m[i], b = m[i + 1] ?? a; if (!a || !(a[0] + b[0] + a[4] + b[4] + a[3] > .03)) return null; const [open, wide, narrow, close, upper] = a.map((v, j) => mix(v, b[j], f - i)); return { open: open * .8, wide, narrow, close: Math.max(close, 1 - smooth(0, .1, open + upper)), upper: upper * .5 } }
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
    for (const b in this.def.relax ?? {}) rot(b, ...this.def.relax[b])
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
    for (const [t0, mood] of this.events.mood) if ((mood === 'surprised' || mood === 'afraid') && t > t0 && t < t0 + .9) { const u = t - t0, w = smooth(0, .09, u) * (1 - smooth(.2, .85, u)), low = smooth(0, .05, u) * (1 - smooth(.05, .16, u)); c.hips.y += c.L * (.09 * w - .06 * low) * (1 - go); if (!quad && !this.events.act.some(a => ['sit', 'sleep', 'lie'].includes(a.act) && env(a, t) > .1)) c.hips.z -= c.L * .1 * w * (1 - go); rot('chest', -9 * w); rot('head', -7 * w); if (!quad) for (const [s, k] of [['L', 1], ['R', -1]]) { rot('arm' + s, -14 * w, 0, k * 16 * w); rot('fore' + s, -26 * w) } this.start = w } else this.start = 0
    for (const a of this.events.act) { const w = env(a, t); if (w > .001) ACTS[a.act].f(c, w, t - a.t, a) }
    for (const p of this.events.pose) { const w = came(p.t, p.ease, t, true) * (1 - smooth(p.for - p.ease, p.for, t - p.t)); if (w > 0) for (const b in p.rot) rot(b, ...p.rot[b].map(x => (x ?? 0) * w)) }

    for (const n in B) { const r = P[n]; B[n].rotation.set(0, 0, 0); if (r) B[n].quaternion.setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ')) }
    this.root.quaternion.multiply(c.tilt)
    B.hips.position.copy(B.hips.userData.rest).add(c.hips); B.chest.position.copy(B.chest.userData.long ??= B.chest.position.clone()).multiplyScalar(1 + (c.long ?? 0))
    this.loose(t, c, acc, yaw, go, M)
    this.aim(t, c, talk)
    if (B.indexL) for (const [s, k] of [['L', 1], ['R', -1]]) { const held = this.events.hold.reduce((m, o) => o.by === s ? Math.max(m, smooth(o.t0 - .3, o.t0, t) * (1 - smooth(o.t1, o.t1 + .2, t))) : m, 0), idle = .1 * Math.sin(t * .9 + sd + k), g = c.grip?.[s], base = [.24 + idle, .36 + idle * .8, .18].map((v, i) => mix(mix(v, [.02, .05, -.1][i], talk * .7), [1, 1.1, .75][i], held)), [i1, r1, th] = base.map((v, i) => g ? mix(v, g[i], g[3]) : v); B['index' + s].rotation.z = -k * i1 * .9; B['index2' + s].rotation.z = -k * i1 * 1.15; B['fingers' + s].rotation.z = -k * r1 * .9; B['fingers2' + s].rotation.z = -k * r1 * 1.15; B['thumb' + s].rotation.set(0, -k * th, -k * th * .3) }
    this.root.updateMatrixWorld(true)
    this.limbs(t, c, ph, go, run, v)
    this.root.updateMatrixWorld(true)
    for (const o of this.events.hold) { const on = t >= o.t0 && t < o.t1; if (!on) continue
      const b = o.by === 'mouth' ? B.head : B['hand' + o.by] ?? B.head, p = new V3(...o.offset).multiplyScalar(S).applyAxisAngle(new V3(0, 1, 0), h); this.stage.held.set(o.object, o); o.shown = true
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
    if (!c.quad && !c.free) { // whoever bends down keeps the face up, so that it is never only the top of a head that is seen
      const H = this.bones.head, f = new V3(0, 0, 1).applyQuaternion(H.getWorldQuaternion(new Q())), down = Math.asin(clamp(-f.y, -1, 1)) + (f.x * Math.sin(this.s('h', t)) + f.z * Math.cos(this.s('h', t)) < 0 && f.y < 0 ? 2 * (Math.PI / 2 - Math.asin(clamp(-f.y, -1, 1))) : 0), over = down - .44; this.down = Math.min(down, .55)
      if (over > 0) { const r = new V3(1, 0, 0).applyAxisAngle(new V3(0, 1, 0), this.s('h', t)).applyQuaternion(H.parent.getWorldQuaternion(new Q()).invert()); H.quaternion.premultiply(new Q().setFromAxisAngle(r, -over * .82)); this.bones.head.updateMatrixWorld(true) }
    }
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
      const f = foot(chain[2], phase), o = c.foot[key]; if (o) { f.p.lerp(new V3(...o.p), o.w); f.a = mix(f.a, o.a ?? 0, o.w) }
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
      let carry; const k = s === 'L' ? 1 : -1; for (const b of ['fore' + s, 'hand' + s]) B[b].position.copy(B[b].userData.long ??= B[b].position.clone()); let len = (B['fore' + s].position.length() + B['hand' + s].position.length()) * S, sh = B['arm' + s].getWorldPosition(new V3())
      if (!quad) for (const o of this.events.hold) if (o.by === s && t > o.t0 - .3 && t < o.t1 + .2) carry = { local: [k * .1, -1 + o.raise, .35 + o.raise * .55], w: smooth(o.t0 - .3, o.t0, t) * (1 - smooth(o.t1, o.t1 + .2, t)) }
      for (const a of [carry, c.arm[s]]) if (a) { // a movement starts from the way something is carried, not from a hanging arm
        const target = a.world ? a.world.clone() : new V3(...a.local).multiplyScalar(len).applyQuaternion(rq).add(sh); if (a.world) { const d = target.clone().sub(sh); if (a.stretch && d.length() > len * .96) { const e = mix(1, Math.min(a.stretch, d.length() / len / .96), a.w); for (const b of ['fore' + s, 'hand' + s]) B[b].position.multiplyScalar(e); len *= e; this.root.updateMatrixWorld(true) } if (d.length() > len * .97) target.copy(sh).addScaledVector(d.normalize(), len * .97) } if (a.shake) target.add(new V3(...a.shake).multiplyScalar(len).applyQuaternion(rq))
        if (a.mouth && this.mouth) target.copy(B.head.localToWorld(this.mouth.at.clone().sub(this.mouth.H))).add(new V3(k * .035, -.05, a.mouth).multiplyScalar(S).applyQuaternion(rq))
        const pole = (a.pole ? new V3(...a.pole) : new V3(k * .55, -.7, -.6)).applyQuaternion(rq), q0 = [B['arm' + s].quaternion.clone(), B['fore' + s].quaternion.clone()]
        set('arm' + s, 'fore' + s, 'hand' + s, target, pole, a.w); B['arm' + s].updateMatrixWorld(true)
        if (a.w > .05 && !quad) this.clear(s, S, () => { B['arm' + s].quaternion.copy(q0[0]); B['fore' + s].quaternion.copy(q0[1]); set('arm' + s, 'fore' + s, 'hand' + s, target, pole, a.w); B['arm' + s].updateMatrixWorld(true) }, target) }
      if (B[`arm${s}2`]) { B[`arm${s}2`].position.copy(B['fore' + s].position); B[`fore${s}2`].position.copy(B['hand' + s].position) }
      const e = B['hand' + s].getWorldPosition(new V3()), f = B['fore' + s].getWorldPosition(new V3()); this.tips[s] = e.clone().add(e.clone().sub(f).normalize().multiplyScalar((this.def.palm ?? .05) * S))
    }
  }
  /** Hands and forearms stay outside the head: big cheeks push them away. */
  clear(s, S, again, target) {
    if (!this.headParts.length) return
    const B = this.bones, H = new V3(...this.def.joints.head), palm = this.def.palm ?? .05, at = (p, x = 0, y = 0, z = 0) => sdf(this.headParts, p.x + x, p.y + y, p.z + z)
    for (let i = 0; i < 5; i++) {
      const f = B['fore' + s].getWorldPosition(new V3()), h = B['hand' + s].getWorldPosition(new V3()), tip = h.clone().add(h.clone().sub(f).normalize().multiplyScalar(palm * S)); let worst = -.002, push = null
      for (const [u, m] of [[1, .55], [.72, .7], [.4, .6]]) {
        const p = B.head.worldToLocal(f.clone().lerp(tip, u)).add(H), d = at(p) - palm * m; if (d >= worst) continue
        const e = .008, g = new V3(at(p, e) - at(p, -e), at(p, 0, e) - at(p, 0, -e), at(p, 0, 0, e) - at(p, 0, 0, -e)).normalize().transformDirection(B.head.matrixWorld); worst = d; push = g.multiplyScalar(-d * S / Math.max(.45, u) * 1.15)
      }
      if (!push) return
      target.add(push); again()
    }
  }
  expression(t, c, talk, M) {
    const j = Math.floor(t / 2.7 + this.seed * .37), f = (t / 2.7 + this.seed * .37 - j) * 2.7, at = .4 + 1.6 * noise(j * 5.7, this.seed), lid = q => q < -.067 ? 0 : q < 0 ? smooth(-.067, 0, q) : q < .04 ? 1 : 1 - smooth(.04, .19, q), bl = lid(f - at), twice = noise(j * 9.1, 3) > .7 ? lid(f - at - .34) : 0, rest = t > this.stage.T - .8 || this.events.mood.some(([m]) => t > m - .1 && t < m + .7), shut = this.stage.calm || rest ? c.blink : clamp(Math.max(bl, twice, c.blink))
    const merry = c.merry ?? 0
    for (const e of this.eyes) { const wide = 1 - M[2] * 1.15; poseEye(e, this.eyeDir[0], this.eyeDir[1], mix(wide, -.2, shut), mix(-(e.userData.rest - M[3] * e.userData.smile) + merry * 1.95, merry > .5 ? 1 : -.06, shut), M[1] * (M[1] < 0 ? .5 : .3) * (1 - shut * .7)) }
    const tilt = M[1] > .3 ? M[1] : M[1] - clamp((this.down ?? 0) - .1, 0, .45) * .9 // seen from above, level brows would look angry
    for (const b of this.brows) { const { c: at0, H, th, frame, side, size } = b.userData; b.position.copy(this.project(0, 0, { ...frame, at: at0.clone().add(new V3(-side * Math.max(0, tilt) * size * .22, (M[0] * .5 * (M[0] > 0 ? b.userData.room : 1) - Math.max(0, tilt) * .3 + talk * .12) * size, 0)) }, th * .35 + (b.userData.raise ?? 0))).sub(H); b.rotation.z = side * tilt * 26 * rad }
    let blow = 0; for (const [a, b] of this.events.breath) blow = Math.max(blow, smooth(a - .2, a, t) * smooth(b + .25, b, t))
    const open = Math.max(blow * .7, M[5] * (1 - .5 * talk), talk * .8, c.mouth), round = talk > .05 ? noise(t * 7, this.seed) : .5, w = this.shape = Object.fromEntries(SHAPES.map(n => [n, 0]))
    if (this.bones.jaw) this.bones.jaw.rotation.x = open * 24 * rad
    const v = this.spoken?.(t); w.close = 1 - smooth(0, .16, open); w.open = open * .95
    if (v) { for (const k in v) w[k] = v[k]; w.open = Math.max(w.open * .25, v.open); w.close = Math.max(v.close ?? 0, 1 - smooth(0, .1, w.open + (v.upper ?? 0))) } else { w.narrow = talk * smooth(.45, .1, round) * .9; w.wide = talk * smooth(.55, .9, round) * .8 }
    const happy = Math.max(0, M[4]) * (1 - talk * .3), odd = this.def.face.crooked ?? .12; w.smileL = happy * (1 + odd); w.smileR = happy * (1 - odd); w.frown = Math.max(0, -M[4]) * (1 - talk * .3); w.wide += (M[6] - 1) * .8; if (w.wide < 0) { w.narrow -= w.wide; w.wide = 0 } if (M[4] > .8) w.upper = Math.max(w.upper, .25 * open)
    if (c.puff) { w.puff = c.puff * 1.5; w.narrow = Math.max(w.narrow, c.puff * .8); w.wide *= 1 - c.puff; w.smileL *= 1 - .6 * c.puff; w.smileR *= 1 - .6 * c.puff }
    for (const m of this.faces) SHAPES.forEach((n, i) => { m.morphTargetInfluences[i] = w[n] })
    if (this.jaw) { this.jaw.rotation.x = w.open * .16 * this.lips.gape; this.jaw.position.y = this.jaw.userData.y ??= this.jaw.position.y; this.jaw.position.y -= w.open * this.lips.W * .62 * this.lips.gape; this.jaw.position.z = (this.jaw.userData.z ??= this.jaw.position.z) - this.lips.W * .4 * (1 - smooth(0, .22, w.open)) }
  }
}
// Someone who sits, sleeps or holds a pose from the very first moment is already there when the scene opens.
const HELD = ['sit', 'crouch', 'kneel', 'sleep', 'lie', 'swim', 'hips', 'think', 'cover', 'hug'], came = (t0, ease, t, held) => held && t0 <= 0 ? 1 : smooth(0, ease, t - t0)
const env = (a, t) => came(a.t, a.ease ?? .3, t, HELD.includes(a.act)) * (1 - smooth(a.for - (a.ease ?? .3), a.for, t - a.t))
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

const grip = (c, s, g, w) => { (c.grip ??= {})[s] = [...g, w] }
const both = (c, f) => { f('L', 1); f('R', -1) }
export const ACTS = {
  wave: { time: 2, f: (c, w, u, a) => { const k = a.hand === 'L' ? 1 : -1; grip(c, a.hand, [-.05, -.05, -.35], w); c.arm[a.hand] = { local: [k * .45, .72, .3], shake: [.16 * Math.sin(u * 11), 0, 0], w }; c.rot('head', 0, 0, -k * 5 * w) } },
  point: { time: 2, f: (c, w, u, a) => { grip(c, a.hand, [-.02, 1.35, .9], w); const p = c.actor.stage.point(a.at, c.t, true); c.arm[a.hand] = p ? { world: p, w } : { local: [0, .05, .97], w }; c.rot('chest', 3 * w) } },
  reach: { time: 1.6, f: (c, w, u, a) => { grip(c, a.hand, [.05, .08, -.3], w); const p = c.actor.stage.point(a.at, c.t, true), k = a.hand === 'L' ? 1 : -1, J = c.actor.def.joints, high = p && !c.quad ? smooth(-.1, .5, (p.y - c.actor.root.position.y) / c.S / (J['arm' + a.hand]?.[1] ?? 1) - 1) : 0
    c.arm[a.hand] = p ? { world: p, w, stretch: 1.7 } : { local: [0, -.1, .92], w }; c.rot('chest', (16 - 13 * high) * w, -k * 17 * w, k * 7 * high * w); c.rot('head', 0, k * 9 * w)
    if (high && J.legL) { c.long = .16 * high * w; const up = c.actor.tiptoe(34 * high * w); c.hips.y += (up - c.L * .01 * high) * w; c.hips.z += c.L * .1 * w; for (const s of ['L', 'R']) c.foot['leg' + s] = { p: [J['foot' + s][0], J['foot' + s][1] + up, J['foot' + s][2]], a: 34 * high, w } } /* up on the toes */ if (a.both) c.arm[a.hand === 'L' ? 'R' : 'L'] = { ...c.arm[a.hand] } } },
  pickup: { time: 1.8, low: .4, f: (c, w, u, a) => { // the knees fold only as far as short legs can, and the back does the rest
    const J = c.actor.def.joints, short = c.L < c.actor.height * .3, p = a.at ? c.actor.stage.point(a.at, c.t, true) : null, h = c.actor.s('h', c.t), far = c.actor.height * .2 * c.S, R = c.actor.root.position
    c.hips.y -= c.L * (short ? .5 : .42) * w; c.hips.z -= c.L * .2 * w; c.rot('hips', (short ? 24 : 28) * w); c.rot('chest', 28 * w)
    c.arm[a.hand] = c.quad ? { local: [0, -.95, .3], w } : { world: p ?? new V3(R.x + Math.sin(h) * far, R.y + .03, R.z + Math.cos(h) * far), w, stretch: short ? 1.7 : 1.25 } } },
  cheer: { time: 2, f: (c, w, u) => { both(c, (s, k) => { grip(c, s, [1.25, 1.35, .8], w); c.arm[s] = { local: [k * .62, .74, .16], shake: [0, .08 * Math.sin(u * 13), 0], w } }); c.rot('chest', -7 * w); c.hips.y += c.L * .1 * Math.abs(Math.sin(u * 6.5)) * w; c.air = 1 } },
  clap: { time: 2, f: (c, w, u) => both(c, (s, k) => { c.arm[s] = { local: [-k * (.28 - .2 * Math.abs(Math.sin(u * 9))), -.2, .62], w } }) },
  shrug: { time: 1.5, f: (c, w) => { both(c, (s, k) => { grip(c, s, [-.02, 0, -.35], w); c.arm[s] = { local: [k * .5, -.42, .5], w } }); c.rot('head', 0, 0, 9 * w) } },
  think: { time: 2.4, f: (c, w, u, a) => { const k = a.hand === 'L' ? 1 : -1; c.arm[a.hand] = { local: [-k * .28, .16, .42], w }; c.rot('head', -4 * w, 0, k * 8 * w) } },
  hug: { time: 2.4, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [-k * .05, -.12, .8], w } }); c.rot('chest', 8 * w); c.rot('head', 6 * w, 0, 8 * w); if (c.actor.moodAt(c.t)[4] > .1) c.merry = Math.max(c.merry ?? 0, w); else c.blink = Math.max(c.blink, w) } },
  give: { time: 2, f: (c, w) => { both(c, (s, k) => { c.arm[s] = { local: [-k * .16, -.22, .82], w } }); c.rot('chest', 6 * w) } },
  blow: { time: 1.4, f: (c, w, u, a) => { // a whistle, a horn, a dandelion: breathe in, then blow with round cheeks
    const T = a.for, go = smooth(.26 * T, .36 * T, u) * (1 - smooth(.8 * T, .95 * T, u)); grip(c, a.hand, [.9, .35, .55], w); if (!c.quad) c.arm[a.hand] = { local: [0, .1, .6], mouth: .085, w, pole: [a.hand === 'L' ? 1.2 : -1.2, -.45, -.1] }
    c.rot('chest', (-9 * (1 - go) + 5 * go) * w); c.rot('head', (-5 * (1 - go) + 3 * go) * w); c.puff = go * w; c.merry = Math.max(c.merry ?? 0, .92 * go * w) } }, // eyes squeezed shut above round cheeks: anyone sees that this takes breath
  hips: { time: 3, f: (c, w) => both(c, (s, k) => { grip(c, s, [1.1, 1.2, .7], w); c.arm[s] = { local: [k * .16, -.58, .2], w, pole: [k * 1.4, .05, -.2] }; if (k > 0) { c.rot('chest', -5 * w); c.rot('head', -3 * w) } }) },
  cover: { time: 2, f: (c, w) => { both(c, (s, k) => { grip(c, s, [.05, .1, 0], w); c.arm[s] = { local: [-k * .16, .26, .42], w } }); c.rot('head', 14 * w) } },
  nod: { time: 1.1, f: (c, w, u) => c.rot('head', 13 * w * Math.sin(u * 11)) },
  shake: { time: 1.3, f: (c, w, u) => c.rot('head', 0, 20 * w * Math.sin(u * 11)) },
  tilt: { time: 2, f: (c, w) => c.rot('head', 0, 0, 16 * w) },
  bow: { time: 1.8, low: .3, f: (c, w) => { c.rot('hips', 30 * w); c.rot('chest', 22 * w); c.gaze = w } },
  laugh: { time: 2, f: (c, w, u) => { const s = Math.sin(u * 19); c.rot('chest', (-7 + 4 * s) * w); c.rot('head', (-11 + 4 * s) * w); c.hips.y += .015 * c.L * s * w; c.mouth = .6 * w * (.75 + .25 * s); c.merry = Math.max(c.merry ?? 0, w) } }, // the eyes close from below, into two happy arcs
  cry: { time: 3, low: .1, f: (c, w, u) => { c.rot('head', 20 * w); c.rot('chest', (10 + 2.5 * Math.sin(u * 13)) * w); if (!c.quad) both(c, (s, k) => { c.arm[s] = { local: [-k * .2, .28, .4], w } }); c.blink = Math.max(c.blink, .9 * w) } },
  startle: { time: .8, f: (c, w, u, a) => { // a small jump back with the ears up; what is in the hand is held away
    const T = a.for, k = smooth(0, .09, u) * (1 - smooth(.4 * T, T, u)), up = Math.sin(clamp(u / .24) * Math.PI); c.hips.y += c.L * (.16 * up - .1 * k); c.hips.z -= c.L * .3 * k; c.rot('chest', -11 * k); c.rot('head', -7 * k); if (up > .02) c.air = 1
    for (const [s, e] of [['L', 1], ['R', -1]]) { c.rot('ear' + s, -9 * k, 0, -e * 7 * k); if (!c.quad) c.arm[s] = { local: [e * .34, -.02, .62], w: k * .85 } } } },
  tremble: { time: 2, f: (c, w, u) => { c.hips.x += .012 * c.L * Math.sin(u * 47) * w; c.rot('head', 1.5 * Math.sin(u * 53) * w, 1.5 * Math.sin(u * 41) * w); c.hips.y -= .08 * c.L * w } },
  jump: { time: 1, f: (c, w, u, a) => { const T = a.for, n = u / T, up = clamp((n - .22) / .56), H = (a.high ?? .8) * c.L; c.hips.y += n < .22 || n > .78 ? -c.L * .24 * Math.sin((n < .22 ? n / .22 : (1 - n) / .22) * Math.PI) : 0; const y = 4 * up * (1 - up) * H; c.actor.root.position.y += y * c.S; c.air = 1; if (!c.quad) both(c, s => c.rot('arm' + s, -70 * Math.sin(up * 3.14))) } },
  sit: { time: 1e6, low: .28, f: (c, w, u, a) => { const J = c.actor.def.joints, seat = a.on !== undefined ? a.on / c.S : c.quad ? 0 : .02
    if (c.quad) { c.hips.y -= c.L * .62 * w; c.hips.z += c.L * .12 * w; c.rot('hips', -38 * w); c.rot('chest', 6 * w); c.rot('neck', 24 * w); c.rot('head', 10 * w); for (const s of ['L', 'R']) c.foot['leg' + s] = { p: [J['foot' + s][0] * 1.35, J['foot' + s][1], J['leg' + s][2] + c.L * .42], w }; if (J.tail1) c.rot('tail1', 40 * w) }
    else { const far = (p, q) => Math.hypot(...J[p].map((v, i) => v - J[q][i])), thigh = far('shinL', 'legL'), shin = far('footL', 'shinL'), hip = seat + (a.pad ?? c.L * .16), low = J.hips[1] - hip, hang = J.legL[1] - low - shin * .98; c.hips.y -= low * w; c.rot('hips', -5 * w); for (const s of ['L', 'R']) c.foot['leg' + s] = { p: [J['foot' + s][0], Math.max(J['foot' + s][1], hang), J['leg' + s][2] + (seat > c.L * .35 ? thigh * .99 : c.L * .86)], w } } } },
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
