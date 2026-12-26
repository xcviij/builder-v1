function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, T = k.THREE, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), come = 1.5
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const whistle = make(), blown = make(); blown.rotation.y = Math.PI; const atLips = k.group_(blown)
  O.place(-.55, -4.25, 172).feel(0, 'happy').hold(0, atLips, { by: 'mouth', until: come + .35, offset: [0, -.012, .1] }).do(0, 'blow', { hand: 'L', for: come + .4, ease: .2 }).hold(come + .35, whistle, { by: 'L', raise: .55, upright: true, offset: [0, .02, .02] }).look(0, [-1, 2.2, -12]).feel(come + .5, 'joy').do(come + 1, 'wave', { hand: 'R', for: 1.8 }).turn(s.at(.6), [.25, .5, -5.7]).look(s.at(.63), 'Rusty').feel(s.at(.66), 'love').do(s.at(.58), 'kneel', { for: 9, ease: .7 })
  R.place(.62, -4.45, 180).feel(0, 'curious').look(0, 'Oskar').look(come + .2, [0, 2.6, -8]).feel(come + .3, 'surprised').feel(come + 1, 'joy').do(come + 1.2, 'jump', { high: .8 }).do(come + 2.2, 'cheer', { for: 1.5 }).walk(s.at(.62), s.at(.69), [[.32, -4.5]]).look(s.at(.64), 'Oskar').turn(s.at(.69), [-.2, .5, -5.9]).feel(s.at(.68), 'love')
  s.show(atLips, 0, come + .35); s.show(whistle, come + .35, s.T + 1)
  s.sound(.45, 'whistle', { level: 1, for: 1.1, at: 'Oskar' })
  // Fifteen gulls answer the call: they come in low over the water, three pass close, then all of them circle above the quay.
  const white = k.mat('#ffffff', 'feather'), grey = k.mat('#c3ced6', 'feather'), tip = k.mat('#3a3f46', 'feather'), beak = k.mat('#f0a63a', 'plain')
  for (let i = 0; i < 15; i++) {
    const g = k.group_(k.ball([.085, .08, .2], white), k.ball(.07, white, { at: [0, .05, .19] }), k.ball([.016, .014, .045], beak, { at: [0, .04, .275] }), k.box([.09, .012, .14], white, { at: [0, .01, -.23], round: 0 })), wings = []
    for (const q of [-1, 1]) { g.add(k.ball(.009, tip, { at: [q * .052, .075, .23] })); const a = k.group_(k.ball([.17, .014, .085], grey, { at: [q * .17, 0, 0] })), b = k.group_(k.ball([.18, .011, .062], grey, { at: [q * .15, 0, -.015] }), k.ball([.05, .012, .04], tip, { at: [q * .3, 0, -.03] })); b.position.set(q * .32, 0, 0); a.add(b); a.position.set(q * .05, .03, .02); g.add(a); wings.push([a, b, q]) }
    s.put(g, 0, 3, -30); const wide = 2.3 + (i % 5) * .75, high = 2.15 + (i * .37) % 1.3, sp = .55 + (i % 3) * .08, ph = i * .571, close = i % 5 === 2, from = [(i - 7) * 1.5, 2.6 + i % 3 * .9, -17]
    s.update(t => {
      const at = u => { const a = ph * 1.1 + u * sp, c = [-.2 + Math.sin(a) * wide, high + .18 * Math.sin(u * 1.3 + i), -5.4 + Math.cos(a) * wide * .7], w = k.smooth(come - .9 + i * .03, come + (close ? 1.25 : 1.9) + i * .05, u), p = new T.Vector3(...c.map((v, j) => from[j] + (v - from[j]) * w)); if (close) p.y -= .5 * Math.exp(-((u - come - 1.3) ** 2) * 3); return p }
      const p = at(t), d = at(t + .05).sub(p); g.position.copy(p); g.rotation.set(-d.y * 1.2, Math.atan2(d.x, d.z), 0, 'YXZ'); g.visible = t > come - .9
      const f = Math.sin(t * 9 + i * 1.7) * (.35 + .3 * k.smooth(-.3, .5, Math.sin(t * .9 + i))) + .12; for (const [a, b, q] of wings) { a.rotation.z = q * f; b.rotation.z = -q * (f * .75 + .1) }
    })
  }
  s.sound(come, 'wings', { level: .7, for: 2.2, at: [0, 2.5, -7] }); s.sound(come + 2.2, 'wings', { level: .45, for: 2, at: [2, 3, -6] })
  s.shot(0, { from: [.25, 1.12, -5.75], to: [.1, 1.12, -5.55], at: [-.5, 1.06, -4.3], lens: 46, focus: 'Oskar' })
  s.shot(come - .1, { from: [1.5, 1.25, -1.2], to: [1.25, 1.35, -1.55], at: [-.45, 1.7, -7], lens: 48 })
  s.shot(come + 1.9, { from: [1.1, .98, -6.95], to: [1.02, .94, -6.75], at: [.2, .72, -4.4], lens: 36, focus: 'Rusty' })
  s.shot(s.at(.66), { from: [.12, .74, -6.3], to: [.02, .74, -6.05], at: [-.1, .7, -4.35], lens: 43 })
  s.shot(s.at(.82), { from: [-.1, 1.0, -7.4], to: [-.25, 1.25, -9.2], at: [-.1, 1.3, -4.3], lens: 48 })
}