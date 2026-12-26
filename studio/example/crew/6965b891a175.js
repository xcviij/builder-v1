function build(k) {
  // The upturned boat: a snug den under an old hull, full of things the sea forgot. A round porthole looks out on the evening sea.
  const T = k.THREE, r = k.rng(5), warm = k.control('Lamp light', 1, .2, 2), rugA = k.tint('Rug', '#b5503c'), rugB = k.tint('Rug stripes', '#efd9a8'), hull = k.tint('Hull', '#5f7d7c'), clutter = k.control('Collected things', 1, .3, 1.6)
  k.sky({ time: 'dusk', side: 176, height: 9, clouds: .6, power: 1.7, fill: .82, exposure: 1.32 })
  k.terrain({ size: 70, height: (x, z) => z < -4.2 ? -.12 * (-4.2 - z) : Math.abs(x) > 2.9 ? .1 * k.fbm(x, z) : 0, color: (x, z) => k.fbm(x * 2, z * 2) > .5 ? '#dcbf92' : '#cfae80', kind: 'sand' })
  k.water({ level: -.32, color: '#4b8b99', deep: '#1c4a5e', at: [0, -40], waves: .8, size: 90 })
  const tone = (c, a) => '#' + new T.Color(c).multiplyScalar(a).getHexString(), W = 2.75, H = 2.75
  // The hull of an old fishing boat, keel up. shape(a, z, out) is a point on it: a runs from the right rim over the keel to the left rim.
  const wide = z => 1 - (z < .4 ? .15 : .05) * ((z - .4) / 3.4) ** 2, shape = (a, z, out = 0) => { const w = wide(z), rise = .1 * Math.exp(-(((a - Math.PI / 2) / .2) ** 2)) + .05 * Math.sin(z * .8 + .6); return [Math.cos(a) * (W * w + out), Math.sin(a) * (H * (.45 + .55 * w) + out + rise), z] }
  const P = [], C = [], face = (f, nu, nv, col, flip) => { const at = (i, j) => { const u = i / nu, v = j / nv; P.push(...f(u, v)); const c = col(u, v); C.push(c.r, c.g, c.b) }; for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (const [a, b] of flip ? [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) at(i + a, j + b) }
  const board = (a0, a1, z0, z1, paint, seed, thick = .035, up = 0) => { // one plank: its lower edge laps over the next one
    const low = (a0 + a1) / 2 < Math.PI / 2, out = u => up + .006 + .036 * (low ? 1 - u : u), bare = new T.Color('#8a7356'), base = new T.Color(paint), q = new T.Color(), nz = Math.ceil((z1 - z0) / .13), a = u => a0 + (a1 - a0) * u, z = v => z0 + (z1 - z0) * v
    const col = k0 => (u, v) => { const worn = k.fbm(z(v) * 2.3 + seed * 7, u * 1.4 + seed * 3); return q.copy(base).multiplyScalar(k0 * (.9 + .2 * k.fbm(z(v) * 9 + seed, u * 3))).lerp(bare, worn > .56 ? Math.min(1, (worn - .56) * 14) * .85 : 0).clone() }
    face((u, v) => shape(a(u), z(v), out(u)), 3, nz, col(1)); face((u, v) => shape(a(u), z(v), out(u) - thick), 3, nz, col(.86), true)
    face((u, v) => shape(a0, z(v), out(0) - thick * (1 - u)), 1, nz, col(.6)); face((u, v) => shape(a1, z(v), out(1) - thick * (1 - u)), 1, nz, col(.6), true)
    for (const [v, f] of [[0, true], [1, false]]) face((u, w) => shape(a(u), z(v), out(u) - thick * (1 - w)), 2, 1, col(.65), !f)
  }
  const n = 21, nails = [], stripe = k.tint('Boat stripe', '#b04a38'), cream = '#e6d8b8', ribs = [-2.9, -1.5, 0, 1.45, 2.55]
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI - .012, a1 = (i + 1) / n * Math.PI + .012, side = Math.min(i, n - 1 - i), joint = -1.5 + [0, 1.5, 2.95][i * 2 % 3] * .5 * (i % 2 ? 1 : .98), front = 2.72 - .34 * r() * (i % 3 ? 1 : .4), paint = side === 1 ? stripe : side === 2 ? cream : r() < .13 ? '#957a58' : tone(hull, .82 + .36 * r())
    const cutAt = [-1.5, 0, 1.45][i * 2 % 3]; board(a0, a1, -3.06, cutAt - .006, paint, i + 1); board(a0, a1, cutAt + .006, front, side < 3 ? paint : r() < .2 ? '#8d7454' : tone(paint, .92 + .16 * r()), i + 40)
    for (const z of [-2.88, -1.5, 0, 1.45, 2.2, cutAt - .07, cutAt + .07]) nails.push([(a0 * .55 + a1 * .45), z])
  }
  board(Math.PI / 2 - .05, Math.PI / 2 + .05, -3.2, 2.85, '#5a4030', 90, .2, .19) // the keel
  const shell_ = new T.BufferGeometry(); shell_.setAttribute('position', new T.Float32BufferAttribute(P, 3)); shell_.setAttribute('color', new T.Float32BufferAttribute(C, 3)); shell_.computeVertexNormals()
  k.add(k.mesh(shell_, k.mat('#ffffff', 'wood', { vertexColors: true, along: 'z', double: true })))
  const many = (spots, make, m) => { const pos = [], nor = []; for (const s of spots) { const g = make(s).toNonIndexed(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array) } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); return k.add(k.mesh(g, m)) }
  many(nails.flatMap(([a, z]) => [shape(a, z, .034), shape(a, z, -.02)]), p => new T.SphereGeometry(.0165, 6, 4).translate(...p), k.mat('#4a3f3a', 'metal'))
  many(Array.from({ length: 95 }, () => { const left = r() < .5, a = .05 + r() * r() * .55; return [shape(left ? Math.PI - a : a, -2.9 + r() * 5.2, .02), left ? 1 : -1, .02 + .03 * r()] }), ([p, s, q]) => new T.CylinderGeometry(q * .4, q, q * .9, 7).rotateZ(s * 1.35).translate(...p), k.mat('#d8cfbd', 'stone'))
  const dark = k.mat('#5a4030', 'wood'), along = (a, out, z0, z1) => Array.from({ length: 15 }, (_, i) => shape(a, z0 + (z1 - z0) * i / 14, out))
  for (const z of ribs) k.add(k.tube(Array.from({ length: 21 }, (_, i) => shape(i / 20 * Math.PI, z, -.085)), .062, dark))
  for (const a of [.02, Math.PI - .02]) k.add(k.tube(along(a, .05, -3.1, 2.75), .085, k.mat('#6d4f38', 'wood'))) // the rim, now resting on the sand
  for (const a of [.62, Math.PI - .62]) k.add(k.tube(along(a, -.1, -2.95, 2.5), .034, dark)) // a stringer along each side, handy for hooks
  // Her name, in worn cream letters outside.
  const LETTERS = { S: [[[.9, .85], [.5, 1], [.1, .8], [.5, .5], [.9, .22], [.5, 0], [.1, .15]]], E: [[[.9, 1], [.1, 1], [.1, 0], [.9, 0]], [[.1, .5], [.7, .5]]], L: [[[.1, 1], [.1, 0], [.85, 0]]], M: [[[.05, 0], [.12, 1], [.5, .35], [.88, 1], [.95, 0]]], A: [[[.05, 0], [.5, 1], [.95, 0]], [[.25, .38], [.75, .38]]] }
  for (const s of [1, -1]) [...'SELMA'].forEach((c, i) => LETTERS[c].forEach(l => { const pts = l.map(([x, y]) => { const a = .5 + y * .085; return shape(s > 0 ? a : Math.PI - a, 1.9 * s - s * (i * .27 + x * .19) - (s < 0 ? -.1 : 0), .046) }); k.add(k.tube(c === 'S' ? pts : pts.flatMap((p, j) => j ? [p.map((v, q) => v * .02 + pts[j - 1][q] * .98), p] : [p]), .0125, k.mat('#efe3c6', 'plaster'))) }))
  // The end wall with its porthole.
  const wall = new T.Shape(); for (let i = 0; i <= 40; i++) { const [x, y] = shape(i / 40 * Math.PI, -3, -.01); i ? wall.lineTo(x, y) : wall.moveTo(x, y) } wall.closePath(); const eye = new T.Path(); eye.absarc(0, 1.42, .62, 0, Math.PI * 2, true); wall.holes.push(eye)
  k.add(k.mesh(new T.ExtrudeGeometry(wall, { depth: .1, bevelEnabled: false, curveSegments: 40 }), k.mat('#7a6046', 'wood'), { at: [0, 0, -3.02] }))
  for (let i = -5; i <= 5; i++) k.add(k.box([.018, 2 * Math.sqrt(Math.max(.1, 1 - (i * .48 / W) ** 2)), .02], k.mat(tone(hull, .4), 'wood'), { at: [i * .48, Math.sqrt(Math.max(.1, 1 - (i * .48 / W) ** 2)) * (Math.abs(i) < 2 ? 0 : 1) + (Math.abs(i) < 2 ? -.35 : 0), -2.91], round: 0 }))
  const brass = k.mat('#c99a45', 'gold'); k.add(k.mesh(new T.TorusGeometry(.64, .075, 14, 48), brass, { at: [0, 1.42, -2.9] })); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .4; k.add(k.ball(.03, brass, { at: [Math.cos(a) * .64, 1.42 + Math.sin(a) * .64, -2.82] })) }
  k.add(k.box([1.24, .03, .03], brass, { at: [0, 1.42, -2.95] }), k.box([.03, 1.24, .03], brass, { at: [0, 1.42, -2.95] }))
  // Far rocks and a sail outside.
  for (let i = 0; i < 5; i++) { const q = k.rock({ size: 5 + 2 * r(), seed: i + 40, color: '#6d6a78', flat: .4 }); q.position.set(-26 + i * 13, -1.2, -58); k.add(q) }
  // A round striped rug.
  [[1.36, rugB], [1.28, rugA], [1.02, '#3f7f88'], [.93, rugB], [.86, rugA], [.36, rugB], [.3, '#d8a24a']].forEach(([R, c], i) => k.add(k.cylinder(R, R, .02 + i * .004, k.mat(c, 'wool'), { at: [.05, .012 + i * .002, .25] })))
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, d = k.box([.09, .008, .09], k.mat('#d8a24a', 'wool'), { at: [.05 + Math.sin(a) * 1.15, .037, .25 + Math.cos(a) * 1.15], round: 0 }); d.rotation.y = a + .785; k.add(d) }
  // Two long shelves of finds on the left.
  const wood = k.mat('#a5764c', 'wood'), plank = (x, y, z, l, w = .46) => k.add(k.box([w, .055, l], wood, { at: [x, y, z], round: .014 }))
  plank(-1.98, .62, -1.0, 3.2); plank(-1.82, 1.2, -1.15, 2.9, .42); plank(-1.42, 1.74, -1.1, 2.5, .3); for (const z of [-2.5, -.95, .5]) k.add(k.box([.07, 1.8, .07], dark, { at: [-1.78, .9, z], rot: [0, 0, -3] }))
  for (const [x, y, w] of [[-1.35, 1.16, 1.0], [1.42, 1.02, 1.0]]) { k.add(k.box([w, .05, .3], wood, { at: [x, y, -2.74], round: .012 })); for (const s of [-.38, .38]) k.add(k.box([.04, .16, .22], dark, { at: [x + s, y - .1, -2.79], round: .01 })) }
  const glass = (c, h = .26, w = .07) => k.lathe([[0, 0], [w, 0], [w, h * .6], [w * .42, h * .78], [w * .4, h], [0, h]], k.mat(c, 'glass', { opacity: .75 })), cork = k.mat('#c49a6c', 'wood')
  const shell = (c, s) => k.sculpt([{ shape: 'ball', at: [0, .04, 0], size: [.055, .042, .05], color: c }, { at: [.045, .05, 0], size: [.034, .03, .033], color: c }, { at: [.075, .055, 0], size: [.018, .016, .018], color: '#fff1df' }, { op: 'cut', at: [-.03, .03, .045], size: [.028, .02, .03] }], { mat: 'plain', blend: .012, detail: .7 }).translateY(0)
  const star = c => k.sculpt([0, 1, 2, 3, 4].map(i => { const a = i / 5 * 6.283; return { shape: 'limb', from: [0, 0, 0], to: [Math.sin(a) * .085, Math.cos(a) * .085, 0], r0: .026, r1: .012, color: c } }), { mat: 'plain', blend: .02, detail: .7 })
  const jar = (c, glow) => { const g = k.group_(k.cylinder(.07, .07, .16, k.mat('#cfe6e4', 'glass', { opacity: .6 }), { at: [0, .08, 0] }), k.cylinder(.06, .06, .03, k.mat('#b98a3e', 'metal'), { at: [0, .175, 0] })); for (let i = 0; i < 9; i++) g.add(k.ball(.019, k.mat(c, 'plain', glow ? { glow: .9 } : {}), { at: [(r() - .5) * .07, .025 + r() * .09, (r() - .5) * .07] })); return g }
  const clock = () => { const g = k.group_(k.cylinder(.12, .12, .07, k.mat('#b98a3e', 'gold'), { rot: [90, 0, 0] }), k.cylinder(.1, .1, .075, k.mat('#fbf3df', 'plain'), { rot: [90, 0, 0] }), k.box([.008, .07, .01], dark, { at: [0, .03, .042] }), k.box([.05, .008, .01], dark, { at: [.022, 0, .042] })); for (const s of [-1, 1]) g.add(k.ball(.035, k.mat('#b98a3e', 'gold'), { at: [s * .07, .12, 0] })); return g }
  const cup = c => k.lathe([[0, 0], [.045, 0], [.06, .09], [.052, .09], [.04, .012], [0, .012]], k.mat(c, 'plaster'))
  const put = (o, x, y, z, t = 0, s = 1) => { o.position.x += x; o.position.y += y; o.position.z += z; o.rotation.y += t; o.scale.multiplyScalar(s); return k.add(o) }
  const row = [() => glass('#6fae8f'), () => shell('#f0b9a0'), () => jar('#f7c65c', 1), () => cup('#4f7f96'), () => glass('#c98f4a', .2, .08), () => shell('#e8d2b0'), () => jar('#d96a55'), () => glass('#5a8fb0', .32, .055), () => cup('#c8553f')]
  const things = [...row, () => shell('#f3c9a8', 2), () => glass('#7f5f9c', .24, .075), () => jar('#5fb0a4')], fill = (count, pick, at) => { for (let i = 0; i < count; i++) { const p = at(i / Math.max(1, count - 1)); if (p) put(things[(i * pick[0] + pick[1]) % things.length](), p[0] + .08 * (r() - .5), p[1], p[2], 6 * r(), 1.35 + .35 * r()) } }
  fill(Math.round(11 * clutter), [5, 0], u => { const z = -2.4 + u * 2.95; return z > -.78 && z < -.1 ? null : [-1.98, .648, z] }) // the gap is for the next find
  fill(Math.round(10 * clutter), [7, 3], u => { const z = -2.35 + u * 2.45; return z > -.35 && z < .1 ? null : [-1.8, 1.228, z] }); fill(Math.round(8 * clutter), [5, 4], u => [-1.4, 1.768, -2.15 + u * 2.15])
  fill(3, [5, 1], u => [-1.72 + u * .42, 1.185, -2.74]); fill(4, [7, 2], u => [1.02 + u * .62, 1.045, -2.74])
  const c1 = clock(); c1.rotation.y = 1.15; put(c1, -1.78, 1.41, -.12, 0, 1.5); const c2 = clock(); put(c2, -1.02, 1.34, -2.72, .1, 1.35); const c3 = clock(); put(c3, 1.84, 1.17, -2.72, -.25, 1.05)
  for (const [y, z, c] of [[2.12, -1.9, '#e58a5a'], [2.2, -1.1, '#f2c884'], [2.1, -.35, '#d9655a']]) { const s = star(c), a = Math.PI - Math.asin(y / (H + .02)); s.rotation.set(0, 1.35, .3 + z); s.position.set(...shape(a, z, -.17)); s.scale.multiplyScalar(1.3); k.add(s) }
  // The ship's wheel, a striped buoy, an umbrella and books on the right.
  const wheel = k.group_(k.mesh(new T.TorusGeometry(.5, .045, 12, 44), wood), k.cylinder(.1, .1, .12, brass, { rot: [90, 0, 0] })); for (let i = 0; i < 8; i++) { const a = i * 45; wheel.add(k.cylinder(.022, .022, 1.36, wood, { rot: [0, 0, a] })); }
  wheel.position.set(2.1, 1.0, -1.55); wheel.rotation.set(0, -1.05, .2); k.add(wheel)
  const buoy = k.lathe([[0, 0], [.2, .02], [.27, .2], [.2, .42], [.07, .56], [.05, .78], [0, .8]], k.mat('#c94d3c', 'rubber')); put(buoy, 1.75, 0, -2.45); k.add(k.lathe([[.274, .17], [.281, .2], [.268, .26], [.262, .26]], k.mat('#f4ead6', 'rubber'), { at: [1.75, 0, -2.45] }))
  const books = ['#3f6f78', '#c7863f', '#8c3f3b', '#5d6b45']; books.forEach((c, i) => k.add(k.box([.3 - .02 * i, .055, .22], k.mat(c, 'cloth'), { at: [1.95, .53 + i * .057, -.15], rot: [0, 12 * (r() - .5) * 4, 0], round: .01 })))
  k.add(k.box([.56, .5, .56], k.mat('#94683f', 'wood'), { at: [1.95, .25, -.15], rot: [0, 8, 0] })); for (const y of [.06, .44]) k.add(k.box([.58, .07, .58], dark, { at: [1.95, y, -.15], rot: [0, 8, 0] }))
  // A bed of sailcloth and cushions.
  k.add(k.sculpt([{ shape: 'box', at: [0, .12, 0], size: [.55, .1, .42], round: .09, color: '#e9dcc0' }, { at: [-.3, .27, -.1], size: [.24, .1, .2], color: '#4f7f8c' }, { at: [.12, .26, -.2], size: [.24, .12, .16], color: '#d8a24a' }, { shape: 'box', at: [.2, .23, .12], size: [.36, .035, .26], round: .03, color: '#b5503c' }], { mat: 'cloth', blend: .03, detail: 1.1, at: [1.15, 0, -2.2], rot: [0, -14, 0] }))
  // Glass floats in nets, bunting, lanterns.
  const net = k.mat('#c7a877', 'cloth'), floats = [[-.98, 2.0, -2.3, '#4fa39a', .2], [1.18, 1.92, -2.2, '#5b8fc2', .19], [1.62, 1.66, -1.0, '#7ab08a', .15], [.82, 2.2, -1.7, '#d39a52', .12], [1.86, 1.5, .35, '#4fa39a', .13], [-.62, 2.3, -1.5, '#8d74b8', .11]]
  for (const [x, y, z, c, s] of floats) { const g = k.group_(k.ball(s, k.mat(c, 'glass', { opacity: .72 })), k.tube([[0, s, 0], [0, H * Math.sqrt(1 - (x / W) ** 2) - .02 - y, 0]], .008, net)); for (let i = 0; i < 4; i++) g.add(k.mesh(new T.TorusGeometry(s * 1.02, .006, 6, 28), net, { rot: [0, i * 45, 0] })); g.add(k.mesh(new T.TorusGeometry(s * 1.02, .006, 6, 28), net, { rot: [90, 0, 0] })); g.position.set(x, y, z); k.add(g); k.animate(t => { g.rotation.z = .05 * Math.sin(t * .9 + x * 3) }) }
  const rope = [[-2.35, 1.35, .9], [-1.5, 2.06, .7], [0, 1.98, .5], [1.5, 2.06, .7], [2.35, 1.35, .9]]; k.add(k.tube(rope, .009, net))
  const line = new T.CatmullRomCurve3(rope.map(p => new T.Vector3(...p))), flags = ['#c8553f', '#e9c46a', '#3f7f88', '#f1e3c6', '#8a5a78']
  for (let i = 1; i < 14; i++) { const p = line.getPoint(i / 14), s = new T.Shape(); s.moveTo(-.075, 0); s.lineTo(.075, 0); s.lineTo(0, -.17); k.add(k.mesh(new T.ShapeGeometry(s), k.mat(flags[i % 5], 'cloth', { double: 1, wind: .015 }), { at: [p.x, p.y, p.z] })) }
  const lamp = (x, y, z, p) => { const l = k.lantern({ size: .36, power: 0, color: '#ffb04f' }); l.position.set(x, y, z); k.add(l, k.tube([[x, y, z], [x, H * Math.sqrt(1 - (x / W) ** 2) - .02, z]], .007, dark)); if (p) k.lamp({ at: [x, y - .2, z], color: '#ffa648', power: p * warm, reach: 4.6, flicker: .1 }) }
  lamp(-1.2, 1.86, -.55, 7.5); lamp(1.15, 2.02, -.6, 6.5)
  const small = k.lantern({ size: .3, power: 0, color: '#ffb04f' }); small.position.set(-.62, 0, -2.5); k.add(small); k.lamp({ at: [-.6, .5, -2.2], color: '#ff9c40', power: 3 * warm, reach: 3, flicker: .12 }) // one on the floor lights the back wall
  k.lamp({ at: [.1, 1.5, -2.45], color: '#8f86ff', power: 2.6, reach: 3.6 }); k.lamp({ at: [.4, 2.1, 2.7], color: '#ffd0a0', power: 1.9, reach: 6 }) // evening through the porthole, and a little from the open side
  // The walls between the ribs: a net with corks, a coil of line, mugs on hooks and a tin horn.
  const hook = (a, z) => { const [x, y] = shape(a, z, -.14); return [x, y, z] }, L = Math.PI - .62
  const mesh_ = []; for (let i = 0; i <= 7; i++) mesh_.push(Array.from({ length: 8 }, (_, j) => shape(.68 + j * .062 - .05 * Math.sin(i / 7 * Math.PI) * (1 - j / 7), -.62 + i * .21, -.11 - .02 * Math.sin(i * 2 + j)))); for (const l of mesh_) k.add(k.tube(l, .005, net)); for (let j = 0; j < 8; j++) k.add(k.tube(mesh_.map(l => l[j]), .005, net))
  for (let i = 0; i < 7; i++) k.add(k.ball(.034, k.mat(i % 2 ? '#c8553f' : '#d9b27a', 'wood'), { at: mesh_[i][i % 2 ? 0 : 1] }))
  for (const [z, c] of [[.5, '#4f7f96'], [.74, '#e9c46a'], [.98, '#c8553f']]) { const [x, y] = hook(.62, z), g = cup(c); g.rotation.set(0, 0, -1.2); g.position.set(x - .02, y - .11, z); g.scale.multiplyScalar(1.25); k.add(g) }
  for (let i = 0; i < 4; i++) { const [x, y] = hook(L, .95); k.add(k.mesh(new T.TorusGeometry(.15 + .012 * i, .016, 6, 26), net, { at: [x + .02 + i * .012, y - .17, .95 + i * .006], rot: [0, 84, 0] })) }
  // More finds: an old trunk, oars, a boot with a plant, a coil of rope, crab pots and an oil painting.
  k.add(k.box([.95, .42, .5], k.mat('#6f4a35', 'leather'), { at: [-1.35, .22, -2.45], rot: [0, 10, 0], round: .03 }), k.box([.97, .16, .52], k.mat('#84583c', 'leather'), { at: [-1.35, .5, -2.45], rot: [0, 10, 0], round: .06 }))
  for (const q of [-.3, .3]) k.add(k.box([.07, .6, .55], brass, { at: [-1.35 + q, .29, -2.45 - q * .17], rot: [0, 10, 0], round: .01 })); k.add(k.box([.1, .11, .03], brass, { at: [-1.31, .4, -2.18], rot: [0, 10, 0], round: .01 }))
  for (const [x, t, c, z] of [[3.02, -17, '#5f8f96', 1.05], [3.16, -21, '#c8553f', 1.32]]) { const o = k.group_(k.cylinder(.026, .022, 1.7, wood, { at: [0, .85, 0] }), k.box([.15, .5, .028], k.mat(c, 'wood'), { at: [0, 1.7, 0], round: .012 })); o.position.set(x, 0, z); o.rotation.set(0, 0, -t * Math.PI / 180); k.add(o) }
  for (let i = 0; i < 5; i++) k.add(k.mesh(new T.TorusGeometry(.24 - .012 * i, .03, 8, 26), net, { at: [2.0, .03 + i * .052, .72], rot: [90, 0, 0] }))
  k.add(k.sculpt([{ shape: 'limb', from: [0, .3, 0], to: [0, .09, 0], r0: .075, r1: .07, color: '#d1a03b' }, { at: [0, .065, .07], size: [.066, .062, .12], color: '#d1a03b' }, { shape: 'box', at: [0, .015, .05], size: [.07, .018, .14], round: .015, color: '#3c4a3f' }, { op: 'cut', at: [0, .36, 0], size: [.056, .09, .056], blend: .01 }], { mat: 'rubber', blend: .03, detail: 1, at: [-2.0, 0, .85], rot: [0, 35, 0] }))
  const sprig = k.bush({ size: .16, color: '#6f8f4f', tip: '#b9c96a', seed: 3 }); sprig.position.set(-2.0, .34, .85); k.add(sprig)
  k.add(k.box([.52, .4, .035], brass, { at: [1.34, 1.52, -2.88], round: .01 }), k.box([.45, .33, .04], k.mat('#7fa9b5', 'plain'), { at: [1.34, 1.52, -2.875], round: 0 }), k.box([.45, .12, .042], k.mat('#3d6f80', 'plain'), { at: [1.34, 1.41, -2.874], round: 0 }), k.box([.12, .03, .044], k.mat('#8c3f3b', 'plain'), { at: [1.36, 1.49, -2.873], round: 0 }), k.box([.008, .14, .044], dark, { at: [1.36, 1.56, -2.873], round: 0 }), k.box([.07, .1, .044], k.mat('#f6ecd6', 'plain'), { at: [1.4, 1.56, -2.873], round: 0 }))
  // Driftwood, pebbles and sea grass by the open end.
  const stones = [1, 2, 3].map(i => k.rock({ size: .13, seed: i, color: ['#a79a8c', '#8d8880', '#c9b79f'][i - 1], flat: .5 })); k.scatter(stones, 60, q => { const x = (q() - .5) * 5.4, z = -2.6 + q() * 6; return Math.abs(x) > 1.75 ? [x, z] : null }, { scale: [.4, 1.2], seed: 4 })
  for (const s of [-1, 1]) k.grass({ n: 500, area: 1.6, at: [s * 3.4, 2.8], where: (x, z) => Math.abs(x) > 2.75, height: .42, color: '#8b9a56', tip: '#d6cf8a' })
}