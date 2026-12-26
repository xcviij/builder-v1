function direct(k, s) {
  const R = s.actors.Rusty, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), found = 1.05, blow = s.end(0) + .1, home = [.13, .075, .55]
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const lying = make(), inHand = make(), blown = make(); blown.rotation.y = Math.PI; const atLips = k.group_(blown); s.put(lying, ...home, -50); lying.rotation.z = .5; s.show(lying, 0, found); s.show(inHand, found, blow - .1); s.show(atLips, blow - .1, blow + .6); const after = make(); s.show(after, blow + .6, s.T + 1)
  R.place(.05, .3, 28).feel(0, 'curious').do(found - .85, 'pickup', { hand: 'R', at: home, for: 1.5 }).hold(found, inHand, { by: 'R', raise: .95, upright: true, offset: [-.012, .03, .02] }).look(0, home)
  R.look(found + .5, inHand).feel(found + .6, 'happy').do(found + .75, 'tilt', { for: .7 })
  R.hold(blow - .1, atLips, { by: 'mouth', until: blow + .6, offset: [0, -.012, .034] }).do(blow - .4, 'blow', { hand: 'R', for: 1.1, ease: .22 }).hold(blow + .6, after, { by: 'R', raise: .95, upright: true, offset: [-.012, .03, .02] })
  R.feel(blow + .5, 'surprised').do(blow + .55, 'startle', { for: .6 }).turn(blow + .8, [-3, 1, -.35]).look(blow + .75, [-2.8, 1.35, -.9]).feel(blow + 1.2, 'curious').turn(s.start(1) + 1.85, 20).feel(s.start(1) + 1.85, 'determined').look(s.start(1) + 1.9, 'camera').do(s.start(1) + 2.6, 'nod')
  s.sound(found - .05, 'coin', { level: .5 }); s.sound(blow + .02, 'whistle', { level: .8, for: .6, at: 'Rusty' }); s.sound(s.start(1) + .8, 'wings', { level: .35, at: [0, 1.6, -5] })
  s.effect(blow, 'sparks', { from: atLips, for: .5, size: .5, amount: .5, color: '#ffe39a' })
  s.shot(0, { from: [.62, .36, 1.75], to: [.56, .32, 1.55], at: [.1, .34, .35], lens: 44 })
  s.shot(found + .4, { from: [.78, .66, 1.12], to: [.72, .65, 1.02], at: [.05, .53, .34], lens: 34, focus: 'Rusty' })
  s.shot(blow + .85, { from: [-.9, .62, 1.75], to: [-.88, .63, 1.68], at: [.12, .86, -1.2], lens: 36, focus: 'Rusty' })
  s.shot(s.start(1) + 1.85, { on: ['Rusty'], size: 'medium', angle: 12, height: 'eye', move: 'push_in', amount: .4 })
}
