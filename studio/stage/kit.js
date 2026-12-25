// The building kit: sculpting, materials, nature and buildings. Everything is a pure function of its inputs.
import * as THREE from './three.module.js'

const { Vector3: V3, Color } = THREE
export const time = { value: 0 }
const rimColor = { value: new Color('#9fc4ff') }, rimPower = { value: .35 }, keyLight = { value: new Color('#000') }
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-6)); return t * t * (3 - 2 * t) }
export const rng = (seed = 1) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
export const noise = (x, y = 0) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) }
export const fbm = (x, y = 0, n = 4) => { let s = 0, a = .5; for (let i = 0; i < n; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= .5 } return s }

// ------------------------------------------------------------ looks: one table drives materials and the camera

export const LOOKS = {
  storybook: { paint: 3, paper: .5, sat: 1.12, contrast: 1.02, ao: .75, bloom: .25, dof: .6, outline: .22, ink: '#4a3328' },
  cinematic: { sat: 1.02, contrast: 1.12, ao: 1, bloom: .4, dof: 1.3, vignette: .4, grain: .02 },
  animated: { sat: 1.03, contrast: 1.02, ao: .8, bloom: .32, dof: .9, vignette: .15 },
  anime: { toon: [.5, .82, 1], sat: 1.22, contrast: 1.03, ao: .35, bloom: .5, dof: .4, outline: .75, ink: '#35253a' },
  comic: { toon: [.3, .7, 1], sat: 1.25, contrast: 1.18, ao: .3, bloom: .1, dof: 0, outline: 1.3, ink: '#120d14', halftone: .55 },
  clay: { clay: 1, sat: 1.1, contrast: 1.05, ao: 1.1, bloom: .15, dof: 1.6, vignette: .25, hold: 2 },
  noir: { mono: 1, sat: 0, contrast: 1.45, ao: 1.1, bloom: .5, dof: .8, vignette: .6, grain: .05 },
  pixel: { pixel: 200, toon: [.45, .75, 1], sat: 1.2, contrast: 1.08, ao: .4, bloom: .1, dof: 0, hold: 2 },
}
export const look = { ...LOOKS.animated }

// ------------------------------------------------------------ materials

const NOISE = `
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`
//        roughness, metalness, noise size, color variation, bump, stretch, rim
const KINDS = {
  plain: [.6, 0, 6, .05, 0, [1, 1, 1], .6], skin: [.55, 0, 40, .035, .1, [1, 1, 1], 1], fur: [.95, 0, 60, .1, .3, [1, .3, 1], 1],
  feather: [.8, 0, 38, .14, .5, [1, .3, 1], 1.2], scale: [.42, 0, 30, .2, .55, [1, 1, 1], .8], cloth: [.92, 0, 160, .08, .55, [1, .3, 1], .9],
  wool: [1, 0, 60, .14, .6, [1, .6, 1], .8], leather: [.55, 0, 45, .1, .4, [1, 1, 1], .5], rubber: [.3, 0, 8, .03, 0, [1, 1, 1], .5],
  hair: [.65, 0, 60, .16, .6, [1, .12, 1], .6], wood: [.75, 0, 9, .24, .5, [2.4, .22, 2.4], .3], stone: [.95, 0, 5, .24, .9, [1, 1, 1], .3],
  plaster: [.95, 0, 4, .09, .3, [1, 1, 1], .2], metal: [.32, .9, 14, .07, .1, [1, 1, 1], .3], gold: [.25, 1, 14, .05, .05, [1, 1, 1], .3],
  leaf: [.7, 0, 5, .2, .2, [1, 1, 1], .25], earth: [1, 0, 2.2, .24, .7, [1, 1, 1], .2], snow: [.75, 0, 3, .05, .35, [1, 1, 1], .5],
  sand: [1, 0, 9, .1, .5, [1, 1, 1], .2], glass: [.06, 0, 3, 0, 0, [1, 1, 1], .8], food: [.5, 0, 22, .12, .3, [1, 1, 1], .5],
}
const ramps = {}
const ramp = steps => ramps[steps] ??= (() => { const d = new Uint8Array(64 * 4); for (let i = 0; i < 64; i++) { const x = i / 63, v = x < .42 ? steps[0] : x < .62 ? steps[1] : steps[2]; d.set([v * 255, v * 255, v * 255, 255], i * 4) } const t = new THREE.DataTexture(d, 64, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t })()

/** mat('#c84', 'fur', {glow, opacity, double, wind, paints}) */
export function mat(color = '#cccccc', kind = 'plain', o = {}) {
  const [rough, metal, size, vary, bump, stretch, rim] = KINDS[kind] ?? KINDS.plain
  const p = { color: new Color(color), vertexColors: !!o.vertexColors, side: o.double || kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide }
  if (o.glow) { p.emissive = new Color(color); p.emissiveIntensity = o.glow }
  const alpha = o.opacity ?? (kind === 'glass' ? .35 : 1)
  if (alpha < 1) { p.transparent = true; p.opacity = alpha; p.depthWrite = false }
  const toon = look.toon && metal < .5
  const m = toon ? new THREE.MeshToonMaterial({ ...p, gradientMap: ramp(look.toon) })
    : rough >= .9 && !look.clay && o.rough === undefined ? new THREE.MeshLambertMaterial(p) // matte things need no reflections
    : new THREE.MeshStandardMaterial({ ...p, roughness: o.rough ?? (look.clay ? Math.max(.62, rough * .8) : rough), metalness: look.clay ? 0 : metal })
  const puff = alpha < .5 && kind !== 'glass' // smoke, steam and mist have soft edges
  const paints = (o.paints ?? []).slice(0, 16), amount = toon ? .3 : 1
  const u = {
    uT: time, uKey: keyLight, uRimC: rimColor, uRimP: rimPower, uSize: { value: size / (o.scale ?? 1) }, uVary: { value: vary * amount * (o.vary ?? 1) },
    uBump: { value: (look.clay ? .5 : bump * amount) * (o.bump ?? 1) }, uStretch: { value: new V3(...stretch) }, uRim: { value: (o.rim ?? rim) * (toon ? .5 : 1) },
    uWind: { value: o.wind ?? 0 }, uShell: { value: o.shell ?? 0 }, uFluff: { value: o.fluff ?? 0 }, uStrand: { value: o.strand ?? 330 }, uPM: { value: paints.map(x => x.m) }, uPC: { value: paints.map(x => x.c) },
  }
  m.userData.kind = kind
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;varying vec3 vPlain;uniform float uT,uWind,uShell,uFluff;' + (o.shell ? 'attribute float aFluff;varying float vFl;' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vObj=position;vPlain=normalize(normalMatrix*normal);${o.shell ? 'vFl=aFluff;transformed+=(normal*uFluff*uShell+vec3(0.,-.4,0.)*uFluff*uShell*uShell)*aFluff;' : ''}
${o.wind ? `vec3 wp=(modelMatrix*vec4(transformed,1.)).xyz;
#ifdef USE_INSTANCING
wp=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
#endif
float sw=sin(uT*1.6+wp.x*.7+wp.z*.5)+.5*sin(uT*3.7+wp.x*2.1+wp.y*1.7);
transformed.xz+=uWind*sw*vec2(1.,.6)*${o.stem ? 'max(0.,position.y)*max(0.,position.y)' : '1.'};` : ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj,vPlain;uniform vec3 uRimC,uStretch,uKey;uniform float uRimP,uSize,uVary,uBump,uRim,uShell,uStrand;${o.shell ? 'varying float vFl;' : ''}
${paints.length ? `uniform mat4 uPM[${paints.length}];uniform vec4 uPC[${paints.length}];` : ''}${NOISE}
${kind === 'scale' ? 'float gr(vec3 q){vec3 a=fract(q)-.5,b=fract(q+.5)-.5;return .25+1.1*sqrt(min(dot(a,a),dot(b,b)))*-1.+.45;}' : 'float gr(vec3 q){return n3(q)*.65+n3(q*2.7)*.35;}'}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${o.shell ? 'float hair=n3(vObj*uStrand)*.75+n3(vObj*uStrand*.31)*.35;if(vFl<.06||hair<.32+uShell*.46)discard;' : ''}
vec3 q=vObj*uSize*uStretch;float grain=gr(q);
${paints.length ? `for(int i=0;i<${paints.length};i++){float d=length((uPM[i]*vec4(vObj,1.)).xyz)-1.;float w=uPC[i].a+fwidth(d);diffuseColor.rgb=mix(uPC[i].rgb,diffuseColor.rgb,smoothstep(-w,w,d+(grain-.5)*${kind === 'fur' ? '.18' : '0.'}));}` : ''}
diffuseColor.rgb*=1.+(grain-.5)*2.*uVary;${o.shell ? 'diffuseColor.rgb*=.72+.42*uShell;' : o.fluff ? 'diffuseColor.rgb*=.8;' : ''}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${kind === 'leaf' && o.rim === 0 ? 'normal=normalize(vNormal);' : ''}`) // light passes through leaves, so both sides are lit alike
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if(uBump>0.){float far=smoothstep(1.2,.25,fwidth(q.x)+fwidth(q.y)+fwidth(q.z));vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);${rough < .8 ? 'vec3 q1=q+dFdx(q),q2=q+dFdy(q);float hx=gr(q1)-grain,hy=gr(q2)-grain;' : 'float hx=dFdx(grain),hy=dFdy(grain);'}
vec3 r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1);normal=normalize(abs(det)*normal-sign(det)*(hx*r1+hy*r2)*uBump*far*.25/uSize*2.+normal*1e-7);if(!(dot(normal,normal)>.5))normal=normalize(vNormal);}`)
      .replace('#include <opaque_fragment>', `float fr=pow(1.-saturate(dot(normalize(vViewPosition),normalize(vPlain)*(gl_FrontFacing?1.:-1.))),3.);
outgoingLight+=(uRimC*.6+diffuseColor.rgb*.8)*fr*uRim*uRimP;${o.actor ? 'outgoingLight+=diffuseColor.rgb*uKey*(.3+.7*saturate(dot(normalize(vViewPosition),normal)));' : ''}
${puff ? 'float face=abs(dot(normalize(vViewPosition),normalize(vPlain)));diffuseColor.a*=face*face*1.5;' : ''}
#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => [kind, paints.length, !!o.wind, !!o.stem, !!toon, !!o.shell, !!o.fluff, puff, o.rim === 0, !!o.actor].join()
  return m
}
export const setRim = (c, p) => { rimColor.value.set(c); rimPower.value = p }
/** A soft light from the camera's side that only falls on characters, so faces stay readable in the dark. */
export const setKey = (c, p) => keyLight.value.set(c).lerp(new Color('#fff'), .5).multiplyScalar(p)

// ------------------------------------------------------------ sculpting: soft shapes that melt together

const rad = Math.PI / 180, arr = (v, d) => Array.isArray(v) ? v : [v ?? d, v ?? d, v ?? d]
function prepare(p) {
  const o = { op: p.op ?? 'add', shape: p.shape ?? 'ball', k: p.blend, bone: p.bone, color: new Color(p.color ?? '#cccccc'), soft: p.soft ?? .01, g: p.grow ?? 0, src: p }
  if (o.shape === 'limb') {
    o.a = p.from; o.b = p.to; o.r0 = (p.r0 ?? p.r ?? .1) + o.g; o.r1 = (p.r1 ?? p.r ?? o.r0 - o.g) + o.g
    o.d = [o.b[0] - o.a[0], o.b[1] - o.a[1], o.b[2] - o.a[2]]; o.dd = o.d[0] ** 2 + o.d[1] ** 2 + o.d[2] ** 2 || 1e-9
    o.lo = [0, 1, 2].map(i => Math.min(o.a[i] - o.r0, o.b[i] - o.r1)); o.hi = [0, 1, 2].map(i => Math.max(o.a[i] + o.r0, o.b[i] + o.r1))
  } else {
    o.c = p.at ?? [0, 0, 0]
    o.s = arr(p.size ?? p.r, .1).map(x => Math.max(.002, x + o.g)); o.round = Math.min(p.round ?? .02, ...o.s)
    if (p.rot) { const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...p.rot.map(x => x * rad))); o.m = m.transpose().elements }
    const R = o.shape === 'ring' ? o.s[0] + o.s[1] : Math.hypot(...o.s)
    const e = p.rot || o.shape === 'ring' ? [R, R, R] : o.s
    o.lo = o.c.map((v, i) => v - e[i]); o.hi = o.c.map((v, i) => v + e[i])
  }
  if (![...o.lo, ...o.hi].every(Number.isFinite)) throw Error('sculpt: a part has a missing or invalid position or size: ' + JSON.stringify(p).slice(0, 200))
  return o
}
function dist(o, x, y, z) {
  if (o.shape === 'limb') {
    const px = x - o.a[0], py = y - o.a[1], pz = z - o.a[2], t = clamp((px * o.d[0] + py * o.d[1] + pz * o.d[2]) / o.dd)
    return Math.hypot(px - o.d[0] * t, py - o.d[1] * t, pz - o.d[2] * t) - (o.r0 + (o.r1 - o.r0) * t)
  }
  let a = x - o.c[0], b = y - o.c[1], c = z - o.c[2]
  if (o.m) { const m = o.m;[a, b, c] = [m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c] }
  const [sx, sy, sz] = o.s
  if (o.shape === 'box') {
    const r = o.round, qx = Math.abs(a) - sx + r, qy = Math.abs(b) - sy + r, qz = Math.abs(c) - sz + r
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
  }
  if (o.shape === 'ring') return Math.hypot(Math.hypot(a, c) - sx, b) - sy
  const k0 = Math.hypot(a / sx, b / sy, c / sz), k1 = Math.hypot(a / (sx * sx), b / (sy * sy), c / (sz * sz))
  return k1 < 1e-9 ? -Math.min(sx, sy, sz) : k0 * (k0 - 1) / k1
}
export function field(parts, x, y, z) {
  let d = 1e3
  for (const o of parts) {
    if (o.op === 'paint') continue
    const e = dist(o, x, y, z), k = o.k
    if (o.op === 'cut') { const h = Math.max(k - Math.abs(d + e), 0) / k; d = Math.max(d, -e) + h * h * k / 4 }
    else { const h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k / 4 }
  }
  return d
}
/** Turns parts into a mesh with colors, and optionally weights for a skeleton. */
export function sculptGeometry(list, { blend = .04, detail = 1, bones } = {}) {
  const parts = list.flat(9).filter(Boolean).map(p => prepare({ ...p, blend: Math.max(1e-4, p.blend ?? blend) }))
  const solid = parts.filter(p => p.op === 'add')
  if (!solid.length) throw Error('sculpt: there is no solid part')
  const lo = [0, 1, 2].map(i => Math.min(...solid.map(p => p.lo[i]))), hi = [0, 1, 2].map(i => Math.max(...solid.map(p => p.hi[i])))
  const span = Math.max(...hi.map((v, i) => v - lo[i])), cell = span / clamp(Math.round(88 * detail), 24, 170), pad = cell * 3 + .25 * Math.max(...parts.map(p => p.k))
  const n = lo.map((v, i) => Math.ceil((hi[i] - v + 2 * pad) / cell) + 1), o = lo.map(v => v - pad), [nx, ny, nz] = n
  const F = new Float32Array(nx * ny * nz).fill(1e3), B = 6, reach = B * cell * .87 * 1.7 + Math.max(...parts.map(p => p.k))
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const near = parts.filter(p => { // only parts that can matter inside this block
      let s = 0; for (let a = 0; a < 3; a++) { const c = o[a] + ([i, j, k][a] + B / 2) * cell; s = Math.max(s, p.lo[a] - c, c - p.hi[a]) } return s < reach })
    if (!near.some(p => p.op === 'add')) continue
    const c = field(near, o[0] + (i + B / 2) * cell, o[1] + (j + B / 2) * cell, o[2] + (k + B / 2) * cell), far = Math.abs(c) > reach * 1.4
    for (let z = k; z < Math.min(nz, k + B); z++) for (let y = j; y < Math.min(ny, j + B); y++) for (let x = i; x < Math.min(nx, i + B); x++)
      F[x + nx * (y + ny * z)] = far ? c : field(near, o[0] + x * cell, o[1] + y * cell, o[2] + z * cell)
  }
  const id = new Int32Array(F.length).fill(-1), pos = [], idx = [], st = [1, nx, nx * ny]
  const ED = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], C = [...Array(8).keys()].map(i => [i & 1, i >> 1 & 1, i >> 2 & 1]), co = C.map(c => c[0] + nx * c[1] + nx * ny * c[2])
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const b = x + nx * (y + ny * z); let m = 0; for (let i = 0; i < 8; i++) if (F[b + co[i]] < 0) m |= 1 << i
    if (m === 0 || m === 255) continue
    let sx = 0, sy = 0, sz = 0, c = 0
    for (const [p, q] of ED) { const a = F[b + co[p]], e = F[b + co[q]]; if (a < 0 === e < 0) continue; const t = a / (a - e); sx += mix(C[p][0], C[q][0], t); sy += mix(C[p][1], C[q][1], t); sz += mix(C[p][2], C[q][2], t); c++ }
    id[b] = pos.length / 3; pos.push(o[0] + (x + sx / c) * cell, o[1] + (y + sy / c) * cell, o[2] + (z + sz / c) * cell)
  }
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const b = x + nx * (y + ny * z), a = F[b] < 0
    for (let ax = 0; ax < 3; ax++) {
      if (a === F[b + st[ax]] < 0) continue
      const u = st[(ax + 1) % 3], v = st[(ax + 2) % 3], q = [id[b], id[b - u], id[b - u - v], id[b - v]]
      if (q.includes(-1)) continue
      a ? idx.push(q[0], q[1], q[2], q[0], q[2], q[3]) : idx.push(q[0], q[2], q[1], q[0], q[3], q[2])
    }
  }
  if (!pos.length) throw Error('sculpt: the shape is empty, or too thin to see')
  const N = pos.length / 3, nor = new Float32Array(N * 3), col = new Float32Array(N * 3), si = new Uint16Array(N * 4), sw = new Float32Array(N * 4), e = cell * .6
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]
    const g = [field(parts, x + e, y, z) - field(parts, x - e, y, z), field(parts, x, y + e, z) - field(parts, x, y - e, z), field(parts, x, y, z + e) - field(parts, x, y, z - e)], l = Math.hypot(...g) || 1
    nor.set(g.map(v => v / l), i * 3)
    const ds = solid.map(p => dist(p, x, y, z)), m = Math.min(...ds), w = {}
    let r = 0, gg = 0, b = 0, s = 0
    solid.forEach((p, j) => {
      const q = Math.exp(-(ds[j] - m) / (cell * .45)); r += p.color.r * q; gg += p.color.g * q; b += p.color.b * q; s += q
      if (bones) { const h = Math.exp(-(ds[j] - m) / (.22 * p.k + cell * .5)); if (h > .004) w[p.bone] = Math.max(w[p.bone] ?? 0, h) }
    })
    col.set([r / s, gg / s, b / s], i * 3)
    if (bones) {
      const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4), t = top.reduce((a, x) => a + x[1], 0)
      top.forEach(([name, v], j) => { if (!(name in bones)) throw Error(`sculpt: no bone called "${name}". Bones: ${Object.keys(bones).join(', ')}`); si[i * 4 + j] = bones[name]; sw[i * 4 + j] = v / t })
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  if (bones) { geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)) }
  geo.setIndex(idx)
  const paints = parts.filter(p => p.op === 'paint').map(p => {
    const q = p.shape === 'limb' ? (() => { const a = new V3(...p.a), b = new V3(...p.b), l = a.distanceTo(b) / 2 + Math.max(p.r0, p.r1); return { c: a.clone().add(b).multiplyScalar(.5), r: new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), b.sub(a).normalize()), s: new V3(p.r0, l, p.r0) } })()
      : { c: new V3(...p.c), r: new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.src.rot ?? [0, 0, 0]).map(x => x * rad))), s: new V3(...p.s) }
    return { m: new THREE.Matrix4().compose(q.c, q.r, q.s).invert(), c: new THREE.Vector4(p.color.r, p.color.g, p.color.b, p.soft / Math.min(q.s.x, q.s.y, q.s.z)) }
  })
  return { geo, parts, paints }
}
/** Repeats parts on the other side: x is flipped, and bones ending in L become R. */
export const mirror = (...parts) => parts.flat(9).flatMap(p => {
  const f = v => v && [-v[0], v[1], v[2]], q = { ...p, bone: p.bone?.replace(/L$/, 'R') }
  if (p.at) q.at = f(p.at); if (p.from) { q.from = f(p.from); q.to = f(p.to) } if (p.rot) q.rot = [p.rot[0], -p.rot[1], -p.rot[2]]
  return [p, q]
})
/** The same shapes a little larger, for clothes that hug a body. */
export const grow = (parts, by, extra = {}) => parts.flat(9).filter(p => p.op !== 'paint').map(p => ({ ...p, grow: (p.grow ?? 0) + by, ...extra }))
/** A tube through points: curve([[x,y,z],...], .1, .02, {bone, color}) */
export const curve = (pts, r0, r1 = r0, extra = {}) => {
  const c = new THREE.CatmullRomCurve3(pts.map(p => new V3(...p))), n = Math.max(3, pts.length * 3)
  return [...Array(n).keys()].map(i => ({ shape: 'limb', from: c.getPoint(i / n).toArray(), to: c.getPoint((i + 1) / n).toArray(), r0: mix(r0, r1, i / n), r1: mix(r0, r1, (i + 1) / n), ...extra }))
}

// ------------------------------------------------------------ the kit handed to Claude's code

const set = (m, solid = true) => { m.traverse?.(x => { if (x.isMesh) { x.castShadow = !x.material.transparent; x.receiveShadow = true; x.userData.solid = solid } }); return m }
const place = (m, o) => { if (o?.at) m.position.set(...o.at); if (o?.rot) m.rotation.set(...o.rot.map(x => x * rad)); return m }
export function makeKit() {
  const updates = [], group = new THREE.Group()
  const k = {
    THREE, mat, mirror, grow, curve, rng, noise, fbm, mix, clamp, smooth, time, updates, group, ground: () => 0, sky_: null, lamps: [],
    add: (...xs) => { xs.flat(9).forEach(x => x && group.add(x)); return xs[0] },
    animate: f => updates.push(f),
    group_: (...xs) => { const g = new THREE.Group(); xs.flat(9).forEach(x => x && g.add(x)); return g },
    mesh: (geo, m, o) => place(set(new THREE.Mesh(geo, m)), o),
    sculpt(parts, o = {}) {
      const { geo, paints } = sculptGeometry(parts, o)
      return place(set(new THREE.Mesh(geo, mat('#ffffff', o.mat ?? 'plain', { ...o, vertexColors: true, paints }))), o)
    },
    box([w, h, d], m, o = {}) {
      const r = Math.min(o.round ?? .02, w / 2.01, h / 2.01, d / 2.01), s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r
      if (r < .003 || Math.min(w, h, d) < .035) return k.mesh(new THREE.BoxGeometry(w, h, d), m, o)
      s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath()
      const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 2 }); g.translate(0, 0, -(d - 2 * r) / 2)
      return k.mesh(g, m, o)
    },
    ball: (r, m, o = {}) => { return k.mesh(new THREE.SphereGeometry(1, 40, 28).scale(...arr(r, .5)), m, o) },
    cylinder: (r0, r1, h, m, o) => k.mesh(new THREE.CylinderGeometry(r1, r0, h, 28, 1), m, o),
    lathe: (pts, m, o) => k.mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p))).getPoints(pts.length * 6), 40), m, o),
    tube: (pts, r, m, o) => k.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new V3(...p))), pts.length * 8, r, 10), m, o),
    extrude(pts, d, m, o) { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: Math.min(.02, d / 4), bevelThickness: Math.min(.02, d / 4), bevelSegments: 2 }); g.translate(0, 0, -d / 2); return k.mesh(g, m, o) },
    /** Many copies of one object, each at its own spot. */
    scatter(make, n, where, o = {}) {
      const r = rng(o.seed ?? 5), src = [].concat(typeof make === 'function' ? make() : make), out = new THREE.Group(), spots = []
      for (let t = 0; spots.length < n && t < n * 12; t++) { const p = where(r); if (!p) continue; const [x, z] = p, y = p[2] ?? k.ground(x, z); if (Number.isFinite(y)) spots.push([x, y, z, r() * 6.283, mix(...(o.scale ?? [.75, 1.25]), r()), t]) }
      src.forEach((obj, which) => { const mine = spots.filter((_, i) => i % src.length === which); obj.updateMatrixWorld(true); obj.traverse(c => {
        if (!c.isMesh) return
        const old = c.isInstancedMesh ? c.count : 1, im = new THREE.InstancedMesh(c.geometry, c.material, mine.length * old), M = new THREE.Matrix4(), P = new THREE.Matrix4(), I = new THREE.Matrix4()
        mine.forEach(([x, y, z, a, s], i) => { P.compose(new V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), o.turn === false ? 0 : a), new V3(s, s, s)); for (let j = 0; j < old; j++) { if (c.isInstancedMesh) c.getMatrixAt(j, I); else I.identity(); im.setMatrixAt(i * old + j, M.copy(P).multiply(c.matrixWorld).multiply(I)); if (c.instanceColor) { const q = new Color(); c.getColorAt(j, q); im.setColorAt(i * old + j, q) } } })
        im.castShadow = o.shadow ?? true; im.receiveShadow = true; im.frustumCulled = false; im.userData.solid = o.solid ?? false; out.add(im) }) })
      return k.add(out)
    },
    terrain({ size = 80, height = () => 0, color = '#7ea85a', kind = 'earth', detail = 150 } = {}) {
      const g = new THREE.PlaneGeometry(size, size, detail, detail).rotateX(-Math.PI / 2), p = g.attributes.position, c = new Float32Array(p.count * 3), q = new Color()
      for (let i = 0; i < p.count; i++) { const u = p.getX(i) / size * 2, v = p.getZ(i) / size * 2, x = Math.sign(u) * Math.abs(u) ** 1.6 * size / 2, z = Math.sign(v) * Math.abs(v) ** 1.6 * size / 2, y = height(x, z); p.setXYZ(i, x, Number.isFinite(y) ? y : 0, z); q.set(typeof color === 'function' ? color(x, z, y) : color); c.set([q.r, q.g, q.b], i * 3) }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals()
      k.ground = height; const m = k.mesh(g, mat('#ffffff', kind, { vertexColors: true })); m.castShadow = false; return k.add(m)
    },
    /** A walkable surface above the ground: a bridge, porch or stage. */
    deck({ at = [0, 0], size = [1, 1], turn = 0, y = .3 }) {
      const below = k.ground, c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180)
      k.ground = (x, z) => { const dx = x - at[0], dz = z - at[1], u = dx * c - dz * s, v = dx * s + dz * c; return Math.abs(u) <= size[0] / 2 && Math.abs(v) <= size[1] / 2 ? Math.max(below(x, z), typeof y === 'function' ? y(u, v) : y) : below(x, z) }
    },
    grass({ n = 9000, area = 14, where = () => true, height = .22, color = '#6f9e3f', tip = '#c3d97a', seed = 3 } = {}) {
      const g = new THREE.BufferGeometry(), w = .034
      g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * .7, .5, .06, w * .7, .5, .06, 0, 1, .2], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2], 3))
      const a = new Color(color), b = new Color(tip); g.setAttribute('color', new THREE.Float32BufferAttribute([a, a, a.clone().lerp(b, .45), a.clone().lerp(b, .45), b].flatMap(x => x.toArray()), 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
      const im = new THREE.InstancedMesh(g, mat('#ffffff', 'leaf', { vertexColors: true, wind: .22, stem: 1, vary: 0, bump: 0, rim: 0 }), n), r = rng(seed), M = new THREE.Matrix4(), e = new THREE.Euler(), t = new Color(); let i = 0
      for (let tries = 0; i < n && tries < n * 4; tries++) { const x = (r() + r() - 1) * area, z = (r() + r() - 1) * area; if (!where(x, z)) continue; const s = height * mix(.5, 1.35, r()) * mix(.7, 1.3, noise(x * .7, z * .7)); M.compose(new V3(x, k.ground(x, z) - .01, z), new THREE.Quaternion().setFromEuler(e.set(0, r() * 6.283, (r() - .5) * .5)), new V3(Math.min(1, s * 4), s, s)); im.setMatrixAt(i, M); im.setColorAt(i++, t.setScalar(mix(.78, 1.12, r()))) }
      im.count = i; im.receiveShadow = true; im.frustumCulled = false; return k.add(im)
    },
    leaves(points, { size = .16, color = '#5d8f3a', tip = '#9cc25a', seed = 1, n = 9 } = {}) {
      const r = rng(seed), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -.5, 0, -.32, 0, .08, .32, 0, .08, 0, .55, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(4).fill([0, 0, 1]).flat(), 3)); g.setIndex([0, 2, 1, 1, 2, 3])
      const im = new THREE.InstancedMesh(g, mat('#ffffff', 'leaf', { wind: .1, vary: 0, bump: 0, rim: 0 }), points.length * n), M = new THREE.Matrix4(), a = new Color(color), b = new Color(tip); let i = 0
      for (const [x, y, z, R] of points) for (let j = 0; j < n; j++) { const d = new V3(r() - .5, r() - .5, r() - .5).normalize(), p = d.clone().multiplyScalar(R * mix(.8, 1.12, r())).add(new V3(x, y, z)), s = size * mix(.7, 1.4, r()); M.compose(p, new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), d.clone().add(new V3(r() - .5, r() - .2, r() - .5)).normalize()), new V3(s, s, s)); im.setMatrixAt(i, M); im.setColorAt(i++, a.clone().lerp(b, clamp((d.y + .6) / 1.6 + (r() - .5) * .4))) }
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; return im
    },
    tree({ kind = 'round', height = 4, color, bark = '#6b4a35', seed = 1 } = {}) {
      const r = rng(seed), h = height, g = new THREE.Group(), wood = [], tips = [], H = kind === 'pine' ? h : h * .62, lean = (r() - .5) * .12 * h
      if (kind === 'palm') {
        g.add(k.sculpt(curve([[0, 0, 0], [lean, h * .5, 0], [lean * 2.6, h, 0]], h * .035, h * .024, { color: bark }), { mat: 'wood', blend: .02, detail: .8 }))
        for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, L = h * .42, pts = [], c = k.group_(); for (let j = 0; j < 14; j++) { const u = j / 13; pts.push([Math.cos(a) * L * u, L * (.35 * u - .75 * u * u), Math.sin(a) * L * u, L * .13 * Math.sin(Math.PI * Math.min(1, u + .12))]) } c.add(k.leaves(pts, { size: h * .075, color: color ?? '#4d8a3c', tip: '#a3c65b', seed: seed + i, n: 12 })); c.position.set(lean * 2.6, h, 0); g.add(c) }
        return g
      }
      wood.push(...curve([[0, -.1, 0], [lean * .4, H * .5, lean * .2], [lean, H, lean * .3]], h * .055, h * (kind === 'pine' ? .008 : .028), { color: bark }), { at: [0, .02, 0], size: [h * .085, h * .05, h * .085], color: bark })
      if (kind === 'pine') { for (let l = 0; l < 7; l++) { const u = l / 7, R = h * .27 * (1 - u * .9), n = Math.max(5, Math.round(13 * (1 - u * .7))); for (let i = 0; i < n; i++) for (let j = 1; j < 4; j++) { const a = i / n * 6.283 + l, q = j / 3.2; tips.push([Math.cos(a) * R * q, h * (.2 + u * .76) - R * q * .42, Math.sin(a) * R * q, h * .032]) } } }
      else for (let i = 0; i < 7; i++) { const a = i * 2.4 + r(), R = h * mix(.13, .27, r()), y = H * mix(.72, 1.18, r()), e = [lean + Math.cos(a) * R, y + h * .1, Math.sin(a) * R]; wood.push(...curve([[lean * .7, H * mix(.55, .9, r()), 0], [e[0] * .6, y, e[2] * .6], e], h * .022, h * .008, { color: bark })); tips.push([...e, h * mix(.12, .17, r())]) }
      if (kind !== 'pine') tips.push([lean, H + h * .22, 0, h * .18], [lean, H + h * .04, 0, h * .2])
      g.add(k.sculpt(wood, { mat: 'wood', blend: h * .02, detail: 1.1 }))
      if (kind !== 'bare') {
        const [c, t] = color ? [].concat(color, color).slice(0, 2) : { pine: ['#2e5a3c', '#5f8f55'], blossom: ['#e58fae', '#ffdbe6'], birch: ['#a8b548', '#e6d873'] }[kind] ?? ['#4c7d35', '#a5c65a']
        if (kind !== 'pine') g.add(k.sculpt(tips.map(([x, y, z, R]) => ({ at: [x, y, z], r: R * .92, color: '#' + new Color(c).multiplyScalar(.75).getHexString() })), { mat: 'leaf', blend: h * .05, detail: .6 }))
        g.add(k.leaves(tips, { size: h * (kind === 'pine' ? .034 : .042), color: c, tip: t, seed, n: kind === 'pine' ? 9 : 190 }))
      }
      return g
    },
    bush: ({ size = .6, color = '#55833a', tip = '#a3c25e', seed = 1 } = {}) => { const r = rng(seed), p = [...Array(6)].map(() => [(r() - .5) * size * 1.2, size * mix(.25, .6, r()), (r() - .5) * size * 1.2, size * mix(.3, .45, r())]); return k.group_(k.sculpt(p.map(([x, y, z, R]) => ({ at: [x, y, z], r: R * .9, color: '#' + new Color(color).multiplyScalar(.7).getHexString() })), { mat: 'leaf', blend: .1, detail: .5 }), k.leaves(p, { size: size * .17, color, tip, seed, n: 110 })) },
    rock({ size = .5, color = '#8d8a86', seed = 1, flat = .7 } = {}) {
      const g = new THREE.IcosahedronGeometry(1, 12), p = g.attributes.position, v = new V3(), r = rng(seed), cuts = [...Array(9)].map(() => [new V3(r() - .5, r() - .5, r() - .5).normalize(), mix(.62, .92, r())])
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of cuts) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * .9) } v.multiplyScalar(size * (1 + .07 * (fbm(v.x * 3 + seed, v.y * 3 + v.z * 2) - .5))); p.setXYZ(i, v.x, v.y * flat, v.z) }
      g.computeVertexNormals(); return k.mesh(g, mat(color, 'stone'))
    },
    flower({ height = .3, color = '#f3a5c0', center = '#ffd45e', petals = 7 } = {}) {
      const g = new THREE.Group(); g.add(k.tube([[0, 0, 0], [.02, height * .5, 0], [0, height, 0]], .008, mat('#5c8a3a', 'leaf')))
      for (let i = 0; i < petals; i++) { const a = i / petals * 6.283, b = k.ball([height * .13, height * .03, height * .075], mat(color, 'leaf'), { at: [Math.cos(a) * height * .13, height * 1.01, Math.sin(a) * height * .13] }); b.rotation.set(0, -a, .3); g.add(b) }
      g.add(k.ball(height * .065, mat(center, 'fur'), { at: [0, height * 1.03, 0] })); return g
    },
    water({ level = 0, size = 120, color = '#2f7f93', deep = '#123c52', waves = 1, at = [0, 0] } = {}) {
      const g = new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2), m = new THREE.MeshStandardMaterial({ color, roughness: .12, metalness: .1, transparent: true, opacity: .94 })
      m.onBeforeCompile = s => { s.uniforms.uT = time; s.uniforms.uDeep = { value: new Color(deep) }; s.uniforms.uW = { value: waves }
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;')
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;uniform float uT,uW;uniform vec3 uDeep;${NOISE}
float wv(vec2 p){return n3(vec3(p*vec2(.55,1.1)+uT*.22,uT*.3))+.45*n3(vec3(p*vec2(1.9,2.6)-uT*.35,uT*.5))+.2*n3(vec3(p*6.+uT*.4,uT));}`)
          .replace('#include <normal_fragment_maps>', `float ds=length(vViewPosition),ee=.04+ds*.004;float w0=wv(vW.xz);vec3 wn=normalize(vec3(w0-wv(vW.xz+vec2(ee,0.)),ee*5.5/max(.05,uW)*(1.+ds*.02),w0-wv(vW.xz+vec2(0.,ee))));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);
float fz=pow(1.-saturate(dot(normalize(vViewPosition),normal)),4.);diffuseColor.rgb=mix(mix(uDeep,diffuseColor.rgb,smoothstep(.45,1.15,w0)),diffuseColor.rgb*1.25,fz);diffuseColor.rgb+=smoothstep(1.2,1.42,w0)*.45*uW;`) }
      const w = new THREE.Mesh(g, m); w.position.set(at[0], level, at[1]); w.receiveShadow = true; w.userData.water = 1; return k.add(w)
    },
    house({ w = 3, d = 2.6, h = 2.2, wall = '#e9dcc3', roof = '#a5473a', trim = '#6b4630', lit = 1, door = true, chimney = true } = {}) {
      const g = new THREE.Group(), W = mat(wall, 'plaster'), T = mat(trim, 'wood'), R = mat(roof, 'stone'), rh = w * .5, L = mat('#ffd58a', 'plain', { glow: lit * 1.6 })
      g.add(k.box([w, h, d], W, { at: [0, h / 2, 0], round: .03 }), k.box([w + .1, .25, d + .1], mat('#8b8178', 'stone'), { at: [0, .12, 0] }), k.extrude([[-w / 2, 0], [w / 2, 0], [0, rh]], d - .02, W, { at: [0, h, 0] }))
      const sl = Math.hypot(w / 2, rh) + .3, an = Math.atan2(rh, w / 2)
      for (const s of [-1, 1]) { for (let i = 0; i < 7; i++) { const u = (i + .5) / 7; const row = k.box([sl / 7 * 1.18, .07, d + .5], R, { round: .025 }); const c = sl * (1 - u) - .3; row.position.set(s * Math.cos(an) * (sl * u - .02), h + rh + .08 - Math.sin(an) * sl * u, 0); row.rotation.z = -s * (an - .07); g.add(row) } }
      const win = (x, y, z, r = 0) => { const q = k.group_(k.box([.62, .74, .08], T), k.box([.5, .62, .1], L, { round: .005 }), k.box([.03, .62, .12], T, { round: .005 }), k.box([.5, .03, .12], T, { round: .005 }), k.box([.74, .07, .2], T, { at: [0, -.4, .04] })); q.position.set(x, y, z); q.rotation.y = r; return q }
      g.add(win(w * .27, h * .56, d / 2 + .02), win(w / 2 + .02, h * .56, 0, Math.PI / 2), win(-w / 2 - .02, h * .56, 0, -Math.PI / 2)); if (!door) g.add(win(-w * .22, h * .56, d / 2 + .02)); if (h > 1.8) g.add(win(0, h + rh * .32, d / 2 + .02))
      if (door) g.add(k.box([.85, 1.5, .1], T, { at: [-w * .2, .78, d / 2 + .02] }), k.box([.68, 1.36, .12], mat(roof, 'wood'), { at: [-w * .2, .74, d / 2 + .03] }), k.ball(.035, mat('#d9b25a', 'gold'), { at: [-w * .2 + .25, .72, d / 2 + .11] }), k.box([1.1, .14, .45], mat('#8b8178', 'stone'), { at: [-w * .2, .07, d / 2 + .25] }))
      if (chimney) g.add(k.box([.38, 1.1, .38], mat('#8f6a5a', 'stone'), { at: [w * .27, h + rh * .8, -d * .2] }), k.box([.48, .1, .48], mat('#6f5247', 'stone'), { at: [w * .27, h + rh * .8 + .56, -d * .2] }))
      return g
    },
    lamp({ at = [0, 2, 0], color = '#ffc271', power = 6, reach = 9, flicker = .15 } = {}) { const l = new THREE.PointLight(color, power, reach, 1.8); l.position.set(...at); k.lamps.push(l); const s = at[0] * 7 + at[2]; k.animate(t => { l.intensity = power * (1 - flicker * noise(t * 7 + s)) }); return k.add(l) },
    lantern({ size = .3, color = '#ffc271', power = 3 } = {}) { const s = size, D = mat('#39323a', 'metal'), g = k.group_(k.cylinder(s * .3, s * .3, s * .07, D, { at: [0, -s * .95, 0] }), k.cylinder(s * .33, s * .08, s * .2, D, { at: [0, -s * .22, 0] }), k.cylinder(s * .2, s * .2, s * .62, mat(color, 'plain', { glow: 2.6 }), { at: [0, -s * .61, 0] }), k.mesh(new THREE.TorusGeometry(s * .14, s * .022, 8, 24), D, { at: [0, -s * .03, 0] })); for (let i = 0; i < 4; i++) g.add(k.cylinder(s * .022, s * .022, s * .66, D, { at: [Math.cos(i * 1.571) * s * .26, -s * .6, Math.sin(i * 1.571) * s * .26] })); const l = new THREE.PointLight(color, power, 7, 1.8); l.position.y = -s * .6; g.add(l); return g },
    room({ w = 7, d = 6, h = 3, wall = '#d8c3a0', floor = '#8a5f3f', window: win = 'left', light = '#ffe2b0' } = {}) {
      const g = new THREE.Group(), W = mat(wall, 'plaster'), T = mat('#5d4030', 'wood'), n = Math.round(w / .32), r = rng(8)
      for (let i = 0; i < n; i++) g.add(k.box([w / n - .008, .08, d], mat('#' + new Color(floor).multiplyScalar(mix(.85, 1.12, r())).getHexString(), 'wood'), { at: [-w / 2 + (i + .5) * w / n, -.04, 0], round: .008 }))
      const hole = (len, has) => { const q = new THREE.Group(); if (!has) q.add(k.box([len, h, .12], W, { at: [0, h / 2, 0], round: 0 })); else { const a = 1.5, b = 1.4, y = 1; q.add(k.box([(len - a) / 2, h, .12], W, { at: [-(len + a) / 4, h / 2, 0], round: 0 }), k.box([(len - a) / 2, h, .12], W, { at: [(len + a) / 4, h / 2, 0], round: 0 }), k.box([a, y, .12], W, { at: [0, y / 2, 0], round: 0 }), k.box([a, h - y - b, .12], W, { at: [0, (h + y + b) / 2, 0], round: 0 }), k.box([a, .06, .16], T, { at: [0, y + b / 2, 0] }), k.box([.06, b, .16], T, { at: [0, y + b / 2, 0] }), k.box([a + .3, .08, .34], T, { at: [0, y, .05] })) } q.add(k.box([len, .16, .16], T, { at: [0, .08, .04] })); return q }
      const back = hole(w, win === 'back'); back.position.z = -d / 2; const L = hole(d, win === 'left'); L.position.x = -w / 2; L.rotation.y = Math.PI / 2; const R = hole(d, win === 'right'); R.position.x = w / 2; R.rotation.y = -Math.PI / 2
      g.add(back, L, R); for (let i = 0; i < 4; i++) g.add(k.box([.18, .2, d], T, { at: [-w / 2 + (i + .5) * w / 4, h - .1, 0] })); g.add(k.box([w, .06, d], W, { at: [0, h + .03, 0], round: 0 }))
      k.ground = () => 0; k.inside = { w, d, h, light, window: win }; return k.add(g)
    },
    /** time: dawn, day, golden, sunset, dusk, night, overcast. Any field can be overridden. */
    sky(o = {}) { k.sky_ = { time: 'day', ...(typeof o === 'string' ? { time: o } : o) } },
  }
  return k
}
export { field as sdf, prepare }
