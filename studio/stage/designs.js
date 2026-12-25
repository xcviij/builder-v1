// Design types: what a film's characters and sets are made of, and how they are shaped.
// `person` and `animal` multiply a character's numbers and replace its words, `mats` swaps materials on characters, `world` on sets.
const cuddly = { 'nose.size': .8, legs: .86, tummy: 1.08, 'muzzle.length': .72, 'mouth.size': .9, claws: null, fluff: .5 }
export const DESIGNS = {
  film: { label: 'Feature film', note: 'Big glossy eyes, soft skin, real fur and cloth. The all-round choice.' },
  natural: {
    label: 'Natural', note: 'Closer to real proportions: smaller heads and eyes, longer legs, long fur. For grown-up or nature stories.',
    person: { 'head.size': .86, 'eyes.size': .8, 'eyes.pupil': .8, 'nose.size': 1.18, 'mouth.size': 1.05, 'head.cheeks': .85 }, animal: { young: .5, 'eyes.size': .84, 'muzzle.length': 1.35, legs: 1.15, fluff: 1.35, 'head.cheeks': .92, 'nose.size': .95 },
  },
  plush: {
    label: 'Plush toys', note: 'Cuddly stuffed toys with short pile, stitched noses and shiny button eyes, in a felt world.', look: { dof: 1.6, vignette: .2 }, eyes: 'bead', pile: .0042,
    person: { 'head.size': 1.16, 'eyes.size': .62, 'nose.size': .55, 'mouth.size': .82, 'mouth.lips': 0, 'eyes.lashes': 0, 'ears.size': .8, freckles: 0 }, animal: { ...cuddly, 'eyes.size': .66, 'head.size': 1.05, brows: { thick: .7 } },
    mats: { skin: 'plush', fur: 'plush', feather: 'plush', scale: 'plush', wool: 'plush', cloth: 'felt', leather: 'felt', rubber: 'felt', plain: 'felt', wet: 'felt', metal: 'felt', gold: 'vinyl' }, world: { earth: 'felt', leaf: 'felt', stone: 'felt', plaster: 'felt', snow: 'plush', sand: 'felt' }, yarn: 3.2,
  },
  felt: {
    label: 'Needle felt', note: 'Hand-made wool felt with visible fibres, bead eyes and simple shapes. Warm and crafty.', look: { dof: 1.8, vignette: .25, hold: 2 }, eyes: 'bead', pile: 0,
    person: { 'head.size': 1.14, 'eyes.size': .5, 'nose.size': .5, 'mouth.size': .7, 'mouth.lips': 0, 'eyes.lashes': 0, 'ears.size': .75, freckles: .6 }, animal: { ...cuddly, 'eyes.size': .54, brows: { thick: 0 } },
    mats: { skin: 'felt', fur: 'felt', feather: 'felt', scale: 'felt', wool: 'felt', cloth: 'felt', leather: 'felt', rubber: 'felt', plain: 'felt', wet: 'felt', gold: 'felt', metal: 'felt' }, world: { earth: 'felt', leaf: 'felt', stone: 'felt', plaster: 'felt', snow: 'felt', sand: 'felt' }, yarn: 3.6,
  },
  clay: {
    label: 'Clay', note: 'Stop-motion plasticine with fingerprints, moving in small steps. Funny and full of character.', look: { dof: 1.6, vignette: .25, hold: 2 }, pile: 0,
    person: { 'head.size': 1.08, 'eyes.size': 1.02, 'nose.size': 1.25, 'eyes.lashes': 0, 'mouth.size': 1.1 }, animal: { fluff: 0, 'eyes.size': 1, 'head.size': 1.03 },
    mats: { skin: 'putty', fur: 'putty', feather: 'putty', scale: 'putty', wool: 'putty', cloth: 'putty', leather: 'putty', rubber: 'putty', plain: 'putty', wet: 'putty', hair: 'putty' }, world: { earth: 'putty', leaf: 'putty', stone: 'putty', plaster: 'putty', snow: 'putty', sand: 'putty', wood: 'putty' }, yarn: 3.4,
  },
  vinyl: {
    label: 'Vinyl toys', note: 'Smooth collectable figures: huge heads, tiny bodies, glossy finish and clean color.', look: { sat: 1.12, dof: 1.2 }, pile: 0,
    person: { 'head.size': 1.3, 'eyes.size': 1.02, 'nose.size': .4, 'mouth.size': .75, 'mouth.lips': 0, build: 1.12, 'eyes.lashes': .4 }, animal: { ...cuddly, fluff: 0, 'head.size': 1.12, 'eyes.size': 1.02 },
    mats: { skin: 'vinyl', fur: 'vinyl', feather: 'vinyl', scale: 'vinyl', wool: 'vinyl', cloth: 'vinyl', leather: 'vinyl', rubber: 'vinyl', plain: 'vinyl', wet: 'vinyl', hair: 'vinyl' }, world: { earth: 'vinyl', stone: 'vinyl', plaster: 'vinyl', snow: 'vinyl', sand: 'vinyl' }, yarn: 3.8,
  },
  picture: {
    label: 'Picture book', note: 'Hand-painted gouache on every surface, small dark eyes, rosy cheeks and gentle shapes.', look: { paint: 2, paper: .45, sat: 1.06, contrast: .98, dof: .5, bloom: .15 }, eyes: 'bead', pile: 0,
    person: { 'head.size': 1.1, 'eyes.size': .42, 'nose.size': .7, 'mouth.size': .72, 'mouth.lips': .4, blush: 1.6, 'eyes.lashes': 0 }, animal: { ...cuddly, fluff: 0, 'eyes.size': .46 },
    mats: { skin: 'paint', fur: 'paint', feather: 'paint', scale: 'paint', wool: 'paint', cloth: 'paint', leather: 'paint', rubber: 'paint', plain: 'paint', wet: 'paint', hair: 'paint' }, world: { earth: 'paint', stone: 'paint', plaster: 'paint', wood: 'paint', snow: 'paint', sand: 'paint' }, yarn: 2.4,
  },
  chibi: {
    label: 'Chibi', note: 'Two heads tall with enormous bright eyes and tiny features. Goes well with the Anime look.',
    person: { 'head.size': 1.42, 'eyes.size': 1.12, 'nose.size': .25, 'mouth.size': .62, 'mouth.lips': 0, 'eyes.iris': 1.08, 'ears.size': .8, 'eyes.lashes': 1.4 }, animal: { ...cuddly, fluff: .8, 'head.size': 1.2, 'eyes.size': 1.14 },
  },
  lowpoly: {
    label: 'Low poly', note: 'Crisp folded-paper facets and flat color. Clean, modern and quick to draw.', facets: .19, pile: 0, look: { bloom: .2, dof: .5 },
    person: { 'eyes.lashes': 0, 'mouth.lips': 0, freckles: 0 }, animal: { fluff: 0 },
    mats: { skin: 'facet', fur: 'facet', feather: 'facet', scale: 'facet', wool: 'facet', cloth: 'facet', leather: 'facet', rubber: 'facet', plain: 'facet', hair: 'facet' }, world: { earth: 'facet', stone: 'facet', plaster: 'facet', wood: 'facet', snow: 'facet', sand: 'facet', leaf: 'facet' }, yarn: 3.8,
  },
}
/** The design type of the film being drawn. */
export const design = {}
export const setDesign = name => { for (const k in design) delete design[k]; Object.assign(design, DESIGNS[name] ?? DESIGNS.film, { id: DESIGNS[name] ? name : 'film' }) }

/** A character's settings, shaped by the design type. */
export function styled(o, kind) {
  const out = structuredClone(o)
  for (const [path, v] of Object.entries(design[kind] ?? {})) {
    const keys = path.split('.'), last = keys.pop(), at = keys.reduce((a, k) => a?.[k], out); if (!at || typeof at !== 'object') continue
    at[last] = v && typeof v === 'object' ? { ...at[last], ...v } : typeof v === 'number' && typeof at[last] === 'number' ? at[last] * v : typeof v === 'number' && path !== 'fluff' ? at[last] ?? undefined : v
  }
  if (design.eyes === 'bead' && out.eyes) out.eyes.kind ??= 'dot'
  return out
}
