/**
 * Fast 1-channel separable box blur (3 passes approximate a Gaussian kernel).
 * Operates on caller-owned Float32Arrays to avoid per-frame allocations.
 *
 * Uses cache-friendly row-major vertical sweeps (with Float64 column accumulators matching
 * IEEE-754 double precision) and optional tight ROI propagation so empty regions of sparse
 * depth slices are skipped with bit-identical results.
 */

export type ScalarRect = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};

let colSumBuf = new Float64Array(0);
let zeroRowBuf = new Float32Array(0);
const fullRectScratch: ScalarRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

function ensureScratchRows(width: number): void {
    if (colSumBuf.length < width) {
        colSumBuf = new Float64Array(width);
    }
    if (zeroRowBuf.length < width) {
        zeroRowBuf = new Float32Array(width);
    }
}

function horizontalPassROI(
    src: Float32Array,
    dst: Float32Array,
    width: number,
    radius: number,
    frac: number,
    inX0: number,
    inX1: number,
    y0: number,
    y1: number,
    outX0: number,
    outX1: number
): void {
    const inv = 1 / (radius * 2 + 1 + frac * 2);
    const maxX = width - 1;
    const hasFrac = frac > 1e-4;
    const leftClamp = inX0 === 0;
    const rightClamp = inX1 === maxX;

    // Fast 3-tap kernel when radius === 0 and frac > 0 (common on near depth slice)
    if (radius === 0) {
        if (!hasFrac) return;
        const midStart = Math.max(outX0, inX0 + 1);
        const midEnd = Math.min(outX1, inX1 - 1);
        const hasMid = midStart <= midEnd;

        for (let y = y0; y <= y1; y++) {
            const row = y * width;
            const first = leftClamp ? src[row] : 0;
            const last = rightClamp ? src[row + maxX] : 0;

            if (hasMid) {
                for (let x = outX0; x < midStart; x++) {
                    const c = x < inX0 ? first : x > inX1 ? last : src[row + x];
                    const l = x - 1 < inX0 ? first : x - 1 > inX1 ? last : src[row + x - 1];
                    const r = x + 1 < inX0 ? first : x + 1 > inX1 ? last : src[row + x + 1];
                    dst[row + x] = (c + frac * (l + r)) * inv;
                }
                for (let x = midStart; x <= midEnd; x++) {
                    const idx = row + x;
                    dst[idx] = (src[idx] + frac * (src[idx - 1] + src[idx + 1])) * inv;
                }
                for (let x = midEnd + 1; x <= outX1; x++) {
                    const c = x < inX0 ? first : x > inX1 ? last : src[row + x];
                    const l = x - 1 < inX0 ? first : x - 1 > inX1 ? last : src[row + x - 1];
                    const r = x + 1 < inX0 ? first : x + 1 > inX1 ? last : src[row + x + 1];
                    dst[row + x] = (c + frac * (l + r)) * inv;
                }
            } else {
                for (let x = outX0; x <= outX1; x++) {
                    const c = x < inX0 ? first : x > inX1 ? last : src[row + x];
                    const l = x - 1 < inX0 ? first : x - 1 > inX1 ? last : src[row + x - 1];
                    const r = x + 1 < inX0 ? first : x + 1 > inX1 ? last : src[row + x + 1];
                    dst[row + x] = (c + frac * (l + r)) * inv;
                }
            }
        }
        return;
    }

    const rEff = radius + (hasFrac ? 1 : 0);
    const midStart = Math.max(outX0, inX0 + radius + 1);
    const midEnd = Math.min(outX1, inX1 - rEff);
    const hasMid = midStart <= midEnd;
    const warmStart = leftClamp ? 0 : inX0;
    const warmEnd = Math.min(radius - 1, inX1);
    const warmTail = radius - 1 > inX1 ? radius - 1 - inX1 : 0;

    if (hasFrac) {
        for (let y = y0; y <= y1; y++) {
            const row = y * width;
            const first = leftClamp ? src[row] : 0;
            const last = rightClamp ? src[row + maxX] : 0;

            let sum = 0;
            if (outX0 === 0) {
                if (leftClamp) sum = first * (radius + 1);
                for (let k = warmStart; k <= warmEnd; k++) {
                    sum += src[row + k];
                }
                if (rightClamp && warmTail > 0) sum += last * warmTail;
            }
            // Note: when outX0 > 0, outX0 = inX0 - rEff, so all taps <= outX0 + radius - 1 are < inX0 (strictly 0).

            if (hasMid) {
                for (let x = outX0; x < midStart; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    const rightX = addX + 1;
                    const rightVal = rightX < inX0 ? first : rightX > inX1 ? last : src[row + rightX];
                    dst[row + x] = (sum + frac * (subVal + rightVal)) * inv;
                }
                const offSub = row - radius - 1;
                const offAdd = row + radius;
                const offRight = row + radius + 1;
                for (let x = midStart; x <= midEnd; x++) {
                    const subVal = src[offSub + x];
                    sum += src[offAdd + x] - subVal;
                    dst[row + x] = (sum + frac * (subVal + src[offRight + x])) * inv;
                }
                for (let x = midEnd + 1; x <= outX1; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    const rightX = addX + 1;
                    const rightVal = rightX < inX0 ? first : rightX > inX1 ? last : src[row + rightX];
                    dst[row + x] = (sum + frac * (subVal + rightVal)) * inv;
                }
            } else {
                for (let x = outX0; x <= outX1; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    const rightX = addX + 1;
                    const rightVal = rightX < inX0 ? first : rightX > inX1 ? last : src[row + rightX];
                    dst[row + x] = (sum + frac * (subVal + rightVal)) * inv;
                }
            }
        }
    } else {
        for (let y = y0; y <= y1; y++) {
            const row = y * width;
            const first = leftClamp ? src[row] : 0;
            const last = rightClamp ? src[row + maxX] : 0;

            let sum = 0;
            if (outX0 === 0) {
                if (leftClamp) sum = first * (radius + 1);
                for (let k = warmStart; k <= warmEnd; k++) {
                    sum += src[row + k];
                }
                if (rightClamp && warmTail > 0) sum += last * warmTail;
            }

            if (hasMid) {
                for (let x = outX0; x < midStart; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    dst[row + x] = sum * inv;
                }
                const offSub = row - radius - 1;
                const offAdd = row + radius;
                for (let x = midStart; x <= midEnd; x++) {
                    sum += src[offAdd + x] - src[offSub + x];
                    dst[row + x] = sum * inv;
                }
                for (let x = midEnd + 1; x <= outX1; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    dst[row + x] = sum * inv;
                }
            } else {
                for (let x = outX0; x <= outX1; x++) {
                    const addX = x + radius;
                    const subX = x - radius - 1;
                    const subVal = subX < inX0 ? first : subX > inX1 ? last : src[row + subX];
                    const addVal = addX < inX0 ? first : addX > inX1 ? last : src[row + addX];
                    sum += addVal - subVal;
                    dst[row + x] = sum * inv;
                }
            }
        }
    }
}

function verticalPassROI(
    src: Float32Array,
    dst: Float32Array,
    width: number,
    height: number,
    radius: number,
    frac: number,
    x0: number,
    x1: number,
    inY0: number,
    inY1: number,
    outY0: number,
    outY1: number
): void {
    ensureScratchRows(width);
    const colSum = colSumBuf;
    const zeroRow = zeroRowBuf;
    const inv = 1 / (radius * 2 + 1 + frac * 2);
    const maxY = height - 1;
    const lastRowOff = maxY * width;
    const hasFrac = frac > 1e-4;
    const topClamp = inY0 === 0;
    const botClamp = inY1 === maxY;

    // Fast 3-row stencil when radius === 0 and frac > 0
    if (radius === 0) {
        if (!hasFrac) return;
        for (let y = outY0; y <= outY1; y++) {
            const pY = y - 1;
            const nY = y + 1;
            const pOff = pY < inY0 ? (topClamp ? 0 : -1) : pY > inY1 ? (botClamp ? lastRowOff : -1) : pY * width;
            const cOff = y < inY0 ? (topClamp ? 0 : -1) : y > inY1 ? (botClamp ? lastRowOff : -1) : y * width;
            const nOff = nY < inY0 ? (topClamp ? 0 : -1) : nY > inY1 ? (botClamp ? lastRowOff : -1) : nY * width;
            const dstOff = y * width;

            if (pOff >= 0 && cOff >= 0 && nOff >= 0) {
                for (let x = x0; x <= x1; x++) {
                    dst[dstOff + x] = (src[cOff + x] + frac * (src[pOff + x] + src[nOff + x])) * inv;
                }
            } else {
                const pArr = pOff >= 0 ? src : zeroRow;
                const pBase = pOff >= 0 ? pOff : 0;
                const cArr = cOff >= 0 ? src : zeroRow;
                const cBase = cOff >= 0 ? cOff : 0;
                const nArr = nOff >= 0 ? src : zeroRow;
                const nBase = nOff >= 0 ? nOff : 0;
                for (let x = x0; x <= x1; x++) {
                    dst[dstOff + x] = (cArr[cBase + x] + frac * (pArr[pBase + x] + nArr[nBase + x])) * inv;
                }
            }
        }
        return;
    }

    // Initialize sliding column sums before row `outY0`.
    // When outY0 > 0, outY0 = inY0 - rEff so every row <= outY0 + radius - 1 is < inY0 (strictly 0).
    if (outY0 > 0) {
        colSum.fill(0, x0, x1 + 1);
    } else {
        if (topClamp) {
            const mul = radius + 1;
            for (let x = x0; x <= x1; x++) {
                colSum[x] = src[x] * mul;
            }
        } else {
            colSum.fill(0, x0, x1 + 1);
        }
        const warmStart = topClamp ? 0 : inY0;
        const warmEnd = Math.min(radius - 1, inY1);
        for (let ky = warmStart; ky <= warmEnd; ky++) {
            const kOff = ky * width;
            for (let x = x0; x <= x1; x++) {
                colSum[x] += src[kOff + x];
            }
        }
        if (botClamp && radius - 1 > inY1) {
            const tail = radius - 1 - inY1;
            for (let x = x0; x <= x1; x++) {
                colSum[x] += src[lastRowOff + x] * tail;
            }
        }
    }

    if (hasFrac) {
        for (let y = outY0; y <= outY1; y++) {
            const subY = y - radius - 1;
            const addY = y + radius;
            const botY = addY + 1;
            const subOff =
                subY < inY0 ? (topClamp ? 0 : -1) : subY > inY1 ? (botClamp ? lastRowOff : -1) : subY * width;
            const addOff =
                addY < inY0 ? (topClamp ? 0 : -1) : addY > inY1 ? (botClamp ? lastRowOff : -1) : addY * width;
            const botOff =
                botY < inY0 ? (topClamp ? 0 : -1) : botY > inY1 ? (botClamp ? lastRowOff : -1) : botY * width;
            const dstOff = y * width;

            if (subOff >= 0 && addOff >= 0 && botOff >= 0) {
                for (let x = x0; x <= x1; x++) {
                    const sv = src[subOff + x];
                    const s = colSum[x] + src[addOff + x] - sv;
                    colSum[x] = s;
                    dst[dstOff + x] = (s + frac * (sv + src[botOff + x])) * inv;
                }
            } else {
                const sArr = subOff >= 0 ? src : zeroRow;
                const sBase = subOff >= 0 ? subOff : 0;
                const aArr = addOff >= 0 ? src : zeroRow;
                const aBase = addOff >= 0 ? addOff : 0;
                const bArr = botOff >= 0 ? src : zeroRow;
                const bBase = botOff >= 0 ? botOff : 0;
                for (let x = x0; x <= x1; x++) {
                    const sv = sArr[sBase + x];
                    const s = colSum[x] + aArr[aBase + x] - sv;
                    colSum[x] = s;
                    dst[dstOff + x] = (s + frac * (sv + bArr[bBase + x])) * inv;
                }
            }
        }
    } else {
        for (let y = outY0; y <= outY1; y++) {
            const subY = y - radius - 1;
            const addY = y + radius;
            const subOff =
                subY < inY0 ? (topClamp ? 0 : -1) : subY > inY1 ? (botClamp ? lastRowOff : -1) : subY * width;
            const addOff =
                addY < inY0 ? (topClamp ? 0 : -1) : addY > inY1 ? (botClamp ? lastRowOff : -1) : addY * width;
            const dstOff = y * width;

            if (subOff >= 0 && addOff >= 0) {
                for (let x = x0; x <= x1; x++) {
                    const s = colSum[x] + src[addOff + x] - src[subOff + x];
                    colSum[x] = s;
                    dst[dstOff + x] = s * inv;
                }
            } else {
                const sArr = subOff >= 0 ? src : zeroRow;
                const sBase = subOff >= 0 ? subOff : 0;
                const aArr = addOff >= 0 ? src : zeroRow;
                const aBase = addOff >= 0 ? addOff : 0;
                for (let x = x0; x <= x1; x++) {
                    const s = colSum[x] + aArr[aBase + x] - sArr[sBase + x];
                    colSum[x] = s;
                    dst[dstOff + x] = s * inv;
                }
            }
        }
    }
}

/**
 * Solve exact fractional extended box-filter radius (integer core `n` + symmetric edge weight `frac` in [0, 1))
 * whose per-pass variance equals `sigma² / passes`, eliminating discrete integer blur pops during animations.
 */
function fractionalBoxKernel(sigma: number, passes = 3): { radius: number; frac: number } {
    if (sigma <= 0.02) return { radius: 0, frac: 0 };
    const vTarget = (sigma * sigma) / Math.max(1, passes);
    const n = Math.max(0, Math.floor((Math.sqrt(1 + 12 * vTarget) - 1) * 0.5));
    const baseSum = (n * (n + 1) * (2 * n + 1)) / 3;
    const denom = 2 * ((n + 1) * (n + 1) - vTarget);
    const frac = denom > 1e-9 ? Math.max(0, Math.min(1, (vTarget * (2 * n + 1) - baseSum) / denom)) : 0;
    return { radius: n, frac };
}

/**
 * Compute 3 integer box radii whose iterated variance approximates Gaussian σ.
 * Based on Kovesi (2010) ideal box-filter width decomposition.
 */
export function gaussianBoxRadii(sigma: number, passes = 3): [number, number, number] {
    if (sigma <= 0.4) return [0, 0, 0];
    const wIdeal = Math.sqrt((12 * sigma * sigma) / passes + 1);
    let wl = Math.floor(wIdeal);
    if (wl % 2 === 0) wl = Math.max(1, wl - 1);
    const wu = wl + 2;
    const mIdeal = (12 * sigma * sigma - passes * wl * wl - 4 * passes * wl - 3 * passes) / (-4 * wl - 4);
    const m = Math.round(mIdeal);
    const r0 = Math.max(0, ((0 < m ? wl : wu) - 1) >> 1);
    const r1 = Math.max(0, ((1 < m ? wl : wu) - 1) >> 1);
    const r2 = Math.max(0, ((2 < m ? wl : wu) - 1) >> 1);
    return [r0, r1, r2];
}

/**
 * Apply the 3-pass fractional box blur assuming `src` is conceptually 0 outside `[inMinX..inMaxX, inMinY..inMaxY]`.
 * Only writes valid blurred pixels inside the resulting expanded rectangle `outRect`; values outside
 * `outRect` are mathematically zero and are left untouched in `dst` and `scratch`.
 */
export function blurScalarFieldROI(
    src: Float32Array,
    dst: Float32Array,
    scratch: Float32Array,
    width: number,
    height: number,
    sigma: number,
    inMinX: number,
    inMinY: number,
    inMaxX: number,
    inMaxY: number,
    outRect: ScalarRect
): void {
    const maxX = width - 1;
    const maxY = height - 1;
    if (width <= 0 || height <= 0 || inMinX > inMaxX || inMinY > inMaxY) {
        outRect.minX = 0;
        outRect.minY = 0;
        outRect.maxX = -1;
        outRect.maxY = -1;
        return;
    }

    let x0 = inMinX < 0 ? 0 : inMinX;
    let y0 = inMinY < 0 ? 0 : inMinY;
    let x1 = inMaxX > maxX ? maxX : inMaxX;
    let y1 = inMaxY > maxY ? maxY : inMaxY;

    const { radius, frac } = fractionalBoxKernel(sigma, 3);
    const hasFrac = frac > 1e-4;
    if (radius === 0 && !hasFrac) {
        if (src !== dst) {
            if (x0 === 0 && x1 === maxX && y0 === 0 && y1 === maxY) {
                dst.set(src);
            } else {
                for (let y = y0; y <= y1; y++) {
                    const row = y * width;
                    dst.set(src.subarray(row + x0, row + x1 + 1), row + x0);
                }
            }
        }
        outRect.minX = x0;
        outRect.minY = y0;
        outRect.maxX = x1;
        outRect.maxY = y1;
        return;
    }

    const rEff = radius + (hasFrac ? 1 : 0);
    let currentSrc = src;
    for (let i = 0; i < 3; i++) {
        const hx0 = x0 - rEff > 0 ? x0 - rEff : 0;
        const hx1 = x1 + rEff < maxX ? x1 + rEff : maxX;
        horizontalPassROI(currentSrc, scratch, width, radius, frac, x0, x1, y0, y1, hx0, hx1);

        const vy0 = y0 - rEff > 0 ? y0 - rEff : 0;
        const vy1 = y1 + rEff < maxY ? y1 + rEff : maxY;
        verticalPassROI(scratch, dst, width, height, radius, frac, hx0, hx1, y0, y1, vy0, vy1);

        x0 = hx0;
        x1 = hx1;
        y0 = vy0;
        y1 = vy1;
        currentSrc = dst;
    }

    outRect.minX = x0;
    outRect.minY = y0;
    outRect.maxX = x1;
    outRect.maxY = y1;
}

/**
 * Apply a continuously varying approximate Gaussian blur (3-pass extended fractional box filter)
 * of standard deviation `sigma` (px) from `src` into `dst`, using `scratch` as a temporary buffer.
 * Zero discrete integer radius jumps as `sigma` animates; `src` is never mutated when `src !== dst`.
 */
export function blurScalarField(
    src: Float32Array,
    dst: Float32Array,
    scratch: Float32Array,
    width: number,
    height: number,
    sigma: number
): void {
    if (width <= 0 || height <= 0) return;
    blurScalarFieldROI(src, dst, scratch, width, height, sigma, 0, 0, width - 1, height - 1, fullRectScratch);
}
