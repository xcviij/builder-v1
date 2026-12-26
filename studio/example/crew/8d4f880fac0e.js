function direct(k, s) {
  const R = s.actors.Rusty, drop = s.at(.6), spot = [-1.84, .735, -.42]
  const star = () => k.sculpt([0, 1, 2, 3, 4].map(i => { const a = i / 5 * 6.283; return { shape: 'limb', from: [0, 0, 0], to: [Math.sin(a) * .08, Math.cos(a) * .08, 0], r0: .025, r1: .012, color: '#f08a5c' } }), { mat: 'plain', blend: .02, detail: .7 })
  const carried = star(), shelved = star(); s.put(shelved, ...spot, 70); s.show(shelved, drop, s.T + 1); s.show(carried, 0, drop)
  R.place(1.15, -1.15, -60).feel(0, 'happy').hold(0, carried, { by: 'R', raise: .55, until: drop })
  R.walk(.15, s.at(.42), [[.2, -.1], [-1.46, -.32]]).look(0, spot)
  R.do(s.at(.46), 'reach', { hand: 'R', at: spot, for: s.at(.2) }).turn(s.at(.68), [.6, .8, 2]).feel(s.at(.66), 'proud').do(s.at(.75), 'hips', { for: 1.8 }).look(s.at(.7), 'camera')
  s.sound(drop, 'click', { level: .5, at: spot }); s.sound(s.at(.9), 'chime', { level: .35 })
  s.shot(0, { from: [1.5, 1.25, 3.4], to: [.85, .95, 2.5], at: [-.3, .75, -.8], lens: 50 })
  s.shot(s.at(.44), { from: [-.72, .98, -2.0], to: [-.86, .95, -1.75], at: [-1.6, .66, -.36], lens: 38, focus: 'Rusty' })
  s.shot(s.at(.68), { on: ['Rusty'], size: 'medium', angle: 10, height: 'eye', move: 'push_in' })
}