function build(k) {
  // Rusty: a curious young fox who collects things. Big satchel, a blue feather, ears a little too large.
  const c = k.animal({ species: 'fox', stands: 2, color: '#cf6a2c', belly: '#fdf1dc', height: .86, young: .9,
    head: { cheeks: 1.08, tufts: 1 }, muzzle: { length: .4, width: .84 }, nose: { size: .86 }, ears: { size: 1.22, tip: '#3d241d' }, brows: { thick: 1.1, color: '#6b2f16' },
    eyes: { color: '#7a4a18', size: 1.06 }, tail: { length: 1.2, tip: '#fff6e8' }, socks: '#3d241d' })
  const strap = k.tint('Strap', '#6b4226'), cloth = k.tint('Neckerchief', '#2f7f86'), full = k.control('Bag size', 1.35, .8, 1.8)
  const s = c.spots, [cx, cy, cz] = s.chest, [bx, by, bz] = s.back, ny = s.neck[1]
  // A neckerchief: soft cloth in loose, crossing folds round the neck, a point on the chest with a hem, and a small knot at the nape.
  const deg = Math.PI / 180, ring = (dy, wave, phase, out = 0) => [...Array(12)].map((_, i) => { const a = i * 30, r = Math.sin(a * deg * 2 + phase) * wave; return [Math.sin(a * deg) * (.12 + out), ny - .022 + dy + r - (.02 + dy * .3) * Math.cos(a * deg), Math.cos(a * deg) * (.13 + out)] })
  const folds = [[-.014, .004, .4, .0125], [.002, .006, 2.2, .0115], [.017, .005, 4, .0105], [.031, .004, 5.4, .009]].flatMap(([dy, wave, phase, r]) => c.wrap(ring(dy, wave, phase), { r, lift: .002, closed: true, color: cloth }))
  const top = ny - .045, tip = ny - .185, drape = (x0, x1, y1, r) => k.curve([c.on(x0, top + .006, 'front', .013), c.on(k.mix(x0, x1, .55), k.mix(top, y1, .5), 'front', .0155), c.on(x1, y1, 'front', .0145)], r, r * .4, { bone: 'chest', color: cloth, blend: .014 })
  const edge = [-1, 1].map(e => k.curve([c.on(e * .083, top - .008, 'front', .017), c.on(e * .045, k.mix(top, tip, .5), 'front', .0175), c.on(0, tip + .003, 'front', .0165)], .0032, .0032, { bone: 'chest', color: cloth, blend: .003 }))
  const nape = c.on(0, ny - .02, 'back', .012), point = (e, dx, dy) => ({ shape: 'sheet', points: [nape, [nape[0] + e * dx, nape[1] - dy, nape[2] - .012], [nape[0] + e * dx * .45, nape[1] - dy - .018, nape[2] - .016]], thick: .0038, bone: 'chest', color: cloth, blend: .004 })
  c.pieces.push({ name: 'kerchief', mat: 'cloth', noFace: true, blend: .007, detail: 1.7, parts: [
    c.patch({ y0: top, y1: tip, w0: .086, w1: .006, lift: .0125, thick: .0045, round: .004, color: cloth }), ...folds,
    ...drape(-.066, -.018, tip + .05, .0065), ...drape(-.026, -.004, tip + .035, .0055), ...drape(.036, .008, tip + .045, .006), ...drape(.07, .026, tip + .062, .006), ...edge,
    { at: nape, size: [.017, .014, .013], bone: 'chest', color: cloth }, point(-1, .05, .042), point(1, .043, .056),
    ...[[-.034, -.092], [0, -.127], [.034, -.092]].map(([x, y]) => ({ op: 'paint', at: c.on(x, ny + y, 'front', .016), size: [.0085, .0085, .024], color: '#f4e6c1', soft: .002 }))] })
  // A worn satchel on the hip, in front of the arm. Its strap crosses the chest, goes under the neckerchief, and comes down the back.
  const x = -.155, y = by - .115, z = .11, w = .058 * full
  c.pieces.push({ name: 'strap', mat: 'leather', noFace: true, blend: .005, detail: 1.3, parts:
    c.wrap([[x + .02, y + w * .6, z], [-.075, cy - .035, .12], [.0, cy + .012, .13], [.05, ny - .085, .11], [.066, ny - .035, .05], [.064, ny - .022, -.01], [.045, ny - .05, -.09], [-.03, by + .01, -.12], [-.1, by - .05, -.09], [x + .02, y + w * .55, -.02]], { r: .0082, lift: .001, color: strap }) })
  const turn = 58 * deg, on = (side, up, out) => [x - Math.cos(turn) * out + Math.sin(turn) * side, y + up, z - .02 + Math.sin(turn) * out + Math.cos(turn) * side], flat = { rot: [0, 58, 0], bone: 'hips' }, f = w * .49
  const line = (a, b, r, extra) => ({ shape: 'limb', from: on(...a), to: on(...b), r, bone: 'hips', ...extra }), worn = '#b98a58', thread = '#e2c48c'
  c.pieces.push({ name: 'satchel', mat: 'leather', bump: .6, vary: 1, noFace: true, blend: .005, detail: 1.6, parts: [
    { shape: 'box', at: on(0, 0, 0), size: [w * .42, w * .8, w], round: .016, color: '#9a683d', ...flat },
    { shape: 'box', at: on(0, w * .3, 0), size: [w * .47, w * .54, w * 1.05], round: .013, color: strap, ...flat }, line([-w * .45, -w * .22, f * .82], [w * .45, -w * .22, f * .82], w * .14, { color: strap, blend: .012 }),
    { op: 'paint', at: on(0, -w * .78, 0), size: [w * .6, w * .16, w * 1.2], color: worn, soft: .01, ...flat }, ...[-1, 1].flatMap(e => [{ op: 'paint', at: on(e * w * 1.05, -w * .2, f), size: [.014, .014, .014], color: worn, soft: .012 }, { op: 'paint', at: on(e * w * 1.05, w * .8, f * .6), size: [.016, .012, .016], color: worn, soft: .012 }]),
    line([-w * .62, w * .42, f], [-w * .3, w * .56, f], .0011, { op: 'paint', color: worn, soft: .0012 }), line([w * .35, w * .1, f], [w * .7, w * .3, f], .0011, { op: 'paint', color: worn, soft: .0012 }), line([w * .5, w * .02, f], [w * .72, w * .12, f], .0009, { op: 'paint', color: worn, soft: .0012 })] })
  c.pieces.push({ name: 'stitches', mat: 'cloth', noFace: true, blend: .001, detail: 1.2, parts: [
    ...[-.78, -.56, -.34, .34, .56, .78].map(u => line([w * (u - .07), -w * .12, f + .0005], [w * (u + .07), -w * .12, f + .0005], .0017, { color: thread })),
    ...[-1, 1].flatMap(e => [.08, .3, .52].map(v => line([e * w * .9, w * (v - .07), f + .0005], [e * w * .9, w * (v + .07), f + .0005], .0017, { color: thread })))] })
  c.pieces.push({ name: 'tongue', mat: 'leather', noFace: true, blend: .002, detail: 1, parts: [line([0, w * .05, f + .001], [0, -w * .62, f + .002], .0062, { color: '#4f2f1c' })] })
  const b = w * .2; c.pieces.push({ name: 'buckle', mat: 'gold', noFace: true, blend: .0015, detail: 1.2, parts: [
    [[-b, -b], [-b, b]], [[-b, b], [b, b]], [[b, b], [b, -b]], [[b, -b], [-b, -b]]].map(([p, q]) => line([p[0], p[1] - w * .24, f + .0065], [q[0], q[1] - w * .24, f + .0065], .0026, { color: '#e8b64e' })).concat(line([-b, -w * .24, f + .0085], [b * .9, -w * .24, f + .0085], .0018, { color: '#f3d083' })) })
  // A blue feather tucked behind the left ear: the quill goes into the fur, the soft vane stands up and out to the side.
  const [hx, hy, hz] = s.crown, root = [hx + .15, hy - .075, hz - .015], end = [hx + .3, hy + .13, hz - .05], way = f => root.map((v, i) => v + (end[i] - v) * f + (i === 0 ? .03 * Math.sin(f * 3.14) : 0))
  c.pieces.push({ name: 'feather', mat: 'feather', noFace: true, blend: .004, detail: 1.4, parts: [
    k.curve([way(-.05), way(.5), way(1)], .0055, .002, { bone: 'earL', color: '#e8eef2' }),
    { at: way(.62), size: [.03, .098, .007], rot: [0, 0, -36], bone: 'earL', color: '#3f86c4' }, { op: 'paint', at: way(.95), size: [.05, .035, .03], rot: [0, 0, -36], bone: 'earL', color: '#23557f', soft: .01 },
    { op: 'cut', shape: 'box', at: [way(.55)[0] + .026, way(.55)[1] - .02, way(.55)[2]], size: [.012, .0025, .02], rot: [0, 0, 10], bone: 'earL' }] })
  return k.character(c)
}