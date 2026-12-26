function direct(k, s) {
  const O = s.actors.Oskar, R = s.actors.Rusty, T = k.THREE, brass = k.mat('#ffc94a', 'rubber'), rim = k.mat('#e09a2c', 'rubber'), dark = k.mat('#5a3a1a', 'plain'), cord = k.mat('#c23a2c', 'cloth'), come = 1.5, cut3 = come + 1.8, cut4 = s.at(.655), cut5 = s.at(.82)
  // a little brass whistle: a round body with raised rims, a flat mouthpiece, a dark slot on top, a ring and a red cord
  const make = () => k.group_(k.cylinder(.03, .03, .028, brass, { rot: [0, 0, 90] }), ...[-1, 1].map(e => k.cylinder(.033, .033, .006, rim, { at: [e * .014, 0, 0], rot: [0, 0, 90] })), k.box([.025, .018, .056], brass, { at: [0, .019, .036], round: .007 }), k.box([.02, .005, .012], dark, { at: [0, .03, .014] }), k.mesh(new k.THREE.TorusGeometry(.012, .0035, 8, 20), rim, { at: [0, .002, -.043], rot: [0, 90, 0] }), k.tube([[0, .002, -.053], [-.03, -.04, -.066], [.01, -.09, -.06], [-.015, -.15, -.066], [.01, -.19, -.06]], .0045, cord))
  const hands = [.2, .5, -4.68], whistle = make(), blown = make(); blown.rotation.y = Math.PI; const atLips = k.group_(blown)
  O.place(-.38, -4.3, 172).feel(0, 'neutral').hold(0, atLips, { by: 'mouth', until: come + .35, offset: [0, -.012, .056] }).do(0, 'blow', { hand: 'L', for: come + .4, ease: .2 }).hold(come + .35, whistle, { by: 'L', raise: .55, upright: true, offset: [0, .02, .02] }).look(0, [-1, 2.2, -12]).feel(come + .5, 'joy').do(come + 1, 'wave', { hand: 'R', for: 2 }).look(cut3, [.6, 2.6, -6.4])
  O.turn(cut4 - .5, 150).do(cut4 - .55, 'kneel', { for: 9, ease: .5 }).look(cut4 - .3, [.18, .72, -5.1]).feel(cut4 - .2, 'joy').pose(cut4 + .2, { chest: [6, 6, -5], head: [2, 4, -6] }, { ease: .5, for: 9 }).do(cut4 + .3, 'reach', { hand: 'R', at: hands, for: 9 }).do(cut4 + .6, 'laugh', { for: cut5 - cut4 - .7 })
  R.place(.5, -4.42, 180).feel(0, 'curious').look(0, 'Oskar').look(come + .2, [0, 2.6, -8]).feel(come + .3, 'surprised').feel(come + 1, 'joy').look(cut3, [.2, 2.4, -7]).do(cut3 - .1, 'cheer', { for: 1.75 }).do(cut3 + .05, 'jump', { for: .75, high: 1.7 }).do(cut3 + .85, 'jump', { for: .75, high: 1.7 })
  R.turn(cut4 - .2, -162).look(cut4 - .1, [-.12, 1.0, -5.3]).feel(cut4, 'joy').do(cut4 + .45, 'reach', { hand: 'L', at: hands, for: 9 }).pose(cut4 + .4, { chest: [4, 0, -7], head: [0, 0, -7] }, { ease: .4, for: 9 })
  s.show(atLips, 0, come + .35); s.show(whistle, come + .35, s.T + 1)
  s.sound(.45, 'whistle', { level: 1, for: 1.1, at: 'Oskar' })
  // Fifteen gulls answer the call: they come in low over the water, three pass close, then all of them circle above the quay.
  const white = k.mat('#ffffff', 'feather'), grey = k.mat('#c3ced6', 'feather'), tip = k.mat('#3a3f46', 'feather'), beak = k.mat('#f0a63a', 'plain')
  for (let i = 0; i < 12; i++) {
    const g = k.group_(k.ball([.085, .08, .2], white), k.ball(.07, white, { at: [0, .05, .19] }), k.ball([.016, .014, .045], beak, { at: [0, .04, .275] }), k.box([.09, .012, .14], white, { at: [0, .01, -.23], round: 0 })), wings = []
    for (const q of [-1, 1]) { g.add(k.ball(.009, tip, { at: [q * .052, .075, .23] })); const a = k.group_(k.ball([.17, .014, .085], grey, { at: [q * .17, 0, 0] })), b = k.group_(k.ball([.18, .011, .062], grey, { at: [q * .15, 0, -.015] }), k.ball([.05, .012, .04], tip, { at: [q * .3, 0, -.03] })); b.position.set(q * .32, 0, 0); a.add(b); a.position.set(q * .05, .03, .02); g.add(a); wings.push([a, b, q]) }
    // over the sea each bird has its own lane, so none hangs under another; over the roofs they circle in three rings
    const ring = i % 3, ph = Math.floor(i / 3) * 6.283 / 4 + ring * .52, wide = [2.4, 3.4, 4.4][ring], lane = [(i - 5.5) * .66 - .95, 2.35 + [0, 1.05, .5, 1.5][i % 4], -7.1 - (i % 2) * .4], from = [(i - 5.5) * 1.9, 2.1 + (i * 5 % 12) * .16, -44]
    s.put(g, 0, 3, -30)
    s.update(t => {
      const land = t >= cut3
      const at = u => { if (land) { const a = ph + u * .4; return new T.Vector3(.2 + Math.sin(a) * wide * 1.15, 3.6 + ring * .62 + .12 * Math.sin(u * 1.3 + i), 1.2 + Math.cos(a) * wide * .45) } const near = k.clamp((u - come + .35) / (cut3 - come + .3)), w = 1 - (1 - near) ** 2.3; return new T.Vector3(...lane.map((v, q) => from[q] + (v - from[q]) * w)).add(new T.Vector3(.12 * Math.sin(u + i), .07 * Math.sin(u * 1.9 + i * 2), 0)) }
      const p = at(t), d = at(t + .05).sub(p); g.position.copy(p); g.rotation.set(k.clamp(-d.y * 1.2, -.3, .3), Math.atan2(d.x, d.z) + (land ? 0 : .5 * Math.sin(i * 2.4)), 0, 'YXZ'); g.visible = t > come - .4
      const f = Math.sin(t * 9 + i * 1.7) * (.35 + .3 * k.smooth(-.3, .5, Math.sin(t * .9 + i))) + .12; for (const [a, b, q] of wings) { a.rotation.z = q * f; b.rotation.z = -q * (f * .75 + .1) }
    })
  }
  s.sound(come, 'wings', { level: .7, for: 2.2, at: [0, 2.5, -7] }); s.sound(come + 2.2, 'wings', { level: .45, for: 2, at: [2, 3, -6] })
  O.look(cut5 - .3, [.5, .82, -4.56]).turn(cut5 - .3, 142).pose(cut5 - .3, { chest: [-8, 0, 0], head: [-4, 0, -7] }, { ease: .3, for: 9 }); R.turn(cut5 - .3, -142).look(cut5 - .3, [-.2, 1.3, -4.75]).pose(cut5 - .3, { head: [-4, 0, 7] }, { ease: .3, for: 9 })
  s.shot(0, { from: [.62, 1.2, -5.28], to: [.5, 1.21, -5.12], at: [-.42, 1.2, -4.5], lens: 34, focus: 'Oskar' })
  s.effect(.55, 'steam', { from: atLips, for: .8, size: .22, amount: .5 })
  s.shot(come - .1, { from: [1.5, 1.25, -1.2], to: [1.25, 1.35, -1.55], at: [-.45, 1.7, -7], lens: 48 })
  s.shot(cut3, { from: [.5, 1.02, -7.5], to: [.46, 1.02, -7.35], at: [.06, 1.06, -4.4], lens: 43, focus: 'Rusty' })
  s.shot(cut4, { from: [.2, .82, -6.2], to: [.14, .82, -6.05], at: [.06, .9, -4.35], lens: 45 })
  s.shot(cut5, { from: [.14, .72, -5.9], to: [.14, .76, -6.15], at: [.1, .88, -4.36], lens: 41 })
}
