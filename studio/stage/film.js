// The stage: light, sky, lenses and shots. Loads the code Claude wrote and renders any moment of it.
import * as THREE from './three.module.js'
import { depth, effect, EFFECTS, overlay } from './effects.js'
import { makeKit, SKIES, setDesign, design, quality, look, LOOKS, time, setRim, setKey, clamp, mix, smooth, rng, noise, sdf, prepare } from './kit.js'
import { Actor, character, moods, ACTS } from './actor.js'
import { Solids } from './solids.js'

const { Vector3: V3, Color } = THREE, rad = Math.PI / 180
//            sky top, horizon, ground, sun color, sun power, sun height, sun side, fill, fog, exposure, rim, rim power, stars
const FS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}'
const pass = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FS, fragmentShader: 'varying vec2 vUv;' + frag, uniforms, depthTest: false, depthWrite: false })

const MOODS_ = ['neutral', 'happy', 'joy', 'sad', 'angry', 'afraid', 'worried', 'surprised', 'tired', 'determined', 'curious', 'love', 'proud']
const SIZES = ['extreme', 'close', 'medium', 'full', 'wide', 'vast'], LENS = { extreme: 24, close: 26, medium: 30, full: 33, wide: 40, vast: 48 }
// Every sound the studio can make (sound.py makes them).
export const SOUNDS = ['knock', 'door', 'creak', 'thump', 'crash', 'pop', 'boing', 'click', 'rustle', 'whoosh', 'gust', 'splash', 'drip', 'pour', 'bubbles', 'bell', 'chime', 'magic', 'sparks', 'fire', 'hiss', 'puff', 'thunder', 'glass', 'coin', 'clap', 'wings', 'paper', 'clock', 'heartbeat', 'whistle', 'horn', 'drum', 'engine', 'beep', 'crunch', 'swallow', 'snore']
export class Film {
  constructor(canvas, w, h) {
    this.w = w; this.h = h; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    r.setPixelRatio(1); r.setSize(w, h, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.info.autoReset = false
    const rt = (W, H, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, W | 0), Math.max(1, H | 0), { type: THREE.HalfFloatType, depthBuffer: false, ...o })
    this.main = rt(w, h, { samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); this.ao = rt(w / 2, h / 2); this.b1 = rt(w / 4, h / 4); this.b2 = rt(w / 4, h / 4); this.b3 = rt(w / 16, h / 16); this.b4 = rt(w / 16, h / 16); this.lens = rt(w, h); this.lit = rt(w, h); this.done = rt(w, h, { type: THREE.UnsignedByteType })
    this.cam = new THREE.PerspectiveCamera(35, w / h, .08, 400); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad); this.quad.frustumCulled = false; this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.info = r.getContext().getParameter(r.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? 7937); this.passes()
  }
  /** A new picture size, without loading the scene again. */
  size(w, h) {
    this.w = w; this.h = h; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.px.set(1 / w, 1 / h); depth.uRes.value.set(w, h)
    for (const [t, k] of [[this.main, 1], [this.ao, 2], [this.b1, 4], [this.b2, 4], [this.b3, 16], [this.b4, 16], [this.lens, 1], [this.lit, 1], [this.done, 1]]) t.setSize(Math.max(1, w / k | 0), Math.max(1, h / k | 0))
  }
  passes() {
    const px = this.px = new THREE.Vector2(1 / this.w, 1 / this.h), Z = 'uniform sampler2D tD;uniform float uN,uF;float Z(vec2 u){float d=texture2D(tD,u).x;return uN*uF/(uF-d*(uF-uN));}'
    depth.tD.value = this.main.depthTexture; depth.uRes.value.set(this.w, this.h)
    const zu = { tD: { value: this.main.depthTexture }, uN: { value: .08 }, uF: { value: 400 } }
    this.pAO = pass(`${Z}uniform vec2 px;uniform float uH;void main(){float z=Z(vUv);if(z>120.){gl_FragColor=vec4(1.);return;}float zx=Z(vUv+vec2(px.x,0.))-z,zx2=z-Z(vUv-vec2(px.x,0.)),zy=Z(vUv+vec2(0.,px.y))-z,zy2=z-Z(vUv-vec2(0.,px.y));zx=abs(zx)<abs(zx2)?zx:zx2;zy=abs(zy)<abs(zy2)?zy:zy2;
float R=.32+.012*z,s=R/(z*uH);float a0=fract(52.98*fract(dot(floor(gl_FragCoord.xy),vec2(.0671,.00584))))*6.283,o=0.;
for(int i=0;i<10;i++){float f=(float(i)+.5)/10.,a=a0+float(i)*2.4;vec2 d=vec2(cos(a),sin(a))*f*s*.5;d.x*=px.x/px.y;float e=Z(vUv+d);float pl=z+zx*d.x/px.x+zy*d.y/px.y;float g=pl-e;o+=smoothstep(.012+.002*z,R*.6,g)*smoothstep(R*2.6,R*.8,g);}
gl_FragColor=vec4(1.-o/10.*1.25);}`, { ...zu, px: { value: px }, uH: { value: 1 } })
    this.pBright = pass('uniform sampler2D t;uniform float k;void main(){vec3 c=min(texture2D(t,vUv).rgb,vec3(12.));float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(k,k+.8,l),1.);}', { t: { value: null }, k: { value: .95 } })
    this.pBlur = pass('uniform sampler2D t;uniform vec2 d;void main(){vec3 c=texture2D(t,vUv).rgb*.2;for(int i=1;i<6;i++){float w=.17*exp(-float(i*i)*.09);c+=w*(texture2D(t,vUv+d*float(i)).rgb+texture2D(t,vUv-d*float(i)).rgb);}gl_FragColor=vec4(c,1.);}', { t: { value: null }, d: { value: new THREE.Vector2() } })
    this.pLit = pass(`${Z}uniform sampler2D t,tA;uniform vec2 px;uniform float uAO;
float A(vec2 u){vec2 q=px*2.;return (texture2D(tA,u+q*vec2(.5,.5)).r+texture2D(tA,u+q*vec2(-.5,.5)).r+texture2D(tA,u+q*vec2(.5,-.5)).r+texture2D(tA,u+q*vec2(-.5,-.5)).r+texture2D(tA,u+q*vec2(1.5,.5)).r+texture2D(tA,u+q*vec2(-1.5,-.5)).r+texture2D(tA,u+q*vec2(-.5,1.5)).r+texture2D(tA,u+q*vec2(.5,-1.5)).r)*.125;}
void main(){float z=Z(vUv);vec3 c=texture2D(t,vUv).rgb;if(!(dot(c,c)<1e6))c=vec3(.2);float a=mix(1.,A(vUv),uAO*smoothstep(110.,40.,z));gl_FragColor=vec4(c*a+c*vec3(.05,.015,0.)*(1.-a),z);}`, { ...zu, t: { value: this.main.texture }, tA: { value: this.ao.texture }, px: { value: px }, uAO: { value: 1 } })
    this.pLens = pass(`uniform sampler2D t;uniform vec2 px;uniform float uInk,uFocus,uBlur,uOut;uniform vec3 uInkC;float Z(vec2 u){return texture2D(t,u).a;}
float coc(float z){return clamp(abs(z-uFocus)/max(z,.01)-.08,0.,.8)*uBlur;}
void main(){float z=Z(vUv);vec3 c=texture2D(t,vUv).rgb;
if(uInk>0.){vec2 o=px*uOut;float l=Z(vUv-vec2(o.x,0.)),r=Z(vUv+vec2(o.x,0.)),d=Z(vUv-vec2(0.,o.y)),u=Z(vUv+vec2(0.,o.y));float e=max(abs(l+r-2.*z),abs(u+d-2.*z))/z;float w=smoothstep(.022,.06,e)*uInk*smoothstep(60.,12.,min(z,min(min(l,r),min(u,d))));c=mix(c,uInkC,clamp(w,0.,1.));}
if(uBlur>0.){float r=coc(z);vec3 s=c;float n=1.,near=r;for(int i=0;i<6;i++){float a=float(i)*1.0472;near=max(near,coc(Z(vUv+vec2(cos(a),sin(a))*uBlur*.4*px)));}float turn=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))*6.2832;if(near>.6)for(int i=0;i<40;i++){float f=sqrt((float(i)+.5)/40.),a=float(i)*2.39996+turn;vec2 q=vUv+vec2(cos(a),sin(a))*f*uBlur*.8*px;vec4 x=texture2D(t,q);float zz=x.a,rr=coc(zz);float w=smoothstep(f*uBlur*.8-1.,f*uBlur*.8+1.,zz>z?min(rr,r*1.2+.0):rr);if(w>0.){s+=min(x.rgb,vec3(5.))*w;n+=w;}}c=s/n;}
gl_FragColor=vec4(c,1.);}`, { t: { value: this.lit.texture }, px: { value: px }, uInk: { value: 0 }, uInkC: { value: new Color() }, uFocus: { value: 5 }, uBlur: { value: 0 }, uOut: { value: 1.2 } })
    this.pGrade = pass(`uniform sampler2D t,tB,tC;uniform vec2 px;uniform float uE,uBloom,uSat,uCon,uVig,uMono,uFade;uniform vec3 uTint;
vec3 tone(vec3 c){float x=min(c.r,min(c.g,c.b)),o=x<.08?x-6.25*x*x:.04;c-=o;float p=max(c.r,max(c.g,c.b));if(p<.76)return c;float d=.24,np=1.-d*d/(p+d-.76);c*=np/p;float g=1.-1./(.15*(p-np)+1.);return mix(c,vec3(np),g);}
void main(){vec3 c=texture2D(t,vUv).rgb;vec3 b=texture2D(tB,vUv).rgb*.6+texture2D(tC,vUv).rgb*.7;c=(c+b*uBloom)*uE*uTint;c=tone(c);c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,uSat);c=mix(vec3(.46),c,uCon);c=mix(c,c*vec3(.93,.98,1.07),(1.-smoothstep(0.,.5,l))*.6*(1.-uMono));vec2 q=vUv-.5;c*=1.-uVig*smoothstep(.25,.95,length(q)*1.25);gl_FragColor=vec4(clamp(c,0.,1.)*uFade,1.);}`,
      { t: { value: this.lens.texture }, tB: { value: this.b1.texture }, tC: { value: this.b3.texture }, px: { value: px }, uE: { value: 1 }, uBloom: { value: .3 }, uSat: { value: 1 }, uCon: { value: 1 }, uVig: { value: 0 }, uMono: { value: 0 }, uTint: { value: new Color(1, 1, 1) }, uFade: { value: 1 } })
    this.pStyle = pass(`uniform sampler2D t;uniform vec2 px,uS;uniform float uPaint,uPaper,uHalf,uPixel,uGrain,uT;
float h(vec2 p){return fract(sin(dot(p,vec2(12.99,78.23)))*43758.55);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 u=vUv;vec3 c;
if(uPixel>0.){vec2 g=vec2(uPixel*uS.x/min(uS.x,uS.y),uPixel*uS.y/min(uS.x,uS.y));vec2 cell=floor(u*g);u=(cell+.5)/g;c=(texture2D(t,u).rgb*2.+texture2D(t,u+.25/g).rgb+texture2D(t,u-.25/g).rgb)/4.;float b=mod(cell.x+2.*mod(cell.y,2.),4.);b=(mod(cell.x,2.)*2.+mod(cell.x+cell.y,2.)*1.)/4.-.375;c=floor(c*15.+.5+b*.9)/15.;}
else if(uPaint>0.){vec2 q=u+(vec2(n(u*uS/7.),n(u*uS/7.+40.))-.5)*px*uPaint*1.4;float best=1e9;c=vec3(0.);for(int k=0;k<4;k++){vec2 s=vec2(k==0||k==2?-1.:1.,k<2?-1.:1.);vec3 m=vec3(0.),v=vec3(0.);for(int i=0;i<3;i++)for(int j=0;j<3;j++){vec3 x=texture2D(t,q+s*vec2(float(i),float(j))*px*uPaint*.5).rgb;m+=x;v+=x*x;}m/=9.;v=abs(v/9.-m*m);float e=v.r+v.g+v.b;if(e<best){best=e;c=m;}}}
else{vec3 m=texture2D(t,u).rgb,a=texture2D(t,u+vec2(px.x,0.)).rgb,b=texture2D(t,u-vec2(px.x,0.)).rgb,d=texture2D(t,u+vec2(0.,px.y)).rgb,e=texture2D(t,u-vec2(0.,px.y)).rgb;c=m;vec3 lo=min(m,min(min(a,b),min(d,e))),hi=max(m,max(max(a,b),max(d,e)));float k=smoothstep(.1,.35,length(hi-lo));c=mix(m,(m*2.+a+b+d+e)/6.,k*.7);}
if(uPaper>0.){float f=n(vUv*uS*.32)*.6+n(vUv*uS*.09)*.4;c*=1.+(f-.5)*.13*uPaper;c=mix(c,c*vec3(1.02,1.,.95),uPaper);}
if(uHalf>0.){float l=dot(c,vec3(.3,.59,.11));vec2 r=mat2(.707,-.707,.707,.707)*vUv*uS/(uS.y/150.);float d=length(fract(r)-.5);c*=mix(1.,smoothstep(.0,.12,d-(.52-l)*.75+.02),uHalf*smoothstep(.55,.4,l));}
c+=(h(vUv*uS+uT)-.5)*uGrain;gl_FragColor=vec4(c,1.);}`, { t: { value: this.done.texture }, px: { value: px }, uS: { value: new THREE.Vector2(this.w, this.h) }, uPaint: { value: 0 }, uPaper: { value: 0 }, uHalf: { value: 0 }, uPixel: { value: 0 }, uGrain: { value: 0 }, uT: { value: 0 } })
  }
  draw(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.quadScene, this.flat) }

  // ---------------------------------------------------------------- building a scene from code

  /** spec: {style, world, cast: {name: code}, scene, duration, lines, talk, move, air, seed, mode} */
  load(spec) {
    Object.keys(look).forEach(k => delete look[k]); Object.assign(look, LOOKS[spec.style] ?? LOOKS.animated); setDesign(spec.design); if (design.id === 'own' || !look.toon && !look.mono) Object.assign(look, design.look)
    Object.assign(quality, spec.film ? { detail: 1.2, hair: 1.7, film: true } : { detail: 1, hair: spec.quick ? .45 : 1, film: false })
    this.spec = spec; this.scene = new THREE.Scene(); this.actors = {}; this.held = new Map(); this.effects = []; this.shots = []; this.updates = []; this.left = []; this.moved = new Set(); this.T = spec.duration; this.move = spec.move
    const kit = this.kit = makeKit(spec.tweaks); this.controls = { world: kit.controls, cast: {} }
    if (spec.world) run(spec.world, 'build', 'the place')(kit); else studio(kit)
    this.scene.add(kit.group); this.light(kit)
    const names = Object.keys(spec.cast ?? {})
    names.forEach((n, i) => { const own = makeKit(spec.cast[n].tweaks), def = run(spec.cast[n].code, 'build', n)({ ...own, character }); this.controls.cast[n] = own.controls; const a = this.actors[n] = new Actor(n, character(def), i + 1 + (spec.seed ?? 0) % 7); a.root.scale.setScalar((spec.cast[n].tweaks?.height ?? def.height ?? a.height) / a.height); if (!own.controls.some(c => c.id === 'height')) own.controls.unshift({ id: 'height', name: 'Height in metres', group: 'Body', kind: 'number', value: +(def.height ?? a.height).toFixed(2), min: .25, max: 3 }); a.ground = (x, z) => { const y = kit.ground(x, z); return Number.isFinite(y) ? y : 0 }; a.tall = a.height * a.root.scale.x; a.long = a.length * a.root.scale.x; this.scene.add(a.root); if (spec.talk?.[n]) a.talk = spec.talk[n] })
    this.lines = spec.lines ?? []
    this.cues = []; const own = makeKit(spec.direct), mine = this.controls.scene = own.controls
    names.forEach(n => { const a = this.actors[n], feel = a.feel; let i = 0; a.feel = (t, mood) => feel.call(a, t, MOODS_.includes(mood) ? own.choose(`${n}: feeling ${++i}`, mood, MOODS_, 'Feelings') : mood) })
    if (spec.scene) run(spec.scene, 'direct', 'the scene')({ ...kit, control: own.control, tint: own.tint, choose: own.choose }, this.api())
    else names.forEach((n, i) => this.actors[n].place((i - (names.length - 1) / 2) * 1.2, 0))
    this.list = Object.values(this.actors); this.list.forEach(a => a.prepare(this.T, this))
    if (!this.shots.length) this.shots.push({ t: 0, on: names, size: names.length ? 'full' : 'wide' })
    this.shots.sort((a, b) => a.t - b.t); this.shots.forEach((s, i) => { // every shot can be changed by hand
      const id = `shot${i + 1}.`, g = `Shot ${i + 1}`, pick = (key, name, value, options) => { const v = own.control_({ id: id + key, name, group: g, kind: 'choice', value, options }); if (id + key in (spec.direct ?? {})) s[key] = v }, num = (key, name, value, min, max) => { const v = own.control_({ id: id + key, name, group: g, kind: 'number', value: +value.toFixed(2), min, max }); if (id + key in (spec.direct ?? {})) s[key] = v; return v }
      if (i) s.t = clamp(s.t + (num('shift', 'Cut earlier or later (seconds)', 0, -2, 2) || 0), .3, this.T - .3)
      if (!s.from) { pick('size', 'Size', s.size, SIZES); num('angle', 'Camera angle', s.angle ?? (s.on.length > 1 ? 12 : [28, -32, 18][i % 3]), -180, 180); pick('height', 'Camera height', typeof s.height === 'string' ? s.height : 'eye', ['low', 'eye', 'high', 'top']); pick('move', 'Camera move', s.move ?? (this.shots.length < 2 || i === 0 ? this.move : null) ?? ['push_in', 'orbit', 'still'][i % 3], ['push_in', 'pull_out', 'pan_left', 'pan_right', 'orbit', 'rise', 'sink', 'still']) }
      num('amount', 'How much it moves', s.amount ?? 1, 0, 2.5); num('lens', 'Lens (small is closer)', s.lens ?? LENS[s.size] ?? 32, 12, 75)
    }); this.shots.sort((a, b) => a.t - b.t); this.shots[0].t = 0; this.shots = this.shots.filter((s, i, q) => s.t < this.T && (!q[i + 1] || q[i + 1].t - s.t > .3 || i === 0))
    this.scene.updateMatrixWorld(true); const firm = []; kit.group.traverse(o => { if (o.isMesh && o.userData.solid) firm.push(o) }); this.solids = new Solids(firm)
    this.letGo()
    this.air = air(spec.air, this.w / this.h); if (this.air) this.scene.add(this.air)
    this.act(0); this.shots.forEach((s, i) => { s.i = i; s.end = this.shots[i + 1]?.t ?? this.T; this.frameShot(s) })
    this.controls.shots = this.shots.map(s => ({ t: +s.t.toFixed(2), end: +s.end.toFixed(2), size: s.size, on: s.on.filter(n => typeof n === 'string'), blocked: !!s.blocked }))
    return { shots: this.shots.length }
  }
  /** People who stand inside furniture, and shots where something right in front of the lens hides the scene. */
  crowded() {
    const out = [], busy = ['sit', 'sleep', 'climb', 'swim', 'kneel'], hit = (p, d, far) => this.solids.hit(p, d, far)
    for (const a of this.list) { let old = null; for (let i = 0; i < 24; i++) {
      const t = (i + .5) / 24 * this.T, x = a.s('x', t), z = a.s('z', t); if (a.s('fly', t) > .3 || a.events.act.some(e => busy.includes(e.act) && t > e.t - .3 && t < e.t + (e.for ?? 1e6) + .3) || (old && Math.hypot(x - old[0], z - old[1]) < .12)) continue; old = [x, z]
      let n = 0; for (let j = 0; j < 8; j++) { const d = new V3(Math.sin(j * .785), 0, Math.cos(j * .785)); if ([.3, .5].some(h => hit(new V3(x, a.s('y', t) + a.tall * h, z), d, a.tall * .085))) n++ }
      if (n > 1) out.push(`${a.name} stands inside something solid at ${t.toFixed(1)}s`)
    } }
    for (const s of this.shots) { let worst = 0; for (const u of [.1, .5, .9]) {
      const t = mix(s.t, s.end, u), c = this.camAt(t), f = c.at.clone().sub(c.pos).normalize(), h = Math.tan(c.fov * rad / 2), r = new V3().crossVectors(f, new V3(0, 1, 0)).normalize(), up = new V3().crossVectors(r, f), near = Math.min(c.focus, ...(s.actors ?? []).map(a => a.headAt(t).distanceTo(c.pos))) * .5; let n = 0
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if (hit(c.pos, f.clone().addScaledVector(r, (i / 2.5 - 1) * .9 * h * this.w / this.h).addScaledVector(up, (j / 1.5 - 1) * .85 * h).normalize(), near)) n++
      worst = Math.max(worst, n / 24)
    } if (worst > .3) out.push(`something close to the lens hides ${Math.round(worst * 100)}% of the picture in the shot at ${s.t.toFixed(1)}s`) }
    return out
  }
  /** Everything that makes a noise: the director's own cues, footsteps, effects and landings. pan runs from -1 to 1. */
  noises() {
    const out = this.cues.map(c => ({ ...c })), T = this.T, floor = this.kit.inside ? 'wood' : ({ snow: 'snow', sand: 'sand', wood: 'wood', stone: 'stone', plaster: 'stone' }[this.kit.surface] ?? 'grass'), wet = (x, z, y) => (this.kit.waters ?? []).some(w => y < w.level + .03 && Math.abs(x - w.at[0]) < w.size / 2 && Math.abs(z - w.at[1]) < w.size / 2)
    for (const a of this.list) { const tr = a.tr, per = a.kind === 'quadruped' ? 4 : 2; let last = 0; for (let i = 0; i < tr.ph.length; i++) { const k = Math.floor(tr.ph[i] * per + .02); if (k > last && a.kind !== 'floater' && tr.fly[i] < .3 && tr.v[i] > .15) { const t = i / 60, deck = tr.y[i] > (this.kit.earth?.(tr.x[i], tr.z[i]) ?? tr.y[i]) + .04; out.push({ t: +t.toFixed(3), kind: 'step_' + (wet(tr.x[i], tr.z[i], tr.y[i]) ? 'water' : deck ? 'wood' : floor), level: clamp(.35 + tr.v[i] * .14 + a.tall * .15, .2, 1) * (per === 4 ? .6 : 1), size: a.tall, x: tr.x[i], z: tr.z[i], y: tr.y[i] }) } last = Math.max(last, k) }
      for (const e of a.events.act) if (e.act === 'jump') out.push({ t: e.t + (e.for ?? 1) * .82, kind: 'thump', level: .5, size: a.tall, x: a.s('x', e.t), z: a.s('z', e.t), y: 0 }); else if (e.act === 'clap') for (let t = e.t + .3; t < e.t + e.for - .2; t += .36) out.push({ t, kind: 'clap', level: .5, x: a.s('x', t), z: a.s('z', t), y: 1 }); else if (e.act === 'fall') out.push({ t: e.t + .7, kind: 'thump', level: .9, size: a.tall, x: a.s('x', e.t), z: a.s('z', e.t), y: 0 }) }
    for (const e of this.effects) { const kind = { fire: 'fire', smoke: 'puff', steam: 'hiss', sparks: 'sparks', magic: 'magic', splash: 'splash', dust: 'puff', confetti: 'pop', hearts: 'chime' }[e.kind]; if (kind) out.push({ t: e.t0, kind, level: .6, for: e.last }) }
    return out.filter(c => c.t < T).sort((a, b) => a.t - b.t).map(c => { let pan = c.pan ?? 0, level = c.level ?? .6; if (c.x !== undefined) { const v = this.camAt(clamp(c.t, 0, T - .01)), f = v.at.clone().sub(v.pos).normalize(), d = new V3(c.x, (c.y ?? 0) + .3, c.z).sub(v.pos), far = d.length(); pan = clamp(d.x * -f.z + d.z * f.x, -4, 4) / Math.max(2, far) * .8; level *= clamp(3.2 / Math.max(1.2, far), .12, 1.2) } return { t: +c.t.toFixed(3), kind: c.kind, level: +level.toFixed(3), pan: +pan.toFixed(2), size: +(c.size ?? 1).toFixed(2), for: +(c.for ?? 0).toFixed(2) } })
  }
  api() {
    const S = this, L = this.lines
    return {
      actors: this.actors, T: this.T, lines: L, moods, acts: Object.keys(ACTS),
      start: i => L.at(Math.min(i, L.length - 1))?.start ?? this.T * i / Math.max(1, L.length || 3), end: i => L.at(Math.min(i, L.length - 1))?.end ?? this.T * (i + 1) / Math.max(1, L.length || 3), at: u => u * this.T,
      shot(t, o = {}) { if (!Number.isFinite(t)) throw Error('s.shot: the first value must be a time in seconds'); for (const n of [].concat(o.on ?? [])) if (typeof n === 'string' && !S.actors[n]) throw Error(`s.shot: nobody called "${n}"`); S.shots.push({ size: 'medium', ...o, on: [].concat(o.on ?? Object.keys(S.actors)), t }) },
      put(o, x, y, z, turn = 0) { o.position.set(x, y, z); o.rotation.y = turn * rad; S.scene.add(o); return o },
      move(o, keys) { if (!Array.isArray(keys?.[0])) throw Error('s.move needs keys like [[t, x, y, z, turn, scale], ...]'); if (!o.parent) S.scene.add(o); const size = o.scale.clone(); S.moved.add(o); S.updates.push(t => { const h = S.held.get(o); if (h && t >= h.t0 && t < h.t1) return; let i = 0; while (i + 1 < keys.length && keys[i + 1][0] <= t) i++; const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)], k = smooth(a[0], b[0], t), g = (j, d) => mix(a[j] ?? d, b[j] ?? d, a === b ? 0 : k); o.position.set(g(1, 0), g(2, 0), g(3, 0)); o.rotation.y = g(4, 0) * rad; o.scale.copy(size).multiplyScalar(Math.max(1e-4, g(5, 1))) }); return o },
      show(o, t0, t1 = 1e9) { if (!o.parent) S.scene.add(o); S.updates.push(t => { o.visible = t >= t0 && t < t1 }); return o },
      effect(t, kind, o = {}) {
        if (!Number.isFinite(t)) throw Error('s.effect: the first value must be a time in seconds'); if (!EFFECTS.includes(kind)) throw Error(`s.effect: there is no "${kind}". Use ${EFFECTS.join(', ')}`)
        const spot = x => { if (typeof x === 'string' && !S.actors[x]) throw Error(`s.effect: nobody called "${x}"`); if (typeof x === 'string') return () => S.actors[x].mouthAt(S.now); if (Array.isArray(x)) return () => new V3(...x); if (x?.isObject3D) return () => x.getWorldPosition(new V3()); throw Error('s.effect needs from: a name, [x,y,z] or an object') }
        if (typeof o.from === 'string' && ['fire', 'smoke', 'steam', 'magic', 'splash'].includes(kind)) S.actors[o.from].events.breath.push([t, t + (o.for ?? .8)])
        const e = effect(kind, t, { ...o, from: spot(o.from), to: o.to == null ? null : spot(o.to), last: o.for ?? .8, seed: S.effects.length + 1, toon: !!look.toon }); S.effects.push(e); S.scene.add(e.object)
      },
      /** A light, or the glow of an object, that changes: keys are [[time, strength], ...]. */
      light(at, keys, { color = '#ffc271', reach = 7 } = {}) { const l = new THREE.PointLight(color, 0, reach, 1.8); if (at.isObject3D) at.add(l); else l.position.set(...at); if (!at.isObject3D) S.scene.add(l); S.kit.lamps.push(l); S.updates.push(t => { l.intensity = along(keys, t) * (.94 + .06 * noise(t * 7, 5)) }); return l },
      glow(o, keys) { const all = []; o.traverse(x => { if (x.material) { x.material = x.material.clone(); all.push([x.material, x.material.emissiveIntensity ?? 0, x.material.emissive?.getHex()]) } }); const own = all.some(a => a[1] && a[2]); if (!own) for (const [m] of all) m.emissive?.copy(m.color); S.updates.push(t => { const v = along(keys, t); for (const [m, e, c] of all) if (m.emissive) m.emissiveIntensity = own ? (e && c ? e * v : 0) : v }); return o },
      /** A sound made by something in the scene. Footsteps, effects and landings make their own. */
      sound(t, kind, o = {}) { if (!Number.isFinite(t)) throw Error('s.sound: the first value must be a time in seconds'); if (!SOUNDS.includes(kind)) throw Error(`s.sound: there is no "${kind}". Use ${SOUNDS.join(', ')}`); const at = Array.isArray(o.at) ? o.at : null; S.cues.push({ t, kind, level: o.level ?? .6, size: o.size ?? 1, for: o.for ?? 0, ...(at ? { x: at[0], y: at[1], z: at[2] } : {}) }) },
      update(f) { S.updates.push(f) }, add(o) { S.scene.add(o); return o },
    }
  }
  light(kit) {
    const o = kit.sky_ ?? { time: 'day' }, d = SKIES[o.time] ?? SKIES.day, v = { top: o.top ?? d[0], horizon: o.horizon ?? d[1], ground: o.ground ?? d[2], sun: o.sun ?? d[3], power: o.power ?? d[4], height: o.height ?? d[5], side: o.side ?? d[6], fill: o.fill ?? d[7], fog: o.fog ?? d[8], exposure: o.exposure ?? d[9], stars: o.stars ?? d[12], clouds: o.clouds ?? .5 }
    if (kit.inside) { const s = kit.inside.window; v.side = s === 'left' ? -78 : s === 'right' ? 78 : 170; v.height = clamp(v.height, 22, 34); v.power *= 1.5; v.fog = 0 }
    this.skyInfo = { ...v, top: new Color(v.top).toArray(), horizon: new Color(v.horizon).toArray(), ground: new Color(v.ground).toArray(), sun: new Color(v.sun).toArray(), rim: new Color(d[10]).toArray(), rimPower: d[11], time: o.time }
    this.sunDir = new V3(Math.sin(v.side * rad) * Math.cos(v.height * rad), Math.sin(v.height * rad), Math.cos(v.side * rad) * Math.cos(v.height * rad)); this.expose = v.exposure; if (look.toon) { v.power *= .72; }
    setRim(d[10], d[11]); setKey(v.horizon, kit.inside ? .16 : { dusk: .5, night: .5, sunset: .28, storm: .25, dawn: .18, overcast: .1 }[o.time] ?? .07)
    const u = { a: { value: new Color(v.top) }, b: { value: new Color(v.horizon) }, g: { value: new Color(v.ground) }, s: { value: new Color(v.sun) }, d: { value: this.sunDir }, uT: time, st: { value: v.stars }, cl: { value: v.clouds }, moon: { value: v.stars > .3 ? 1 : 0 }, env: { value: 0 } }
    const dome = this.dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 32), new THREE.ShaderMaterial({ side: 1, depthWrite: false, fog: false, uniforms: u, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 p;uniform vec3 a,b,g,s,d;uniform float uT,st,cl,moon,env;
float h(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}float n(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}float fb(vec2 q){return n(q)*.5+n(q*2.1+3.)*.25+n(q*4.3+7.)*.14+n(q*8.7)*.08;}
void main(){vec3 r=normalize(p);float y=r.y,m=max(0.,dot(r,d));vec3 c=mix(b,a,pow(smoothstep(-.02,.7,y),.46));c+=s*(pow(m,6.)*.16+pow(m,40.)*.3)*(1.-moon*.6);
if(y>.0){vec2 q=r.xz/(y+.16);if(st>0.){vec2 k=r.xz/(y+.45)*62.;vec2 i=floor(k);float z=h(i);c+=st*step(.965,z)*smoothstep(.32,.0,length(fract(k)-.5-.3*(vec2(h(i+3.),h(i+9.))-.5)))*(.7+.5*sin(uT*2.+z*600.))*smoothstep(.03,.3,y);}
float f=smoothstep(.62-cl*.3,.86-cl*.16,fb(q*1.15+uT*.008)+.08);float e=fb(q*1.15+d.xz*.16+uT*.008);vec3 lit=mix(b*1.05,s*.55+b*.55,smoothstep(.55,.25,e));c=mix(c,lit*(moon>.5?.4:1.05),f*smoothstep(.02,.25,y)*.85);}
float disc=moon>.5?smoothstep(.99925,.9994,m):smoothstep(.9988,.9993,m);c+=disc*(1.-env)*(moon>.5?vec3(1.3,1.35,1.5):s*7.);if(y<0.)c=mix(c,g,smoothstep(0.,-.12,y));gl_FragColor=vec4(c,1.);}` }))
    dome.frustumCulled = false; this.scene.add(dome)
    const sun = this.sun = new THREE.DirectionalLight(v.sun, v.power); sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sun.shadow.bias = -.0004; sun.shadow.normalBias = .025; sun.shadow.radius = 3.5; this.scene.add(sun, sun.target)
    this.scene.add(new THREE.HemisphereLight(new Color(v.top).lerp(new Color(v.horizon), .5), v.ground, v.fill * (look.toon ? 1.05 : .75)))
    if (kit.inside) this.scene.add(new THREE.HemisphereLight('#ffe8cc', '#7a5a48', .55))
    if (v.fog) this.scene.fog = new THREE.FogExp2(new Color(v.horizon).lerp(new Color(v.top), .15), v.fog)
    const back = this.back = new THREE.DirectionalLight(d[10], v.power * (look.toon ? .12 : .35)); this.scene.add(back, back.target) // separates people from what is behind them
    const front = this.front = new THREE.DirectionalLight(new Color(v.horizon).lerp(new Color('#fff'), .75), v.power * (look.toon ? .08 : .2) + .22); this.scene.add(front, front.target); front.userData.base = front.intensity // a soft light from the camera's side, for faces
    const es = new THREE.Scene(); u.env.value = 1; const old = dome.parent; es.add(dome); const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(es, .02).texture; this.scene.environmentIntensity = v.fill * (kit.inside ? .4 : .7); pm.dispose(); u.env.value = 0; old.add(dome)
  }

  // ---------------------------------------------------------------- who is where

  point(target, t, eyes = false) {
    if (target == null || target === 'ahead') return null
    if (Array.isArray(target)) return new V3(...target)
    if (target === 'camera') return this.camAt(t).pos.clone()
    if (typeof target === 'string') { const a = this.actors[target]; if (!a) throw Error(`nobody called "${target}"`); target = a }
    if (target instanceof Actor) return target.tr ? (eyes ? target.headAt(t) : new V3(target.s('x', t), target.s('y', t) + target.tall * .5, target.s('z', t))) : new V3(target.at0[0], target.tall * .6, target.at0[1])
    if (target.isObject3D) return target.getWorldPosition(new V3())
    return null
  }
  speaker(t) { let b = null, v = .05; for (const l of this.lines) if (this.actors[l.who] && t >= l.start - .15 && t <= l.end + .25) return this.actors[l.who]; return b }
  partner(me, t) { let b = null, d = 5; for (const a of this.list) if (a !== me) { const e = Math.hypot(a.s('x', t) - me.s('x', t), a.s('z', t) - me.s('z', t)); if (e < d) { d = e; b = a } } return me.s('w', t) > .3 ? 'ahead' : b }

  // ---------------------------------------------------------------- shots

  frameShot(s) {
    s.moves = s.move ?? (this.shots.length < 2 || s.i === 0 ? this.move : null) ?? ['push_in', 'orbit', 'still'][s.i % 3]
    if (s.from) return
    const who = s.on.map(n => typeof n === 'string' ? this.actors[n] : n).filter(Boolean), actors = who.filter(a => a instanceof Actor), m = mix(s.t, s.end, .4); s.actors = actors
    const tall = Math.max(.15, ...actors.map(a => a.tall), ...who.filter(a => Array.isArray(a)).map(() => 1)), big = Math.max(tall, ...actors.map(a => a.long * .75))
    s.wide = { extreme: .42, close: .85, medium: 1.35, full: 1.75, wide: 3.6, vast: 9 }[s.size] ?? 1.35; s.H = (s.size === 'extreme' || s.size === 'close' ? mix(tall, big, .35) : big) * s.wide
    s.waist = s.size === 'medium' && who.length === 1 && actors[0] && actors[0].kind !== 'quadruped'; if (s.waist) s.H = big * .92
    s.lens = s.lens ?? LENS[s.size] ?? 32
    let base = 0
    if (actors.length > 1) { const a = this.point(actors[0], m), b = this.point(actors.at(-1), m), d = b.clone().sub(a); base = Math.atan2(-d.z, d.x); const f = actors[0].s('h', m) + actors.at(-1).s('h', m), mean = Math.atan2(Math.sin(actors[0].s('h', m)) + Math.sin(actors.at(-1).s('h', m)), Math.cos(actors[0].s('h', m)) + Math.cos(actors.at(-1).s('h', m))); if (Math.cos(base - mean) < -.2) base += Math.PI }
    else if (actors[0]) base = actors[0].s('h', m)
    const want = (s.angle ?? (actors.length > 1 ? 12 : [28, -32, 18][s.i % 3])) * rad, tries = [0, 18, -18, 36, -36, 55, -55, 80, -80, 110, -110, 145, -145, 180]
    let best = null
    for (const extra of tries) for (const near of [1, .72]) { // step round, or closer, until nothing blocks the view
      s.yaw = base + want + extra * rad; s.near = near; let bad = 0
      for (const u of [.05, .5, .95]) { const t = mix(s.t, s.end, u), c = this.compute(s, t); if (this.kit.inside) { const q = this.kit.inside; if (Math.abs(c.pos.x) > q.w / 2 - .25 || c.pos.z < -q.d / 2 + .25 || c.pos.y > q.h - .15) bad += 2 }
        for (const a of actors.length ? actors : [null]) { const p = a ? a.headAt(t) : c.at, d = p.clone().sub(c.pos), l = d.length(); if (this.solids.hit(c.pos, d.normalize(), Math.max(.06, l - .25), .05)) bad += 1.5
          if (a) for (const b of this.list) if (b !== a) { const e = b.headAt(t).sub(c.pos), k = e.dot(d); if (k > 0 && k < l && e.addScaledVector(d, -k).length() < b.tall * .16) bad += 1 } } }
      const cost = bad * 10 + Math.abs(extra) * .02 + (1 - near) * 4; if (!best || cost < best.cost) best = { cost, yaw: s.yaw, near }
      if (!bad) break
    }
    s.yaw = best.yaw; s.near = best.near; s.blocked = best.cost >= 10
  }
  compute(s, t) {
    const e = clamp((t - s.t) / Math.max(.1, s.end - s.t)), u = mix(e, e * e * (3 - 2 * e), .5), T = s.follow === false ? mix(s.t, s.end, .4) : t, shake = [(noise(t * .55, 3) - .5) * .02, (noise(t * .5, 9) - .5) * .02]
    if (s.from) { const at = this.point(s.at ?? s.look ?? s.on[0] ?? [0, 1, 0], T, true), p = new V3(...s.from), q = s.to ? new V3(...s.to) : p.clone().lerp(at, .1); const pos = p.lerp(q, u); pos.y = Math.max(pos.y, this.floor(pos) + .12); return { pos, at, fov: s.lens ?? 32, focus: s.focus ? pos.distanceTo(this.point(s.focus, T, true) ?? at) : this.nearest(pos, at, s, T), H: 4 } }
    const actors = s.actors, H0 = s.H, asp = this.w / this.h; let c = new V3(), lo = new V3(1e9, 1e9, 1e9), hi = new V3(-1e9, -1e9, -1e9)
    const tight = s.size === 'extreme' || s.size === 'close', sm = n => { let x = 0; const o = new V3(); for (let i = -4; i <= 4; i++) { o.add(this.point(n, clamp(T + i * .09, 0, this.T), tight)); x++ } return o.divideScalar(x) }
    for (const n of s.on) { const a = typeof n === 'string' ? this.actors[n] : n, p = a instanceof Actor ? sm(a) : this.point(a, T); if (!p) continue; if (a instanceof Actor && !tight) { const drop = a.tall * .5 - (a.headAt(T).y - a.s('y', T)) * .5; p.y -= drop * .6 } lo.min(p); hi.max(p) }
    if (lo.x > 1e8) { lo.set(0, 1, 0); hi.copy(lo) } c.addVectors(lo, hi).multiplyScalar(.5)
    const right = new V3(Math.cos(s.yaw), 0, -Math.sin(s.yaw)), spread = Math.abs(hi.clone().sub(lo).dot(right)) + (actors.length > 1 ? Math.max(...actors.map(a => Math.min(a.long, a.tall * 1.4))) * (tight ? .5 : .95) : 0)
    let H = Math.max(H0, spread / asp * 1.12, (hi.y - lo.y) * 1.3 + H0 * .3); const mv = s.moves, k = s.amount ?? 1
    if (!tight && !s.waist && actors.length) { // nobody loses the top of their head
      const top = Math.max(...actors.map(a => { let y = 0; for (let i = -4; i <= 4; i++) y += a.headAt(clamp(T + i * .09, 0, this.T)).y / 9; return y + a.tall * .22 })), room = .41 * (mv === 'push_in' ? 1 - .17 * k : 1)
      H = Math.max(H, (top - Math.min(...actors.map(a => a.s('y', T)))) * 1.15); c.y = Math.max(c.y, top - H * room)
    }
    let d = H / 2 / Math.tan(s.lens * rad / 2) * s.near, yaw = s.yaw, lift = { low: -.2, eye: .06, high: .55, top: 1.5 }[s.height ?? 'eye'] ?? .06, side = 0, tilt = 0
    if (mv === 'push_in') d *= mix(1.07, 1 - .17 * k, u); if (mv === 'pull_out') d *= mix(.88, 1 + .16 * k, u); if (mv === 'pan_left') side = mix(.14, -.14, u) * k; if (mv === 'pan_right') side = mix(-.14, .14, u) * k; if (mv === 'orbit') yaw += mix(-11, 11, u) * rad * k; if (mv === 'rise') lift += mix(-.16, .22, u) * k; if (mv === 'sink') lift += mix(.24, -.1, u) * k; if (mv === 'still') d *= mix(1.012, .988, u)
    if (tight) c.y -= H * .06; else if (s.waist) c.y += actors[0].tall * .15; else c.y -= H * .035 // leaves air above, and room for captions below
    const f = new V3(Math.sin(yaw) * Math.cos(Math.atan(lift)), Math.sin(Math.atan(lift)), Math.cos(yaw) * Math.cos(Math.atan(lift))), pos = c.clone().addScaledVector(f, d).addScaledVector(right, side * H); pos.y = Math.max(pos.y, this.floor(pos) + Math.min(.25, H * .15))
    const off = (s.offset ?? 0) * H * asp * .5; const at = c.clone().addScaledVector(right, side * H + off); pos.addScaledVector(right, off)
    at.x += shake[0] * H * .4; at.y += shake[1] * H * .4
    return { pos, at, fov: s.lens, focus: Math.max(.2, pos.distanceTo(c)), H, big: s.size === 'vast' || s.size === 'wide' }
  }
  /** What a camera placed by hand is sharp on: whoever stands near the middle of the picture, or else what it looks at. */
  nearest(pos, at, s, t) {
    const f = at.clone().sub(pos), d = f.length(), h = Math.tan((s.lens ?? 32) * rad / 2); f.divideScalar(d); let best = d
    const r = new V3().crossVectors(f, new V3(0, 1, 0)).normalize(), u = new V3().crossVectors(r, f)
    for (const a of this.list ?? []) { const p = a.headAt(t).sub(pos), z = p.dot(f); if (z > .3 && z < best && Math.abs(p.dot(r) / z / h * this.h / this.w) < .5 && Math.abs(p.dot(u) / z / h) < .5) best = z }
    return best
  }
  /** The moment that shows a scene best: faces, large and turned to the camera, with open eyes. */
  moment() {
    let best = [0, this.T * .5]
    for (let i = 0; i < 40; i++) {
      const t = this.T * (.04 + .9 * i / 39), c = this.camAt(t), f = c.at.clone().sub(c.pos).normalize(), h = Math.tan(c.fov * rad / 2), r = new V3().crossVectors(f, new V3(0, 1, 0)).normalize(), u = new V3().crossVectors(r, f); this.act(t); let sum = 0
      for (const a of this.list) {
        const p = a.headAt(t).sub(c.pos), z = p.dot(f); if (z < .2 || Math.abs(p.dot(r) / z / h * this.h / this.w) > .8 || Math.abs(p.dot(u) / z / h) > .8) continue
        const turned = new V3(0, 0, 1).applyQuaternion(a.bones.head.getWorldQuaternion(new THREE.Quaternion())).dot(p.normalize().negate()), open = a.eyes?.[0] ? clamp(-a.eyes[0].userData.top.rotation.x / .9) : 1
        sum += smooth(-.1, .75, turned) * Math.min(.5, a.tall * .25 / z / h) * (.35 + .65 * open)
      }
      const s = this.shotAt(t); if (sum > best[0] && t - s.t > .2) best = [sum, t]
    }
    return best[1]
  }
  floor(p) { const y = this.kit.ground(p.x, p.z); return Number.isFinite(y) ? y : 0 }
  shotAt(t) { let i = 0; while (i + 1 < this.shots.length && this.shots[i + 1].t <= t) i++; return this.shots[i] }
  camAt(t) {
    const s = this.shotAt(t); if (!s.yaw && !s.from) return { pos: new V3(0, 1.5, 6), at: new V3(0, 1, 0), fov: 32, focus: 6, H: 3 }
    const c = this.compute(s, t); let best = null // the eyes are what must be sharp
    for (const a of s.actors?.length ? s.actors : this.list ?? []) { const h = a.headAt(t), d = h.distanceTo(c.pos), off = Math.abs(d - c.focus); if (off < a.tall * .45 && (!best || off < best.off)) { const e = a.eyes?.length ? a.eyes.reduce((v, x) => v.add(x.getWorldPosition(new V3())), new V3()).divideScalar(a.eyes.length) : h, ahead = c.at.clone().sub(c.pos).normalize(); best = { off, d: e.sub(c.pos).dot(ahead) - (a.eyes?.[0]?.userData.R ?? 0) * a.root.scale.x } } }
    if (best) c.focus = Math.max(.1, best.d); return c
  }

  // ---------------------------------------------------------------- one frame

  act(t) {
    // After a jump in time, someone who looks at a thing in a hand needs that thing to be in the hand first.
    if (!(Math.abs(t - this.was) < .12) && this.list.some(a => a.events.hold.length)) { this.was = t; this.act(t) }
    this.was = t; time.value = t; this.held.clear(); for (const f of this.kit.updates) f(t); for (const f of this.updates) f(t); for (const a of this.list) a.apply(t)
    for (const l of this.left) { const u = t - l.t; if (u < 0 || t >= l.next || this.held.has(l.o)) continue; l.o.position.copy(l.p); l.o.quaternion.copy(l.q); l.o.position.y = l.p.y > l.rest ? Math.max(l.rest, l.p.y - 4.9 * u * u) : mix(l.p.y, l.rest, smooth(0, .12, u)) }
  }
  /** Whatever someone lets go of falls onto what is below it, and stays there until it is picked up again. */
  letGo() {
    const all = this.list.flatMap(a => a.events.hold)
    for (const h of all) {
      if (!(h.t1 < this.T) || this.moved.has(h.object)) continue
      const next = Math.min(1e9, ...all.filter(x => x !== h && x.object === h.object && x.t0 >= h.t1 - .05).map(x => x.t0)); if (next < h.t1 + .1) continue
      this.act(h.t1 - .002); const o = h.object; o.updateMatrixWorld(true); const p = o.position.clone(), box = new THREE.Box3().setFromObject(o), foot = p.y - box.min.y
      const below = box.min.y + .08 - this.solids.cast(new V3(p.x, box.min.y + .08, p.z), new V3(0, -1, 0), 30)
      const rest = Math.max(below,  this.floor(p)) + foot; this.left.push({ o, t: h.t1, next, p, q: o.quaternion.clone(), rest })
      const drop = p.y - rest; if (drop > .15) this.cues.push({ t: h.t1 + Math.sqrt(drop / 4.9), kind: 'thump', level: .3, size: .3, x: p.x, y: rest, z: p.z })
    }
  }
  render(t, view) {
    if (look.hold) t = Math.floor(t * 30 / look.hold + 1e-4) * look.hold / 30 // moved by hand, so it holds each pose
    this.act(t); if (look.toon) this.scene.traverse(o => { if (o.isPointLight) { if (!this.kit.lamps.includes(o)) o.intensity = (o.userData.full ??= o.intensity) * .3; else o.intensity *= .3 } }); const c = view ?? this.camAt(t), k = this.cam, r = this.r; k.position.copy(c.pos); k.fov = c.fov; k.updateProjectionMatrix(); k.lookAt(c.at); k.updateMatrixWorld()
    const R = clamp(c.H * 1.6, 2.2, 46); this.sun.target.position.copy(c.at); this.sun.position.copy(c.at).addScaledVector(this.sunDir, 60); const sc = this.sun.shadow.camera; if (sc.right !== R) { sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 1; sc.far = 140; sc.updateProjectionMatrix() } this.sun.shadow.normalBias = R * .0022; this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld()
    this.back.target.position.copy(c.at); this.back.position.copy(c.at).add(c.at.clone().sub(c.pos).normalize().multiplyScalar(6).add(new V3(0, 5, 0))); this.back.target.updateMatrixWorld(); this.front.target.position.copy(c.at); this.front.position.copy(c.pos).add(new V3(0, c.H * .8, 0)).addScaledVector(new V3().crossVectors(new V3(0, 1, 0), c.pos.clone().sub(c.at)).normalize(), c.H * .7); this.front.intensity = this.front.userData.base * (1 + 2.6 * smooth(-.1, .8, c.at.clone().sub(c.pos).normalize().dot(this.sunDir))); this.front.target.updateMatrixWorld(); this.dome.position.copy(c.pos)
    if (this.air) this.air.userData.step(t, c)
    this.now = t; for (const e of this.effects) e.step(t, k)
    r.setRenderTarget(this.main); r.clear(); r.render(this.scene, k)
    this.pAO.uniforms.uH.value = 2 * Math.tan(c.fov * rad / 2); this.draw(this.pAO, this.ao)
    const q = this.h / 1080, L = this.pLens.uniforms; this.pLit.uniforms.uAO.value = look.ao ?? .8; this.draw(this.pLit, this.lit); L.uInk.value = look.outline ? Math.min(1, look.outline * 1.4) : 0; L.uOut.value = Math.max(.75, (look.outline ?? 1) * 1.6 * q); L.uInkC.value.set(look.ink ?? '#000'); L.uFocus.value = c.focus; L.uBlur.value = view?.sharp ? 0 : (look.dof ?? 1) * (c.big ? 5 : 22) * q * Math.min(this.w, this.h) / this.h; this.draw(this.pLens, this.lens)
    if (this.air || this.effects.length) { r.autoClear = r.shadowMap.autoUpdate = false; k.layers.set(1); r.setRenderTarget(this.lens); r.render(this.scene, k); k.layers.set(0); r.autoClear = r.shadowMap.autoUpdate = true }
    this.pBright.uniforms.t.value = this.lens.texture; this.draw(this.pBright, this.b1); const B = (a, b, x, y) => { this.pBlur.uniforms.t.value = a.texture; this.pBlur.uniforms.d.value.set(x, y); this.draw(this.pBlur, b) }; B(this.b1, this.b2, 1.4 / this.b1.width, 0); B(this.b2, this.b1, 0, 1.4 / this.b1.height); B(this.b1, this.b4, 1.6 / this.b3.width, 0); B(this.b4, this.b3, 0, 1.6 / this.b3.height)
    const G = this.pGrade.uniforms; G.uE.value = this.expose; G.uBloom.value = look.bloom ?? .3; G.uSat.value = look.sat ?? 1; G.uCon.value = look.contrast ?? 1; G.uVig.value = look.vignette ?? .12; G.uMono.value = look.mono ?? 0; this.draw(this.pGrade, this.done)
    const S = this.pStyle.uniforms; S.uPaint.value = (look.paint ?? 0) * Math.max(.7, q); S.uPaper.value = look.paper ?? 0; S.uHalf.value = look.halftone ?? 0; S.uPixel.value = look.pixel ?? 0; S.uGrain.value = look.grain ?? 0; S.uT.value = look.grain ? (t * 30 % 97) : 0; this.draw(this.pStyle, null)
  }
  async jpeg(q = .95) { const b = await new Promise(f => this.r.domElement.toBlob(f, 'image/jpeg', q)), a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s) }

  /** Facts measured from the scene, so problems are found even when a still does not show them. */
  check() {
    if (this.spec.mode === 'character') return this.list.flatMap(a => [a.tall.toFixed(2), ...inspect(a, this)])
    if (this.spec.mode === 'place') return survey(this)
    const out = [], n = 24, frus = new THREE.Frustum(), seen = {}, k = this.cam
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n * this.T; this.act(t); const c = this.camAt(t); k.position.copy(c.pos); k.fov = c.fov; k.updateProjectionMatrix(); k.lookAt(c.at); k.updateMatrixWorld(); frus.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(k.projectionMatrix, k.matrixWorldInverse))
      for (const a of this.list) { const h = a.headAt(t), ok = frus.containsPoint(h); (seen[a.name] ??= []).push(ok); for (const b of this.list) if (a.name < b.name) { const d = Math.hypot(a.s('x', t) - b.s('x', t), a.s('z', t) - b.s('z', t)); if (d < (a.tall + b.tall) * .11) out.push(`${a.name} and ${b.name} stand inside each other at ${t.toFixed(1)}s`) } const v = a.s('w', t); if (v > a.leg * a.root.scale.x * 16) out.push(`${a.name} moves impossibly fast (${v.toFixed(1)} m/s) at ${t.toFixed(1)}s`) }
    }
    for (const s of this.shots) { // is the head of everyone the shot is about whole?
      const t = mix(s.t, s.end, .6); this.act(t); const c = this.camAt(t); k.position.copy(c.pos); k.fov = c.fov; k.updateProjectionMatrix(); k.lookAt(c.at); k.updateMatrixWorld()
      if (s.size !== 'extreme') for (const a of s.actors ?? []) { const h = a.headAt(t), p = h.clone().project(k), up = h.clone().setY(h.y + a.tall * .12).project(k), side = Math.abs(up.y - p.y) * this.h / this.w; if (p.z < 1 && (up.y > 1.03 || p.y < -1 || Math.abs(p.x) + side > 1.06)) out.push(`${a.name}'s head is cut off by the edge of the picture in the shot at ${s.t.toFixed(1)}s`) }
    }
    for (const [name, v] of Object.entries(seen)) { const share = v.filter(Boolean).length / n; if (share < .2) out.push(`${name} is almost never in view`) }
    if (this.lines.some(l => this.actors[l.who])) for (const l of this.lines) { const a = this.actors[l.who]; if (!a) continue; let ok = 0; for (const u of [.2, .5, .8]) { const t = mix(l.start, l.end, u); this.act(t); const c = this.camAt(t), h = a.headAt(t); k.position.copy(c.pos); k.fov = c.fov; k.updateProjectionMatrix(); k.lookAt(c.at); k.updateMatrixWorld(); frus.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(k.projectionMatrix, k.matrixWorldInverse)); const f = a.s('h', t); if (frus.containsPoint(h) && (c.pos.x - h.x) * Math.sin(f) + (c.pos.z - h.z) * Math.cos(f) > -.2 * h.distanceTo(c.pos)) ok++ } if (!ok) out.push(`${l.who}'s face is never seen while saying the line at ${l.start.toFixed(1)}s`) }
    for (const s of this.shots) if (s.end - s.t < .8 && this.shots.length > 1) out.push(`the shot at ${s.t.toFixed(1)}s lasts only ${(s.end - s.t).toFixed(1)} seconds, too short to read`)
    out.push(...this.crowded())
    for (const s of this.shots) if (s.blocked) out.push(`something blocks the view in the shot at ${s.t.toFixed(1)}s`)
    // The same fault at several moments is one fault.
    const once = new Map(); for (const x of out) { const at = / at ([\d.]+)s$/.exec(x), key = at ? x.slice(0, at.index) : x, had = once.get(key); once.set(key, had ? [had[0], at?.[1]] : [at?.[1], null]) }
    return [...once].map(([x, [a, b]]) => a ? `${x} at ${a}s${b ? ` and until ${b}s` : ''}` : x).slice(0, 12)
  }
}
/** Measured faults of a character. These need no opinion. */
function inspect(a, film) {
  const out = [], f = a.def.face, P = a.headParts, say = (bad, text) => bad && out.push(text), pct = v => Math.round(v * 100) + '%', L = a.def.joints
  if (P.length && f.eyes) {
    const e = f.eyes, at = Array.isArray(e.at[0]) ? e.at : [e.at], [x, y, z] = at[0], size = [].concat(e.size ?? .05), sx = size[0], sz = size[2] ?? size[0], cast = (from, dx) => { let q = from; for (let i = 0; i < 50; i++) { const d = sdf(P, q, y, z - sz * 1.5); if (d < 1e-4) break; q += d * .9 * dx; if (Math.abs(q) > 3) return 0 } return q }
    const W = cast(2, -1) - cast(-2, 1), d = sdf(P, x, y, z), dot = e.kind === 'dot'; a.headWidth = W
    if (W > .01) { const w = sx * 2 / W
      say(!dot && w < .11, `the eyes are only ${pct(w)} of the head's width: small eyes look unfriendly (aim for 18% to 30%)`); say(w > .42, `the eyes are ${pct(w)} of the head's width and crowd the face`)
      say(d > sz * .75, 'the eyes float in front of the face'); say(d < -sz * 1.02, 'the eyes are buried inside the head')
      if (f.mouth?.at && !f.mouth.jawOnly) { const m = f.mouth, mw = (m.width ?? .1) / W, md = sdf(P, ...m.at); say(mw > .62, `the mouth is ${pct(mw)} of the head's width: wide mouths look menacing (aim for 20% to 40%)`); say(Math.abs(md) > W * .05, `the mouth is ${md > 0 ? 'in front of' : 'inside'} the skin by ${(Math.abs(md) * a.root.scale.x * 100).toFixed(1)} cm`); say(m.at[1] > y, 'the mouth sits above the eyes') } }
  }
  const lists = a.def.pieces.filter(p => p.parts).map(p => ({ name: p.name ?? p.mat ?? 'piece', parts: p.parts.flat(9).filter(x => x && !x.op && !['panel', 'skirt', 'sheet'].includes(x.shape)).map(x => prepare({ ...x, blend: Math.max(1e-4, x.blend ?? p.blend ?? .04) })) })).filter(p => p.parts.length)
  if (lists.length > 1) for (const p of lists) { let near = 9; for (const q of lists) if (q !== p) for (const x of p.parts) for (const pt of x.a ? [x.a, x.b] : [x.c]) if (pt) near = Math.min(near, sdf(q.parts, ...pt) - (x.a ? Math.max(x.r0, x.r1) : Math.max(...x.s))); say(near > .02, `the piece "${p.name}" floats ${(near * a.root.scale.x * 100).toFixed(0)} cm away from everything else`) }
  const soles = a.def.pieces.filter(p => p.parts).flatMap(p => p.parts.flat(9).filter(x => x && !x.op && /^(foot|shin|hand|fore)/.test(x.bone ?? '')).map(x => prepare({ ...x, blend: Math.max(1e-4, x.blend ?? p.blend ?? .04) })))
  if (a.kind !== 'floater' && soles.length && L.footL) { let low = 9; for (const j of ['footL', 'footR']) for (const z of [-.03, 0, .04, .08]) { const [x, , z0] = L[j]; let y = -.4; for (let i = 0; i < 60; i++) { const d = sdf(soles, x, y, z0 + z); if (d < 1e-3) { low = Math.min(low, y); break } y += Math.max(.002, d * .9); if (y > .5) break } }
    const cm = v => (v * a.root.scale.x * 100).toFixed(0); say(low > .035 && low < 9, `the feet end ${cm(low)} cm above the ground`); say(low < -.035, `the feet reach ${cm(-low)} cm below the ground`) }
  say(a.def.pieces.length < 3, 'only one or two pieces: the character needs clothing or details in their own materials')
  return out
}
/** Measured faults of a set. */
function survey(film) {
  const out = [], down = new V3(0, -1, 0); let hit = 0, n = 0, slope = 0
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const x = i * .6, z = j * .6, g = film.floor({ x, z }); slope = Math.max(slope, Math.abs(g - film.floor({ x: 0, z: 0 }))); n++; if (film.solids.cast(new V3(x, g + 1.9, z), down, 1.78) < 1.78) hit++ }
  if (hit / n > .2) out.push(`${Math.round(hit / n * 100)}% of the stage in the middle (2.4 by 2.4 m) is blocked by objects`)
  if (slope > .5) out.push(`the ground rises ${slope.toFixed(1)} m across the stage, too steep to act on`)
  if (!film.kit.updates.length) out.push('nothing on this set moves')
  let tris = 0; film.kit.group.traverse(o => { const g = o.geometry; if (g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1) }); if (tris > 4e6) out.push(`the set is very heavy (${(tris / 1e6).toFixed(1)} million triangles)`)
  return out
}
function run(code, name, what) {
  let f; try { f = new Function('THREE', `"use strict";${code}\n;return typeof ${name}==='function'?${name}:null`)(THREE) } catch (e) { throw Error(`${what}: ${e.message}`) }
  if (!f) throw Error(`${what}: there is no function called ${name}`)
  return (...a) => { try { return f(...a) } catch (e) { const at = /<anonymous>:(\d+)/.exec(e.stack ?? ''); throw Error(`${what}: ${e.message}${at ? ` (line ${at[1] - 2})` : ''}`) } }
}
function along(keys, t) { if (!Array.isArray(keys?.[0])) throw Error('keys look like [[time, strength], ...]'); let i = 0; while (i + 1 < keys.length && keys[i + 1][0] <= t) i++; const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)]; return a === b || t <= a[0] ? a[1] : mix(a[1], b[1], smooth(a[0], b[0], t)) }
function studio(k) { k.sky({ time: 'day', top: '#dfe3e8', horizon: '#f3f1ec', ground: '#cfc9c0', clouds: 0, fog: 0, side: 32, power: 2.6 }); k.terrain({ size: 40, color: '#d9d4cb', kind: 'plaster', detail: 4 }) }
function soft() { const d = new Uint8Array(32 * 32 * 4); for (let i = 0; i < 1024; i++) { const r = Math.hypot(i % 32 - 15.5, (i >> 5) - 15.5) / 15.5; d.set([255, 255, 255, 255 * smooth(1, .15, r)], i * 4) } const t = new THREE.DataTexture(d, 32, 32); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t }
function air(kind, asp) {
  const D = { snow: [500, '#ffffff', .035, -1, .35, 1], rain: [700, '#c9dcf2', .02, -11, -.8, .5], dust: [130, '#ffe9c0', .013, .05, .1, .7], embers: [120, '#ff9a3c', .02, .7, .3, 3], fireflies: [60, '#dcff7a', .04, .04, .15, 2] }[kind]; if (!D) return null
  const [n, color, size, fall, drift, bright] = D, r = rng(9), rainy = kind === 'rain', g = rainy ? new THREE.PlaneGeometry(.006, .42) : new THREE.PlaneGeometry(size * 2, size * 2), im = new THREE.InstancedMesh(g, overlay(new THREE.MeshBasicMaterial({ color: new Color(color).multiplyScalar(bright), transparent: true, opacity: rainy ? .35 : kind === 'snow' ? .95 : .6, depthWrite: false, fog: false, map: rainy ? null : soft() })), n), P = [...Array(n)].map(() => [r(), r(), r(), r()]), M = new THREE.Matrix4(); im.frustumCulled = false; im.layers.set(1); im.userData.shape = kind; im.userData.adds = kind === 'embers' || kind === 'fireflies'
  const cc = new Color(color).multiplyScalar(bright).toArray(), E = new THREE.Matrix4(); im.userData.cloud = () => { const o = []; for (let i = 0; i < n; i++) { im.getMatrixAt(i, E); const e = E.elements, s = Math.hypot(e[0], e[1], e[2]); if (s > 1e-3) o.push(e[12], e[13], e[14], s * size, ...cc, im.material.opacity) } return o }
  im.userData.step = (t, c) => { const s = clamp(c.H * 1.1, 2.5, 14), q = new THREE.Quaternion(), f = c.at.clone().sub(c.pos).setY(0).normalize(); q.setFromUnitVectors(new V3(0, 0, 1), f.clone().negate()); const w = (x, a) => ((x % a) + a) % a - a / 2, o = c.pos.clone().addScaledVector(f, s * .75)
    P.forEach(([a, b, d, e], i) => { const x = w(a * s * 2 + drift * t + Math.sin(t * .9 + e * 20) * .18 - o.x, s * 2), y = w(b * s * 1.6 + fall * t * (.7 + e * .6) + (rainy ? 0 : Math.sin(t * .7 + e * 30) * .08) - o.y, s * 1.6), z = w(d * s * 1.5 + drift * .4 * t - o.z, s * 1.5), tw = kind === 'fireflies' || kind === 'embers' ? .35 + .65 * Math.max(0, Math.sin(t * 2.3 + e * 40)) : 1, k = (.6 + e * .8) * tw * Math.min(1, s / 5); M.compose(new V3(o.x + x, o.y + y, o.z + z), q, new V3(k, rainy ? 1 : k, k)); im.setMatrixAt(i, M) }); im.instanceMatrix.needsUpdate = true }
  return im
}

/** Contact sheets for looking a character or a place over. */
export async function sheet(film, spec) {
  const out = []
  if (spec.mode === 'character') {
    const n = Object.keys(spec.cast)[0]; film.load({ ...spec, duration: 40, scene: 'function direct(k,s){}' }); const a = film.actors[n], far = 'ahead', E = a.events
    E.look.push([0, far]); a.place(0, 0); for (const [t, m] of [[10, 'happy'], [13, 'sad'], [16, 'angry'], [19, 'surprised'], [23, 'joy']]) a.feel(t, m); a.walk(24, 28, [0, a.tall * 3]); a.do(32, a.kind === 'quadruped' ? 'sit' : 'wave', { for: 4 }); a.prepare(40, film); a.talk = { fps: 30, data: Array(1200).fill(0).map((_, i) => i > 1080 ? 1 : 0) }
    film.calm = true; const T = a.tall, big = Math.max(T, a.long), v = (t, yaw, H, y, up = .1) => { film.act(t); const c = new V3(a.s('x', t), y, a.s('z', t)), d = H / 2 / Math.tan(14 * rad); return [t, { sharp: 1, pos: c.clone().add(new V3(Math.sin(yaw * rad) * d, up * d, Math.cos(yaw * rad) * d)), at: c, fov: 28, focus: d, H }] }, eyeY = a.headAt(0).y, fh = Math.max(T * .3, (a.box.max.y - a.def.joints.head[1]) * a.root.scale.x) * 1.9
    const H = big * 1.2, list = [v(1, 0, H, T * .5), v(1, 38, H, T * .5), v(1, 90, H, T * .5), v(1, 180, H, T * .5), v(26, 65, H, T * .5), v(34, 25, H * 1.15, T * .55), v(1, 18, fh, eyeY), v(11.5, 18, fh, eyeY), v(14.5, 18, fh, eyeY), v(17.5, 18, fh, eyeY), v(20.5, 18, fh, eyeY), v(38, 25, fh, eyeY)]
    list.push(v(1, 0, fh, eyeY), v(14.5, 0, fh * .92, eyeY), v(38, 32, fh * .92, eyeY), v(1, 90, fh, eyeY)) // large, for the face inspector
    list.push(v(12, 24, H * .92, T * .5, .06)) // the portrait, smiling
    for (const [t, c] of spec.only ? [].concat(spec.only).map(i => list[i]) : list.slice(0, 12)) { const w = c; if (t === 38) { w.at.set(a.s('x', t), eyeY, a.s('z', t)); } film.render(t, w); out.push(await film.jpeg(.9)) }
  } else if (spec.mode === 'place') {
    film.load({ ...spec, duration: 8, cast: {} }); const y = (x, z) => film.floor({ x, z }), inside = film.kit.inside, V = (px, h, pz, ax, ay, az, fov) => ({ pos: new V3(px, y(px, pz) + h, pz), at: new V3(ax, y(ax, az) + ay, az), fov, focus: Math.hypot(px - ax, pz - az), H: 8, big: true })
    const free = c => { for (let i = 0; i < 6; i++) { const d = c.at.clone().sub(c.pos), n = d.length(); let near = Infinity; for (const [x, z] of [[0, 0], [.6, 0], [-.6, 0]]) { near = Math.min(near, film.solids.cast(c.pos.clone().add(new V3(x, 0, z)), d.clone().normalize(), n * .7)) } if (near === Infinity) break; c.pos.y += 2; c.pos.z -= .8 } return c } // look over whatever stands in the way
    const list = inside ? [V(0, 1.5, inside.d * .48, 0, 1, 0, 60), V(inside.w * .4, 1.3, inside.d * .42, -1, .9, -1, 50), V(-inside.w * .4, 1.3, inside.d * .42, 1, .9, -1, 50), V(0, 1, 2.6, 0, .8, 0, 34)] : [V(0, 1.7, 8.5, 0, 1.2, 0, 42), V(7, 1.5, 5, -1, 1, -1, 42), V(-7, 1.5, 5, 1, 1, -1, 42), free(V(0, 7, 17, 0, .5, -2, 42))]
    for (const c of spec.only !== undefined ? [list[spec.only]] : list) { film.render(3, c); out.push(await film.jpeg(.9)) }
  } else if (spec.mode === 'shots') { // the start and end of every shot
    film.load(spec); const L = film.shots, each = L.length > 5 ? [.55] : L.length > 3 ? [.2, .85] : [.12, .5, .9]
    for (const s of L.slice(0, 8)) for (const u of each) { film.render(mix(s.t, s.end, u)); out.push(await film.jpeg(.9)) }
  } else if (spec.mode === 'faces') { // a closer look at whoever each shot is about
    film.load(spec); for (const s of film.shots.slice(0, 6)) { const t = mix(s.t, s.end, .6); film.act(t); const c = film.camAt(t), who = (s.actors?.length ? s.actors : film.list).map(a => [a, a.headAt(t)]).sort((a, b) => a[1].distanceTo(c.pos) - b[1].distanceTo(c.pos))[0]; if (!who || out.length > 3) continue; const [a, h] = who, d = h.distanceTo(c.pos); film.render(t, { ...c, at: h, fov: clamp(2 * Math.atan(a.tall * .34 / d) / rad, 3, 60), sharp: 1 }); out.push(await film.jpeg(.9)) }
  } else { film.load(spec); film.calm = true /* a blink in a still looks like tired eyes */; for (let t of spec.times) { if (t === null) t = film.controls.moment = film.moment(); film.render(clamp(t, 0, spec.duration - .01)); out.push(await film.jpeg(.94)) } }
  return out
}
