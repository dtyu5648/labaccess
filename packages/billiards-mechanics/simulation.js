// 좌표는 m, 시간은 s. 화면의 -z가 실험의 +y이다.
const DRAG = 0.05;
const GRAVITY = 9.81;
const DIAMETER = 0.06;
const START1 = [-0.16, 0];
const START2 = [0.12, 0];
const LIMITS = [0.27, 0.195];
const WALL_E = 0.8;
const AFTER_SECONDS = 3;
const TIME_EPS = 1e-9;
const SPACE_EPS = 1e-9;
const STOP_LEAD = 0.0001;

const dot = (a, b) => a[0]*b[0] + a[1]*b[1];
const minus = (a, b) => [a[0]-b[0], a[1]-b[1]];
const length = (a) => Math.hypot(a[0], a[1]);

function velocityAtLaunch(speed, angle) {
  const radians = angle * Math.PI / 180;
  return [speed*Math.cos(radians), speed*Math.sin(radians)]
    .map(value => Math.abs(value) < 1e-12 ? 0 : value);
}

function travelTime(effectiveTime) {
  if (DRAG === 0) return effectiveTime;
  const z = DRAG * effectiveTime;
  return z >= 1 ? Infinity : -Math.log1p(-z) / DRAG;
}

function timeFactors(t, drag = DRAG) {
  if (drag === 0) return { decay: 1, f: t, g: t*t/2 };
  const z = drag*t;
  const f = -Math.expm1(-z)/drag;
  // t와 f가 가까울 때 뺄셈으로 정밀도가 손실되지 않게 한다.
  const g = Math.abs(z) < 0.01
    ? t*t*(0.5+z*(-1/6+z*(1/24+z*(-1/120+z*(1/720-z/5040)))))
    : (t-f)/drag;
  return { decay: Math.exp(-z), f, g };
}

function position1D(p, u, a, t) {
  const { f, g } = timeFactors(t);
  return p + u*f + a*g;
}

function advance(body, t, drag = DRAG) {
  const { decay, f, g } = timeFactors(t, drag);
  return { ...body,
    p: body.p.map((x,i) => x + body.v[i]*f + body.a[i]*g),
    v: body.v.map((v,i) => decay*v + body.a[i]*f),
  };
}

function turnTime(u, a) {
  if (u*a >= 0) return Infinity;
  return DRAG === 0 ? -u/a : Math.log1p(-DRAG*u/a)/DRAG;
}

function axisWallTime(p, u, a, limit, horizon) {
  const sign0 = Math.sign(u) || Math.sign(a);
  if (!sign0) return Infinity;
  const turn = turnTime(u,a);
  function root(sign, low, high) {
    const target = sign*limit;
    const distance = t => sign*(position1D(p,u,a,t)-target);
    if (distance(low) >= 0) return low;
    if (!Number.isFinite(high)) {
      if (a === 0 && DRAG > 0 && sign*(p+u/DRAG-target) <= 0) return Infinity;
      high = low + 1;
      for (let tries=0; tries<64 && distance(high)<0; tries++) high = low + 2*(high-low);
    }
    if (distance(high) < 0) return Infinity;
    for (let i=0; i<60 && high-low>TIME_EPS/8; i++) {
      const mid = low + (high-low)/2;
      if (distance(mid) >= 0) high = mid;
      else low = mid;
    }
    return high;
  }
  const first = root(sign0,0,Math.min(turn,horizon));
  if (Number.isFinite(first) || turn >= horizon) return first;
  return root(-sign0,turn,horizon);
}

function wallTime(body, horizon=Infinity) {
  const times = LIMITS.map((limit,i) => axisWallTime(body.p[i],body.v[i],body.a[i],limit,horizon));
  const time = Math.min(...times);
  return { time, axes: times.map(value => Number.isFinite(time) && Math.abs(value-time)<=TIME_EPS) };
}

function freePairTime(one, two) {
  const r = minus(two.p,one.p);
  const w = minus(two.v,one.v);
  const a = dot(w,w);
  const b = dot(r,w);
  const c = dot(r,r)-DIAMETER*DIAMETER;
  if (!a || b >= -1e-13) return Infinity;
  if (c <= SPACE_EPS*DIAMETER) return 0;
  const discriminant = b*b-a*c;
  if (discriminant < 0) return Infinity;
  return travelTime(c/(-b+Math.sqrt(discriminant)));
}

function constrainedPairTime(one,two,horizon) {
  // 한 원판이 철선에 붙어 있으면 그 축의 가속도만 다르다.
  const speedBound = length(minus(two.v,one.v)) + horizon*length(minus(two.a,one.a));
  if (speedBound === 0) return Infinity;
  let t = 0;
  for (let step=0; step<2048; step++) {
    const gap = length(minus(advance(two,t).p,advance(one,t).p))-DIAMETER;
    if (gap <= SPACE_EPS) return t;
    // 남은 거리와 상대 속력 상한으로 접촉을 뛰어넘지 않는 시간만 전진한다.
    const next = t + gap/speedBound;
    if (next > horizon) return Infinity;
    if (next === t) return t;
    t = next;
  }
  // 거의 접선에 닿아 수치 정밀도에서 구별하기 어려운 경우에는 보수적으로 멈춘다.
  return t;
}

function pairTime(one,two,horizon) {
  if (!two) return Infinity;
  if (one.a[0]===two.a[0] && one.a[1]===two.a[1]) return freePairTime(one,two);
  return constrainedPairTime(one,two,horizon);
}

const reflectNormal = (velocity, coefficient) => -coefficient*velocity;

function bounce(body, axes, restitution = WALL_E) {
  const after = { p: [...body.p], v: [...body.v], a: [...body.a] };
  for (const i of [0,1]) {
    if (!axes[i]) continue;
    const sign = Math.sign(body.p[i]);
    after.p[i] = sign*LIMITS[i];
    after.v[i] = sign*reflectNormal(Math.max(0,sign*body.v[i]),restitution);
    const downhill = sign*body.a[i];
    // 바깥쪽으로 계속 가속되는 벽에서, 나노미터 이하의 반발은 지지 접촉으로 합친다.
    if (downhill > 0 && after.v[i]**2 <= 2*downhill*SPACE_EPS) {
      after.v[i] = 0;
      after.a[i] = 0;
    }
  }
  return after;
}

function collide(one,two,e,m1,m2) {
  const r = minus(two.p,one.p);
  const n = r.map(x => x/length(r));
  const approach = Math.max(0,dot(minus(one.v,two.v),n));
  const impulse = (1+e)*approach/(1/m1+1/m2);
  return [
    { ...one, v: one.v.map((x,i) => x - impulse*n[i]/m1) },
    { ...two, v: two.v.map((x,i) => x + impulse*n[i]/m2) },
  ];
}

function phaseAfter(one,two,requested) {
  let elapsed = 0;
  let wallAfterImpact = false;
  function snapshot(t, finished) {
    return { one: advance(one,t), two: two && advance(two,t), duration: elapsed+t, finished, wallAfterImpact };
  }
  for (let event=0; event<256; event++) {
    const remaining = AFTER_SECONDS-elapsed;
    const w1 = wallTime(one,remaining);
    const w2 = two ? wallTime(two,remaining) : {time:Infinity};
    const nextWall = Math.min(w1.time,w2.time);
    const span = Math.min(remaining,nextWall);
    const requestedSpan = Math.max(0,requested-elapsed);
    const nextPair = pairTime(one,two,span);
    if (nextPair <= span) {
      const stop = Math.max(0,nextPair-STOP_LEAD);
      const t = Math.min(requestedSpan,stop);
      return snapshot(t,t>=stop);
    }
    if (requestedSpan < span) return snapshot(requestedSpan,false);
    if (remaining <= nextWall) return snapshot(remaining,true);
    one = advance(one,span);
    two = two && advance(two,span);
    elapsed += span;
    if (w1.time <= nextWall+TIME_EPS) one = bounce(one,w1.axes);
    if (two && w2.time <= nextWall+TIME_EPS) two = bounce(two,w2.axes);
    wallAfterImpact = true;
  }
  return snapshot(0,true);
}

function motionAt({u1,u2,levelX,levelY,m1,m2,e,solo,t}) {
  const a = [levelX,levelY].map(level => GRAVITY*Math.sin(level*Math.PI/180));
  const one = { p: START1, v: u1, a };
  const two = solo ? null : { p: START2, v: u2, a };
  const initial1 = wallTime(one);
  const initial2 = two ? wallTime(two) : { time:Infinity };
  const wall = Math.min(initial1.time,initial2.time);
  const pair = two ? freePairTime(one,two) : Infinity;
  const valid = solo || pair < wall-TIME_EPS;
  const impactTime = !valid ? null : solo ? wall : pair;
  if (!valid || t < impactTime) {
    const stop = valid ? impactTime : Math.max(0,wall-STOP_LEAD);
    const elapsed = Math.min(t,stop);
    return { one: advance(one,elapsed), two: two && advance(two,elapsed), elapsed, impactTime,
      hasHit:false, finished:!valid && elapsed>=stop, missed:!valid && elapsed>=stop,
      wallAfterImpact:false, wrongWall:false, scatterUnavailable:false, weakMassTransfer:false };
  }

  const arrive1 = advance(one,impactTime);
  const arrive2 = two && advance(two,impactTime);
  const [leave1,leave2] = solo ? [bounce(arrive1,initial1.axes),null] : collide(arrive1,arrive2,e,m1,m2);
  const motion = phaseAfter(leave1,leave2,t-impactTime);
  return { ...motion, elapsed:impactTime+motion.duration, impactTime, hasHit:true, missed:false,
    wrongWall:solo && !(initial1.axes[0] && !initial1.axes[1] && arrive1.p[0]>0),
    scatterUnavailable:!solo && Math.min(length(leave1.v),length(leave2.v))<1e-9,
    weakMassTransfer:!solo && Math.min(...minus(leave2.v,arrive2.v).map(Math.abs))<0.02 };
}

const BARE_MASS = 0.050;
const SEALED_MASS = 0.060;
const RING_MASS = { ring7a:0.007, ring7b:0.007, ring10a:0.010,
  ring10b:0.010, ring15a:0.015, ring15b:0.015 };
const zeroSmall = (value) => Math.abs(value)<1e-12 ? 0 : value;

// What-if은 첫 접촉 순간부터 시작하여 기존 충돌과 자유 운동 함수를 사용한다.
const EXPLORATION = {
  equalCollision:   { secondSpeed: 0.35, momentum: true },
  unequalCollision: { secondSpeed: 0.35, momentum: true },
  equalDrag:        { secondSpeed: 0.35 },
  unequalDrag:      { secondSpeed: 0.35 },
  stationaryCollision: { secondSpeed: 0 },
  unknownCollision:    { secondSpeed: 0.25 },
  wallCollision:       { wall: true },
};

const momentum = (m1,v1,m2,v2) => [m1*v1[0]+m2*v2[0],m1*v1[1]+m2*v2[1]];
const kinetic = (m,v) => 0.5*m*dot(v,v);
const STILL = [0,0];

function angleBetween(a,b) {
  const divisor = length(a)*length(b);
  if (divisor < 1e-12) return null;
  const cosine = Math.max(-1,Math.min(1,dot(a,b)/divisor));
  return Math.acos(cosine)*180/Math.PI;
}

function exploreCollision({id, values: v}) {
  const design = EXPLORATION[id];
  if (!design) return {results:{}, note:'탐구 조건을 확인하세요.'};
  const drag = v.k ?? DRAG;
  const one = { p: STILL, v: [v.u1,0], a: STILL };
  if (design.wall) {
    const arriving = { ...one, p:[LIMITS[0],0], v:velocityAtLaunch(v.u1,v.angle) };
    const reflected = bounce(arriving,[true,false],v.e);
    return {results:{
      v1Speed:length(reflected.v),
      reflectionAngle:angleBetween(reflected.v,[-1,0]),
      energyRatio:kinetic(v.m1,reflected.v)/kinetic(v.m1,arriving.v),
      pBefore:v.m1*length(arriving.v), pAfter:v.m1*length(reflected.v),
      speedAt1s1:length(advance(reflected,1,drag).v),
    }};
  }

  const otherSpeed = v.u2 ?? design.secondSpeed;
  const two = { p:velocityAtLaunch(DIAMETER,v.angle), v:[-otherSpeed,0], a:STILL };
  const [leave1,leave2] = collide(one,two,v.e,v.m1,v.m2);
  const results = {
    v1Speed:length(leave1.v), v2Speed:length(leave2.v),
    separationAngle:angleBetween(leave1.v,leave2.v),
    energyRatio:(kinetic(v.m1,leave1.v)+kinetic(v.m2,leave2.v))/(kinetic(v.m1,one.v)+kinetic(v.m2,two.v)),
  };
  if (design.momentum) {
    results.pBefore = length(momentum(v.m1,one.v,v.m2,two.v));
    results.pAfter = length(momentum(v.m1,leave1.v,v.m2,leave2.v));
  } else {
    results.speedAt1s1 = length(advance(leave1,1,drag).v);
    results.speedAt1s2 = length(advance(leave2,1,drag).v);
  }
  return {results};
}

LabAccess.define({
  compute({ state = {}, t = 0, placements = {} }) {
    const { mode='equal', speed1=0, angle1=0, speed2=0, angle2=180, diskE=1, levelX=0, levelY=0 } = state;
    const solo = mode==='wall';
    const stationary = mode==='stationary';
    const sealed = mode==='unknown';
    const equal = mode==='equal' || stationary;
    const m1 = BARE_MASS + (RING_MASS[placements.load1] || 0);
    const m2 = sealed ? SEALED_MASS : BARE_MASS + (RING_MASS[placements.load2] || 0);
    const matched = Math.abs(m1-m2) < 1e-9;
    const ringsReady = equal ? matched : mode==='unequal' ? !matched : !sealed || !placements.load2;
    const hoseReady = placements.airPort==='airHose';
    const airReady = hoseReady && state.blower===true;
    const canRun = airReady && ringsReady && speed1>=0.1;
    const levelReady = Math.hypot(levelX,levelY)<=0.08;

    const active = state.playing===true && canRun;
    const motion = active ? motionAt({
      u1:velocityAtLaunch(speed1,angle1),
      u2:stationary || solo ? [0,0] : velocityAtLaunch(speed2,angle2),
      levelX,levelY,m1,m2,e:stationary ? 1 : diskE,solo,t:Math.max(0,t),
    }) : null;
    const p1 = motion ? motion.one.p : START1;
    const p2 = solo ? null : motion ? motion.two.p : START2;
    const elapsed = motion?.elapsed ?? 0;
    const finished = motion?.finished ?? false;
    const missed = motion?.missed ?? false;
    const hasHit = motion?.hasHit ?? false;
    const revealed = state.weigh===true && (!sealed || (finished && hasHit));

    return {
      outputs: {
        elapsed, impactTime: motion?.impactTime ?? null,
        pos1X:zeroSmall(p1[0]), pos1Y:zeroSmall(p1[1]),
        pos2X:p2 ? zeroSmall(p2[0]) : null, pos2Y:p2 ? zeroSmall(p2[1]) : null,
        hoseReady, airReady, ringsReady, canRun, hasHit, finished, revealed, missed, levelReady,
        wrongWall:motion?.wrongWall ?? false,
        scatterUnavailable:stationary && (motion?.scatterUnavailable ?? false),
        weakMassTransfer:sealed && (motion?.weakMassTransfer ?? false),
        wallAfterImpact:motion?.wallAfterImpact ?? false,
      },
      displays: {
        scaleReadout:{
          kind:'text', on:state.weigh===true,
          lines: revealed ? [
            '원판 1   '+(m1*1000).toFixed(0)+' g',
            solo ? '철선 충돌' : '원판 2   '+(m2*1000).toFixed(0)+' g',
          ] : [sealed ? '충돌 뒤 질량 확인' : '질량 확인 대기'],
        },
        timerReadout:{
          kind:'digits', on:true, value:elapsed.toFixed(3), unit:'s',
          footer:[missed ? '원판 충돌 없이 종료' : finished ? '관측 구간 종료' : hasHit ? '충돌 후' : '충돌 전'],
        },
      },
      motion:{
        puck1X:p1[0]*100, puck1Z:-p1[1]*100,
        puck2X:p2 ? p2[0]*100 : -35, puck2Z:p2 ? -p2[1]*100 : -19,
        bubbleX:-2.3*levelX, bubbleZ:2.3*levelY,
      },
      messages:[],
    };
  },
  predict: (incomingX,parameters) => reflectNormal(incomingX,parameters.eWall),
  explore: exploreCollision,
});
