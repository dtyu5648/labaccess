// 물의 냉각. 시간은 분, 온도는 °C.
const tauOf = vol => 30 * (vol / 200); // 200 mL에서 30분
const cool = (t, T0, Te, tau) => Te + (T0 - Te) * Math.exp(-t / tau);

LabAccess.define({
  compute({ state: s, t, placements }) {
    // t는 clock.runWhen이 참인 동안 흐른 실제 초다. 여기서는 speed배로 늘려 분으로 바꾼다.
    const time = s.run ? (t * s.speed) / 60 : 0;
    const tau = tauOf(s.vol) * (placements.top === 'LID' ? 1.6 : 1);
    const temp = cool(time, s.Ti, s.Tenv, tau);
    return {
      outputs: { time, temp },
      displays: { meter: { kind: 'digits', on: true, value: temp.toFixed(1), unit: '°C', footer: [`${time.toFixed(1)}분`, s.run ? '측정 중' : '대기'] } },
      motion: { level: 1 + (s.vol / 100) * 2.2 },
    };
  },
  predict: (t, p) => cool(t, p.T0, p.Te, p.tau),
  // What-if Lab. compute와 같은 식(cool, tauOf)에 다른 조건을 넣는다.
  explore({ id, values: v }) {
    const tau = tauOf(v.vol), end = Math.max(60, 3 * tau);
    return {
      results: { temp: cool(v.time, v.T0, v.Te, tau), tau, half: v.T0 === v.Te ? null : tau * Math.LN2 },
      curve: Array.from({ length: 121 }, (_, i) => { const t = (end * i) / 120; return { x: t, y: cool(t, v.T0, v.Te, tau) }; }),
      note: v.T0 < v.Te ? '물이 방보다 차가워서 식지 않고 데워집니다.' : '',
    };
  },
});
