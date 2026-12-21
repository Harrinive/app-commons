/**
 * Physical indoor/window breeze model for Monstera leaf shadows:
 * - Ornstein-Uhlenbeck ambient drift + occasional smooth asymmetric gusts
 * - Per-leaf coupled 2-DOF damped cantilever oscillator (petiole sway + lagging blade flex)
 * - Slow passing-cloud irradiance modulation
 */

export type LeafOscillatorParams = {
    /** Natural angular frequency of stem sway (rad/s); larger leaves sway slower. */
    omegaStem: number;
    /** Damping ratio of stem sway (underdamped ~0.36–0.55 for botanical grace). */
    zetaStem: number;
    /** Wind coupling gain for this leaf. */
    gain: number;
    /** Natural angular frequency of secondary blade bend (rad/s). */
    omegaBlade: number;
    /** Damping ratio of secondary blade bend. */
    zetaBlade: number;
    /** Spatial delay phase (s) so gusts sweep organically across the plant. */
    lagSec: number;
};

export type LeafMotionState = {
    /** Stem angular deflection (rad). */
    theta: number;
    /** Stem angular velocity (rad/s). */
    thetaVel: number;
    /** Secondary blade curvature flex (dimensionless). */
    bladeFlex: number;
    /** Secondary blade flex velocity (1/s). */
    bladeVel: number;
    /** Gentle aerodynamic torsional roll about the petiole/midrib (rad). */
    torsion?: number;
    /** Torsional angular velocity (rad/s). */
    torsionVel?: number;
    /** Independent slow per-leaf local air-eddy offset. */
    eddy?: number;
    /** Gentle lobe-edge micro-flutter phase. */
    flutterPhase: number;
    /** Instantaneous lobe flutter amplitude. */
    flutterAmp: number;
};

export type BreezeProfile = 'default' | 'monstera';

const WIND_HISTORY_LEN = 256;
const WIND_HISTORY_DT = 1 / 30;

/** Smooth asymmetric gust envelope on u in [0, 1]: gentle swell in, lingering decay out. */
export function gustEnvelope(u: number): number {
    if (u <= 0 || u >= 1) return 0;
    // Skewed beta-like pulse: peaks around u ≈ 0.30, normalized to max 1.0
    const raw = Math.pow(u, 1.65) * Math.pow(1 - u, 3.85);
    // Peak at u = 1.65 / 5.5 = 0.3
    const peak = Math.pow(0.3, 1.65) * Math.pow(0.7, 3.85);
    return raw / peak;
}

/** Slow, organic cloud transmittance in [1 - depth, 1]. */
export function cloudTransmittance(simTime: number, depth: number): number {
    if (depth <= 0) return 1;
    const clampedDepth = Math.max(0, Math.min(0.65, depth));
    // Incommensurate very slow harmonics (~37s, ~61s, ~97s) pushed toward mostly clear skies
    const w =
        0.52 * Math.sin(simTime * 0.168 + 0.7) +
        0.31 * Math.sin(simTime * 0.103 + 2.4) +
        0.17 * Math.cos(simTime * 0.064 - 0.9);
    // Only the dips below 0.15 create gentle passing-cloud softening
    const dip = Math.max(0, (0.15 - w) / 1.15);
    const smoothDip = dip * dip * (3 - 2 * dip);
    return 1 - clampedDepth * smoothDip;
}

export class BreezeSimulation {
    simTime = 0;
    /** Current Ornstein-Uhlenbeck ambient air current. */
    private ou = 0;
    private gustAge = 0;
    private gustDuration = 0;
    private gustStrength = 0;
    private nextGustTime = 4.5;
    private history = new Float32Array(WIND_HISTORY_LEN);
    private historyHead = 0;
    private historyAccum = 0;
    readonly leaves: LeafMotionState[];

    constructor(
        private readonly params: readonly LeafOscillatorParams[],
        private readonly random: () => number = Math.random,
        private readonly profile: BreezeProfile = 'default'
    ) {
        if (profile === 'monstera') {
            this.nextGustTime = 3.2 + this.random() * 4.2;
        }
        this.leaves = params.map((_, i) => ({
            theta: 0,
            thetaVel: 0,
            bladeFlex: 0,
            bladeVel: 0,
            torsion: 0,
            torsionVel: 0,
            eddy: 0,
            flutterPhase: i * 1.9,
            flutterAmp: 0
        }));
    }

    private sampleNormal(): number {
        const u1 = Math.max(1e-7, this.random());
        const u2 = this.random();
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    }

    private sampleDelayedWind(lagSec: number): number {
        const stepsBack = Math.max(0, Math.min(WIND_HISTORY_LEN - 2, lagSec / WIND_HISTORY_DT));
        const i0 = Math.floor(stepsBack);
        const frac = stepsBack - i0;
        const idx0 = (this.historyHead - i0 + WIND_HISTORY_LEN) % WIND_HISTORY_LEN;
        const idx1 = (this.historyHead - i0 - 1 + WIND_HISTORY_LEN) % WIND_HISTORY_LEN;
        return this.history[idx0] * (1 - frac) + this.history[idx1] * frac;
    }

    /** Current instantaneous breeze driving force (signed). */
    currentWind(): number {
        return this.history[this.historyHead];
    }

    /** Trigger a deterministic gust (useful for testing or gentle interaction). */
    injectGust(strength: number, duration = 6.5): void {
        this.gustAge = 0;
        this.gustDuration = Math.max(1, duration);
        this.gustStrength = strength;
    }

    step(dt: number, windScale: number): void {
        if (dt <= 0) return;
        const clampedDt = Math.min(dt, 0.05);
        this.simTime += clampedDt;

        const isMonstera = this.profile === 'monstera';

        // 1. Slow Ornstein-Uhlenbeck indoor air draft
        const tau = isMonstera ? 7.5 : 5.5;
        const sigma = isMonstera ? 0.16 : 0.22;
        const decay = Math.exp(-clampedDt / tau);
        const noiseStd = sigma * Math.sqrt(Math.max(0, 1 - decay * decay));
        this.ou = this.ou * decay + noiseStd * this.sampleNormal();

        // 2. Occasional smooth asymmetric gusts through an open window (calm pauses, yet visibly alive if watched)
        let gust = 0;
        if (this.gustDuration > 0) {
            this.gustAge += clampedDt;
            if (this.gustAge >= this.gustDuration) {
                this.gustDuration = 0;
                this.gustStrength = 0;
                this.nextGustTime = isMonstera
                    ? this.simTime + 6.5 + this.random() * 9.5
                    : this.simTime + 8 + this.random() * 11;
            } else {
                gust = this.gustStrength * gustEnvelope(this.gustAge / this.gustDuration);
            }
        } else if (this.simTime >= this.nextGustTime && windScale > 0.01) {
            if (isMonstera) {
                const sign = this.random() < 0.68 ? 1 : -0.65;
                this.injectGust(sign * (0.46 + this.random() * 0.48), 6.8 + this.random() * 4.2);
            } else {
                const sign = this.random() < 0.72 ? 1 : -0.6;
                this.injectGust(sign * (0.45 + this.random() * 0.55), 5.2 + this.random() * 4.5);
            }
        }

        // Gentle slow thermal drift (periods ~26s & ~45s for Monstera) — non-distracting while reading, alive when watched
        const thermalDrift = isMonstera
            ? 0.085 * Math.sin(this.simTime * 0.24 + 0.4) + 0.05 * Math.sin(this.simTime * 0.14 - 1.2)
            : 0.16 * Math.sin(this.simTime * 0.43 + 0.4) + 0.09 * Math.sin(this.simTime * 0.27 - 1.2);

        const totalWind = (this.ou + gust + thermalDrift) * windScale;

        this.historyAccum += clampedDt;
        if (this.historyAccum >= WIND_HISTORY_DT) {
            const ticks = Math.min(4, Math.floor(this.historyAccum / WIND_HISTORY_DT));
            this.historyAccum -= ticks * WIND_HISTORY_DT;
            for (let k = 0; k < ticks; k++) {
                this.historyHead = (this.historyHead + 1) % WIND_HISTORY_LEN;
                this.history[this.historyHead] = totalWind;
            }
        } else {
            this.history[this.historyHead] = totalWind;
        }

        const eddyDecay = isMonstera ? Math.exp(-clampedDt / 6.8) : 0;
        const eddyStd = isMonstera ? 0.145 * Math.sqrt(Math.max(0, 1 - eddyDecay * eddyDecay)) : 0;

        // 3. Coupled damped cantilever integration (semi-implicit Euler)
        for (let i = 0; i < this.leaves.length; i++) {
            const p = this.params[i];
            const s = this.leaves[i];
            const sharedWind = this.sampleDelayedWind(p.lagSec);

            if (isMonstera) {
                // Independent slow local air eddy so leaves never march in lockstep
                const prevEddy = s.eddy ?? 0;
                const nextEddy = windScale > 0.001 ? prevEddy * eddyDecay + eddyStd * this.sampleNormal() : 0;
                s.eddy = nextEddy;
                const localWind = sharedWind + nextEddy * windScale;

                // Normalize drive by ω²: gentle ~1° ambient breathing, ~3° smooth gust excursion
                const wStemSq = p.omegaStem * p.omegaStem;
                const stemDrive = wStemSq * localWind * p.gain * 0.155;
                const thetaAcc = stemDrive - 2 * p.zetaStem * p.omegaStem * s.thetaVel - wStemSq * s.theta;
                s.thetaVel += thetaAcc * clampedDt;
                s.theta += s.thetaVel * clampedDt;

                // Heavy hanging blade lags gently behind stem acceleration + soft aerodynamic drag
                const wBladeSq = p.omegaBlade * p.omegaBlade;
                const bladeDrive = -thetaAcc * 0.48 + wBladeSq * localWind * p.gain * 0.085;
                const bladeAcc = bladeDrive - 2 * p.zetaBlade * p.omegaBlade * s.bladeVel - wBladeSq * s.bladeFlex;
                s.bladeVel += bladeAcc * clampedDt;
                s.bladeFlex += s.bladeVel * clampedDt;

                // Slow 3D torsional roll about midrib driven by asymmetric eddies & gusts
                const omegaTor = p.omegaStem * 1.15;
                const wTorSq = omegaTor * omegaTor;
                const zetaTor = 0.58;
                const asymWind = nextEddy * windScale * 1.3 + sharedWind * (i % 2 === 0 ? 0.48 : -0.4);
                const torDrive = wTorSq * asymWind * p.gain * 0.19;
                const tor = s.torsion ?? 0;
                const torVel = s.torsionVel ?? 0;
                const torAcc = torDrive - 2 * zetaTor * omegaTor * torVel - wTorSq * tor;
                s.torsionVel = torVel + torAcc * clampedDt;
                s.torsion = tor + s.torsionVel * clampedDt;

                // Thick leathery Monstera lobes stay calm in still air, softly flexing during passing gusts
                const targetFlutter = Math.min(0.008, Math.max(0, Math.abs(localWind) - 0.16) * p.gain * 0.01);
                s.flutterAmp += (targetFlutter - s.flutterAmp) * Math.min(1, clampedDt * 1.3);
                s.flutterPhase += clampedDt * (0.65 + Math.abs(localWind) * 0.5);
            } else {
                const stemDrive = sharedWind * p.gain * 0.085;
                const thetaAcc =
                    stemDrive - 2 * p.zetaStem * p.omegaStem * s.thetaVel - p.omegaStem * p.omegaStem * s.theta;

                s.thetaVel += thetaAcc * clampedDt;
                s.theta += s.thetaVel * clampedDt;

                // Secondary blade flex lags behind stem acceleration + direct aerodynamic drag
                const bladeDrive = -thetaAcc * 0.42 + sharedWind * p.gain * 0.065;
                const bladeAcc =
                    bladeDrive - 2 * p.zetaBlade * p.omegaBlade * s.bladeVel - p.omegaBlade * p.omegaBlade * s.bladeFlex;

                s.bladeVel += bladeAcc * clampedDt;
                s.bladeFlex += s.bladeVel * clampedDt;

                // Subtle lobe flutter scales smoothly with instantaneous air speed
                const targetFlutter = Math.min(0.032, Math.abs(sharedWind) * p.gain * 0.018);
                s.flutterAmp += (targetFlutter - s.flutterAmp) * Math.min(1, clampedDt * 2.5);
                s.flutterPhase += clampedDt * (1.55 + Math.abs(sharedWind) * 1.1);
            }
        }
    }

    /** Run quiet warm-up ticks so the plant starts alive in mid-breeze on first frame. */
    warmUp(seconds = 6, windScale = 0.78): void {
        const dt = 1 / 30;
        const steps = Math.max(1, Math.round(seconds / dt));
        for (let i = 0; i < steps; i++) {
            this.step(dt, windScale);
        }
    }
}
