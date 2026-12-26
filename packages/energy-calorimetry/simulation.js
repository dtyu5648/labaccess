// 단위는 kg, s, °C, W, J. 열량계에 포함한 것은 용기와 탐침의 유효 열용량이다.
const physics = Object.freeze({
  room: 20,
  vessel: 160,
  water: 4182,
  sample: 900,
  resistance: 6.8,
  resistanceSlope: 0.002,
  sealed: 0.50,
  open: 1.75,
});
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const numeric = (value, fallback) => Number.isFinite(value) ? value : fallback;
const rounded = (value, digits) => Number(value.toFixed(digits));

function connected(wires, source, destination) {
  const reached = new Set([source]);
  // 이 장면의 단자는 8개다. 한 차례 순회할 때 경로를 적어도 한 단자씩 확장한다.
  for (let pass = 0; pass < 8; pass += 1) {
    for (const [a, b] of wires) {
      if (reached.has(a)) reached.add(b);
      if (reached.has(b)) reached.add(a);
    }
  }
  return reached.has(destination);
}

function circuit(wires) {
  const fromPositive = (id) => connected(wires, 'psu.plus', id);
  const fromNegative = (id) => connected(wires, 'psu.minus', id);
  const short = fromPositive('psu.minus');
  const heater = !short && (
    (fromPositive('cal.plus') && fromNegative('cal.minus')) ||
    (fromPositive('cal.minus') && fromNegative('cal.plus'))
  );
  const stirPowered = (
    (connected(wires, 'aux.plus', 'cal.stirPlus') && connected(wires, 'aux.minus', 'cal.stirMinus')) ||
    (connected(wires, 'aux.minus', 'cal.stirPlus') && connected(wires, 'aux.plus', 'cal.stirMinus'))
  );
  return { short, heater, stirPowered };
}

function electrical(s, link, temperature, room = physics.room) {
  const limitV = clamp(numeric(s.voltLimit, 14), 0, 30);
  const limitI = clamp(numeric(s.ampLimit, 2), 0, 5);
  if (!s.power || limitV === 0) return { v: 0, i: 0, power: 0, mode: '대기' };
  const path = link.short || link.heater;
  if (!path) return { v: limitV, i: 0, power: 0, mode: '개방' };
  const r = link.short ? 0.20 : physics.resistance * (1 + physics.resistanceSlope * (temperature - room));
  // 전압 설정 모드에서도 전류 제한은 동작한다. CC 목표는 전압 여유가 있을 때 달성된다.
  const i = Math.min(limitI, limitV / r);
  const v = i * r;
  return {
    i,
    v,
    power: link.heater ? v * i : 0,
    mode: s.cc && limitI * r <= limitV ? '정전류' : (limitI * r < limitV ? '전류 제한' : '정전압'),
  };
}

const waterCapacity = (mass, cw, vessel) => vessel + mass * cw;
const addedCapacity = (mass, c) => mass * c;
const decay = (timePerCapacity, conductance) => Math.exp(-timePerCapacity * conductance);

function thermal(seconds, start, capacity, loss, s, link, room = physics.room) {
  if (!link.heater || !s.power || s.voltLimit === 0 || s.ampLimit === 0) {
    const temp = room + (start - room) * decay(seconds / capacity, loss);
    return { temp, energy: 0 };
  }
  // 같은 입력과 시간이면 상태 이력 없이 같은 결과를 돌려준다.
  const steps = Math.max(1, Math.ceil(seconds / 5));
  const dt = seconds / steps;
  let temp = start;
  let energy = 0;
  const slope = (temperature, power) => (power - loss * (temperature - room)) / capacity;
  for (let step = 0; step < steps; step += 1) {
    const p1 = electrical(s, link, temp, room).power;
    const k1 = slope(temp, p1);
    const t2 = temp + dt * k1 / 2;
    const p2 = electrical(s, link, t2, room).power;
    const k2 = slope(t2, p2);
    const t3 = temp + dt * k2 / 2;
    const p3 = electrical(s, link, t3, room).power;
    const k3 = slope(t3, p3);
    const t4 = temp + dt * k3;
    const p4 = electrical(s, link, t4, room).power;
    const k4 = slope(t4, p4);
    temp += dt * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
    energy += dt * (p1 + 2 * p2 + 2 * p3 + p4) / 6;
  }
  return { temp, energy };
}

const screen = (value, unit, digits, footer = []) => ({
  kind: 'digits',
  on: true,
  value: value === null ? '––' : value.toFixed(digits),
  unit,
  footer,
});

LabAccess.define({
  compute({ state: s, t, wires = [], placements = {} }) {
    const link = circuit(wires);
    const cooling = s.phase === 'cool';
    const dose = clamp(numeric(s.dose, 0), 0, 250);
    const volume = (placements.pourA === 'waterA' ? 250 : 0)
      + (placements.pourB === 'waterB' ? 250 : 0)
      + (placements.pourExtra === 'waterExtra' ? dose : 0);
    const hasWater = volume >= 400;
    const hasSample = placements.sampleWell === 'sample';
    const sealed = placements.lidSeat === 'lid';
    const probe = placements.probeSeat === 'probe' && s.meterOn;
    const pulse = clamp(numeric(s.stirPulse, 0), 0, 15);
    const mixing = link.stirPowered && pulse > 0;
    const elapsed = s.running ? clamp(numeric(t, 0) * 10, 0, 1500) : 0;
    const waiting = clamp(numeric(s.waitSec, 0), 0, 600);
    const ready = waiting >= (mixing ? 250 : 550);
    const initialBulk = cooling ? clamp(numeric(s.coolStart, 25), 5, 60)
      : physics.room - 0.12 * Math.exp(-waiting / (mixing ? 55 : 115));
    const initialOffset = cooling ? 0 : -1.08 * Math.exp(-waiting / (mixing ? 40 : 85));
    const loss = sealed ? physics.sealed : physics.open;
    const capacity = waterCapacity(volume / 1000, physics.water, physics.vessel)
      + addedCapacity(hasSample ? 0.050 : 0, physics.sample);

    const result = s.running && hasWater
      ? thermal(elapsed, initialBulk, capacity, loss, s, link)
      : { temp: initialBulk, energy: 0 };
    const electric = electrical(s, link, result.temp);
    const stratification = s.running && !mixing && electric.power > 0
      ? 0.18 * (1 - Math.exp(-elapsed / 90))
      : 0;
    const observation = result.temp + initialOffset * Math.exp(-elapsed / 100) + stratification;
    const reading = probe && hasWater ? rounded(observation, 2) : null;
    const reference = probe && hasWater ? rounded(initialBulk + initialOffset, 2) : null;
    const sampleMass = hasSample ? 50 : 0;
    const voltage = rounded(electric.v, 1);
    const current = rounded(electric.i, 2);
    const energy = rounded(result.energy, 0);
    const stirringNow = mixing && (s.running ? elapsed % 30 < pulse : true);
    const hasTargetWater = volume === 500 || volume === 550 || volume === 600;

    return {
      outputs: {
        elapsed: rounded(elapsed, 1), waterVolume: volume, sampleMass,
        thermometer: reading, initialReading: reference, ambientReading: physics.room,
        voltage, current, energy, cooledFor: cooling ? elapsed : 0,
        connectedHeater: link.heater, terminalsShort: link.short, stirSupply: link.stirPowered,
        warmedEnough: reading !== null && reference !== null && reading - reference >= 5,
        ready, hasTargetWater, constantCurrent: electric.mode === '정전류',
        pulseActive: stirringNow,
      },
      displays: {
        psuV: screen(s.power ? voltage : null, 'V', 1, [electric.mode]),
        psuI: screen(s.power ? current : null, 'A', 2),
        probeMeter: screen(reading, '°C', 2, [probe ? '물 온도' : '탐침 확인']),
        baseMeter: screen(reference, '°C', 2, ['이 회차의 시작 온도']),
        roomMeter: screen(physics.room, '°C', 2, ['실내']),
        stopwatch: screen(elapsed, 's', 1, [s.hold ? '일시 정지' : '측정 시간']),
        energyMeter: cooling
          ? screen(current, 'A', 2, ['냉각 중 회로 전류'])
          : screen(energy, 'J', 0, ['열선에 공급된 누적 전기에너지']),
        waterMeter: screen(volume, 'mL', 0, ['열량계 속 물']),
        doseMeter: screen(dose, 'mL', 0, ['메스실린더 눈금']),
        waitMeter: screen(waiting, 's', 0, ['가열 전 평형 대기']),
        coolMeter: screen(cooling ? numeric(s.coolStart, 25) : null, '°C', 2, ['냉각 시작 온도']),
        stirMeter: screen(pulse, 's', 0, [link.stirPowered ? '교반 1회 길이' : '교반 전원 연결']),
        sampleMeter: screen(sampleMass, 'g', 0, ['담근 추']),
      },
      motion: {
        doseLevel: dose > 0 ? dose / 250 * 21 : -4,
        waterLine: hasWater ? volume / 1000 * 9.35 : -2,
        stirRotation: stirringNow ? (elapsed * 480) % 360 : 0,
      },
      messages: [],
    };
  },

  predict(x, p, run) {
    const id = typeof run === 'string' ? run : run?.id;
    if (id === 'cool') return decay(x, p.lossK);
    if (id === 'sampleHeat') return addedCapacity(x, p.sampleC);
    return waterCapacity(x, p.waterC, p.calC);
  },

  derive(p, run) {
    const id = typeof run === 'string' ? run : run?.id;
    return id === 'cool' ? { lossAt5: 5 * p.lossK } : {};
  },

  explore({ id, values: v }) {
    const cooling = id === 'coolConditions';
    const withSample = id === 'sampleConditions';
    const volume = clamp(numeric(v.volume, withSample || id === 'lossConditions' ? 600 : 500), 350, 750);
    const room = clamp(numeric(v.room, physics.room), 10, 40);
    const start = clamp(numeric(v.start, cooling ? 25 : room), 10, cooling ? 70 : 55);
    const loss = clamp(numeric(v.loss, physics.sealed), 0, 3);
    const time = clamp(numeric(v.seconds, 300), 0, 600);
    const mass = withSample ? clamp(numeric(v.mass, 50), 0, 200) / 1000 : 0;
    const specificHeat = clamp(numeric(v.specificHeat, physics.sample), 100, 2500);
    const capacity = waterCapacity(volume / 1000, physics.water, physics.vessel)
      + addedCapacity(mass, specificHeat);
    const state = {
      power: !cooling,
      cc: true,
      voltLimit: clamp(numeric(v.voltage, 14), 0, 25),
      ampLimit: clamp(numeric(v.current, 2), 0, 3),
    };
    const link = { heater: !cooling };
    const at = (elapsed) => thermal(elapsed, start, capacity, loss, state, link, room);
    const end = at(time);
    const results = cooling
      ? { temperature: end.temp, lossRate: loss * (end.temp - room) }
      : { temperature: end.temp, energy: end.energy };
    return {
      results,
      curve: Array.from({ length: 61 }, (_, i) => ({ x: 10 * i, y: at(10 * i).temp })),
      note: cooling && start < room ? '물이 실내보다 차가워 실내에서 물로 열이 들어갑니다.' : '',
    };
  },
});
