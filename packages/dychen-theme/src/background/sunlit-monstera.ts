import type { AnimationOptions } from './core/types';
import { sunlitMonstera } from './sunlight/variants';

let activeCanvas: HTMLCanvasElement | null = null;
let activeStop: (() => void) | null = null;

export function ensureMonsteraBackground(canvas: HTMLCanvasElement, options?: AnimationOptions): void {
    if (activeStop && activeCanvas === canvas) return;
    stopMonsteraBackground();

    const startOptions: AnimationOptions = {
        tuning: { ...sunlitMonstera.defaults },
        timeScale: 1,
        ...sunlitMonstera.productionOptions?.(),
        ...options
    };

    activeCanvas = canvas;
    activeStop = sunlitMonstera.start(canvas, startOptions);
}

export function stopMonsteraBackground(): void {
    activeStop?.();
    activeStop = null;
    activeCanvas = null;
}
