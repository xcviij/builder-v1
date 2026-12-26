// Hands a finished scene over as plain numbers: shapes, materials, bones and where everything is in each frame.
// The film renderer (film3d.py) rebuilds it from these, so no program Claude wrote ever leaves this page.
import * as THREE from './three.module.js'
import { look, clamp, mix, noise, rng, smooth } from './kit.js'

const V3 = THREE.Vector3, hex = c => [c.r, c.g, c.b]
let blob = null

function material(m) {
  const d = m.userData.desc
  if (d) return { ...d, color: hex(m.color), glow: m.emissiveIntensity && m.emissive && hex(m.emissive).some(x => x > 0) ? m.emissiveIntensity : 0, emit: m.emissive ? hex(m.emissive) : null }
  return { kind: m.userData.kind ?? 'plain', color: m.color ? hex(m.color) : [.8, .8, .8], rough: m.roughness, metal: m.metalness, opacity: m.transparent ? m.opacity : 1, vertexColors: !!m.vertexColors, glow: m.isMeshBasicMaterial ? 1 : m.emissive && hex(m.emissive).some(x => x > 0) ? m.emissiveIntensity : 0, emit: m.emissive ? hex(m.emissive) : null }
}

/** Real strands of fur, each fixed to the skin under it. Its color is the color of the skin where it grows. */
function fur(geo, [kind, len, comb, dense], tall) {
  const A = geo.attributes, P = A.position.array, N = A.normal.array, Q = A.color.array, F = A.aFluff.array, SI = A.skinIndex?.array, SW = A.skinWeight?.array, I = geo.index.array, r = rng(9), n = I.length / 3, sum = new Float32Array(n), a = new V3(), b = new V3(), c = new V3(), L0 = len * tall * (kind === 'wool' ? 1.1 : 2), wool = kind === 'wool'; let total = 0
  for (let i = 0; i < n; i++) { const [x, y, z] = [I[i * 3] * 3, I[i * 3 + 1] * 3, I[i * 3 + 2] * 3]; a.set(P[x], P[x + 1], P[x + 2]); b.set(P[y], P[y + 1], P[y + 2]).sub(a); c.set(P[z], P[z + 1], P[z + 2]).sub(a); total += b.cross(c).length() / 2 * (F[I[i * 3]] > .03 ? 1 : 0); sum[i] = total }
  const wide = L0 * (wool ? .04 : .058), count = Math.min(wool ? 60000 : 130000, Math.round(total * (wool ? .35 : 2.4) * dense / (wide * L0 * .5))), rings = 4, V = count * rings * 2, pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), rest = new Float32Array(V * 3), col = new Float32Array(V * 3), si = SI && new Uint16Array(V * 4), sw = SI && new Float32Array(V * 4), idx = new Uint32Array(count * (rings - 1) * 6), p = new V3(), m = new V3(), d = new V3(), side = new V3(), q = new V3(); let v = 0, k = 0
  for (let s = 0; s < count; s++) {
    const x = r() * total; let lo = 0, hi = n - 1; while (lo < hi) { const h = lo + hi >> 1; sum[h] < x ? lo = h + 1 : hi = h } let u = r(), w = r(); if (u + w > 1) { u = 1 - u; w = 1 - w } const [i, j, l] = [I[lo * 3], I[lo * 3 + 1], I[lo * 3 + 2]], g = 1 - u - w, at = (T, o) => T[i * 3 + o] * g + T[j * 3 + o] * u + T[l * 3 + o] * w
    p.set(at(P, 0), at(P, 1), at(P, 2)); m.set(at(N, 0), at(N, 1), at(N, 2)).normalize(); const clump = noise(p.x / L0 * .55 + 7, p.y / L0 * .55 + p.z / L0 * .4), L = L0 * mix(.6, 1.25, r()) * mix(.8, 1.2, clump) * Math.min(1, F[i] * g + F[j] * u + F[l] * w)
    d.set((clump - .5) * .9 + (r() - .5) * .5, wool ? (r() - .5) * 1.6 : -1, wool ? (r() - .5) * 1.6 : -.35 + (r() - .5) * .5).multiplyScalar(comb).addScaledVector(m, wool ? .7 : .85); d.addScaledVector(m, Math.max(0, .3 - d.dot(m))).normalize(); side.crossVectors(d, m).addScaledVector(m, (r() - .5) * .8).normalize(); const tone = mix(.62, 1.3, r()) * mix(.88, 1.1, clump)
    for (let ring = 0; ring < rings; ring++) { const t = ring / (rings - 1), W = wide * (1 - t * .88) * .5; q.copy(p).addScaledVector(m, L * (.5 * t - .02)).addScaledVector(d, L * t * (.35 + .5 * t)); for (const e of [-1, 1]) { const o = v * 3; pos[o] = q.x + side.x * W * e; pos[o + 1] = q.y + side.y * W * e; pos[o + 2] = q.z + side.z * W * e; rest[o] = p.x; rest[o + 1] = p.y; rest[o + 2] = p.z; const f = tone * mix(.62, 1.12, t); for (let z = 0; z < 3; z++) { nor[o + z] = m.getComponent(z); col[o + z] = at(Q, z) * f } const big = g > u && g > w ? i : u > w ? j : l; if (SI) for (let z = 0; z < 4; z++) { si[v * 4 + z] = SI[big * 4 + z]; sw[v * 4 + z] = SW[big * 4 + z] } v++ }
      if (ring) { const o = v - 4; idx.set([o, o + 1, o + 2, o + 1, o + 3, o + 2], k); k += 6 } }
  }
  return { pos, nor, rest, col, idx, si, sw }
}

export function pack(film, spec, fps, only) {
  film.load(spec)
  const parts = [], out = { fps, frames: Math.max(1, Math.round(film.T * fps)), look: { ...look }, style: spec.style, meshes: [], mats: [], rigs: [], lamps: [], clouds: [], sky: film.skyInfo, cams: [], size: [film.w, film.h], inside: film.kit.inside ?? null }
  let at = 0
  const put = a => { const n = a.byteLength; parts.push(new Uint8Array(a.buffer, a.byteOffset, n)); const r = [at, a.length, a instanceof Float32Array ? 'f4' : a instanceof Uint16Array ? 'u2' : a instanceof Uint32Array ? 'u4' : 'u1']; at += n; if (at % 4) { const p = 4 - at % 4; parts.push(new Uint8Array(p)); at += p } return r }
  const f32 = a => a instanceof Float32Array ? a : Float32Array.from(a), geos = new Map(), mats = new Map(), tracks = []
  const geoOf = g => { if (!geos.has(g)) { const A = g.attributes, e = { pos: put(f32(A.position.array)), nor: A.normal && put(f32(A.normal.array)), col: A.color && put(f32(A.color.array)), idx: g.index && put(Uint32Array.from(g.index.array)) }
    if (A.skinIndex) { e.si = put(Uint16Array.from(A.skinIndex.array)); e.sw = put(f32(A.skinWeight.array)) } if (A.aFluff) e.fluff = put(f32(A.aFluff.array))
    if (g.morphAttributes.position) e.morphs = g.morphAttributes.position.map((m, i) => [m.name || 'm' + i, put(f32(m.array))]); geos.set(g, e) } return geos.get(g) }
  const matOf = m => { if (!mats.has(m)) { mats.set(m, out.mats.length); out.mats.push(material(m)) } return mats.get(m) }

  const list = only ?? [...Array(out.frames).keys()].map(i => i / fps), N = list.length; out.frames = N
  // A part that turns inside something stretched, such as a lid in a tall eye, is skewed. Blender only keeps that when the part hangs from the stretched thing.
  const holders = new Map(), even = v => Math.max(Math.abs(v.x - v.y), Math.abs(v.y - v.z)) < 1e-3 * Math.abs(v.x), back = new THREE.Matrix4()
  const holder = o => { let best = null; for (let a = o.parent; a; a = a.parent) { if (a.userData.node) { best = a; break } if (!even(a.scale)) best = a } if (!best) return null; if (!holders.has(best)) holders.set(best, { i: holders.size, o: best, M: new Float32Array(N * 16) }); return holders.get(best) }
  const seen = new Map(), lamps = [], clouds = [], rigs = new Map(); film.act(list[0])
  const visit = () => film.scene.traverse(o => {
    if (seen.has(o) || o === film.dome) return
    if (o.isPointLight || o.isSpotLight) { seen.set(o, 1); lamps.push({ o, pos: new Float32Array(N * 3), pow: new Float32Array(N), color: hex(o.color), reach: o.distance }); return }
    if (!o.isMesh || (o.material.userData.desc?.shell)) return
    seen.set(o, 1)
    if (o.userData.cloud) { clouds.push({ o, rows: [] }); return }
    const e = { ...geoOf(o.geometry), mat: matOf(o.material), name: o.name || '', water: !!o.userData.water, solid: !!o.userData.solid, part: o.userData.part ?? '' }
    if (o.isInstancedMesh) { e.inst = put(o.instanceMatrix.array.slice(0, o.count * 16)); if (o.instanceColor) e.instCol = put(f32(o.instanceColor.array.slice(0, o.count * 3))) }
    if (o.userData.fluff && !spec.quick) { const f = fur(o.geometry, o.userData.fluff, 1), M = { ...out.mats[e.mat], strand: 1 }; e.coat = 1; out.mats.push(M); out.meshes.push({ pos: put(f.pos), nor: put(f.nor), rest: put(f.rest), col: put(f.col), idx: put(f.idx), ...(f.si ? { si: put(f.si), sw: put(f.sw) } : {}), mat: out.mats.length - 1, name: '', part: 'fur', water: false, solid: false, ...(o.isSkinnedMesh ? { rig: rigs.get(o.skeleton)?.i ?? rigs.size } : {}), follows: e }) }
    if (o.isSkinnedMesh) { let r = rigs.get(o.skeleton); if (!r) { r = { i: rigs.size, sk: o.skeleton, root: o.parent, M: new Float32Array(N * o.skeleton.bones.length * 16) }; rigs.set(o.skeleton, r) } e.rig = r.i }
    if (o.userData.glint) e.glint = new Float32Array(N * 5); if (o.morphTargetInfluences) e.w = new Float32Array(N * o.morphTargetInfluences.length)
    const h = o.isSkinnedMesh ? null : holder(o); if (h) e.holder = h.i
    out.meshes.push(e); tracks.push({ o, e, M: new Float32Array(N * 16), L: h && new Float32Array(N * 16), h, vis: new Uint8Array(N) })
  })
  const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true }
  list.forEach((t0, f) => {
    const t = look.hold ? Math.floor(t0 * 30 / look.hold + 1e-4) * look.hold / 30 : t0
    film.act(t); const c = film.camAt(t0), k = film.cam; k.position.copy(c.pos); k.fov = c.fov; k.updateProjectionMatrix(); k.lookAt(c.at); k.updateMatrixWorld()
    const s = film.shotAt(t0); out.cams.push([...k.matrixWorld.elements.map(x => +x.toFixed(6)), +c.fov.toFixed(4), +c.focus.toFixed(4), s?.i ?? 0, +(c.H ?? 4).toFixed(3), c.big ? 1 : 0])
    if (film.air) film.air.userData.step(t0, c); film.now = t; for (const e of film.effects) e.step(t, k)
    film.scene.updateMatrixWorld(true); visit()
    for (const h of holders.values()) h.M.set(h.o.matrixWorld.elements, f * 16)
    for (const { o, e, M, L, h, vis } of tracks) { M.set(o.matrixWorld.elements, f * 16); if (h) L.set(back.copy(h.o.matrixWorld).invert().multiply(o.matrixWorld).elements, f * 16); vis[f] = shown(o) ? 1 : 0; if (e.glint) e.glint.set(o.userData.glint(k), f * 5); if (e.w) e.w.set(o.morphTargetInfluences, f * o.morphTargetInfluences.length) }
    for (const r of rigs.values()) r.sk.bones.forEach((b, i) => r.M.set(b.matrixWorld.elements, (f * r.sk.bones.length + i) * 16))
    for (const l of lamps) { l.o.getWorldPosition(new V3()).toArray(l.pos, f * 3); l.pow[f] = shown(l.o) ? l.o.intensity : 0 }
    for (const q of clouds) q.rows[f] = shown(q.o) ? q.o.userData.cloud() : null
  })
  for (const { e, M, L, vis } of tracks) { if (L) e.L = put(L); let same = true; for (let i = 16; i < M.length && same; i++) if (Math.abs(M[i] - M[i % 16]) > 1e-6) same = false; e.M = put(same ? M.slice(0, 16) : M); e.still = same; e.vis = vis.every(x => x) ? 1 : vis.some(x => x) ? put(vis) : 0; if (e.w) e.w = put(e.w); if (e.glint) e.glint = put(e.glint) }
  for (const e of out.meshes) if (e.follows) { const f = e.follows; delete e.follows; Object.assign(e, { M: f.M, still: f.still, vis: f.vis }, f.L ? { L: f.L, holder: f.holder } : {}) }
  for (const r of rigs.values()) out.rigs.push({ name: r.root.name || 'actor', bones: r.sk.bones.map(b => b.name), parents: r.sk.bones.map(b => r.sk.bones.indexOf(b.parent)), rest: put(f32(r.sk.boneInverses.flatMap(m => m.elements))), M: put(r.M) })
  out.holders = [...holders.values()].map(h => put(h.M))
  for (const l of lamps) out.lamps.push({ color: l.color, reach: l.reach, pos: put(l.pos), pow: put(l.pow) })
  for (const q of clouds) { const w = q.rows.map(r => r ? r.length / 8 : 0); out.clouds.push({ shape: q.o.userData.shape, adds: !!q.o.userData.adds, size: q.o.userData.size ?? null, counts: w, data: put(Float32Array.from(q.rows.flatMap(r => r ? [...r] : []))) }) }
  out.talking = Object.fromEntries(film.list.map(a => [a.name, a.tall]))
  { // how bright the preview is in a few of its shots, which the film renderer then matches
    const small = document.createElement('canvas'); small.width = 64; small.height = 36; const c = small.getContext('2d', { willReadFrequently: true }), mid = N < 4 ? [0] : film.shots.slice(0, 3).map(s => clamp(Math.round(mix(s.t, s.end, .5) * fps), 0, N - 1))
    out.bright = mid.map(f => { film.render(list[f]); c.drawImage(film.r.domElement, 0, 0, 64, 36); const d = c.getImageData(0, 0, 64, 36).data; let s = 0; for (let j = 0; j < d.length; j += 4) s += d[j] * .2126 + d[j + 1] * .7152 + d[j + 2] * .0722; return [f, +(s / (d.length / 4) / 255).toFixed(4)] })
  }
  blob = new Uint8Array(at); let i = 0; for (const p of parts) { blob.set(p, i); i += p.length }
  return { json: JSON.stringify(out), bytes: at }
}
export function chunk(i, size) { const a = blob.subarray(i * size, (i + 1) * size); let s = ''; for (let j = 0; j < a.length; j += 32768) s += String.fromCharCode.apply(null, a.subarray(j, j + 32768)); return btoa(s) }
