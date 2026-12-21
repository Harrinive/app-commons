/**
 * Exact frame-locked CSS custom-property driver for the sunlit dusk / dawn theme transition.
 *
 * Replaces continuous CSS `@property` transitions on `<html>` while sunlight is active,
 * reproducing the exact same premultiplied sRGB interpolation, durations, and `cubic-bezier`
 * curves declared in `src/styles/base.css`, while:
 *   1. Skipping `style.setProperty` on frames where all quantized 8-bit RGB/alpha bytes are
 *      unchanged (eliminating redundant full-DOM style recalcs on the flat S-curve start/end
 *      plateaus and on 120 Hz displays).
 *   2. Coalescing occluded `--bg-main` updates onto frames where a foreground token also updates
 *      (since the opaque canvas twilight gradient covers `body.bg-main` across `0 < p < 1`),
 *      unless a floating surface using `--bg-main` (mobile nav drawer or calendar menu) is open.
 *   3. Toggling `html.sunlit-theme-active` only while transitioning so non-hovered links/summaries
 *      do not spawn cascading 0.15 s secondary transitions every frame.
 */

import { solveCubicBezier } from './solar-transition';

export const SUNLIT_THEME_CLASS = 'sunlit-theme-transition';
export const SUNLIT_THEME_JS_CLASS = 'sunlit-theme-js';
export const SUNLIT_THEME_ACTIVE_CLASS = 'sunlit-theme-active';
export const SUNLIT_THEME_VAR = '--sunlit-theme-duration';

type Rgba = readonly [number, number, number, number];

type TokenSpec = {
    readonly name: string;
    readonly light: Rgba;
    readonly dark: Rgba;
    readonly durationMul: number;
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly hasAlpha: boolean;
    readonly occludedByWall?: boolean;
};

/** Must stay in exact parity with `:root`, `html.dark`, and `html.sunlit-theme-transition` in `src/styles/base.css`. */
const TOKEN_SPECS: readonly TokenSpec[] = [
    {
        name: '--bg-muted',
        light: [239, 233, 224, 1],
        dark: [38, 32, 25, 1],
        durationMul: 1,
        x1: 0.72,
        y1: 0,
        x2: 0.28,
        y2: 1,
        hasAlpha: false
    },
    {
        name: '--text-main',
        light: [44, 36, 25, 1],
        dark: [235, 228, 216, 1],
        durationMul: 1,
        x1: 0.76,
        y1: 0,
        x2: 0.24,
        y2: 1,
        hasAlpha: false
    },
    {
        name: '--text-accent',
        light: [138, 128, 117, 1],
        dark: [154, 144, 133, 1],
        durationMul: 1,
        x1: 0.74,
        y1: 0,
        x2: 0.26,
        y2: 1,
        hasAlpha: false
    },
    {
        name: '--border-main',
        light: [212, 200, 184, 1],
        dark: [74, 66, 56, 1],
        durationMul: 1,
        x1: 0.72,
        y1: 0,
        x2: 0.28,
        y2: 1,
        hasAlpha: false
    },
    {
        name: '--link-underline-color',
        light: [44, 36, 25, 0.3],
        dark: [235, 228, 216, 0.35],
        durationMul: 1,
        x1: 0.74,
        y1: 0,
        x2: 0.26,
        y2: 1,
        hasAlpha: true
    },
    {
        name: '--link-underline-color-hover',
        light: [44, 36, 25, 0.5],
        dark: [235, 228, 216, 0.55],
        durationMul: 1,
        x1: 0.74,
        y1: 0,
        x2: 0.26,
        y2: 1,
        hasAlpha: true
    },
    {
        name: '--bg-main',
        light: [247, 243, 238, 1],
        dark: [28, 24, 20, 1],
        durationMul: 0.78,
        x1: 0.45,
        y1: 0,
        x2: 0.35,
        y2: 1,
        hasAlpha: false,
        occludedByWall: true
    }
];

type ChannelState = {
    fromR: number;
    fromG: number;
    fromB: number;
    fromA: number;
    curR: number;
    curG: number;
    curB: number;
    curA: number;
    toR: number;
    toG: number;
    toB: number;
    toA: number;
    elapsed: number;
    duration: number;
    active: boolean;
    lastKey: number;
    hasInline: boolean;
};

function clampByte(v: number): number {
    if (v <= 0) return 0;
    if (v >= 255) return 255;
    return (v + 0.5) | 0;
}

/**
 * Evaluate premultiplied sRGB interpolation matching CSS Color 4 / `@property <color>` transitions.
 */
export function interpolatePremultipliedSrgb(
    from: Rgba,
    to: Rgba,
    t: number
): [number, number, number, number] {
    const a0 = from[3];
    const a1 = to[3];
    const a = a0 + (a1 - a0) * t;
    if (a <= 1e-6) return [0, 0, 0, 0];
    if (a0 === 1 && a1 === 1) {
        return [
            from[0] + (to[0] - from[0]) * t,
            from[1] + (to[1] - from[1]) * t,
            from[2] + (to[2] - from[2]) * t,
            1
        ];
    }
    const invA = 1 / a;
    return [
        (from[0] * a0 + (to[0] * a1 - from[0] * a0) * t) * invA,
        (from[1] * a0 + (to[1] * a1 - from[1] * a0) * t) * invA,
        (from[2] * a0 + (to[2] * a1 - from[2] * a0) * t) * invA,
        a
    ];
}

function packColorKey(r: number, g: number, b: number, aByte: number): number {
    return ((r << 24) | (g << 16) | (b << 8) | aByte) >>> 0;
}

function formatCssColor(r: number, g: number, b: number, aByte: number, hasAlpha: boolean): string {
    if (!hasAlpha) return `rgb(${r} ${g} ${b})`;
    const alpha = Math.round((aByte / 255) * 10000) / 10000;
    return `rgb(${r} ${g} ${b} / ${alpha})`;
}

function hasVisibleBgMainSurface(): boolean {
    if (typeof document === 'undefined') return false;
    const menu = document.getElementById('menu-items');
    if (menu && menu.classList.contains('is-visible')) return true;
    if (document.querySelector('[data-bg-main-surface]:not([hidden])') !== null) return true;
    return document.querySelector('.month-calendar__menu:not([hidden])') !== null;
}

export class SunlitThemeCssDriver {
    private readonly channels: ChannelState[];
    private enabled = false;
    private active = false;
    private lastDurationStr = '';

    constructor(initialDark: boolean) {
        this.channels = TOKEN_SPECS.map((spec) => {
            const c = initialDark ? spec.dark : spec.light;
            return {
                fromR: c[0],
                fromG: c[1],
                fromB: c[2],
                fromA: c[3],
                curR: c[0],
                curG: c[1],
                curB: c[2],
                curA: c[3],
                toR: c[0],
                toG: c[1],
                toB: c[2],
                toA: c[3],
                elapsed: 0,
                duration: 2.2 * spec.durationMul,
                active: false,
                lastKey: -1,
                hasInline: false
            };
        });
    }

    /** Keep fallback CSS duration metadata & `sunlit-theme-js` marker in sync without redundant DOM writes. */
    syncConfig(durationSec: number, enabled: boolean): void {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        if (!enabled) {
            this.clearInline(root);
            if (this.enabled || root.classList.contains(SUNLIT_THEME_CLASS) || root.classList.contains(SUNLIT_THEME_JS_CLASS)) {
                root.classList.remove(SUNLIT_THEME_CLASS, SUNLIT_THEME_JS_CLASS, SUNLIT_THEME_ACTIVE_CLASS);
                root.style.removeProperty(SUNLIT_THEME_VAR);
                this.lastDurationStr = '';
                this.enabled = false;
                this.active = false;
            }
            return;
        }
        const durStr = `${Math.max(0.25, durationSec).toFixed(2)}s`;
        if (durStr !== this.lastDurationStr) {
            root.style.setProperty(SUNLIT_THEME_VAR, durStr);
            this.lastDurationStr = durStr;
        }
        if (!this.enabled || !root.classList.contains(SUNLIT_THEME_JS_CLASS)) {
            root.classList.add(SUNLIT_THEME_CLASS, SUNLIT_THEME_JS_CLASS);
            this.enabled = true;
        }
    }

    /** Begin transitioning all 7 theme tokens toward `dark` over `wallDurationSec`. */
    setTarget(dark: boolean, wallDurationSec: number, immediate: boolean): void {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;

        if (immediate || wallDurationSec <= 0.02) {
            for (let i = 0; i < TOKEN_SPECS.length; i++) {
                const c = dark ? TOKEN_SPECS[i].dark : TOKEN_SPECS[i].light;
                const ch = this.channels[i];
                ch.fromR = ch.curR = ch.toR = c[0];
                ch.fromG = ch.curG = ch.toG = c[1];
                ch.fromB = ch.curB = ch.toB = c[2];
                ch.fromA = ch.curA = ch.toA = c[3];
                ch.elapsed = 0;
                ch.active = false;
            }
            this.finish(root);
            return;
        }

        const safeDur = Math.max(0.25, wallDurationSec);
        let anyActive = false;

        for (let i = 0; i < TOKEN_SPECS.length; i++) {
            const spec = TOKEN_SPECS[i];
            const target = dark ? spec.dark : spec.light;
            const other = dark ? spec.light : spec.dark;
            const ch = this.channels[i];
            const span = Math.max(
                1e-4,
                Math.abs(target[0] - other[0]) +
                    Math.abs(target[1] - other[1]) +
                    Math.abs(target[2] - other[2]) +
                    Math.abs(target[3] - other[3]) * 255
            );
            const rem =
                Math.abs(target[0] - ch.curR) +
                Math.abs(target[1] - ch.curG) +
                Math.abs(target[2] - ch.curB) +
                Math.abs(target[3] - ch.curA) * 255;

            if (rem < 0.05) {
                ch.fromR = ch.curR = ch.toR = target[0];
                ch.fromG = ch.curG = ch.toG = target[1];
                ch.fromB = ch.curB = ch.toB = target[2];
                ch.fromA = ch.curA = ch.toA = target[3];
                ch.elapsed = 0;
                ch.active = false;
                continue;
            }

            const fracRem = Math.min(1, rem / span);
            ch.fromR = ch.curR;
            ch.fromG = ch.curG;
            ch.fromB = ch.curB;
            ch.fromA = ch.curA;
            ch.toR = target[0];
            ch.toG = target[1];
            ch.toB = target[2];
            ch.toA = target[3];
            ch.elapsed = 0;
            ch.duration = Math.max(0.2, safeDur * spec.durationMul * (0.35 + 0.65 * fracRem));
            ch.active = true;
            anyActive = true;

            // Pin starting inline color synchronously before the first paint after `html.dark` toggles
            const r = clampByte(ch.curR);
            const g = clampByte(ch.curG);
            const b = clampByte(ch.curB);
            const aByte = spec.hasAlpha ? clampByte(ch.curA * 255) : 255;
            const key = packColorKey(r, g, b, aByte);
            if (!ch.hasInline || ch.lastKey !== key) {
                root.style.setProperty(spec.name, formatCssColor(r, g, b, aByte, spec.hasAlpha));
                ch.lastKey = key;
                ch.hasInline = true;
            }
        }

        if (anyActive) {
            this.active = true;
            root.classList.add(SUNLIT_THEME_CLASS, SUNLIT_THEME_JS_CLASS, SUNLIT_THEME_ACTIVE_CLASS);
            this.enabled = true;
        } else {
            this.finish(root);
        }
    }

    /** Advance active color channels by `dt` seconds, writing only quantized bytes that changed. */
    step(dt: number): void {
        if (!this.active || dt <= 0 || typeof document === 'undefined') return;
        const root = document.documentElement;

        // Re-assert classes if Astro ClientRouter replaced `<html>` attributes during navigation
        if (!root.classList.contains(SUNLIT_THEME_JS_CLASS)) {
            root.classList.add(SUNLIT_THEME_CLASS, SUNLIT_THEME_JS_CLASS, SUNLIT_THEME_ACTIVE_CLASS);
        }

        let anyStillActive = false;
        let foregroundChanged = false;
        let e72 = -1;
        let e74 = -1;
        let e76 = -1;
        let lastRaw72 = -1;
        let lastRaw74 = -1;
        let lastRaw76 = -1;

        for (let i = 0; i < TOKEN_SPECS.length; i++) {
            const spec = TOKEN_SPECS[i];
            const ch = this.channels[i];
            if (!ch.active) continue;

            ch.elapsed += dt;
            const raw = ch.elapsed >= ch.duration ? 1 : ch.elapsed / ch.duration;

            let eased: number;
            if (raw >= 1) {
                eased = 1;
            } else if (spec.x1 === 0.72) {
                if (raw !== lastRaw72) {
                    lastRaw72 = raw;
                    e72 = solveCubicBezier(0.72, 0, 0.28, 1, raw);
                }
                eased = e72;
            } else if (spec.x1 === 0.74) {
                if (raw !== lastRaw74) {
                    lastRaw74 = raw;
                    e74 = solveCubicBezier(0.74, 0, 0.26, 1, raw);
                }
                eased = e74;
            } else if (spec.x1 === 0.76) {
                if (raw !== lastRaw76) {
                    lastRaw76 = raw;
                    e76 = solveCubicBezier(0.76, 0, 0.24, 1, raw);
                }
                eased = e76;
            } else {
                eased = solveCubicBezier(spec.x1, spec.y1, spec.x2, spec.y2, raw);
            }

            if (spec.hasAlpha) {
                const a0 = ch.fromA;
                const a1 = ch.toA;
                const a = a0 + (a1 - a0) * eased;
                if (a <= 1e-6) {
                    ch.curR = ch.curG = ch.curB = ch.curA = 0;
                } else {
                    const invA = 1 / a;
                    ch.curR = (ch.fromR * a0 + (ch.toR * a1 - ch.fromR * a0) * eased) * invA;
                    ch.curG = (ch.fromG * a0 + (ch.toG * a1 - ch.fromG * a0) * eased) * invA;
                    ch.curB = (ch.fromB * a0 + (ch.toB * a1 - ch.fromB * a0) * eased) * invA;
                    ch.curA = a;
                }
            } else {
                ch.curR = ch.fromR + (ch.toR - ch.fromR) * eased;
                ch.curG = ch.fromG + (ch.toG - ch.fromG) * eased;
                ch.curB = ch.fromB + (ch.toB - ch.fromB) * eased;
                ch.curA = 1;
            }

            const done = raw >= 1;
            if (done) {
                ch.curR = ch.toR;
                ch.curG = ch.toG;
                ch.curB = ch.toB;
                ch.curA = ch.toA;
                ch.active = false;
            } else {
                anyStillActive = true;
            }

            // `--bg-main` is last in TOKEN_SPECS; when occluded by the opaque twilight wall gradient,
            // coalesce updates onto frames where a visible foreground token already changes (or when finished).
            if (spec.occludedByWall && !done && !foregroundChanged && !hasVisibleBgMainSurface()) {
                continue;
            }

            const r = clampByte(ch.curR);
            const g = clampByte(ch.curG);
            const b = clampByte(ch.curB);
            const aByte = spec.hasAlpha ? clampByte(ch.curA * 255) : 255;
            const key = packColorKey(r, g, b, aByte);

            if (done && ch.hasInline) {
                // Hand back cleanly to stylesheet `:root` / `html.dark` value once finished
                root.style.removeProperty(spec.name);
                ch.hasInline = false;
                ch.lastKey = key;
                if (!spec.occludedByWall) foregroundChanged = true;
            } else if (key !== ch.lastKey) {
                root.style.setProperty(spec.name, formatCssColor(r, g, b, aByte, spec.hasAlpha));
                ch.lastKey = key;
                ch.hasInline = true;
                if (!spec.occludedByWall) foregroundChanged = true;
            }
        }

        if (!anyStillActive) {
            this.finish(root);
        }
    }

    isActive(): boolean {
        return this.active;
    }

    dispose(): void {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        this.clearInline(root);
        root.classList.remove(SUNLIT_THEME_CLASS, SUNLIT_THEME_JS_CLASS, SUNLIT_THEME_ACTIVE_CLASS);
        root.style.removeProperty(SUNLIT_THEME_VAR);
        this.lastDurationStr = '';
        this.enabled = false;
        this.active = false;
    }

    private clearInline(root: HTMLElement): void {
        for (let i = 0; i < TOKEN_SPECS.length; i++) {
            const ch = this.channels[i];
            if (ch.hasInline) {
                root.style.removeProperty(TOKEN_SPECS[i].name);
                ch.hasInline = false;
                ch.lastKey = -1;
            }
        }
    }

    private finish(root: HTMLElement): void {
        this.clearInline(root);
        if (this.active || root.classList.contains(SUNLIT_THEME_ACTIVE_CLASS)) {
            root.classList.remove(SUNLIT_THEME_ACTIVE_CLASS);
            this.active = false;
        }
    }
}
