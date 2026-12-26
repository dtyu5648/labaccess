// 계산 좌표는 m, s. 화면의 x는 실험 x, 화면의 -z는 실험 y.
const PUCK_DIAMETER = 0.06;
const PUCK1_START = [-0.16, 0];
const PUCK2_START = [0.12, 0];
const CENTER_LIMITS = [0.27, 0.195];
const STOP_GAP = 0.0001;
const TIME_EPSILON = 1e-10;
const BARE_MASS = 0.050;
const SEALED_MASS = 0.060;
const WALL_RESTITUTION = 0.8;
const RING_MASS = { ring7a: 0.007, ring7b: 0.007, ring10a: 0.010,
  ring10b: 0.010, ring15a: 0.015, ring15b: 0.015 };

const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1]];
const scale = (a, n) => [a[0] * n, a[1] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const magnitude = (a) => Math.hypot(a[0], a[1]);
const advance = (position, v, seconds) => add(position, scale(v, seconds));
const roundPosition = (value) => Math.abs(value) < 1e-12 ? 0 : value;
const reflectNormal = (incidentNormal, e) => -e * incidentNormal;

function launchVelocity(speed, degrees) {
  const radians = degrees * Math.PI / 180;
  return [roundPosition(speed * Math.cos(radians)), roundPosition(speed * Math.sin(radians))];
}

function timeToEdge(position, velocity, limit) {
  if (velocity === 0) return Infinity;
  const edge = Math.sign(velocity) * limit;
  return Math.max(0, (edge - position) / velocity);
}

function firstWall(position, velocity) {
  const tx = timeToEdge(position[0], velocity[0], CENTER_LIMITS[0]);
  const ty = timeToEdge(position[1], velocity[1], CENTER_LIMITS[1]);
  const time = Math.min(tx, ty);
  if (!Number.isFinite(time)) return { time, safeTime: time, x: false, y: false };

  const x = Math.abs(time - tx) <= TIME_EPSILON;
  const y = Math.abs(time - ty) <= TIME_EPSILON;
  const safeX = x ? tx - STOP_GAP / Math.abs(velocity[0]) : Infinity;
  const safeY = y ? ty - STOP_GAP / Math.abs(velocity[1]) : Infinity;
  return { time, safeTime: Math.max(0, Math.min(safeX, safeY)), x, y };
}

function firstDiskContact(u1, u2, wall1, wall2, e, m1, m2) {
  const r = subtract(PUCK2_START, PUCK1_START);
  const w = subtract(u2, u1);
  const a = dot(w, w);
  const b = dot(r, w);
  const c = dot(r, r) - PUCK_DIAMETER ** 2;
  if (a === 0 || b >= 0) return null;

  const discriminant = b * b - a * c;
  if (discriminant < 0) return null;
  // 이차식의 이른 근을 유리화하여 거의 정면인 경우에도 뺄셈 오차를 줄인다.
  const time = c / (-b + Math.sqrt(discriminant));
  if (time >= Math.min(wall1.time, wall2.time) - TIME_EPSILON) return null;

  const contact1 = advance(PUCK1_START, u1, time);
  const contact2 = advance(PUCK2_START, u2, time);
  const centers = subtract(contact2, contact1);
  const normal = scale(centers, 1 / magnitude(centers));
  const approach = Math.max(0, dot(subtract(u1, u2), normal));
  const impulse = (1 + e) * approach / (1 / m1 + 1 / m2);
  const v1 = subtract(u1, scale(normal, impulse / m1));
  const v2 = add(u2, scale(normal, impulse / m2));
  return { time, contact1, contact2, v1, v2 };
}

function wallContact(u1, wall) {
  const point = advance(PUCK1_START, u1, wall.time);
  const contact1 = [
    wall.x ? Math.sign(u1[0]) * CENTER_LIMITS[0] : point[0],
    wall.y ? Math.sign(u1[1]) * CENTER_LIMITS[1] : point[1],
  ];
  const v1 = [
    wall.x ? reflectNormal(u1[0], WALL_RESTITUTION) : u1[0],
    wall.y ? reflectNormal(u1[1], WALL_RESTITUTION) : u1[1],
  ];
  return { time: wall.time, contact1, contact2: null, v1, v2: null,
    rightWallOnly: wall.x && !wall.y && u1[0] > 0 };
}

function trajectory(u1, u2, solo, e, m1, m2, captureSeconds) {
  const wall1 = firstWall(PUCK1_START, u1);
  const wall2 = solo ? null : firstWall(PUCK2_START, u2);
  const impact = solo ? wallContact(u1, wall1) : firstDiskContact(u1, u2, wall1, wall2, e, m1, m2);
  if (!impact) return { impact, end: Math.min(wall1.safeTime, wall2.safeTime) };

  const after1 = firstWall(impact.contact1, impact.v1).safeTime;
  const after2 = solo ? Infinity : firstWall(impact.contact2, impact.v2).safeTime;
  return { impact, end: impact.time + Math.min(captureSeconds, after1, after2) };
}

LabAccess.define({
  compute({ state = {}, t = 0, placements = {} }) {
    const { mode = 'equal', speed1 = 0, angle1 = 0, speed2 = 0, angle2 = 180, diskE = 1 } = state;
    const solo = mode === 'wall';
    const sealed = mode === 'unknown';
    const stationary = mode === 'stationary';
    const equal = mode === 'equal' || stationary;
    const m1 = BARE_MASS + (RING_MASS[placements.load1] || 0);
    const m2 = sealed ? SEALED_MASS : BARE_MASS + (RING_MASS[placements.load2] || 0);
    const matched = Math.abs(m1 - m2) < 1e-9;
    const ringsReady = equal ? matched : mode === 'unequal' ? !matched : !sealed || !placements.load2;
    const hoseReady = placements.airPort === 'airHose';
    const airReady = hoseReady && state.blower === true;
    const canRun = airReady && ringsReady && speed1 >= 0.1;

    let p1 = PUCK1_START;
    let p2 = solo ? null : PUCK2_START;
    let elapsed = 0;
    let impactTime = null;
    let hasHit = false;
    let finished = false;
    let missed = false;
    let wrongWall = false;
    let scatterUnavailable = false;
    let weakMassTransfer = false;
    if (state.playing === true && canRun) {
      const u1 = launchVelocity(speed1, angle1);
      const u2 = stationary || solo ? [0, 0] : launchVelocity(speed2, angle2);
      const { impact, end } = trajectory(u1, u2, solo, stationary ? 1 : diskE, m1, m2, 0.22 / speed1);
      elapsed = Math.min(Math.max(t, 0), end);
      impactTime = impact ? impact.time : null;
      hasHit = impact !== null && elapsed >= impact.time;
      finished = elapsed >= end;
      missed = finished && !impact;
      if (hasHit) {
        const timeAfter = elapsed - impact.time;
        p1 = advance(impact.contact1, impact.v1, timeAfter);
        p2 = solo ? null : advance(impact.contact2, impact.v2, timeAfter);
        wrongWall = solo && !impact.rightWallOnly;
        scatterUnavailable = stationary && Math.min(magnitude(impact.v1), magnitude(impact.v2)) < 1e-9;
        if (sealed) {
          const change = subtract(impact.v2, u2);
          weakMassTransfer = Math.min(Math.abs(change[0]), Math.abs(change[1])) < 0.02;
        }
      } else {
        p1 = advance(PUCK1_START, u1, elapsed);
        p2 = solo ? null : advance(PUCK2_START, u2, elapsed);
      }
    }
    const revealed = state.weigh === true && (!sealed || (finished && hasHit));

    return {
      outputs: {
        elapsed, impactTime,
        pos1X: roundPosition(p1[0]), pos1Y: roundPosition(p1[1]),
        pos2X: p2 ? roundPosition(p2[0]) : null, pos2Y: p2 ? roundPosition(p2[1]) : null,
        hoseReady, airReady, ringsReady, canRun, hasHit, finished, revealed,
        missed, wrongWall, scatterUnavailable, weakMassTransfer,
      },
      displays: {
        scaleReadout: {
          kind: 'text', on: state.weigh === true,
          lines: revealed ? [
            '원판 1   ' + (m1 * 1000).toFixed(0) + ' g',
            solo ? '철선 충돌' : '원판 2   ' + (m2 * 1000).toFixed(0) + ' g',
          ] : [sealed ? '충돌 뒤 질량 확인' : '질량 확인 대기'],
        },
        timerReadout: {
          kind: 'digits', on: true, value: elapsed.toFixed(3), unit: 's',
          footer: [missed ? '원판 충돌 없이 종료' : finished ? '촬영 구간 종료' : hasHit ? '충돌 후' : '충돌 전'],
        },
      },
      motion: {
        puck1X: p1[0] * 100, puck1Z: -p1[1] * 100,
        puck2X: p2 ? p2[0] * 100 : -35, puck2Z: p2 ? -p2[1] * 100 : -19,
      },
      messages: [],
    };
  },
  predict: (incomingX, parameters) => reflectNormal(incomingX, parameters.eWall),
});
