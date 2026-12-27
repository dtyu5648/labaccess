// 550 nm albumin assay. Concentration refers to the solution before mixing.
const SLOPE = 0.8;
const DETECTOR_OFFSET = 4;
const CONCENTRATIONS = [0, 0.125, 0.250, 0.500, 0.750, 1.000, 0.620];

function idealAbsorbance(concentration, slope = SLOPE) {
  return slope * concentration;
}

function detectorReading(concentration, zero, gain) {
  const opticalSignal = concentration === null
    ? 0
    : 100 * Math.pow(10, -idealAbsorbance(concentration));
  const transmittance = gain * (DETECTOR_OFFSET + opticalSignal - zero);
  const absorbance = transmittance > 0 ? -Math.log10(transmittance / 100) : null;
  return { transmittance, absorbance };
}

function numberOnDisplay(value, places) {
  return value === null ? null : Number(value.toFixed(places));
}

LabAccess.define({
  compute({ state: s, t = 0, placements = {} }) {
    // One real second is one simulated minute during warm-up.
    const elapsed = s.power ? Math.min(15, Math.max(0, t)) : 0;
    const warmed = elapsed >= 15;
    const placedTube = /^Q[1-7]$/.test(placements.sample || '')
      ? Number(placements.sample.slice(1))
      : null;
    const closedAndSet = warmed && s.wavelength === 550 && s.filter550 && s.lidClosed;
    const concentration = placedTube === null ? null : CONCENTRATIONS[placedTube - 1];
    const measurement = closedAndSet
      ? detectorReading(concentration, s.zeroDial, s.spanDial)
      : null;
    const transmittance = measurement ? numberOnDisplay(measurement.transmittance, 1) : null;
    const absorbance = measurement && s.absMode && placedTube !== null
      ? numberOnDisplay(measurement.absorbance, 3)
      : null;
    const readingReady = absorbance !== null;
    const darkOK = !s.absMode && placedTube === null && transmittance === 0;
    const blankOK = !s.absMode && placedTube === 1 && transmittance === 100;

    let meter = { kind: 'text', on: true, lines: [] };
    if (!s.power) {
      meter.on = false;
    } else if (!warmed) {
      meter.lines = ['예열 중', `${elapsed.toFixed(1)} / 15.0분`];
    } else if (s.wavelength !== 550 || !s.filter550) {
      meter.lines = [`파장 ${s.wavelength} nm`, s.filter550 ? '550 nm용 필터' : '필터 위치 확인', '550 nm로 설정'];
    } else if (!s.lidClosed) {
      meter.lines = ['시료실 열림', s.absMode ? '흡광도 모드' : '투과율 모드'];
    } else if (s.absMode && absorbance === null) {
      meter.lines = ['흡광도 판독 불가', placedTube === null ? '큐벳을 넣으세요' : '0% T 보정을 확인하세요'];
    } else {
      const displayValue = s.absMode ? absorbance : transmittance;
      const sampleLabel = placedTube === null
        ? '빈 시료실'
        : placedTube === 1 ? '1번 블랭크' : placedTube === 7 ? '7번 미지' : `${placedTube}번 표준`;
      const footer = [`550 nm · ${sampleLabel}`];
      if (placedTube !== null && placedTube < 7) {
        footer.push(`${concentration.toFixed(3)} g/50 mL`);
      }
      meter = {
        kind: 'digits',
        on: true,
        value: displayValue.toFixed(s.absMode ? 3 : 1),
        unit: s.absMode ? 'A' : '%T',
        footer,
      };
    }
    return {
      outputs: {
        warmed, elapsed, darkOK, blankOK, readingReady,
        tubeNo: readingReady ? placedTube : null,
        knownC: readingReady && placedTube < 7 ? concentration : null,
        absorbance, transmittance,
      },
      displays: { meter },
      motion: { lidTravel: s.lidClosed ? 0 : -9.3 },
    };
  },

  predict(concentration, parameters) {
    return idealAbsorbance(concentration, parameters.slope);
  },

  explore({ values }) {
    const at = concentration => detectorReading(concentration, values.zeroDial, 1);
    const results = at(values.concentration);
    const curve = Array.from({ length: 51 }, (_, index) => {
      const x = index * 0.025;
      return { x, y: at(x).absorbance };
    });
    return {
      results,
      curve,
      note: values.concentration > 1 ? '선택한 농도는 가장 진한 표준용액의 농도를 넘습니다.' : '',
    };
  },
});
