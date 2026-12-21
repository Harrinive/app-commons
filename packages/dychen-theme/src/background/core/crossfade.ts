import { prefersReducedMotion } from './loop';
import { TRANSITION_MS } from './transition';

export function easeOutCubic(t: number): number {
    return 1 - (1 - t) ** 3;
}

export type CrossfadeHandle = { cancel: () => void };

export function runCrossfade(options: {
    duration?: number;
    onFrame: (t: number) => void;
    onComplete: () => void;
}): CrossfadeHandle {
    if (prefersReducedMotion()) {
        options.onFrame(1);
        options.onComplete();
        return { cancel: () => {} };
    }

    const duration = options.duration ?? TRANSITION_MS;
    let cancelled = false;
    let frame = 0;
    const start = performance.now();

    const tick = (now: number) => {
        if (cancelled) return;
        const raw = Math.min(1, (now - start) / duration);
        options.onFrame(easeOutCubic(raw));
        if (raw >= 1) {
            options.onComplete();
            return;
        }
        frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return {
        cancel: () => {
            cancelled = true;
            cancelAnimationFrame(frame);
        }
    };
}
