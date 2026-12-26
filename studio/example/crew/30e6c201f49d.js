function direct(k, s) {
  const R = s.actors.Rusty, brass = k.mat('#e0b04c', 'gold'), found = .55, blow = s.end(0) + .25
  const whistle = k.group_(k.cylinder(.012, .012, .11, brass, { at: [0, 0, .02], rot: [90, 0, 0] }), k.ball(.026, brass, { at: [0, -.012, .075] }), k.mesh(new k.THREE.TorusGeometry(.012, .003, 8, 18), brass, { at: [0, .004, -.045] }), k.tube([[0, .004, -.05], [-.03, -.05, -.06], [.01, -.11, -.05], [0, -.17, -.06]], .004, k.mat('#a8432f', 'cloth')))
  R.place(.05, .35, 18).feel(0, 'curious').do(0, 'pickup', { hand: 'R', for: 1.1 }).hold(found, whistle, { by: 'R', raise: .72 })
  R.look(0, [.1, .1, .8]).look(found + .3, whistle).feel(s.start(0) - .1, 'surprised').feel(s.start(0) + .9, 'curious').do(s.start(0) + 1.5, 'tilt')
  R.feel(blow, 'surprised').turn(blow + .35, [0, 1.4, -3]).look(blow + .35, [0, 1.4, -3]).turn(s.start(1) + 1.5, 25).feel(s.start(1) + 1.6, 'determined').look(s.start(1) + 1.6, 'camera').do(s.start(1) + 2, 'nod')
  s.sound(found - .1, 'coin', { level: .5 }); s.sound(blow, 'whistle', { level: .8, for: .7, at: whistle }); s.sound(s.start(1) + .9, 'wings', { level: .35, at: [0, 1.6, -5] })
  s.effect(blow, 'sparks', { from: whistle, for: .5, size: .5, amount: .5, color: '#ffe39a' })
  s.shot(0, { on: ['Rusty'], size: 'full', angle: 32, height: 'eye', move: 'push_in', amount: .6 })
  s.shot(s.start(0) + 1.1, { on: ['Rusty'], size: 'close', angle: 18, move: 'push_in', amount: .7 })
  s.shot(blow + .3, { from: [-.75, .95, 1.75], to: [-.55, 1.0, 1.45], at: [.05, 1.0, -1.2], lens: 44 })
  s.shot(s.start(1) + 1.4, { on: ['Rusty'], size: 'medium', angle: 12, height: 'low', move: 'push_in' })
}