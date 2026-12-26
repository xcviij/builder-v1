function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, brass = k.mat('#e0b04c', 'gold')
  const whistle = k.group_(k.cylinder(.012, .012, .11, brass, { at: [0, 0, .02], rot: [90, 0, 0] }), k.ball(.026, brass, { at: [0, -.012, .075] }), k.mesh(new k.THREE.TorusGeometry(.012, .003, 8, 18), brass, { at: [0, .004, -.045] }))
  O.place(-.3, -3.62, 180).do(0, 'sit', { on: .46, for: s.T + 2 }).feel(0, 'sad').look(0, [-3, 2.6, -14]).look(s.at(.5), [-.25, .3, -5.2]).do(s.at(.6), 'shrug')
  R.place(3.5, 1.9, -145).feel(0, 'determined').hold(0, whistle, { by: 'R', raise: .3 }).run(s.at(.28), s.at(.76), [[2.6, .3], [1.5, -1.5]]).look(s.at(.35), 'Oskar').feel(s.at(.78), 'curious').do(s.at(.82), 'tilt')
  s.sound(.4, 'gust', { level: .5, for: 2.5 }); s.sound(1.6, 'splash', { level: .25, at: [1, -.7, -8] })
  s.shot(0, { from: [1.5, 1.75, 1.0], to: [1.15, 1.6, .2], at: [-.35, .95, -6], lens: 42 })
  s.shot(s.at(.42), { from: [-1.15, 1.15, -6.3], to: [-.95, 1.12, -6.05], at: [.05, .92, -3.4], lens: 38 })
}