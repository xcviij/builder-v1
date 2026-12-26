function build(k) {
  // Rusty: a curious young fox who collects things. Big satchel, a blue feather, ears a little too large.
  const c = k.animal({ species: 'fox', stands: 2, color: '#cf6a2c', belly: '#fdf1dc', height: .86, young: .9,
    head: { cheeks: 1.08, tufts: 1 }, muzzle: { length: .4, width: .84 }, nose: { size: .86 }, ears: { size: 1.22, tip: '#3d241d' }, brows: { thick: 1.1, color: '#6b2f16' },
    eyes: { color: '#7a4a18', size: 1.06 }, tail: { length: 1.2, tip: '#fff6e8' }, socks: '#3d241d' })
  const strap = k.tint('Strap', '#6b4226'), cloth = k.tint('Neckerchief', '#2f7f86'), full = k.control('Bag size', 1.35, .8, 1.8)
  const s = c.spots, [cx, cy, cz] = s.chest, [bx, by, bz] = s.back, ny = s.neck[1]
  // A folded neckerchief: a roll that goes all the way round, a point that lies on the chest, and a knot with a light spot.
  const around = [0, 45, 90, 135, 180, 225, 270, 315].map(a => [Math.sin(a * Math.PI / 180) * .12, ny - .03 - .024 * Math.cos(a * Math.PI / 180), Math.cos(a * Math.PI / 180) * .13])
  c.pieces.push({ name: 'kerchief', mat: 'cloth', noFace: true, blend: .012, detail: 1.3, parts: [
    ...c.wrap(around, { r: .022, lift: .003, closed: true, color: cloth }), ...c.wrap(around.map(([x, y, z]) => [x, y + .026, z]), { r: .016, lift: .004, closed: true, color: cloth }),
    c.patch({ y0: ny - .045, y1: ny - .185, w0: .088, w1: .008, lift: .014, thick: .006, round: .006, color: cloth }),
    { at: c.on(0, ny - .062, 'front', .024), size: [.02, .017, .014], bone: 'chest', color: cloth },
    ...[-1, 0, 1].map(i => ({ op: 'paint', at: c.on(i * .034, ny - .092 - (i ? 0 : .035), 'front', .016), size: [.0085, .0085, .02], color: '#f4e6c1', soft: .002 }))] })
  // A worn satchel on the hip, in front of the arm, on one strap that crosses the chest and the back.
  const x = -.155, y = by - .115, z = .11, w = .058 * full
  c.pieces.push({ name: 'strap', mat: 'leather', noFace: true, blend: .006, detail: 1.2, parts:
    c.wrap([[x + .02, y + w * .6, z], [-.075, cy - .035, .12], [.03, cy + .015, .13], [.1, ny - .07, .07], [.115, ny - .055, 0], [.08, ny - .075, -.08], [-.03, by + .01, -.12], [-.1, by - .05, -.09], [x + .02, y + w * .55, -.02]], { r: .0105, lift: .008, color: strap }) })
  c.pieces.push({ name: 'satchel', mat: 'leather', bump: .45, vary: .6, noFace: true, blend: .006, detail: 1.4, parts: [
    { shape: 'box', at: [x, y, z - .02], size: [w * .42, w * .8, w], round: .018, rot: [0, 58, 0], bone: 'hips', color: '#9a683d' },
    { shape: 'box', at: [x - .003, y + w * .28, z - .018], size: [w * .47, w * .56, w * 1.05], round: .015, rot: [0, 58, 0], bone: 'hips', color: strap },
    { op: 'paint', at: [x - .03, y - w * .72, z], size: [.05, .012, .09], rot: [0, 58, 0], color: '#c79a66', soft: .012 }] })
  c.pieces.push({ name: 'buckle', mat: 'gold', noFace: true, blend: .002, detail: 1, parts: [
    { shape: 'box', at: [x - w * .47 * .53 - .003, y - w * .16, z - .02 + w * .47 * .85], size: [.008, .02, .019], round: .004, rot: [0, 58, 0], bone: 'hips', color: '#e8b64e' }] })
  // A blue feather tucked behind the left ear: the quill goes into the fur, the soft vane stands up and out to the side.
  const [hx, hy, hz] = s.crown, root = [hx + .15, hy - .075, hz - .015], end = [hx + .3, hy + .13, hz - .05], way = f => root.map((v, i) => v + (end[i] - v) * f + (i === 0 ? .03 * Math.sin(f * 3.14) : 0))
  c.pieces.push({ name: 'feather', mat: 'feather', noFace: true, blend: .004, detail: 1.4, parts: [
    k.curve([way(-.05), way(.5), way(1)], .0055, .002, { bone: 'earL', color: '#e8eef2' }),
    { at: way(.62), size: [.03, .098, .007], rot: [0, 0, -36], bone: 'earL', color: '#3f86c4' }, { op: 'paint', at: way(.95), size: [.05, .035, .03], rot: [0, 0, -36], bone: 'earL', color: '#23557f', soft: .01 },
    { op: 'cut', shape: 'box', at: [way(.55)[0] + .026, way(.55)[1] - .02, way(.55)[2]], size: [.012, .0025, .02], rot: [0, 0, 10], bone: 'earL' }] })
  return k.character(c)
}