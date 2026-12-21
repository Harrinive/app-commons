export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type ThemeLocale = 'en' | 'zh';

export type ThemeToggleLabels = {
    ariaLabel: string;
    title: string;
};

export const THEME_STORAGE_KEY = 'theme';

const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

declare global {
    interface Window {
        __dychenThemeToggleInit?: boolean;
    }
}

export function normalizeThemeMode(raw: string | null | undefined): ThemeMode {
    return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function nextThemeMode(current: ThemeMode): ThemeMode {
    const idx = THEME_MODES.indexOf(current);
    return THEME_MODES[(idx + 1) % THEME_MODES.length];
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
    if (mode === 'system') return prefersDark ? 'dark' : 'light';
    return mode;
}

export function describeThemeToggle(
    mode: ThemeMode,
    resolved: ResolvedTheme,
    locale: ThemeLocale = 'en'
): ThemeToggleLabels {
    if (locale === 'zh') {
        const resolvedZh = resolved === 'dark' ? '深色' : '浅色';
        if (mode === 'system') {
            return {
                ariaLabel: `主题：跟随系统（当前${resolvedZh}）。切换到浅色模式`,
                title: `主题：跟随系统（${resolvedZh}）`
            };
        }
        if (mode === 'light') {
            return {
                ariaLabel: '主题：浅色。切换到深色模式',
                title: '主题：浅色'
            };
        }
        return {
            ariaLabel: '主题：深色。切换到跟随系统',
            title: '主题：深色'
        };
    }

    if (mode === 'system') {
        return {
            ariaLabel: `Theme: system (currently ${resolved}). Switch to light mode`,
            title: `Theme: System (${resolved})`
        };
    }
    if (mode === 'light') {
        return {
            ariaLabel: 'Theme: light. Switch to dark mode',
            title: 'Theme: Light'
        };
    }
    return {
        ariaLabel: 'Theme: dark. Switch to system theme',
        title: 'Theme: Dark'
    };
}

export function initThemeToggle(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.__dychenThemeToggleInit) return;
    window.__dychenThemeToggleInit = true;

    const root = document.documentElement;
    const mediaQuery =
        typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function getButtons(): HTMLElement[] {
        return Array.from(document.querySelectorAll<HTMLElement>('[data-theme-toggle], #theme-toggle'));
    }

    function getButtonLocale(button: HTMLElement): ThemeLocale {
        return button.getAttribute('data-theme-locale') === 'zh' ? 'zh' : 'en';
    }

    function getStoredMode(): ThemeMode {
        try {
            return normalizeThemeMode(localStorage.getItem(THEME_STORAGE_KEY));
        } catch {
            return 'system';
        }
    }

    function storeMode(mode: ThemeMode): void {
        try {
            if (mode === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
            else localStorage.setItem(THEME_STORAGE_KEY, mode);
        } catch {}
    }

    function prefersDark(): boolean {
        return Boolean(mediaQuery && mediaQuery.matches);
    }

    function updateThemeButtons(mode: ThemeMode): void {
        const resolved = resolveTheme(mode, prefersDark());
        for (const button of getButtons()) {
            const labels = describeThemeToggle(mode, resolved, getButtonLocale(button));
            button.setAttribute('aria-label', labels.ariaLabel);
            button.setAttribute('title', labels.title);
            button.setAttribute('data-theme-mode', mode);
        }
    }

    function applyMode(mode: ThemeMode, options?: { forceEvent?: boolean }): void {
        const forceEvent = Boolean(options?.forceEvent);
        const wasDark = root.classList.contains('dark');
        const isDark = resolveTheme(mode, prefersDark()) === 'dark';
        root.dataset.themeMode = mode;
        root.classList.toggle('dark', isDark);
        updateThemeButtons(mode);
        if (forceEvent || wasDark !== isDark) {
            document.dispatchEvent(new CustomEvent('theme-changed'));
        }
    }

    function setupThemeToggles(): void {
        const mode = getStoredMode();
        root.dataset.themeMode = mode;
        for (const button of getButtons()) {
            button.onclick = () => {
                const next = nextThemeMode(getStoredMode());
                storeMode(next);
                applyMode(next);
            };
        }
        updateThemeButtons(mode);
    }

    if (mediaQuery) {
        const onSystemChange = () => {
            if (getStoredMode() === 'system') {
                applyMode('system');
            }
        };
        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', onSystemChange);
        } else if (typeof mediaQuery.addListener === 'function') {
            mediaQuery.addListener(onSystemChange);
        }
    }

    applyMode(getStoredMode(), { forceEvent: true });
    setupThemeToggles();

    document.addEventListener('astro:page-load', setupThemeToggles);
    document.addEventListener('astro:after-swap', () => {
        applyMode(getStoredMode());
        setupThemeToggles();
    });
}
