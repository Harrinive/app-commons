/** Deterministic seeded PRNG helpers (Mulberry32). */

export type Rng = () => number;

export function createSeededRng(seed: number): Rng {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function randRange(rng: Rng, min: number, max: number): number {
    return min + rng() * (max - min);
}

export function randInt(rng: Rng, min: number, maxInclusive: number): number {
    return min + Math.floor(rng() * (maxInclusive - min + 1));
}

export function generateRandomSeed(): number {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return (buf[0] % 899999) + 100000;
    }
    return Math.floor(100000 + Math.random() * 899999);
}

export function parseSeedParam(raw: string | null): number | null {
    if (!raw) return null;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n >>> 0;
}
