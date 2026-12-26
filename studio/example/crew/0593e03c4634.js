function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, brass = k.mat('#e0b04c', 'gold'), pass = s.start(1) + .75
  const a = k.group_(k.cylinder(.013, .013, .12, brass, { at: [0, 0, .02], rot: [90, 0, 0] }), k.ball(.029, brass, { at: [0, -.012, .08] }), k.mesh(new k.THREE.TorusGeometry(.013, .0035, 8, 18), brass, { at: [0, .004, -.048] }))
  O.place(-.3, -3.62, 150).do(0, 'sit', { on: .46, for: s.T + 2 }).feel(0, 'sad').look(0, [-1, 1, -12]).look(s.start(0) + .5, 'Rusty').feel(s.start(0) + .7, 'neutral').feel(s.end(0) - .2, 'surprised').feel(pass + .7, 'joy')
  R.place(.8, -4.0, -72).feel(0, 'worried').look(0, 'Oskar').hold(0, a, { by: 'R', raise: .45, until: pass }).do(s.start(0) + 1, 'give', { for: pass - s.start(0) - .9 }).feel(s.end(0) - .2, 'curious').feel(pass + .3, 'joy').do(pass + .8, 'clap')
  O.do(s.end(0) + .1, 'reach', { hand: 'R', at: a, for: pass - s.end(0) + .2 }).hold(pass, a, { by: 'R', raise: .75 }).look(pass, a).look(s.end(1) - 1, 'Rusty')
  s.sound(pass, 'chime', { level: .5 })
  s.shot(0, { from: [-1.7, 1.05, -6.6], to: [-1.45, 1.0, -6.1], at: [.12, .74, -3.8], lens: 36 })
  s.shot(s.start(0) + .45, { on: ['Rusty'], size: 'close', angle: -30, move: 'push_in', amount: .6 })
  s.shot(s.end(0) - .1, { from: [1.5, 1.14, -4.9], to: [1.3, 1.12, -4.78], at: [-.3, .94, -3.72], lens: 34, focus: 'Oskar' })
  s.shot(pass + 1.5, { from: [.85, 1.1, -5.05], to: [.72, 1.09, -4.92], at: [-.3, 1.0, -3.72], lens: 28, focus: 'Oskar' })
}