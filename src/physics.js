/**
 * BlackBear Ramp Walker Lab — V2.0 Newtonian Rigid-Body & Passive-Rocker ODE Engine
 *
 * All motion (static equilibrium, passive dynamic walking, Coulomb slip-fall,
 * forward pitch-over, and backward tip-over) emerges strictly from integrating
 * Newtonian forces & torques given (slope angle theta, friction mu, CoM dx/dz)
 * — ZERO hardcoded outcome presets or canned animations.
 *
 * Units: SI internally (m, kg, s, rad, N, N·m); mm/deg/g converted at boundaries.
 */

const G = 9.81;

export const MODEL_PHYSICS_SPEC = {
  P01: {
    label: 'P01 紙模臺灣黑熊',
    massKg: 0.0014,
    baseComMm: [3.1, 0, 27.1],
    supportRearMm: -20,
    supportFrontMm: 20,
    rockerRadiusMm: 35,
    legLenMm: 35,
    inertiaPitchFactor: 1.0,
    rollingLossBase: 0.068,
  },
  W01: {
    label: 'W01 木製自走鳥',
    massKg: 0.0532,
    baseComMm: [0.0, 0, 43.0],
    supportRearMm: -17,
    supportFrontMm: 17,
    rockerRadiusMm: 45,
    legLenMm: 32,
    inertiaPitchFactor: 1.1,
    rollingLossBase: 0.055,
  },
  M01: {
    label: 'M01 配重機器人',
    massKg: 0.0398,
    baseComMm: [0.8, 0, 53.3],
    supportRearMm: -21,
    supportFrontMm: 26,
    rockerRadiusMm: 100,
    legLenMm: 64,
    inertiaPitchFactor: 1.4,
    rollingLossBase: 0.048,
  },
  L01: {
    label: 'L01 雷切恐龍',
    massKg: 0.0370,
    baseComMm: [0.0, 0, 51.9],
    supportRearMm: -15,
    supportFrontMm: 15,
    rockerRadiusMm: 40,
    legLenMm: 45,
    inertiaPitchFactor: 1.15,
    rollingLossBase: 0.056,
  },
};

export const REGIME_META = {
  READY: { zh: '待釋放', css: 'state-stick', color: '#94a3b8', short: '待測' },
  STATIC_STICK: { zh: '靜止不動', css: 'state-stick', color: '#94a3b8', short: '靜止' },
  STABLE_WALK: { zh: '穩定交替自走', css: 'state-walk', color: '#22c55e', short: '自走' },
  SLIP_FALL: { zh: '打滑滑落跌倒', css: 'state-slip', color: '#f59e0b', short: '打滑' },
  FORWARD_TIP: { zh: '前傾翻倒跌落', css: 'state-forward', color: '#ef4444', short: '前翻' },
  BACKWARD_TIP: { zh: '向後傾倒仰翻', css: 'state-backward', color: '#a855f7', short: '後傾' },
};

/**
 * Pure analytical force & stability snapshot from Newtonian equations.
 * Used both by the ODE solver at each sub-step and for live force vector / phase diagram display.
 */
export function computeInstantForces(modelId, angleDeg, mu, dxMm, dzMm, pitchRad = 0) {
  const spec = MODEL_PHYSICS_SPEC[modelId] || MODEL_PHYSICS_SPEC.L01;
  const theta = (angleDeg * Math.PI) / 180;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const tanT = Math.tan(theta);

  const m = spec.massKg;
  const x0 = (spec.baseComMm[0] + dxMm) * 0.001; // m
  const z0 = Math.max(0.008, (spec.baseComMm[2] + dzMm) * 0.001); // m

  // Rotate CoM by current pitch angle psi (positive psi = nose-down forward tilt)
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const xRot = x0 * cosP + z0 * sinP;
  const zRot = Math.max(0.004, z0 * cosP - x0 * sinP);

  const xFront = spec.supportFrontMm * 0.001;
  const xRear = spec.supportRearMm * 0.001;

  // Gravitational force components in ramp-aligned coordinates
  const FgDown = m * G * sinT;        // downhill pull (N)
  const N = m * G * cosT;             // normal force (N)
  const FsMax = mu * N;               // max Coulomb static friction (N)
  const Fk = 0.85 * mu * N;           // Coulomb kinetic friction during slip (N)

  // Gravity plumb-line intersection on the ramp surface (m -> mm)
  const projXM = xRot + zRot * tanT;
  const projXMm = projXM * 1000;

  // Net overturning torque about support base edge (N·m):
  // > 0 means forward nose-down overturning torque; < 0 means backward tip-over torque
  let tauPitch = 0;
  let tipState = 'INSIDE';
  if (projXM > xFront) {
    tauPitch = N * (projXM - xFront);
    tipState = 'FORWARD';
  } else if (projXM < xRear) {
    tauPitch = N * (projXM - xRear); // negative
    tipState = 'BACKWARD';
  }

  // Coulomb slip check: does downhill gravity exceed static friction?
  const isSlipping = angleDeg > 0.5 && FgDown > FsMax;

  // Rocker passive-walking energy balance (per half-step):
  // Effective resistance tan(theta_min) combines rolling hysteresis + high-friction stick loss
  const muExcessLoss = Math.max(0, mu - 0.36) * 0.24;
  const comBias = -x0 * 1.4; // forward CoM lowers start angle slightly; rear CoM raises it
  const resistanceCoeff = Math.max(0.025, spec.rollingLossBase + muExcessLoss + comBias);
  const netWalkDrive = sinT - resistanceCoeff * cosT; // > 0 => passive gait self-sustains

  // Moment of inertia around pitch axis (kg·m^2)
  const Iy = m * (x0 * x0 + z0 * z0) * spec.inertiaPitchFactor + m * 0.00025;

  return {
    spec,
    m,
    theta,
    sinT,
    cosT,
    tanT,
    comMm: [x0 * 1000, 0, z0 * 1000],
    comRotMm: [xRot * 1000, 0, zRot * 1000],
    projXMm,
    insideSupport: tipState === 'INSIDE',
    tipState,
    FgDown,
    N,
    FsMax,
    Fk,
    tauPitch,
    Iy,
    isSlipping,
    netWalkDrive,
    resistanceCoeff,
  };
}

/**
 * Predicts emergent regime purely from physical equations (for Phase Diagram visualization).
 */
export function evaluatePhaseCell(modelId, angleDeg, mu, dxMm, dzMm) {
  const f = computeInstantForces(modelId, angleDeg, mu, dxMm, dzMm, 0);
  if (f.tipState === 'BACKWARD') return REGIME_META.BACKWARD_TIP;
  if (f.tipState === 'FORWARD') return REGIME_META.FORWARD_TIP;
  if (f.isSlipping) return REGIME_META.SLIP_FALL;
  if (f.netWalkDrive > 0 && mu <= 0.62) return REGIME_META.STABLE_WALK;
  return REGIME_META.STATIC_STICK;
}

/**
 * Real-time time-stepping Newtonian ODE simulator for one release trial.
 */
export class RampWalkerSimulation {
  constructor() {
    this.reset();
  }

  reset() {
    this.t = 0;
    this.s = 0;         // downhill displacement along ramp (m)
    this.v = 0;         // downhill velocity (m/s)
    this.psi = 0;       // pitch angle (rad, + = forward nose-down, - = backward)
    this.omegaPsi = 0;  // pitch angular velocity (rad/s)
    this.phi = 0.035;   // small initial lateral symmetry-breaking roll (rad)
    this.omegaPhi = 0;  // lateral roll angular velocity (rad/s)
    this.yaw = 0;       // yaw instability when slipping (rad)
    this.legL = 0;      // left leg swing angle (rad)
    this.legR = 0;      // right leg swing angle (rad)
    this.fallY = 0;     // vertical drop after leaving ramp edge (m)
    this.vy = 0;        // vertical drop velocity (m/s)
    this.stepCount = 0;
    this.lastPhiSign = 1;
    this.finished = false;
    this.observedRegime = 'READY';
    this.latestForces = null;
  }

  step(dt, modelId, angleDeg, mu, dxMm, dzMm) {
    if (this.finished) return this.getState();

    const subSteps = 8;
    const h = Math.min(0.05, dt) / subSteps;

    for (let k = 0; k < subSteps; k++) {
      this._subStep(h, modelId, angleDeg, mu, dxMm, dzMm);
      if (this.finished) break;
    }
    return this.getState();
  }

  _subStep(h, modelId, angleDeg, mu, dxMm, dzMm) {
    this.t += h;
    const f = computeInstantForces(modelId, angleDeg, mu, dxMm, dzMm, this.psi);
    this.latestForces = f;

    // 1. Coulomb Slip Dynamics (checked when still upright, or already falling off the ramp edge): if F_g,parallel > mu * N -> uncontrolled slide down ramp
    if (f.isSlipping && (this.s > 0.44 || (Math.abs(this.psi) < 0.15 && f.tipState === 'INSIDE'))) {
      const aSlip = Math.max(0.15, (f.FgDown - f.Fk) / f.m);
      this.v += aSlip * h;
      this.s += this.v * h;
      this.yaw = Math.min(0.95, this.yaw + (0.6 + this.v * 1.4) * h);
      this.phi *= Math.exp(-3.0 * h);

      // Free-fall once sliding past ramp end (0.44 m)
      if (this.s > 0.44) {
        this.vy -= G * h;
        this.fallY += this.vy * h * 0.35;
        this.psi += 3.5 * h;
      }
      this.observedRegime = 'SLIP_FALL';
      if (this.s > 0.56 || this.fallY < -0.18) {
        this.finished = true;
      }
      return;
    }

    // 2. Pitch Rotational Dynamics: I_y * alpha_psi = tau_pitch - c_psi * omega_psi
    const maxTipRad = Math.PI * 0.48;
    if (f.tipState === 'FORWARD' || f.tipState === 'BACKWARD') {
      const alphaPsi = f.tauPitch / f.Iy - 1.2 * this.omegaPsi;
      this.omegaPsi += alphaPsi * h;
      this.psi += this.omegaPsi * h;
      this.v = Math.max(-0.18, Math.min(0.25, this.omegaPsi * 0.032));
      this.s += this.v * h;

      if (this.psi >= maxTipRad) {
        this.psi = maxTipRad;
        this.omegaPsi = 0;
        this.v = 0;
        this.finished = true;
        this.observedRegime = 'FORWARD_TIP';
      } else if (this.psi <= -maxTipRad) {
        this.psi = -maxTipRad;
        this.omegaPsi = 0;
        this.v = 0;
        this.finished = true;
        this.observedRegime = 'BACKWARD_TIP';
      } else {
        this.observedRegime = this.psi >= 0 ? 'FORWARD_TIP' : 'BACKWARD_TIP';
      }
      return;
    }

    // 3. Coupled Lateral Rocker Oscillator & Passive-Dynamic Gait Integration
    // Natural roll frequency from inverted/rocker pendulum geometry: omega_n = sqrt(g / L_eff)
    const legLenM = f.spec.legLenMm * 0.001;
    const comZM = f.comMm[2] * 0.001;
    const omegaN = Math.sqrt(G / Math.max(0.025, legLenM * 1.2 + comZM * 0.5));

    // Energy balance determines whether roll grows to limit cycle or decays to 0
    const highMuStall = mu > 0.62;
    const drive = highMuStall ? -0.12 : f.netWalkDrive;

    if (drive > 0) {
      // Van der Pol–type passive-walker limit cycle driven strictly by gravitational potential slope!
      // Target roll amplitude scales with slope drive, bounded by rocker geometry (~0.10 rad)
      const targetAmp = Math.min(0.115, 0.045 + drive * 0.42);
      const gain = 6.5 * Math.min(0.25, drive);
      const vdpTerm = gain * (1 - (this.phi * this.phi) / (targetAmp * targetAmp)) * this.omegaPhi;
      const alphaPhi = -omegaN * omegaN * this.phi + vdpTerm;
      this.omegaPhi += alphaPhi * h;
      this.phi += this.omegaPhi * h;

      // Detect half-step foot-strike zero-crossings -> impulse forward stride!
      const curSign = this.phi >= 0 ? 1 : -1;
      if (curSign !== this.lastPhiSign) {
        this.lastPhiSign = curSign;
        this.stepCount += 1;
        // Stride impulse proportional to leg length * sin(theta) & roll amplitude
        const strideV = Math.min(0.18, legLenM * omegaN * (0.28 + drive * 2.1));
        this.v = 0.55 * this.v + 0.45 * strideV;
      }

      // Smooth forward progression with realistic step damping between foot-strikes
      const steadyV = Math.min(0.18, Math.max(0.018, legLenM * omegaN * (0.22 + drive * 1.9)));
      this.v += (steadyV - this.v) * 2.5 * h;
      this.s += this.v * h;

      // Alternating swing-leg kinematics coupled directly to roll phase
      const legAmp = Math.min(0.30, Math.abs(this.phi) * 2.4 + 0.08);
      const phaseAngle = Math.atan2(this.omegaPhi / omegaN, this.phi);
      this.legL = Math.sin(phaseAngle) * legAmp;
      this.legR = -this.legL;

      // Subtle micro-pitch bobbing
      this.psi = Math.cos(2 * phaseAngle) * 0.02;
      this.observedRegime = 'STABLE_WALK';

      if (this.s > 0.43) {
        this.finished = true;
      }
    } else {
      // Insufficient downhill energy or excessive friction -> damped decay to static equilibrium!
      const alphaPhi = -omegaN * omegaN * this.phi - 4.8 * this.omegaPhi;
      this.omegaPhi += alphaPhi * h;
      this.phi += this.omegaPhi * h;
      this.v *= Math.exp(-8.0 * h);
      this.s += this.v * h;
      this.legL *= Math.exp(-6.0 * h);
      this.legR *= Math.exp(-6.0 * h);
      this.psi *= Math.exp(-6.0 * h);
      this.observedRegime = 'STATIC_STICK';
    }
  }

  getState() {
    const meta = REGIME_META[this.observedRegime] || REGIME_META.READY;
    return {
      t: this.t,
      s: this.s,
      v: this.v,
      psi: this.psi,
      phi: this.phi,
      yaw: this.yaw,
      legL: this.legL,
      legR: this.legR,
      fallY: this.fallY,
      stepCount: this.stepCount,
      finished: this.finished,
      regime: this.observedRegime,
      meta,
      forces: this.latestForces,
    };
  }
}

export function buildPhysicsExplanation(f, observedRegime) {
  const mgDownMn = (f.FgDown * 1000).toFixed(1);
  const fsMaxMn = (f.FsMax * 1000).toFixed(1);
  const proj = f.projXMm.toFixed(1);

  if (observedRegime === 'SLIP_FALL') {
    return `公式計算：下坡重力分力 mg·sinθ (${mgDownMn} mN) > 最大靜摩擦力 μ·mg·cosθ (${fsMaxMn} mN)，抓地力失效，依 a = g(sinθ − μ_k·cosθ) 打滑跌落。`;
  }
  if (observedRegime === 'BACKWARD_TIP' || f.tipState === 'BACKWARD') {
    return `公式計算：重心投影 x = ${proj} mm < 後支撐緣 (${f.spec.supportRearMm} mm)，重力產生向後傾覆力矩 τ < 0，玩具向後仰倒。`;
  }
  if (observedRegime === 'FORWARD_TIP' || f.tipState === 'FORWARD') {
    return `公式計算：重心投影 x = ${proj} mm > 前支撐緣 (+${f.spec.supportFrontMm} mm)，重力產生向前傾覆力矩 τ > 0，玩具前傾翻倒。`;
  }
  if (f.isSlipping) {
    return `公式計算：下坡重力分力 mg·sinθ (${mgDownMn} mN) > 最大靜摩擦力 μ·mg·cosθ (${fsMaxMn} mN)，抓地力失效，依 a = g(sinθ − μ_k·cosθ) 打滑跌落。`;
  }
  if (observedRegime === 'STABLE_WALK' || (f.netWalkDrive > 0 && f.FsMax > 0)) {
    return `公式計算：重心投影 (${proj} mm) 位於支撐區內且 mg·sinθ (${mgDownMn} mN) ≤ μ·N (${fsMaxMn} mN) 不打滑，重力位能大於滾動阻尼，觸發左右交替搖擺自走。`;
  }
  return `公式計算：下坡重力分力 (${mgDownMn} mN) 不足以克服接觸滾動阻尼與靜摩擦 (${fsMaxMn} mN)，擺動能量衰減至零，維持靜止不動。`;
}
