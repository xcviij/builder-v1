// Fire, smoke, sparks and the like: soft particles that depend only on the time, so any frame can be drawn on its own.
import * as THREE from './three.module.js'
import { clamp, mix, rng, smooth } from './kit.js'
const V3 = THREE.Vector3, Color = THREE.Color

//          per second, life, speed, spread, rise, start size, end size, colors over life, brightness, adds light, shape
const KINDS = {
  fire: [70, .55, .5, .22, 1.1, .075, .02, ['#fff0b0', '#ffb03a', '#ff5a1c', '#7a1c08'], 2.6, true, 'dot'],
  smoke: [16, 2.2, .25, .3, .45, .07, .3, ['#8d8a88', '#a5a2a0', '#b9b6b4'], .8, false, 'dot'],
  steam: [14, 1.5, .25, .22, .5, .05, .2, ['#ffffff', '#f4f7fa'], .9, false, 'dot'],
  sparks: [60, .8, 1.7, .9, -2.4, .016, .006, ['#fff6cf', '#ffc04a', '#ff7a22'], 5, true, 'dot'],
  magic: [46, 1.3, .45, .8, .25, .034, .004, ['#ffffff', '#ffe58a', '#9fdcff', '#d9a2ff'], 3.4, true, 'star'],
  splash: [90, .7, 1.7, .55, -5.5, .03, .014, ['#eaf8ff', '#bfe3f5'], .95, false, 'dot'],
  dust: [34, 1, .5, .9, .12, .06, .22, ['#cdb894', '#d8c8a8'], .8, false, 'dot'],
  confetti: [50, 2.4, 1.9, .7, -1.3, .028, .028, ['#ff5d5d', '#ffc83d', '#4fc97a', '#4f9dff', '#c77dff'], 1, false, 'card'],
  hearts: [7, 1.7, .3, .5, .35, .06, .075, ['#ff6b8e', '#ff9db4'], 1.3, false, 'heart'],
}
export const EFFECTS = Object.keys(KINDS)
/** Particles are drawn after the lens blur, which would tear small bright dots apart. So they look up the depth of the scene themselves. */
export const depth = { tD: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uFar: { value: 400 }, uNear: { value: .08 } }
export function overlay(m, fades = false) {
  m.depthTest = m.depthWrite = false
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, depth)
    if (fades) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade;varying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade=aFade;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tD;uniform vec2 uRes;uniform float uNear,uFar;${fades ? 'varying float vFade;' : ''}float far_(float d){return uNear*uFar/(uFar-d*(uFar-uNear));}`)
      .replace('#include <opaque_fragment>', `diffuseColor.a*=smoothstep(-.02,.1,far_(texture2D(tD,gl_FragCoord.xy/uRes).x)-far_(gl_FragCoord.z))${fades ? '*vFade' : ''};\n#include <opaque_fragment>`)
  }
  return m
}
const maps = {}
function shape(kind) {
  if (maps[kind]) return maps[kind]
  const N = 64, d = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) {
    const x = (i % N - 31.5) / 31.5, y = ((i / N | 0) - 31.5) / 31.5, r = Math.hypot(x, y)
    const a = kind === 'star' ? clamp(Math.max(smooth(.32, 0, r), smooth(.1, 0, Math.abs(x) * (1 + Math.abs(y) * 4) + .0) * smooth(1, .1, Math.abs(y)), smooth(.1, 0, Math.abs(y) * (1 + Math.abs(x) * 4)) * smooth(1, .1, Math.abs(x))))
      : kind === 'card' ? +(Math.abs(x) < .9 && Math.abs(y) < .55) : kind === 'heart' ? smooth(.06, -.06, (x * 1.15) ** 2 + (y * 1.15 + .1 - Math.sqrt(Math.abs(x)) * .75) ** 2 - .62) : smooth(1, .1, r)
    d.set([255, 255, 255, 255 * a], i * 4)
  }
  const t = new THREE.DataTexture(d, N, N); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return maps[kind] = t
}

/** from and to are functions that return a point. Returns {object, step(t, camera)}. */
export function effect(kind, t0, { from, to, last = .8, size = 1, amount = 1, seed = 1, toon = false, color }) {
  const [rate, life, speed, spread, rise, s0, s1, colors, bright, adds, form] = KINDS[kind], n = Math.ceil(Math.min(400, Math.max(6, rate * last * amount * (to ? 2 : 1))))
  const r = rng(seed * 131 + kind.length), P = [...Array(n)].map((_, i) => ({ b: (i + r()) / n * last, d: new V3(r() + r() - 1, r() + r() - 1, r() + r() - 1), k: r(), a: r() * 6.283 }))
  const C = (color ? [].concat(color) : colors).map(c => new Color(c)), object = new THREE.Group(), g = new THREE.PlaneGeometry(2, 2), fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); g.setAttribute('aFade', fade)
  const m = overlay(new THREE.MeshBasicMaterial({ transparent: true, fog: !adds, map: shape(form), blending: adds ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide }), true)
  const im = new THREE.InstancedMesh(g, m, n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Quaternion(), Z = new V3(0, 0, 1), c = new Color(); im.frustumCulled = false; im.layers.set(1); object.add(im); im.setColorAt(0, c)
  const light = adds && kind !== 'sparks' ? new THREE.PointLight(C[Math.min(1, C.length - 1)], 0, 5 * Math.sqrt(size), 1.8) : null; if (light) object.add(light)
  im.userData.shape = form === 'dot' ? kind : form; im.userData.adds = adds
  const E = new THREE.Matrix4(), cc = new Color(); im.userData.cloud = () => { const o = []; for (let i = 0; i < n; i++) { const a = fade.getX(i); if (a < .004) continue; im.getMatrixAt(i, E); im.getColorAt(i, cc); const e = E.elements; o.push(e[12], e[13], e[14], Math.hypot(e[0], e[1], e[2]), cc.r, cc.g, cc.b, a) } return o }
  return { kind, t0, last, object, step(t, cam) {
    const on = t >= t0 && t < t0 + last + life; im.visible = on; if (light) light.intensity = 0
    if (!on) return
    const A = from(), B = to?.(), way = B ? B.clone().sub(A) : null, far = way?.length() ?? 0; q.copy(cam.quaternion)
    P.forEach((p, i) => {
      const age = t - t0 - p.b, L = life * mix(.75, 1.25, p.k), u = age / L
      if (u < 0 || u >= 1) { fade.setX(i, 0); M.makeScale(0, 0, 0); im.setMatrixAt(i, M); return }
      const e = way ? u : 1 - (1 - u) ** 2, pos = A.clone()
      if (way) pos.addScaledVector(way, u).addScaledVector(p.d, spread * far * .28 * u * Math.sqrt(size)).add(new V3(0, Math.sin(u * 3.14) * far * .06, 0))
      else pos.add(new V3(p.d.x * spread, Math.abs(p.d.y) * .6 + (rise > 0 ? .3 : .8), p.d.z * spread).multiplyScalar(speed * e * L * size)).add(new V3(0, .5 * rise * age * age * size, 0))
      if (kind === 'smoke' || kind === 'steam' || kind === 'hearts' || kind === 'magic') pos.x += Math.sin(age * 2.4 + p.a) * .06 * size * u
      const grow = way && kind === 'fire' ? mix(.55, 2, u) : 1, w = mix(s0, s1, u) * mix(.7, 1.3, p.k) * size * grow * (kind === 'magic' ? .5 + .5 * Math.abs(Math.sin(age * 9 + p.a)) : 1), j = u * (C.length - 1), h = Math.floor(j)
      if (kind === 'confetti' || kind === 'hearts' || kind === 'magic') c.copy(C[i % C.length]); else c.copy(C[h]).lerp(C[Math.min(C.length - 1, h + 1)], j - h)
      z.setFromAxisAngle(Z, kind === 'hearts' ? Math.sin(age * 3 + p.a) * .3 : kind === 'magic' ? 0 : p.a + (kind === 'confetti' ? age * 5 : age * .6))
      M.compose(pos, q.clone().multiply(z), new V3(w, kind === 'confetti' ? w * Math.abs(Math.cos(age * 7 + p.a)) + .001 : w, w)); im.setMatrixAt(i, M); im.setColorAt(i, c.multiplyScalar(toon ? Math.min(bright, 1.4) : bright))
      fade.setX(i, smooth(0, .12, u) * smooth(1, adds ? .45 : .35, u) * (kind === 'smoke' ? .4 : kind === 'steam' || kind === 'dust' ? .32 : kind === 'fire' ? .75 : 1))
    })
    im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = fade.needsUpdate = true
    if (light) { light.position.copy(A); if (way) light.position.addScaledVector(way, .6); light.intensity = (kind === 'fire' ? 3 : 1.6) * size * smooth(t0, t0 + .15, t) * smooth(t0 + last + life * .6, t0 + last, t) * (toon ? .4 : 1) * (.88 + .12 * Math.sin(t * 31) * Math.sin(t * 17)) }
  } }
}
