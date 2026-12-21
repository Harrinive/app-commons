import { createLoop, prefersReducedMotion, scaleSimulationDt } from '../core/loop';
import { THEME_CHANGED_EVENT } from '../core/palette';
import type {
    AnimationDefinition,
    AnimationMeta,
    AnimationOptions,
    AnimationPreviewConfig,
    EffectTuning
} from '../core/types';
import { blurScalarField, blurScalarFieldROI, type ScalarRect } from './blur';
import {
    MONSTERA_DEPTH_SLICES,
    MONSTERA_OPTICS_DEFAULTS,
    accumulateMonsteraSliceFrontToBackROI,
    computeMonsteraSliceSigmas,
    computeSunlightRefDim,
    drawBambooCulm,
    drawProceduralMonsteraLeaf,
    drawSheerCurtain,
    drawTreeBough,
    generateBambooStand,
    generateMonsteraPlant,
    generateSheerCurtain,
    generateTreeCanopy,
    splatProceduralMonsteraDepth,
    type BambooCulm,
    type CurtainFold,
    type ProceduralMonsteraLeaf,
    type TreeBough
} from './botanical';
import {
    DEFAULT_MONSTERA_SUNLIGHT,
    MONSTERA_LEAF_COUNT_DEFAULT,
    MONSTERA_LEAF_COUNT_MAX,
    MONSTERA_LEAF_COUNT_MIN,
    defaultMonsteraSunlightControls,
    type MonsteraSunlightControls,
    type SunlightVariantId
} from './controls';
import { drawStaticGrain } from './grain';
import { generateRandomSeed } from './prng';
import type { RaySlope } from './projection';
import {
    SolarTransitionState,
    evaluateSolarLighting,
    transitionDurationForDirection
} from './solar-transition';
import { SunlitThemeCssDriver } from './theme-css';
import { drawWindowLayers, fillOpenWindowAlpha, type WindowStyle } from './window-frame';
import { BreezeSimulation, cloudTransmittance, type LeafOscillatorParams } from './wind';

export type FoliageKind = 'monstera' | 'tree' | 'bamboo' | 'curtain';

export const DEFAULT_SUNLIGHT_TUNING: EffectTuning = {
    opacity: 0.9,
    particleDensity: MONSTERA_LEAF_COUNT_DEFAULT,
    particleSize: 1.0
};

export type SunlightVariantSpec = {
    meta: AnimationMeta<SunlightVariantId>;
    foliage: FoliageKind;
    windowStyle: WindowStyle;
    /** Base blur scale tweaked per species (finer bamboo/tree leaves stay slightly crisper). */
    sharpnessMul: number;
    /** Base shadow opacity multiplier so sparse bamboo/curtain feel balanced vs broad Monstera. */
    shadowMul: number;
    /** Optional default tuning overrides for this variant. */
    defaults?: EffectTuning;
    /** Optional preview-lab metadata supplied by consumers with an interactive preview UI. */
    preview?: AnimationPreviewConfig;
};

const MAX_BUFFER_WIDTH = 420;
const MIN_BUFFER_DIM = 96;

function isDarkMode(): boolean {
    return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
}

function toByte(v: number): number {
    return v >= 255 ? 255 : (v + 0.5) | 0;
}

function rgbString(rgb: readonly [number, number, number], alpha: number): string {
    return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha.toFixed(4)})`;
}

function fillRectFloat32(
    buf: Float32Array,
    width: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    value: number
): void {
    if (minX > maxX || minY > maxY) return;
    if (minX === 0 && maxX === width - 1) {
        buf.fill(value, minY * width, (maxY + 1) * width);
        return;
    }
    const endCol = maxX + 1;
    for (let y = minY; y <= maxY; y++) {
        const row = y * width;
        buf.fill(value, row + minX, row + endCol);
    }
}

type OffscreenBuffers = {
    width: number;
    height: number;
    nearCanvas: HTMLCanvasElement;
    nearCtx: CanvasRenderingContext2D;
    farCanvas: HTMLCanvasElement;
    farCtx: CanvasRenderingContext2D;
    winCanvas: HTMLCanvasElement;
    winCtx: CanvasRenderingContext2D;
    barsCanvas: HTMLCanvasElement;
    barsCtx: CanvasRenderingContext2D;
    scratchCanvas: HTMLCanvasElement;
    scratchCtx: CanvasRenderingContext2D;
    scratchClean: boolean;
    outCanvas: HTMLCanvasElement;
    outCtx: CanvasRenderingContext2D;
    outImage: ImageData;
    nearRaw: Float32Array;
    farRaw: Float32Array;
    winRaw: Float32Array;
    barsRaw: Float32Array;
    tier1: Float32Array;
    tier2: Float32Array;
    tier3: Float32Array;
    farBlur: Float32Array;
    winBlur: Float32Array;
    barsBlur: Float32Array;
    scratch: Float32Array;
    distMap: Float32Array;
    rightZoneMask: Float32Array;
    /** Wider horizontal mask blended in only during transitions so elongated shadows sweep past center. */
    wideRightZoneMask: Float32Array;
    /** Cached window aperture & mullion geometry/blur state (skips raster + blur in steady state). */
    winShiftX: number;
    winShiftY: number;
    winSlant: number;
    winIsNarrow: boolean;
    winGeomValid: boolean;
    winSigmaCached: number;
    barSigmaCached: number;
    winBlurValid: boolean;
    winHasBars: boolean;
    winRawMinX: number;
    winBlurMinX: number;
    barsBlurClean: boolean;
    /** Cached per-column inverse affine warp lookup tables (recomputed only when stretch/shear changes). */
    warpX0: Int32Array;
    warpX1: Int32Array;
    warpTx: Float32Array;
    warpYOff: Float32Array;
    warpStretchX: number;
    warpShearY: number;
    roiRect: ScalarRect;
    /** Only allocated for Monstera's physically-based per-pixel 3D depth-slice penumbra blur. */
    depthBins?: Float32Array[];
    depthBlur?: Float32Array;
    depthAccum?: Float32Array;
    depthRem?: Float32Array;
    depthActive?: boolean[];
    depthBounds?: Int32Array;
    depthPrevBounds?: Int32Array;
    accumMinX: number;
    accumMinY: number;
    accumMaxX: number;
    accumMaxY: number;
    prevOutMinX: number;
};

function createOffscreen(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create offscreen 2D context');
    return [canvas, ctx];
}

function createBuffers(viewW: number, viewH: number, useDepthSlices: boolean): OffscreenBuffers {
    const aspect = Math.max(0.35, Math.min(3.2, viewW / Math.max(1, viewH)));
    const width = Math.max(MIN_BUFFER_DIM, Math.min(MAX_BUFFER_WIDTH, Math.round(viewW * 0.3)));
    const height = Math.max(MIN_BUFFER_DIM, Math.round(width / aspect));
    const count = width * height;

    const [nearCanvas, nearCtx] = createOffscreen(width, height);
    const [farCanvas, farCtx] = createOffscreen(width, height);
    const [winCanvas, winCtx] = createOffscreen(width, height);
    const [barsCanvas, barsCtx] = createOffscreen(width, height);
    const [scratchCanvas, scratchCtx] = createOffscreen(width, height);
    const [outCanvas, outCtx] = createOffscreen(width, height);
    const outImage = outCtx.createImageData(width, height);

    const distMap = new Float32Array(count);
    const rightZoneMask = new Float32Array(count);
    const wideRightZoneMask = new Float32Array(count);

    for (let y = 0; y < height; y++) {
        const v = y / Math.max(1, height - 1);
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const u = x / Math.max(1, width - 1);
            // Distance from right-side window wall: crispest along right edge, softening leftwards
            distMap[row + x] = clamp((1 - u) * 1.05 + Math.abs(v - 0.36) * 0.16 - 0.04, 0, 1);

            // Soft diagonal fade keeping the left & center reading column serene and unboxed
            const reach = u + (1 - v) * 0.16;
            const m = clamp((reach - 0.32) / 0.44, 0, 1);
            rightZoneMask[row + x] = m * m * (3 - 2 * m);

            // Extended transition reach allowing grazing dusk/dawn silhouettes to sweep across the wall
            const wm = clamp((reach - 0.04) / 0.4, 0, 1);
            wideRightZoneMask[row + x] = wm * wm * (3 - 2 * wm);
        }
    }

    let depthExtra: Partial<OffscreenBuffers> = {};
    if (useDepthSlices) {
        const depthRem = new Float32Array(count);
        depthRem.fill(1);
        const depthBounds = new Int32Array(MONSTERA_DEPTH_SLICES * 4);
        const depthPrevBounds = new Int32Array(MONSTERA_DEPTH_SLICES * 4);
        for (let k = 0; k < MONSTERA_DEPTH_SLICES; k++) {
            const o = k * 4;
            depthBounds[o] = width;
            depthBounds[o + 1] = height;
            depthBounds[o + 2] = -1;
            depthBounds[o + 3] = -1;
            depthPrevBounds[o] = width;
            depthPrevBounds[o + 1] = height;
            depthPrevBounds[o + 2] = -1;
            depthPrevBounds[o + 3] = -1;
        }
        depthExtra = {
            depthBins: Array.from({ length: MONSTERA_DEPTH_SLICES }, () => new Float32Array(count)),
            depthBlur: new Float32Array(count),
            depthAccum: new Float32Array(count),
            depthRem,
            depthActive: new Array<boolean>(MONSTERA_DEPTH_SLICES).fill(false),
            depthBounds,
            depthPrevBounds
        };
    }

    return {
        width,
        height,
        nearCanvas,
        nearCtx,
        farCanvas,
        farCtx,
        winCanvas,
        winCtx,
        barsCanvas,
        barsCtx,
        scratchCanvas,
        scratchCtx,
        scratchClean: true,
        outCanvas,
        outCtx,
        outImage,
        nearRaw: new Float32Array(count),
        farRaw: new Float32Array(count),
        winRaw: new Float32Array(count),
        barsRaw: new Float32Array(count),
        tier1: new Float32Array(count),
        tier2: new Float32Array(count),
        tier3: new Float32Array(count),
        farBlur: new Float32Array(count),
        winBlur: new Float32Array(count),
        barsBlur: new Float32Array(count),
        scratch: new Float32Array(count),
        distMap,
        rightZoneMask,
        wideRightZoneMask,
        winShiftX: Number.NaN,
        winShiftY: Number.NaN,
        winSlant: Number.NaN,
        winIsNarrow: false,
        winGeomValid: false,
        winSigmaCached: Number.NaN,
        barSigmaCached: Number.NaN,
        winBlurValid: false,
        winHasBars: false,
        winRawMinX: width,
        winBlurMinX: width,
        barsBlurClean: true,
        warpX0: new Int32Array(width),
        warpX1: new Int32Array(width),
        warpTx: new Float32Array(width),
        warpYOff: new Float32Array(width),
        warpStretchX: Number.NaN,
        warpShearY: Number.NaN,
        roiRect: { minX: 0, minY: 0, maxX: -1, maxY: -1 },
        accumMinX: width,
        accumMinY: height,
        accumMaxX: -1,
        accumMaxY: -1,
        prevOutMinX: width,
        ...depthExtra
    };
}

function extractAlpha(ctx: CanvasRenderingContext2D, target: Float32Array, width: number, height: number): void {
    const data = ctx.getImageData(0, 0, width, height).data;
    const inv = 1 / 255;
    const len = target.length;
    for (let i = 0, a = 3; i < len; i++, a += 4) {
        target[i] = data[a] * inv;
    }
}

function clearOutputColumns(out: Uint8ClampedArray, bw: number, bh: number, minX: number, maxX: number): void {
    if (minX > maxX) return;
    for (let y = 0; y < bh; y++) {
        let idx = (y * bw + minX) * 4 + 3;
        const end = (y * bw + maxX) * 4 + 3;
        for (; idx <= end; idx += 4) {
            out[idx] = 0;
        }
    }
}

function ensureWarpLut(buf: OffscreenBuffers, stretchX: number, shearY: number): void {
    if (buf.warpStretchX === stretchX && buf.warpShearY === shearY) return;
    const bw = buf.width;
    const bh = buf.height;
    const invStretchX = 1 / Math.max(1e-4, stretchX);
    const maxX = Math.max(1, bw - 1);
    const maxY = Math.max(1, bh - 1);
    const invMaxX = 1 / maxX;
    const { warpX0, warpX1, warpTx, warpYOff } = buf;

    for (let x = 0; x < bw; x++) {
        const u = x * invMaxX;
        // Right-edge-anchored inverse affine map: strictly inside uSrc ∈ [1 - 1/stretchX, 1] (zero seam)
        const uSrc = 1 + (u - 1) * invStretchX;
        const fx = uSrc * maxX;
        const cx = fx <= 0 ? 0 : fx >= maxX ? maxX : fx;
        const x0 = cx | 0;
        warpX0[x] = x0;
        warpX1[x] = x0 + 1 < bw ? x0 + 1 : x0;
        warpTx[x] = cx - x0;
        warpYOff[x] = -shearY * (uSrc - 1) * maxY;
    }
    buf.warpStretchX = stretchX;
    buf.warpShearY = shearY;
}

function getControls(opts: AnimationOptions): MonsteraSunlightControls {
    return opts.monsteraSunlight ?? DEFAULT_MONSTERA_SUNLIGHT;
}

type GeneratedScene = {
    seed: number;
    monstera?: ProceduralMonsteraLeaf[];
    tree?: TreeBough[];
    bamboo?: BambooCulm[];
    curtain?: CurtainFold[];
    breeze: BreezeSimulation;
};

const CURTAIN_OSCILLATORS: readonly LeafOscillatorParams[] = [
    { omegaStem: 0.42, zetaStem: 0.36, gain: 1.0, omegaBlade: 1.1, zetaBlade: 0.44, lagSec: 0 }
];

function buildScene(foliage: FoliageKind, seed: number, warmUpWind: number, reduced: boolean): GeneratedScene {
    if (foliage === 'monstera') {
        const monstera = generateMonsteraPlant(seed);
        const breeze = new BreezeSimulation(
            monstera.map((l) => l.oscillator),
            undefined,
            'monstera'
        );
        if (!reduced) breeze.warmUp(8, warmUpWind);
        return { seed, monstera, breeze };
    }
    if (foliage === 'tree') {
        const tree = generateTreeCanopy(seed);
        const breeze = new BreezeSimulation(tree.map((b) => b.oscillator));
        if (!reduced) breeze.warmUp(5, warmUpWind);
        return { seed, tree, breeze };
    }
    if (foliage === 'bamboo') {
        const bamboo = generateBambooStand(seed);
        const breeze = new BreezeSimulation(bamboo.map((c) => c.oscillator));
        if (!reduced) breeze.warmUp(5, warmUpWind);
        return { seed, bamboo, breeze };
    }
    const curtain = generateSheerCurtain(seed);
    const breeze = new BreezeSimulation(CURTAIN_OSCILLATORS);
    if (!reduced) breeze.warmUp(5, warmUpWind);
    return { seed, curtain, breeze };
}

function renderFoliageBuffers(
    scene: GeneratedScene,
    foliage: FoliageKind,
    buf: OffscreenBuffers,
    count: number,
    sizeScale: number,
    ray: RaySlope
): boolean {
    const { width: bw, height: bh, nearCtx, farCtx, scratchCanvas, scratchCtx } = buf;
    nearCtx.setTransform(1, 0, 0, 1, 0, 0);
    nearCtx.clearRect(0, 0, bw, bh);
    farCtx.setTransform(1, 0, 0, 1, 0, 0);
    farCtx.clearRect(0, 0, bw, bh);

    const refDim = computeSunlightRefDim(bw, bh);
    let hasFar = false;

    if (foliage === 'monstera' && scene.monstera) {
        buf.scratchClean = false;
        const n = Math.min(scene.monstera.length, count);
        for (let i = 0; i < n; i++) {
            const leaf = scene.monstera[i];
            const isFar = leaf.attachZ >= 0.3;
            if (isFar) hasFar = true;
            drawProceduralMonsteraLeaf(
                isFar ? farCtx : nearCtx,
                scratchCanvas,
                scratchCtx,
                leaf,
                scene.breeze.leaves[i],
                bw,
                bh,
                refDim,
                sizeScale,
                ray
            );
        }
    } else if (foliage === 'tree' && scene.tree) {
        const n = Math.min(scene.tree.length, count);
        for (let i = 0; i < n; i++) {
            const bough = scene.tree[i];
            if (bough.isFar) hasFar = true;
            drawTreeBough(
                bough.isFar ? farCtx : nearCtx,
                bough,
                scene.breeze.leaves[i],
                bw,
                bh,
                refDim,
                sizeScale,
                ray
            );
        }
    } else if (foliage === 'bamboo' && scene.bamboo) {
        const n = Math.min(scene.bamboo.length, count);
        for (let i = 0; i < n; i++) {
            const culm = scene.bamboo[i];
            if (culm.isFar) hasFar = true;
            drawBambooCulm(
                culm.isFar ? farCtx : nearCtx,
                culm,
                scene.breeze.leaves[i],
                bw,
                bh,
                refDim,
                sizeScale,
                ray
            );
        }
    } else if (foliage === 'curtain' && scene.curtain) {
        drawSheerCurtain(
            nearCtx,
            scene.curtain,
            count,
            scene.breeze.simTime,
            scene.breeze.currentWind(),
            bw,
            bh,
            sizeScale,
            ray
        );
    }

    return hasFar;
}

export function createSunlightVariant(spec: SunlightVariantSpec): AnimationDefinition<SunlightVariantId> {
    const resolvedDefaults: EffectTuning = spec.defaults ? { ...spec.defaults } : { ...DEFAULT_SUNLIGHT_TUNING };
    const isFramed = spec.windowStyle !== 'open';

    return {
        meta: spec.meta,
        defaults: resolvedDefaults,
        density: 'width',
        productionOptions: () => ({
            monsteraSunlight: defaultMonsteraSunlightControls(),
            seed: generateRandomSeed()
        }),
        ...(spec.preview ? { preview: spec.preview } : {}),
        start(canvas, options?: AnimationOptions) {
            const opts = options ?? {};
            const fallback = resolvedDefaults;
            const initialControls = getControls(opts);
            const initialReduced = prefersReducedMotion();
            const initialSeed = opts.seed ?? generateRandomSeed();

            let scene = buildScene(spec.foliage, initialSeed, initialControls.wind, initialReduced);
            const initialDark = isDarkMode();
            const solar = new SolarTransitionState(initialDark);
            const themeCss = new SunlitThemeCssDriver(initialDark);

            // Pre-prime CSS transition metadata & activate exact frame-locked JS theme driver.
            themeCss.syncConfig(
                transitionDurationForDirection(initialControls.transitionSec, !initialDark),
                !initialReduced
            );

            let wasTransitioning = false;

            const onThemeChanged = () => {
                const controls = getControls(opts);
                const reduced = prefersReducedMotion();
                const dark = isDarkMode();
                const wallDuration = transitionDurationForDirection(controls.transitionSec, dark);
                themeCss.syncConfig(wallDuration, !reduced);
                themeCss.setTarget(dark, wallDuration, reduced);
                // Pass base sunset duration so SolarTransitionState derives decoupled wall / pose / opacity clocks
                solar.setTarget(dark, controls.transitionSec, reduced);
                wasTransitioning = solar.isWallTransitioning();
            };

            if (typeof document !== 'undefined') {
                document.addEventListener(THEME_CHANGED_EVENT, onThemeChanged);
            }

            let buffers: OffscreenBuffers | null = null;
            let lastViewW = 0;
            let lastViewH = 0;
            let breatheTime = 0;
            let lastDurationSec = initialControls.transitionSec;
            let staticRendered = false;
            let lastStaticKey = '';

            const ensureBuffers = (viewW: number, viewH: number): OffscreenBuffers => {
                if (!buffers || Math.abs(viewW - lastViewW) > 12 || Math.abs(viewH - lastViewH) > 12) {
                    buffers = createBuffers(viewW, viewH, spec.foliage === 'monstera');
                    lastViewW = viewW;
                    lastViewH = viewH;
                    staticRendered = false;
                }
                return buffers;
            };

            const tick = (dt: number) => {
                const controls = getControls(opts);
                const reduced = prefersReducedMotion();

                if (opts.seed != null && opts.seed !== scene.seed) {
                    scene = buildScene(spec.foliage, opts.seed, controls.wind, reduced);
                    staticRendered = false;
                }

                if (Math.abs(controls.transitionSec - lastDurationSec) > 0.01) {
                    lastDurationSec = controls.transitionSec;
                    const dirDuration = transitionDurationForDirection(
                        controls.transitionSec,
                        solar.isWallTransitioning() ? isDarkMode() : !isDarkMode()
                    );
                    themeCss.syncConfig(dirDuration, !reduced);
                }

                solar.step(dt);
                if (reduced) {
                    if (themeCss.isActive()) themeCss.setTarget(isDarkMode(), 0, true);
                    themeCss.syncConfig(0, false);
                } else {
                    themeCss.step(dt);
                }
                const nowTransitioning = solar.isWallTransitioning();
                if (wasTransitioning && !nowTransitioning) {
                    // Wall color settled: pre-prime CSS clock for the upcoming reverse toggle
                    themeCss.syncConfig(
                        transitionDurationForDirection(controls.transitionSec, !isDarkMode()),
                        !reduced
                    );
                }
                wasTransitioning = nowTransitioning;
                if (reduced) return;

                const simDt = scaleSimulationDt(dt, opts.timeScale ?? 1);
                breatheTime += simDt;
                scene.breeze.step(simDt, controls.wind);
            };

            const draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
                if (width <= 0 || height <= 0) return;

                const controls = getControls(opts);
                const tuning = opts.tuning ?? fallback;
                const reduced = prefersReducedMotion();

                const count = clamp(
                    Math.max(1, Math.round(tuning.particleDensity)) || MONSTERA_LEAF_COUNT_DEFAULT,
                    MONSTERA_LEAF_COUNT_MIN,
                    MONSTERA_LEAF_COUNT_MAX
                );

                const staticKey = reduced
                    ? `${width}x${height}:${scene.seed}:${isDarkMode()}:${tuning.opacity}:${tuning.particleSize}:${count}:${controls.grain}:${controls.softness}:${controls.sunAngle}:${controls.nightGlow}`
                    : '';
                if (reduced && staticRendered && staticKey === lastStaticKey) return;
                lastStaticKey = staticKey;
                staticRendered = true;

                const buf = ensureBuffers(width, height);
                const cloud = reduced ? 1 : cloudTransmittance(scene.breeze.simTime, controls.cloudDrift);
                const lighting = evaluateSolarLighting(
                    solar.getPhase(),
                    solar.getDirection(),
                    breatheTime,
                    controls.nightGlow,
                    cloud,
                    controls.sunAngle,
                    solar.getClocks()
                );

                ctx.clearRect(0, 0, width, height);

                // 1. Directional warm-vs-cool diagonal twilight gradient & drifting atmospheric sun-bounce glow
                if (lighting.wallAlpha > 0.001) {
                    const wallGrad = ctx.createLinearGradient(
                        lighting.gradFrom[0] * width,
                        lighting.gradFrom[1] * height,
                        lighting.gradTo[0] * width,
                        lighting.gradTo[1] * height
                    );
                    wallGrad.addColorStop(0, rgbString(lighting.wallWarmRgb, lighting.wallAlpha));
                    wallGrad.addColorStop(0.54, rgbString(lighting.wallRgb, lighting.wallAlpha));
                    wallGrad.addColorStop(1, rgbString(lighting.wallCoolRgb, lighting.wallAlpha));
                    ctx.fillStyle = wallGrad;
                    ctx.fillRect(0, 0, width, height);
                }

                if (lighting.glowAlpha > 0.0015) {
                    const gx = lighting.glowCenter[0] * width;
                    const gy = lighting.glowCenter[1] * height;
                    const gr = lighting.glowRadius * Math.max(width, height);
                    const bloom = ctx.createRadialGradient(gx, gy, gr * 0.04, gx, gy, gr);
                    bloom.addColorStop(0, rgbString(lighting.glowRgb, lighting.glowAlpha));
                    bloom.addColorStop(0.45, rgbString(lighting.glowRgb, lighting.glowAlpha * 0.46));
                    bloom.addColorStop(0.8, rgbString(lighting.glowRgb, lighting.glowAlpha * 0.1));
                    bloom.addColorStop(1, rgbString(lighting.glowRgb, 0));
                    ctx.fillStyle = bloom;
                    ctx.fillRect(0, 0, width, height);
                }

                const { width: bw, height: bh } = buf;
                const isNarrow = width < 720;

                // Single unified monotonic ray gliding smoothly between afternoon day & slanted moonlit night
                const activeRay: RaySlope = lighting.dayRay;

                const hasDay = lighting.shadowAlpha * tuning.opacity > 0.001 || lighting.sunBeamAlpha > 0.002;
                const hasNight = lighting.nightLightAlpha > 0.0015;

                // 2 & 3. Window layers + true 3D botanical silhouette (continuous across day ↔ night cross-fade)
                if (hasDay || hasNight) {
                    const slant = clamp((lighting.stretchX - 1) * 0.72, 0, 1.75);
                    if (
                        !buf.winGeomValid ||
                        buf.winShiftX !== lighting.apertureShiftX ||
                        buf.winShiftY !== lighting.apertureShiftY ||
                        buf.winSlant !== slant ||
                        buf.winIsNarrow !== isNarrow
                    ) {
                        if (!isFramed) {
                            buf.winHasBars = false;
                            buf.winRawMinX = fillOpenWindowAlpha(
                                buf.winRaw,
                                bw,
                                bh,
                                lighting.apertureShiftX,
                                slant,
                                isNarrow
                            );
                        } else {
                            buf.winHasBars = drawWindowLayers(
                                buf.winCtx,
                                buf.barsCtx,
                                bw,
                                bh,
                                spec.windowStyle,
                                lighting.apertureShiftX,
                                lighting.apertureShiftY,
                                slant,
                                isNarrow
                            );
                            extractAlpha(buf.winCtx, buf.winRaw, bw, bh);
                            buf.winRawMinX = 0;
                            if (buf.winHasBars) {
                                extractAlpha(buf.barsCtx, buf.barsRaw, bw, bh);
                            }
                        }
                        buf.winShiftX = lighting.apertureShiftX;
                        buf.winShiftY = lighting.apertureShiftY;
                        buf.winSlant = slant;
                        buf.winIsNarrow = isNarrow;
                        buf.winGeomValid = true;
                        buf.winBlurValid = false;
                    }

                    const hasBars = buf.winHasBars;
                    const phaseSoftness = lighting.useNightRay ? lighting.nightSoftness : lighting.extraSoftness;
                    const baseBlurScale = (bw / MAX_BUFFER_WIDTH) * controls.softness * phaseSoftness;
                    const winSigma = (isFramed ? 4.8 : 11.5) * baseBlurScale;
                    const barSigma = hasBars ? (spec.windowStyle === 'shoji' ? 2.5 : 3.4) * baseBlurScale : -1;
                    if (!buf.winBlurValid || buf.winSigmaCached !== winSigma || buf.barSigmaCached !== barSigma) {
                        if (!isFramed) {
                            const roi = buf.roiRect;
                            blurScalarFieldROI(
                                buf.winRaw,
                                buf.winBlur,
                                buf.scratch,
                                bw,
                                bh,
                                winSigma,
                                buf.winRawMinX,
                                0,
                                bw - 1,
                                bh - 1,
                                roi
                            );
                            if (roi.minX > buf.winBlurMinX) {
                                fillRectFloat32(buf.winBlur, bw, buf.winBlurMinX, 0, roi.minX - 1, bh - 1, 0);
                            }
                            buf.winBlurMinX = roi.minX;
                        } else {
                            blurScalarField(buf.winRaw, buf.winBlur, buf.scratch, bw, bh, winSigma);
                            buf.winBlurMinX = 0;
                        }

                        if (hasBars) {
                            blurScalarField(buf.barsRaw, buf.barsBlur, buf.scratch, bw, bh, barSigma);
                            buf.barsBlurClean = false;
                        } else if (!buf.barsBlurClean) {
                            buf.barsBlur.fill(0);
                            buf.barsBlurClean = true;
                        }
                        buf.winSigmaCached = winSigma;
                        buf.barSigmaCached = barSigma;
                        buf.winBlurValid = true;
                    }

                    const useMonsteraDepth =
                        spec.foliage === 'monstera' &&
                        scene.monstera != null &&
                        buf.depthBins != null &&
                        buf.depthBlur != null &&
                        buf.depthAccum != null &&
                        buf.depthRem != null &&
                        buf.depthActive != null &&
                        buf.depthBounds != null &&
                        buf.depthPrevBounds != null;

                    if (useMonsteraDepth) {
                        const bins = buf.depthBins!;
                        const blurTmp = buf.depthBlur!;
                        const accum = buf.depthAccum!;
                        const remaining = buf.depthRem!;
                        const active = buf.depthActive!;
                        const bounds = buf.depthBounds!;
                        const prevBounds = buf.depthPrevBounds!;

                        for (let k = 0; k < bins.length; k++) {
                            const bo = k * 4;
                            const px0 = prevBounds[bo];
                            const py0 = prevBounds[bo + 1];
                            const px1 = prevBounds[bo + 2];
                            const py1 = prevBounds[bo + 3];
                            if (px1 >= px0 && py1 >= py0) {
                                fillRectFloat32(bins[k], bw, px0, py0, px1, py1, 0);
                            }
                            bounds[bo] = bw;
                            bounds[bo + 1] = bh;
                            bounds[bo + 2] = -1;
                            bounds[bo + 3] = -1;
                            active[k] = false;
                        }
                        if (buf.accumMaxX >= buf.accumMinX && buf.accumMaxY >= buf.accumMinY) {
                            fillRectFloat32(accum, bw, buf.accumMinX, buf.accumMinY, buf.accumMaxX, buf.accumMaxY, 0);
                            fillRectFloat32(
                                remaining,
                                bw,
                                buf.accumMinX,
                                buf.accumMinY,
                                buf.accumMaxX,
                                buf.accumMaxY,
                                1
                            );
                        }

                        const refDim = computeSunlightRefDim(bw, bh);
                        // Exact 1.0 at steady day and 1.08 at steady night; dissolves softly through twilight haze
                        const transitionSoftMul = lighting.useNightRay
                            ? lighting.nightSoftness
                            : lighting.extraSoftness;
                        const { sigmas, fills, zMin, zMax } = computeMonsteraSliceSigmas(
                            bins.length,
                            refDim,
                            activeRay,
                            MONSTERA_OPTICS_DEFAULTS.sourceAngleDeg,
                            MONSTERA_OPTICS_DEFAULTS.wallStandoff,
                            MONSTERA_OPTICS_DEFAULTS.maxRelDepth,
                            controls.softness * spec.sharpnessMul * transitionSoftMul,
                            Math.min(bw, bh) * 0.22,
                            MONSTERA_OPTICS_DEFAULTS.diffuseFill
                        );

                        if (!buf.scratchClean) {
                            buf.scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
                            buf.scratchCtx.clearRect(0, 0, bw, bh);
                            buf.scratchClean = true;
                        }

                        const n = Math.min(scene.monstera!.length, count);
                        for (let i = 0; i < n; i++) {
                            splatProceduralMonsteraDepth(
                                bins,
                                active,
                                buf.scratchCanvas,
                                buf.scratchCtx,
                                scene.monstera![i],
                                scene.breeze.leaves[i],
                                bw,
                                bh,
                                refDim,
                                tuning.particleSize,
                                activeRay,
                                MONSTERA_OPTICS_DEFAULTS.wallStandoff,
                                zMin,
                                zMax,
                                undefined,
                                bounds,
                                true
                            );
                        }

                        // Blur each populated depth slice tightly inside its active ROI & compose front-to-back
                        let uMinX = bw;
                        let uMinY = bh;
                        let uMaxX = -1;
                        let uMaxY = -1;
                        const roi = buf.roiRect;
                        for (let k = 0; k < bins.length; k++) {
                            const bo = k * 4;
                            const bx0 = bounds[bo];
                            const by0 = bounds[bo + 1];
                            const bx1 = bounds[bo + 2];
                            const by1 = bounds[bo + 3];
                            prevBounds[bo] = bx0;
                            prevBounds[bo + 1] = by0;
                            prevBounds[bo + 2] = bx1;
                            prevBounds[bo + 3] = by1;
                            if (!active[k] || bx1 < bx0 || by1 < by0) continue;
                            blurScalarFieldROI(bins[k], blurTmp, buf.scratch, bw, bh, sigmas[k], bx0, by0, bx1, by1, roi);
                            if (roi.maxX < roi.minX || roi.maxY < roi.minY) continue;
                            accumulateMonsteraSliceFrontToBackROI(
                                blurTmp,
                                fills[k],
                                accum,
                                remaining,
                                bw,
                                roi.minX,
                                roi.minY,
                                roi.maxX,
                                roi.maxY
                            );
                            if (roi.minX < uMinX) uMinX = roi.minX;
                            if (roi.minY < uMinY) uMinY = roi.minY;
                            if (roi.maxX > uMaxX) uMaxX = roi.maxX;
                            if (roi.maxY > uMaxY) uMaxY = roi.maxY;
                        }
                        buf.accumMinX = uMinX;
                        buf.accumMinY = uMinY;
                        buf.accumMaxX = uMaxX;
                        buf.accumMaxY = uMaxY;
                    } else {
                        const hasFar = renderFoliageBuffers(
                            scene,
                            spec.foliage,
                            buf,
                            count,
                            tuning.particleSize,
                            activeRay
                        );

                        const fBlur = baseBlurScale * spec.sharpnessMul;
                        extractAlpha(buf.nearCtx, buf.nearRaw, bw, bh);

                        // Curtain folds are naturally softer translucent fabric
                        const isCurtain = spec.foliage === 'curtain';
                        const s1 = (isCurtain ? 2.3 : 1.15) * fBlur;
                        const s2 = (isCurtain ? 5.2 : 3.4) * fBlur;
                        const s3 = (isCurtain ? 9.8 : 8.4) * fBlur;

                        blurScalarField(buf.nearRaw, buf.tier1, buf.scratch, bw, bh, s1);
                        blurScalarField(buf.tier1, buf.tier2, buf.scratch, bw, bh, s2);
                        if (hasDay) {
                            blurScalarField(buf.tier2, buf.tier3, buf.scratch, bw, bh, s3);
                        }

                        if (hasFar) {
                            extractAlpha(buf.farCtx, buf.farRaw, bw, bh);
                            blurScalarField(buf.farRaw, buf.farBlur, buf.scratch, bw, bh, 8.4 * fBlur);
                        } else {
                            buf.farBlur.fill(0);
                        }
                    }

                    // 4. Unified physical optical compositing (Day warm beam/shadow + Night subtractive moonlight)
                    const out = buf.outImage.data;
                    const total = bw * bh;
                    const distMap = buf.distMap;
                    const winBlur = buf.winBlur;
                    const rightZoneMask = buf.rightZoneMask;
                    const wideRightZoneMask = buf.wideRightZoneMask;
                    const barsBlur = buf.barsBlur;

                    const dayShadowMax = lighting.shadowAlpha * spec.shadowMul * tuning.opacity;
                    const dayBeamMax = lighting.sunBeamAlpha * clamp(0.55 + tuning.opacity * 0.45, 0.3, 1.2);
                    const roomShadeMax =
                        (isFramed ? lighting.roomShadeAlpha * 1.65 : lighting.roomShadeAlpha * 0.45) *
                        clamp(tuning.opacity, 0.3, 1.3);
                    const rimMax = lighting.rimAlpha * clamp(tuning.opacity, 0.3, 1.3);
                    const nightMax = lighting.nightLightAlpha * clamp(0.65 + tuning.opacity * 0.4, 0.35, 1.3);
                    const nightOccGain = lighting.nightOcclusionStrength;

                    const [br, bg, bb] = lighting.sunBeamRgb;
                    const [sr, sg, sb] = lighting.shadowRgb;
                    const [rr, rg, rb] = lighting.rimRgb;
                    const [nr, ng, nb] = lighting.nightLightRgb;
                    const depthAccum = useMonsteraDepth ? buf.depthAccum! : null;
                    const stretchX = lighting.shadowStretchX;
                    const shearY = lighting.shadowShearY;
                    const useWarp = Math.abs(stretchX - 1) > 1e-6 || Math.abs(shearY) > 1e-6;
                    const maxY = Math.max(1, bh - 1);
                    const maskBlend = clamp(lighting.posePhase * 0.68 + lighting.transitionWeight * 0.25, 0, 0.85);
                    const hasMaskBlend = maskBlend > 0.001;

                    if (useWarp) {
                        ensureWarpLut(buf, stretchX, shearY);
                    }

                    const accMinX = buf.accumMinX;
                    const accMaxX = buf.accumMaxX;
                    const accMinY = buf.accumMinY;
                    const accMaxY = buf.accumMaxY;
                    let outMinX = 0;

                    if (depthAccum && !isFramed && !hasBars && !useWarp && hasDay && !hasNight) {
                        // Fast path 1: steady daytime open-wall Monstera (production default)
                        outMinX = Math.max(0, Math.min(bw, buf.winBlurMinX, accMinX));
                        if (outMinX > buf.prevOutMinX) {
                            clearOutputColumns(out, bw, bh, buf.prevOutMinX, outMinX - 1);
                        }
                        const beamScale = dayBeamMax * 0.62;
                        const brByte = toByte(br);
                        const bgByte = toByte(bg);
                        const bbByte = toByte(bb);
                        for (let y = 0; y < bh; y++) {
                            const row = y * bw;
                            const inAccY = y >= accMinY && y <= accMaxY;
                            for (let x = outMinX; x < bw; x++) {
                                const i = row + x;
                                const idx = i * 4;
                                const ap = winBlur[i];
                                const rawOcc = inAccY && x >= accMinX && x <= accMaxX ? depthAccum[i] : 0;
                                if (rawOcc <= 0) {
                                    const beamA = ap * beamScale;
                                    if (beamA <= 0.0005) {
                                        if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                    } else {
                                        out[idx] = brByte;
                                        out[idx + 1] = bgByte;
                                        out[idx + 2] = bbByte;
                                        out[idx + 3] = beamA >= 1 ? 255 : toByte(beamA * 255);
                                    }
                                    continue;
                                }
                                const foliageOcc = rawOcc >= 1 ? 1 : rawOcc;
                                const rm0 = rightZoneMask[i];
                                const rMask = hasMaskBlend ? rm0 + (wideRightZoneMask[i] - rm0) * maskBlend : rm0;
                                const edgeSignal = foliageOcc * rMask;
                                const shadowWeight = edgeSignal * dayShadowMax;
                                const beamA = ap * (1 - foliageOcc * 0.92) * beamScale;
                                const rimA = 4 * edgeSignal * (1 - edgeSignal) * rimMax * (1 - distMap[i] * 0.4);
                                const accA = beamA + shadowWeight + rimA;
                                if (accA <= 0.0005) {
                                    if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                } else {
                                    const invA = 1 / accA;
                                    out[idx] = toByte((br * beamA + sr * shadowWeight + rr * rimA) * invA);
                                    out[idx + 1] = toByte((bg * beamA + sg * shadowWeight + rg * rimA) * invA);
                                    out[idx + 2] = toByte((bb * beamA + sb * shadowWeight + rb * rimA) * invA);
                                    out[idx + 3] = accA >= 1 ? 255 : toByte(accA * 255);
                                }
                            }
                        }
                    } else if (depthAccum && !isFramed && !hasBars && useWarp && !hasDay && hasNight) {
                        // Fast path 2: steady nighttime open-wall Monstera (constant RGB, skip ap === 0 & outside accum)
                        const { warpX0, warpX1, warpTx, warpYOff } = buf;
                        outMinX = Math.max(0, Math.min(bw, buf.winBlurMinX));
                        if (outMinX > buf.prevOutMinX) {
                            clearOutputColumns(out, bw, bh, buf.prevOutMinX, outMinX - 1);
                        }
                        let warpOccMinX = bw;
                        let warpOccMaxX = -1;
                        if (accMaxX >= accMinX) {
                            for (let x = outMinX; x < bw; x++) {
                                if (warpX1[x] >= accMinX) {
                                    warpOccMinX = x;
                                    break;
                                }
                            }
                            for (let x = bw - 1; x >= warpOccMinX; x--) {
                                if (warpX0[x] <= accMaxX) {
                                    warpOccMaxX = x;
                                    break;
                                }
                            }
                        }
                        const nrByte = toByte(nr);
                        const ngByte = toByte(ng);
                        const nbByte = toByte(nb);
                        for (let y = 0; y < bh; y++) {
                            const row = y * bw;
                            for (let x = outMinX; x < bw; x++) {
                                const i = row + x;
                                const idx = i * 4;
                                const ap = winBlur[i];
                                if (ap === 0) {
                                    if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                    continue;
                                }
                                let foliageOcc = 0;
                                if (x >= warpOccMinX && x <= warpOccMaxX) {
                                    const fy = y + warpYOff[x];
                                    const cy = fy <= 0 ? 0 : fy >= maxY ? maxY : fy;
                                    const y0 = cy | 0;
                                    const y1 = y0 + 1 < bh ? y0 + 1 : y0;
                                    if (y1 >= accMinY && y0 <= accMaxY) {
                                        const ty = cy - y0;
                                        const x0 = warpX0[x];
                                        const x1 = warpX1[x];
                                        const tx = warpTx[x];
                                        const r0 = y0 * bw;
                                        const r1 = y1 * bw;
                                        const top =
                                            depthAccum[r0 + x0] + (depthAccum[r0 + x1] - depthAccum[r0 + x0]) * tx;
                                        const bot =
                                            depthAccum[r1 + x0] + (depthAccum[r1 + x1] - depthAccum[r1 + x0]) * tx;
                                        const sampled = top + (bot - top) * ty;
                                        foliageOcc = sampled <= 0 ? 0 : sampled >= 1 ? 1 : sampled;
                                    }
                                }
                                const rm0 = rightZoneMask[i];
                                const rMask = hasMaskBlend ? rm0 + (wideRightZoneMask[i] - rm0) * maskBlend : rm0;
                                const moonA = ap * (1 - foliageOcc * nightOccGain) * nightMax * (0.92 * rMask + 0.08);
                                if (moonA <= 0.0005) {
                                    if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                } else {
                                    out[idx] = nrByte;
                                    out[idx + 1] = ngByte;
                                    out[idx + 2] = nbByte;
                                    out[idx + 3] = moonA >= 1 ? 255 : toByte(moonA * 255);
                                }
                            }
                        }
                    } else if (depthAccum && !isFramed && !hasBars && useWarp && hasDay) {
                        // Fast path 3: active dusk / dawn transition for open-wall Monstera
                        const { warpX0, warpX1, warpTx, warpYOff } = buf;
                        let warpOccMinX = bw;
                        let warpOccMaxX = -1;
                        if (accMaxX >= accMinX) {
                            for (let x = 0; x < bw; x++) {
                                if (warpX1[x] >= accMinX) {
                                    warpOccMinX = x;
                                    break;
                                }
                            }
                            for (let x = bw - 1; x >= warpOccMinX; x--) {
                                if (warpX0[x] <= accMaxX) {
                                    warpOccMaxX = x;
                                    break;
                                }
                            }
                        }
                        outMinX = Math.max(0, Math.min(bw, buf.winBlurMinX, warpOccMinX));
                        if (outMinX > buf.prevOutMinX) {
                            clearOutputColumns(out, bw, bh, buf.prevOutMinX, outMinX - 1);
                        }
                        const beamScale = dayBeamMax * 0.62;
                        const brByte = toByte(br);
                        const bgByte = toByte(bg);
                        const bbByte = toByte(bb);
                        for (let y = 0; y < bh; y++) {
                            const row = y * bw;
                            for (let x = outMinX; x < bw; x++) {
                                const i = row + x;
                                const idx = i * 4;
                                const ap = winBlur[i];
                                let foliageOcc = 0;
                                if (x >= warpOccMinX && x <= warpOccMaxX) {
                                    const fy = y + warpYOff[x];
                                    const cy = fy <= 0 ? 0 : fy >= maxY ? maxY : fy;
                                    const y0 = cy | 0;
                                    const y1 = y0 + 1 < bh ? y0 + 1 : y0;
                                    if (y1 >= accMinY && y0 <= accMaxY) {
                                        const ty = cy - y0;
                                        const x0 = warpX0[x];
                                        const x1 = warpX1[x];
                                        const tx = warpTx[x];
                                        const r0 = y0 * bw;
                                        const r1 = y1 * bw;
                                        const top =
                                            depthAccum[r0 + x0] + (depthAccum[r0 + x1] - depthAccum[r0 + x0]) * tx;
                                        const bot =
                                            depthAccum[r1 + x0] + (depthAccum[r1 + x1] - depthAccum[r1 + x0]) * tx;
                                        const sampled = top + (bot - top) * ty;
                                        foliageOcc = sampled <= 0 ? 0 : sampled >= 1 ? 1 : sampled;
                                    }
                                }

                                if (foliageOcc === 0 && !hasNight) {
                                    const beamA = ap * beamScale;
                                    if (beamA <= 0.0005) {
                                        if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                    } else {
                                        out[idx] = brByte;
                                        out[idx + 1] = bgByte;
                                        out[idx + 2] = bbByte;
                                        out[idx + 3] = beamA >= 1 ? 255 : toByte(beamA * 255);
                                    }
                                    continue;
                                }

                                const rm0 = rightZoneMask[i];
                                const rMask = hasMaskBlend ? rm0 + (wideRightZoneMask[i] - rm0) * maskBlend : rm0;
                                if (ap === 0 && rMask === 0) {
                                    if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                    continue;
                                }

                                const edgeSignal = foliageOcc * rMask;
                                const shadowWeight = edgeSignal * dayShadowMax;
                                const beamA = ap * (1 - foliageOcc * 0.92) * beamScale;
                                const rimA = 4 * edgeSignal * (1 - edgeSignal) * rimMax * (1 - distMap[i] * 0.4);
                                let accR = br * beamA + sr * shadowWeight + rr * rimA;
                                let accG = bg * beamA + sg * shadowWeight + rg * rimA;
                                let accB = bb * beamA + sb * shadowWeight + rb * rimA;
                                let accA = beamA + shadowWeight + rimA;

                                if (hasNight) {
                                    const moonA = ap * (1 - foliageOcc * nightOccGain) * nightMax * (0.92 * rMask + 0.08);
                                    accR += nr * moonA;
                                    accG += ng * moonA;
                                    accB += nb * moonA;
                                    accA += moonA;
                                }

                                if (accA <= 0.0005) {
                                    if (out[idx + 3] !== 0) out[idx + 3] = 0;
                                } else {
                                    const invA = 1 / accA;
                                    out[idx] = toByte(accR * invA);
                                    out[idx + 1] = toByte(accG * invA);
                                    out[idx + 2] = toByte(accB * invA);
                                    out[idx + 3] = accA >= 1 ? 255 : toByte(accA * 255);
                                }
                            }
                        }
                    } else {
                        // General path: framed window variants & non-Monstera species
                        const tier1 = buf.tier1;
                        const tier2 = buf.tier2;
                        const tier3 = buf.tier3;
                        const farBlur = buf.farBlur;

                        // Pre-flatten multi-tier occlusion into `buf.scratch` when warping non-Monstera species
                        let warpField: Float32Array | null = depthAccum;
                        if (useWarp && !depthAccum) {
                            const flat = buf.scratch;
                            for (let i = 0; i < total; i++) {
                                const d = distMap[i];
                                let nearOcc: number;
                                if (hasDay) {
                                    if (d < 0.46) {
                                        const t = d / 0.46;
                                        nearOcc = tier1[i] + (tier2[i] - tier1[i]) * t;
                                    } else {
                                        const t = (d - 0.46) / 0.54;
                                        nearOcc = tier2[i] + (tier3[i] - tier2[i]) * t;
                                    }
                                } else {
                                    const t = clamp(d * 0.75 + 0.18, 0, 1);
                                    nearOcc = tier1[i] + (tier2[i] - tier1[i]) * t;
                                }
                                const farOcc = farBlur[i];
                                flat[i] = clamp(nearOcc + farOcc * (1 - nearOcc * 0.68), 0, 1);
                            }
                            warpField = flat;
                        }

                        const { warpX0, warpX1, warpTx, warpYOff } = buf;
                        const beamScale = dayBeamMax * (isFramed ? 0.85 : 0.62);

                        for (let y = 0; y < bh; y++) {
                            const row = y * bw;
                            for (let x = 0; x < bw; x++) {
                                const i = row + x;
                                const idx = i * 4;
                                const d = distMap[i];
                                const ap = winBlur[i];
                                const rm0 = rightZoneMask[i];
                                const rMask = hasMaskBlend ? rm0 + (wideRightZoneMask[i] - rm0) * maskBlend : rm0;

                                let foliageOcc: number;
                                if (useWarp && warpField) {
                                    const fy = y + warpYOff[x];
                                    const cy = fy <= 0 ? 0 : fy >= maxY ? maxY : fy;
                                    const y0 = cy | 0;
                                    const y1 = y0 + 1 < bh ? y0 + 1 : y0;
                                    const ty = cy - y0;
                                    const x0 = warpX0[x];
                                    const x1 = warpX1[x];
                                    const tx = warpTx[x];
                                    const r0 = y0 * bw;
                                    const r1 = y1 * bw;
                                    const top = warpField[r0 + x0] + (warpField[r0 + x1] - warpField[r0 + x0]) * tx;
                                    const bot = warpField[r1 + x0] + (warpField[r1 + x1] - warpField[r1 + x0]) * tx;
                                    const sampled = top + (bot - top) * ty;
                                    foliageOcc = sampled <= 0 ? 0 : sampled >= 1 ? 1 : sampled;
                                } else if (depthAccum) {
                                    const raw = depthAccum[i];
                                    foliageOcc = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
                                } else {
                                    let nearOcc: number;
                                    if (hasDay) {
                                        if (d < 0.46) {
                                            const t = d / 0.46;
                                            nearOcc = tier1[i] + (tier2[i] - tier1[i]) * t;
                                        } else {
                                            const t = (d - 0.46) / 0.54;
                                            nearOcc = tier2[i] + (tier3[i] - tier2[i]) * t;
                                        }
                                    } else {
                                        const t = clamp(d * 0.75 + 0.18, 0, 1);
                                        nearOcc = tier1[i] + (tier2[i] - tier1[i]) * t;
                                    }
                                    const farOcc = farBlur[i];
                                    foliageOcc = clamp(nearOcc + farOcc * (1 - nearOcc * 0.68), 0, 1);
                                }

                                const totalOcc = hasBars
                                    ? clamp(1 - (1 - foliageOcc) * (1 - barsBlur[i] * 0.74), 0, 1)
                                    : foliageOcc;

                                let accR = 0;
                                let accG = 0;
                                let accB = 0;
                                let accA = 0;

                                if (hasDay) {
                                    const shadowWeight = isFramed
                                        ? ap * totalOcc * dayShadowMax + (1 - ap) * rMask * roomShadeMax
                                        : foliageOcc * rMask * dayShadowMax;
                                    const beamA = ap * (1 - totalOcc * 0.92) * beamScale;
                                    const edgeSignal = isFramed ? clamp(ap * totalOcc, 0, 1) : foliageOcc * rMask;
                                    const rimA = 4 * edgeSignal * (1 - edgeSignal) * rimMax * (1 - d * 0.4);

                                    accR += br * beamA + sr * shadowWeight + rr * rimA;
                                    accG += bg * beamA + sg * shadowWeight + rg * rimA;
                                    accB += bb * beamA + sb * shadowWeight + rb * rimA;
                                    accA += beamA + shadowWeight + rimA;
                                }

                                if (hasNight) {
                                    const moonTransmit = ap * (1 - totalOcc * nightOccGain);
                                    const moonA = moonTransmit * nightMax * (isFramed ? 1.0 : 0.92 * rMask + 0.08);
                                    accR += nr * moonA;
                                    accG += ng * moonA;
                                    accB += nb * moonA;
                                    accA += moonA;
                                }

                                if (accA <= 0.0005) {
                                    out[idx + 3] = 0;
                                } else {
                                    const invA = 1 / accA;
                                    out[idx] = toByte(accR * invA);
                                    out[idx + 1] = toByte(accG * invA);
                                    out[idx + 2] = toByte(accB * invA);
                                    out[idx + 3] = accA >= 1 ? 255 : toByte(accA * 255);
                                }
                            }
                        }
                    }

                    const uploadMinX = Math.min(outMinX, buf.prevOutMinX);
                    if (uploadMinX < bw) {
                        buf.outCtx.putImageData(buf.outImage, 0, 0, uploadMinX, 0, bw - uploadMinX, bh);
                    }
                    buf.prevOutMinX = outMinX;

                    ctx.save();
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(buf.outCanvas, 0, 0, bw, bh, 0, 0, width, height);
                    ctx.restore();
                }

                // 5. Crisp 1:1 physical-pixel static monochrome Gaussian film/plaster grain
                drawStaticGrain(ctx, lighting.nightPhase, controls.grain);
            };

            const stopLoop = createLoop(canvas, tick, draw);

            return () => {
                if (typeof document !== 'undefined') {
                    document.removeEventListener(THEME_CHANGED_EVENT, onThemeChanged);
                }
                themeCss.dispose();
                stopLoop();
            };
        }
    };
}
