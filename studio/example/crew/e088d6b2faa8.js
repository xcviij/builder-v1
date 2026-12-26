function build(k) {
  // The upturned boat: a snug den under an old hull, full of things the sea forgot. A round porthole looks out on the evening sea.
  const T = k.THREE, r = k.rng(5), warm = k.control('Lamp light', 1, .2, 2), rugA = k.tint('Rug', '#b5503c'), rugB = k.tint('Rug stripes', '#efd9a8'), hull = k.tint('Hull', '#5f7d7c'), clutter = k.control('Collected things', 1, .3, 1.6)
  k.sky({ time: 'dusk', side: 176, height: 9, clouds: .6, power: 1.9, fill: 1.25, exposure: 1.3 })
  k.terrain({ size: 70, height: (x, z) => z < -4.2 ? -.12 * (-4.2 - z) : Math.abs(x) > 2.9 ? .1 * k.fbm(x, z) : 0, color: (x, z) => k.fbm(x * 2, z * 2) > .5 ? '#dcbf92' : '#cfae80', kind: 'sand' })
  k.water({ level: -.32, color: '#4b8b99', deep: '#1c4a5e', at: [0, -40], waves: .8, size: 90 })
  const tone = (c, a) => '#' + new T.Color(c).multiplyScalar(a).getHexString(), W = 2.75, H = 2.75
  // Planks along the hull, ribs across it, and the keel overhead.
  const n = 19, skin = k.group_()
  for (let i = 0; i < n; i++) { const a = (i + .5) / n * Math.PI, m = k.mat(tone(hull, .8 + .4 * r()), 'wood'); for (const [z, l] of [[-1.55, 3.0], [1.3, 2.7]]) skin.add(k.box([.47, .06, l - .02 - .05 * r()], m, { at: [Math.cos(a) * W, Math.sin(a) * H + .02, z], rot: [0, 0, a * 180 / Math.PI + 90], round: .012 })) }
  const dark = k.mat('#5a4030', 'wood')
  for (const z of [-2.9, -1.5, 0, 1.45, 2.6]) skin.add(k.tube(Array.from({ length: 17 }, (_, i) => { const a = i / 16 * Math.PI; return [Math.cos(a) * (W - .1), Math.sin(a) * (H - .1), z] }), .065, dark))
  skin.add(k.box([.2, .24, 5.8], dark, { at: [0, H - .12, -.15] })); k.add(skin)
  // The end wall with its porthole.
  const wall = new T.Shape(); wall.absarc(0, 0, W, 0, Math.PI); wall.lineTo(W, 0); const eye = new T.Path(); eye.absarc(0, 1.42, .62, 0, Math.PI * 2, true); wall.holes.push(eye)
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
  const wood = k.mat('#a5764c', 'wood'), plank = (x, y, z, l) => k.add(k.box([.44, .05, l], wood, { at: [x, y, z], round: .012 }))
  plank(-2.02, .62, -1.0, 3.2); plank(-1.86, 1.2, -1.2, 2.7); for (const z of [-2.45, .45]) k.add(k.box([.07, 1.25, .07], dark, { at: [-1.83, .62, z] }))
  const glass = (c, h = .26, w = .07) => k.lathe([[0, 0], [w, 0], [w, h * .6], [w * .42, h * .78], [w * .4, h], [0, h]], k.mat(c, 'glass', { opacity: .75 })), cork = k.mat('#c49a6c', 'wood')
  const shell = (c, s) => k.sculpt([{ shape: 'ball', at: [0, .04, 0], size: [.055, .042, .05], color: c }, { at: [.045, .05, 0], size: [.034, .03, .033], color: c }, { at: [.075, .055, 0], size: [.018, .016, .018], color: '#fff1df' }, { op: 'cut', at: [-.03, .03, .045], size: [.028, .02, .03] }], { mat: 'plain', blend: .012, detail: .7 }).translateY(0)
  const star = c => k.sculpt([0, 1, 2, 3, 4].map(i => { const a = i / 5 * 6.283; return { shape: 'limb', from: [0, 0, 0], to: [Math.sin(a) * .085, Math.cos(a) * .085, 0], r0: .026, r1: .012, color: c } }), { mat: 'plain', blend: .02, detail: .7 })
  const jar = (c, glow) => { const g = k.group_(k.cylinder(.07, .07, .16, k.mat('#cfe6e4', 'glass', { opacity: .6 }), { at: [0, .08, 0] }), k.cylinder(.06, .06, .03, k.mat('#b98a3e', 'metal'), { at: [0, .175, 0] })); for (let i = 0; i < 9; i++) g.add(k.ball(.019, k.mat(c, 'plain', glow ? { glow: .9 } : {}), { at: [(r() - .5) * .07, .025 + r() * .09, (r() - .5) * .07] })); return g }
  const clock = () => { const g = k.group_(k.cylinder(.12, .12, .07, k.mat('#b98a3e', 'gold'), { rot: [90, 0, 0] }), k.cylinder(.1, .1, .075, k.mat('#fbf3df', 'plain'), { rot: [90, 0, 0] }), k.box([.008, .07, .01], dark, { at: [0, .03, .042] }), k.box([.05, .008, .01], dark, { at: [.022, 0, .042] })); for (const s of [-1, 1]) g.add(k.ball(.035, k.mat('#b98a3e', 'gold'), { at: [s * .07, .12, 0] })); return g }
  const cup = c => k.lathe([[0, 0], [.045, 0], [.06, .09], [.052, .09], [.04, .012], [0, .012]], k.mat(c, 'plaster'))
  const put = (o, x, y, z, t = 0, s = 1) => { o.position.x += x; o.position.y += y; o.position.z += z; o.rotation.y += t; o.scale.multiplyScalar(s); return k.add(o) }
  const row = [() => glass('#6fae8f'), () => shell('#f0b9a0'), () => jar('#f7c65c', 1), () => cup('#4f7f96'), () => glass('#c98f4a', .2, .08), () => shell('#e8d2b0'), () => jar('#d96a55'), () => glass('#5a8fb0', .32, .055), () => cup('#c8553f')]
  for (let i = 0; i < Math.round(9 * clutter); i++) put(row[i % 9](), -1.98 + .1 * (r() - .5), .645, -2.35 + i * 2.9 / Math.max(8, Math.round(9 * clutter)), 6 * r(), 1.05)
  for (let i = 0; i < Math.round(7 * clutter); i++) put(row[(i * 4 + 2) % 9](), -1.84 + .08 * (r() - .5), 1.225, -2.3 + i * 2.3 / Math.max(6, Math.round(7 * clutter)), 6 * r(), 1.05)
  const c1 = clock(); c1.rotation.y = 1.3; put(c1, -1.9, 1.36, -.02)
  for (const [y, z, c] of [[1.62, -1.95, '#e58a5a'], [1.8, -1.2, '#f2c884'], [1.6, -.55, '#d9655a']]) { const s = star(c), x = W * Math.sqrt(1 - (y / H) ** 2) - .1; s.rotation.set(0, 1.35, .3 + z); s.position.set(-x, y, z); k.add(s) }
  // The ship's wheel, a striped buoy, an umbrella and books on the right.
  const wheel = k.group_(k.mesh(new T.TorusGeometry(.5, .045, 12, 44), wood), k.cylinder(.1, .1, .12, brass, { rot: [90, 0, 0] })); for (let i = 0; i < 8; i++) { const a = i * 45; wheel.add(k.cylinder(.022, .022, 1.36, wood, { rot: [0, 0, a] })); }
  wheel.position.set(2.1, 1.0, -1.55); wheel.rotation.set(0, -1.05, .2); k.add(wheel)
  const buoy = k.lathe([[0, 0], [.2, .02], [.27, .2], [.2, .42], [.07, .56], [.05, .78], [0, .8]], k.mat('#c94d3c', 'rubber')); put(buoy, 1.75, 0, -2.45); k.add(k.lathe([[.274, .17], [.281, .2], [.268, .26], [.262, .26]], k.mat('#f4ead6', 'rubber'), { at: [1.75, 0, -2.45] }))
  const books = ['#3f6f78', '#c7863f', '#8c3f3b', '#5d6b45']; books.forEach((c, i) => k.add(k.box([.3 - .02 * i, .055, .22], k.mat(c, 'cloth'), { at: [1.95, .53 + i * .057, -.15], rot: [0, 12 * (r() - .5) * 4, 0], round: .01 })))
  k.add(k.box([.56, .5, .56], k.mat('#94683f', 'wood'), { at: [1.95, .25, -.15], rot: [0, 8, 0] })); for (const y of [.06, .44]) k.add(k.box([.58, .07, .58], dark, { at: [1.95, y, -.15], rot: [0, 8, 0] }))
  // A bed of sailcloth and cushions.
  k.add(k.sculpt([{ shape: 'box', at: [0, .12, 0], size: [.55, .1, .42], round: .09, color: '#e9dcc0' }, { at: [-.3, .27, -.1], size: [.24, .1, .2], color: '#4f7f8c' }, { at: [.12, .26, -.2], size: [.24, .12, .16], color: '#d8a24a' }, { shape: 'box', at: [.2, .23, .12], size: [.36, .035, .26], round: .03, color: '#b5503c' }], { mat: 'cloth', blend: .03, detail: 1.1, at: [1.15, 0, -2.2], rot: [0, -14, 0] }))
  // Glass floats in nets, bunting, lanterns.
  const net = k.mat('#c7a877', 'cloth'), floats = [[-1.1, 1.95, -2.1, '#4fa39a', .17], [1.35, 1.75, -1.9, '#5b8fc2', .15], [1.62, 1.62, -.9, '#7ab08a', .12]]
  for (const [x, y, z, c, s] of floats) { const g = k.group_(k.ball(s, k.mat(c, 'glass', { opacity: .72 })), k.tube([[0, s, 0], [0, H * Math.sqrt(1 - (x / W) ** 2) - .06 - y, 0]], .008, net)); for (let i = 0; i < 4; i++) g.add(k.mesh(new T.TorusGeometry(s * 1.02, .006, 6, 28), net, { rot: [0, i * 45, 0] })); g.add(k.mesh(new T.TorusGeometry(s * 1.02, .006, 6, 28), net, { rot: [90, 0, 0] })); g.position.set(x, y, z); k.add(g); k.animate(t => { g.rotation.z = .05 * Math.sin(t * .9 + x * 3) }) }
  const rope = [[-2.35, 1.35, .9], [-1.5, 2.06, .7], [0, 1.98, .5], [1.5, 2.06, .7], [2.35, 1.35, .9]]; k.add(k.tube(rope, .009, net))
  const line = new T.CatmullRomCurve3(rope.map(p => new T.Vector3(...p))), flags = ['#c8553f', '#e9c46a', '#3f7f88', '#f1e3c6', '#8a5a78']
  for (let i = 1; i < 14; i++) { const p = line.getPoint(i / 14), s = new T.Shape(); s.moveTo(-.075, 0); s.lineTo(.075, 0); s.lineTo(0, -.17); k.add(k.mesh(new T.ShapeGeometry(s), k.mat(flags[i % 5], 'cloth', { double: 1, wind: .015 }), { at: [p.x, p.y, p.z] })) }
  const lamp = (x, y, z, p) => { const l = k.lantern({ size: .34, power: 0 }); l.position.set(x, y, z); k.add(l, k.tube([[x, y, z], [x, H * Math.sqrt(1 - (x / W) ** 2) - .06, z]], .007, dark)); k.lamp({ at: [x, y - .22, z], color: '#ffc070', power: p * warm, reach: 6, flicker: .08 }) }
  lamp(-.95, 2.02, -.75, 5.5); lamp(1.05, 2.08, -.35, 5)
  k.lamp({ at: [0, 2.0, 2.4], color: '#ffd9a8', power: 3.4 * warm, reach: 6 })
  // More finds: an old trunk, oars, a boot with a plant, a coil of rope, crab pots and an oil painting.
  k.add(k.box([.95, .42, .5], k.mat('#6f4a35', 'leather'), { at: [-1.35, .22, -2.45], rot: [0, 10, 0], round: .03 }), k.box([.97, .16, .52], k.mat('#84583c', 'leather'), { at: [-1.35, .5, -2.45], rot: [0, 10, 0], round: .06 }))
  for (const q of [-.3, .3]) k.add(k.box([.07, .6, .55], brass, { at: [-1.35 + q, .29, -2.45 - q * .17], rot: [0, 10, 0], round: .01 })); k.add(k.box([.1, .11, .03], brass, { at: [-1.31, .4, -2.18], rot: [0, 10, 0], round: .01 }))
  for (const [x, t, c] of [[.95, 9, '#5f8f96'], [1.25, 14, '#c8553f']]) { const o = k.group_(k.cylinder(.026, .022, 1.7, wood, { at: [0, .85, 0] }), k.box([.15, .5, .028], k.mat(c, 'wood'), { at: [0, 1.7, 0], round: .012 })); o.position.set(x, 0, -2.72); o.rotation.set(-.07, 0, -t * Math.PI / 180); k.add(o) }
  for (let i = 0; i < 5; i++) k.add(k.mesh(new T.TorusGeometry(.24 - .012 * i, .03, 8, 26), net, { at: [2.0, .03 + i * .052, .72], rot: [90, 0, 0] }))
  k.add(k.sculpt([{ shape: 'limb', from: [0, .3, 0], to: [0, .09, 0], r0: .075, r1: .07, color: '#d1a03b' }, { at: [0, .065, .07], size: [.066, .062, .12], color: '#d1a03b' }, { shape: 'box', at: [0, .015, .05], size: [.07, .018, .14], round: .015, color: '#3c4a3f' }, { op: 'cut', at: [0, .36, 0], size: [.056, .09, .056], blend: .01 }], { mat: 'rubber', blend: .03, detail: 1, at: [-2.0, 0, .85], rot: [0, 35, 0] }))
  const sprig = k.bush({ size: .16, color: '#6f8f4f', tip: '#b9c96a', seed: 3 }); sprig.position.set(-2.0, .34, .85); k.add(sprig)
  k.add(k.box([.52, .4, .035], brass, { at: [1.45, 1.42, -2.88], round: .01 }), k.box([.45, .33, .04], k.mat('#7fa9b5', 'plain'), { at: [1.45, 1.42, -2.875], round: 0 }), k.box([.45, .12, .042], k.mat('#3d6f80', 'plain'), { at: [1.45, 1.31, -2.874], round: 0 }), k.box([.12, .03, .044], k.mat('#8c3f3b', 'plain'), { at: [1.47, 1.39, -2.873], round: 0 }), k.box([.008, .14, .044], dark, { at: [1.47, 1.46, -2.873], round: 0 }), k.box([.07, .1, .044], k.mat('#f6ecd6', 'plain'), { at: [1.51, 1.46, -2.873], round: 0 }))
  // Driftwood, pebbles and sea grass by the open end.
  const stones = [1, 2, 3].map(i => k.rock({ size: .13, seed: i, color: ['#a79a8c', '#8d8880', '#c9b79f'][i - 1], flat: .5 })); k.scatter(stones, 60, q => { const x = (q() - .5) * 5.4, z = -2.6 + q() * 6; return Math.abs(x) > 1.75 ? [x, z] : null }, { scale: [.4, 1.2], seed: 4 })
  for (const s of [-1, 1]) k.grass({ n: 500, area: 1.6, at: [s * 3.4, 2.8], where: (x, z) => Math.abs(x) > 2.75, height: .42, color: '#8b9a56', tip: '#d6cf8a' })
}