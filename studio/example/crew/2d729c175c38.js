function direct(k, s) {
  const R = s.actors.Rusty, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), found = .95, blow = s.end(0) + .3, home = [.16, .05, .62]
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const lying = make(), inHand = make(); s.put(lying, ...home, -50); s.show(lying, 0, found); s.show(inHand, found, s.T + 1)
  R.place(.05, .3, 28).feel(0, 'curious').do(found - .4, 'bow', { for: .68 }).hold(found, inHand, { by: 'R', raise: .82, upright: true, offset: [-.012, .03, .02] }).look(0, home)
  R.look(found + .4, inHand).feel(found + .3, 'surprised').feel(found + 1.25, 'curious').do(blow - .7, 'tilt', { for: .7 })
  R.feel(blow, 'surprised').turn(blow + .5, [-2.4, 1.2, -3]).look(blow + .5, [-1.9, 1.3, -3]).feel(blow + 1.1, 'curious').turn(s.start(1) + 1.85, 20).feel(s.start(1) + 1.85, 'determined').look(s.start(1) + 1.9, 'camera').do(s.start(1) + 2.6, 'nod')
  s.sound(found - .05, 'coin', { level: .5 }); s.sound(blow, 'whistle', { level: .8, for: .7, at: inHand }); s.sound(s.start(1) + .8, 'wings', { level: .35, at: [0, 1.6, -5] })
  s.effect(blow, 'sparks', { from: inHand, for: .5, size: .5, amount: .5, color: '#ffe39a' })
  s.shot(0, { from: [.62, .36, 1.75], to: [.56, .32, 1.55], at: [.1, .34, .35], lens: 44 })
  s.shot(found, { on: ['Rusty'], size: 'close', angle: 26, move: 'push_in', amount: .5 })
  s.shot(blow + .6, { from: [-.86, .54, 1.12], to: [-.85, .55, 1.08], at: [.52, .72, -1.2], lens: 27, focus: 'Rusty' })
  s.shot(s.start(1) + 1.85, { on: ['Rusty'], size: 'medium', angle: 12, height: 'eye', move: 'push_in' })
}