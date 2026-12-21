declare global {
    interface Window {
        __dychenScrollShellInit?: boolean;
    }
}

type AstroBeforePreparationEvent = Event & {
    navigationType?: string;
};

type SavedReloadScroll = {
    url?: unknown;
    top?: unknown;
};

const RELOAD_STORAGE_KEY = 'dychen:scroll-shell:reload';

export function initScrollShell(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.__dychenScrollShellInit) return;
    window.__dychenScrollShellInit = true;

    const savedByHistoryKey = new Map<string, number>();
    let activeHistoryKey = currentHistoryKey();
    let pendingNavType: string | null = null;
    let boundEl: HTMLElement | null = null;

    function getScrollEl(): HTMLElement | null {
        return document.getElementById('page-scroll');
    }

    function isScrollShellActive(el: HTMLElement | null): el is HTMLElement {
        if (!el) return false;
        const overflowY = getComputedStyle(el).overflowY;
        return overflowY === 'auto' || overflowY === 'scroll';
    }

    function currentHistoryKey(): string {
        const state = history.state as { index?: unknown } | null;
        const idx = state && typeof state.index === 'number' ? state.index : 0;
        return String(idx);
    }

    function recordScrollPosition(): void {
        const el = getScrollEl();
        if (!isScrollShellActive(el)) return;
        savedByHistoryKey.set(activeHistoryKey, el.scrollTop);
    }

    function focusScrollShell(): void {
        const el = getScrollEl();
        if (!isScrollShellActive(el)) return;
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement) {
            el.focus({ preventScroll: true });
        }
    }

    function scrollToHash(el: HTMLElement): boolean {
        if (!location.hash || location.hash.length <= 1) return false;
        let id: string;
        try {
            id = decodeURIComponent(location.hash.slice(1));
        } catch {
            id = location.hash.slice(1);
        }
        const target = document.getElementById(id);
        if (!target || !el.contains(target)) return false;
        target.scrollIntoView();
        return true;
    }

    function bindScrollEl(): HTMLElement | null {
        const el = getScrollEl();
        if (boundEl === el) return el;
        if (boundEl) boundEl.removeEventListener('scroll', recordScrollPosition);
        boundEl = el;
        if (boundEl) boundEl.addEventListener('scroll', recordScrollPosition, { passive: true });
        return el;
    }

    function restoreOnInitialLoad(): void {
        const el = bindScrollEl();
        if (!isScrollShellActive(el)) return;

        let isReload = false;
        try {
            const entries =
                typeof performance.getEntriesByType === 'function'
                    ? performance.getEntriesByType('navigation')
                    : [];
            const nav = entries[0] as PerformanceNavigationTiming | undefined;
            isReload = Boolean(nav && nav.type === 'reload');
        } catch {}

        if (isReload) {
            try {
                const raw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
                if (raw) {
                    sessionStorage.removeItem(RELOAD_STORAGE_KEY);
                    const parsed = JSON.parse(raw) as SavedReloadScroll;
                    if (
                        parsed &&
                        parsed.url === location.pathname + location.search &&
                        typeof parsed.top === 'number'
                    ) {
                        el.scrollTop = parsed.top;
                        savedByHistoryKey.set(activeHistoryKey, parsed.top);
                        focusScrollShell();
                        return;
                    }
                }
            } catch {}
        }

        scrollToHash(el);
        focusScrollShell();
    }

    function onKeyDown(event: KeyboardEvent): void {
        if (event.defaultPrevented || event.ctrlKey || event.altKey) return;
        if (event.shiftKey && event.key !== ' ') return;
        const el = getScrollEl();
        if (!isScrollShellActive(el)) return;

        const active = document.activeElement;
        if (active && active !== document.body && active !== document.documentElement) return;

        let targetTop: number | undefined;
        let deltaY: number | undefined;
        if (event.key === 'ArrowDown') {
            if (event.metaKey) targetTop = el.scrollHeight;
            else deltaY = 40;
        } else if (event.key === 'ArrowUp') {
            if (event.metaKey) targetTop = 0;
            else deltaY = -40;
        } else if (!event.metaKey && event.key === 'PageDown') {
            deltaY = Math.round(el.clientHeight * 0.9);
        } else if (!event.metaKey && event.key === 'PageUp') {
            deltaY = -Math.round(el.clientHeight * 0.9);
        } else if (!event.metaKey && event.key === ' ') {
            const step = Math.round(el.clientHeight * 0.9);
            deltaY = event.shiftKey ? -step : step;
        } else if (!event.metaKey && event.key === 'Home') {
            targetTop = 0;
        } else if (!event.metaKey && event.key === 'End') {
            targetTop = el.scrollHeight;
        } else {
            return;
        }

        event.preventDefault();
        if (typeof targetTop === 'number') el.scrollTop = targetTop;
        else if (typeof deltaY === 'number') el.scrollBy({ top: deltaY, behavior: 'auto' });
        el.focus({ preventScroll: true });
    }

    document.addEventListener('keydown', onKeyDown);

    document.addEventListener('astro:before-preparation', (event: Event) => {
        recordScrollPosition();
        const prepEvent = event as AstroBeforePreparationEvent;
        pendingNavType = prepEvent.navigationType ?? null;
    });

    document.addEventListener('astro:before-swap', recordScrollPosition);

    document.addEventListener('astro:after-swap', () => {
        const navType = pendingNavType;
        pendingNavType = null;
        activeHistoryKey = currentHistoryKey();

        const el = bindScrollEl();
        if (!isScrollShellActive(el)) return;

        if (navType === 'traverse') {
            const savedTop = savedByHistoryKey.get(activeHistoryKey);
            if (typeof savedTop === 'number') el.scrollTop = savedTop;
        } else if (!scrollToHash(el)) {
            el.scrollTop = 0;
        }
        focusScrollShell();
    });

    document.addEventListener('astro:page-load', () => {
        bindScrollEl();
        focusScrollShell();
    });

    window.addEventListener('pagehide', () => {
        const el = getScrollEl();
        if (!isScrollShellActive(el)) return;
        try {
            sessionStorage.setItem(
                RELOAD_STORAGE_KEY,
                JSON.stringify({ url: location.pathname + location.search, top: el.scrollTop })
            );
        } catch {}
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', restoreOnInitialLoad, { once: true });
    } else {
        restoreOnInitialLoad();
    }
}
