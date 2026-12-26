// 물의 냉각. 시간은 분, 온도는 °C.
const cool = (t, T0, Te, tau) => Te + (T0 - Te) * Math.exp(-t / tau);

LabAccess.define({
  compute({ state: s, t, placements }) {
    // t는 clock.runWhen이 참인 동안 흐른 실제 초다. 여기서는 speed배로 늘려 분으로 바꾼다.
    const time = s.run ? (t * s.speed) / 60 : 0;
    const tau = 30 * (s.vol / 200) * (placements.top === 'LID' ? 1.6 : 1);
    const temp = cool(time, s.Ti, s.Tenv, tau);
    return {
      outputs: { time, temp },
      displays: { meter: { kind: 'digits', on: true, value: temp.toFixed(1), unit: '°C', footer: [`${time.toFixed(1)}분`, s.run ? '측정 중' : '대기'] } },
      motion: { level: 1 + (s.vol / 100) * 2.2 },
    };
  },
  predict: (t, p) => cool(t, p.T0, p.Te, p.tau),
});
