import { easeOutCubic } from './crossfade';
import { prefersReducedMotion } from './loop';
import type { ParticlePalette } from './types';
import { TRANSITION_MS } from './transition';

export const THEME_CHANGED_EVENT = 'theme-changed';
export const THEME_TRANSITION_END_EVENT = 'theme-transition-end';

const FALLBACK_PARTICLE_PALETTE: Record<'light' | 'dark', Omit<ParticlePalette, 'steamComposite'>> = {
    light: {
        solid: '44, 36, 25',
        steamInner: '88, 72, 54',
        steamMid: '118, 98, 76',
        steamOuter: '200, 185, 165'
    },
    dark: {
        solid: '235, 228, 216',
        steamInner: '210, 198, 182',
        steamMid: '175, 162, 148',
        steamOuter: '130, 118, 108'
    }
};

type Rgb = [number, number, number];

let cachedPalette: ParticlePalette | null = null;
let cachedMode: 'light' | 'dark' | null = null;

let themeTransition: { from: ParticlePalette; to: ParticlePalette; start: number } | null = null;
let themeTransitionFrame = 0;

function parseRgb(rgb: string): Rgb {
    const parts = rgb.split(',').map((part) => parseFloat(part.trim()));
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function lerpChannel(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function lerpRgbString(from: string, to: string, t: number): string {
    const a = parseRgb(from);
    const b = parseRgb(to);
    return `${lerpChannel(a[0], b[0], t)}, ${lerpChannel(a[1], b[1], t)}, ${lerpChannel(a[2], b[2], t)}`;
}

function fallbackPalette(mode: 'light' | 'dark'): ParticlePalette {
    const base = FALLBACK_PARTICLE_PALETTE[mode];
    return {
        ...base,
        steamComposite: mode === 'dark' ? 'screen' : 'multiply'
    };
}

function getTransitionPalette(): ParticlePalette {
    if (!themeTransition) return readParticlePalette();
    const raw = Math.min(1, (performance.now() - themeTransition.start) / TRANSITION_MS);
    const t = easeOutCubic(raw);
    const { from, to } = themeTransition;
    return {
        solid: lerpRgbString(from.solid, to.solid, t),
        steamInner: lerpRgbString(from.steamInner, to.steamInner, t),
        steamMid: lerpRgbString(from.steamMid, to.steamMid, t),
        steamOuter: lerpRgbString(from.steamOuter, to.steamOuter, t),
        steamComposite: t >= 1 ? to.steamComposite : 'source-over'
    };
}

function finishThemeTransition(to: ParticlePalette) {
    themeTransition = null;
    cachedPalette = to;
    cachedMode = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    document.dispatchEvent(new CustomEvent(THEME_TRANSITION_END_EVENT));
}

function themeTransitionTick() {
    if (!themeTransition) return;
    const raw = Math.min(1, (performance.now() - themeTransition.start) / TRANSITION_MS);
    if (raw >= 1) {
        finishThemeTransition(themeTransition.to);
        return;
    }
    themeTransitionFrame = requestAnimationFrame(themeTransitionTick);
}

function startThemeTransition(from: ParticlePalette, to: ParticlePalette) {
    cancelAnimationFrame(themeTransitionFrame);
    if (prefersReducedMotion()) {
        finishThemeTransition(to);
        return;
    }
    themeTransition = { from, to, start: performance.now() };
    themeTransitionFrame = requestAnimationFrame(themeTransitionTick);
}

function paletteBeforeThemeChange(): ParticlePalette {
    if (themeTransition) return getTransitionPalette();
    if (cachedPalette) return cachedPalette;
    const newMode = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const oldMode = newMode === 'dark' ? 'light' : 'dark';
    return fallbackPalette(oldMode);
}

let paletteListenerAttached = false;

function ensurePaletteListener(): void {
    if (paletteListenerAttached || typeof document === 'undefined') return;
    paletteListenerAttached = true;
    document.addEventListener(THEME_CHANGED_EVENT, () => {
        const fromPalette = paletteBeforeThemeChange();
        invalidateParticlePalette();
        const toPalette = readParticlePalette();
        startThemeTransition(fromPalette, toPalette);
    });
}

export function readParticlePalette(): ParticlePalette {
    ensurePaletteListener();
    const mode = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const fallback = FALLBACK_PARTICLE_PALETTE[mode];
    const styles = getComputedStyle(document.documentElement);

    return {
        solid: styles.getPropertyValue('--particle-solid').trim() || fallback.solid,
        steamInner: styles.getPropertyValue('--particle-steam-inner').trim() || fallback.steamInner,
        steamMid: styles.getPropertyValue('--particle-steam-mid').trim() || fallback.steamMid,
        steamOuter: styles.getPropertyValue('--particle-steam-outer').trim() || fallback.steamOuter,
        steamComposite: mode === 'dark' ? 'screen' : 'multiply'
    };
}

export function invalidateParticlePalette(): void {
    cachedPalette = null;
    cachedMode = null;
}

export function getParticlePalette(): ParticlePalette {
    ensurePaletteListener();
    if (themeTransition) return getTransitionPalette();

    const mode = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    if (cachedPalette && cachedMode === mode) return cachedPalette;
    cachedPalette = readParticlePalette();
    cachedMode = mode;
    return cachedPalette;
}

export function subscribeParticlePalette(onChange: () => void): () => void {
    ensurePaletteListener();
    const handler = () => onChange();
    document.addEventListener(THEME_CHANGED_EVENT, handler);
    return () => document.removeEventListener(THEME_CHANGED_EVENT, handler);
}

export function subscribeThemeTransitionEnd(onComplete: () => void): () => void {
    ensurePaletteListener();
    document.addEventListener(THEME_TRANSITION_END_EVENT, onComplete);
    return () => document.removeEventListener(THEME_TRANSITION_END_EVENT, onComplete);
}

/** @deprecated Use THEME_CHANGED_EVENT — kept for inline scripts. */
export const PARTICLE_PALETTE_THEME_EVENT = THEME_CHANGED_EVENT;
