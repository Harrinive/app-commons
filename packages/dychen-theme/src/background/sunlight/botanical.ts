/**
 * Seeded procedural 3D botanical silhouette generators for sunlit window shadows:
 * 1. Potted Monstera deliciosa — upward-growing fountain of petioles from bottom-right pot,
 *    natural maturity hierarchy (solid heart baby leaves → 1-2 split young → broad irregular
 *    mature leaves with developmental apoptosis slits & oval perforations), true 3D pose & cup.
 * 2. Courtyard Tree Branch (olive / ficus feel) — tapering Bezier boughs arching down-left
 *    from top-right with alternate phyllotaxis & 3D varied ovate-lanceolate leaves.
 * 3. Teahouse Bamboo Stand — slender jointed arching culms rising from bottom-right with
 *    node twig sprays & 3D fanning clusters of narrow lanceolate bamboo leaves.
 * 4. Sheer Linen Curtain — hanging vertical translucent folds billowing softly from top to hem.
 */

import { createSeededRng, randInt, randRange, type Rng } from './prng';
import {
    buildLeafBasis,
    projectPointToWall,
    type LeafBasis3D,
    type RaySlope
} from './projection';
import type { LeafMotionState, LeafOscillatorParams } from './wind';

/* -------------------------------------------------------------------------- */
/* 1. Potted Monstera deliciosa                                               */
/* -------------------------------------------------------------------------- */

/** Number of soft depth slices used for continuous per-pixel 3D Monstera penumbra blur. */
export const MONSTERA_DEPTH_SLICES = 6;

/** Canonical desktop `refDim / bh` ratio (`W/H >= 1.24 / 0.88 ≈ 1.41`). */
export const MONSTERA_BASE_REF_HEIGHT_RATIO = 1.24;

/**
 * Maximum vertical elongation of Monstera petioles (and inter-leaf vertical spacing)
 * relative to canonical desktop proportions when the viewport narrows into portrait.
 * Stretches proportionally across landscape/square viewports and caps around `W/H ≈ 1.0`
 * instead of reaching `~2.07×` uncapped on narrow phones.
 */
export const MONSTERA_MAX_STEM_STRETCH = 1.4;

/**
 * Smoothly derive the shared optical & foliage reference scale from buffer dimensions.
 * Matches `1.24 * bh` on wide desktops (`W/H >= 1.41`), tracks `0.88 * bw` through split
 * widths, and floors at `0.68 * bh` on tall portrait screens without a width-breakpoint jump.
 */
export function computeSunlightRefDim(bw: number, bh: number): number {
    return Math.max(bh * 0.68, Math.min(bw * 0.88, bh * MONSTERA_BASE_REF_HEIGHT_RATIO));
}

export type MonsteraViewportScale = {
    /** Smooth portrait blend in `[0, 1]` (`0` at `aspect >= 0.85`, `1` at `aspect <= 0.55`). */
    narrowBlend: number;
    /** Blade size multiplier transitioning smoothly from `1.0` (desktop) to `0.88` (portrait). */
    bladeMul: number;
    /** Slight rightward tuck transitioning smoothly from `0` (desktop) to `0.02` (portrait). */
    xShift: number;
    /** Bottom-anchored vertical layout scale (px) used for `potY`, `attachY`, and `stemBendY`. */
    yScale: number;
    /** Actual vertical stretch factor `yScale / baseH` relative to canonical desktop proportions. */
    stemStretch: number;
};

/**
 * Compute smooth, aspect-driven Monstera framing with capped vertical stem stretch.
 * On desktop viewports (`W/H >= 1.41`, `refDim = 1.24 * bh`), returns `yScale = bh`,
 * `bladeMul = 1`, `xShift = 0`, and `stemStretch = 1` (preserving PC composition identically).
 */
export function computeMonsteraViewportScale(
    bw: number,
    bh: number,
    refDim: number,
    maxStemStretch: number = MONSTERA_MAX_STEM_STRETCH
): MonsteraViewportScale {
    const aspect = bw / Math.max(1, bh);
    const t = Math.max(0, Math.min(1, (0.85 - aspect) / (0.85 - 0.55)));
    const narrowBlend = t * t * (3 - 2 * t);
    const bladeMul = 1 - 0.12 * narrowBlend;
    const xShift = 0.02 * narrowBlend;
    const baseH = (refDim * bladeMul) / MONSTERA_BASE_REF_HEIGHT_RATIO;
    const cap = Math.max(1, maxStemStretch);
    const yScale = Math.min(bh, baseH * cap);
    const stemStretch = baseH > 0 ? yScale / baseH : 1;
    return { narrowBlend, bladeMul, xShift, yScale, stemStretch };
}

/** Physical optical defaults for Monstera penumbra blur & indoor diffuse-light fill. */
export const MONSTERA_OPTICS_DEFAULTS = {
    /** Effective half-angular radius of diffused window sunlight (degrees). */
    sourceAngleDeg: 1.6,
    /** Physical standoff distance from wall z = 0 to the plant's local z = 0 frame (refDim units). */
    wallStandoff: 0.04,
    /** Upper bound of relative leaf depth z / refDim covered by the slice pyramid. */
    maxRelDepth: 0.56,
    /**
     * Indoor ambient / diffuse bounce fill factor k in fill(z) = 1 / (1 + k * zTotal).
     * 0 = harsh direct beam only (full umbra = 1.0); higher = softer luminous shadows that
     * lighten naturally as a leaf tilts or moves farther from the wall.
     */
    diffuseFill: 3.6
};

export type MonsteraSlit = {
    side: -1 | 1;
    /** Index of parent radiating lateral vein corridor (0 = basal-most). */
    corridor: number;
    /** Midrib root coordinate u of the vein corridor (v = 0). */
    uInner: number;
    /** Envelope parameter s ∈ (0, 1) where the corridor exits the blade margin. */
    sOuter: number;
    /** Outer exit point in uncurved leaf coords (vOuter > 0; mirrored by side). */
    uOuter: number;
    vOuter: number;
    /** Quadratic Bezier control point (vCtrl > 0) giving outward-then-forward vein sweep. */
    uCtrl: number;
    vCtrl: number;
    /** Start parameter t ∈ (0, 1) along the corridor where this open slit begins. */
    tStart: number;
    /** Half-width near inner rounded sinus (blade-length units). */
    gapInner: number;
    /** Half-width across mid-channel (blade-length units). */
    gapMid: number;
    /** Half-width right at outer blade exit (blade-length units). */
    gapOuter: number;
};

export type MonsteraHole = {
    side: -1 | 1;
    /** Index of parent radiating lateral vein corridor (0 = basal-most). */
    corridor: number;
    /** Rank along the corridor (0 = closest to midrib). */
    rank: number;
    /** True on young leaves when a closed hole replaces a slit; false when split off a mature slit. */
    replacesSlit: boolean;
    /** Same parent corridor Bezier geometry so holes lie strictly collinear with their slit. */
    uInner: number;
    uOuter: number;
    vOuter: number;
    uCtrl: number;
    vCtrl: number;
    /** Closed perforation parameter span [tStart, tEnd] ⊂ (0, 1) along the corridor. */
    tStart: number;
    tEnd: number;
    /** Peak half-width across the corridor (blade-length units). */
    halfWidth: number;
    /** Midpoint u in uncurved leaf coords. */
    u: number;
    /** Midpoint |v| in uncurved leaf coords. */
    v: number;
};

export type ProceduralMonsteraLeaf = {
    /** Pot base in normalized screen coords (x, y) and depth z (refDim units). */
    potX: number;
    potY: number;
    potZ: number;
    /** Blade attachment point (geniculum) in normalized coords & depth z. */
    attachX: number;
    attachY: number;
    attachZ: number;
    /** Mid-petiole arch control point offset (normalized). */
    stemBendX: number;
    stemBendY: number;
    stemBendZ: number;
    /** Blade length (sinus → apex) as fraction of viewport reference dimension. */
    bladeScale: number;
    /** Half-width relative to blade length (~0.45–0.52 juvenile heart → ~0.53–0.63 lush mature). */
    aspectWidth: number;
    /** Left/right width asymmetry factor (~0.92–1.08). */
    sideAsym: number;
    /** Basal cordate ear plunge below sinus u = 0 (blade-length units). */
    basalDepth: number;
    /** Left/right basal ear depth asymmetry factor (~0.90–1.10). */
    earAsym: number;
    /** Subtle acuminate drip-tip sharpness multiplier (~0.88–1.15). */
    apexSharpness: number;
    /** Subtle low-frequency organic margin wave seed. */
    wavePhase: number;
    waveAmp: number;
    /** 3D blade resting pose (radians). */
    yaw: number;
    pitch: number;
    roll: number;
    /** Resting 3D surface curvature (gravity droop, V-cup, subtle twist). */
    droop: number;
    cup: number;
    twist: number;
    /** Developmental maturity in [0, 1] (0 = solid baby heart, 1 = grand fenestrated). */
    maturity: number;
    /** Shadow density weight (farther leaves diffuse slightly softer). */
    weight: number;
    /** Organic apex curve bias. */
    midribCurve: number;
    slits: readonly MonsteraSlit[];
    holes: readonly MonsteraHole[];
    oscillator: LeafOscillatorParams;
};

type SlotTemplate = {
    attachX: [number, number];
    attachY: [number, number];
    attachZ: [number, number];
    bladeScale: [number, number];
    maturity: [number, number];
    /** Preferred blade pointing angle (rad; -π/2 = up, π = left, +π/2 = down). */
    yaw: [number, number];
    pitch: [number, number];
    roll: [number, number];
    weight: number;
};

/**
 * 8 stratified fountain-arching slots rising from an unseen pot at bottom-right.
 * Petioles rise upward and bend smoothly over at the geniculum so heavy blades nod/cascade
 * outward and downward under gravity (like a real potted Monstera beside a window),
 * separated in projected wall coordinates under oblique afternoon/moonlight rays.
 * Ordered by compositional priority so `Leaves` slider (3..8) adds graceful depth & scale variety.
 */
const MONSTERA_SLOTS: readonly SlotTemplate[] = [
    // 1. Hero mature leaf — rises high-right, arches over & nods gracefully down-left with subtle 3D roll tilt
    {
        attachX: [0.87, 0.94],
        attachY: [0.2, 0.29],
        attachZ: [0.09, 0.15],
        bladeScale: [0.31, 0.36],
        maturity: [0.85, 1.0],
        yaw: [2.25, 2.68], // nodding down-left (~129°..154°)
        pitch: [-0.28, 0.32],
        roll: [0.28, 0.52], // gentle guaranteed 3D roll so penumbra varies smoothly across the hero blade
        weight: 1.0
    },
    // 2. Tall high-crown tilted mature leaf — positioned cleanly ABOVE & RIGHT of S1, nodding out-left
    {
        attachX: [1.04, 1.12],
        attachY: [-0.04, 0.06],
        attachZ: [0.14, 0.22],
        bladeScale: [0.27, 0.33],
        maturity: [0.7, 0.94],
        yaw: [2.52, 2.96], // sweeping gracefully left and gently downward (~144°..170°)
        pitch: [0.1, 0.45],
        roll: [0.46, 0.84], // authentic oblique 3/4 turn
        weight: 1.0
    },
    // 3. Outer lower-left cascading adolescent leaf — long weeping arch below S1, clear of text column
    {
        attachX: [0.71, 0.79],
        attachY: [0.47, 0.56],
        attachZ: [0.13, 0.2],
        bladeScale: [0.22, 0.27],
        maturity: [0.42, 0.68],
        yaw: [1.98, 2.46], // cascading down-left (~113°..141°)
        pitch: [-0.3, 0.28],
        roll: [-0.68, -0.25],
        weight: 1.0
    },
    // 4. Small juvenile solid heart leaf — ZERO splits, short arching stem tucked in lower-center pocket
    {
        attachX: [0.85, 0.92],
        attachY: [0.55, 0.64],
        attachZ: [0.06, 0.12],
        bladeScale: [0.14, 0.185],
        maturity: [0.0, 0.14],
        yaw: [1.85, 2.58], // gently nodding down-left (~106°..148°)
        pitch: [-0.24, 0.32],
        roll: [-0.45, 0.45],
        weight: 1.0
    },
    // 5. Distant ultra-soft background mature leaf — airy depth wash tucked behind S1's left shoulder
    {
        attachX: [0.92, 1.0],
        attachY: [-0.14, -0.04],
        attachZ: [0.33, 0.44],
        bladeScale: [0.28, 0.34],
        maturity: [0.68, 0.92],
        yaw: [2.26, 2.74], // hanging down-left in the hazy background
        pitch: [0.12, 0.48],
        roll: [-0.78, -0.35],
        weight: 1.0
    },
    // 6. Right-side young asymmetric nodding leaf — counter-balances the fountain, hanging down / slightly right
    {
        attachX: [0.98, 1.05],
        attachY: [0.32, 0.41],
        attachZ: [0.11, 0.18],
        bladeScale: [0.19, 0.24],
        maturity: [0.24, 0.46],
        yaw: [1.18, 1.72], // drooping down / gently down-right (~68°..99°)
        pitch: [-0.28, 0.36],
        roll: [0.32, 0.72],
        weight: 1.0
    },
    // 7. Tiny low baby heart peeking out to the lower-left near the pot rim
    {
        attachX: [0.77, 0.85],
        attachY: [0.65, 0.74],
        attachZ: [0.1, 0.17],
        bladeScale: [0.12, 0.16],
        maturity: [0.0, 0.08],
        yaw: [2.15, 2.82], // softly nodding left-downward
        pitch: [-0.28, 0.3],
        roll: [-0.48, 0.48],
        weight: 1.0
    },
    // 8. Far high overhanging mature frond (when slider raised to 8)
    {
        attachX: [1.09, 1.18],
        attachY: [-0.28, -0.18],
        attachZ: [0.38, 0.48],
        bladeScale: [0.28, 0.35],
        maturity: [0.6, 0.88],
        yaw: [2.32, 2.86],
        pitch: [0.2, 0.58],
        roll: [-0.68, 0.68],
        weight: 1.0
    }
];

type VeinCorridor = {
    side: -1 | 1;
    corridor: number;
    uInner: number;
    sOuter: number;
    uOuter: number;
    vOuter: number;
    uCtrl: number;
    vCtrl: number;
    arcLen: number;
};

function evalQuadBezier(
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    u2: number,
    v2: number,
    t: number
): { u: number; v: number; tu: number; tv: number } {
    if (t <= 1) {
        const mt = 1 - t;
        return {
            u: mt * mt * u0 + 2 * mt * t * u1 + t * t * u2,
            v: mt * mt * v0 + 2 * mt * t * v1 + t * t * v2,
            tu: 2 * mt * (u1 - u0) + 2 * t * (u2 - u1),
            tv: 2 * mt * (v1 - v0) + 2 * t * (v2 - v1)
        };
    }
    // Linear extension beyond outer margin along exit tangent so cuts clear any organic wave
    const tu = 2 * (u2 - u1);
    const tv = 2 * (v2 - v1);
    const extra = t - 1;
    return {
        u: u2 + tu * extra,
        v: v2 + tv * extra,
        tu,
        tv
    };
}

function estimateCorridorLength(u0: number, v0: number, u1: number, v1: number, u2: number, v2: number): number {
    let total = 0;
    let pu = u0;
    let pv = v0;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
        const pt = evalQuadBezier(u0, v0, u1, v1, u2, v2, i / steps);
        total += Math.hypot(pt.u - pu, pt.v - pv);
        pu = pt.u;
        pv = pt.v;
    }
    return total;
}

function buildSideCorridors(
    rng: Rng,
    side: -1 | 1,
    count: number,
    maturity: number,
    wSide: number,
    earDepthSide: number,
    apexSharpness: number,
    phaseShift: number
): VeinCorridor[] {
    const m = Math.max(0, Math.min(1, maturity));
    // Basal-most corridor exits along the side flank of the heart ear (leaving a plump undivided
    // rounded ear hugging the petiole); upper-most corridor sweeps steeply (~55–68°) to frame a lush pointed crown lobe.
    const uInMin = m > 0.86 ? 0.0 : m > 0.68 ? 0.02 : 0.06;
    const uInMax = m > 0.86 ? 0.56 : m > 0.68 ? 0.5 : 0.46;
    const sOutMin = m > 0.86 ? 0.295 : m > 0.68 ? 0.33 : 0.385;
    const sOutMax = m > 0.86 ? 0.86 : m > 0.68 ? 0.835 : 0.81;

    const uIns: number[] = [];
    const sOuts: number[] = [];
    const denom = Math.max(1, count - 1);
    const uStep = (uInMax - uInMin) / denom;
    const sStep = (sOutMax - sOutMin) / denom;

    for (let k = 0; k < count; k++) {
        const r = count === 1 ? 0.5 : k / denom;
        const rInner = Math.pow(r, 1.05);
        const edgeJitterScale = k === 0 || k === count - 1 ? 0.45 : 1.0;
        const uRaw =
            uInMin +
            (uInMax - uInMin) * rInner +
            phaseShift * uStep * 0.36 +
            randRange(rng, -0.16, 0.16) * uStep * edgeJitterScale;
        const sRaw =
            sOutMin +
            (sOutMax - sOutMin) * r +
            phaseShift * sStep * 0.3 +
            randRange(rng, -0.14, 0.14) * sStep * edgeJitterScale;
        uIns.push(uRaw);
        sOuts.push(sRaw);
    }

    // Enforce strict monotonicity & minimum separation so corridors never cross or crowd
    const minDU = Math.max(0.065, uStep * 0.68);
    const minDS = Math.max(0.068, sStep * 0.72);
    uIns[0] = Math.max(-0.015, Math.min(0.14, uIns[0]));
    sOuts[0] = Math.max(m > 0.86 ? 0.275 : 0.31, Math.min(0.44, sOuts[0]));
    for (let k = 1; k < count; k++) {
        uIns[k] = Math.max(uIns[k - 1] + minDU, uIns[k]);
        sOuts[k] = Math.max(sOuts[k - 1] + minDS, sOuts[k]);
    }
    const maxAllowedU = 0.65;
    const maxAllowedS = 0.88;
    if (uIns[count - 1] > maxAllowedU) {
        const excess = uIns[count - 1] - maxAllowedU;
        for (let k = 0; k < count; k++) uIns[k] -= excess * (k / denom);
    }
    if (sOuts[count - 1] > maxAllowedS) {
        const excess = sOuts[count - 1] - maxAllowedS;
        for (let k = 0; k < count; k++) sOuts[k] -= excess * (k / denom);
    }

    const corridors: VeinCorridor[] = [];
    for (let k = 0; k < count; k++) {
        const r = count === 1 ? 0.5 : k / denom;
        const uInner = uIns[k];
        const sOuter = sOuts[k];
        const outer = monsteraEnvelope(sOuter, wSide, m, earDepthSide, apexSharpness, 0, 0);
        const du = outer.u - uInner;
        const dv = outer.v;
        const midU = (uInner + outer.u) * 0.5;
        const midV = outer.v * 0.5;

        // Positive bend shifts control point along (-dv, +du), so the vein exits the midrib
        // more horizontally and curves gracefully forward (+u) toward the pointed apex.
        const bend = randRange(rng, 0.1, 0.175) * (0.76 + 0.36 * Math.sin(r * Math.PI * 0.88));
        const uCtrl = midU - dv * bend;
        const vCtrl = Math.max(0.05, midV + du * bend);
        const arcLen = estimateCorridorLength(uInner, 0, uCtrl, vCtrl, outer.u, outer.v);

        corridors.push({
            side,
            corridor: k,
            uInner,
            sOuter,
            uOuter: outer.u,
            vOuter: outer.v,
            uCtrl,
            vCtrl,
            arcLen
        });
    }
    return corridors;
}

/**
 * Generate radiating Monstera fenestrations along true curved lateral-vein corridors:
 * - Solid juvenile heart leaves (m < 0.18): zero fenestrations.
 * - Young leaves (0.18 ≤ m < 0.54): sparse, asymmetric corridors; closed holes may REPLACE a slit.
 * - Adolescent leaves (0.54 ≤ m < 0.72): nearly complete bottom-to-top fan (upper crown always cut).
 * - Mature / grand leaves (m ≥ 0.72): COMPLETE bottom-to-top radiating slit fan on both sides;
 *   holes NEVER replace a slit — instead, long slits fragment via tissue bridges into chained
 *   collinear oval perforations + outer open slit along the exact same vein curve.
 */
function generateApoptosisFeatures(
    rng: Rng,
    maturity: number,
    aspectWidth: number,
    sideAsym: number,
    basalDepth: number,
    earAsym: number,
    apexSharpness: number
): { slits: MonsteraSlit[]; holes: MonsteraHole[] } {
    const slits: MonsteraSlit[] = [];
    const holes: MonsteraHole[] = [];

    if (maturity < 0.18) {
        return { slits, holes };
    }

    const pushHoleSegment = (
        c: VeinCorridor,
        rank: number,
        replacesSlit: boolean,
        tStart: number,
        tEnd: number,
        halfWidth: number
    ) => {
        const tMid = (tStart + tEnd) * 0.5;
        const mid = evalQuadBezier(c.uInner, 0, c.uCtrl, c.vCtrl, c.uOuter, c.vOuter, tMid);
        holes.push({
            side: c.side,
            corridor: c.corridor,
            rank,
            replacesSlit,
            uInner: c.uInner,
            uOuter: c.uOuter,
            vOuter: c.vOuter,
            uCtrl: c.uCtrl,
            vCtrl: c.vCtrl,
            tStart,
            tEnd,
            halfWidth,
            u: mid.u,
            v: mid.v
        });
    };

    const pushOpenSlit = (
        c: VeinCorridor,
        tStart: number,
        baseHalfGap: number,
        outerStyle: 'open' | 'parallel' | 'tapered'
    ) => {
        const gapInner = baseHalfGap * randRange(rng, 0.86, 1.06);
        const gapMid = baseHalfGap * randRange(rng, 0.96, 1.18);
        let gapOuter = gapMid;
        if (outerStyle === 'open') {
            gapOuter = gapMid * randRange(rng, 1.18, 1.48);
        } else if (outerStyle === 'parallel') {
            gapOuter = gapMid * randRange(rng, 0.94, 1.14);
        } else {
            // Subtle lobe-tip forward hook keeping the margin gap slender (like basal Monstera slits)
            gapOuter = gapMid * randRange(rng, 0.68, 0.88);
        }
        slits.push({
            side: c.side,
            corridor: c.corridor,
            uInner: c.uInner,
            sOuter: c.sOuter,
            uOuter: c.uOuter,
            vOuter: c.vOuter,
            uCtrl: c.uCtrl,
            vCtrl: c.vCtrl,
            tStart,
            gapInner,
            gapMid,
            gapOuter
        });
    };

    // Determine per-side total vein count (staggered occasionally by ±1 for natural asymmetry)
    let countLeft: number;
    let countRight: number;
    if (maturity < 0.54) {
        countLeft = 4;
        countRight = 4;
    } else if (maturity < 0.72) {
        const base = rng() < 0.55 ? 4 : 5;
        countLeft = base;
        countRight = rng() < 0.45 ? (base === 4 ? 5 : 4) : base;
    } else if (maturity < 0.88) {
        // Stage E (classic mature Monstera, ~4–6 complete slits per side)
        const base = rng() < 0.68 ? 5 : rng() < 0.5 ? 4 : 6;
        const delta = rng() < 0.52 ? (rng() < 0.5 ? 1 : -1) : 0;
        countLeft = Math.max(4, Math.min(6, base));
        countRight = Math.max(4, Math.min(6, base + delta));
    } else {
        // Stage F (grand fenestrated hero, ~6–7 complete slits per side)
        const base = rng() < 0.58 ? 6 : 7;
        const delta = rng() < 0.5 ? (base === 6 ? 1 : -1) : 0;
        countLeft = base;
        countRight = base + delta;
    }

    const phaseSign = rng() < 0.5 ? 1 : -1;
    const leftCorridors = buildSideCorridors(
        rng,
        -1,
        countLeft,
        maturity,
        aspectWidth / sideAsym,
        basalDepth / earAsym,
        apexSharpness,
        phaseSign * randRange(rng, 0.35, 0.85)
    );
    const rightCorridors = buildSideCorridors(
        rng,
        1,
        countRight,
        maturity,
        aspectWidth * sideAsym,
        basalDepth * earAsym,
        apexSharpness,
        -phaseSign * randRange(rng, 0.35, 0.85)
    );

    const dominantSide: -1 | 1 = rng() < 0.5 ? 1 : -1;

    // ------------------------------------------------------------------
    // Case 1: Young leaves (0.18 ≤ maturity < 0.54) — sparse, asymmetric;
    // closed elongated perforations may REPLACE an open slit.
    // ------------------------------------------------------------------
    if (maturity < 0.54) {
        const targetTotal =
            maturity < 0.3
                ? randInt(rng, 1, 2)
                : maturity < 0.4
                  ? randInt(rng, 1, 3)
                  : randInt(rng, 2, 4);

        // Favor dominant side strongly on very young leaves (real Monstera often splits one side first)
        const domShare =
            maturity < 0.36
                ? targetTotal === 1
                    ? 1
                    : rng() < 0.7
                      ? targetTotal
                      : targetTotal - 1
                : Math.ceil(targetTotal * (rng() < 0.65 ? 0.67 : 0.5));
        const otherShare = Math.max(0, targetTotal - domShare);

        const pickCorridors = (pool: VeinCorridor[], want: number): VeinCorridor[] => {
            if (want <= 0) return [];
            // Young splits appear mainly on mid-to-upper veins (indices 1..N-1)
            const candidates = pool.length >= 4 ? [pool[1], pool[2], pool[3], pool[0]] : [...pool];
            const weighted = candidates.slice(0, Math.min(pool.length, want >= 3 ? pool.length : 3));
            // Shuffle copy deterministically
            for (let i = weighted.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
            }
            return weighted.slice(0, want).sort((a, b) => a.corridor - b.corridor);
        };

        const chosen = [
            ...pickCorridors(dominantSide === -1 ? leftCorridors : rightCorridors, domShare),
            ...pickCorridors(dominantSide === -1 ? rightCorridors : leftCorridors, otherShare)
        ];

        const replaceProb = maturity < 0.36 ? 0.34 : 0.28;
        let replacedCount = 0;

        for (const c of chosen) {
            const baseGap = randRange(rng, 0.022, 0.03);
            const canReplace = replacedCount < Math.max(1, Math.floor(chosen.length * 0.5));
            if (canReplace && rng() < replaceProb && c.arcLen > 0.3) {
                const tStart = randRange(rng, 0.32, 0.44);
                const tEnd = Math.min(0.84, tStart + randRange(rng, 0.3, 0.42));
                pushHoleSegment(c, 0, true, tStart, tEnd, baseGap * randRange(rng, 0.92, 1.12));
                replacedCount++;
            } else {
                const tStart = randRange(rng, 0.26, 0.44);
                pushOpenSlit(c, tStart, baseGap, c.corridor === 0 ? 'tapered' : 'open');
            }
        }

        // Keep at least one open slit when maturity >= 0.30 so young leaves remain recognizable
        if (maturity >= 0.3 && slits.length === 0 && chosen.length > 0) {
            holes.pop();
            pushOpenSlit(chosen[0], randRange(rng, 0.28, 0.4), 0.025, 'open');
        }

        return { slits, holes };
    }

    // ------------------------------------------------------------------
    // Case 2: Adolescent (0.54 ≤ m < 0.72), Mature (0.72 ≤ m < 0.88),
    // and Grand Hero (m ≥ 0.88) — complete bottom-to-top radiating fans!
    // On mature/grand leaves, slits split along their own curve into chained holes.
    // ------------------------------------------------------------------
    const processSide = (corridors: VeinCorridor[]) => {
        const n = corridors.length;
        // Scale slit width inversely with corridor density so lobes always dominate (~68–76% lamina)
        const densityScale = n <= 4 ? 1.08 : n === 5 ? 0.98 : n === 6 ? 0.85 : 0.76;

        // Adolescent leaves may occasionally leave the single lowest basal vein unsplit,
        // while keeping the mid-to-upper fan intact (never leaving a giant bare round apex cap!).
        const skipBottom = maturity < 0.67 && n >= 5 && rng() < 0.5;
        const maybeSkipMid = maturity < 0.62 && !skipBottom && n >= 5 && rng() < 0.28 ? randInt(rng, 1, n - 2) : -1;

        for (let k = 0; k < n; k++) {
            if (skipBottom && k === 0) continue;
            if (k === maybeSkipMid) continue;

            const c = corridors[k];
            const r = n <= 1 ? 0.5 : k / (n - 1);
            const isBasal = k === 0;
            const isTop = k === n - 1;
            const baseGap = randRange(rng, 0.022, 0.029) * densityScale * (isBasal ? 0.86 : isTop ? 0.94 : 1.0);
            const outerStyle: 'open' | 'parallel' | 'tapered' = isBasal
                ? rng() < 0.7
                    ? 'tapered'
                    : 'parallel'
                : isTop
                  ? 'open'
                  : rng() < 0.62
                    ? 'open'
                    : rng() < 0.7
                      ? 'parallel'
                      : 'tapered';

            // On early adolescent leaves, very rarely keep one single closed elongated window replacing a slit
            if (maturity < 0.68 && !isTop && !isBasal && rng() < 0.1) {
                pushHoleSegment(c, 0, true, randRange(rng, 0.24, 0.34), randRange(rng, 0.78, 0.86), baseGap * 1.05);
                continue;
            }

            // Decide how many inner oval perforations fragment off this slit (via transverse bridges)
            // Probability scales strongly with maturity AND corridor arc length (mid-blade splits most).
            const lenFactor = Math.max(0, Math.min(1, (c.arcLen - 0.33) / 0.26));
            const midBias = 0.45 + 0.55 * Math.sin(r * Math.PI);
            let innerHoleCount = 0;

            if (maturity >= 0.88 && !(isTop && c.arcLen < 0.43) && !(isBasal && c.arcLen < 0.39)) {
                // Grand mature (Fig 3): iconic arc of 1–2 (rarely 3) chained inner perforations!
                const pTwo = !isBasal && !isTop && c.arcLen >= 0.49 ? 0.44 * midBias * ((maturity - 0.84) / 0.16) : 0;
                const pOne = (0.48 + 0.4 * lenFactor) * midBias;
                const roll = rng();
                if (roll < Math.min(0.48, pTwo)) {
                    innerHoleCount = 2;
                } else if (roll < Math.min(0.92, pTwo + pOne)) {
                    innerHoleCount = 1;
                }
            } else if (maturity >= 0.72 && !isTop) {
                // Mature (Fig 1 → early Fig 3): mostly clean sweeping slits, with 1–3 corridors splitting off 1 hole
                const mProg = (maturity - 0.72) / 0.16;
                const pOne = (0.14 + 0.42 * mProg) * lenFactor * midBias * (isBasal ? 0.4 : 1);
                const pTwo = !isBasal && mProg > 0.65 && c.arcLen >= 0.53 ? 0.12 * midBias : 0;
                const roll = rng();
                if (roll < pTwo) innerHoleCount = 2;
                else if (roll < pTwo + pOne) innerHoleCount = 1;
            } else if (maturity >= 0.6 && !isTop && !isBasal && c.arcLen >= 0.46) {
                // Late adolescent: occasional single inner perforation
                if (rng() < 0.16 * midBias) innerHoleCount = 1;
            }

            // Physical clearance bounds converted to corridor parameter t ∈ [0, 1]
            const safeL = Math.max(0.24, c.arcLen);
            const minBridgeT = Math.max(0.088, 0.044 / safeL);
            const tRootBase = isBasal ? Math.max(0.24, 0.095 / safeL) : Math.max(0.115, Math.min(0.2, 0.068 / safeL));
            const tRoot = tRootBase + randRange(rng, -0.01, 0.022);

            if (innerHoleCount === 2) {
                const h1LenT = randRange(rng, 0.105, 0.148);
                const b1T = minBridgeT * randRange(rng, 1.0, 1.3);
                const h2LenT = randRange(rng, 0.14, 0.2);
                const b2T = minBridgeT * randRange(rng, 1.0, 1.3);
                const t1Start = tRoot;
                const t1End = t1Start + h1LenT;
                const t2Start = t1End + b1T;
                const t2End = t2Start + h2LenT;
                const tSlitStart = t2End + b2T;

                if (tSlitStart <= 0.75) {
                    // Innermost pearl hole: plump rounded oval hugging parallel to midrib
                    const w1 = Math.min(baseGap * randRange(rng, 1.08, 1.36), h1LenT * safeL * 0.46);
                    // Middle chained hole: slightly longer almond following the exact same vein curve
                    const w2 = Math.min(baseGap * randRange(rng, 1.12, 1.38), h2LenT * safeL * 0.43);
                    pushHoleSegment(c, 0, false, t1Start, t1End, Math.max(0.013, w1));
                    pushHoleSegment(c, 1, false, t2Start, t2End, Math.max(0.015, w2));

                    // Rarely on grand leaves, keep a thin unruptured outer rim bridge closing the 3rd segment
                    if (maturity >= 0.92 && !isTop && !isBasal && rng() < 0.14) {
                        pushHoleSegment(c, 2, false, tSlitStart, randRange(rng, 0.89, 0.93), baseGap * 1.04);
                    } else {
                        pushOpenSlit(c, tSlitStart, baseGap, outerStyle);
                    }
                    continue;
                }
                // Corridor too short for 2 holes + bridges + outer slit → downgrade cleanly to 1 hole
                innerHoleCount = 1;
            }

            if (innerHoleCount === 1) {
                const h1LenT = randRange(rng, 0.14, 0.21) * (0.88 + 0.24 * lenFactor);
                const b1T = minBridgeT * randRange(rng, 1.05, 1.38);
                const t1Start = tRoot + randRange(rng, 0.0, 0.03);
                const t1End = t1Start + h1LenT;
                const tSlitStart = t1End + b1T;

                if (tSlitStart <= 0.66) {
                    const w1 = Math.min(baseGap * randRange(rng, 1.15, 1.44), h1LenT * safeL * 0.45);
                    pushHoleSegment(c, 0, false, t1Start, t1End, Math.max(0.014, w1));
                    pushOpenSlit(c, tSlitStart, baseGap, outerStyle);
                    continue;
                }
            }

            // Unfragmented complete sweeping open slit (keep basal sinus cleanly intact!)
            const minBasalT = isBasal ? Math.max(0.28, 0.115 / safeL) : 0.16;
            const tStart = Math.max(
                minBasalT,
                Math.min(0.38, (isBasal ? 0.3 : 0.2) + randRange(rng, -0.03, 0.06))
            );
            pushOpenSlit(c, tStart, baseGap, outerStyle);
        }
    };

    processSide(leftCorridors);
    processSide(rightCorridors);

    // Guarantee mature hero leaves (m >= 0.80) split at least one broad mid-blade slit into a hole
    if (maturity >= 0.8 && holes.length === 0 && slits.length > 0) {
        let bestIdx = 0;
        let bestScore = -1;
        for (let i = 0; i < slits.length; i++) {
            const s = slits[i];
            const len = estimateCorridorLength(s.uInner, 0, s.uCtrl, s.vCtrl, s.uOuter, s.vOuter);
            const score = len * (s.tStart < 0.34 ? 1 : 0.3);
            if (score > bestScore) {
                bestScore = score;
                bestIdx = i;
            }
        }
        const target = slits[bestIdx];
        const safeL = Math.max(0.28, estimateCorridorLength(target.uInner, 0, target.uCtrl, target.vCtrl, target.uOuter, target.vOuter));
        const t1Start = Math.max(0.12, 0.068 / safeL);
        const hLen = 0.16;
        const bridge = Math.max(0.095, 0.046 / safeL);
        const t1End = t1Start + hLen;
        const nextSlitStart = t1End + bridge;
        const tMid = (t1Start + t1End) * 0.5;
        const mid = evalQuadBezier(target.uInner, 0, target.uCtrl, target.vCtrl, target.uOuter, target.vOuter, tMid);
        holes.push({
            side: target.side,
            corridor: target.corridor,
            rank: 0,
            replacesSlit: false,
            uInner: target.uInner,
            uOuter: target.uOuter,
            vOuter: target.vOuter,
            uCtrl: target.uCtrl,
            vCtrl: target.vCtrl,
            tStart: t1Start,
            tEnd: t1End,
            halfWidth: Math.max(0.014, Math.min(target.gapMid * 1.18, hLen * safeL * 0.42)),
            u: mid.u,
            v: mid.v
        });
        slits[bestIdx] = { ...target, tStart: nextSlitStart };
    }

    return { slits, holes };
}

export function generateMonsteraPlant(seed: number): ProceduralMonsteraLeaf[] {
    const rng = createSeededRng(seed);
    const potBaseX = randRange(rng, 0.94, 1.05);
    const potBaseY = randRange(rng, 1.09, 1.17);
    const potBaseZ = randRange(rng, 0.14, 0.22);
    const flipRollSign = rng() < 0.5 ? 1 : -1;

    return MONSTERA_SLOTS.map((slot, idx) => {
        const maturity = randRange(rng, slot.maturity[0], slot.maturity[1]);
        const bladeScale = randRange(rng, slot.bladeScale[0], slot.bladeScale[1]);
        const attachX = randRange(rng, slot.attachX[0], slot.attachX[1]);
        const attachY = randRange(rng, slot.attachY[0], slot.attachY[1]);
        const attachZ = randRange(rng, slot.attachZ[0], slot.attachZ[1]);

        // Juvenile hearts are sleeker; mature & grand blades broaden into lush wide cordate shields
        const aspectWidth = randRange(rng, 0.455, 0.515) + maturity * randRange(rng, 0.08, 0.115);
        const sideAsym = randRange(rng, 0.93, 1.07);
        const basalDepth = randRange(rng, 0.16, 0.205) + maturity * randRange(rng, 0.055, 0.085);
        const earAsym = randRange(rng, 0.91, 1.09);
        const apexSharpness = randRange(rng, 0.9, 1.14);

        const { slits, holes } = generateApoptosisFeatures(
            rng,
            maturity,
            aspectWidth,
            sideAsym,
            basalDepth,
            earAsym,
            apexSharpness
        );

        // Heavy thick-stemmed Monstera petioles sway gently (~10–14s natural period);
        // short basal juvenile leaves sit sheltered near the pot with smaller excursion.
        const sizeRatio = bladeScale / 0.34;
        const omegaStem = randRange(rng, 0.44, 0.58) / Math.pow(sizeRatio, 0.38);
        const omegaBlade = omegaStem * randRange(rng, 1.55, 1.95);
        // Draft enters from the right/window (+x, +z) and sweeps smoothly across the bouquet
        const windowExposure = Math.max(0.5, Math.min(1.25, 0.5 + 0.5 * (1 - attachY) + attachZ * 0.85));
        const spatialLag = Math.max(0, (1.16 - attachX) * 2.1 + (0.48 - attachZ) * 0.9 + randRange(rng, 0, 0.35));

        const potX = potBaseX + randRange(rng, -0.04, 0.04);
        const potY = potBaseY + randRange(rng, -0.02, 0.03);
        const potZ = potBaseZ + randRange(rng, -0.03, 0.04);
        const yaw = randRange(rng, slot.yaw[0], slot.yaw[1]);
        const fx = Math.cos(yaw);
        const fy = Math.sin(yaw);

        // Shepherd's-crook petiole bend: rises upward from the pot, crests smoothly above the
        // geniculum, and arches over into the downward-nodding blade sinus (avoiding flat hairpins
        // when a blade hangs nearly vertically down).
        const stemDist = Math.hypot((attachX - potX) * 1.45, attachY - potY);
        const crook = Math.max(0.11, Math.min(0.28, stemDist * randRange(rng, 0.23, 0.33)));
        const antiHairpinX = Math.abs(fx) < 0.38 ? (fx >= 0 ? -0.068 : 0.068) : 0;
        const p1x = attachX - (fx * crook) / 1.45 + antiHairpinX + randRange(rng, -0.02, 0.02);
        const p1y = attachY - Math.max(0.14, fy * 0.86) * crook - randRange(rng, 0.03, 0.075);

        // Subtle gravity bias so the midrib arches gently downward (+y in screen coords)
        const gravitySign = fx >= 0 ? 1 : -1;
        const midribCurve = gravitySign * randRange(rng, 0.012, 0.068) + randRange(rng, -0.018, 0.018);

        return {
            potX,
            potY,
            potZ,
            attachX,
            attachY,
            attachZ,
            stemBendX: p1x - (potX + attachX) * 0.5,
            stemBendY: p1y - (potY + attachY) * 0.5,
            stemBendZ: randRange(rng, -0.02, 0.05),
            bladeScale,
            aspectWidth,
            sideAsym,
            basalDepth,
            earAsym,
            apexSharpness,
            wavePhase: randRange(rng, 0, Math.PI * 2),
            waveAmp: randRange(rng, 0.007, 0.016),
            yaw,
            pitch: randRange(rng, slot.pitch[0], slot.pitch[1]),
            roll: randRange(rng, slot.roll[0], slot.roll[1]) * (idx === 0 || idx % 2 === 1 ? flipRollSign : 1),
            droop: randRange(rng, 0.16, 0.38) * (0.68 + 0.48 * maturity),
            cup: randRange(rng, 0.06, 0.17),
            twist: randRange(rng, -0.14, 0.14),
            maturity,
            weight: slot.weight,
            midribCurve,
            slits,
            holes,
            oscillator: {
                omegaStem,
                zetaStem: randRange(rng, 0.5, 0.64),
                gain: randRange(rng, 0.78, 1.14) * windowExposure * (0.58 + 0.48 * sizeRatio),
                omegaBlade,
                zetaBlade: randRange(rng, 0.54, 0.68),
                lagSec: spatialLag
            }
        };
    });
}

function evalCubic1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const mt = 1 - t;
    return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

/**
 * Cordate-ovate Monstera deliciosa blade half-envelope for s ∈ [0, 1]:
 * s = 0 basal sinus (0, 0) → deep narrow heart ear (-basalDepth) → broad convex waist → crisp pointed apex (1, 0).
 * Built from 4 G¹-continuous cubic Bezier segments so the base forms genuine hugging heart ears
 * and the tip converges cleanly to a pointed acuminate apex rather than a blunt dome.
 */
function monsteraEnvelope(
    s: number,
    aspectWidth: number,
    maturity: number,
    basalDepth: number,
    apexSharpness: number,
    wavePhase: number,
    waveAmp: number
): { u: number; v: number } {
    const m = Math.max(0, Math.min(1, maturity));
    const ss = Math.max(0, Math.min(1, s));

    const uWaist = 0.24 + 0.08 * m;
    const uSh = 0.76 + 0.07 * m;
    const vSh = 0.5 + 0.06 * m;
    const shDu = 0.12 - 0.02 * m;
    const shDv = 0.29 - 0.04 * m;

    let u: number;
    let vn: number;

    if (ss <= 0.2) {
        // Segment 1: Deep narrow cordate sinus wall plunging to bottom of heart ear
        const t = ss / 0.2;
        const sinusV = 0.046 + 0.022 * (1 - m);
        u = evalCubic1D(0, -basalDepth * 0.58, -basalDepth, -basalDepth, t);
        vn = evalCubic1D(0, sinusV, 0.135, 0.34, t);
    } else if (ss <= 0.5) {
        // Segment 2: Lush rounded basal heart ear sweeping out to widest waist
        const t = (ss - 0.2) / 0.3;
        const c1bU = uWaist - 0.23 - 0.06 * m;
        u = evalCubic1D(-basalDepth, -basalDepth, c1bU, uWaist, t);
        vn = evalCubic1D(0.34, 0.67, 1.0, 1.0, t);
    } else if (ss <= 0.82) {
        // Segment 3: Broad convex ovate flank rising cleanly into rounded upper shoulder
        const t = (ss - 0.5) / 0.32;
        const c2aU = uWaist + 0.24 + 0.03 * m;
        u = evalCubic1D(uWaist, c2aU, uSh - shDu, uSh, t);
        vn = evalCubic1D(1.0, 1.0, vSh + shDv, vSh, t);
    } else {
        // Segment 4: Rounded upper crown tapering softly into a crisp short acuminate tip (尖尖)
        const t = (ss - 0.82) / 0.18;
        const cont = 0.65;
        const c3aU = uSh + shDu * cont;
        const c3aV = Math.max(0.08, vSh - shDv * cont);
        const c3bU = 0.935 + 0.023 * m;
        const c3bV = (0.08 - 0.009 * m) / Math.max(0.78, apexSharpness);
        u = evalCubic1D(uSh, c3aU, c3bU, 1.0, t);
        vn = evalCubic1D(vSh, c3aV, c3bV, 0.0, t);
    }

    // Subtle organic margin ripple, suppressed cleanly at sinus (s=0) and pointed tip (s=1)
    const damp = Math.pow(Math.sin(ss * Math.PI), 1.3);
    const organicWave = 1 + waveAmp * Math.sin(ss * Math.PI * 6 + wavePhase) * damp;

    return { u, v: Math.max(0, aspectWidth * vn * organicWave) };
}

/** Precomputed static local-space vertex buffers for a Monstera leaf (zero geometry change). */
type CompiledPolygon = {
    count: number;
    u: Float64Array;
    vBase: Float64Array;
    uPos2: Float64Array;
    wStatic: Float64Array;
    uPosV: Float64Array;
    flutterCoeff: Float64Array;
    flutterSin: Float64Array;
    flutterCos: Float64Array;
};

type CompiledMonsteraLeaf = {
    outer: CompiledPolygon;
    cutouts: readonly CompiledPolygon[];
};

const compiledLeafCache = new WeakMap<ProceduralMonsteraLeaf, CompiledMonsteraLeaf>();

function compilePolygon(leaf: ProceduralMonsteraLeaf, us: readonly number[], vs: readonly number[]): CompiledPolygon {
    const count = us.length;
    const uArr = new Float64Array(count);
    const vBase = new Float64Array(count);
    const uPos2 = new Float64Array(count);
    const wStatic = new Float64Array(count);
    const uPosV = new Float64Array(count);
    const flutterCoeff = new Float64Array(count);
    const flutterSin = new Float64Array(count);
    const flutterCos = new Float64Array(count);

    for (let i = 0; i < count; i++) {
        const u = us[i];
        const v = vs[i];
        const uPos = u > 0 ? u : 0;
        const absV = v < 0 ? -v : v;
        const up2 = uPos * uPos;
        uArr[i] = u;
        vBase[i] = v + leaf.midribCurve * up2;
        uPos2[i] = up2;
        wStatic[i] = -leaf.droop * Math.pow(uPos, 2.05) + leaf.cup * Math.pow(absV, 1.45);
        uPosV[i] = uPos * v;
        flutterCoeff[i] = Math.pow(absV, 1.25);
        const phi = u * 3.6 + (v > 0 ? 0 : 1.7);
        flutterSin[i] = Math.sin(phi);
        flutterCos[i] = Math.cos(phi);
    }

    return { count, u: uArr, vBase, uPos2, wStatic, uPosV, flutterCoeff, flutterSin, flutterCos };
}

function getCompiledMonsteraLeaf(leaf: ProceduralMonsteraLeaf): CompiledMonsteraLeaf {
    let compiled = compiledLeafCache.get(leaf);
    if (compiled) return compiled;

    const samples = 64;
    const wRight = leaf.aspectWidth * leaf.sideAsym;
    const wLeft = leaf.aspectWidth / leaf.sideAsym;
    const earRight = leaf.basalDepth * leaf.earAsym;
    const earLeft = leaf.basalDepth / leaf.earAsym;

    const outU: number[] = [];
    const outV: number[] = [];
    for (let i = 0; i <= samples; i++) {
        const s = i / samples;
        const { u, v } = monsteraEnvelope(
            s,
            wRight,
            leaf.maturity,
            earRight,
            leaf.apexSharpness,
            leaf.wavePhase,
            leaf.waveAmp
        );
        outU.push(u);
        outV.push(v);
    }
    for (let i = samples - 1; i >= 0; i--) {
        const s = i / samples;
        const { u, v } = monsteraEnvelope(
            s,
            wLeft,
            leaf.maturity,
            earLeft,
            leaf.apexSharpness,
            leaf.wavePhase + 1.8,
            leaf.waveAmp
        );
        outU.push(u);
        outV.push(-v);
    }

    const cutouts: CompiledPolygon[] = [];

    for (const slit of leaf.slits) {
        const steps = 16;
        const tEnd = 1.2; // extend cleanly past outer wave margin along exit tangent
        const hiU: number[] = [];
        const hiV: number[] = [];
        const loU: number[] = [];
        const loV: number[] = [];

        for (let i = 0; i <= steps; i++) {
            const frac = i / steps;
            const t = slit.tStart + (tEnd - slit.tStart) * frac;
            const p = evalQuadBezier(slit.uInner, 0, slit.uCtrl, slit.vCtrl, slit.uOuter, slit.vOuter, t);
            const tLen = Math.hypot(p.tu, p.tv) || 1;
            const nu = p.tv / tLen;
            const nv = -p.tu / tLen;

            // Smooth width profile normalized over [tStart, 1.0] (inner sinus → belly → margin)
            const uSeg = Math.max(0, Math.min(1, (t - slit.tStart) / Math.max(0.08, 1 - slit.tStart)));
            const halfGap =
                uSeg < 0.5
                    ? slit.gapInner + (slit.gapMid - slit.gapInner) * Math.sin(uSeg * Math.PI)
                    : slit.gapMid + (slit.gapOuter - slit.gapMid) * Math.pow((uSeg - 0.5) * 2, 1.35);
            // Tiny shoulder easing beyond margin so exit cut never leaves jagged slivers
            const extraFlare = t > 1.0 ? (t - 1.0) * 0.03 : 0;
            const hg = halfGap + extraFlare;

            hiU.push(p.u + nu * hg);
            hiV.push(slit.side * (p.v + nv * hg));
            loU.push(p.u - nu * hg);
            loV.push(slit.side * (p.v - nv * hg));
        }

        // Smooth rounded semicircular sinus cap at the inner end (t = slit.tStart)
        const p0 = evalQuadBezier(slit.uInner, 0, slit.uCtrl, slit.vCtrl, slit.uOuter, slit.vOuter, slit.tStart);
        const len0 = Math.hypot(p0.tu, p0.tv) || 1;
        const fwdU = p0.tu / len0;
        const fwdV = p0.tv / len0;
        const n0U = fwdV;
        const n0V = -fwdU;

        const polyU: number[] = [];
        const polyV: number[] = [];
        const capSteps = 8;
        const rAlong = slit.gapInner * 1.18;
        const rAcross = slit.gapInner;
        for (let c = 0; c <= capSteps; c++) {
            const ang = Math.PI * 0.5 + (c / capSteps) * Math.PI;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            polyU.push(p0.u + ca * fwdU * rAlong + sa * n0U * rAcross);
            polyV.push(slit.side * (p0.v + ca * fwdV * rAlong + sa * n0V * rAcross));
        }
        for (let i = 0; i < loU.length; i++) {
            polyU.push(loU[i]);
            polyV.push(loV[i]);
        }
        for (let i = hiU.length - 1; i >= 0; i--) {
            polyU.push(hiU[i]);
            polyV.push(hiV[i]);
        }
        cutouts.push(compilePolygon(leaf, polyU, polyV));
    }

    // Closed perforations curve smoothly along their exact parent vein Bezier corridor
    for (const hole of leaf.holes) {
        const steps = 14;
        const span = Math.max(0.02, hole.tEnd - hole.tStart);
        const hiU: number[] = [];
        const hiV: number[] = [];
        const loU: number[] = [];
        const loV: number[] = [];

        for (let i = 0; i <= steps; i++) {
            // Cosine spacing clusters points near both rounded tips for crisp smooth ovals
            const theta = (i / steps) * Math.PI;
            const uSeg = 0.5 * (1 - Math.cos(theta));
            const t = hole.tStart + span * uSeg;
            const p = evalQuadBezier(hole.uInner, 0, hole.uCtrl, hole.vCtrl, hole.uOuter, hole.vOuter, t);
            const tLen = Math.hypot(p.tu, p.tv) || 1;
            const nu = p.tv / tLen;
            const nv = -p.tu / tLen;

            // Gentle almond/oval profile (slightly fuller toward outer end, smooth elliptical ends)
            const oval = Math.sin(theta);
            const tear = 0.92 + 0.16 * uSeg;
            const hg = hole.halfWidth * oval * tear;

            hiU.push(p.u + nu * hg);
            hiV.push(hole.side * (p.v + nv * hg));
            loU.push(p.u - nu * hg);
            loV.push(hole.side * (p.v - nv * hg));
        }

        const polyU: number[] = [];
        const polyV: number[] = [];
        for (let i = 0; i <= steps; i++) {
            polyU.push(hiU[i]);
            polyV.push(hiV[i]);
        }
        for (let i = steps - 1; i >= 1; i--) {
            polyU.push(loU[i]);
            polyV.push(loV[i]);
        }
        cutouts.push(compilePolygon(leaf, polyU, polyV));
    }

    compiled = { outer: compilePolygon(leaf, outU, outV), cutouts };
    compiledLeafCache.set(leaf, compiled);
    return compiled;
}

function traceCompiledPolygon(
    ctx: CanvasRenderingContext2D,
    poly: CompiledPolygon,
    pOx: number,
    pOy: number,
    pFx: number,
    pFy: number,
    pRx: number,
    pRy: number,
    pNx: number,
    pNy: number,
    flexV: number,
    flexW: number,
    twistEff: number,
    fAmp: number,
    sinPhase: number,
    cosPhase: number
): void {
    const { count, u, vBase, uPos2, wStatic, uPosV, flutterCoeff, flutterSin, flutterCos } = poly;
    if (fAmp !== 0) {
        for (let i = 0; i < count; i++) {
            const up2 = uPos2[i];
            const vC = vBase[i] + flexV * up2;
            const flutter = fAmp * flutterCoeff[i] * (sinPhase * flutterCos[i] + cosPhase * flutterSin[i]);
            const wN = wStatic[i] + twistEff * uPosV[i] + flexW * up2 + flutter;
            const ui = u[i];
            const px = pOx + pFx * ui + pRx * vC + pNx * wN;
            const py = pOy + pFy * ui + pRy * vC + pNy * wN;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
    } else {
        for (let i = 0; i < count; i++) {
            const up2 = uPos2[i];
            const vC = vBase[i] + flexV * up2;
            const wN = wStatic[i] + twistEff * uPosV[i] + flexW * up2;
            const ui = u[i];
            const px = pOx + pFx * ui + pRx * vC + pNx * wN;
            const py = pOy + pFy * ui + pRy * vC + pNy * wN;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
    }
    ctx.closePath();
}

type PreparedMonsteraPose = {
    bladePx: number;
    potX: number;
    potY: number;
    potZ: number;
    attX: number;
    attY: number;
    attZ: number;
    midX: number;
    midY: number;
    midZ: number;
    basis: LeafBasis3D;
};

type PixelBox = { minX: number; minY: number; maxX: number; maxY: number };

function prepareMonsteraPose(
    leaf: ProceduralMonsteraLeaf,
    motion: LeafMotionState,
    bw: number,
    bh: number,
    refDim: number,
    sizeScale: number
): PreparedMonsteraPose | null {
    const { bladeMul, xShift, yScale } = computeMonsteraViewportScale(bw, bh, refDim);
    const bladePx = refDim * leaf.bladeScale * sizeScale * bladeMul;
    if (bladePx < 8) return null;

    // Slight rightward tuck on portrait screens; anchor vertical layout to the bottom edge
    // using capped `yScale` so petioles stretch proportionally without over-elongating.
    const potX = (leaf.potX + xShift) * bw;
    const potY = bh + (leaf.potY - 1) * yScale;
    const potZ = leaf.potZ * refDim;

    // Elastic cantilever sway anchored at the pot: tip swings gently in x/y AND breathes softly in z
    const restAttX = (leaf.attachX + xShift) * bw;
    const restAttY = bh + (leaf.attachY - 1) * yScale;
    const dxBase = restAttX - potX;
    const dyBase = restAttY - potY;
    const cT = Math.cos(motion.theta);
    const sT = Math.sin(motion.theta);
    const attX = potX + dxBase * cT - dyBase * sT;
    const attY = potY + dxBase * sT + dyBase * cT;
    const torsion = motion.torsion ?? 0;
    const zBreath = (motion.theta * (Math.cos(leaf.roll) * 0.55) + motion.bladeFlex * 0.45) * refDim * 0.085;
    const attZ = Math.max(refDim * 0.015, leaf.attachZ * refDim + zBreath);

    // Clamped-free Euler-Bernoulli cantilever: midpoint deflects ~34% of tip displacement
    const tipDx = attX - restAttX;
    const tipDy = attY - restAttY;
    const midX = (potX + restAttX) * 0.5 + leaf.stemBendX * bw + tipDx * 0.34;
    const midY = (potY + restAttY) * 0.5 + leaf.stemBendY * yScale + tipDy * 0.34;
    const midZ = (potZ + attZ) * 0.5 + leaf.stemBendZ * refDim;

    // Hanging blade acts like a damped lagging pendulum + soft aerodynamic torsional roll
    const basis = buildLeafBasis(
        attX,
        attY,
        attZ,
        leaf.yaw + motion.theta * 0.48 + motion.bladeFlex * 0.52,
        leaf.pitch + motion.bladeFlex * 0.38 + torsion * 0.22,
        leaf.roll + torsion * 0.85 + motion.theta * 0.2
    );

    return { bladePx, potX, potY, potZ, attX, attY, attZ, midX, midY, midZ, basis };
}

function rasterizeMonsteraBlade(
    scratchCtx: CanvasRenderingContext2D,
    leaf: ProceduralMonsteraLeaf,
    motion: LeafMotionState,
    basis: LeafBasis3D,
    bladePx: number,
    ray: RaySlope,
    bw: number,
    bh: number
): PixelBox | null {
    const compiled = getCompiledMonsteraLeaf(leaf);
    const sx = ray.slopeX;
    const sy = ray.slopeY;
    const pOx = basis.ox + basis.oz * sx;
    const pOy = basis.oy + basis.oz * sy;
    const pFx = (basis.fx + basis.fz * sx) * bladePx;
    const pFy = (basis.fy + basis.fz * sy) * bladePx;
    const pRx = (basis.rx + basis.rz * sx) * bladePx;
    const pRy = (basis.ry + basis.rz * sy) * bladePx;
    const pNx = (basis.nx + basis.nz * sx) * bladePx;
    const pNy = (basis.ny + basis.nz * sy) * bladePx;

    const flexV = motion.bladeFlex * 0.14;
    const flexW = motion.bladeFlex * 0.26;
    const twistEff = leaf.twist + (motion.torsion ?? 0) * 0.32;
    const fAmp = motion.flutterAmp;
    const sinPhase = fAmp !== 0 ? Math.sin(motion.flutterPhase) : 0;
    const cosPhase = fAmp !== 0 ? Math.cos(motion.flutterPhase) : 1;

    const outer = compiled.outer;
    const { count, u, vBase, uPos2, wStatic, uPosV, flutterCoeff, flutterSin, flutterCos } = outer;

    scratchCtx.globalCompositeOperation = 'source-over';
    scratchCtx.fillStyle = '#000';
    scratchCtx.beginPath();

    let minXf = Infinity;
    let minYf = Infinity;
    let maxXf = -Infinity;
    let maxYf = -Infinity;

    if (fAmp !== 0) {
        for (let i = 0; i < count; i++) {
            const up2 = uPos2[i];
            const vC = vBase[i] + flexV * up2;
            const flutter = fAmp * flutterCoeff[i] * (sinPhase * flutterCos[i] + cosPhase * flutterSin[i]);
            const wN = wStatic[i] + twistEff * uPosV[i] + flexW * up2 + flutter;
            const ui = u[i];
            const px = pOx + pFx * ui + pRx * vC + pNx * wN;
            const py = pOy + pFy * ui + pRy * vC + pNy * wN;
            if (px < minXf) minXf = px;
            if (px > maxXf) maxXf = px;
            if (py < minYf) minYf = py;
            if (py > maxYf) maxYf = py;
            if (i === 0) scratchCtx.moveTo(px, py);
            else scratchCtx.lineTo(px, py);
        }
    } else {
        for (let i = 0; i < count; i++) {
            const up2 = uPos2[i];
            const vC = vBase[i] + flexV * up2;
            const wN = wStatic[i] + twistEff * uPosV[i] + flexW * up2;
            const ui = u[i];
            const px = pOx + pFx * ui + pRx * vC + pNx * wN;
            const py = pOy + pFy * ui + pRy * vC + pNy * wN;
            if (px < minXf) minXf = px;
            if (px > maxXf) maxXf = px;
            if (py < minYf) minYf = py;
            if (py > maxYf) maxYf = py;
            if (i === 0) scratchCtx.moveTo(px, py);
            else scratchCtx.lineTo(px, py);
        }
    }
    scratchCtx.closePath();

    const minX = Math.max(0, Math.floor(minXf) - 2);
    const minY = Math.max(0, Math.floor(minYf) - 2);
    const maxX = Math.min(bw - 1, Math.ceil(maxXf) + 2);
    const maxY = Math.min(bh - 1, Math.ceil(maxYf) + 2);
    if (maxX < minX || maxY < minY) return null;

    scratchCtx.fill();

    // Carve radiating curved vein-corridor slits & collinear chained oval perforations
    const cutouts = compiled.cutouts;
    if (cutouts.length > 0) {
        scratchCtx.globalCompositeOperation = 'destination-out';
        for (let k = 0; k < cutouts.length; k++) {
            scratchCtx.beginPath();
            traceCompiledPolygon(
                scratchCtx,
                cutouts[k],
                pOx,
                pOy,
                pFx,
                pFy,
                pRx,
                pRy,
                pNx,
                pNy,
                flexV,
                flexW,
                twistEff,
                fAmp,
                sinPhase,
                cosPhase
            );
            scratchCtx.fill();
        }
    }

    return { minX, minY, maxX, maxY };
}

export function drawProceduralMonsteraLeaf(
    targetCtx: CanvasRenderingContext2D,
    scratch: HTMLCanvasElement,
    scratchCtx: CanvasRenderingContext2D,
    leaf: ProceduralMonsteraLeaf,
    motion: LeafMotionState,
    bw: number,
    bh: number,
    refDim: number,
    sizeScale: number,
    ray: RaySlope
): void {
    const pose = prepareMonsteraPose(leaf, motion, bw, bh, refDim, sizeScale);
    if (!pose) return;

    if (scratch.width !== bw || scratch.height !== bh) {
        scratch.width = bw;
        scratch.height = bh;
    }
    scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    scratchCtx.clearRect(0, 0, bw, bh);

    // 1–2. Outer blade contour + carved vein-corridor slits & holes
    rasterizeMonsteraBlade(scratchCtx, leaf, motion, pose.basis, pose.bladePx, ray, bw, bh);

    // 3. Tapered arching 3D petiole rising from the unseen bottom-right pot up to the blade sinus
    scratchCtx.globalCompositeOperation = 'source-over';
    const [p0x, p0y] = projectPointToWall(pose.potX, pose.potY, pose.potZ, ray);
    const [p1x, p1y] = projectPointToWall(pose.midX, pose.midY, pose.midZ, ray);
    const [p2x, p2y] = projectPointToWall(pose.attX, pose.attY, pose.attZ, ray);

    drawTaperedQuadCurve(
        scratchCtx,
        p0x,
        p0y,
        p1x,
        p1y,
        p2x,
        p2y,
        Math.max(1.8, pose.bladePx * 0.044),
        Math.max(1.1, pose.bladePx * 0.025),
        18
    );

    targetCtx.save();
    targetCtx.globalAlpha = leaf.weight;
    targetCtx.drawImage(scratch, 0, 0);
    targetCtx.restore();
}

export type MonsteraDepthRange = { minZ: number; maxZ: number };

export type MonsteraDepthDebugBuffers = {
    /** Stores nearest opaque pixel's total wall distance zTotal (refDim units). */
    depth: Float32Array;
    /** Stores accumulated opaque alpha mask for debug heatmap rendering. */
    alpha: Float32Array;
};

/**
 * Compute per-slice Gaussian blur radii (in buffer px) and indoor diffuse-light fill weights:
 *   σ(zTotal) = (zTotal / |dz|) * refDim * tan(sourceAngleRad)
 *   fill(zTotal) = 1 / (1 + diffuseFill * zTotal)
 * where 1 / |dz| = sqrt(1 + slopeX² + slopeY²) is the exact oblique ray-path factor.
 */
export function computeMonsteraSliceSigmas(
    sliceCount: number,
    refDim: number,
    ray: RaySlope,
    sourceAngleDeg: number,
    wallStandoff: number,
    maxRelDepth: number,
    softnessScale: number,
    maxSigmaPx: number,
    diffuseFill: number = MONSTERA_OPTICS_DEFAULTS.diffuseFill
): { sigmas: number[]; fills: number[]; zMin: number; zMax: number; invCosI: number; pxPerUnitZ: number } {
    const invCosI = Math.hypot(1, ray.slopeX, ray.slopeY);
    const tanAlpha = Math.tan((Math.max(0.05, Math.min(20, sourceAngleDeg)) * Math.PI) / 180);
    const pxPerUnitZ = refDim * invCosI * tanAlpha * Math.max(0, softnessScale);
    const kFill = Math.max(0, diffuseFill);
    const zMin = Math.max(0, wallStandoff);
    const zMax = zMin + Math.max(0.25, maxRelDepth);
    const denom = Math.max(1, sliceCount - 1);
    const sigmas: number[] = [];
    const fills: number[] = [];
    for (let k = 0; k < sliceCount; k++) {
        const z = zMin + ((zMax - zMin) * k) / denom;
        sigmas.push(Math.min(maxSigmaPx, z * pxPerUnitZ));
        fills.push(1 / (1 + kFill * z));
    }
    return { sigmas, fills, zMin, zMax, invCosI, pxPerUnitZ };
}

/**
 * Accumulate one blurred depth slice into `accum` in front-to-back (nearest → farthest) order,
 * tracking remaining unblocked direct light in `remaining`.
 * - Within a single tilted leaf split across adjacent slices, linear tent weights sum cleanly
 *   with exact partition of unity (zero banding or seams) and smoothly glide fill(z).
 * - Where a near leaf overlaps a far leaf, the far leaf can only intercept the direct light
 *   still leaking through the near leaf's slits/penumbra, and ambient bounce fill(z) is never
 *   artificially cancelled into harsh black 1.0 patches.
 */
export function accumulateMonsteraSliceFrontToBack(
    blurredSlice: Float32Array,
    fillWeight: number,
    accum: Float32Array,
    remaining: Float32Array
): void {
    const n = accum.length;
    for (let i = 0; i < n; i++) {
        const rem = remaining[i];
        if (rem <= 1e-4) continue;
        const b = blurredSlice[i];
        if (b <= 1e-4) continue;
        const take = b < rem ? b : rem;
        accum[i] += take * fillWeight;
        remaining[i] = rem - take;
    }
}

/** ROI variant of `accumulateMonsteraSliceFrontToBack` skipping mathematically zero pixels outside the slice box. */
export function accumulateMonsteraSliceFrontToBackROI(
    blurredSlice: Float32Array,
    fillWeight: number,
    accum: Float32Array,
    remaining: Float32Array,
    width: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
): void {
    for (let y = minY; y <= maxY; y++) {
        const row = y * width;
        const start = row + minX;
        const end = row + maxX;
        for (let i = start; i <= end; i++) {
            const b = blurredSlice[i];
            if (b <= 1e-4) continue;
            const rem = remaining[i];
            if (rem <= 1e-4) continue;
            const take = b < rem ? b : rem;
            accum[i] += take * fillWeight;
            remaining[i] = rem - take;
        }
    }
}

/**
 * Rasterize a 3D Monstera leaf and soft-splat every opaque pixel into `depthBins`
 * according to its true curved-surface wall distance z(u, v) + wallStandoff.
 * Uses linear tent weights between adjacent bins so Gaussian blurring preserves exact
 * partition of unity across tilted blades with zero banding or halo seams.
 *
 * Optional `binBounds` (length >= 4 * sliceCount, packed `[minX, minY, maxX, maxY]`) records
 * the tight non-zero bounding box of each touched slice for exact ROI blur & accumulation.
 * Pass `skipInitialClear = true` when the caller knows `scratch` is already cleared (this
 * function clears every dirty sub-rect it draws before returning).
 */
export function splatProceduralMonsteraDepth(
    depthBins: readonly Float32Array[],
    binActive: boolean[],
    scratch: HTMLCanvasElement,
    scratchCtx: CanvasRenderingContext2D,
    leaf: ProceduralMonsteraLeaf,
    motion: LeafMotionState,
    bw: number,
    bh: number,
    refDim: number,
    sizeScale: number,
    ray: RaySlope,
    wallStandoff: number,
    zMin: number,
    zMax: number,
    debug?: MonsteraDepthDebugBuffers,
    binBounds?: Int32Array,
    skipInitialClear = false
): MonsteraDepthRange | null {
    const pose = prepareMonsteraPose(leaf, motion, bw, bh, refDim, sizeScale);
    if (!pose) return null;

    const sliceCount = depthBins.length;
    if (sliceCount === 0) return null;
    const maxSlice = sliceCount - 1;
    const invZSpan = maxSlice / Math.max(1e-4, zMax - zMin);
    const invRef = 1 / Math.max(1, refDim);
    const inv255 = 1 / 255;

    if (scratch.width !== bw || scratch.height !== bh) {
        scratch.width = bw;
        scratch.height = bh;
        scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    } else if (!skipInitialClear) {
        scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
        scratchCtx.clearRect(0, 0, bw, bh);
    }

    let obsMinZ = Infinity;
    let obsMaxZ = -Infinity;

    // 1. Blade pixels with per-pixel 3D curved surface depth z(u, v)
    const bladeBox = rasterizeMonsteraBlade(scratchCtx, leaf, motion, pose.basis, pose.bladePx, ray, bw, bh);
    let bladeAlphaData: Uint8ClampedArray | null = null;
    let bladeW = 0;

    if (bladeBox) {
        const { minX, minY, maxX, maxY } = bladeBox;
        bladeW = maxX - minX + 1;
        const bladeH = maxY - minY + 1;
        bladeAlphaData = scratchCtx.getImageData(minX, minY, bladeW, bladeH).data;

        const { basis, bladePx } = pose;
        const oWx = basis.ox + basis.oz * ray.slopeX;
        const oWy = basis.oy + basis.oz * ray.slopeY;
        // Planar projection Jacobian ∂(wx, wy) / ∂(u, v)
        const j11 = (basis.fx + basis.fz * ray.slopeX) * bladePx;
        const j21 = (basis.fy + basis.fz * ray.slopeY) * bladePx;
        const j12 = (basis.rx + basis.rz * ray.slopeX) * bladePx;
        const j22 = (basis.ry + basis.rz * ray.slopeY) * bladePx;
        const det = j11 * j22 - j12 * j21;
        const scaleSq = bladePx * bladePx;
        const invDet =
            Math.abs(det) > 0.02 * scaleSq ? 1 / det : det / (det * det + 0.0004 * scaleSq * scaleSq);
        const iuX = j22 * invDet;
        const iuY = -j12 * invDet;
        const ivX = -j21 * invDet;
        const ivY = j11 * invDet;

        const oz = basis.oz;
        const fzS = basis.fz * bladePx;
        const rzS = basis.rz * bladePx;
        const nzS = basis.nz * bladePx;
        const droopEff = -leaf.droop + motion.bladeFlex * 0.26;
        const cup = leaf.cup;
        const twist = leaf.twist + (motion.torsion ?? 0) * 0.32;
        const occScale = inv255 * leaf.weight;
        const dx0 = minX + 0.5 - oWx;

        let alphaOff = 3;
        for (let ly = 0; ly < bladeH; ly++) {
            const wy = minY + ly;
            const dy = wy + 0.5 - oWy;
            const rowOut = wy * bw;
            let uLin = iuY * dy + iuX * dx0;
            let vLin = ivY * dy + ivX * dx0;

            for (let lx = 0; lx < bladeW; lx++, alphaOff += 4, uLin += iuX, vLin += ivX) {
                const aByte = bladeAlphaData[alphaOff];
                if (aByte === 0) continue;

                const wx = minX + lx;
                const u = uLin < -0.36 ? -0.36 : uLin > 1.04 ? 1.04 : uLin;
                const v = vLin < -0.78 ? -0.78 : vLin > 0.78 ? 0.78 : vLin;

                const uPos = u > 0 ? u : 0;
                const absV = v < 0 ? -v : v;
                const wN = droopEff * uPos * uPos + cup * absV * Math.sqrt(absV) + twist * uPos * v;
                const zRel = (oz + fzS * u + rzS * v + nzS * wN) * invRef;
                const zTotal = zRel + wallStandoff > 0.005 ? zRel + wallStandoff : 0.005;

                if (aByte >= 128) {
                    if (zTotal < obsMinZ) obsMinZ = zTotal;
                    if (zTotal > obsMaxZ) obsMaxZ = zTotal;
                }

                const idx = rowOut + wx;
                const occ = aByte * occScale;
                const rawF = (zTotal - zMin) * invZSpan;
                const f = rawF <= 0 ? 0 : rawF >= maxSlice ? maxSlice : rawF;
                const k0 = f >= maxSlice ? maxSlice : f | 0;
                const frac = f - k0;
                const c0 = occ * (1 - frac);
                if (c0 > 1e-4) {
                    const b0 = depthBins[k0];
                    b0[idx] += c0 * (1 - b0[idx]);
                    binActive[k0] = true;
                    if (binBounds) {
                        const bo = k0 * 4;
                        if (wx < binBounds[bo]) binBounds[bo] = wx;
                        if (wy < binBounds[bo + 1]) binBounds[bo + 1] = wy;
                        if (wx > binBounds[bo + 2]) binBounds[bo + 2] = wx;
                        if (wy > binBounds[bo + 3]) binBounds[bo + 3] = wy;
                    }
                }
                if (frac > 1e-4 && k0 < maxSlice) {
                    const k1 = k0 + 1;
                    const c1 = occ * frac;
                    const b1 = depthBins[k1];
                    b1[idx] += c1 * (1 - b1[idx]);
                    binActive[k1] = true;
                    if (binBounds) {
                        const bo = k1 * 4;
                        if (wx < binBounds[bo]) binBounds[bo] = wx;
                        if (wy < binBounds[bo + 1]) binBounds[bo + 1] = wy;
                        if (wx > binBounds[bo + 2]) binBounds[bo + 2] = wx;
                        if (wy > binBounds[bo + 3]) binBounds[bo + 3] = wy;
                    }
                }
                if (debug) {
                    const prevA = debug.alpha[idx];
                    if (prevA < 0.05 || zTotal < debug.depth[idx]) {
                        debug.depth[idx] = zTotal;
                    }
                    debug.alpha[idx] = Math.min(1, prevA + occ * (1 - prevA));
                }
            }
        }
        scratchCtx.clearRect(minX, minY, bladeW, bladeH);
    }

    // 2. Arching petiole pixels with smooth depth interpolation from potZ → midZ → attZ
    const p0x = pose.potX + pose.potZ * ray.slopeX;
    const p0y = pose.potY + pose.potZ * ray.slopeY;
    const p1x = pose.midX + pose.midZ * ray.slopeX;
    const p1y = pose.midY + pose.midZ * ray.slopeY;
    const p2x = pose.attX + pose.attZ * ray.slopeX;
    const p2y = pose.attY + pose.attZ * ray.slopeY;
    const wStart = Math.max(1.8, pose.bladePx * 0.044);
    const wEnd = Math.max(1.1, pose.bladePx * 0.025);
    const pad = Math.ceil(wStart) + 2;

    const sMinX = Math.max(0, Math.floor(Math.min(p0x, p1x, p2x)) - pad);
    const sMinY = Math.max(0, Math.floor(Math.min(p0y, p1y, p2y)) - pad);
    const sMaxX = Math.min(bw - 1, Math.ceil(Math.max(p0x, p1x, p2x)) + pad);
    const sMaxY = Math.min(bh - 1, Math.ceil(Math.max(p0y, p1y, p2y)) + pad);

    if (sMaxX >= sMinX && sMaxY >= sMinY) {
        scratchCtx.globalCompositeOperation = 'source-over';
        scratchCtx.fillStyle = '#000';
        drawTaperedQuadCurve(scratchCtx, p0x, p0y, p1x, p1y, p2x, p2y, wStart, wEnd, 18);

        const sw = sMaxX - sMinX + 1;
        const sh = sMaxY - sMinY + 1;
        const sData = scratchCtx.getImageData(sMinX, sMinY, sw, sh).data;

        const sdx = p2x - p0x;
        const sdy = p2y - p0y;
        const invSLenSq = 1 / Math.max(1, sdx * sdx + sdy * sdy);
        const z0 = pose.potZ * invRef;
        const z1 = pose.midZ * invRef;
        const z2 = pose.attZ * invRef;
        const wLeaf = leaf.weight;
        const bMinX = bladeBox ? bladeBox.minX : 0;
        const bMaxX = bladeBox ? bladeBox.maxX : -1;
        const bMinY = bladeBox ? bladeBox.minY : 0;
        const bMaxY = bladeBox ? bladeBox.maxY : -1;

        let alphaOff = 3;
        for (let ly = 0; ly < sh; ly++) {
            const wy = sMinY + ly;
            const rowOut = wy * bw;
            const inBladeY = bladeAlphaData !== null && wy >= bMinY && wy <= bMaxY;
            const bRow = inBladeY ? (wy - bMinY) * bladeW : 0;
            const tRow = (wy + 0.5 - p0y) * sdy * invSLenSq;

            for (let lx = 0; lx < sw; lx++, alphaOff += 4) {
                const aByte = sData[alphaOff];
                if (aByte === 0) continue;

                const wx = sMinX + lx;
                let a = aByte * inv255;
                // Avoid double-counting the leaf's own petiole where hidden behind its blade
                if (inBladeY && wx >= bMinX && wx <= bMaxX) {
                    const ba = bladeAlphaData![(bRow + (wx - bMinX)) * 4 + 3] * inv255;
                    a *= 1 - ba;
                    if (a <= 1e-3) continue;
                }

                let t = tRow + (wx + 0.5 - p0x) * sdx * invSLenSq;
                if (t < 0) t = 0;
                else if (t > 1) t = 1;
                const mt = 1 - t;
                const zRel = mt * mt * z0 + 2 * mt * t * z1 + t * t * z2;
                const zTotal = zRel + wallStandoff > 0.005 ? zRel + wallStandoff : 0.005;

                const idx = rowOut + wx;
                const occ = a * wLeaf;
                const rawF = (zTotal - zMin) * invZSpan;
                const f = rawF <= 0 ? 0 : rawF >= maxSlice ? maxSlice : rawF;
                const k0 = f >= maxSlice ? maxSlice : f | 0;
                const frac = f - k0;
                const c0 = occ * (1 - frac);
                if (c0 > 1e-4) {
                    const b0 = depthBins[k0];
                    b0[idx] += c0 * (1 - b0[idx]);
                    binActive[k0] = true;
                    if (binBounds) {
                        const bo = k0 * 4;
                        if (wx < binBounds[bo]) binBounds[bo] = wx;
                        if (wy < binBounds[bo + 1]) binBounds[bo + 1] = wy;
                        if (wx > binBounds[bo + 2]) binBounds[bo + 2] = wx;
                        if (wy > binBounds[bo + 3]) binBounds[bo + 3] = wy;
                    }
                }
                if (frac > 1e-4 && k0 < maxSlice) {
                    const k1 = k0 + 1;
                    const c1 = occ * frac;
                    const b1 = depthBins[k1];
                    b1[idx] += c1 * (1 - b1[idx]);
                    binActive[k1] = true;
                    if (binBounds) {
                        const bo = k1 * 4;
                        if (wx < binBounds[bo]) binBounds[bo] = wx;
                        if (wy < binBounds[bo + 1]) binBounds[bo + 1] = wy;
                        if (wx > binBounds[bo + 2]) binBounds[bo + 2] = wx;
                        if (wy > binBounds[bo + 3]) binBounds[bo + 3] = wy;
                    }
                }
                if (debug) {
                    const prevA = debug.alpha[idx];
                    if (prevA < 0.05 || zTotal < debug.depth[idx]) {
                        debug.depth[idx] = zTotal;
                    }
                    debug.alpha[idx] = Math.min(1, prevA + occ * (1 - prevA));
                }
            }
        }
        scratchCtx.clearRect(sMinX, sMinY, sw, sh);
    }

    return obsMaxZ >= obsMinZ ? { minZ: obsMinZ, maxZ: obsMaxZ } : null;
}

let quadBufX = new Float64Array(64);
let quadBufY = new Float64Array(64);
let quadBufRX = new Float64Array(64);
let quadBufRY = new Float64Array(64);

function ensureQuadBuf(len: number): void {
    if (quadBufX.length >= len) return;
    quadBufX = new Float64Array(len);
    quadBufY = new Float64Array(len);
    quadBufRX = new Float64Array(len);
    quadBufRY = new Float64Array(len);
}

/** Stroke a smoothly tapered quadratic Bezier branch/petiole as a filled polygon. */
function drawTaperedQuadCurve(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    wStart: number,
    wEnd: number,
    steps = 12
): void {
    const count = steps + 1;
    ensureQuadBuf(count);

    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
        const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
        const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
        const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
        const len = Math.hypot(tx, ty) || 1;
        const nx = -ty / len;
        const ny = tx / len;
        const hw = (wStart + (wEnd - wStart) * t) * 0.5;
        quadBufX[i] = x + nx * hw;
        quadBufY[i] = y + ny * hw;
        quadBufRX[i] = x - nx * hw;
        quadBufRY[i] = y - ny * hw;
    }

    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(quadBufX[0], quadBufY[0]);
    for (let i = 1; i < count; i++) ctx.lineTo(quadBufX[i], quadBufY[i]);
    for (let i = steps; i >= 0; i--) ctx.lineTo(quadBufRX[i], quadBufRY[i]);
    ctx.closePath();
    ctx.fill();
}

/* -------------------------------------------------------------------------- */
/* 2. Courtyard Tree Branch (olive / ficus alternate phyllotaxis)             */
/* -------------------------------------------------------------------------- */

export type SimpleLeaf3D = {
    /** Parameter along parent twig in [0.1, 1.0]. */
    t: number;
    lengthScale: number;
    widthRatio: number;
    yaw: number;
    pitch: number;
    roll: number;
    droop: number;
    /** Subtle acuminate taper exponent (0.65 = plump ovate, 1.15 = sleek lanceolate). */
    shapeExp: number;
    petioleFrac: number;
};

export type TreeTwig = {
    /** Attach parameter along parent bough in [0.18, 0.96]. */
    parentT: number;
    /** Offset endpoint relative to parent attachment (normalized screen units). */
    dx: number;
    dy: number;
    dz: number;
    bendX: number;
    bendY: number;
    thickness: number;
    leaves: readonly SimpleLeaf3D[];
    phaseOffset: number;
};

export type TreeBough = {
    x0: number;
    y0: number;
    z0: number;
    x1: number;
    y1: number;
    z1: number;
    bendX: number;
    bendY: number;
    thickness: number;
    isFar: boolean;
    weight: number;
    twigs: readonly TreeTwig[];
    directLeaves: readonly SimpleLeaf3D[];
    oscillator: LeafOscillatorParams;
};

function sampleQuad3D(
    x0: number,
    y0: number,
    z0: number,
    cx: number,
    cy: number,
    cz: number,
    x1: number,
    y1: number,
    z1: number,
    t: number
): [number, number, number] {
    const mt = 1 - t;
    return [
        mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
        mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
        mt * mt * z0 + 2 * mt * t * cz + t * t * z1
    ];
}

function makeSimpleLeaf(
    rng: Rng,
    t: number,
    twigAngle: number,
    side: -1 | 1,
    baseLen: number,
    widthRange: [number, number],
    shapeExp: number
): SimpleLeaf3D {
    // Natural size taper: biggest leaves near middle of shoot, smaller buds near tip
    const envelope = 0.65 + 0.55 * Math.sin(Math.min(1, t) * Math.PI * 0.85);
    return {
        t,
        lengthScale: baseLen * envelope * randRange(rng, 0.72, 1.28),
        widthRatio: randRange(rng, widthRange[0], widthRange[1]),
        yaw: twigAngle + side * randRange(rng, 0.42, 1.08) + randRange(rng, -0.18, 0.18),
        pitch: randRange(rng, -0.78, 0.78),
        roll: randRange(rng, -1.05, 1.05),
        droop: randRange(rng, 0.08, 0.28),
        shapeExp,
        petioleFrac: randRange(rng, 0.12, 0.24)
    };
}

export function generateTreeCanopy(seed: number): TreeBough[] {
    const rng = createSeededRng(seed + 101);
    const templates = [
        // 1. Primary graceful bough arching down-left from top-right
        { x0: [0.98, 1.12], y0: [-0.08, 0.06], z0: [0.1, 0.16], dx: [-0.36, -0.26], dy: [0.34, 0.48], dz: [0.04, 0.1], far: false, w: 0.96, twigs: [4, 5] },
        // 2. Mid-right arching branch extending gently downward & inward
        { x0: [1.06, 1.16], y0: [0.22, 0.38], z0: [0.12, 0.2], dx: [-0.32, -0.22], dy: [0.26, 0.4], dz: [0.05, 0.12], far: false, w: 0.9, twigs: [3, 5] },
        // 3. High upper-right delicate drooping spray (kept right of the top-right nav toggle icons)
        { x0: [0.91, 1.03], y0: [-0.1, -0.02], z0: [0.15, 0.23], dx: [-0.18, -0.11], dy: [0.26, 0.38], dz: [0.04, 0.1], far: false, w: 0.84, twigs: [3, 4] },
        // 4. Distant soft background bough (dreamy atmospheric komorebi depth!)
        { x0: [0.92, 1.08], y0: [-0.06, 0.16], z0: [0.38, 0.5], dx: [-0.4, -0.26], dy: [0.42, 0.58], dz: [0.05, 0.12], far: true, w: 0.52, twigs: [4, 5] },
        // 5. Lower-right drooping shoot framing footer margin
        { x0: [1.08, 1.16], y0: [0.54, 0.68], z0: [0.12, 0.22], dx: [-0.28, -0.18], dy: [0.2, 0.3], dz: [0.03, 0.1], far: false, w: 0.8, twigs: [3, 4] },
        // 6. Far mid-lower out-of-focus foliage branch
        { x0: [1.02, 1.14], y0: [0.34, 0.52], z0: [0.38, 0.52], dx: [-0.36, -0.24], dy: [0.32, 0.46], dz: [0.04, 0.1], far: true, w: 0.45, twigs: [3, 4] },
        // 7. Extra high fine twig spray
        { x0: [0.7, 0.84], y0: [-0.1, -0.03], z0: [0.26, 0.36], dx: [-0.18, -0.1], dy: [0.2, 0.32], dz: [0.03, 0.08], far: true, w: 0.5, twigs: [2, 3] },
        // 8. Extra upper-right overlapping shoot
        { x0: [1.05, 1.15], y0: [0.08, 0.2], z0: [0.16, 0.24], dx: [-0.26, -0.17], dy: [0.22, 0.34], dz: [0.04, 0.1], far: false, w: 0.78, twigs: [2, 4] }
    ];

    return templates.map((tpl, idx) => {
        const x0 = randRange(rng, tpl.x0[0], tpl.x0[1]);
        const y0 = randRange(rng, tpl.y0[0], tpl.y0[1]);
        const z0 = randRange(rng, tpl.z0[0], tpl.z0[1]);
        const dx = randRange(rng, tpl.dx[0], tpl.dx[1]);
        const dy = randRange(rng, tpl.dy[0], tpl.dy[1]);
        const dz = randRange(rng, tpl.dz[0], tpl.dz[1]);
        const mainAngle = Math.atan2(dy, dx);

        const twigCount = randInt(rng, tpl.twigs[0], tpl.twigs[1]);
        const twigs: TreeTwig[] = [];

        for (let k = 0; k < twigCount; k++) {
            const parentT = 0.2 + (k / Math.max(1, twigCount)) * 0.72 + randRange(rng, -0.04, 0.04);
            const side: -1 | 1 = k % 2 === 0 ? 1 : -1;
            const branchAngle = mainAngle + side * randRange(rng, 0.38, 0.85) + 0.14; // mild downward gravitropism
            const twigLen = randRange(rng, 0.11, 0.2) * (1.1 - parentT * 0.38);
            const tdx = Math.cos(branchAngle) * twigLen;
            const tdy = Math.sin(branchAngle) * twigLen;
            const leafCount = randInt(rng, 5, 8);
            const leaves: SimpleLeaf3D[] = [];

            for (let li = 0; li < leafCount; li++) {
                const lt = 0.2 + (li / Math.max(1, leafCount - 1)) * 0.78;
                const lSide: -1 | 1 = li % 2 === 0 ? 1 : -1;
                leaves.push(makeSimpleLeaf(rng, lt, branchAngle, lSide, 0.088, [0.27, 0.43], 0.85));
            }
            // Terminal tip leaf
            leaves.push({
                t: 1.0,
                lengthScale: randRange(rng, 0.055, 0.082),
                widthRatio: randRange(rng, 0.26, 0.38),
                yaw: branchAngle + randRange(rng, -0.2, 0.2),
                pitch: randRange(rng, -0.5, 0.5),
                roll: randRange(rng, -0.7, 0.7),
                droop: randRange(rng, 0.1, 0.24),
                shapeExp: 0.9,
                petioleFrac: 0.1
            });

            twigs.push({
                parentT: Math.max(0.14, Math.min(0.95, parentT)),
                dx: tdx,
                dy: tdy,
                dz: randRange(rng, -0.05, 0.08),
                bendX: randRange(rng, -0.025, 0.025),
                bendY: randRange(rng, 0.015, 0.05),
                thickness: Math.max(0.9, (1 - parentT * 0.45) * 2.2),
                leaves,
                phaseOffset: randRange(rng, 0, Math.PI * 2)
            });
        }

        // Sparse direct leaves along the outer main bough tip
        const directLeaves: SimpleLeaf3D[] = [];
        for (let di = 0; di < 4; di++) {
            const dt = 0.58 + di * 0.13;
            directLeaves.push(makeSimpleLeaf(rng, dt, mainAngle, di % 2 === 0 ? 1 : -1, 0.082, [0.28, 0.42], 0.85));
        }

        return {
            x0,
            y0,
            z0,
            x1: x0 + dx,
            y1: y0 + dy,
            z1: z0 + dz,
            bendX: randRange(rng, -0.04, 0.05),
            bendY: randRange(rng, -0.06, 0.03), // gentle arch outward before drooping down
            thickness: randRange(rng, 3.4, 4.8),
            isFar: tpl.far,
            weight: tpl.w,
            twigs,
            directLeaves,
            oscillator: {
                omegaStem: randRange(rng, 0.58, 0.86),
                zetaStem: randRange(rng, 0.34, 0.44),
                gain: randRange(rng, 0.9, 1.35),
                omegaBlade: randRange(rng, 1.45, 2.2),
                zetaBlade: randRange(rng, 0.4, 0.5),
                lagSec: idx * 0.26 + randRange(rng, 0, 0.25)
            }
        };
    });
}

function drawSimpleLeaf3D(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    oz: number,
    leaf: SimpleLeaf3D,
    lenPx: number,
    swayYaw: number,
    swayPitch: number,
    ray: RaySlope
): void {
    if (lenPx < 3) return;
    const basis = buildLeafBasis(ox, oy, oz, leaf.yaw + swayYaw, leaf.pitch + swayPitch, leaf.roll);
    const sx = ray.slopeX;
    const sy = ray.slopeY;
    const pOx = ox + oz * sx;
    const pOy = oy + oz * sy;
    const pFx = (basis.fx + basis.fz * sx) * lenPx;
    const pFy = (basis.fy + basis.fz * sy) * lenPx;
    const pRx = (basis.rx + basis.rz * sx) * lenPx;
    const pRy = (basis.ry + basis.rz * sy) * lenPx;
    const pNx = (basis.nx + basis.nz * sx) * lenPx;
    const pNy = (basis.ny + basis.nz * sy) * lenPx;

    // Tiny petiole stalk
    const baseU = leaf.petioleFrac;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(0.7, lenPx * 0.035);
    ctx.beginPath();
    ctx.moveTo(pOx, pOy);
    ctx.lineTo(pOx + pFx * baseU, pOy + pFy * baseU);
    ctx.stroke();

    // Ovate / lanceolate leaf blade projected in 3D with natural droop
    const steps = 10;
    const hw = leaf.widthRatio * 0.5;
    const spanU = 1 - baseU;
    ensureQuadBuf(steps + 1);

    ctx.fillStyle = '#000';
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
        const s = i / steps;
        const u = baseU + s * spanU;
        const v = hw * Math.pow(Math.sin(s * Math.PI), leaf.shapeExp) * (1.14 - 0.34 * s);
        const w = -leaf.droop * s * s;
        const cx = pOx + pFx * u + pNx * w;
        const cy = pOy + pFy * u + pNy * w;
        const dvx = pRx * v;
        const dvy = pRy * v;
        quadBufRX[i] = cx - dvx;
        quadBufRY[i] = cy - dvy;
        if (i === 0) ctx.moveTo(cx + dvx, cy + dvy);
        else ctx.lineTo(cx + dvx, cy + dvy);
    }
    for (let i = steps - 1; i >= 0; i--) {
        ctx.lineTo(quadBufRX[i], quadBufRY[i]);
    }
    ctx.closePath();
    ctx.fill();
}

export function drawTreeBough(
    ctx: CanvasRenderingContext2D,
    bough: TreeBough,
    motion: LeafMotionState,
    bw: number,
    bh: number,
    refDim: number,
    sizeScale: number,
    ray: RaySlope
): void {
    ctx.save();
    ctx.globalAlpha = bough.weight;

    const x0 = bough.x0 * bw;
    const y0 = bough.y0 * bh;
    const z0 = bough.z0 * refDim;
    const dx = (bough.x1 - bough.x0) * bw;
    const dy = (bough.y1 - bough.y0) * bh;
    const cT = Math.cos(motion.theta);
    const sT = Math.sin(motion.theta);
    const x1 = x0 + dx * cT - dy * sT;
    const y1 = y0 + dx * sT + dy * cT;
    const z1 = bough.z1 * refDim;
    const cx = (x0 + x1) * 0.5 + bough.bendX * bw + motion.bladeFlex * refDim * 0.04;
    const cy = (y0 + y1) * 0.5 + bough.bendY * bh;
    const cz = (z0 + z1) * 0.5;

    const [p0x, p0y] = projectPointToWall(x0, y0, z0, ray);
    const [pcx, pcy] = projectPointToWall(cx, cy, cz, ray);
    const [p1x, p1y] = projectPointToWall(x1, y1, z1, ray);
    const scaleW = bw / 420;
    drawTaperedQuadCurve(ctx, p0x, p0y, pcx, pcy, p1x, p1y, bough.thickness * scaleW, bough.thickness * 0.28 * scaleW);

    for (const twig of bough.twigs) {
        const [tx0, ty0, tz0] = sampleQuad3D(x0, y0, z0, cx, cy, cz, x1, y1, z1, twig.parentT);
        const twigAngleDelta =
            motion.theta * (1.1 + twig.parentT * 0.4) +
            motion.bladeFlex * 0.6 * Math.sin(motion.flutterPhase + twig.phaseOffset);
        const ct = Math.cos(twigAngleDelta);
        const st = Math.sin(twigAngleDelta);
        const rawDx = twig.dx * bw * sizeScale;
        const rawDy = twig.dy * bh * sizeScale;
        const tx1 = tx0 + rawDx * ct - rawDy * st;
        const ty1 = ty0 + rawDx * st + rawDy * ct;
        const tz1 = tz0 + twig.dz * refDim;
        const tcx = (tx0 + tx1) * 0.5 + twig.bendX * bw;
        const tcy = (ty0 + ty1) * 0.5 + twig.bendY * bh;
        const tcz = (tz0 + tz1) * 0.5;

        const [q0x, q0y] = projectPointToWall(tx0, ty0, tz0, ray);
        const [qcx, qcy] = projectPointToWall(tcx, tcy, tcz, ray);
        const [q1x, q1y] = projectPointToWall(tx1, ty1, tz1, ray);
        drawTaperedQuadCurve(ctx, q0x, q0y, qcx, qcy, q1x, q1y, twig.thickness * scaleW, 0.65 * scaleW, 8);

        for (const leaf of twig.leaves) {
            const [lx, ly, lz] = sampleQuad3D(tx0, ty0, tz0, tcx, tcy, tcz, tx1, ty1, tz1, leaf.t);
            const micro = motion.flutterAmp * 4.2 * Math.sin(motion.flutterPhase * 1.4 + leaf.t * 6 + twig.phaseOffset);
            drawSimpleLeaf3D(
                ctx,
                lx,
                ly,
                lz,
                leaf,
                leaf.lengthScale * refDim * sizeScale,
                twigAngleDelta + micro,
                motion.bladeFlex * 0.45 + micro * 0.5,
                ray
            );
        }
    }

    for (const leaf of bough.directLeaves) {
        const [lx, ly, lz] = sampleQuad3D(x0, y0, z0, cx, cy, cz, x1, y1, z1, leaf.t);
        drawSimpleLeaf3D(
            ctx,
            lx,
            ly,
            lz,
            leaf,
            leaf.lengthScale * refDim * sizeScale,
            motion.theta * 1.2,
            motion.bladeFlex * 0.4,
            ray
        );
    }

    ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 3. Teahouse Bamboo Stand                                                   */
/* -------------------------------------------------------------------------- */

export type BambooNodeCluster = {
    t: number;
    side: -1 | 1;
    twigDx: number;
    twigDy: number;
    twigDz: number;
    leaves: readonly SimpleLeaf3D[];
    phase: number;
};

export type BambooCulm = {
    x0: number;
    y0: number;
    z0: number;
    x1: number;
    y1: number;
    z1: number;
    bendX: number;
    bendY: number;
    baseWidth: number;
    isFar: boolean;
    weight: number;
    nodePositions: readonly number[];
    clusters: readonly BambooNodeCluster[];
    oscillator: LeafOscillatorParams;
};

export function generateBambooStand(seed: number): BambooCulm[] {
    const rng = createSeededRng(seed + 211);
    const specs = [
        { x0: [0.94, 1.02], lean: [-0.26, -0.15], topY: [-0.04, 0.12], z: [0.1, 0.17], w: 0.96, far: false, thick: 4.4 },
        { x0: [0.83, 0.92], lean: [-0.22, -0.11], topY: [0.06, 0.22], z: [0.16, 0.25], w: 0.88, far: false, thick: 3.6 },
        { x0: [1.01, 1.09], lean: [-0.14, -0.04], topY: [0.02, 0.18], z: [0.12, 0.2], w: 0.9, far: false, thick: 4.0 },
        { x0: [0.88, 0.98], lean: [-0.28, -0.14], topY: [-0.06, 0.1], z: [0.38, 0.5], w: 0.48, far: true, thick: 4.2 },
        { x0: [0.75, 0.83], lean: [-0.18, -0.07], topY: [0.22, 0.38], z: [0.2, 0.3], w: 0.78, far: false, thick: 3.1 },
        { x0: [0.97, 1.06], lean: [-0.24, -0.12], topY: [0.14, 0.28], z: [0.36, 0.48], w: 0.44, far: true, thick: 3.5 },
        { x0: [0.8, 0.88], lean: [-0.16, -0.05], topY: [0.34, 0.48], z: [0.14, 0.22], w: 0.76, far: false, thick: 2.8 },
        { x0: [1.05, 1.13], lean: [-0.22, -0.1], topY: [0.08, 0.24], z: [0.26, 0.38], w: 0.56, far: true, thick: 3.4 }
    ];

    return specs.map((sp, idx) => {
        const x0 = randRange(rng, sp.x0[0], sp.x0[1]);
        const y0 = randRange(rng, 1.04, 1.12);
        const z0 = randRange(rng, sp.z[0], sp.z[1]);
        const x1 = x0 + randRange(rng, sp.lean[0], sp.lean[1]);
        const y1 = randRange(rng, sp.topY[0], sp.topY[1]);
        const z1 = z0 + randRange(rng, 0.02, 0.1);
        const nodePositions = [0.22, 0.4, 0.56, 0.71, 0.85, 0.96];
        const clusters: BambooNodeCluster[] = [];

        for (let ni = 1; ni < nodePositions.length; ni++) {
            if (rng() < 0.28 && ni < 4) continue; // keep negative space airy like ink-wash painting
            const t = nodePositions[ni];
            const side: -1 | 1 = (ni + idx) % 2 === 0 ? -1 : 1;
            const twigAngle = -Math.PI * 0.5 + side * randRange(rng, 0.52, 1.02);
            const twigLen = randRange(rng, 0.08, 0.16);
            const count = randInt(rng, 3, 5);
            const leaves: SimpleLeaf3D[] = [];

            // Classic fanning spray of crisp drooping lanceolate bamboo leaves
            const fanCenter = twigAngle + (side < 0 ? -0.45 : 0.45) + 0.65; // graceful gravity droop
            for (let li = 0; li < count; li++) {
                const spread = count === 1 ? 0 : (li / (count - 1) - 0.5) * randRange(rng, 0.9, 1.35);
                leaves.push({
                    t: randRange(rng, 0.65, 1.0),
                    lengthScale: randRange(rng, 0.11, 0.185),
                    widthRatio: randRange(rng, 0.125, 0.185),
                    yaw: fanCenter + spread,
                    pitch: randRange(rng, -0.58, 0.58),
                    roll: randRange(rng, -0.72, 0.72),
                    droop: randRange(rng, 0.16, 0.34),
                    shapeExp: 1.05,
                    petioleFrac: 0.08
                });
            }

            clusters.push({
                t,
                side,
                twigDx: Math.cos(twigAngle) * twigLen,
                twigDy: Math.sin(twigAngle) * twigLen,
                twigDz: randRange(rng, -0.04, 0.06),
                leaves,
                phase: randRange(rng, 0, Math.PI * 2)
            });
        }

        return {
            x0,
            y0,
            z0,
            x1,
            y1,
            z1,
            bendX: randRange(rng, 0.02, 0.075), // gentle outward-then-inward bamboo bow
            bendY: randRange(rng, -0.04, 0.04),
            baseWidth: sp.thick,
            isFar: sp.far,
            weight: sp.w,
            nodePositions,
            clusters,
            oscillator: {
                omegaStem: randRange(rng, 0.48, 0.72),
                zetaStem: randRange(rng, 0.28, 0.38), // springy, elastic bamboo resonance!
                gain: randRange(rng, 0.95, 1.4),
                omegaBlade: randRange(rng, 1.7, 2.5),
                zetaBlade: randRange(rng, 0.38, 0.48),
                lagSec: idx * 0.24 + randRange(rng, 0, 0.2)
            }
        };
    });
}

export function drawBambooCulm(
    ctx: CanvasRenderingContext2D,
    culm: BambooCulm,
    motion: LeafMotionState,
    bw: number,
    bh: number,
    refDim: number,
    sizeScale: number,
    ray: RaySlope
): void {
    ctx.save();
    ctx.globalAlpha = culm.weight;

    const x0 = culm.x0 * bw;
    const y0 = culm.y0 * bh;
    const z0 = culm.z0 * refDim;
    const sway = motion.theta * 1.15;
    const cT = Math.cos(sway);
    const sT = Math.sin(sway);
    const dx = (culm.x1 - culm.x0) * bw;
    const dy = (culm.y1 - culm.y0) * bh;
    const x1 = x0 + dx * cT - dy * sT;
    const y1 = y0 + dx * sT + dy * cT;
    const z1 = culm.z1 * refDim;
    const cx = (x0 + x1) * 0.5 + culm.bendX * bw + motion.bladeFlex * refDim * 0.03;
    const cy = (y0 + y1) * 0.5 + culm.bendY * bh;
    const cz = (z0 + z1) * 0.5;

    const [p0x, p0y] = projectPointToWall(x0, y0, z0, ray);
    const [pcx, pcy] = projectPointToWall(cx, cy, cz, ray);
    const [p1x, p1y] = projectPointToWall(x1, y1, z1, ray);
    const sw = bw / 420;
    drawTaperedQuadCurve(ctx, p0x, p0y, pcx, pcy, p1x, p1y, culm.baseWidth * sw, culm.baseWidth * 0.42 * sw, 14);

    // Subtle swollen bamboo internode rings
    ctx.fillStyle = '#000';
    for (const nt of culm.nodePositions) {
        const [nx, ny, nz] = sampleQuad3D(x0, y0, z0, cx, cy, cz, x1, y1, z1, nt);
        const [wx, wy] = projectPointToWall(nx, ny, nz, ray);
        const r = culm.baseWidth * (0.72 - nt * 0.34) * sw;
        ctx.beginPath();
        ctx.ellipse(wx, wy, r * 1.15, Math.max(0.8, r * 0.48), sway - 0.15, 0, Math.PI * 2);
        ctx.fill();
    }

    for (const cl of culm.clusters) {
        const [bx, by, bz] = sampleQuad3D(x0, y0, z0, cx, cy, cz, x1, y1, z1, cl.t);
        const dAng = sway * (1 + cl.t * 0.35) + motion.bladeFlex * 0.55;
        const ct = Math.cos(dAng);
        const st = Math.sin(dAng);
        const rdx = cl.twigDx * bw * sizeScale;
        const rdy = cl.twigDy * bh * sizeScale;
        const ex = bx + rdx * ct - rdy * st;
        const ey = by + rdx * st + rdy * ct;
        const ez = bz + cl.twigDz * refDim;

        const [q0x, q0y] = projectPointToWall(bx, by, bz, ray);
        const [q1x, q1y] = projectPointToWall(ex, ey, ez, ray);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = Math.max(0.75, 1.25 * sw);
        ctx.beginPath();
        ctx.moveTo(q0x, q0y);
        ctx.lineTo(q1x, q1y);
        ctx.stroke();

        for (const leaf of cl.leaves) {
            const lx = bx + (ex - bx) * leaf.t;
            const ly = by + (ey - by) * leaf.t;
            const lz = bz + (ez - bz) * leaf.t;
            const flutter = motion.flutterAmp * 5.0 * Math.sin(motion.flutterPhase * 1.7 + cl.phase + leaf.yaw);
            drawSimpleLeaf3D(
                ctx,
                lx,
                ly,
                lz,
                leaf,
                leaf.lengthScale * refDim * sizeScale,
                dAng + flutter,
                motion.bladeFlex * 0.4 + flutter * 0.4,
                ray
            );
        }
    }

    ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 4. Sheer Linen Curtain Folds                                               */
/* -------------------------------------------------------------------------- */

export type CurtainFold = {
    /** Resting horizontal anchor across the right window (0.58..1.05). */
    baseU: number;
    /** Fold visual width (fraction of viewport width). */
    widthU: number;
    /** Translucent optical density (0.25..0.65). */
    density: number;
    /** Wave phase offset & harmonic speed. */
    phase: number;
    freq: number;
    /** Lower hem billow amplitude multiplier. */
    billow: number;
};

export function generateSheerCurtain(seed: number): CurtainFold[] {
    const rng = createSeededRng(seed + 307);
    const folds: CurtainFold[] = [];
    const total = 8;
    for (let i = 0; i < total; i++) {
        const u = 0.6 + (i / (total - 1)) * 0.44 + randRange(rng, -0.025, 0.025);
        folds.push({
            baseU: u,
            widthU: randRange(rng, 0.036, 0.072),
            density: randRange(rng, 0.28, 0.62) * (0.62 + (i / total) * 0.48),
            phase: randRange(rng, 0, Math.PI * 2),
            freq: randRange(rng, 0.8, 1.35),
            billow: randRange(rng, 0.75, 1.35)
        });
    }
    return folds;
}

export function drawSheerCurtain(
    ctx: CanvasRenderingContext2D,
    folds: readonly CurtainFold[],
    count: number,
    simTime: number,
    windForce: number,
    bw: number,
    bh: number,
    sizeScale: number,
    ray: RaySlope
): void {
    const active = Math.min(folds.length, Math.max(3, count));
    const slantPerH = Math.max(-0.34, Math.min(0.1, ray.slopeX * 0.14));

    ctx.save();
    // Draw from leftmost trailing edge to denser gathered right side
    const rows = 20;
    ensureQuadBuf(rows + 1);
    const startIdx = folds.length - active;
    for (let fi = startIdx; fi < folds.length; fi++) {
        const f = folds[fi];

        for (let r = 0; r <= rows; r++) {
            const v = r / rows; // 0 = pinned top rod, 1 = free billowing hem
            const free = Math.pow(v, 1.35);
            const traveling =
                Math.sin(v * 4.4 - simTime * 0.85 * f.freq + f.phase) * 0.016 +
                Math.sin(v * 2.1 - simTime * 0.42 + f.phase * 0.7) * 0.024;
            const gustPush = -Math.max(-0.4, windForce) * 0.075 * free * f.billow;
            const cx = (f.baseU + v * slantPerH + (traveling * f.billow + gustPush) * free) * bw;
            const y = (v * 1.12 - 0.06) * bh;
            // Folds fan out slightly wider toward the bottom hem
            const hw =
                f.widthU *
                bw *
                sizeScale *
                (0.45 + 0.55 * (0.55 + 0.45 * v)) *
                (0.88 + 0.18 * Math.cos(v * 3.8 + f.phase));
            quadBufX[r] = cx - hw;
            quadBufY[r] = y;
            quadBufRX[r] = cx + hw;
        }

        ctx.globalAlpha = f.density;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.moveTo(quadBufX[0], quadBufY[0]);
        for (let i = 1; i <= rows; i++) ctx.lineTo(quadBufX[i], quadBufY[i]);
        for (let i = rows; i >= 0; i--) ctx.lineTo(quadBufRX[i], quadBufY[i]);
        ctx.closePath();
        ctx.fill();
    }

    // Soft scalloped horizontal wave across the gathered sheer drape
    const grad = ctx.createLinearGradient(bw * 0.62, 0, bw, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.16)');
    grad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = grad;
    ctx.fillRect(bw * 0.56, 0, bw * 0.44, bh);

    ctx.restore();
}
