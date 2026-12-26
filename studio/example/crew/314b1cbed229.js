function build(k) {
  // Oskar: a broad, gentle old fisherman. White beard, yellow oilskin over a blue roll-neck, an empty cord round his neck where his whistle used to hang.
  const c = k.person({ age: 'elder', height: 1.66, build: 1.22, belly: .55, skin: '#e8b08c', blush: .8, hands: 1.22,
    head: { cheeks: 1.3, jaw: 1.05 }, nose: { size: 1.2, width: 1.1 }, eyes: { color: '#5b93b0', size: 1.08, height: .035 }, brows: { color: '#fbfcff', thick: 1.5, arch: 1.15 }, mouth: { size: 1.25, lips: .9, height: -.6, curve: .3 },
    hair: { style: 'short', color: '#f8fafd', length: .42 }, beard: { style: 'full', color: '#fcfdff' },
    top: { kind: 'coat', color: '#e3ab2b', trim: '#a87a1c', collar: 'roll', under: '#5b93b5', mat: 'rubber', button: '#6b4226' }, bottom: { kind: 'trousers', color: '#39505f' },
    shoes: { kind: 'boots', color: '#3c4a3f', high: 1.25 }, hat: { kind: 'beanie', color: '#2f4f73', trim: '#274060' } })
  const s = c.spots, cord = k.tint('Cord', '#b8432c'), [, cy] = s.chest, n = s.neck, low = cy - .03
  // The coat stands open at the neck in a V, with turned-down lapels, and shows the ribbed blue roll-neck.
  const blue = k.tint('Jumper', '#4f8fbd'), vy = cy + .045, top_ = n[1] - .006
  c.pieces.push({ name: 'jumper', mat: 'wool', noFace: true, blend: .002, detail: 1.3, parts: [
    c.patch({ x: 0, y0: top_, y1: vy, w0: .058, w1: .006, lift: .0015, thick: .004, color: blue }),
    ...[-.044, -.028, -.012, .004, .02, .036].map(x => ({ shape: 'limb', from: c.on(x + .004, top_ - .004, 'front', .0045), to: c.on((x + .004) * .55, k.mix(top_, vy, .55), 'front', .0045), r: .0022, bone: 'chest', color: blue }))] })
  c.pieces.push({ name: 'lapels', mat: 'rubber', noFace: true, blend: .006, detail: 1.4, parts: [1, -1].flatMap(s => c.wrap([[s * .008, vy - .004, .2], [s * .036, k.mix(top_, vy, .5), .2], [s * .07, top_ + .002, .1], [s * .078, n[1] + .004, -.02], [s * .05, n[1] + .004, -.1], [0, n[1] + .002, -.12]], { r: .0085, lift: .001, color: '#dba527' })) })
  // The empty cord lies on the coat all the way round. Only its little ring is left.
  c.pieces.push({ name: 'cord', mat: 'cloth', noFace: true, blend: .002, detail: 1.4, parts: c.wrap(
    [[0, low, .22], [.034, k.mix(low, n[1], .42), .2], [.08, n[1] - .03, .1], [.092, n[1] - .014, -.02], [0, n[1] - .02, -.14], [-.092, n[1] - .014, -.02], [-.08, n[1] - .03, .1], [-.034, k.mix(low, n[1], .42), .2]], { r: .0038, lift: .004, closed: true, color: cord }) })
  c.pieces.push({ name: 'ring', mat: 'gold', noFace: true, blend: .002, detail: 1, parts: [
    { shape: 'ring', at: c.on(0, low - .011, 'front', .0035), size: [.0085, .0024], rot: [90, 0, 0], bone: 'chest', color: '#e0b04a' }] })
  // An orange patch on the belly, sewn on with big pale stitches.
  const px = .06, py = s.belt[1] + .045, tilt = 9
  c.pieces.push({ name: 'patch', mat: 'cloth', noFace: true, blend: .002, detail: 1, parts: [
    c.patch({ x: px, y0: py + .022, y1: py - .022, w0: .022, w1: .024, lift: .001, thick: .004, color: '#cf7a35' })] })
  c.pieces.push({ name: 'stitches', mat: 'cloth', noFace: true, blend: .001, detail: 1.2, parts: [[-1, 1], [0, 1.08], [1, 1], [-1, -1], [0, -1.05], [1, -1], [-1.12, 0], [1.12, 0]].map(([u, v]) => {
    const x = px + u * .018, y = py + v * .019, d = Math.abs(v) > .5 ? [0, .005] : [.005, 0]; return { shape: 'limb', from: c.on(x - d[0], y - d[1], 'front', .0055), to: c.on(x + d[0], y + d[1], 'front', .0055), r: .0016, bone: 'chest', color: '#fdf0d2' } }) })
  return k.character(c)
}