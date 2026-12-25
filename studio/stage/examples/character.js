function build(k) {
  // Rusty: a curious young fox who collects things. Big satchel, one torn ear, a feather behind the other.
  const c = k.animal({ species: 'fox', stands: 2, color: '#cf6a2c', belly: '#fdf1dc', height: .86, young: .9,
    head: { cheeks: 1.08, tufts: 1 }, muzzle: { length: .44, width: .84 }, ears: { size: 1.22, tip: '#3d241d' },
    eyes: { color: '#7a4a18', size: 1.06 }, tail: { length: 1.2, tip: '#fff6e8' }, socks: '#3d241d' })
  const strap = k.tint('Strap', '#6b4226'), cloth = k.tint('Neckerchief', '#2f7f86'), full = k.control('Bag size', 1, .6, 1.6)
  const s = c.spots, [cx, cy, cz] = s.chest, [bx, by, bz] = s.back
  // A neckerchief: a rolled band and a hanging point that swings a little.
  c.loose.kerchief = { parent: 'neck', at: [0, s.neck[1] - .02, cz * .8], sway: .7, trail: .5 }
  c.pieces.push({ name: 'kerchief', mat: 'cloth', noFace: true, blend: .014, detail: 1.1, parts: [
    { shape: 'ring', at: [0, s.neck[1] - .005, .005], size: [.108, .021], rot: [10, 0, 0], bone: 'neck', color: cloth },
    { shape: 'limb', from: [-.04, s.neck[1] - .03, cz * .93], to: [0, cy - .015, cz + .02], r0: .03, r1: .009, bone: 'kerchief', color: cloth },
    { shape: 'limb', from: [.04, s.neck[1] - .03, cz * .93], to: [0, cy - .015, cz + .02], r0: .03, r1: .009, bone: 'kerchief', color: cloth },
    { op: 'paint', at: [0, cy + .01, cz + .02], size: [.012, .012, .03], color: '#f4e6c1', soft: .002 }] })
  // A satchel on the hip with a flap, a buckle and a long strap across the body.
  const x = -.165, y = by - .115, w = .062 * full
  c.pieces.push({ name: 'satchel', mat: 'leather', noFace: true, blend: .008, detail: 1.1, parts: [
    { shape: 'box', at: [x, y, .01], size: [.034 * full, w * .85, w], round: .018, bone: 'hips', color: '#8a5a34' },
    { shape: 'box', at: [x - .012 * full, y + w * .3, .01], size: [.034 * full, w * .5, w * 1.06], round: .014, bone: 'hips', color: strap },
    k.curve([[x + .01, y + w * .7, .05], [cx - .07, cy - .02, cz * .96], [.075, s.neck[1] - .055, cz * .72], [.1, s.neck[1] - .04, -.02], [.02, by + .02, bz - .008], [x + .02, y + w * .7, -.04]], .011, .011, { bone: 'chest', color: strap })] })
  c.pieces.push({ name: 'buckle', mat: 'gold', noFace: true, blend: .002, detail: .8, parts: [
    { shape: 'box', at: [x - .05 * full, y + w * .02, .01], size: [.005, .014, .017], round: .003, bone: 'hips', color: '#e2b250' }] })
  // A blue feather tucked behind the left ear.
  c.pieces.push({ name: 'feather', mat: 'feather', noFace: true, blend: .006, detail: 1, parts: [
    k.curve([[s.crown[0] + .1, s.crown[1] - .04, s.crown[2]], [s.crown[0] + .16, s.crown[1] + .06, s.crown[2] - .06], [s.crown[0] + .19, s.crown[1] + .16, s.crown[2] - .15]], .008, .003, { bone: 'head', color: '#e8eef2' }),
    { at: [s.crown[0] + .165, s.crown[1] + .08, s.crown[2] - .08], size: [.008, .08, .026], rot: [-38, 0, -18], bone: 'head', color: '#3f86c4' }] })
  return k.character(c)
}
