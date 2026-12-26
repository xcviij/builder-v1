function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth')
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const whistle = make()
  const stop = s.at(.72)
  O.place(-.3, -3.78, 180).do(0, 'sit', { on: .46, for: s.T + 2 }).feel(0, 'sad').look(0, [-1.5, 2.2, -14]).look(s.at(.36), [-.5, .75, -5.6]).pose(s.at(.36), { chest: [6, 0, 0], head: [-3, 0, 0] }, { ease: 1.2, for: 9 }).do(s.at(.36), 'reach', { hand: 'R', at: [-.34, .8, -4.12], for: 2.2 }).look(s.at(.82), [-.6, 2.4, -12])
  R.place(2.05, -.55, -150).feel(0, 'curious').hold(0, whistle, { by: 'R', raise: .72, upright: true, offset: [0, .03, .02] }).run(s.at(.44), stop, [[1.65, -1.6], [1.2, -2.7]]).look(s.at(.45), 'Oskar').feel(stop - .1, 'surprised').turn(stop, 'Oskar').feel(stop + .8, 'sad').do(stop + .7, 'tilt', { for: 3 })
  s.sound(.4, 'gust', { level: .5, for: 2.5 }); s.sound(1.6, 'splash', { level: .25, at: [1, -.7, -8] })
  s.shot(0, { from: [1.5, 1.75, 1.0], to: [1.2, 1.62, .35], at: [-.35, .95, -6], lens: 42 })
  s.shot(s.at(.32), { from: [-.95, .98, -5.6], to: [-.85, .96, -5.35], at: [-.28, .9, -3.7], lens: 44, focus: 'Oskar' })
  s.shot(s.at(.55), { from: [.72, .5, -4.3], to: [.7, .5, -4.4], at: [1.45, .44, -2.2], lens: 38, focus: 'Rusty' })
  s.shot(s.at(.8), { from: [1.0, .8, -6.05], to: [.98, .78, -5.85], at: [.4, .66, -3.4], lens: 40, focus: 'Rusty' })
}