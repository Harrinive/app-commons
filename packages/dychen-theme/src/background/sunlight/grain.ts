/**
 * Deterministic seamless static monochrome Gaussian luminance grain tile.
 * Kept stationary above moving shadows so light reads as falling across
 * physical matte plaster / fine-grain film (and eliminates 8-bit gradient banding).
 */

const TILE_SIZE = 256;
const TILE_SEED = 0x51a7_39c1;

/** Mulberry32 deterministic PRNG in [0, 1). */
function createRng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Standard normal sample N(0, 1) via Box-Muller transform. */
function sampleGaussian(rng: () => number): number {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Generate zero-mean Gaussian luminance samples of length `size * size`. */
export function generateGaussianSamples(size = TILE_SIZE, seed = TILE_SEED): Float32Array {
    const rng = createRng(seed);
    const total = size * size;
    const out = new Float32Array(total);
    let sum = 0;

    for (let i = 0; i < total; i++) {
        // Clamp extreme tails (> 3.1σ) so isolated harsh outlier pixels don't read as dead pixels.
        const g = Math.max(-3.1, Math.min(3.1, sampleGaussian(rng)));
        out[i] = g;
        sum += g;
    }

    const mean = sum / total;
    for (let i = 0; i < total; i++) {
        out[i] -= mean;
    }

    return out;
}

type Rgb = readonly [number, number, number];

const LIGHT_DARK_SPECK: Rgb = [36, 28, 20];
const LIGHT_BRIGHT_SPECK: Rgb = [255, 252, 246];
const DARK_DARK_SPECK: Rgb = [8, 6, 4];
const DARK_BRIGHT_SPECK: Rgb = [235, 228, 216];

let cachedSamples: Float32Array | null = null;
let cachedLightTile: HTMLCanvasElement | null = null;
let cachedDarkTile: HTMLCanvasElement | null = null;
const cachedPatterns = new WeakMap<
    CanvasRenderingContext2D,
    { light?: CanvasPattern | null; dark?: CanvasPattern | null }
>();

function getGrainPattern(ctx: CanvasRenderingContext2D, mode: 'light' | 'dark'): CanvasPattern | null {
    let entry = cachedPatterns.get(ctx);
    if (!entry) {
        entry = {};
        cachedPatterns.set(ctx, entry);
    }
    if (entry[mode] === undefined) {
        entry[mode] = ctx.createPattern(getGrainTile(mode), 'repeat');
    }
    return entry[mode] ?? null;
}

function getSamples(): Float32Array {
    if (!cachedSamples) cachedSamples = generateGaussianSamples(TILE_SIZE, TILE_SEED);
    return cachedSamples;
}

function buildGrainTile(darkSpeck: Rgb, brightSpeck: Rgb, darkWeight: number, brightWeight: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
    const data = img.data;
    const samples = getSamples();

    for (let i = 0; i < samples.length; i++) {
        const g = samples[i];
        const idx = i * 4;
        if (g >= 0) {
            data[idx] = brightSpeck[0];
            data[idx + 1] = brightSpeck[1];
            data[idx + 2] = brightSpeck[2];
            data[idx + 3] = Math.min(255, Math.round((g / 2.2) * 255 * brightWeight));
        } else {
            data[idx] = darkSpeck[0];
            data[idx + 1] = darkSpeck[1];
            data[idx + 2] = darkSpeck[2];
            data[idx + 3] = Math.min(255, Math.round((-g / 2.2) * 255 * darkWeight));
        }
    }

    ctx.putImageData(img, 0, 0);
    return canvas;
}

export function getGrainTile(mode: 'light' | 'dark'): HTMLCanvasElement {
    if (mode === 'dark') {
        if (!cachedDarkTile) {
            cachedDarkTile = buildGrainTile(DARK_DARK_SPECK, DARK_BRIGHT_SPECK, 0.72, 0.92);
        }
        return cachedDarkTile;
    }
    if (!cachedLightTile) {
        // On bright cream paper (#f7f3ee), dark specks carry slightly more perceptual texture
        // than white specks near 255, giving crisp matte plaster grain without graying the wall.
        cachedLightTile = buildGrainTile(LIGHT_DARK_SPECK, LIGHT_BRIGHT_SPECK, 1.0, 0.65);
    }
    return cachedLightTile;
}

/**
 * Draw crisp 1:1 physical-pixel static monochrome Gaussian grain over the viewport.
 * Smoothly cross-blends light and dark grain palettes during dusk/dawn (`nightPhase` 0..1).
 */
export function drawStaticGrain(
    ctx: CanvasRenderingContext2D,
    nightPhase: number,
    intensity: number
): void {
    if (intensity <= 0.0005) return;

    const canvasW = ctx.canvas.width;
    const canvasH = ctx.canvas.height;
    if (canvasW === 0 || canvasH === 0) return;

    // Slightly softer in darkroom mode so fine grain feels velvety instead of dusty.
    const lightAlpha = intensity * (1 - nightPhase);
    const darkAlpha = intensity * 0.72 * nightPhase;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    if (lightAlpha > 0.0005) {
        const pattern = getGrainPattern(ctx, 'light');
        if (pattern) {
            ctx.globalAlpha = Math.min(1, lightAlpha);
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, canvasW, canvasH);
        }
    }

    if (darkAlpha > 0.0005) {
        const pattern = getGrainPattern(ctx, 'dark');
        if (pattern) {
            ctx.globalAlpha = Math.min(1, darkAlpha);
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, canvasW, canvasH);
        }
    }

    ctx.restore();
}
