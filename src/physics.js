/**
 * BlackBear Ramp Walker Lab — Rigid-Body Slope Dynamics & Passive-Walking Inquiry Engine
 *
 * Models the 5 observable physical regimes on an inclined ramp:
 *   1. STATIC_STICK   : Gravitational downhill pull insufficient to overcome rocking/static resistance
 *   2. STABLE_WALK    : Coupled roll + alternating rocker leg swing within the passive-walking envelope
 *   3. SLIP_FALL      : Contact friction mu < required traction -> uncontrolled sliding & loss of balance
 *   4. FORWARD_TIP    : CoM vertical projection exceeds front support edge -> forward pitch-over tumble
 *   5. BACKWARD_TIP   : CoM vertical projection falls behind rear support edge -> backward tip-over
 *
 * Units: mm for geometry, degrees for angles, m/s^2 for gravity (g = 9.81).
 */

export const MODEL_PHYSICS_SPEC = {
  P01: {
    label: 'P01 紙模臺灣黑熊',
    baseComMm: [3.1, 0, 27.1],
    supportRearMm: -22,
    supportFrontMm: 22,
    rockerRadiusMm: 35,
    minWalkAngleDeg: 4.5,
    maxWalkAngleDeg: 13.5,
    minMu: 0.22,
    maxMu: 0.56,
    baseStepFreqHz: 2.8,
    baseStrideMm: 14,
  },
  W01: {
    label: 'W01 木製自走鳥',
    baseComMm: [0.0, 0, 43.0],
    supportRearMm: -17,
    supportFrontMm: 17,
    rockerRadiusMm: 45,
    minWalkAngleDeg: 3.5,
    maxWalkAngleDeg: 14.0,
    minMu: 0.20,
    maxMu: 0.58,
    baseStepFreqHz: 2.3,
    baseStrideMm: 18,
  },
  M01: {
    label: 'M01 配重機器人',
    baseComMm: [0.8, 0, 53.3],
    supportRearMm: -21,
    supportFrontMm: 27,
    rockerRadiusMm: 100,
    minWalkAngleDeg: 3.0,
    maxWalkAngleDeg: 15.0,
    minMu: 0.18,
    maxMu: 0.60,
    baseStepFreqHz: 1.9,
    baseStrideMm: 22,
  },
  L01: {
    label: 'L01 雷切恐龍',
    baseComMm: [0.0, 0, 51.9],
    supportRearMm: -15,
    supportFrontMm: 15,
    rockerRadiusMm: 40,
    minWalkAngleDeg: 3.5,
    maxWalkAngleDeg: 13.5,
    minMu: 0.20,
    maxMu: 0.58,
    baseStepFreqHz: 2.4,
    baseStrideMm: 17,
  },
};

export const REGIME_META = {
  STATIC_STICK: {
    zh: '靜止不動',
    css: 'state-stick',
    color: '#94a3b8',
    short: '靜止',
  },
  STABLE_WALK: {
    zh: '穩定交替自走',
    css: 'state-walk',
    color: '#22c55e',
    short: '自走',
  },
  SLIP_FALL: {
    zh: '打滑滑落跌倒',
    css: 'state-slip',
    color: '#f59e0b',
    short: '打滑',
  },
  FORWARD_TIP: {
    zh: '前傾翻倒跌落',
    css: 'state-forward',
    color: '#ef4444',
    short: '前翻',
  },
  BACKWARD_TIP: {
    zh: '向後傾倒仰翻',
    css: 'state-backward',
    color: '#a855f7',
    short: '後傾',
  },
};

/**
 * Evaluate physical regime and dynamic parameters from (modelId, angleDeg, mu, dxMm, dzMm).
 */
export function evaluateRampPhysics(modelId, angleDeg, mu, dxMm, dzMm) {
  const spec = MODEL_PHYSICS_SPEC[modelId] || MODEL_PHYSICS_SPEC.L01;
  const theta = (angleDeg * Math.PI) / 180;
  const tanT = Math.tan(theta);

  const comX = spec.baseComMm[0] + dxMm;
  const comZ = Math.max(8, spec.baseComMm[2] + dzMm);

  // Gravity plumb-line projection onto the inclined ramp surface (mm)
  const projX = comX + comZ * tanT;

  // Dynamic support margins (accounting for slight rocking inertia)
  const frontMargin = spec.supportFrontMm - projX;
  const rearMargin = projX - spec.supportRearMm;

  // Required traction coefficient to rock without pure sliding
  const muSlipThreshold = Math.max(0.12, tanT * 0.92 + 0.04);

  // Minimum angle to overcome rocking hysteresis (increases with high mu or rear CoM)
  const effectiveMinAngle =
    spec.minWalkAngleDeg + Math.max(0, (mu - 0.35) * 14) - dxMm * 0.12;

  let regime = 'STABLE_WALK';
  let diagnosis = '';
  let speedCmPerSec = 0;
  let stepFreqHz = 0;

  if (projX < spec.supportRearMm) {
    regime = 'BACKWARD_TIP';
    diagnosis = `重心投影（${projX.toFixed(1)} mm）已落於後支撐點（${spec.supportRearMm} mm）後方，重力產生向後傾覆力矩，造成自走玩具向後仰倒！`;
  } else if (projX > spec.supportFrontMm) {
    regime = 'FORWARD_TIP';
    diagnosis = `重心投影（${projX.toFixed(1)} mm）超出前支撐點（+${spec.supportFrontMm} mm），因坡度過陡或重心偏高／前移，造成向前翻滾跌落！`;
  } else if (angleDeg >= 2.0 && mu < muSlipThreshold) {
    regime = 'SLIP_FALL';
    const acc = Math.max(0.4, 9.81 * (Math.sin(theta) - mu * Math.cos(theta)));
    speedCmPerSec = Math.min(65, acc * 28);
    diagnosis = `接觸面摩擦係數（μ=${mu.toFixed(2)}）低於此坡度所需抓地門檻（約 ${muSlipThreshold.toFixed(2)}），足底無法咬住斜坡而直接打滑跌落！`;
  } else if (angleDeg < Math.max(1.5, effectiveMinAngle) || mu > spec.maxMu + 0.06) {
    regime = 'STATIC_STICK';
    diagnosis =
      mu > spec.maxMu + 0.06
        ? `接觸面阻力過高（μ=${mu.toFixed(2)}），足底過度卡滯導致無法順利切換支點，停在斜坡上靜止不動。`
        : `斜坡角度（${angleDeg.toFixed(1)}°）重力下坡分力不足以克服靜摩擦與擺動阻尼，玩具維持靜止不動。`;
  } else {
    regime = 'STABLE_WALK';
    // Walking speed scales smoothly with slope angle & slight forward CoM bias
    const slopeFactor = Math.max(0.35, (angleDeg - effectiveMinAngle + 2.0) / 8.0);
    const freqFactor = 1.0 + (angleDeg - 7.5) * 0.03 - (dzMm * 0.008);
    stepFreqHz = Math.max(1.2, Math.min(4.2, spec.baseStepFreqHz * freqFactor));
    speedCmPerSec = Math.max(2.2, Math.min(18.0, (spec.baseStrideMm / 10) * stepFreqHz * slopeFactor));
    const marginNote =
      Math.min(frontMargin, rearMargin) < 4.0
        ? '（接近傾覆邊緣，步態略微搖晃！）'
        : '（位於穩定步態黃金區間）';
    diagnosis = `重力分力與摩擦力達成平衡，足底在支撐區內交替滾動前進，預估步頻 ${stepFreqHz.toFixed(1)} Hz、速率 ${speedCmPerSec.toFixed(1)} cm/s ${marginNote}。`;
  }

  return {
    regime,
    meta: REGIME_META[regime],
    comMm: [comX, 0, comZ],
    projX,
    frontMargin,
    rearMargin,
    insideSupport: projX >= spec.supportRearMm && projX <= spec.supportFrontMm,
    speedCmPerSec,
    stepFreqHz,
    diagnosis,
    tanT,
  };
}
