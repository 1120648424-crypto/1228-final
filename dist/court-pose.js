export function sportPose(model, p, g) {
  const { arms, legs, torso } = model.userData.sportRig;

  const dur = {
    shot: g.ball?.flight?.from === p.slot ? (g.ball.flight.duration * 0.8) : .4,
    layup: .4,
    dunk: .36,
    block: .35,
    kick: .35,
    pass: .25,
    steal: .3,
    cross: .27,
    dive: .58,
    dash: .22,
    stepback: .28
  };

  const d = dur[p.pose] || 0;
  const t = d > 0 ? Math.max(0, Math.min(1, (g.time - p.until + d) / d)) : 0;
  const s = Math.sin(Math.PI * t);
  const sp = p.sprint ? 1 : 0;

  if (p.pose === 'stepback') {
    model.position.y += .15 * s;
    legs[0].knee.rotation.x = -.3 * s;
    legs[1].knee.rotation.x = -.3 * s;
    arms[0].shoulder.rotation.x = -.2 * s;
    arms[1].shoulder.rotation.x = -.2 * s;
  }

  if (p.pose === 'dash') {
    legs[0].knee.rotation.x = -.4 * sp;
    legs[1].knee.rotation.x = -.4 * sp;
    arms[0].shoulder.rotation.x = .3 * sp;
    arms[1].shoulder.rotation.x = .3 * sp;
  }

  if (p.pose === 'cross') {
    const c = p.dx > 0 ? 1 : -1;
    model.rotation.z = c * .25 * s;
    arms[0].shoulder.rotation.z = c * -.3 * s;
    arms[1].shoulder.rotation.z = c * .3 * s;
  }

  if (p.pose === 'steal' || p.pose === 'dive') {
    torso.rotation.x = -.4 * s;
    if (p.pose === 'dive') {
      const h = p.hand;
      model.rotation.z = (p.team===0?1:-1)*h*1.04*s;
      model.position.y += .22*s;
      arms[0].shoulder.rotation.x = -1.2 * s;
      arms[0].shoulder.rotation.z = h * .6 * s;
      arms[1].shoulder.rotation.x = -1.2 * s;
      arms[1].shoulder.rotation.z = -h * .6 * s;
    }
  }


  if (p.pose === 'shot' || p.pose === 'layup' || p.pose === 'dunk' || p.pose === 'block') {
    const h = p.hand;
    model.position.y = s * (p.pose === 'dunk' ? 1.24 : p.pose === 'layup' ? .63 : p.pose === 'shot' ? .42 : .57);
    if (p.pose === 'layup' || p.pose === 'dunk') {
      legs[0].hip.rotation.x = -.92 * s;
      legs[0].knee.rotation.x = 1.12 * s;
    }
    if (p.pose === 'block') {
      arms[h > 0 ? 1 : 0].shoulder.rotation.x = -2.2 * s;
    } else {
      const a = arms[p.hand > 0 ? 1 : 0];
      const b = arms[p.hand > 0 ? 0 : 1];
      if (p.pose === 'dunk') { a.shoulder.rotation.x = -3.0 * s; a.elbow.rotation.x = -.05; } else { a.shoulder.rotation.x = -2.4 * s; a.elbow.rotation.x = -.3 + .8 * (1 - s); }


      b.shoulder.rotation.x = -1.0 * s;
      b.elbow.rotation.x = -.5 + .4 * (1 - s);
    }
  }

  if (p.pose === 'pass') {
    const h = p.hand;
    const a = arms[h > 0 ? 1 : 0];
    a.shoulder.rotation.x = -1.4 * s;
    a.elbow.rotation.x = -.2 + .6 * (1 - s);
  }

  if (g.sport === 'basketball' && g.ball.owner === p.slot && p.pose === 'idle') {
    const b = (g.time * 3.5) % 1;
    const wb = 4 * b * (1 - b);
    const a = arms[p.hand > 0 ? 1 : 0];
    a.shoulder.rotation.x = -.3 - .6 * wb;
    a.elbow.rotation.x = -.2 - .5 * wb;
  }

  if (g.sport === 'football') {
    if (p.role === 'keeper' && p.pose !== 'kick' && p.pose !== 'dive') {
      arms[0].shoulder.rotation.z = .8;
      arms[1].shoulder.rotation.z = -.8;
      arms[0].elbow.rotation.x = -.4;
      arms[1].elbow.rotation.x = -.4;
    }
    if (p.pose === 'kick') {
      const r = legs[1];
      r.hip.rotation.x = -1.2 * s;
      r.knee.rotation.x = .6 * (1 - s);
    }
  }
}
