import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { emitThemeFavicons, resolveThemeFaviconAsset } from '../src/integration';
import {
    describeThemeToggle,
    nextThemeMode,
    normalizeThemeMode,
    resolveTheme
} from '../src/runtime/theme-toggle';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_CSS_PATH = path.join(PACKAGE_ROOT, 'src', 'styles', 'base.css');
const ASSETS_DIR = path.join(PACKAGE_ROOT, 'assets');

describe('theme-toggle state helpers', () => {
    it('normalizes stored theme values to system, light, or dark', () => {
        expect(normalizeThemeMode('light')).toBe('light');
        expect(normalizeThemeMode('dark')).toBe('dark');
        expect(normalizeThemeMode('system')).toBe('system');
        expect(normalizeThemeMode(null)).toBe('system');
        expect(normalizeThemeMode(undefined)).toBe('system');
        expect(normalizeThemeMode('sepia')).toBe('system');
    });

    it('cycles modes in system -> light -> dark -> system order', () => {
        expect(nextThemeMode('system')).toBe('light');
        expect(nextThemeMode('light')).toBe('dark');
        expect(nextThemeMode('dark')).toBe('system');
    });

    it('resolves explicit modes directly and delegates system mode to prefersDark', () => {
        expect(resolveTheme('light', true)).toBe('light');
        expect(resolveTheme('light', false)).toBe('light');
        expect(resolveTheme('dark', true)).toBe('dark');
        expect(resolveTheme('dark', false)).toBe('dark');
        expect(resolveTheme('system', true)).toBe('dark');
        expect(resolveTheme('system', false)).toBe('light');
    });

    it('returns English and Chinese aria-label and title text for every mode', () => {
        expect(describeThemeToggle('system', 'light', 'en')).toEqual({
            ariaLabel: 'Theme: system (currently light). Switch to light mode',
            title: 'Theme: System (light)'
        });
        expect(describeThemeToggle('system', 'dark', 'en')).toEqual({
            ariaLabel: 'Theme: system (currently dark). Switch to light mode',
            title: 'Theme: System (dark)'
        });
        expect(describeThemeToggle('light', 'light', 'en')).toEqual({
            ariaLabel: 'Theme: light. Switch to dark mode',
            title: 'Theme: Light'
        });
        expect(describeThemeToggle('dark', 'dark', 'en')).toEqual({
            ariaLabel: 'Theme: dark. Switch to system theme',
            title: 'Theme: Dark'
        });

        expect(describeThemeToggle('system', 'light', 'zh')).toEqual({
            ariaLabel: '主题：跟随系统（当前浅色）。切换到浅色模式',
            title: '主题：跟随系统（浅色）'
        });
        expect(describeThemeToggle('system', 'dark', 'zh')).toEqual({
            ariaLabel: '主题：跟随系统（当前深色）。切换到浅色模式',
            title: '主题：跟随系统（深色）'
        });
        expect(describeThemeToggle('light', 'light', 'zh')).toEqual({
            ariaLabel: '主题：浅色。切换到深色模式',
            title: '主题：浅色'
        });
        expect(describeThemeToggle('dark', 'dark', 'zh')).toEqual({
            ariaLabel: '主题：深色。切换到跟随系统',
            title: '主题：深色'
        });
    });
});

describe('favicon integration helpers', () => {
    it('resolves supported favicon paths and strips query strings', () => {
        const ico = resolveThemeFaviconAsset('/favicon.ico');
        expect(ico).not.toBeNull();
        expect(ico?.filename).toBe('favicon.ico');
        expect(ico?.contentType).toBe('image/x-icon');
        expect(ico?.filePath).toBe(path.join(ASSETS_DIR, 'favicon.ico'));

        const icoWithQuery = resolveThemeFaviconAsset('/favicon.ico?v=2');
        expect(icoWithQuery?.filename).toBe('favicon.ico');

        expect(resolveThemeFaviconAsset('/site-icon.png')?.contentType).toBe('image/png');
        expect(resolveThemeFaviconAsset('/apple-touch-icon.png')?.contentType).toBe('image/png');
        expect(resolveThemeFaviconAsset('/icon-source.png')).toBeNull();
        expect(resolveThemeFaviconAsset('/robots.txt')).toBeNull();
    });

    it('emits all three favicons into an empty output dir and preserves existing custom files', () => {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dychen-theme-favicons-'));
        try {
            const emitted = emitThemeFavicons(tempDir);
            expect(emitted).toEqual(['favicon.ico', 'site-icon.png', 'apple-touch-icon.png']);

            for (const name of ['favicon.ico', 'site-icon.png', 'apple-touch-icon.png'] as const) {
                const emittedBuf = fs.readFileSync(path.join(tempDir, name));
                const sourceBuf = fs.readFileSync(path.join(ASSETS_DIR, name));
                expect(emittedBuf.length).toBeGreaterThan(0);
                expect(emittedBuf.equals(sourceBuf)).toBe(true);
            }

            const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dychen-theme-custom-'));
            try {
                const customPayload = Buffer.from('custom-favicon-bytes');
                fs.writeFileSync(path.join(customDir, 'favicon.ico'), customPayload);

                const secondEmit = emitThemeFavicons(customDir);
                expect(secondEmit).toEqual(['site-icon.png', 'apple-touch-icon.png']);
                expect(fs.readFileSync(path.join(customDir, 'favicon.ico')).equals(customPayload)).toBe(true);
                expect(fs.statSync(path.join(customDir, 'site-icon.png')).size).toBeGreaterThan(0);
                expect(fs.statSync(path.join(customDir, 'apple-touch-icon.png')).size).toBeGreaterThan(0);
            } finally {
                fs.rmSync(customDir, { recursive: true, force: true });
            }
        } finally {
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    });
});

describe('base.css Teahouse tokens and utilities', () => {
    const css = fs.readFileSync(BASE_CSS_PATH, 'utf8');

    it('imports self-hosted Fontsource fonts, Tailwind v4, and component scan directive', () => {
        expect(css).toContain("@import '@fontsource-variable/inter' layer(base);");
        expect(css).toContain("@import '@fontsource/alegreya/400.css' layer(base);");
        expect(css).toContain("@import '@fontsource/alegreya/400-italic.css' layer(base);");
        expect(css).toContain("@import '@fontsource/alegreya/700.css' layer(base);");
        expect(css).toContain("@import '@fontsource/noto-serif-sc/chinese-simplified-400.css' layer(base);");
        expect(css).toContain("@import 'tailwindcss';\n@source \"../components\";");
    });

    it('declares all 7 animated @property theme tokens', () => {
        for (const prop of [
            '--bg-main',
            '--bg-muted',
            '--text-main',
            '--text-accent',
            '--border-main',
            '--link-underline-color',
            '--link-underline-color-hover'
        ]) {
            expect(css).toContain(`@property ${prop}`);
        }
    });

    it('maintains exact light and dark Teahouse palette, primary, status, and surface tokens', () => {
        for (const token of [
            '--text-main: #2c2419;',
            '--text-accent: #8a8075;',
            '--bg-main: #f7f3ee;',
            '--bg-muted: #efe9e0;',
            '--border-main: #d4c8b8;',
            '--color-primary: #2c2419;',
            '--color-primary-hover: #473b2c;',
            '--color-primary-text: #f7f3ee;',
            '--surface-panel: color-mix(in srgb, var(--bg-main) 82%, transparent);',
            '--surface-panel-muted: color-mix(in srgb, var(--bg-muted) 78%, transparent);',
            '--space-field-gap: 0.35rem;',
            '--space-form-gap: 0.85rem;',
            '--space-control-gap: 0.75rem;',
            '--space-panel-pad: 1.35rem;',
            '--space-panel-gap: 1.1rem;',
            '--status-new-bg: #dde8e3;',
            '--status-new-border: #a6c3ba;',
            '--status-new-text: #2c5a51;',
            '--status-revised-bg: #f2e6d0;',
            '--status-revised-border: #d7bd8d;',
            '--status-revised-text: #7a5620;',
            '--status-danger-bg: #f6e2de;',
            '--status-danger-border: #d5a399;',
            '--status-danger-text: #8f3829;',
            '--text-main: #ebe4d8;',
            '--text-accent: #9a9085;',
            '--bg-main: #1c1814;',
            '--bg-muted: #262019;',
            '--border-main: #4a4238;',
            '--color-primary: #ebe4d8;',
            '--color-primary-hover: #d8cfc0;',
            '--color-primary-text: #1c1814;',
            '--status-new-bg: #21302c;',
            '--status-new-border: #3d5a51;',
            '--status-new-text: #93bdb1;',
            '--status-revised-bg: #322819;',
            '--status-revised-border: #5b4a2d;',
            '--status-revised-text: #cdaa6f;',
            '--status-danger-bg: #35211e;',
            '--status-danger-border: #6a3c34;',
            '--status-danger-text: #e19a8d;'
        ]) {
            expect(css).toContain(token);
        }
    });

    it('provides shared utilities and theme-toggle SVG rules without dychen-net-only rules', () => {
        for (const selector of [
            '.page-title',
            '.heading-2',
            '.heading-3',
            '.section-heading',
            '.text-body-secondary',
            '.text-meta',
            '.site-link',
            '.site-link-hover',
            '.site-link-active',
            '.status-badge',
            '.status-badge--new',
            '.status-badge--revised',
            '.status-badge--muted',
            '.status-badge--danger',
            '.dy-form-stack',
            '.dy-field',
            '[data-theme-toggle]',
            '#theme-toggle'
        ]) {
            expect(css).toContain(selector);
        }

        for (const excluded of [
            '@tailwindcss/typography',
            '.prose-content',
            '.gallery-layout',
            '.cv-page',
            '.month-calendar',
            '.scroll-reveal'
        ]) {
            expect(css).not.toContain(excluded);
        }
    });
});
