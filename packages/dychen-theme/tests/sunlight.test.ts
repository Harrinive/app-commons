import { describe, expect, it, vi } from 'vitest';
import { createLoop, resolveCanvasCssSize } from '../src/background/core/loop';
import { blurScalarField, blurScalarFieldROI, gaussianBoxRadii } from '../src/background/sunlight/blur';
import {
    MONSTERA_BASE_REF_HEIGHT_RATIO,
    MONSTERA_DEPTH_SLICES,
    MONSTERA_MAX_STEM_STRETCH,
    MONSTERA_OPTICS_DEFAULTS,
    accumulateMonsteraSliceFrontToBack,
    accumulateMonsteraSliceFrontToBackROI,
    computeMonsteraSliceSigmas,
    computeMonsteraViewportScale,
    computeSunlightRefDim,
    generateBambooStand,
    generateMonsteraPlant,
    generateSheerCurtain,
    generateTreeCanopy
} from '../src/background/sunlight/botanical';
import { generateGaussianSamples } from '../src/background/sunlight/grain';
import { createSeededRng, parseSeedParam } from '../src/background/sunlight/prng';
import { buildLeafBasis, projectPointToWall, raySlopeFromAngles } from '../src/background/sunlight/projection';
import {
    DAY_SHADOW_END_PHASE,
    NIGHT_LIGHT_START_PHASE,
    SolarTransitionState,
    easeInOutSine,
    easeSolarGlide,
    easeWallProgression,
    evaluateSolarLighting,
    transitionDurationForDirection
} from '../src/background/sunlight/solar-transition';
import { SunlitThemeCssDriver, interpolatePremultipliedSrgb } from '../src/background/sunlight/theme-css';
import {
    sunlightVariantIds,
    sunlightVariants,
    sunlitMonstera
} from '../src/background/sunlight/variants';
import { BreezeSimulation, cloudTransmittance, gustEnvelope } from '../src/background/sunlight/wind';
import { fillOpenWindowAlpha } from '../src/background/sunlight/window-frame';

describe('sunlit window shadow helpers', () => {
    it('registers all five sunlit variants with fixed foliage defaults', () => {
        expect(sunlightVariantIds).toEqual([
            'sunlit-monstera',
            'sunlit-monstera-window',
            'sunlit-tree',
            'sunlit-bamboo',
            'sunlit-curtain'
        ]);
        expect(sunlitMonstera.meta.id).toBe('sunlit-monstera');
        expect(sunlitMonstera.defaults).toEqual({
            opacity: 0.9,
            particleDensity: 6,
            particleSize: 1.0
        });
        for (const id of sunlightVariantIds) {
            expect(sunlightVariants[id].meta.id).toBe(id);
            expect(sunlightVariants[id].defaults.particleDensity).toBeGreaterThanOrEqual(3);
        }
    });

    it('generates deterministic, diverse upward-growing Monstera plants per seed', () => {
        const a = generateMonsteraPlant(424242);
        const b = generateMonsteraPlant(424242);
        const c = generateMonsteraPlant(987654);

        expect(a.length).toBe(8);
        expect(a[0].yaw).toBe(b[0].yaw);
        expect(a[0].slits.length).toBe(b[0].slits.length);
        expect(a[0].yaw).not.toBe(c[0].yaw);

        for (const leaf of a) {
            expect(leaf.potY).toBeGreaterThan(1.0);
            expect(leaf.attachY).toBeLessThan(leaf.potY);
        }
        expect(a.some((l) => l.slits.length === 0)).toBe(true);
        expect(a[0].slits.length).toBeGreaterThanOrEqual(2);
        expect(a[0].holes.length).toBeGreaterThanOrEqual(1);

        expect(generateTreeCanopy(424242).length).toBe(8);
        expect(generateBambooStand(424242).length).toBe(8);
        expect(generateSheerCurtain(424242).length).toBe(8);
        expect(parseSeedParam('123456')).toBe(123456);
        expect(parseSeedParam('abc')).toBeNull();
    });

    it('projects 3D points along parallel rays with longer shift at lower elevation', () => {
        const high = raySlopeFromAngles(0.7, 0.5);
        const low = raySlopeFromAngles(0.22, 0.95);
        expect(high.slopeX).toBeLessThan(0);
        expect(high.slopeY).toBeGreaterThan(0);
        expect(Math.abs(low.slopeX)).toBeGreaterThan(Math.abs(high.slopeX));

        const [wx, wy] = projectPointToWall(100, 50, 20, high);
        expect(wx).toBeLessThan(100);
        expect(wy).toBeGreaterThan(50);

        const basis = buildLeafBasis(0, 0, 10, -Math.PI / 2, 0.3, 0.6);
        expect(Math.hypot(basis.fx, basis.fy, basis.fz)).toBeCloseTo(1, 6);
        expect(Math.hypot(basis.rx, basis.ry, basis.rz)).toBeCloseTo(1, 6);
        expect(Math.hypot(basis.nx, basis.ny, basis.nz)).toBeCloseTo(1, 6);
        expect(basis.fx * basis.rx + basis.fy * basis.ry + basis.fz * basis.rz).toBeCloseTo(0, 6);
    });

    it('blurScalarField preserves constant fields and smooths impulses', () => {
        const w = 24;
        const h = 18;
        const n = w * h;
        const src = new Float32Array(n).fill(0.42);
        const dst = new Float32Array(n);
        const scratch = new Float32Array(n);
        blurScalarField(src, dst, scratch, w, h, 3.2);
        expect(dst[0]).toBeCloseTo(0.42, 5);
        expect(dst[n - 1]).toBeCloseTo(0.42, 5);

        const impulse = new Float32Array(n);
        const center = Math.floor(h / 2) * w + Math.floor(w / 2);
        impulse[center] = 1;
        blurScalarField(impulse, dst, scratch, w, h, 2.5);
        expect(dst[center]).toBeLessThan(0.5);
        expect(dst[center]).toBeGreaterThan(0);

        const dstA = new Float32Array(n);
        const dstB = new Float32Array(n);
        blurScalarField(impulse, dstA, scratch, w, h, 4.98);
        blurScalarField(impulse, dstB, scratch, w, h, 5.02);
        expect(Math.abs(dstA[center] - dstB[center])).toBeLessThan(0.0005);
        expect(dstA[center]).toBeGreaterThan(dstB[center]);
        expect(gaussianBoxRadii(0.1)).toEqual([0, 0, 0]);
    });

    it('generateGaussianSamples is zero-mean and deterministic', () => {
        const a = generateGaussianSamples(64, 12345);
        const b = generateGaussianSamples(64, 12345);
        expect(a[10]).toBe(b[10]);
        let sum = 0;
        let maxAbs = 0;
        for (let i = 0; i < a.length; i++) {
            sum += a[i];
            if (Math.abs(a[i]) > maxAbs) maxAbs = Math.abs(a[i]);
        }
        expect(sum / a.length).toBeCloseTo(0, 5);
        expect(maxAbs).toBeLessThanOrEqual(3.2);
    });

    it('breeze oscillator damps toward rest without wind and keeps cloud factor bounded', () => {
        const plant = generateMonsteraPlant(111111);
        const sim = new BreezeSimulation(
            plant.map((l) => l.oscillator),
            () => 0.5
        );
        sim.leaves[0].theta = 0.08;
        for (let i = 0; i < 600; i++) sim.step(1 / 30, 0);
        expect(Math.abs(sim.leaves[0].theta)).toBeLessThan(0.002);

        expect(gustEnvelope(0)).toBe(0);
        expect(gustEnvelope(1)).toBe(0);
        expect(gustEnvelope(0.3)).toBeCloseTo(1, 5);

        for (let t = 0; t < 200; t += 3.7) {
            const c = cloudTransmittance(t, 0.2);
            expect(c).toBeGreaterThanOrEqual(0.8 - 1e-6);
            expect(c).toBeLessThanOrEqual(1 + 1e-6);
        }
    });

    it('solar transition warms and elongates 3D rays mid-dusk, settling into visible night moonlight', () => {
        const day = evaluateSolarLighting(0, 'to-dark', 0, 0.21, 1, 0);
        const dusk = evaluateSolarLighting(0.34, 'to-dark', 0, 0.21, 1, 0);
        const night = evaluateSolarLighting(1, 'to-dark', 0, 0.21, 1, 0);

        expect(day.wallAlpha).toBe(0);
        expect(night.wallAlpha).toBe(0);
        expect(dusk.wallAlpha).toBe(1);
        expect(dusk.wallRgb[0] - dusk.wallRgb[2]).toBeGreaterThan(day.wallRgb[0] - day.wallRgb[2]);
        expect(Math.abs(dusk.dayRay.slopeX)).toBeGreaterThan(Math.abs(day.dayRay.slopeX));
        expect(dusk.rimAlpha).toBeGreaterThan(day.rimAlpha);
        expect(night.shadowAlpha).toBeCloseTo(0, 5);
        expect(night.nightLightAlpha).toBeGreaterThan(0.12);
        expect(night.nightOcclusionStrength).toBeGreaterThan(0.5);

        const driver = new SolarTransitionState(false);
        driver.setTarget(true, 2.0);
        expect(driver.isTransitioning()).toBe(true);
        driver.step(1.0);
        expect(driver.getPhase()).toBeCloseTo(0.5, 2);
        expect(driver.getPosePhase()).toBeGreaterThan(0.75);
        driver.step(1.05);
        expect(driver.getPhase()).toBe(1);
        expect(driver.isWallTransitioning()).toBe(false);
        expect(driver.isTransitioning()).toBe(true);
        driver.step(1.5);
        expect(driver.getPosePhase()).toBe(1);
        expect(driver.getOpacityPhase()).toBe(1);
        expect(driver.isTransitioning()).toBe(false);

        driver.setTarget(false, 2.0, true);
        expect(driver.getPhase()).toBe(0);
        expect(driver.getPosePhase()).toBe(0);
        expect(driver.isTransitioning()).toBe(false);
    });

    it('derives Monstera penumbra sigmas and diffuse fill monotonically from 3D geometry & preserves unity', () => {
        const high = raySlopeFromAngles(0.52, 0.58);
        const low = raySlopeFromAngles(0.19, 1.02);
        const a = computeMonsteraSliceSigmas(
            MONSTERA_DEPTH_SLICES,
            325,
            high,
            MONSTERA_OPTICS_DEFAULTS.sourceAngleDeg,
            MONSTERA_OPTICS_DEFAULTS.wallStandoff,
            MONSTERA_OPTICS_DEFAULTS.maxRelDepth,
            1.0,
            60,
            MONSTERA_OPTICS_DEFAULTS.diffuseFill
        );
        const b = computeMonsteraSliceSigmas(
            MONSTERA_DEPTH_SLICES,
            325,
            low,
            MONSTERA_OPTICS_DEFAULTS.sourceAngleDeg,
            MONSTERA_OPTICS_DEFAULTS.wallStandoff,
            MONSTERA_OPTICS_DEFAULTS.maxRelDepth,
            1.0,
            60,
            MONSTERA_OPTICS_DEFAULTS.diffuseFill
        );
        const farther = computeMonsteraSliceSigmas(
            MONSTERA_DEPTH_SLICES,
            325,
            high,
            MONSTERA_OPTICS_DEFAULTS.sourceAngleDeg,
            0.3,
            MONSTERA_OPTICS_DEFAULTS.maxRelDepth,
            1.0,
            60,
            MONSTERA_OPTICS_DEFAULTS.diffuseFill
        );

        for (let k = 1; k < MONSTERA_DEPTH_SLICES; k++) {
            expect(a.sigmas[k]).toBeGreaterThan(a.sigmas[k - 1]);
            expect(a.fills[k]).toBeLessThan(a.fills[k - 1]);
        }
        expect(b.sigmas[3]).toBeGreaterThan(a.sigmas[3]);
        expect(farther.sigmas[0]).toBeGreaterThan(a.sigmas[0]);
        expect(farther.fills[0]).toBeLessThan(a.fills[0]);

        const accum = new Float32Array(2);
        const rem = new Float32Array([1, 1]);
        accumulateMonsteraSliceFrontToBack(new Float32Array([0.35, 0.75]), 0.7, accum, rem);
        accumulateMonsteraSliceFrontToBack(new Float32Array([0.65, 0.65]), 0.4, accum, rem);
        expect(accum[0]).toBeCloseTo(0.35 * 0.7 + 0.65 * 0.4, 6);
        expect(accum[1]).toBeCloseTo(0.75 * 0.7 + 0.25 * 0.4, 6);
        expect(accum[1]).toBeLessThan(0.7);
    });

    it('runs calm, reading-friendly, desynchronized 3D breeze for Monstera', () => {
        const plant = generateMonsteraPlant(424242);
        for (const leaf of plant) {
            expect(leaf.weight).toBe(1);
        }

        const calm = new BreezeSimulation(
            plant.map((l) => l.oscillator),
            () => 0.5,
            'monstera'
        );
        calm.leaves[0].theta = 0.06;
        calm.leaves[0].torsion = 0.05;
        for (let i = 0; i < 600; i++) calm.step(1 / 30, 0);
        expect(Math.abs(calm.leaves[0].theta)).toBeLessThan(0.002);
        expect(Math.abs(calm.leaves[0].torsion ?? 0)).toBeLessThan(0.002);

        const rng = createSeededRng(777);
        const live = new BreezeSimulation(
            plant.map((l) => l.oscillator),
            rng,
            'monstera'
        );
        let maxAbsTheta = 0;
        for (let i = 0; i < 1800; i++) {
            live.step(1 / 30, 0.8);
            const a = Math.abs(live.leaves[0].theta);
            if (a > maxAbsTheta) maxAbsTheta = a;
        }
        expect(maxAbsTheta).toBeGreaterThan(0.008);
        expect(maxAbsTheta).toBeLessThan(0.11);
        expect(live.leaves[0].theta).not.toBeCloseTo(live.leaves[2].theta, 4);
    });

    it('uses one unbroken monotonic shadow pose with decoupled clocks, twilight cross-fade, and brisker sunrise', () => {
        const dayFromDusk = evaluateSolarLighting(0, 'to-dark', 0, 0.21, 1, 0);
        const dayFromDawn = evaluateSolarLighting(0, 'to-light', 0, 0.21, 1, 0);
        expect(dayFromDusk.wallAlpha).toBe(0);
        expect(dayFromDawn.wallAlpha).toBe(0);
        expect(dayFromDusk.glowAlpha).toBe(0);
        expect(dayFromDawn.glowAlpha).toBe(0);
        expect(dayFromDusk.extraSoftness).toBe(1);
        expect(dayFromDawn.extraSoftness).toBe(1);
        expect(dayFromDusk.shadowStretchX).toBe(1);
        expect(dayFromDusk.shadowShearY).toBe(0);
        expect(dayFromDawn.shadowStretchX).toBe(1);
        expect(dayFromDawn.shadowShearY).toBe(0);
        expect(dayFromDawn.shadowAlpha).toBeCloseTo(dayFromDusk.shadowAlpha, 6);

        let prevMag = 0;
        let prevStretch = 0;
        let prevShear = -1;
        for (let i = 0; i <= 20; i++) {
            const p = i / 20;
            const f = evaluateSolarLighting(p, 'to-dark', 0, 0.21, 1, 0);
            expect(f.dayRay.slopeX).toBeCloseTo(f.nightRay.slopeX, 8);
            expect(f.dayRay.slopeY).toBeCloseTo(f.nightRay.slopeY, 8);
            const mag = Math.abs(f.dayRay.slopeX);
            expect(mag).toBeGreaterThanOrEqual(prevMag - 1e-6);
            expect(f.shadowStretchX).toBeGreaterThanOrEqual(prevStretch - 1e-6);
            expect(f.shadowShearY).toBeGreaterThanOrEqual(prevShear - 1e-6);
            prevMag = mag;
            prevStretch = f.shadowStretchX;
            prevShear = f.shadowShearY;
        }

        const crossMid = evaluateSolarLighting(
            (NIGHT_LIGHT_START_PHASE + DAY_SHADOW_END_PHASE) * 0.5,
            'to-dark',
            0,
            0.21,
            1,
            0
        );
        expect(crossMid.shadowAlpha).toBeGreaterThan(0);
        expect(crossMid.nightLightAlpha).toBeGreaterThan(0);
        expect(evaluateSolarLighting(DAY_SHADOW_END_PHASE, 'to-dark', 0, 0.21, 1, 0).shadowAlpha).toBe(0);
        expect(evaluateSolarLighting(NIGHT_LIGHT_START_PHASE, 'to-dark', 0, 0.21, 1, 0).nightLightAlpha).toBe(0);

        const midDusk = evaluateSolarLighting(0.5, 'to-dark', 0, 0.21, 1, 0);
        const midDawn = evaluateSolarLighting(0.52, 'to-light', 0, 0.21, 1, 0);
        expect(midDusk.wallWarmRgb[0] - midDusk.wallWarmRgb[2]).toBeGreaterThan(
            midDusk.wallCoolRgb[0] - midDusk.wallCoolRgb[2] + 40
        );
        expect(midDusk.glowAlpha).toBeGreaterThan(0.2);
        expect(midDusk.extraSoftness).toBeGreaterThan(1.3);
        expect(midDusk.extraSoftness).toBeCloseTo(midDusk.nightSoftness, 8);
        expect(midDawn.wallCoolRgb[2]).toBeGreaterThan(midDawn.wallCoolRgb[0]);

        const fullNight = evaluateSolarLighting(1, 'to-dark', 0, 0.21, 1, 0);
        expect(fullNight.nightSoftness).toBeCloseTo(1.08, 6);
        expect(Math.abs(fullNight.nightRay.slopeX)).toBeGreaterThan(1.3);
        expect(fullNight.shadowStretchX).toBeGreaterThan(1.2);
        expect(fullNight.shadowShearY).toBeGreaterThan(0.1);
        expect(fullNight.glowAlpha).toBe(0);

        expect(transitionDurationForDirection(2.2, true)).toBeCloseTo(2.2, 6);
        expect(transitionDurationForDirection(2.2, false)).toBeLessThan(2.2);

        const nearDayEnd = evaluateSolarLighting(0.005, 'to-light', 0, 0.21, 1, 0);
        const nearNightEnd = evaluateSolarLighting(0.995, 'to-dark', 0, 0.21, 1, 0);
        expect(nearDayEnd.wallAlpha).toBe(1);
        expect(nearNightEnd.wallAlpha).toBe(1);
        expect(Math.abs(nearDayEnd.wallCoolRgb[0] - 247)).toBeLessThan(1.5);
        expect(Math.abs(nearNightEnd.wallWarmRgb[0] - 28)).toBeLessThan(1.5);

        expect(easeInOutSine(0.2)).toBeCloseTo(1 - easeInOutSine(0.8), 6);
        expect(easeWallProgression(0.5)).toBeCloseTo(0.5, 6);
        expect(easeSolarGlide(0.05)).toBeGreaterThan(0.005);
        let prevStep = Infinity;
        for (let i = 7; i <= 20; i++) {
            const step = easeSolarGlide(i / 20) - easeSolarGlide((i - 1) / 20);
            expect(step).toBeGreaterThan(0);
            expect(step).toBeLessThan(prevStep);
            prevStep = step;
        }
        const step60 = easeSolarGlide(0.6) - easeSolarGlide(0.55);
        const step65 = easeSolarGlide(0.65) - easeSolarGlide(0.6);
        expect(step65 / step60).toBeGreaterThan(0.7);
        expect(step65 / step60).toBeLessThan(0.86);
        expect(easeSolarGlide(1) - easeSolarGlide(0.95)).toBeLessThan(0.002);

        const moonBeforeBreath = evaluateSolarLighting(1, 'to-dark', 0, 0.21, 1, 0, {
            posePhase: 1,
            opacityPhase: 0.7
        }).nightLightAlpha;
        expect(moonBeforeBreath).toBeLessThan(fullNight.nightLightAlpha);
        expect(moonBeforeBreath / fullNight.nightLightAlpha).toBeGreaterThan(0.88);
    });

    it('blurScalarFieldROI and accumulateMonsteraSliceFrontToBackROI match full-buffer passes identically', () => {
        const w = 64;
        const h = 48;
        const n = w * h;
        const boxes: readonly [number, number, number, number][] = [
            [20, 12, 42, 30],
            [0, 0, 14, 18],
            [48, 28, w - 1, h - 1]
        ];
        const roi = { minX: 0, minY: 0, maxX: -1, maxY: -1 };
        const fullDst = new Float32Array(n);
        const roiDst = new Float32Array(n);
        const scratchFull = new Float32Array(n);
        const scratchRoi = new Float32Array(n);

        for (const [x0, y0, x1, y1] of boxes) {
            const src = new Float32Array(n);
            for (let y = y0; y <= y1; y++) {
                for (let x = x0; x <= x1; x++) {
                    src[y * w + x] = ((x * 13 + y * 29) % 100) / 100;
                }
            }
            for (const sigma of [0, 0.5, 1.9, 4.7, 9.5]) {
                roiDst.fill(99);
                scratchRoi.fill(-77);
                blurScalarField(src, fullDst, scratchFull, w, h, sigma);
                blurScalarFieldROI(src, roiDst, scratchRoi, w, h, sigma, x0, y0, x1, y1, roi);
                let maxInsideDiff = 0;
                let maxOutsideVal = 0;
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const i = y * w + x;
                        const inside = x >= roi.minX && x <= roi.maxX && y >= roi.minY && y <= roi.maxY;
                        if (inside) {
                            const d = Math.abs(roiDst[i] - fullDst[i]);
                            if (d > maxInsideDiff) maxInsideDiff = d;
                        } else if (fullDst[i] !== 0) {
                            maxOutsideVal = Math.max(maxOutsideVal, Math.abs(fullDst[i]));
                        }
                    }
                }
                expect(maxInsideDiff).toBe(0);
                expect(maxOutsideVal).toBe(0);

                const accFull = new Float32Array(n);
                const remFull = new Float32Array(n).fill(1);
                const accRoi = new Float32Array(n);
                const remRoi = new Float32Array(n).fill(1);
                accumulateMonsteraSliceFrontToBack(fullDst, 0.65, accFull, remFull);
                accumulateMonsteraSliceFrontToBackROI(
                    roiDst,
                    0.65,
                    accRoi,
                    remRoi,
                    w,
                    roi.minX,
                    roi.minY,
                    roi.maxX,
                    roi.maxY
                );
                let maxAccDiff = 0;
                let maxRemDiff = 0;
                for (let i = 0; i < n; i++) {
                    const da = Math.abs(accRoi[i] - accFull[i]);
                    const dr = Math.abs(remRoi[i] - remFull[i]);
                    if (da > maxAccDiff) maxAccDiff = da;
                    if (dr > maxRemDiff) maxRemDiff = dr;
                }
                expect(maxAccDiff).toBe(0);
                expect(maxRemDiff).toBe(0);
            }
        }
    });

    it('fillOpenWindowAlpha stays bounded and leaves columns before minX untouched', () => {
        const bw = 120;
        const bh = 80;
        const buf = new Float32Array(bw * bh).fill(-1);
        const minX = fillOpenWindowAlpha(buf, bw, bh, 0, 0, false);
        expect(minX).toBeGreaterThan(0);
        for (let y = 0; y < bh; y++) {
            const row = y * bw;
            for (let x = 0; x < minX; x++) {
                expect(buf[row + x]).toBe(-1);
            }
            let prev = 0;
            for (let x = minX; x < bw; x++) {
                const v = buf[row + x];
                expect(v).toBeGreaterThanOrEqual(prev - 1e-6);
                expect(v).toBeLessThanOrEqual(1);
                prev = v;
            }
        }
        expect(buf[bw - 1]).toBe(1);
    });

    it('interpolatePremultipliedSrgb matches CSS @property premultiplied sRGB midpoint', () => {
        const opaque = interpolatePremultipliedSrgb([44, 36, 25, 1], [235, 228, 216, 1], 0.5);
        expect(Math.round(opaque[0])).toBe(140);
        expect(Math.round(opaque[1])).toBe(132);
        expect(Math.round(opaque[2])).toBe(121);
        expect(opaque[3]).toBe(1);

        const alpha = interpolatePremultipliedSrgb([44, 36, 25, 0.3], [235, 228, 216, 0.35], 0.5);
        expect(Math.round(alpha[0])).toBe(147);
        expect(Math.round(alpha[1])).toBe(139);
        expect(Math.round(alpha[2])).toBe(128);
        expect(alpha[3]).toBeCloseTo(0.325, 6);
    });

    it('updates --bg-main during transition when a [data-bg-main-surface] element is visible', () => {
        const origDocument = globalThis.document;
        const props = new Map<string, string>();
        const classes = new Set<string>();
        let hasDataSurface = true;

        try {
            (globalThis as unknown as { document: unknown }).document = {
                documentElement: {
                    classList: {
                        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
                        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
                        contains: (name: string) => classes.has(name)
                    },
                    style: {
                        setProperty: (k: string, v: string) => props.set(k, v),
                        removeProperty: (k: string) => props.delete(k)
                    }
                },
                getElementById: () => null,
                querySelector: (selector: string) =>
                    selector === '[data-bg-main-surface]:not([hidden])' && hasDataSurface ? {} : null
            };

            const driver = new SunlitThemeCssDriver(false);
            driver.setTarget(true, 2.2, false);
            props.clear();
            driver.step(0.08);
            expect(props.has('--bg-main')).toBe(true);

            hasDataSurface = false;
            const occludedDriver = new SunlitThemeCssDriver(false);
            occludedDriver.setTarget(true, 2.2, false);
            props.clear();
            occludedDriver.step(0.08);
            expect(props.size).toBe(0);
            expect(props.has('--bg-main')).toBe(false);
        } finally {
            (globalThis as unknown as { document: unknown }).document = origDocument;
        }
    });

    it('preserves desktop Monstera proportions, stretches moderately, and caps portrait stem stretch smoothly', () => {
        const pcRef = computeSunlightRefDim(420, 262);
        expect(pcRef).toBeCloseTo(262 * MONSTERA_BASE_REF_HEIGHT_RATIO, 6);
        const pc = computeMonsteraViewportScale(420, 262, pcRef);
        expect(pc.narrowBlend).toBe(0);
        expect(pc.bladeMul).toBe(1);
        expect(pc.xShift).toBe(0);
        expect(pc.yScale).toBeCloseTo(262, 6);
        expect(pc.stemStretch).toBeCloseTo(1, 6);

        const midRef = computeSunlightRefDim(307, 270);
        const mid = computeMonsteraViewportScale(307, 270, midRef);
        expect(mid.yScale).toBeCloseTo(270, 6);
        expect(mid.stemStretch).toBeGreaterThan(1.1);
        expect(mid.stemStretch).toBeLessThan(MONSTERA_MAX_STEM_STRETCH);

        for (const [bw, bh] of [
            [240, 270],
            [165, 270],
            [117, 253],
            [96, 274]
        ] as const) {
            const ref = computeSunlightRefDim(bw, bh);
            const s = computeMonsteraViewportScale(bw, bh, ref);
            expect(s.stemStretch).toBeCloseTo(MONSTERA_MAX_STEM_STRETCH, 6);
            expect(s.yScale).toBeLessThan(bh);
            expect(s.yScale).toBeGreaterThan(bh * 0.5);
        }

        const bh = 270;
        let prevBladeRef = Infinity;
        let prevYScale = Infinity;
        let maxBladeStep = 0;
        let maxYStep = 0;
        for (let aspect = 2.0; aspect >= 0.35; aspect -= 0.01) {
            const bw = bh * aspect;
            const ref = computeSunlightRefDim(bw, bh);
            const s = computeMonsteraViewportScale(bw, bh, ref);
            const bladeRef = (ref * s.bladeMul) / bh;
            const yFrac = s.yScale / bh;
            expect(bladeRef).toBeLessThanOrEqual(prevBladeRef + 1e-9);
            expect(yFrac).toBeLessThanOrEqual(prevYScale + 1e-9);
            expect(s.stemStretch).toBeLessThanOrEqual(MONSTERA_MAX_STEM_STRETCH + 1e-9);
            if (Number.isFinite(prevBladeRef)) {
                maxBladeStep = Math.max(maxBladeStep, prevBladeRef - bladeRef);
                maxYStep = Math.max(maxYStep, prevYScale - yFrac);
            }
            prevBladeRef = bladeRef;
            prevYScale = yFrac;
        }
        expect(maxBladeStep).toBeLessThan(0.015);
        expect(maxYStep).toBeLessThan(0.015);
    });

    it('resolves canvas CSS size from layout bounds instead of window.innerHeight and skips redundant clears', () => {
        const rectCanvas = {
            getBoundingClientRect: () => ({ width: 402.4, height: 943.6 }),
            clientWidth: 402,
            clientHeight: 944
        };
        expect(resolveCanvasCssSize(rectCanvas, { innerWidth: 402, innerHeight: 722 })).toEqual({
            width: 402,
            height: 944
        });

        const zeroCanvas = {
            getBoundingClientRect: () => ({ width: 0, height: 0 }),
            clientWidth: 0,
            clientHeight: 0
        };
        expect(resolveCanvasCssSize(zeroCanvas, { innerWidth: 1440, innerHeight: 900 })).toEqual({
            width: 1440,
            height: 900
        });

        const resizeListeners: Array<() => void> = [];
        let backingWidthWrites = 0;
        let _w = 0;
        let _h = 0;
        const setTransform = vi.fn();
        const mockCanvas = {
            style: { width: '', height: '' },
            clientWidth: 402,
            clientHeight: 944,
            getBoundingClientRect: () => ({ width: 402, height: 944 }),
            getContext: () => ({ setTransform }),
            get width() {
                return _w;
            },
            set width(v: number) {
                backingWidthWrites++;
                _w = v;
            },
            get height() {
                return _h;
            },
            set height(v: number) {
                _h = v;
            }
        } as unknown as HTMLCanvasElement;

        const origWindow = globalThis.window;
        const origDocument = globalThis.document;
        const origRaf = globalThis.requestAnimationFrame;
        const origCaf = globalThis.cancelAnimationFrame;

        try {
            (globalThis as unknown as { window: unknown }).window = {
                devicePixelRatio: 2,
                innerWidth: 402,
                innerHeight: 722,
                addEventListener: (type: string, fn: () => void) => {
                    if (type === 'resize') resizeListeners.push(fn);
                },
                removeEventListener: vi.fn()
            };
            (globalThis as unknown as { document: unknown }).document = {
                hidden: false,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn()
            };
            (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = () => 1;
            (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame = vi.fn();

            const stop = createLoop(mockCanvas, vi.fn(), vi.fn());
            expect(_w).toBe(804);
            expect(_h).toBe(1888);
            expect(mockCanvas.style.width).toBe('');
            expect(mockCanvas.style.height).toBe('');
            expect(backingWidthWrites).toBe(1);
            expect(setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);

            (globalThis.window as { innerHeight: number }).innerHeight = 764;
            resizeListeners.forEach((fn) => fn());
            expect(backingWidthWrites).toBe(1);

            stop();
        } finally {
            (globalThis as unknown as { window: unknown }).window = origWindow;
            (globalThis as unknown as { document: unknown }).document = origDocument;
            (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = origRaf;
            (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame = origCaf;
        }
    });
});
