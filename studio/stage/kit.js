// The building kit: sculpting, materials, nature and buildings. Everything is a pure function of its inputs.
import { design, setDesign, DESIGNS } from './designs.js'
import * as THREE from './three.module.js'
import { mouthDistance } from './face.js'
import { CHOICES, person } from './people.js'
import { ANIMAL_CHOICES, animal } from './animals.js'

const { Vector3: V3, Color } = THREE
export const time = { value: 0 }
export const GLINT = { value: new THREE.Vector3(-.27, .36, .17) }, GLINT2 = { value: new THREE.Vector2(.27, -.3) } // where the bright spots in an eye are, and how big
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
export { design, setDesign, DESIGNS }

// ------------------------------------------------------------ materials

const NOISE = `
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`
//        roughness, metalness, noise size, color variation, bump, stretch, rim
const KINDS = {
  plain: [.6, 0, 6, .05, 0, [1, 1, 1], .6], skin: [.55, 0, 40, .035, .1, [1, 1, 1], .45], fur: [.95, 0, 60, .1, .3, [1, .3, 1], 1],
  feather: [.8, 0, 38, .14, .5, [1, .3, 1], 1.2], scale: [.42, 0, 30, .2, .55, [1, 1, 1], .8], cloth: [.92, 0, 160, .08, .55, [1, .3, 1], .9],
  wool: [1, 0, 60, .14, .6, [1, .6, 1], .8], leather: [.55, 0, 45, .1, .4, [1, 1, 1], .5], rubber: [.3, 0, 8, .03, 0, [1, 1, 1], .5],
  hair: [.65, 0, 60, .16, .6, [1, .12, 1], .6], strand: [.42, 0, 3, 0, 0, [1, 1, 1], .35], wood: [.75, 0, 9, .24, .5, [2.4, .22, 2.4], .3], stone: [.95, 0, 5, .24, .9, [1, 1, 1], .3],
  plaster: [.95, 0, 4, .09, .3, [1, 1, 1], .2], metal: [.32, .9, 14, .07, .1, [1, 1, 1], .3], gold: [.25, 1, 14, .05, .05, [1, 1, 1], .3],
  leaf: [.7, 0, 5, .2, .2, [1, 1, 1], .25], earth: [1, 0, 2.2, .24, .7, [1, 1, 1], .2], snow: [.75, 0, 3, .05, .35, [1, 1, 1], .5],
  sand: [1, 0, 9, .1, .5, [1, 1, 1], .2], glass: [.06, 0, 3, 0, 0, [1, 1, 1], .8], food: [.5, 0, 22, .12, .3, [1, 1, 1], .5],
  plush: [1, 0, 85, .12, .55, [1, 1, 1], 1.1], felt: [1, 0, 120, .13, .55, [1, .6, 1], .7], putty: [.6, 0, 17, .05, .42, [1, 1, 1], .5], vinyl: [.24, 0, 4, 0, 0, [1, 1, 1], .5], paint: [1, 0, 11, .15, .12, [1, .35, 1], .25], facet: [.8, 0, 3, 0, 0, [1, 1, 1], .2],
  knit: [1, 0, 72, .2, .85, [1, 1, 1], .7], velvet: [1, 0, 70, .06, .12, [1, 1, 1], 2.4], porcelain: [.1, 0, 3, .015, 0, [1, 1, 1], .55], paper: [1, 0, 46, .06, .22, [1, 1, 1], .2],
  eye: [.1, 0, 3, 0, 0, [1, 1, 1], 0], iris: [.6, 0, 3, 0, 0, [1, 1, 1], 0], cornea: [.02, 0, 3, 0, 0, [1, 1, 1], .3], wet: [.25, 0, 30, .05, 0, [1, 1, 1], 0],
}
const ramps = {}
const ramp = steps => ramps[steps] ??= (() => { const d = new Uint8Array(64 * 4); for (let i = 0; i < 64; i++) { const x = i / 63, v = x < .42 ? steps[0] : x < .62 ? steps[1] : steps[2]; d.set([v * 255, v * 255, v * 255, 255], i * 4) } const t = new THREE.DataTexture(d, 64, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t })()

/** mat('#c84', 'fur', {glow, opacity, double, wind, paints}) */
export function mat(color = '#cccccc', kind = 'plain', o = {}) {
  const was = kind; if (!o.glow && !(o.opacity < 1)) kind = (o.actor ? design.mats : design.world)?.[kind === 'strand' ? 'hair' : kind] ?? kind // what the film is made of
  const [rough, metal, size, vary, bump, stretch, rim] = KINDS[kind] ?? KINDS.plain
  if (kind === 'wood' && kind !== was) o = { ...o, vary: (o.vary ?? 1) * .75, bump: (o.bump ?? 1) * .16, scale: (o.scale ?? 1) * .42 } // carved and painted: a fine grain that shines through
  const p = { color: new Color(color), vertexColors: !!o.vertexColors, flatShading: kind === 'facet', side: o.double || was === 'leaf' ? THREE.DoubleSide : THREE.FrontSide }
  if (o.glow) { p.emissive = new Color(color); p.emissiveIntensity = o.glow }
  const alpha = o.opacity ?? (kind === 'glass' ? .35 : 1)
  if (alpha < 1) { p.transparent = true; p.opacity = alpha; p.depthWrite = false }
  if (kind === 'cornea') p.blending = THREE.AdditiveBlending // only its reflections are seen
  const toon = look.toon && metal < .5 && kind !== 'cornea'
  const m = toon ? new THREE.MeshToonMaterial({ ...p, gradientMap: ramp(look.toon) })
    : rough >= .9 && !look.clay && o.rough === undefined ? new THREE.MeshLambertMaterial(p) // matte things need no reflections
    : new THREE.MeshStandardMaterial({ ...p, roughness: (kind === was ? o.rough : undefined) ?? (look.clay ? Math.max(.62, rough * .8) : rough), metalness: look.clay ? 0 : metal })
  const soft = !!o.actor && (['skin', 'fur', 'eye', 'iris', 'wet', 'plush', 'felt', 'putty', 'vinyl', 'paint', 'facet'].includes(kind) || ['skin', 'fur', 'feather', 'scale'].includes(was))
  const calm = was === 'skin' && !!o.actor // no edge light on the rim of an eye, or it looks like a pair of glasses
  const puff = alpha < .5 && kind !== 'glass' && kind !== 'cornea' // smoke, steam and mist have soft edges
  const paints = (o.paints ?? []).slice(0, 16), amount = toon ? .3 : 1
  const u = {
    uT: time, uKey: keyLight, uRimC: rimColor, uRimP: rimPower, uSize: { value: size / (o.scale ?? 1) }, uVary: { value: vary * amount * (o.vary ?? 1) },
    uBump: { value: (look.clay ? .5 : bump * amount) * (o.bump ?? 1) }, uStretch: { value: new V3(...(o.along === 'x' ? [stretch[1], stretch[0], stretch[2]] : o.along === 'z' ? [stretch[0], stretch[2], stretch[1]] : stretch)) }, uRim: { value: (o.rim ?? rim) * (toon ? .5 : 1) },
    uGlint: GLINT, uGlint2: GLINT2, uWind: { value: o.wind ?? 0 }, uShell: { value: o.shell ?? 0 }, uFluff: { value: o.fluff ?? 0 }, uStrand: { value: o.strand ?? 330 }, uPM: { value: paints.map(x => x.m) }, uPC: { value: paints.map(x => x.c) },
  }
  m.userData.kind = kind; if (kind === 'wood' && !o.along) m.userData.turned = axis => (m.userData[axis] ??= mat(color, was, { ...o, along: axis })) // the grain runs along a plank
  m.userData.desc = { kind, opacity: alpha, double: !!o.double, vertexColors: !!o.vertexColors, rough: kind === was ? o.rough ?? rough : rough, metal, flat: kind === 'facet', vary: o.vary ?? 1, bump: o.bump ?? 1, scale: o.scale ?? 1, wind: o.wind ?? 0, along: o.along ?? 'y', stem: !!o.stem, shell: o.shell ?? 0, fluff: o.fluff ?? 0, actor: !!o.actor, part: o.part ?? '', paints: (o.paints ?? []).slice(0, 16).map(x => ({ t: x.t, c: x.c.toArray() })) }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;varying vec3 vPlain;uniform float uT,uWind,uShell,uFluff;' + (o.shell || o.fluff ? 'attribute float aFluff;varying float vFl;' : '') + (calm ? 'attribute float aCalm;varying float vCalm;' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vObj=position;vPlain=normalize(transformedNormal);${calm ? 'vCalm=aCalm;' : ''}${o.shell ? 'vFl=aFluff;transformed+=(normal*uFluff*uShell+vec3(0.,-.4,0.)*uFluff*uShell*uShell)*aFluff;' : o.fluff ? 'vFl=aFluff;' : ''}
${o.wind ? `vec3 wp=(modelMatrix*vec4(transformed,1.)).xyz;
#ifdef USE_INSTANCING
wp=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
#endif
float sw=sin(uT*1.6+wp.x*.7+wp.z*.5)+.5*sin(uT*3.7+wp.x*2.1+wp.y*1.7);
transformed.xz+=uWind*sw*vec2(1.,.6)*${o.stem ? 'max(0.,position.y)*max(0.,position.y)' : '1.'};` : ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj,vPlain;uniform vec3 uRimC,uStretch,uKey;uniform vec3 uGlint;uniform vec2 uGlint2;uniform float uRimP,uSize,uVary,uBump,uRim,uShell,uStrand;${o.shell || o.fluff ? 'varying float vFl;' : ''}${calm ? 'varying float vCalm;' : ''}
${paints.length ? `uniform mat4 uPM[${paints.length}];uniform vec4 uPC[${paints.length}];` : ''}${NOISE}
${kind === 'knit' ? 'vec3 oN;float gr(vec3 q){vec3 a=abs(oN);vec2 p=a.y>a.x&&a.y>a.z?q.xz:a.x>a.z?q.zy:q.xy;float c=fract(p.x)-.5,r=fract(p.y*1.25+abs(c)*1.3)-.5;return .25+.75*(1.-4.*r*r)*smoothstep(.5,.34,abs(c))*smoothstep(0.,.09,abs(c));}' : kind === 'scale' ? 'float gr(vec3 q){vec3 a=fract(q)-.5,b=fract(q+.5)-.5;return .25+1.1*sqrt(min(dot(a,a),dot(b,b)))*-1.+.45;}' : 'float gr(vec3 q){return n3(q)*.65+n3(q*2.7)*.35;}'}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${o.shell ? 'float hair=n3(vObj*uStrand)*.75+n3(vObj*uStrand*.31)*.35;if(vFl<.06||hair<.32+uShell*.46)discard;' : ''}
${kind === 'knit' ? 'oN=normalize(cross(dFdx(vObj),dFdy(vObj)));' : ''}vec3 q=vObj*uSize*uStretch;float grain=gr(q),far=smoothstep(1.2,.25,fwidth(q.x)+fwidth(q.y)+fwidth(q.z));${kind === 'knit' ? 'grain=mix(.62,grain,far);' : ''}
${paints.length ? `for(int i=0;i<${paints.length};i++){float d=length((uPM[i]*vec4(vObj,1.)).xyz)-1.;float w=uPC[i].a+fwidth(d);diffuseColor.rgb=mix(uPC[i].rgb,diffuseColor.rgb,smoothstep(-w,w,d+(grain-.5)*${kind === 'fur' ? '.18' : '0.'}));}` : ''}
diffuseColor.rgb*=1.+(grain-.5)*2.*uVary;${o.shell ? 'diffuseColor.rgb*=.72+.42*uShell;' : o.fluff ? 'diffuseColor.rgb*=mix(.8,.5+.62*(n3(vObj*uStrand)*.75+n3(vObj*uStrand*.31)*.35),smoothstep(.04,.2,vFl));' : ''}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${kind === 'leaf' && o.rim === 0 ? 'normal=normalize(vNormal);' : ''}`) // light passes through leaves, so both sides are lit alike
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if(uBump>0.){vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);${rough < .8 || kind === 'knit' ? 'vec3 q1=q+dFdx(q),q2=q+dFdy(q);float hx=gr(q1)-grain,hy=gr(q2)-grain;' : 'float hx=dFdx(grain),hy=dFdy(grain);'}
vec3 r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1);normal=normalize(abs(det)*normal-sign(det)*(hx*r1+hy*r2)*uBump*far*.25/uSize*2.+normal*1e-7);if(!(dot(normal,normal)>.5))normal=normalize(vPlain);}`)
      .replace('#include <lights_fragment_begin>', soft ? THREE.ShaderChunk.lights_fragment_begin.replaceAll('directionalLightShadow = directionalLightShadows[ i ];', `directionalLightShadow = directionalLightShadows[ i ];directionalLightShadow.shadowIntensity*=${kind === 'fur' ? '.82' : was === 'skin' ? '.5' : '.62'};`) : '#include <lights_fragment_begin>') // light passes into skin, so a nose never throws a black shadow on a face
      .replace(/#include <lights_(physical|lambert)_pars_fragment>/, (all, model) => was === 'skin' && o.actor ? THREE.ShaderChunk[`lights_${model}_pars_fragment`].replace(/reflectedLight\.directDiffuse \+= irradiance \*/, `reflectedLight.directDiffuse += saturate((dot(geometryNormal,directLight.direction)+${kind === 'skin' ? 'vec3(.5,.3,.24))/vec3(1.5,1.3,1.24)' : 'vec3(.46,.4,.37))/vec3(1.46,1.4,1.37)'}) * directLight.color *`) : all) // skin, and what a toy has for skin: light wanders round the edge of a shadow, the red part furthest
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + (kind === 'strand' ? '\nreflectedLight.indirectSpecular*=.22;reflectedLight.directSpecular*=.5;' : o.inside ? '\nreflectedLight.indirectSpecular*=.1;reflectedLight.indirectDiffuse*=.6;reflectedLight.directSpecular*=.1;reflectedLight.directDiffuse*=.22;' : '')) // thousands of tiny mirrors would turn dark hair grey, and neither sun nor sky shines through a head into the mouth
      .replace('#include <opaque_fragment>', `float fr=pow(1.-saturate(dot(normalize(vViewPosition),${kind === 'facet' ? 'normal' : 'normalize(vPlain)'}*(gl_FrontFacing?1.:-1.))),3.);
${kind === 'cornea' ? 'outgoingLight*=.45;' : ''}outgoingLight+=(uRimC*.6${kind === 'strand' ? '*min(1.,.12+2.4*dot(diffuseColor.rgb,vec3(.3,.59,.11)))' : ''}+diffuseColor.rgb*.8)*fr*uRim*uRimP${calm ? '*(1.-vCalm)' : ''};${kind === 'cornea' ? 'vec3 rf=reflect(-normalize(vViewPosition),normal);vec2 wn=normal.xy-uGlint.xy;outgoingLight+=vec3(1.5)*smoothstep(.02,-.02,length(wn*vec2(1.,.86))-uGlint.z)+vec3(.6)*smoothstep(.02,-.02,length(normal.xy-uGlint2)-.07);' : ''}${o.actor ? 'outgoingLight+=diffuseColor.rgb*uKey*(.3+.7*saturate(dot(normalize(vViewPosition),normal)));' : ''}
${puff ? 'float face=abs(dot(normalize(vViewPosition),normalize(vPlain)));diffuseColor.a*=face*face*1.5;' : ''}
#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => [kind, paints.length, !!o.wind, !!o.stem, !!toon, !!o.shell, !!o.fluff, puff, o.rim === 0, !!o.actor, soft, was === 'skin'].join()
  return m
}
export const setRim = (c, p) => { rimColor.value.set(c); rimPower.value = p }
/** A soft light from the camera's side that only falls on characters, so faces stay readable in the dark. */
export const setKey = (c, p) => keyLight.value.set(c).lerp(new Color('#fff'), .5).multiplyScalar(p)

// ------------------------------------------------------------ sculpting: soft shapes that melt together

const rad = Math.PI / 180, arr = (v, d) => Array.isArray(v) ? v : [v ?? d, v ?? d, v ?? d]
function prepare(p) {
  const o = { op: p.op ?? 'add', shape: p.shape ?? 'ball', k: p.blend, bone: p.bone, color: new Color(p.color ?? '#cccccc'), soft: p.soft ?? .01, g: p.grow ?? 0, src: p }
  if (o.shape === 'mouth') { const f = o.mouth = p.mouth, R = Math.max(f.W * 1.7, f.wall + f.deep * 2.1); o.lo = f.O.toArray().map(v => v - R); o.hi = f.O.toArray().map(v => v + R); return o }
  if (o.shape === 'sheet') { o.p = p.points; o.t = p.thick ?? .004; o.lo = [0, 1, 2].map(i => Math.min(...o.p.map(q => q[i])) - o.t); o.hi = [0, 1, 2].map(i => Math.max(...o.p.map(q => q[i])) + o.t); return o } // a thin triangle: wings, flags and fins
  if (o.shape === 'skirt') { const R = Math.max(p.r0, p.r1) * 1.12 + .02; Object.assign(o, { y0: p.y0, y1: p.y1, r0: p.r0, r1: p.r1, flat: p.flat ?? 1, z: p.z ?? 0, n: p.pleats ?? 0, amp: p.amp ?? .05, t: p.thick ?? .006, weigh: p.weigh, lo: [-R, p.y1 - .02, -R + Math.min(0, p.z ?? 0)], hi: [R, p.y0 + .02, R + Math.max(0, p.z ?? 0)] }); return o } // cloth hanging from the hips
  if (o.shape === 'panel') { Object.assign(o, { on: p.on, up: p.lift ?? .006, t: p.thick ?? .004, x: p.x ?? 0, y0: p.y0, y1: p.y1, w0: p.w0, w1: p.w1 ?? p.w0, rr: p.round ?? .008, back: p.back ? -1 : 1 }); const w = Math.max(p.w0, o.w1) + .02; o.lo = [o.x - w, p.y1 - .02, p.back ? -.35 : 0]; o.hi = [o.x + w, p.y0 + .02, p.back ? 0 : .35]; return o } // a flat piece that follows the body under it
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
function triangle([a, b, c], x, y, z) { // how far a point is from a flat triangle
  const s = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], d = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], p = [x, y, z], ba = s(b, a), cb = s(c, b), ac = s(a, c), pa = s(p, a), pb = s(p, b), pc = s(p, c), n = cr(ba, ac), edge = (e, q) => { const t = clamp(d(e, q) / d(e, e)); return (e[0] * t - q[0]) ** 2 + (e[1] * t - q[1]) ** 2 + (e[2] * t - q[2]) ** 2 }
  return Math.sqrt(Math.sign(d(cr(ba, n), pa)) + Math.sign(d(cr(cb, n), pb)) + Math.sign(d(cr(ac, n), pc)) < 2 ? Math.min(edge(ba, pa), edge(cb, pb), edge(ac, pc)) : d(n, pa) ** 2 / d(n, n))
}
const len = (a, b, c) => Math.sqrt(a * a + b * b + c * c) // Math.hypot is many times slower
function dist(o, x, y, z) {
  if (o.mouth) return mouthDistance(o.mouth, x, y, z)
  if (o.shape === 'sheet') return triangle(o.p, x, y, z) - o.t
  if (o.shape === 'skirt') { const q = (z - o.z) / o.flat, r = Math.hypot(x, q), s = clamp((o.y0 - y) / (o.y0 - o.y1)), wave = o.n ? 1 + o.amp * s * Math.cos(o.n * Math.atan2(x, q)) : 1, d = (r - mix(o.r0, o.r1, s ** .8) * wave) * .75, side = Math.abs(d) - o.t, cap = Math.max(y - o.y0, o.y1 - y); return Math.max(side, cap) }
  if (o.shape === 'panel') { const s = clamp((o.y0 - y) / (o.y0 - o.y1)), w = mix(o.w0, o.w1, s), a = Math.abs(x - o.x) - w + o.rr, b = Math.abs(y - (o.y0 + o.y1) / 2) - (o.y0 - o.y1) / 2 + o.rr, flat = len(Math.max(a, 0), Math.max(b, 0), 0) + Math.min(Math.max(a, b), 0) - o.rr; if (flat > .03 + 1.5 * o.k) return flat; if (-z * o.back > .03 + 1.5 * o.k) return -z * o.back; const d = Math.abs((typeof o.on === 'function' ? o.on(x, y, z) : field(o.on, x, y, z)) - o.up) - o.t; return Math.max(Math.max(flat, d) + (flat > -o.t && d > -o.t ? .3 * Math.min(flat + o.t, d + o.t) : 0), -z * o.back) }
  if (o.shape === 'limb') {
    const px = x - o.a[0], py = y - o.a[1], pz = z - o.a[2], t = clamp((px * o.d[0] + py * o.d[1] + pz * o.d[2]) / o.dd)
    return len(px - o.d[0] * t, py - o.d[1] * t, pz - o.d[2] * t) - (o.r0 + (o.r1 - o.r0) * t)
  }
  let a = x - o.c[0], b = y - o.c[1], c = z - o.c[2]
  if (o.m) { const m = o.m, u = m[0] * a + m[4] * b + m[8] * c, v = m[1] * a + m[5] * b + m[9] * c; c = m[2] * a + m[6] * b + m[10] * c; a = u; b = v }
  const sx = o.s[0], sy = o.s[1], sz = o.s[2]
  if (o.shape === 'box') {
    const r = o.round, qx = Math.abs(a) - sx + r, qy = Math.abs(b) - sy + r, qz = Math.abs(c) - sz + r
    return len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
  }
  if (o.shape === 'ring') return len(len(a, c, 0) - sx, b, 0) - sy
  const k0 = len(a / sx, b / sy, c / sz), k1 = len(a / (sx * sx), b / (sy * sy), c / (sz * sz))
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
export const quality = { detail: 1, hair: 1, film: false } // the film renderer gets finer shapes and more of everything that grows
export function sculptGeometry(list, { blend = .04, detail = 1, bones, focus = [], tint } = {}) {
  const parts = list.flat(9).filter(Boolean).map(p => prepare({ ...p, blend: Math.max(1e-4, p.blend ?? blend) }))
  const solid = parts.filter(p => p.op === 'add')
  if (!solid.length) throw Error('sculpt: there is no solid part')
  const lo = [0, 1, 2].map(i => Math.min(...solid.map(p => p.lo[i]))), hi = [0, 1, 2].map(i => Math.max(...solid.map(p => p.hi[i])))
  const span = Math.max(...hi.map((v, i) => v - lo[i])), cell = span / clamp(Math.round(88 * detail * (design.facets && !parts.some(p => ['panel', 'sheet', 'skirt'].includes(p.shape)) ? design.facets : quality.detail)), design.facets ? 12 : 24, 240), soft = Math.max(...parts.map(p => p.k)), B = 6
  let F, axis, X, Y, Z, nx, ny, nz, close, bx, by; const H = B / 2
  for (let pad = cell * 3 + .3 * soft, tries = 0; tries < 4; pad = pad * 1.6 + cell * 2, tries++) { // shapes that melt together grow, so make sure nothing touches the edge
  axis = lo.map((v, i) => { const out = [v - pad], end = hi[i] + pad; while (out.at(-1) < end) { const x = out.at(-1), f = focus.find(q => x > q.at[i] - q.r && x < q.at[i] + q.r); out.push(x + (f ? Math.min(cell, f.cell) : cell)) } return Float64Array.from(out) }); [X, Y, Z] = axis; [nx, ny, nz] = axis.map(a => a.length)
  F = new Float32Array(nx * ny * nz).fill(1e3); bx = Math.ceil(nx / B); by = Math.ceil(ny / B); close = []
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const at = [i, j, k].map((q, a) => { const A = axis[a], b = Math.min(A.length - 1, q + B); return [(A[q] + A[b]) / 2, (A[b] - A[q]) / 2] }), reach = Math.hypot(at[0][1], at[1][1], at[2][1]) * 1.7 + soft
    const near = parts.filter(p => { // only parts that can matter inside this block
      let s = 0; for (let a = 0; a < 3; a++) { const c = at[a][0]; s = Math.max(s, p.lo[a] - c, c - p.hi[a]) } return s < reach })
    close[i / B + bx * (j / B + by * k / B)] = near; if (!near.some(p => p.op === 'add')) continue
    const c = field(near, at[0][0], at[1][0], at[2][0]), far = Math.abs(c) > reach * 1.4
    for (let kk = k; kk < Math.min(nz, k + B); kk += H) for (let jj = j; jj < Math.min(ny, j + B); jj += H) for (let ii = i; ii < Math.min(nx, i + B); ii += H) { // exact values are only needed close to the surface
      const z1 = Math.min(nz, kk + H) - 1, y1 = Math.min(ny, jj + H) - 1, x1 = Math.min(nx, ii + H) - 1, hx = (X[x1] - X[ii]) / 2, hy = (Y[y1] - Y[jj]) / 2, hz = (Z[z1] - Z[kk]) / 2, m = far ? c : field(near, X[ii] + hx, Y[jj] + hy, Z[kk] + hz), out = far || Math.abs(m) > (len(hx, hy, hz) + cell * 1.8) * 1.9
      for (let z = kk; z <= z1; z++) for (let y = jj; y <= y1; y++) for (let x = ii; x <= x1; x++) F[x + nx * (y + ny * z)] = out ? m : field(near, X[x], Y[y], Z[z])
    }
  }
  let cut = false; for (let z = 0; z < nz && !cut; z++) for (let y = 0; y < ny && !cut; y++) { const edge = z < 2 || y < 2 || z > nz - 3 || y > ny - 3; for (let x = 0; x < nx; x += edge ? 1 : x === 1 ? Math.max(1, nx - 3) : 1) { if (F[x + nx * (y + ny * z)] < 0 && (edge || x < 2 || x > nx - 3)) { cut = true; break } if (!edge && x > 1 && x < nx - 2) x = nx - 3 } }
  if (!cut) break
  }
  const id = new Int32Array(F.length).fill(-1), pos = [], size = [], idx = [], st = [1, nx, nx * ny]
  const ED = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], C = [...Array(8).keys()].map(i => [i & 1, i >> 1 & 1, i >> 2 & 1]), co = C.map(c => c[0] + nx * c[1] + nx * ny * c[2])
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const b = x + nx * (y + ny * z); let m = 0; for (let i = 0; i < 8; i++) if (F[b + co[i]] < 0) m |= 1 << i
    if (m === 0 || m === 255) continue
    let sx = 0, sy = 0, sz = 0, c = 0
    for (const [p, q] of ED) { const a = F[b + co[p]], e = F[b + co[q]]; if (a < 0 === e < 0) continue; const t = a / (a - e); sx += mix(C[p][0], C[q][0], t); sy += mix(C[p][1], C[q][1], t); sz += mix(C[p][2], C[q][2], t); c++ }
    id[b] = pos.length / 3; pos.push(mix(X[x], X[x + 1], sx / c), mix(Y[y], Y[y + 1], sy / c), mix(Z[z], Z[z + 1], sz / c)); size.push(X[x + 1] - X[x])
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
  if (design.facets && !focus.length) for (let pass = 0; pass < 2; pass++) { // even facets look folded, uneven ones look broken
    const n = pos.length / 3, sum = new Float32Array(n * 3), deg = new Uint16Array(n); for (let i = 0; i < idx.length; i += 3) for (let j = 0; j < 3; j++) { const a = idx[i + j], b = idx[i + (j + 1) % 3]; for (let k = 0; k < 3; k++) { sum[a * 3 + k] += pos[b * 3 + k]; sum[b * 3 + k] += pos[a * 3 + k] } deg[a]++; deg[b]++ }
    for (let i = 0; i < n; i++) if (deg[i]) for (let k = 0; k < 3; k++) pos[i * 3 + k] = mix(pos[i * 3 + k], sum[i * 3 + k] / deg[i], .5)
  }
  const where = new Uint32Array(pos.length / 3); for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const v = id[x + nx * (y + ny * z)]; if (v >= 0) where[v] = (x / B | 0) + bx * ((y / B | 0) + by * (z / B | 0)) }
  const lists = close.map(l => [l, l.filter(p => p.op === 'add'), l.filter(p => p.mouth)])
  const N = pos.length / 3, nor = new Float32Array(N * 3), col = new Float32Array(N * 3), si = new Uint16Array(N * 4), sw = new Float32Array(N * 4), tone = new Color()
  for (let i = 0; i < N; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], [parts, solid, lips] = lists[where[i]], e = (tint && lips.length && Math.abs(field(lips, x, y, z)) < cell * 2 ? size[i] : cell) * .6
    const gx = field(parts, x + e, y, z) - field(parts, x - e, y, z), gy = field(parts, x, y + e, z) - field(parts, x, y - e, z), gz = field(parts, x, y, z + e) - field(parts, x, y, z - e), l = len(gx, gy, gz) || 1
    nor[i * 3] = gx / l; nor[i * 3 + 1] = gy / l; nor[i * 3 + 2] = gz / l
    const ds = solid.map(p => dist(p, x, y, z)), m = Math.min(...ds), w = {}
    let r = 0, gg = 0, b = 0, s = 0
    const mb = bones ? Math.min(...ds.filter((_, j) => !solid[j].src.ride)) : m, lead = mb < 1e6 ? mb : m // creases move with the sleeve they lie on
    solid.forEach((p, j) => {
      const q = Math.exp(-(ds[j] - m) / (size[i] * .45)); r += p.color.r * q; gg += p.color.g * q; b += p.color.b * q; s += q
      if (bones && (!p.src.ride || lead === m && mb !== m)) { const h = Math.exp(-(ds[j] - lead) / (.22 * p.k + cell * .5)); if (h > .004) for (const [bn, v] of p.src.weigh ? p.src.weigh(x, y, z) : [[p.bone, 1]]) if (v > .01) w[bn] = Math.max(w[bn] ?? 0, h * v) }
    })
    tone.setRGB(r / s, gg / s, b / s); if (tint) tint(new V3(x, y, z), tone); col.set([tone.r, tone.g, tone.b], i * 3)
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
    return { t: { c: q.c.toArray(), r: q.r.toArray(), s: q.s.toArray() }, m: new THREE.Matrix4().compose(q.c, q.r, q.s).invert(), c: new THREE.Vector4(p.color.r, p.color.g, p.color.b, p.soft / Math.min(q.s.x, q.s.y, q.s.z)) }
  })
  return { geo, parts, paints }
}
/** Repeats parts on the other side: x is flipped, and bones ending in L become R. */
export const mirror = (...parts) => parts.flat(9).flatMap(p => {
  const f = v => v && [-v[0], v[1], v[2]], q = { ...p, bone: p.bone?.replace(/L$/, 'R') }
  if (p.at) q.at = f(p.at); if (p.from) { q.from = f(p.from); q.to = f(p.to) } if (p.rot) q.rot = [p.rot[0], -p.rot[1], -p.rot[2]]; if (p.points) q.points = p.points.map(f); if (p.x) q.x = -p.x
  if (p.weigh) q.weigh = (x, y, z) => p.weigh(-x, y, z).map(([b, v]) => [/[LR]$/.test(b) ? b.slice(0, -1) + (b.endsWith('L') ? 'R' : 'L') : b, v])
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
// Every setting a person can have, for sliders: [setting, name, group, lowest, highest] or [setting, name, group, choices] or [setting, name, group] for a color.
const SETTINGS = [
  ['age', 'Age', 'Body', CHOICES.age], ['height', 'Height in metres', 'Body', .4, 2.4], ['build', 'Build', 'Body', .75, 1.5], ['shoulders', 'Shoulders', 'Body', .8, 1.35], ['hips', 'Hips', 'Body', .8, 1.35], ['belly', 'Belly', 'Body', 0, 1], ['skin', 'Skin', 'Body'],
  ['head.size', 'Head size', 'Head', .8, 1.3], ['head.width', 'Head width', 'Head', .85, 1.18], ['head.jaw', 'Jaw', 'Head', .75, 1.3], ['head.chin', 'Chin', 'Head', .6, 1.6], ['head.cheeks', 'Cheeks', 'Head', .5, 1.5], ['ears.size', 'Ears', 'Head', .6, 1.7], ['blush', 'Blush', 'Head', 0, 1], ['freckles', 'Freckles', 'Head', 0, 1],
  ['nose.size', 'Nose size', 'Face', .5, 1.8], ['nose.width', 'Nose width', 'Face', .7, 1.6], ['eyes.color', 'Eye color', 'Face'], ['eyes.size', 'Eye size', 'Face', .7, 1.35], ['eyes.apart', 'Eye distance', 'Face', .85, 1.2], ['eyes.lashes', 'Lashes', 'Face', 0, 1], ['brows.thick', 'Brows', 'Face', .4, 2], ['mouth.size', 'Mouth width', 'Face', .7, 1.4], ['mouth.lips', 'Lips', 'Face', .3, 1.8],
  ['hair.style', 'Hairstyle', 'Hair', CHOICES.hair], ['hair.color', 'Hair color', 'Hair'], ['hair.length', 'Hair length', 'Hair', .1, 2.6], ['hair.volume', 'Volume', 'Hair', .4, 2.4], ['hair.curl', 'Curl', 'Hair', 0, 1.6], ['hair.fringe', 'Fringe', 'Hair', CHOICES.fringe],
  ['top.kind', 'Top', 'Clothes', CHOICES.top], ['top.color', 'Top color', 'Clothes'], ['bottom.kind', 'Bottom', 'Clothes', CHOICES.bottom], ['bottom.color', 'Bottom color', 'Clothes'], ['shoes.kind', 'Shoes', 'Clothes', CHOICES.shoes], ['shoes.color', 'Shoe color', 'Clothes'],
]
const BEAST = [
  ['species', 'Species', 'Body', ANIMAL_CHOICES.species], ['coat', 'Coat', 'Body', ANIMAL_CHOICES.coat], ['height', 'Height in metres', 'Body', .25, 3], ['color', 'Color', 'Body'], ['belly', 'Belly color', 'Body'], ['accent', 'Accent', 'Body'], ['build', 'Build', 'Body', .7, 1.5], ['tummy', 'Tummy', 'Body', .8, 1.5], ['legs', 'Legs', 'Body', .6, 1.5], ['fluff', 'Fluff', 'Body', .3, 2.5],
  ['head.size', 'Head size', 'Head', .75, 1.35], ['head.cheeks', 'Cheeks', 'Head', .6, 1.4], ['muzzle.length', 'Muzzle length', 'Head', .1, 1.1], ['muzzle.width', 'Muzzle width', 'Head', .5, 1.6], ['ears.kind', 'Ears', 'Head', ANIMAL_CHOICES.ears], ['ears.size', 'Ear size', 'Head', .5, 1.8],
  ['eyes.color', 'Eye color', 'Face'], ['eyes.size', 'Eye size', 'Face', .7, 1.6], ['eyes.apart', 'Eye distance', 'Face', .8, 1.4], ['eyes.lashes', 'Lashes', 'Face', 0, 1], ['nose.size', 'Nose', 'Face', 0, 2.4], ['mouth.size', 'Mouth', 'Face', .6, 1.9], ['tail.kind', 'Tail', 'Body', ANIMAL_CHOICES.tail], ['tail.length', 'Tail length', 'Body', .3, 1.6],
]
const dig = (o, path) => path.split('.').reduce((a, k) => a?.[k], o)
// time of day -> top, horizon, ground, sun, sunlight, height, side, fill, fog, exposure, rim, rim strength, stars
export const SKIES = {
  dawn: ['#6f8fc4', '#ffd0a8', '#8a7a78', '#ffc995', 2.6, 14, -50, .9, .012, 1.05, '#ffd9b8', .45, 0], day: ['#3f86d6', '#cfe6f5', '#8f9a7c', '#fff1d6', 3.4, 48, 40, 1, .006, 1, '#cfe4ff', .3, 0],
  golden: ['#4a86d0', '#ffe6c4', '#978a76', '#ffc684', 3.8, 22, 52, .85, .007, 1, '#ffd7a6', .5, 0], sunset: ['#4a4f8f', '#ff9d73', '#6e5a68', '#ff9352', 3, 9, -40, .8, .013, 1.08, '#ff9f7a', .55, 0],
  dusk: ['#232c5c', '#c97a94', '#4b4560', '#a99cff', 1.5, 24, 60, .8, .016, 1.25, '#a48cff', .6, .5], night: ['#0a1030', '#2b4475', '#1b2440', '#9dbcff', 1.6, 42, -45, .6, .016, 1.4, '#7ea4ff', .65, 1],
  overcast: ['#a9b6c2', '#dbe1e4', '#8a8f8c', '#eef2f5', 1.3, 60, 20, 1.35, .02, 1.02, '#dfe8ee', .25, 0], storm: ['#3a4452', '#7c8894', '#474d50', '#c6d3e0', 1, 50, 30, 1, .03, 1.15, '#a8bccd', .4, 0],
}

export function makeKit(tweaks = {}) {
  const controls = [], control = c => { if (!controls.some(x => x.id === c.id)) controls.push(c); return tweaks[c.id] ?? c.value }
  const adjustable = (make, settings, o) => {
    const deep = {}; for (const [id, v] of Object.entries(tweaks)) if (settings.some(s => s[0] === id)) id.split('.').reduce((a, key, i, all) => i === all.length - 1 ? a[key] = v : a[key] ??= {}, deep)
    const def = make(o, deep)
    // Where the surface is: c.on(x, y) at the front, c.on(x, y, 'back'), or c.on(x, z, 'top'). Details placed there touch what is under them.
    let base; const under = () => base ??= def.pieces.filter(p => p.parts && !/hair|strand|lash/.test(p.mat + p.name)).map(p => p.parts.flat(9).filter(q => q && q.op !== 'paint').map(q => prepare({ ...q, blend: Math.max(1e-4, q.blend ?? p.blend ?? .04) }))), skin = (x, y, z, only) => { let d = 1e3; for (const g of under()) { const list = only ? g.filter(only) : g; if (list.length) d = Math.min(d, field(list, x, y, z)) } return d }
    def.on = (x, y, side = 'front', lift = 0) => {
      under(); const top = side === 'top', s = side === 'back' ? -1 : 1; let q = top ? 1.4 : .7 * s
      for (let i = 0; i < 160; i++) { const d = top ? skin(x, q, y) : skin(x, y, q); if (d < 4e-4) break; q -= Math.max(4e-4, d * .8) * s; if (q * s < (top ? 0 : -.5)) throw Error(`c.on(${x}, ${y}, '${side}') misses the body`) }
      return top ? [x, q + lift, y] : [x, y, q + lift * s]
    }
    // A strap, belt or scarf that lies on the body all along its way: c.wrap([[x,y,z], ...], { r, lift, color, closed }). The points only show the way round.
    def.wrap = (points, { r = .01, lift = .4 * r + .003, closed = false, bone, ...extra } = {}) => {
      const way = new THREE.CatmullRomCurve3(points.map(p => new V3(...p)), closed), n = Math.min(160, Math.max(6, Math.ceil(way.getLength() / Math.max(.006, r * .9)))), every = under().flat().filter(p => !p.op), trunk = every.filter(p => /hips|chest|neck/.test(p.bone)), body = trunk.length ? trunk : every, size = p => Math.max(...p.hi.map((v, i) => v - p.lo[i])), big = under().filter(g => g.some(p => size(p) > .06)).map(g => trunk.length ? g.filter(p => /hips|chest|neck|arm/.test(p.bone)) : g).filter(g => g.length), all = (x, y, z) => { let d = 1e3; for (const g of big) d = Math.min(d, field(g, x, y, z)); return d }, e = .003
      const lay = p => { for (let i = 0; i < 30; i++) { const d = all(p.x, p.y, p.z), r = Math.hypot(p.x, p.z); if (d < .03 || r < .02) break; p.x -= p.x / r * d * .7; p.z -= p.z / r * d * .7 } for (let i = 0; i < 24; i++) { const d = all(p.x, p.y, p.z), g = new V3(all(p.x + e, p.y, p.z) - all(p.x - e, p.y, p.z), all(p.x, p.y + e, p.z) - all(p.x, p.y - e, p.z), all(p.x, p.y, p.z + e) - all(p.x, p.y, p.z - e)); if (g.lengthSq() < 1e-12) break; p.addScaledVector(g.normalize(), (lift - d) * .8); if (Math.abs(lift - d) < 5e-4) break } return p }
      const spots = [...Array(n + 1).keys()].map(i => lay(way.getPoint(i / n))), at = i => spots[closed ? (i + n) % n : clamp(i, 0, n)]
      for (let k = 0; k < 5; k++) { const soft = spots.map((p, i) => !closed && (i === 0 || i === n) ? p : p.clone().multiplyScalar(.4).addScaledVector(at(i - 1), .3).addScaledVector(at(i + 1), .3)); soft.forEach((p, i) => spots[i].copy(k > 2 ? lay(p) : p)) }
      const on = p => bone ?? body.reduce((a, q) => { const d = dist(q, p.x, p.y, p.z); return d < a[0] ? [d, q.bone] : a }, [1e9, 'chest'])[1]
      return spots.slice(1).map((p, i) => ({ shape: 'limb', from: spots[i].toArray(), to: p.toArray(), r, bone: on(p), blend: r * .5, ...extra }))
    }
    // A flat piece of cloth on the front or back that follows the body: c.patch({ y0: top, y1: bottom, w0: half width at the top, w1: at the bottom, x, back }).
    def.patch = o => { under(); return { shape: 'panel', on: skin, bone: 'chest', ...o } } // the body is looked up first, or the patch would lie on itself
    for (const [id, name, group, a, b] of settings) { const many = Array.isArray(a), value = dig(def.settings, id) ?? (id === 'height' ? def.height : undefined) ?? (many ? a[0] : a === undefined ? '#888888' : 1); control({ id, name, group, kind: many ? 'choice' : a === undefined ? 'color' : 'number', value, ...(many ? { options: a } : { min: a, max: b }) }) }
    return def
  }
  const updates = [], group = new THREE.Group()
  const k = {
    controls, control_: control,
    /** Named settings the maker of the film can move: k.control('Tree height', 4, 1, 8), k.tint('Door', '#a33'), k.choose('Weather', 'rain', ['rain', 'snow']). */
    control: (name, value, min = 0, max = 1, group = 'Settings') => control({ id: name, name, group, kind: 'number', value, min, max }), tint: (name, value, group = 'Colors') => control({ id: name, name, group, kind: 'color', value }), choose: (name, value, options, group = 'Settings') => control({ id: name, name, group, kind: 'choice', value, options }),
    /** An adjustable person: see the list of settings. */
    person: (o = {}) => adjustable(person, SETTINGS, o),
    /** An adjustable animal or creature. */
    animal: (o = {}) => adjustable(animal, BEAST, o),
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
      if (m?.userData?.turned && Math.max(w, d) > h * 1.2) m = m.userData.turned(w > d ? 'x' : 'z')
      const r = Math.min(o.round ?? .02, w / 2.01, h / 2.01, d / 2.01), s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r
      if (r < .003 || Math.min(w, h, d) < .035) return k.mesh(new THREE.BoxGeometry(w, h, d), m, o)
      s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath()
      const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 2 }); g.translate(0, 0, -(d - 2 * r) / 2)
      return k.mesh(g, m, o)
    },
    ball: (r, m, o = {}) => { const big = Math.max(...arr(r, .5)), n = big < .02 ? 12 : big < .07 ? 18 : big < .2 ? 28 : 40; return k.mesh(new THREE.SphereGeometry(1, n, Math.round(n * .7)).scale(...arr(r, .5)), m, o) },
    cylinder: (r0, r1, h, m, o) => k.mesh(new THREE.CylinderGeometry(r1, r0, h, Math.round(Math.min(96, Math.max(28, 28 + 48 * Math.max(r0, r1)))), 1), m, o), // a wide one, such as a rug, needs more sides to look round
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
      k.ground = k.earth = height; k.surface = kind; const m = k.mesh(g, mat('#ffffff', kind, { vertexColors: true })); m.castShadow = false; return k.add(m)
    },
    /** A walkable surface above the ground: a bridge, porch or stage. */
    deck({ at = [0, 0], size = [1, 1], turn = 0, y = .3 }) {
      const below = k.ground, c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180)
      k.ground = (x, z) => { const dx = x - at[0], dz = z - at[1], u = dx * c - dz * s, v = dx * s + dz * c; return Math.abs(u) <= size[0] / 2 && Math.abs(v) <= size[1] / 2 ? Math.max(below(x, z), typeof y === 'function' ? y(u, v) : y) : below(x, z) }
    },
    grass({ n = 9000, area = 14, where = () => true, height = .22, color = '#6f9e3f', tip = '#c3d97a', seed = 3 } = {}) {
      const g = new THREE.BufferGeometry(), fine = quality.film; if (fine) n = Math.min(110000, n * 3.6)
      if (fine) { const P = [], N = [], C = [], I = [], a = new Color(color), b = new Color(tip), R = 4; for (let i = 0; i <= R; i++) { const u = i / R, w = .0125 * (1 - u ** 1.7) + .0008, z = .34 * u * u, y = u * (1 - .12 * u); for (const e of [-1, 1]) { P.push(e * w, y, z + Math.abs(e) * .004); N.push(e * .35, .75, -.3 + .2 * u); const c = a.clone().multiplyScalar(mix(.5, 1, u)).lerp(b, u * u * .75); C.push(c.r, c.g, c.b) } if (i) { const o = i * 2 - 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2) } } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I) }
      const w = .034; if (!fine) {
      g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * .7, .5, .06, w * .7, .5, .06, 0, 1, .2], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2], 3))
      const a = new Color(color), b = new Color(tip); g.setAttribute('color', new THREE.Float32BufferAttribute([a, a, a.clone().lerp(b, .45), a.clone().lerp(b, .45), b].flatMap(x => x.toArray()), 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]) }
      const im = new THREE.InstancedMesh(g, mat('#ffffff', 'leaf', { vertexColors: true, wind: .22, stem: 1, vary: 0, bump: 0, rim: 0 }), n), r = rng(seed), M = new THREE.Matrix4(), e = new THREE.Euler(), t = new Color(); let i = 0
      for (let tries = 0; i < n && tries < n * 4; tries++) { const x = (r() + r() - 1) * area, z = (r() + r() - 1) * area; if (!where(x, z)) continue; const s = height * mix(.5, 1.35, r()) * mix(.7, 1.3, noise(x * .7, z * .7)); M.compose(new V3(x, k.ground(x, z) - .01, z), new THREE.Quaternion().setFromEuler(e.set(0, r() * 6.283, (r() - .5) * .5)), new V3(fine ? mix(.6, 1.3, r()) * Math.min(1, s * 5) : Math.min(1, s * 4), s, s)); im.setMatrixAt(i, M); im.setColorAt(i++, t.setScalar(mix(fine ? .6 : .78, fine ? 1.2 : 1.12, r()))) }
      im.count = i; im.receiveShadow = true; im.frustumCulled = false; return k.add(im)
    },
    leaves(points, { size = .16, color = '#5d8f3a', tip = '#9cc25a', seed = 1, n = 9 } = {}) {
      const r = rng(seed), g = new THREE.BufferGeometry(); if (quality.film) { n = Math.round(n * 1.7); size *= .82 }
      if (quality.film) { g.setAttribute('position', new THREE.Float32BufferAttribute([0, -.5, 0, -.2, -.24, .05, .2, -.24, .05, -.27, .06, .09, .27, .06, .09, -.13, .34, .05, .13, .34, .05, 0, .58, -.05, 0, .02, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, .4, 0, .9, -.4, 0, .9, .4, 0, .9, -.4, 0, .9, .4, .1, .9, -.4, .1, .9, 0, .3, .95, 0, 0, 1], 3)); g.setIndex([0, 8, 1, 0, 2, 8, 1, 8, 3, 2, 4, 8, 3, 8, 5, 4, 6, 8, 5, 8, 7, 6, 7, 8]) }
      else { g.setAttribute('position', new THREE.Float32BufferAttribute([0, -.5, 0, -.32, 0, .08, .32, 0, .08, 0, .55, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(4).fill([0, 0, 1]).flat(), 3)); g.setIndex([0, 2, 1, 1, 2, 3]) }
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
        g.add(k.leaves(tips, { size: h * (kind === 'pine' ? .034 : .055), color: c, tip: t, seed, n: kind === 'pine' ? 9 : 300 }))
      }
      return g
    },
    bush: ({ size = .6, color = '#55833a', tip = '#a3c25e', seed = 1 } = {}) => { const r = rng(seed), p = [...Array(6)].map(() => [(r() - .5) * size * 1.2, size * mix(.25, .6, r()), (r() - .5) * size * 1.2, size * mix(.3, .45, r())]); return k.group_(k.sculpt(p.map(([x, y, z, R]) => ({ at: [x, y, z], r: R * .86, color: '#' + new Color(color).multiplyScalar(.85).getHexString() })), { mat: 'leaf', blend: .1, detail: .5 }), k.leaves(p, { size: size * .2, color, tip, seed, n: 200 })) },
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
      (k.waters ??= []).push({ level, size, at })
      const g = new THREE.PlaneGeometry(size, size, 1, 1).rotateX(-Math.PI / 2), m = new THREE.MeshStandardMaterial({ color, roughness: .12, metalness: .1, transparent: true, opacity: .94 })
      m.onBeforeCompile = s => { s.uniforms.uT = time; s.uniforms.uDeep = { value: new Color(deep) }; s.uniforms.uW = { value: waves }
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;')
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;uniform float uT,uW;uniform vec3 uDeep;${NOISE}
float wv(vec2 p){return n3(vec3(p*vec2(.55,1.1)+uT*.22,uT*.3))+.45*n3(vec3(p*vec2(1.9,2.6)-uT*.35,uT*.5))+.2*n3(vec3(p*6.+uT*.4,uT));}`)
          .replace('#include <normal_fragment_maps>', `float ds=length(vViewPosition),ee=.04+ds*.004;float w0=wv(vW.xz);vec3 wn=normalize(vec3(w0-wv(vW.xz+vec2(ee,0.)),ee*5.5/max(.05,uW)*(1.+ds*.02),w0-wv(vW.xz+vec2(0.,ee))));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);
float fz=pow(1.-saturate(dot(normalize(vViewPosition),normal)),4.);diffuseColor.rgb=mix(mix(uDeep,diffuseColor.rgb,smoothstep(.45,1.15,w0)),diffuseColor.rgb*1.25,fz);diffuseColor.rgb+=smoothstep(1.2,1.42,w0)*.45*uW;`) }
      const w = new THREE.Mesh(g, m); w.position.set(at[0], level, at[1]); w.receiveShadow = true; w.userData.water = 1; return k.add(w)
    },
    /** A house with its door to +z. style: 'plaster', 'timber' (beams in the walls) or 'boards'. sign: 'fish', 'bread', 'anchor' or 'cup'. */
    house({ w = 3, d = 2.6, h = 2.2, wall = '#e9dcc3', roof = '#a5473a', trim = '#6b4630', lit = 1, door = true, chimney = true, style = 'plaster', shutters = '#5f7f86', doorColor, plants = 1, sign = null, balcony = false, seed } = {}) {
      const g = new THREE.Group(), r = rng(seed ?? Math.round((w * 7 + h * 31 + parseInt(wall.slice(1), 16) % 97) * 10)), W = mat(wall, style === 'boards' ? 'wood' : 'plaster'), T = mat(trim, 'wood'), rh = w * .5, L = mat('#ff8f24', 'plain', { glow: lit * .85 }), curtain = mat('#f3dcae', 'plain', { glow: lit * .35 }), stone = mat('#8b8178', 'stone'), iron = mat('#3a3740', 'metal'), shade = (c, a) => '#' + new Color(c).multiplyScalar(a).getHexString(), S = mat(shutters, 'wood'), F = d / 2
      g.add(k.box([w, h, d], W, { at: [0, h / 2, 0], round: .03 }), k.extrude([[-w / 2, 0], [w / 2, 0], [0, rh]], d - .02, W, { at: [0, h, 0] }))
      for (const [n, len, at] of [[Math.round(w / .42), w, x => [x, F + .02, 0]], [Math.round(d / .42), d, x => [w / 2 + .02, x, 90]], [Math.round(d / .42), d, x => [-w / 2 - .02, x, 90]]]) for (let q = 0; q < n; q++) { const [x, z, turn] = at((q + .5) / n * len - len / 2), hh = .2 + .14 * r(); g.add(k.box([len / n - .02, hh, .14], mat(shade('#8b8178', .82 + .34 * r()), 'stone'), { at: [x, hh / 2, z], rot: [0, turn, 0], round: .035 })) } // foundation stones
      // The roof: a board under rows of curved tiles, each with its own shade, some a little out of line.
      const sl = Math.hypot(w / 2, rh) + .3, an = Math.atan2(rh, w / 2), D = d + .56, rows = Math.ceil(sl / .21), cols = Math.ceil(D / .19), P = [], N = [], C = [], q = new Color(), base = new Color(roof)
      for (const s of [-1, 1]) {
        const X = new V3(s * Math.cos(an), -Math.sin(an), 0), up = new V3(s * Math.sin(an), Math.cos(an), 0), top = new V3(0, h + rh + .05, 0), sag = u => -.035 * Math.sin(u * Math.PI)
        g.add(k.box([sl, .06, D - .08], T, { at: top.clone().addScaledVector(X, sl / 2).addScaledVector(up, -.035).toArray(), rot: [0, 0, -s * an / rad], round: .01 }))
        for (let a = 0; a < rows; a++) for (let b = 0; b < cols; b++) {
          const z0 = (b + (a % 2) * .5) / cols * D - D / 2 - .02, wid = D / cols * .97, u0 = a / rows * sl + .012 * (r() - .5), len = sl / rows * 1.28, lift = .03 * r() * (r() < .12 ? 2.4 : 1); q.copy(base).multiplyScalar(.74 + .42 * r()); if (r() < .06) q.lerp(new Color('#7d8a56'), .5)
          const pt = (c, e) => top.clone().addScaledVector(X, u0 + len * e).addScaledVector(up, .022 + .042 * e + lift * e + .034 * Math.sin(c * Math.PI) + sag((z0 + D / 2) / D)).setZ(z0 + wid * c), nn = c => up.clone().addScaledVector(new V3(0, 0, 1), -Math.cos(c * Math.PI) * .75).normalize()
          for (let c = 0; c < 3; c++) for (const [x, e] of s > 0 ? [[0, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1]] : [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) { const o = (c + (s > 0 ? 1 - x : x)) / 3, v = pt(s > 0 ? 1 - o : o, e), m = nn(s > 0 ? 1 - o : o); P.push(v.x, v.y, v.z); N.push(m.x, m.y, m.z); C.push(q.r, q.g, q.b) }
        }
        for (const z of [-D / 2 + .02, D / 2 - .02]) g.add(k.box([sl + .04, .15, .05], T, { at: top.clone().addScaledVector(X, sl / 2).addScaledVector(up, -.03).setZ(z).toArray(), rot: [0, 0, -s * an / rad], round: .012 }))
        const eave = top.clone().addScaledVector(X, sl + .02); g.add(k.cylinder(.05, .05, D, iron, { at: [eave.x, eave.y - .02, 0], rot: [90, 0, 0] }), k.cylinder(.032, .032, h - .1, iron, { at: [s * (w / 2 + .05), h / 2 - .02, F - .1] }))
      }
      const tiles = new THREE.BufferGeometry(); tiles.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tiles.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); tiles.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.add(k.mesh(tiles, mat('#ffffff', 'clay', { vertexColors: true, double: true })), k.cylinder(.07, .07, D + .02, mat(shade(roof, .8), 'stone'), { at: [0, h + rh + .11, 0], rot: [90, 0, 0] }))
      const blooms = ['#e2574c', '#f2c14e', '#f3d9e4', '#d8608c'], win = (x, y, z, turn = 0, box = false, small = false) => {
        const a = small ? .8 : 1, o = k.group_(k.box([.64 * a, .8 * a, .08], T, { round: .015 }), k.box([.52 * a, .68 * a, .1], L, { round: .005 }), ...[-1, 1].map(s => k.extrude([[0, .33], [-s * .2, .33], [-s * .13, .04], [-s * .04, -.32], [0, -.32]].map(([x, y]) => [x * a + s * .255 * a, y * a]), .012, curtain, { at: [0, 0, .052], round: 0 })), k.box([.03, .68 * a, .12], T, { round: .005 }), k.box([.52 * a, .03, .12], T, { at: [0, .06, 0], round: .005 }), k.box([.8 * a, .07, .2], T, { at: [0, -.43 * a, .04], round: .015 }))
        if (!small) for (const s of [-1, 1]) { const open = 8 + 16 * r(), leaf = k.group_(k.box([.29, .78, .035], S, { at: [s * .15, 0, 0], round: .01 }), ...[-.24, 0, .24].map(yy => k.box([.24, .035, .05], mat(shade(shutters, .8), 'wood'), { at: [s * .15, yy, .01], round: .008 }))); leaf.position.set(s * .33, 0, .05); leaf.rotation.y = -s * open * rad; o.add(leaf) }
        if (box && plants) { o.add(k.box([.74, .15, .2], mat(shade(trim, 1.2), 'wood'), { at: [0, -.5, .16], round: .015 }), k.leaves([[-.24, -.4, .18, .1], [0, -.38, .2, .12], [.24, -.4, .18, .1], [.1, -.5, .27, .07], [-.18, -.52, .27, .07]], { size: .07, color: '#5f8443', tip: '#a3bf5e' })); for (let i = 0; i < 9; i++) o.add(k.ball(.026 + .014 * r(), mat(blooms[i % 4], 'plain'), { at: [-.3 + i * .075, -.33 + .06 * r(), .2 + .1 * r()] })) }
        o.position.set(x, y, z); o.rotation.y = turn; return o
      }
      const wy = Math.min(h * .58, 1.42); g.add(win(w * .24, wy, F + .02, 0, true), win(w / 2 + .02, wy, 0, Math.PI / 2), win(-w / 2 - .02, wy, 0, -Math.PI / 2)); if (!door) g.add(win(-w * .24, wy, F + .02)); if (h > 1.8) g.add(win(0, h + rh * .3, F + .02, 0, false, w < 2.6))
      if (h > 2.95) g.add(win(-w * .24, h - .32, F + .02, 0, false, true), win(w * .24, h - .32, F + .02, 0, false, true))
      if (style === 'timber') { const beam = (x0, y0, x1, y1) => g.add(k.box([Math.hypot(x1 - x0, y1 - y0), .11, .07], T, { at: [(x0 + x1) / 2, (y0 + y1) / 2, F + .012], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0) / rad], round: .012 })); beam(-w / 2, h - .02, w / 2, h - .02); beam(-w / 2 + .05, .3, -w / 2 + .05, h); beam(w / 2 - .05, .3, w / 2 - .05, h); beam(-w / 2 + .1, h * .98, -w * .1, h + rh * .74); beam(w / 2 - .1, h * .98, w * .1, h + rh * .74); beam(0, h + rh * .62, 0, h + rh * .95) }
      else if (style === 'plaster') for (let i = 0; i < 4; i++) { const x = (r() - .5) * w * .8, y = .35 + r() * (h - .6); if (Math.abs(x + w * .2) > .6 && Math.abs(x - w * .24) > .7) for (let b = 0; b < 5; b++) g.add(k.box([.17, .065, .03], mat(shade('#b0694e', .8 + .3 * r()), 'stone'), { at: [x + (b % 2) * .19 - (b > 2 ? .08 : 0), y + Math.floor(b / 2) * .08, F + .008], round: .012 })) } // bricks where the plaster fell off
      if (door) {
        const x = -w * .2, c = doorColor ?? shade(roof, .9); g.add(k.box([.95, 1.68, .1], T, { at: [x, .86, F + .02] })); for (let i = 0; i < 4; i++) g.add(k.box([.185, 1.5, .1], mat(shade(c, .88 + .2 * r()), 'wood'), { at: [x - .29 + i * .193, .84, F + .05], round: .014 }))
        g.add(k.box([.3, .3, .115], T, { at: [x, 1.24, F + .055] }), k.box([.23, .23, .125], L, { at: [x, 1.24, F + .055], round: .005 }), k.ball(.035, mat('#d9b25a', 'gold'), { at: [x + .28, .78, F + .13] }), ...[.45, 1.02].map(y => k.box([.3, .035, .03], iron, { at: [x - .24, y, F + .11], round: .005 })), k.box([1.25, .13, .55], stone, { at: [x, .065, F + .3], round: .03 }), k.box([1.05, .1, .26], stone, { at: [x, .18, F + .16], round: .03 }))
        for (const s of [-1, 1]) g.add(k.box([.06, .06, .42], T, { at: [x + s * .46, 1.83, F + .22], rot: [18, 0, 0], round: .01 })); g.add(k.box([1.2, .05, .52], mat(shade(roof, .86), 'wood'), { at: [x, 1.9, F + .26], rot: [16, 0, 0], round: .015 })); const l = k.lantern({ size: .2, power: 0 }); l.position.set(x + .62, 1.72, F + .16); g.add(l)
      }
      if (balcony && h > 2.6) { const y = h - .06; g.add(k.box([w * .66, .07, .62], T, { at: [0, y - .5, F + .3] })); for (let i = 0; i <= 8; i++) g.add(k.box([.035, .5, .035], T, { at: [(i / 8 - .5) * w * .64, y - .24, F + .58], round: .006 })); g.add(k.box([w * .68, .05, .06], T, { at: [0, y + .02, F + .58], round: .012 })) }
      if (sign) { const x = w * .46, y = Math.min(h - .3, 2.15), b = k.group_(k.box([.5, .4, .035], T, { round: .03 }), k.box([.44, .34, .045], mat('#f1e4c6', 'plaster'), { round: .02 })), ink = mat('#33495a', 'plain'), both = o => { b.add(o); const c = o.clone(); c.position.z *= -1; b.add(c) }
        if (sign === 'fish') { both(k.ball([.13, .06, .012], ink, { at: [-.02, 0, .025] })); both(k.ball([.045, .07, .012], ink, { at: [.14, 0, .025] })) } if (sign === 'anchor') { both(k.box([.03, .24, .012], ink, { at: [0, 0, .028] })); both(k.box([.14, .026, .012], ink, { at: [0, .06, .028] })); both(k.mesh(new THREE.TorusGeometry(.09, .015, 6, 20, Math.PI).rotateZ(Math.PI), ink, { at: [0, -.03, .028] })) }
        if (sign === 'bread') both(k.ball([.13, .07, .02], mat('#c98a45', 'plain'), { at: [0, -.01, .025] })); if (sign === 'cup') { both(k.cylinder(.055, .075, .13, ink, { at: [-.02, -.01, 0] })); both(k.mesh(new THREE.TorusGeometry(.04, .012, 6, 16), ink, { at: [.07, 0, .028] })) }
        b.position.set(x, y - .28, F + .42); b.rotation.y = Math.PI / 2; g.add(k.box([.04, .04, .75], iron, { at: [x, y, F + .35], round: .008 }), k.cylinder(.008, .008, .1, iron, { at: [x, y - .05, F + .25] }), k.cylinder(.008, .008, .1, iron, { at: [x, y - .05, F + .6] }), b); k.animate(t => { b.rotation.x = .05 * Math.sin(t * 1.3 + x * 5) }) }
      if (plants > .5 && r() < .75) g.add(k.leaves(Array.from({ length: 9 }, (_, i) => [w / 2 - .1 - .22 * r(), .25 + i * h * .085, F + .04 + .03 * r(), .13 + .07 * r()]), { size: .085, color: '#557a40', tip: '#93b058' })) // ivy at a corner
      if (chimney) g.add(k.box([.4, 1.15, .4], mat('#8f6a5a', 'stone'), { at: [w * .27, h + rh * .8, -d * .2] }), k.box([.5, .1, .5], mat('#6f5247', 'stone'), { at: [w * .27, h + rh * .8 + .58, -d * .2] }), k.cylinder(.1, .08, .22, mat('#b0694e', 'stone'), { at: [w * .27, h + rh * .8 + .72, -d * .2] }))
      return g
    },
    /** A wooden boat afloat: the origin is on the waterline in the middle and the bow points to +z. rig: 'sail', 'furled', 'cabin' or 'none'. It rocks by itself. */
    boat({ length = 4, color = '#b5473c', stripe = '#f1e3c8', below = '#7a3b30', wood = '#9a6b42', rig = 'sail', sail = '#f3e2c2', seed = 1, rock = 1, lamp = true } = {}) {
      const g = new THREE.Group(), r = rng(seed * 13 + 5), len = length, B = len * .19, H = len * .13, W = mat(wood, 'wood'), D = mat('#5d4030', 'wood'), line = mat('#c9b48a', 'cloth'), iron = mat('#3f3c42', 'metal'), P = [], C = [], q = new Color(), bare = new Color(wood)
      const wide = u => B * (u > 0 ? 1 - u ** 2.6 : 1 - .34 * u * u), rim = u => H * (1 + .75 * u * u * (u > 0 ? 1 : .45)), low = u => -H * .75 + (u > .55 ? ((u - .55) / .45) ** 2 * H * 1.35 : 0)
      const at = (u, v, out = 0, side = 1) => { const a = v * Math.PI / 2, b = wide(u), x = b * Math.sin(a) ** .72; return [side * (x + out * Math.min(1, .35 + v)), mix(low(u), rim(u), (1 - Math.cos(a)) * .75 + v * .25) - out * (1 - v), u * len / 2 + (u > .9 ? out * .5 : 0)] }
      const face = (f, nu, nv, col, flip) => { for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (const [a, b] of flip ? [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) { P.push(...f((i + a) / nu, (j + b) / nv)); const c = col((i + a) / nu, (j + b) / nv); C.push(c.r, c.g, c.b) } }
      const rows = 7, shine = (base, s, k0) => (i, j) => { const w = k.fbm(i * 7 + s * 5, j * 1.5 + s * 9); return q.set(base).multiplyScalar(k0 * (.88 + .24 * k.fbm(i * 22 + s, j * 4))).lerp(bare, w > .6 ? Math.min(1, (w - .6) * 12) * .7 : 0).clone() }
      for (const s of [1, -1]) for (let n = 0; n < rows; n++) { // planks that lap over each other, like a real clinker boat
        const v0 = n / rows, v1 = (n + 1) / rows + .012, base = n === rows - 1 ? stripe : n < 3 ? below : color, tint = .86 + .24 * r(), P1 = (u, v, o) => at(u * 1.996 - 1, mix(v0, v1, v), o * len / 4, s), out = v => .03 * (1 - v) + .004
        face((u, v) => P1(u, v, out(v)), 26, 2, shine(base, n + seed, tint), s < 0); face((u, v) => P1(u, v, out(v) - .03), 26, 2, shine(wood, n + 9, tint * .8), s > 0); face((u, v) => P1(u, 0, out(0) - .03 * (1 - v)), 26, 1, shine(base, n, tint * .55), s < 0)
      }
      for (const s of [1, -1]) face((u, v) => { const p = at(-.998, v, 0, 1); return [p[0] * u * s, p[1] + (1 - u) * (rim(-1) - p[1]) * .0, p[2]] }, 3, 10, shine(color, 3, .8), s > 0) // the flat stern
      const hull = new THREE.BufferGeometry(); hull.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); hull.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); hull.computeVertexNormals(); g.add(k.mesh(hull, mat('#ffffff', 'wood', { vertexColors: true, along: 'z', double: true })))
      const edge = (s, v, out, n = 24) => Array.from({ length: n + 1 }, (_, i) => at(i / n * 1.996 - 1, v, out, s)), t = len * .012
      for (const s of [1, -1]) g.add(k.tube(edge(s, 1, t * .6), t * 1.5, W)); g.add(k.tube([...Array.from({ length: 12 }, (_, i) => { const u = -1 + i / 11 * 1.99; return [0, low(u) - t, u * len / 2] }), [0, rim(1) + len * .05, len / 2 + t * 2]], t * 1.6, D), k.tube([[-wide(-1), rim(-1), -len / 2], [0, rim(-1) + len * .012, -len / 2], [wide(-1), rim(-1), -len / 2]], t * 1.5, W))
      g.add(k.box([B * 1.15, .03, len * .62], W, { at: [0, -H * .3, -len * .05], round: .008 })); for (const u of [-.55, -.05, .42]) g.add(k.box([wide(u) * 1.9, len * .014, len * .075], W, { at: [0, rim(u) * .55, u * len / 2], round: .01 }))
      for (const s of [1, -1]) for (const u of [-.45, .15]) { const p = at(u, .97, len * .035, s); g.add(k.cylinder(len * .02, len * .02, len * .06, mat('#e8dcc4', 'rubber'), { at: [p[0], p[1] - len * .05, p[2]] }), k.cylinder(.006, .006, len * .05, line, { at: [p[0], p[1] - len * .005, p[2]] })) } // fenders
      const mast = [0, 0, len * .1], top = len * (rig === 'cabin' ? .62 : .98), rope = (a, b, sag = 0) => g.add(k.tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2], b], len * .0024, line))
      if (rig !== 'none') {
        g.add(k.cylinder(len * .014, len * .008, top + H, W, { at: [0, (top - H) / 2, mast[2]] }), k.ball(len * .013, mat('#d9b25a', 'gold'), { at: [0, top, mast[2]] }))
        rope([0, top * .96, mast[2]], [0, rim(1) + len * .04, len / 2]); for (const s of [1, -1]) rope([0, top * .9, mast[2]], at(.05, 1, 0, s)); rope([0, top * .96, mast[2]], [0, rim(-1), -len / 2], .02)
        const flag = k.mesh(new THREE.PlaneGeometry(len * .1, len * .05, 8, 3), mat(color, 'cloth', { double: true, wind: .03 }), { at: [0, top * .97, mast[2] - len * .055], rot: [0, 90, 0] }); g.add(flag); k.animate(a => { flag.rotation.y = Math.PI / 2 + .25 * Math.sin(a * 2.3 + seed) })
      }
      if (rig === 'sail' || rig === 'furled') {
        const y = rim(0) + len * .13, back = -len * .4, boom = k.cylinder(len * .011, len * .009, len * .5, W, { at: [0, y, mast[2] - len * .25], rot: [90, 0, 0] }); g.add(boom)
        if (rig === 'sail') { // cloth with a belly, seams, a patch and rows of reef ties
          const N = 14, f = (u, v) => { const yy = mix(y + len * .02, top * .92, v), z0 = mast[2] - len * .012, z1 = mix(back, mast[2] - len * .06, v ** .92), b = Math.sin(u * Math.PI) * Math.sin(Math.min(1, v * 1.1 + .1) * Math.PI) * len * .05; return [b, yy + (1 - v) * u * len * .02, mix(z0, z1, u)] }, sp = [], sc = [], base = new Color(sail)
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) { const u = (i + a) / N, v = (j + b) / N; sp.push(...f(u, v)); q.copy(base).multiplyScalar((Math.floor((j + .5) / N * 5) % 2 ? .93 : 1) * (.93 + .1 * k.fbm(u * 4, v * 5 + seed))); sc.push(q.r, q.g, q.b) }
          const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); c.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3)); c.computeVertexNormals(); g.add(k.mesh(c, mat('#ffffff', 'cloth', { vertexColors: true, double: true })))
          for (const v of [.2, .4, .6]) for (let i = 1; i < 6 - v * 4; i++) { const p = f(i / (6 - v * 4), v); g.add(k.cylinder(.005, .005, len * .03, line, { at: [p[0] + .012, p[1] - len * .014, p[2]] })) } for (const e of [0, 1]) g.add(k.tube(Array.from({ length: 9 }, (_, i) => f(e, i / 8)), len * .003, line))
        } else { for (let i = 0; i < 7; i++) g.add(k.ball([len * .03, len * (.03 + .008 * r()), len * .045], mat(sail, 'cloth'), { at: [0, y + len * .03, mast[2] - len * (.05 + i * .065)] })); for (let i = 0; i < 6; i++) g.add(k.mesh(new THREE.TorusGeometry(len * .034, .006, 6, 16), line, { at: [0, y + len * .025, mast[2] - len * (.08 + i * .065)] })) }
      }
      if (rig === 'cabin') { const z = -len * .12, h = len * .2, w = B * 1.15, y = rim(0) * .7, glow = mat('#ffb65a', 'plain', { glow: 1 }), white = mat(stripe, 'wood'); g.add(k.box([w, h, len * .24], white, { at: [0, y + h / 2, z], round: .03 }), k.box([w * 1.2, len * .014, len * .3], mat(color, 'wood'), { at: [0, y + h + len * .008, z], round: .012 })); for (const s of [-1, 1]) g.add(k.box([w * .34, h * .4, .02], glow, { at: [s * w * .23, y + h * .64, z + len * .12], round: .005 }), k.box([.02, h * .4, len * .1], glow, { at: [s * w / 2, y + h * .64, z], round: .005 })); g.add(k.cylinder(len * .018, len * .016, len * .11, iron, { at: [w * .2, y + h + len * .06, z - len * .06] }), k.box([.02, h * .75, len * .07], D, { at: [w / 2, y + h * .38, z - len * .08], round: .005 })) }
      if (lamp) { const l = k.lantern({ size: len * .05, power: 0 }); l.position.set(0, rig === 'none' ? rim(1) + len * .1 : top * .55, rig === 'none' ? len * .46 : mast[2] + len * .03); g.add(l) }
      const coil = new THREE.Group(); for (let i = 0; i < 4; i++) coil.add(k.mesh(new THREE.TorusGeometry(len * .035 - i * .004, len * .005, 6, 22), line, { at: [0, i * len * .008, 0], rot: [90, 0, 0] })); coil.position.set(B * .3, rim(.42) * .55 + len * .012, len * .21); g.add(coil)
      const out = k.group_(g); k.animate(a => { g.position.y = rock * .035 * Math.sin(a * 1.1 + seed * 2); g.rotation.z = rock * .035 * Math.sin(a * .9 + seed); g.rotation.x = rock * .02 * Math.sin(a * 1.3 + seed * 3) }); return out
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
    sky(o = {}) {
      const s = { time: 'day', ...(typeof o === 'string' ? { time: o } : o) }, set = (id, name, key, value, min, max) => { const v = control({ id: 'light.' + id, name, group: 'Light', kind: 'number', value: +value.toFixed(3), min, max }); if ('light.' + id in tweaks) s[key] = v }
      const was = s.time; s.time = control({ id: 'light.time', name: 'Time of day', group: 'Light', kind: 'choice', value: was, options: ['dawn', 'day', 'golden', 'sunset', 'dusk', 'night', 'overcast', 'storm'] }); if (s.time !== was) for (const key of ['top', 'horizon', 'ground', 'sun', 'power', 'height', 'fill', 'fog', 'exposure', 'stars']) delete s[key]
      const d = SKIES[s.time] ?? SKIES.day
      set('side', 'Sun direction', 'side', s.side ?? d[6], -180, 180); set('height', 'Sun height', 'height', s.height ?? d[5], 2, 85); set('power', 'Sunlight', 'power', s.power ?? d[4], 0, 7); set('fill', 'Light in the shadows', 'fill', s.fill ?? d[7], .2, 2.2); set('exposure', 'Brightness', 'exposure', s.exposure ?? d[9], .5, 2); set('fog', 'Mist', 'fog', s.fog ?? d[8], 0, .05); set('clouds', 'Clouds', 'clouds', s.clouds ?? .5, 0, 1)
      k.sky_ = s
    },
  }
  return k
}
export { field as sdf, prepare }
