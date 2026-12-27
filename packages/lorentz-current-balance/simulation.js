const DEG = Math.PI / 180;
const MU0 = 4 * Math.PI * 1e-7;
const GRAVITY = 9.81;
const LOOP_TURNS = 6;
const NOMINAL = Object.freeze({
  radius: 0.0645, turns: 280, width: 0.022, arm: 0.110, lever: 0.135,
  mass: 0.065, thickness: 0.002, axleRadius: 0.0035,
});
const HORIZONTAL_MARK_MM = 25;
const TRAVEL_MM = 22;
const WIRED_PAIR = Object.freeze({
  coil: ['ps.p1plus', 'ps.p1com', 'hc.a', 'hc.b'],
  beam: ['ps.p2com', 'ps.p2minus', 'beam.a', 'beam.b'],
});

function geometryGain(g) {
  return LOOP_TURNS * g.width * g.arm * g.lever / (g.mass * (g.axleRadius + g.thickness / 2));
}

function fieldPerAmp(radius, turns) {
  return Math.pow(4 / 5, 1.5) * MU0 * turns / radius;
}

// The data fit, measuring scene and What-if Lab share this equilibrium law.
function riseMm(product, slope) {
  return product * slope;
}

function slopeFor(radius, turns, gain, theta0) {
  return 1000 * fieldPerAmp(radius, turns) * gain / (GRAVITY * Math.cos(theta0));
}

function idealRise(ihc, ib, radius, turns, gain, theta0 = 0) {
  return riseMm(ihc * ib, slopeFor(radius, turns, gain, theta0));
}

function link(a, b) {
  return [a, b].sort().join('|');
}

function circuit(wires) {
  const edges = new Set(wires.filter(edge => Array.isArray(edge) && edge.length === 2)
    .map(([a, b]) => link(a, b)));
  const allowed = new Set();
  for (const [high, low, a, b] of Object.values(WIRED_PAIR)) {
    for (const port of [high, low]) {
      for (const load of [a, b]) allowed.add(link(port, load));
    }
  }
  let invalid = [...edges].some(edge => !allowed.has(edge));
  const directions = { coil: 0, beam: 0 };
  for (const [channel, [high, low, a, b]] of Object.entries(WIRED_PAIR)) {
    const forward = edges.has(link(high, a)) && edges.has(link(low, b));
    const reverse = edges.has(link(high, b)) && edges.has(link(low, a));
    const count = [link(high, a), link(high, b), link(low, a), link(low, b)]
      .filter(edge => edges.has(edge)).length;
    // Two leads on one jack leave the load unpowered. A shared load contact shorts the output.
    const shorted = [a, b].some(load => edges.has(link(high, load)) && edges.has(link(low, load)));
    if (shorted || count > 2) invalid = true;
    directions[channel] = forward ? 1 : reverse ? -1 : 0;
  }
  return { ...directions, invalid };
}

function number(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function screen(on, value, unit, digits, footer) {
  return { kind: 'digits', on, value: value === null ? '—' : value.toFixed(digits), unit, footer };
}

function measurementDisplay(target, onPan) {
  switch (target) {
    case 'mass': return screen(true, onPan ? NOMINAL.mass * 1000 : null, 'g', 1, ['천칭 질량 M']);
    case 'width': return screen(true, NOMINAL.width * 1000, 'mm', 1, ['도선 폭 w']);
    case 'arm': return screen(true, NOMINAL.arm * 1000, 'mm', 1, ['축에서 도선 끝까지 d']);
    case 'lever': return screen(true, NOMINAL.lever * 1000, 'mm', 1, ['축에서 눈금자까지 L']);
    case 'thickness': return screen(true, NOMINAL.thickness * 1000, 'mm', 1, ['기판 두께 D']);
    case 'diameter': return screen(true, 2 * NOMINAL.axleRadius * 1000, 'mm', 1, ['축 지름 2r']);
    case 'radius': return screen(true, NOMINAL.radius * 1000, 'mm', 1, ['코일 반지름 R']);
    default: return screen(true, NOMINAL.turns, '회', 0, ['코일당 권수']);
  }
}

LabAccess.define({
  compute({ state = {}, wires = [], placements = {} } = {}) {
    const connected = circuit(wires);
    const mounted = placements['stand.slot'] === 'balance';
    const onPan = placements['mass.pan'] === 'balance';
    const powered = Boolean(state.power);
    const requested = powered && Boolean(state.output);
    const live = requested && !connected.invalid;
    const coilSetting = number(state.setCoil, 0, 0, 2.5);
    const beamSetting = number(state.setBeam, 0, 0, 2);
    const rawCoil = live ? coilSetting * connected.coil : 0;
    const rawBeam = live && mounted ? beamSetting * connected.beam : 0;
    const coilAmp = rawCoil || 0;
    const beamAmp = rawBeam || 0;
    const theta0 = number(state.trim, 2, -5, 5) * DEG;
    const zeroShift = NOMINAL.lever * 1000 * Math.tan(theta0);
    const gain = geometryGain(NOMINAL);
    const delta = idealRise(coilAmp, beamAmp, NOMINAL.radius, NOMINAL.turns, gain, theta0);
    const free = zeroShift + delta;
    const atStop = mounted && Math.abs(free) >= TRAVEL_MM;
    const shift = Math.max(-TRAVEL_MM, Math.min(TRAVEL_MM, free));
    const tilt = Math.atan(shift / (1000 * NOMINAL.lever)) / DEG;
    const light = mounted ? 50 + 2 * tilt : null;
    const status = requested && connected.invalid ? '배선 확인' : live ? '출력 켜짐' : '출력 꺼짐';
    const messages = [];
    if (requested && connected.invalid) {
      messages.push({ level: 'error', text: '출력을 끄고 중복 또는 교차 배선을 확인하세요. P1은 코일, P2는 천칭에 연결합니다.' });
    } else if (live && (!connected.coil || !connected.beam)) {
      messages.push({ level: 'info', text: '회로가 닫힌 채널만 통전됩니다. 양쪽 단자 연결을 확인하세요.' });
    }
    if (live && connected.beam && !mounted) {
      messages.push({ level: 'warn', text: '천칭의 축이 거치대에 없습니다. 출력을 끈 뒤 천칭을 장착하세요.' });
    }
    if (atStop) messages.push({ level: 'warn', text: '천칭이 스토퍼에 닿았습니다.' });

    return {
      outputs: {
        coilAmp, beamAmp,
        rulerPosition: mounted ? HORIZONTAL_MARK_MM + shift : null,
        light, ready: mounted, atStop, levelled: mounted && Math.abs(theta0) <= 0.1 * DEG,
        wiringOK: !connected.invalid && connected.coil !== 0 && connected.beam !== 0,
      },
      displays: {
        coilMeter: screen(powered, Math.abs(coilAmp), 'A', 2, ['P1 코일', status]),
        beamMeter: screen(powered, Math.abs(beamAmp), 'A', 2, ['P2 천칭', status]),
        setpoints: { kind: 'text', lines: ['전류 설정', `P1 ${coilSetting.toFixed(2)} A`, `P2 ${beamSetting.toFixed(2)} A`] },
        optic: screen(true, light, '상대값', 1, [mounted ? (atStop ? '스토퍼 접촉' : '자유 평형') : '천칭 미장착']),
        geometry: measurementDisplay(state.measureTarget || 'mass', onPan),
      },
      motion: {
        tilt: mounted ? tilt : 0,
        cursorY: mounted ? shift / 10 : -11,
        screwShift: mounted ? theta0 * 12 : 0,
      },
      messages,
    };
  },

  predict(product, parameters) {
    return riseMm(product, parameters.slope);
  },

  explore({ values }) {
    const { ihc, ib, radius, turns, gain } = values;
    const deltaMm = idealRise(ihc, ib, radius, turns, gain);
    const curve = Array.from({ length: 81 }, (_, i) => {
      const x = (i - 40) / 20;
      return { x, y: idealRise(ihc, x, radius, turns, gain) };
    });
    return {
      results: {
        deltaMm,
        fieldMt: 1000 * fieldPerAmp(radius, turns) * ihc,
        theorySlope: slopeFor(radius, turns, gain, 0),
      },
      curve,
      note: Math.abs(deltaMm) >= TRAVEL_MM
        ? '이 조건의 이상 평형점은 가상 스토퍼 범위(수평에서 ±22 mm) 밖입니다. 실제 장비는 가동 범위 안에서 비교하세요.'
        : '',
    };
  },
});
