function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, T = k.THREE, brass = k.mat('#e0b04c', 'gold'), come = 1.5
  const whistle = k.group_(k.cylinder(.013, .013, .12, brass, { at: [0, 0, .02], rot: [90, 0, 0] }), k.ball(.029, brass, { at: [0, -.012, .08] }))
  O.place(-.55, -4.25, 172).feel(0, 'happy').hold(0, whistle, { by: 'mouth', until: come + .75 }).hold(come + .75, whistle, { by: 'R', raise: .3 }).look(0, [-1, 2.4, -12]).feel(come + .8, 'joy').do(come + 1.1, 'wave', { hand: 'L', for: 2 }).look(s.at(.72), 'Rusty').turn(s.at(.72), 'Rusty').feel(s.at(.76), 'love')
  R.place(.8, -4.35, 180).feel(0, 'curious').look(0, 'Oskar').look(come + .2, [0, 2.6, -8]).feel(come + .3, 'surprised').feel(come + 1, 'joy').do(come + 1.2, 'jump', { high: .8 }).do(come + 2.4, 'cheer', { for: 1.8 }).look(s.at(.74), 'Oskar').turn(s.at(.74), 'Oskar')
  s.sound(.45, 'whistle', { level: 1, for: 1.1, at: 'Oskar' })
  // A flock of gulls that answers the call.
  const white = k.mat('#fdfcf6', 'feather'), grey = k.mat('#b9c4cc', 'feather'), tip = k.mat('#3a3f46', 'feather'), beak = k.mat('#f0a63a', 'plain')
  for (let i = 0; i < 11; i++) {
    const g = k.group_(k.ball([.085, .08, .2], white), k.ball(.07, white, { at: [0, .05, .19] }), k.ball([.016, .014, .045], beak, { at: [0, .04, .275] }), k.box([.09, .012, .14], white, { at: [0, .01, -.23], round: 0 })), wings = []
    for (const q of [-1, 1]) { g.add(k.ball(.009, tip, { at: [q * .052, .075, .23] })); const a = k.group_(k.ball([.17, .014, .085], grey, { at: [q * .17, 0, 0] })), b = k.group_(k.ball([.18, .011, .062], grey, { at: [q * .15, 0, -.015] }), k.ball([.05, .012, .04], tip, { at: [q * .3, 0, -.03] })); b.position.set(q * .32, 0, 0); a.add(b); a.position.set(q * .05, .03, .02); g.add(a); wings.push([a, b, q]) }
    s.put(g, 0, 3, -30); const wide = 2.4 + (i % 4) * 1.0, high = 2.3 + (i * .37) % 1.7, sp = .55 + (i % 3) * .08, ph = i * .571, from = [(i - 5) * 2.2, 5 + i % 3, -26]
    s.update(t => {
      const at = u => { const a = ph * 1.1 + u * sp, c = [-.2 + Math.sin(a) * wide, high + .22 * Math.sin(u * 1.3 + i), -7.2 + Math.cos(a) * wide * .75], w = k.smooth(come - .6 + i * .07, come + 2.1 + i * .09, u); return new T.Vector3(...c.map((v, j) => from[j] + (v - from[j]) * w)) }
      const p = at(t), d = at(t + .05).sub(p); g.position.copy(p); g.rotation.set(-d.y * 1.2, Math.atan2(d.x, d.z), 0, 'YXZ'); g.visible = t > come - .8
      const f = Math.sin(t * 9 + i * 1.7) * (.35 + .3 * k.smooth(-.3, .5, Math.sin(t * .9 + i))) + .12; for (const [a, b, q] of wings) { a.rotation.z = q * f; b.rotation.z = -q * (f * .75 + .1) }
    })
  }
  s.sound(come, 'wings', { level: .7, for: 2.2, at: [0, 2.5, -7] }); s.sound(come + 2.2, 'wings', { level: .45, for: 2, at: [2, 3, -6] })
  s.shot(0, { on: ['Oskar'], size: 'close', angle: 32, move: 'push_in', amount: .5 })
  s.shot(come - .1, { from: [1.5, 1.25, -1.2], to: [1.25, 1.35, -1.55], at: [-.55, 1.65, -7], lens: 52 })
  s.shot(come + 2.3, { on: ['Rusty'], size: 'full', angle: -24, height: 'eye', move: 'push_in', amount: .5 })
  s.shot(s.at(.7), { from: [.05, 1.0, -7.2], to: [-.25, 1.7, -9.8], at: [.12, .9, -4.2], lens: 40 })
}