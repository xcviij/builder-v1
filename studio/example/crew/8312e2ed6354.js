function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), pass = s.start(1) + .8
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const a = make()
  O.place(-.3, -3.78, 150).do(0, 'sit', { on: .46, for: s.T + 2 }).feel(0, 'sad').look(0, [-1, 1, -12]).look(s.start(0) + .4, 'Rusty').feel(s.start(0) + .6, 'neutral').feel(s.end(0) - .1, 'surprised').feel(pass + .5, 'joy')
  R.place(.44, -4.36, -88).feel(0, 'afraid').feel(.75, 'sad').look(0, 'Oskar').hold(0, a, { by: 'R', raise: .74, until: pass, upright: true, offset: [0, .03, .02] }).look(s.start(0) + .55, [-.95, 1.2, -4.55]).look(s.end(0) - .1, 'Oskar').turn(s.end(0) - .1, -58).feel(s.end(0) - .3, 'curious').feel(pass + .3, 'joy').do(pass + .9, 'clap', { for: 1.2 }).do(s.end(1) - .05, 'cheer', { for: 2 })
  O.turn(s.end(0) - .3, 128).pose(s.end(0) - .1, { chest: [27, 0, 0], head: [-14, 0, 0] }, { ease: .5, for: 2.1 }).do(s.end(0) - .05, 'reach', { hand: 'L', at: a, for: pass - s.end(0) + .45 }).hold(pass, a, { by: 'L', raise: .8, upright: true, offset: [0, .02, .02] }).look(pass, a).look(s.end(1) - .9, 'Rusty')
  s.sound(pass, 'chime', { level: .5 })
  s.shot(0, { from: [-1.7, 1.05, -6.6], to: [-1.5, 1.0, -6.25], at: [.12, .74, -3.9], lens: 36 })
  s.shot(s.start(0) + .95, { from: [-.42, .78, -5.02], to: [-.36, .76, -4.96], at: [.4, .5, -4.36], lens: 40, focus: 'Rusty' })
  s.shot(s.end(0) - .15, { from: [.55, .78, -6.5], to: [.5, .78, -6.3], at: [.1, .72, -4.0], lens: 44 })
  s.shot(pass + .5, { from: [.62, 1.02, -5.2], to: [.45, 1.02, -5.0], at: [-.25, 1.02, -3.9], lens: 42, focus: 'Oskar' })
  s.shot(s.end(1) - .3, { from: [-1.2, .52, -6.0], to: [-1.0, .52, -5.6], at: [.1, .74, -4.1], lens: 31, focus: 'Rusty' })
}