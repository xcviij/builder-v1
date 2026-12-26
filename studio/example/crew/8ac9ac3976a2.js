function direct(k, s) {
  const R = s.actors.Rusty, drop = s.at(.6), spot = [-1.69, .74, -.25]
  // a pale starfish with a faint glow of its own, so that it stands out from her orange fur
  const star = () => k.sculpt([0, 1, 2, 3, 4].map(i => { const a = i / 5 * 6.283; return { shape: 'limb', from: [0, 0, 0], to: [Math.sin(a) * .095, Math.cos(a) * .095, 0], r0: .03, r1: .014, color: '#fff0b8' } }), { mat: 'glow', blend: .025, detail: .7 })
  const carried = star(), shelved = star(); s.put(shelved, ...spot, 70); s.show(shelved, drop, s.T + 1); s.show(carried, 0, drop)
  R.place(1.0, -.7, -50).feel(0, 'happy').hold(0, carried, { by: 'L', raise: .85, until: drop })
  R.walk(.15, s.at(.42), [[.2, -.1], [-1.46, -.32]]).look(0, spot)
  R.do(s.at(.45), 'reach', { hand: 'L', at: spot, for: s.at(.23) }).turn(s.at(.69), [-1.2, .8, 2]).feel(s.at(.66), 'proud').do(s.at(.75), 'hips', { for: 2.2 }).look(s.at(.7), 'camera')
  s.sound(drop, 'click', { level: .5, at: spot }); s.sound(s.at(.9), 'chime', { level: .35 })
  s.shot(0, { from: [1.6, 1.05, 2.5], to: [.55, .82, 1.75], at: [-.25, .62, -.6], lens: 50 })
  s.shot(s.at(.44), { from: [-.98, .74, 1.12], to: [-1.05, .74, .98], at: [-1.62, .56, -.36], lens: 33, focus: 'Rusty' })
  s.shot(s.at(.68), { from: [-1.42, .74, 1.05], to: [-1.44, .72, .85], at: [-1.6, .56, -.32], lens: 42, focus: 'Rusty' })
}