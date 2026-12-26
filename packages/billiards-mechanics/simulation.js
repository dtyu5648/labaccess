// 계산 좌표는 m, s. 화면의 x는 실험 x, 화면의 -z는 실험 y.
const PUCK_D = 0.06;
const TABLE_CENTER_X = 0.27;
const TABLE_CENTER_Y = 0.195;
const BARE_MASS = 0.050;
const SEALED_MASS = 0.060;
const WALL_RESTITUTION = 0.8;
const RING_MASS = { ring7a: 0.007, ring7b: 0.007, ring10a: 0.010,
  ring10b: 0.010, ring15a: 0.015, ring15b: 0.015 };

const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const scale = (a, n) => [a[0] * n, a[1] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const reflectNormal = (incidentNormal, e) => -e * incidentNormal;

function puckCollision(mode, speed, offset, e, m1, m2) {
  const normal = [Math.sqrt(1 - offset * offset), offset];
  const contact1 = scale(normal, -PUCK_D / 2);
  const contact2 = scale(normal, PUCK_D / 2);
  const u1 = [speed, 0];
  const u2 = [mode === 'stationary' ? 0 : -speed / 2, 0];
  const approach = dot(add(u1, scale(u2, -1)), normal);
  const impulse = (1 + e) * approach / (1 / m1 + 1 / m2);
  const v1 = add(u1, scale(normal, -impulse / m1));
  const v2 = add(u2, scale(normal, impulse / m2));
  return { contact1, contact2, u1, u2, v1, v2, before: 0.16 / speed };
}

function wallCollision(speed, angle) {
  const radians = angle * Math.PI / 180;
  const u1 = [speed * Math.cos(radians), speed * Math.sin(radians)];
  const v1 = [reflectNormal(u1[0], WALL_RESTITUTION), u1[1]];
  return { contact1: [TABLE_CENTER_X, 0], contact2: null,
    u1, u2: null, v1, v2: null, before: 0.16 / speed };
}

function axisExit(position, velocity, limit) {
  if (velocity > 0) return (limit - position) / velocity;
  if (velocity < 0) return (-limit - position) / velocity;
  return Infinity;
}

function nextBoundary(position, velocity) {
  return Math.min(axisExit(position[0], velocity[0], TABLE_CENTER_X),
    axisExit(position[1], velocity[1], TABLE_CENTER_Y));
}

function roundPosition(value) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

LabAccess.define({
  compute({ state = {}, t = 0, placements = {} }) {
    const { mode = 'equal', speed1: speed = 0.45, offset = 0.5, wallAngle = 30, diskE = 1 } = state;
    const solo = mode === 'wall';
    const sealed = mode === 'unknown';
    const equal = mode === 'equal' || mode === 'stationary';
    const m1 = BARE_MASS + (RING_MASS[placements.load1] || 0);
    const m2 = sealed ? SEALED_MASS : BARE_MASS + (RING_MASS[placements.load2] || 0);
    const matched = Math.abs(m1 - m2) < 1e-9;
    const ringsReady = equal ? matched : mode === 'unequal' ? !matched : !sealed || !placements.load2;
    const hoseReady = placements.airPort === 'airHose';
    const airReady = hoseReady && state.blower === true;
    const paused = state.playing !== true;
    const canRun = airReady && ringsReady && speed >= 0.1;
    // 실험 준비 중에는 초기 배치만 표시하고 시계는 움직이지 않는다.
    const previewSpeed = Math.max(speed || 0, 0.1);
    const model = solo ? wallCollision(previewSpeed, wallAngle) : puckCollision(
      mode, previewSpeed, offset, mode === 'stationary' ? 1 : diskE, m1, m2);
    const boundary1 = nextBoundary(model.contact1, model.v1);
    const boundary2 = solo ? Infinity : nextBoundary(model.contact2, model.v2);
    const end = model.before + Math.min(0.22 / previewSpeed, 0.98 * Math.min(boundary1, boundary2));
    const elapsed = !paused && canRun ? Math.min(Math.max(t, 0), end) : 0;
    const timeFromImpact = elapsed - model.before;
    const hasHit = elapsed >= model.before;
    const finished = elapsed >= end;
    const p1 = add(model.contact1, scale(hasHit ? model.v1 : model.u1, timeFromImpact));
    const p2 = solo ? null : add(model.contact2, scale(hasHit ? model.v2 : model.u2, timeFromImpact));
    const revealed = state.weigh === true && (!sealed || finished);

    return {
      outputs: {
        elapsed, impactTime: canRun ? model.before : null,
        pos1X: roundPosition(p1[0]), pos1Y: roundPosition(p1[1]),
        pos2X: p2 ? roundPosition(p2[0]) : null, pos2Y: p2 ? roundPosition(p2[1]) : null,
        hoseReady, airReady, ringsReady, canRun, hasHit, finished, revealed,
      },
      displays: {
        scaleReadout: {
          kind: 'text', on: state.weigh === true,
          lines: revealed ? [
            '원판 1   ' + (m1 * 1000).toFixed(0) + ' g',
            solo ? '철선 충돌' : '원판 2   ' + (m2 * 1000).toFixed(0) + ' g',
          ] : [sealed ? '충돌 뒤 질량 확인' : '질량 확인 대기'],
        },
        timerReadout: { kind: 'digits', on: true, value: elapsed.toFixed(3), unit: 's',
          footer: [finished ? '촬영 구간 종료' : hasHit ? '충돌 후' : '충돌 전'] },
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
