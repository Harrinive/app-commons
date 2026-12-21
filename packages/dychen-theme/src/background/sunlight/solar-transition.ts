/**
 * Continuous dusk / dawn theme transition lighting curve.
 * Inspired by sunlit.pages.dev (independent clocks for linear wall color keyframes, heavy-tail
 * cubic-bezier single-layer shadow glide, and slow eye-adaptation opacity settling; brisker
 * cool-silver sunrise) and sunlit.place (unhurried peach golden-hour warmth + matte plaster grain).
 *
 * Key physical invariant: ONE unbroken, monotonic shadow pose glides directly between steady day
 * and a softly elongated, slanted moonlit night pose (zero vanish, zero teleport, zero direction
 * reversal), while daytime shadow and nighttime moonlight cross-fade smoothly across [0.42, 0.72].
 */

import { raySlopeFromAngles, type RaySlope } from './projection';

export type Rgb = [number, number, number];

export type SolarDirection = 'to-dark' | 'to-light';

/** Sunrise wall color lifts briskly & airily compared to sunset (like sunlit.pages.dev 1.0s vs 1.7s). */
export const SUNRISE_DURATION_RATIO = 0.72;

/** Decoupled channel duration multipliers relative to base sunset `transitionSec`. */
const POSE_DURATION_MUL_DUSK = 1.2;
const POSE_DURATION_MUL_DAWN = 1.05;
const OPACITY_DURATION_MUL_DUSK = 1.65;
const OPACITY_DURATION_MUL_DAWN = 1.35;

export function transitionDurationForDirection(baseSec: number, toDark: boolean): number {
    const safe = Math.max(0.25, baseSec);
    return toDark ? safe : Math.max(0.25, safe * SUNRISE_DURATION_RATIO);
}

/** Generous twilight cross-fade bounds sharing ONE continuous monotonic ray (zero silhouette jump). */
export const NIGHT_LIGHT_START_PHASE = 0.42;
export const DAY_SHADOW_END_PHASE = 0.72;

export type SolarClocks = {
    /** Independent shadow-geometry clock in [0, 1] (0 = afternoon pose, 1 = slanted moonlit pose). */
    posePhase?: number;
    /** Independent slow eye-adaptation opacity clock in [0, 1]. */
    opacityPhase?: number;
};

export type SolarLightingFrame = {
    /** Wall color phase: 0 = full light mode, 1 = full dark mode. */
    nightPhase: number;
    /** Shadow geometry pose phase: 0 = upright afternoon, 1 = elongated slanted moonlit pose. */
    posePhase: number;
    /** 0 at steady light/dark, >0 while actively sweeping through dusk or dawn. */
    transitionWeight: number;
    /** Representative mid-wall color used during transitions (kept for compatibility/tests). */
    wallRgb: Rgb;
    /** Warm sun-side stop of the diagonal twilight gradient. */
    wallWarmRgb: Rgb;
    /** Cooler shaded-corner stop of the diagonal twilight gradient. */
    wallCoolRgb: Rgb;
    /** Normalized gradient endpoints (warm side → cool side) rotating subtly across dusk/dawn. */
    gradFrom: readonly [number, number];
    gradTo: readonly [number, number];
    /** Alpha for diagonal wall gradient (0 at exact steady state so CSS --bg-main shows natively). */
    wallAlpha: number;
    /** Drifting low-angle atmospheric bounce bloom (warm amber at dusk, soft rose-peach at dawn). */
    glowRgb: Rgb;
    glowAlpha: number;
    glowCenter: readonly [number, number];
    glowRadius: number;
    /** Warm direct sunlit window-patch highlight color & peak alpha. */
    sunBeamRgb: Rgb;
    sunBeamAlpha: number;
    /** Afternoon/dusk plant shadow umbra tint & peak alpha (scaled by tuning.opacity). */
    shadowRgb: Rgb;
    shadowAlpha: number;
    /** Subtle warm optical chromatic fringe along the shadow penumbra edge. */
    rimRgb: Rgb;
    rimAlpha: number;
    /** True 3D parallel ray slope for casting afternoon/dusk/morning shadows onto wall z = 0. */
    dayRay: RaySlope;
    /** Slightly steeper 3D ray slope for night window moonlight. */
    nightRay: RaySlope;
    /** Which physical light source owns `activeRay` right now (switches in silent twilight gap). */
    useNightRay: boolean;
    /** Additional 2D window aperture drift as sun dips low across the horizon. */
    apertureShiftX: number;
    apertureShiftY: number;
    /** Daytime optical softness multiplier (exact 1.0 at p=0; expands smoothly into twilight haze). */
    extraSoftness: number;
    /** Night optical softness multiplier (starts hazy at moonrise, focuses calmly to 1.08 at p=1). */
    nightSoftness: number;
    /** Quiet darkroom moonlight tint & peak lift alpha over #1c1814. */
    nightLightRgb: Rgb;
    nightLightAlpha: number;
    /** How deeply foliage & mullions block the night window patch (0..1). */
    nightOcclusionStrength: number;
    /** Subtle ambient shade outside the sunlit window opening during daytime. */
    roomShadeAlpha: number;
    /** Convenience scalar measuring how elongated the afternoon shadow is relative to base (≥ 1). */
    stretchX: number;
    /** Right-edge-anchored horizontal shadow elongation across the wall (exact 1.0 at steady p=0/1). */
    shadowStretchX: number;
    /** Upward-left diagonal shadow slant as low sun climbs the wall (exact 0.0 at steady p=0/1). */
    shadowShearY: number;
};

type ColorStop = { t: number; rgb: Rgb };

const LIGHT_BG: Rgb = [247, 243, 238]; // #f7f3ee
const DARK_BG: Rgb = [28, 24, 20]; // #1c1814

/**
 * Sunset (light → dark): diagonal warm-vs-cool split (gently muted for literary paper feel).
 * Warm side glides: ivory → blush peach → soft warm apricot → muted terracotta-copper
 * → warm ember umber → espresso #1c1814.
 */
const DUSK_WARM_STOPS: readonly ColorStop[] = [
    { t: 0.0, rgb: LIGHT_BG },
    { t: 0.16, rgb: [246, 233, 217] },
    { t: 0.34, rgb: [226, 187, 150] },
    { t: 0.5, rgb: [158, 114, 80] },
    { t: 0.66, rgb: [84, 60, 48] },
    { t: 0.84, rgb: [39, 31, 26] },
    { t: 1.0, rgb: DARK_BG }
];

/**
 * Sunset cool side (shaded room corner opposite the lingering glow):
 * ivory → soft warm beige → muted taupe → dusty plum-slate charcoal → deep espresso #1c1814.
 */
const DUSK_COOL_STOPS: readonly ColorStop[] = [
    { t: 0.0, rgb: LIGHT_BG },
    { t: 0.16, rgb: [237, 226, 214] },
    { t: 0.34, rgb: [184, 158, 141] },
    { t: 0.5, rgb: [80, 68, 69] },
    { t: 0.66, rgb: [44, 38, 40] },
    { t: 0.84, rgb: [31, 27, 24] },
    { t: 1.0, rgb: DARK_BG }
];

/**
 * Sunrise (dark → light): noticeably fresher & airier than sunset.
 * Warm side (window / right-upper) greets soft blush rose-peach first light before warming to ivory.
 */
const DAWN_WARM_STOPS: readonly ColorStop[] = [
    { t: 0.0, rgb: LIGHT_BG },
    { t: 0.18, rgb: [248, 236, 221] },
    { t: 0.36, rgb: [239, 210, 187] },
    { t: 0.52, rgb: [182, 149, 134] },
    { t: 0.68, rgb: [82, 71, 69] },
    { t: 0.86, rgb: [39, 34, 32] },
    { t: 1.0, rgb: DARK_BG }
];

/**
 * Sunrise cool side (opposite wall): lifts through quiet cool silver-slate morning air into pale linen.
 */
const DAWN_COOL_STOPS: readonly ColorStop[] = [
    { t: 0.0, rgb: LIGHT_BG },
    { t: 0.18, rgb: [238, 235, 230] },
    { t: 0.36, rgb: [212, 207, 203] },
    { t: 0.52, rgb: [122, 121, 126] },
    { t: 0.68, rgb: [56, 56, 62] },
    { t: 0.86, rgb: [33, 31, 31] },
    { t: 1.0, rgb: DARK_BG }
];

const SHADOW_AFTERNOON: Rgb = [118, 104, 89];
const SHADOW_GOLDEN_DUSK: Rgb = [112, 80, 58];
const SHADOW_MORNING_DAWN: Rgb = [108, 96, 94];
const SHADOW_TWILIGHT: Rgb = [48, 36, 32];

const BEAM_AFTERNOON: Rgb = [255, 250, 241];
const BEAM_DUSK: Rgb = [252, 208, 158];
const BEAM_DAWN: Rgb = [255, 226, 202];

const GLOW_DUSK_EARLY: Rgb = [246, 208, 166];
const GLOW_DUSK_COPPER: Rgb = [196, 138, 92];
const GLOW_DAWN_PEACH: Rgb = [245, 212, 189];

const RIM_AFTERNOON: Rgb = [228, 188, 140];
const RIM_GOLDEN_DUSK: Rgb = [232, 168, 114];
const RIM_DAWN: Rgb = [238, 198, 170];

/** Calm, low-saturation silvery-warm moonlight that harmonizes with espresso #1c1814 & cream #ebe4d8. */
const NIGHT_MOONLIGHT: Rgb = [206, 206, 200];

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function pchipSlope(stops: readonly ColorStop[], index: number, channel: 0 | 1 | 2): number {
    const n = stops.length;
    if (n < 2) return 0;
    const secant = (i: number) =>
        (stops[i + 1].rgb[channel] - stops[i].rgb[channel]) / Math.max(1e-6, stops[i + 1].t - stops[i].t);
    if (index === 0) return secant(0);
    if (index === n - 1) return secant(n - 2);
    const d0 = secant(index - 1);
    const d1 = secant(index);
    if (d0 * d1 <= 0) return 0;
    const h0 = stops[index].t - stops[index - 1].t;
    const h1 = stops[index + 1].t - stops[index].t;
    const w0 = 2 * h1 + h0;
    const w1 = h1 + 2 * h0;
    return (w0 + w1) / (w0 / d0 + w1 / d1);
}

type CompiledStops = {
    t: Float64Array;
    r: Float64Array;
    g: Float64Array;
    b: Float64Array;
    mr: Float64Array;
    mg: Float64Array;
    mb: Float64Array;
};

function compileStops(stops: readonly ColorStop[]): CompiledStops {
    const n = stops.length;
    const t = new Float64Array(n);
    const r = new Float64Array(n);
    const g = new Float64Array(n);
    const b = new Float64Array(n);
    const mr = new Float64Array(n);
    const mg = new Float64Array(n);
    const mb = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        t[i] = stops[i].t;
        r[i] = stops[i].rgb[0];
        g[i] = stops[i].rgb[1];
        b[i] = stops[i].rgb[2];
        mr[i] = pchipSlope(stops, i, 0);
        mg[i] = pchipSlope(stops, i, 1);
        mb[i] = pchipSlope(stops, i, 2);
    }
    return { t, r, g, b, mr, mg, mb };
}

const COMPILED_DUSK_WARM = compileStops(DUSK_WARM_STOPS);
const COMPILED_DUSK_COOL = compileStops(DUSK_COOL_STOPS);
const COMPILED_DAWN_WARM = compileStops(DAWN_WARM_STOPS);
const COMPILED_DAWN_COOL = compileStops(DAWN_COOL_STOPS);

/** Monotone cubic Hermite (PCHIP) stop interpolation: C1-smooth across stops without pulsing or overshoot. */
function sampleStops(stops: CompiledStops, t: number): Rgb {
    const u = clamp01(t);
    const ts = stops.t;
    const last = ts.length - 1;
    for (let i = 0; i < last; i++) {
        const tb = ts[i + 1];
        if (u <= tb) {
            const ta = ts[i];
            const h = Math.max(1e-6, tb - ta);
            const s = (u - ta) / h;
            const s2 = s * s;
            const s3 = s2 * s;
            const h00 = 2 * s3 - 3 * s2 + 1;
            const h10 = (s3 - 2 * s2 + s) * h;
            const h01 = -2 * s3 + 3 * s2;
            const h11 = (s3 - s2) * h;
            const vr = h00 * stops.r[i] + h10 * stops.mr[i] + h01 * stops.r[i + 1] + h11 * stops.mr[i + 1];
            const vg = h00 * stops.g[i] + h10 * stops.mg[i] + h01 * stops.g[i + 1] + h11 * stops.mg[i + 1];
            const vb = h00 * stops.b[i] + h10 * stops.mb[i] + h01 * stops.b[i + 1] + h11 * stops.mb[i + 1];
            return [
                vr < 0 ? 0 : vr > 255 ? 255 : vr,
                vg < 0 ? 0 : vg > 255 ? 255 : vg,
                vb < 0 ? 0 : vb > 255 ? 255 : vb
            ];
        }
    }
    return [stops.r[last], stops.g[last], stops.b[last]];
}

/** Smooth C2 quintic easing (exported helper). */
export function smootherstep(t: number): number {
    const u = clamp01(t);
    return u * u * u * (u * (u * 6 - 15) + 10);
}

/**
 * Symmetric harmonic ease-in-out (exported helper; note non-zero terminal deceleration a(1) = -π²/2).
 */
export function easeInOutSine(t: number): number {
    const u = clamp01(t);
    return 0.5 - 0.5 * Math.cos(Math.PI * u);
}

/** Solve unit CSS cubic-bezier(x1, y1, x2, y2) at normalized time t in [0, 1]. */
export function solveCubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
    const xTarget = clamp01(t);
    if (xTarget <= 0) return 0;
    if (xTarget >= 1) return 1;
    let u = xTarget;
    for (let i = 0; i < 16; i++) {
        const m = 1 - u;
        const x = 3 * m * m * u * x1 + 3 * m * u * u * x2 + u * u * u;
        const err = x - xTarget;
        if (Math.abs(err) < 1e-7) break;
        const dx = 3 * m * m * x1 + 6 * m * u * (x2 - x1) + 3 * u * u * (1 - x2);
        if (dx <= 1e-7) break;
        u = clamp01(u - err / dx);
    }
    const m = 1 - u;
    return clamp01(3 * m * m * u * y1 + 3 * m * u * u * y2 + u * u * u);
}

/**
 * Steady near-linear wall color progression so sunset golden hour & dawn silver air unfold evenly
 * across the entire transition (never compressed into a frantic flash).
 */
export function easeWallProgression(t: number): number {
    const u = clamp01(t);
    return 0.82 * u + 0.18 * easeInOutSine(u);
}

/**
 * Heavy-tail cubic-bezier(0.40, 0.06, 0.00, 1.00) shadow pose glide (inspired by sunlit.pages.dev):
 * - Immediate, gentle, unhurried initial breath on click (no dead lag).
 * - Smooth mid-twilight sweep without violent whipping.
 * - Long ~70% steady constant-ratio (~0.78×) deceleration tail reaching exact v(1) = 0 straight into breeze.
 */
export function easeSolarGlide(t: number): number {
    return solveCubicBezier(0.4, 0.06, 0.0, 1.0, t);
}

/** Slow CSS `ease` curve for asynchronous eye-adaptation opacity settling past geometric stop. */
function easeOpacityBreath(t: number): number {
    return solveCubicBezier(0.25, 0.1, 0.25, 1.0, t);
}

/** Smooth quartic bell curve centered at `center` with half-width `width`. */
function smoothBell(t: number, center: number, width: number): number {
    const d = (t - center) / width;
    if (Math.abs(d) >= 1) return 0;
    const x = 1 - d * d;
    return x * x;
}

/**
 * Evaluate continuous physical lighting state at `nightPhase` in [0, 1].
 * `sunAngleDeg` offsets the horizontal solar oblique angle (-25..+25 deg).
 */
export function evaluateSolarLighting(
    rawNightPhase: number,
    direction: SolarDirection,
    breatheTime: number,
    nightGlowSetting: number,
    cloudFactor = 1,
    sunAngleDeg = 0,
    clocks?: SolarClocks
): SolarLightingFrame {
    const p = clamp01(rawNightPhase);
    const poseP = clamp01(clocks?.posePhase ?? p);
    const opacityP = clamp01(clocks?.opacityPhase ?? p);
    const isDusk = direction === 'to-dark';

    const wallWarmRgb = sampleStops(isDusk ? COMPILED_DUSK_WARM : COMPILED_DAWN_WARM, p);
    const wallCoolRgb = sampleStops(isDusk ? COMPILED_DUSK_COOL : COMPILED_DAWN_COOL, p);
    // Representative mid-wall tone (weighted slightly toward lit center)
    const wallRgb = lerpRgb(wallCoolRgb, wallWarmRgb, 0.56);

    // Keep wall gradient fully opaque across the active transition (0 < p < 1) so body's CSS
    // --bg-main never leaks through while finishing; endpoint stops match #f7f3ee & #1c1814 exactly.
    const transitionWeight = Math.sin(Math.PI * p);
    const wallAlpha = p <= 0.0001 || p >= 0.9999 ? 0 : 1;

    // At dusk: warm golden glow starts near upper-right window and sweeps deeply across toward upper-left
    // as the setting sun grazes the opposite wall, while cool dusk shadow rises from lower-right!
    // At dawn: soft peach first light glows along right/upper-right while cool silver air fills the left.
    // Smooth unclamped sweeps over the full [0, 1] phase (no hard slope kink at p = 0.78).
    const invP = 1 - p;
    const duskSweep = 1 - invP * invP;
    const coolSweep = p * p * (3 - 2 * p);
    const gradFrom: readonly [number, number] = isDusk
        ? [lerp(0.88, 0.08, duskSweep), lerp(0.1, 0.2, p)]
        : [lerp(0.9, 0.84, p), lerp(0.14, 0.36, p)];
    const gradTo: readonly [number, number] = isDusk
        ? [lerp(0.12, 0.94, coolSweep), lerp(0.92, 0.9, p)]
        : [lerp(0.1, 0.08, p), lerp(0.88, 0.78, p)];

    // Golden-hour (dusk) / morning-peach (dawn) envelopes — strictly zero at p = 0 and p = 1
    const golden = isDusk ? smoothBell(p, 0.34, 0.34) : smoothBell(p, 0.3, 0.29);
    const copperPeak = isDusk ? smoothBell(p, 0.49, 0.29) : 0;

    // Atmospheric drifting bounce glow layered gently atop the diagonal wall gradient
    const glowRgb = isDusk
        ? lerpRgb(GLOW_DUSK_EARLY, GLOW_DUSK_COPPER, clamp01(p * 1.45))
        : GLOW_DAWN_PEACH;
    const glowAlpha = isDusk
        ? (0.18 * golden + 0.21 * copperPeak) * (0.78 + 0.22 * cloudFactor)
        : 0.16 * smoothBell(p, 0.36, 0.3) * (0.82 + 0.18 * cloudFactor);
    const glowCenter: readonly [number, number] = isDusk
        ? [lerp(0.76, 0.12, duskSweep), lerp(0.24, 0.34, p)]
        : [lerp(0.86, 0.72, p), lerp(0.22, 0.38, p)];
    const glowRadius = isDusk ? lerp(0.68, 0.86, copperPeak) : 0.74;

    // Direct sun presence fades out smoothly over [0, DAY_SHADOW_END_PHASE] with a gentle slow
    // eye-adaptation bloom tail on `opacityP` during sunrise (exact 1.0 at steady day, 0 at night).
    const dayFade = p >= DAY_SHADOW_END_PHASE ? 0 : smootherstep(1 - p / DAY_SHADOW_END_PHASE);
    const dayBreathTail = isDusk ? 1 : lerp(0.86, 1, 1 - opacityP);
    const sunPresence = dayFade * dayBreathTail;

    const beamTarget = isDusk ? BEAM_DUSK : BEAM_DAWN;
    const sunBeamRgb = lerpRgb(BEAM_AFTERNOON, beamTarget, clamp01(golden * 0.85 + copperPeak * 0.45));
    const sunBeamAlpha =
        p >= DAY_SHADOW_END_PHASE
            ? 0
            : (0.42 * sunPresence + 0.16 * golden * Math.min(1, dayFade * 2.0)) *
              (0.68 + 0.32 * cloudFactor);

    // Shadow umbra warms into rich amber-brown at sunset, stays cooler muted slate-taupe at dawn
    const shadowMidTarget = isDusk ? SHADOW_GOLDEN_DUSK : SHADOW_MORNING_DAWN;
    const shadowWarm = lerpRgb(SHADOW_AFTERNOON, shadowMidTarget, clamp01(golden * 0.92 + copperPeak * 0.35));
    const shadowRgb = lerpRgb(shadowWarm, SHADOW_TWILIGHT, easeInOutSine(clamp01((p - 0.36) / 0.34)));
    // Slight golden-hour richness (matching sunlit.place) before cross-fading smoothly into moonlight
    const shadowRichness = isDusk ? 1 + 0.18 * golden : 1 + 0.06 * golden;
    const shadowAlpha = p >= DAY_SHADOW_END_PHASE ? 0 : 0.24 * sunPresence * shadowRichness * cloudFactor;

    // Warm optical chromatic fringe right along the penumbra edge
    const rimRgb = lerpRgb(RIM_AFTERNOON, isDusk ? RIM_GOLDEN_DUSK : RIM_DAWN, clamp01(golden + copperPeak * 0.5));
    const rimAlpha =
        p >= DAY_SHADOW_END_PHASE
            ? 0
            : (0.018 * sunPresence + (isDusk ? 0.068 : 0.04) * golden * Math.min(1, dayFade * 2.4)) * cloudFactor;

    // ONE unbroken, monotonic 3D shadow pose gliding directly between crisp afternoon sunlight (poseP = 0)
    // and softly elongated, slanted low-moonlight silhouette (poseP = 1) — zero vanish, zero teleport,
    // zero direction reversal (matching sunlit.pages.dev & sunlit.place continuous transform model).
    const angleRad = (sunAngleDeg * Math.PI) / 180;
    const baseRay = raySlopeFromAngles(0.52, 0.58 + angleRad * 0.6);
    const nightEndRay = raySlopeFromAngles(0.25, 0.95 + angleRad * 0.5);
    const unifiedRay: RaySlope = {
        slopeX: lerp(baseRay.slopeX, nightEndRay.slopeX, poseP),
        slopeY: lerp(baseRay.slopeY, nightEndRay.slopeY, poseP)
    };
    const dayRay = unifiedRay;
    const nightRay = unifiedRay;
    const baseMag = Math.hypot(baseRay.slopeX, baseRay.slopeY) || 1;
    const activeMag = Math.hypot(unifiedRay.slopeX, unifiedRay.slopeY);
    const stretchX = Math.max(1, activeMag / baseMag);

    // Seamless wall-plane oblique elongation & upward-left slant anchored at right edge (u = 1).
    // Exact identity (1, 0) at steady day (poseP = 0); gently elongated & slanted (1.30, 0.13) at night.
    const shadowStretchX = 1 + poseP * 0.3;
    const shadowShearY = poseP * 0.13;

    // Night moonlight cross-fades cleanly in over [NIGHT_LIGHT_START_PHASE, 1.0] on the SAME ray,
    // plus a slow dark-adaptation breath tail on `opacityP` so lighting keeps settling past geometric stop.
    const moonU = clamp01((p - NIGHT_LIGHT_START_PHASE) / (1 - NIGHT_LIGHT_START_PHASE));
    const moonFade = p <= NIGHT_LIGHT_START_PHASE ? 0 : smootherstep(moonU);
    const moonBreathTail = isDusk ? lerp(0.76, 1, opacityP) : 1;
    const moonProgress = moonFade * moonBreathTail;

    const useNightRay = p >= (NIGHT_LIGHT_START_PHASE + DAY_SHADOW_END_PHASE) * 0.5;

    const apertureShiftX = -poseP * 0.18 - (sunAngleDeg / 50) * 0.07;
    const apertureShiftY = -poseP * 0.04;

    // Single unified continuous optical softness (zero jump at cross-fade):
    // exact 1.0 at steady day, gentle atmospheric haze swell at twilight, exact 1.08 at steady night.
    const duskHaze = smoothBell(p, 0.52, 0.48);
    const unifiedSoftness = lerp(1.0, 1.08, poseP) + (isDusk ? 0.34 : 0.18) * duskHaze;
    const extraSoftness = unifiedSoftness;
    const nightSoftness = unifiedSoftness;

    // Slow peaceful breathing (~19s + ~31s incommensurate drift, like faint night haze)
    const breath =
        0.84 +
        0.11 * Math.sin(breatheTime * 0.33 + 0.4) +
        0.05 * Math.cos(breatheTime * 0.2 - 1.1);
    const nightLightAlpha =
        moonProgress * Math.max(0, nightGlowSetting) * breath * (0.78 + 0.22 * cloudFactor);
    const nightOcclusionStrength = 0.84;

    const roomShadeAlpha = p >= DAY_SHADOW_END_PHASE ? 0 : 0.052 * sunPresence * (0.7 + 0.3 * cloudFactor);

    return {
        nightPhase: p,
        posePhase: poseP,
        transitionWeight,
        wallRgb,
        wallWarmRgb,
        wallCoolRgb,
        gradFrom,
        gradTo,
        wallAlpha,
        glowRgb,
        glowAlpha,
        glowCenter,
        glowRadius,
        sunBeamRgb,
        sunBeamAlpha,
        shadowRgb,
        shadowAlpha,
        rimRgb,
        rimAlpha,
        dayRay,
        nightRay,
        useNightRay,
        apertureShiftX,
        apertureShiftY,
        extraSoftness,
        nightSoftness,
        nightLightRgb: NIGHT_MOONLIGHT,
        nightLightAlpha,
        nightOcclusionStrength,
        roomShadeAlpha,
        stretchX,
        shadowStretchX,
        shadowShearY
    };
}

type ClockChannel = {
    value: number;
    from: number;
    target: number;
    elapsed: number;
    duration: number;
    active: boolean;
};

function createChannel(initial: number, defaultDur: number): ClockChannel {
    return { value: initial, from: initial, target: initial, elapsed: 0, duration: defaultDur, active: false };
}

function resetChannel(ch: ClockChannel, nextTarget: number, durationSec: number, immediate: boolean): void {
    if (immediate || durationSec <= 0.02 || Math.abs(nextTarget - ch.value) < 1e-4) {
        ch.value = nextTarget;
        ch.from = nextTarget;
        ch.target = nextTarget;
        ch.elapsed = 0;
        ch.active = false;
        return;
    }
    ch.from = ch.value;
    ch.target = nextTarget;
    ch.elapsed = 0;
    const remaining = Math.abs(nextTarget - ch.from);
    ch.duration = Math.max(0.25, durationSec * (0.35 + 0.65 * remaining));
    ch.active = true;
}

function stepChannel(ch: ClockChannel, dt: number, ease: (t: number) => number): void {
    if (!ch.active || dt <= 0) return;
    ch.elapsed += dt;
    const raw = clamp01(ch.elapsed / ch.duration);
    ch.value = lerp(ch.from, ch.target, ease(raw));
    if (raw >= 1) {
        ch.value = ch.target;
        ch.active = false;
    }
}

/**
 * Stateful multi-clock driver tracking decoupled wall color, shadow geometry glide,
 * and slow eye-adaptation opacity settling on theme toggle.
 */
export class SolarTransitionState {
    private wall: ClockChannel;
    private pose: ClockChannel;
    private opacity: ClockChannel;
    private direction: SolarDirection;

    constructor(initialDark: boolean) {
        const init = initialDark ? 1 : 0;
        this.wall = createChannel(init, 2.2);
        this.pose = createChannel(init, 2.2 * POSE_DURATION_MUL_DUSK);
        this.opacity = createChannel(init, 2.2 * OPACITY_DURATION_MUL_DUSK);
        this.direction = initialDark ? 'to-dark' : 'to-light';
    }

    /**
     * Trigger a theme transition. `baseSunsetSec` is the user's `Dusk (s)` knob; sunrise
     * automatically derives its brisker wall lift and gentler layered settling durations.
     */
    setTarget(dark: boolean, baseSunsetSec: number, immediate = false): void {
        const nextTarget = dark ? 1 : 0;
        this.direction = dark ? 'to-dark' : 'to-light';
        const safeBase = Math.max(0.25, baseSunsetSec);
        const wallDur = transitionDurationForDirection(safeBase, dark);
        const poseDur = safeBase * (dark ? POSE_DURATION_MUL_DUSK : POSE_DURATION_MUL_DAWN);
        const opacityDur = safeBase * (dark ? OPACITY_DURATION_MUL_DUSK : OPACITY_DURATION_MUL_DAWN);
        resetChannel(this.wall, nextTarget, wallDur, immediate);
        resetChannel(this.pose, nextTarget, poseDur, immediate);
        resetChannel(this.opacity, nextTarget, opacityDur, immediate);
    }

    step(dt: number): void {
        if (dt <= 0) return;
        stepChannel(this.wall, dt, easeWallProgression);
        stepChannel(this.pose, dt, easeSolarGlide);
        stepChannel(this.opacity, dt, easeOpacityBreath);
    }

    getPhase(): number {
        return this.wall.value;
    }

    getPosePhase(): number {
        return this.pose.value;
    }

    getOpacityPhase(): number {
        return this.opacity.value;
    }

    getClocks(): SolarClocks {
        return { posePhase: this.pose.value, opacityPhase: this.opacity.value };
    }

    getDirection(): SolarDirection {
        return this.direction;
    }

    isWallTransitioning(): boolean {
        return this.wall.active;
    }

    isTransitioning(): boolean {
        return this.wall.active || this.pose.active || this.opacity.active;
    }
}
