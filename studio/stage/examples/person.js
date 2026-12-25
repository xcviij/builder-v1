function build(k) {
  // Oskar: a broad, gentle old fisherman. White beard, yellow oilskin over a blue roll-neck, a pipe-shaped whistle on a cord.
  const c = k.person({ age: 'elder', height: 1.66, build: 1.22, belly: .55, skin: '#dca07c', blush: .7,
    head: { cheeks: 1.15, jaw: 1.08 }, nose: { size: 1.25, width: 1.1 }, eyes: { color: '#4a7a96' }, brows: { color: '#e9e4da', thick: 1.5 }, mouth: { size: .95, lips: .5 },
    hair: { style: 'short', color: '#e4dfd4', length: .42 }, beard: { style: 'full', color: '#ece7dc' },
    top: { kind: 'coat', color: '#e0a92c', trim: '#8f661c', collar: 'roll', mat: 'leather' }, bottom: { kind: 'trousers', color: '#39505f' },
    shoes: { kind: 'boots', color: '#3c4a3f', high: 1.25 }, hat: { kind: 'beanie', color: '#2f5673', trim: '#27475f' } })
  const s = c.spots, cord = k.tint('Cord', '#a8432f'), mixed = u => k.mix(c.spots.chest[1], c.spots.neck[1], u), [, cy] = s.chest, n = s.neck, cz = c.on(0, cy - .02)[2]
  // A brass whistle that swings on its cord.
  c.loose.whistle = { parent: 'chest', at: [0, n[1] - .03, cz * .9], sway: .5, trail: .4 }
  c.pieces.push({ name: 'cord', mat: 'cloth', noFace: true, blend: .002, detail: 1.2, parts: k.mirror(k.curve([c.on(.046, n[1] - .022), c.on(.044, mixed(.66), 'front', .002), c.on(.026, mixed(.3), 'front', .003), c.on(.004, cy - .012, 'front', .006)], .0042, .0042, { bone: 'whistle', color: cord })) })
  c.pieces.push({ name: 'whistle', mat: 'gold', noFace: true, blend: .004, detail: .9, parts: [
    { shape: 'limb', from: [-.02, cy - .022, cz + .012], to: [.018, cy - .022, cz + .012], r: .0085, bone: 'whistle', color: '#d9ab4a' },
    { at: [.02, cy - .029, cz + .012], size: [.0125, .0125, .0095], bone: 'whistle', color: '#d9ab4a' }] })
  // A patch on the coat.
  c.pieces.push({ name: 'patch', mat: 'cloth', noFace: true, blend: .002, detail: .8, parts: [
    { shape: 'box', at: c.on(.058, s.belt[1] + .035), size: [.024, .021, .003], round: .003, rot: [-14, 16, 8], bone: 'chest', color: '#c98a4a' }] })
  return k.character(c)
}
