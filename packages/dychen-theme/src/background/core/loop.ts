let cachedMatchMedia: typeof matchMedia | undefined;
let cachedReducedMotionQuery: MediaQueryList | null = null;

export function prefersReducedMotion(): boolean {
    if (typeof matchMedia !== 'function') return false;
    if (cachedMatchMedia !== matchMedia || !cachedReducedMotionQuery) {
        cachedMatchMedia = matchMedia;
        cachedReducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    }
    return cachedReducedMotionQuery.matches;
}

export function scaleSimulationDt(dt: number, timeScale = 1): number {
    return dt * timeScale;
}

export function rand(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

export function particleRgba(rgb: string, alpha: number): string {
    return `rgba(${rgb}, ${alpha})`;
}

export function resolveCanvasCssSize(
    canvas: {
        getBoundingClientRect?: () => { width: number; height: number };
        clientWidth?: number;
        clientHeight?: number;
    },
    fallback: { innerWidth: number; innerHeight: number } = window
): { width: number; height: number } {
    const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    const rawW = rect && rect.width > 0 ? rect.width : (canvas.clientWidth ?? 0);
    const rawH = rect && rect.height > 0 ? rect.height : (canvas.clientHeight ?? 0);
    const width = rawW > 0 ? Math.round(rawW) : fallback.innerWidth;
    const height = rawH > 0 ? Math.round(rawH) : fallback.innerHeight;
    return { width, height };
}

export function createLoop(
    canvas: HTMLCanvasElement,
    tick: (dt: number, width: number, height: number) => void,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
): () => void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};

    let width = 0;
    let height = 0;
    let dpr = 0;
    let frame = 0;
    let last = performance.now();
    let running = true;

    const resize = () => {
        const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
        const next = resolveCanvasCssSize(canvas, window);
        const pixelW = Math.floor(next.width * nextDpr);
        const pixelH = Math.floor(next.height * nextDpr);
        if (
            next.width === width &&
            next.height === height &&
            nextDpr === dpr &&
            canvas.width === pixelW &&
            canvas.height === pixelH
        ) {
            return;
        }
        width = next.width;
        height = next.height;
        dpr = nextDpr;
        canvas.width = pixelW;
        canvas.height = pixelH;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const onVisibility = () => {
        if (!document.hidden) last = performance.now();
    };

    resize();
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);

    const loop = (now: number) => {
        if (!running) return;
        frame = requestAnimationFrame(loop);
        if (document.hidden) return;
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        tick(dt, width, height);
        draw(ctx, width, height);
    };

    frame = requestAnimationFrame(loop);

    return () => {
        running = false;
        cancelAnimationFrame(frame);
        resizeObserver?.disconnect();
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibility);
    };
}
