function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), pass = s.start(1) + .65, last = s.end(1) - .55
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const a = make(), give = s.start(0) + 1.15, out = [.0, .37, -4.4]
  O.place(-.3, -3.8, 158).do(0, 'sit', { on: .48, for: s.T + 2 }).feel(0, 'sad').pose(0, { chest: [15, 0, 0], head: [13, 0, 4], armL: [4, 0, 0], armR: [4, 0, 0] }, { ease: .1, for: s.start(0) + .75 }).look(0, [-.15, .1, -5]).look(s.start(0) + .75, 'Rusty').feel(s.start(0) + 1.3, 'curious').feel(s.end(0) - .1, 'surprised').feel(pass + .35, 'joy')
  R.place(.4, -4.32, -88).feel(0, 'worried').look(0, 'Oskar').hold(0, a, { by: 'R', raise: .74, until: pass, upright: true, offset: [0, .03, .02] }).look(s.start(0) + .55, [-.95, 1.2, -4.55]).pose(s.start(0) + .5, { chest: [5, 0, 0], head: [5, 0, 9] }, { ease: .35, for: 1.9 }).do(give, 'reach', { hand: 'R', at: out, for: s.end(0) - give + .25 }).do(s.end(0) - .2, 'reach', { hand: 'R', at: [.06, .66, -4.42], for: pass - s.end(0) + .5 }).look(s.end(0) - .1, 'Oskar').feel(pass - .3, 'curious').feel(pass + .3, 'joy')
  O.turn(s.end(0) - .3, 140).pose(s.end(0) - .1, { chest: [24, 0, 0], head: [-12, 0, 0] }, { ease: .4, for: 1.35 }).do(s.end(0) - .05, 'reach', { hand: 'R', at: a, for: pass - s.end(0) + .3 }).hold(pass, a, { by: 'R', raise: .82, upright: true, offset: [0, .02, .02] }).look(pass, a).look(last, 'Rusty')
  O.do(s.end(0) - .25, 'reach', { hand: 'L', at: [-.2, .6, -4.12], for: pass - s.end(0) + 1.2 }) // the other hand rests on his knee
  // the last picture: both turn half to us, she hops and claps, he leans down to her and laughs
  O.turn(last - .15, 162).pose(last, { chest: [12, 12, -9], head: [4, 14, -10] }, { ease: .35, for: 3 }).do(last + .3, 'laugh', { for: 2 })
  R.turn(last - .15, -146).look(last + .1, [-.2, 1.05, -5.2]).do(last + .1, 'clap', { for: 2.2 }).do(last + .15, 'jump', { for: .6, high: .5 }).do(last + .85, 'jump', { for: .6, high: .5 })
  s.sound(pass, 'chime', { level: .5 })
  s.shot(0, { from: [-1.7, 1.05, -6.6], to: [-1.5, 1.0, -6.25], at: [.12, .74, -3.9], lens: 36 })
  s.shot(s.start(0) + .95, { from: [-.62, .74, -4.86], to: [-.56, .73, -4.82], at: [.3, .52, -4.32], lens: 40, focus: 'Rusty' })
  s.shot(s.end(0) - .15, { from: [.3, .84, -6.35], to: [.27, .84, -6.15], at: [.06, .72, -4.0], lens: 38 })
  s.shot(pass + .4, { from: [.42, 1.04, -5.2], to: [.32, 1.04, -5.02], at: [-.27, 1.02, -3.9], lens: 40, focus: 'Oskar' })
  s.shot(last, { from: [.12, .82, -6.55], to: [.1, .8, -6.3], at: [.04, .7, -4.05], lens: 38 })
}