/**
 * Soft projected architectural window apertures & mullion frames.
 * Splits output into two separate physical masks:
 *   1. `outerCtx`: the sunlit glass trapezoid opening (1 = inside window frame, 0 = indoor wall).
 *   2. `barsCtx`: slender wooden sash/mullion bars inside the opening (1 = wood bar blocking light).
 * Separating these ensures mullion bars combine via optical occlusion union with plant leaves
 * (so a wooden bar crossing a leaf never washes the leaf shadow lighter!).
 */

export type WindowStyle = 'open' | 'casement' | 'shoji' | 'tall-pane';

/**
 * Analytically fill `target` with the exact `'open'` window trapezoid + linear gradient alpha mask,
 * avoiding Canvas 2D rasterization and a per-frame `getImageData` allocation during transitions.
 * Returns the tight `minX` column; columns `< minX` are left untouched (treated as 0 by ROI blur).
 */
export function fillOpenWindowAlpha(
    target: Float32Array,
    bw: number,
    bh: number,
    shiftX: number,
    slantOffset: number,
    isNarrow: boolean
): number {
    const sx = shiftX * bw;
    const leftTop = (isNarrow ? 0.26 : 0.47) * bw + sx;
    const leftBot = (isNarrow ? 0.04 : 0.24) * bw + sx - slantOffset * bw * 0.16;
    const leftBotEdge = Math.max(0, leftBot - bw * 0.18);

    const gx0 = leftBot;
    const gy0 = bh * 0.9;
    const gx1 = bw * 0.98;
    const gy1 = bh * 0.12;
    const gdx = gx1 - gx0;
    const gdy = gy1 - gy0;
    const invLenSq = 1 / Math.max(1e-6, gdx * gdx + gdy * gdy);
    const dtdx = gdx * invLenSq;
    const monoInc = dtdx > 0;

    const minX = Math.max(0, Math.min(bw - 1, Math.floor(Math.min(leftTop, leftBotEdge)) - 1));
    const edgeSlope = (leftBotEdge - leftTop) / Math.max(1, bh);
    // Match exact 8-bit CSS stop alpha quantization of rgba(255,255,255, 0.22 | 0.88) in drawWindowLayers
    const stop1 = 56 / 255;
    const stop2 = 224 / 255;
    const s0 = stop1 / 0.28;
    const s1 = (stop2 - stop1) / (0.68 - 0.28);
    const s2 = (1 - stop2) / (1 - 0.68);
    const inv255 = 1 / 255;

    for (let y = 0; y < bh; y++) {
        const yc = y + 0.5;
        const edgeX = leftTop + edgeSlope * yc;
        const row = y * bw;
        const edgeCol = Math.floor(edgeX);
        const zeroEnd = edgeCol < minX ? minX : edgeCol > bw ? bw : edgeCol;

        if (zeroEnd > minX) {
            target.fill(0, row + minX, row + zeroEnd);
        }

        let x = zeroEnd;
        let t = ((x + 0.5 - gx0) * gdx + (yc - gy0) * gdy) * invLenSq;

        if (x < bw && x === edgeCol) {
            const cov = x + 1 - edgeX;
            if (cov > 0 && t > 0) {
                const a =
                    t >= 1
                        ? 1
                        : t <= 0.28
                          ? t * s0
                          : t <= 0.68
                            ? stop1 + (t - 0.28) * s1
                            : stop2 + (t - 0.68) * s2;
                target[row + x] = ((a * cov * 255 + 0.5) | 0) * inv255;
            } else {
                target[row + x] = 0;
            }
            x++;
            t += dtdx;
        }

        for (; x < bw; x++, t += dtdx) {
            if (t <= 0) {
                target[row + x] = 0;
            } else if (t >= 1) {
                if (monoInc) {
                    target.fill(1, row + x, row + bw);
                    break;
                }
                target[row + x] = 1;
            } else {
                const a =
                    t <= 0.28
                        ? t * s0
                        : t <= 0.68
                          ? stop1 + (t - 0.28) * s1
                          : stop2 + (t - 0.68) * s2;
                target[row + x] = ((a * 255 + 0.5) | 0) * inv255;
            }
        }
    }

    return minX;
}

export function drawWindowLayers(
    outerCtx: CanvasRenderingContext2D,
    barsCtx: CanvasRenderingContext2D,
    bw: number,
    bh: number,
    style: WindowStyle,
    shiftX: number,
    shiftY: number,
    slantOffset: number,
    isNarrow: boolean
): boolean {
    outerCtx.setTransform(1, 0, 0, 1, 0, 0);
    outerCtx.clearRect(0, 0, bw, bh);

    const sx = shiftX * bw;
    const sy = shiftY * bh;

    if (style === 'open') {
        // Broad diagonal open-wall light spill across the right half (no wooden bars)
        const leftTop = (isNarrow ? 0.26 : 0.47) * bw + sx;
        const leftBot = (isNarrow ? 0.04 : 0.24) * bw + sx - slantOffset * bw * 0.16;
        const grad = outerCtx.createLinearGradient(leftBot, bh * 0.9, bw * 0.98, bh * 0.12);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.28, 'rgba(255,255,255,0.22)');
        grad.addColorStop(0.68, 'rgba(255,255,255,0.88)');
        grad.addColorStop(1, 'rgba(255,255,255,1)');
        outerCtx.fillStyle = grad;
        outerCtx.beginPath();
        outerCtx.moveTo(leftTop, 0);
        outerCtx.lineTo(bw, 0);
        outerCtx.lineTo(bw, bh);
        outerCtx.lineTo(Math.max(0, leftBot - bw * 0.18), bh);
        outerCtx.closePath();
        outerCtx.fill();
        return false;
    }

    barsCtx.setTransform(1, 0, 0, 1, 0, 0);
    barsCtx.clearRect(0, 0, bw, bh);

    // Projected sunlit parallelogram / perspective trapezoid anchored on the right side
    const leftTopX = (isNarrow ? 0.34 : 0.58) * bw + sx;
    const leftBotX = (isNarrow ? 0.14 : 0.4) * bw + sx - slantOffset * bw * 0.18;
    const topLeftY = (style === 'tall-pane' ? 0.05 : 0.08) * bh + sy;
    const topRightY = -0.06 * bh + sy;
    const botLeftY = (style === 'tall-pane' ? 0.98 : 0.94) * bh + sy;
    const botRightY = 0.87 * bh + sy;
    const rightX = bw * 1.06;

    // 1. Outer lit glass pane
    outerCtx.fillStyle = '#fff';
    outerCtx.beginPath();
    outerCtx.moveTo(leftTopX, topLeftY);
    outerCtx.lineTo(rightX, topRightY);
    outerCtx.lineTo(rightX, botRightY);
    outerCtx.lineTo(leftBotX, botLeftY);
    outerCtx.closePath();
    outerCtx.fill();

    // 2. Slender interior wooden sash / mullion bars
    const lerpPt = (u: number, v: number): [number, number] => {
        const tx = leftTopX + (rightX - leftTopX) * u;
        const ty = topLeftY + (topRightY - topLeftY) * u;
        const bx = leftBotX + (rightX - leftBotX) * u;
        const by = botLeftY + (botRightY - botLeftY) * u;
        return [tx + (bx - tx) * v, ty + (by - ty) * v];
    };

    barsCtx.strokeStyle = '#000';
    barsCtx.lineCap = 'butt';

    const drawBar = (u0: number, v0: number, u1: number, v1: number, thicknessPx: number, alpha = 1) => {
        const [x0, y0] = lerpPt(u0, v0);
        const [x1, y1] = lerpPt(u1, v1);
        barsCtx.globalAlpha = alpha;
        barsCtx.lineWidth = Math.max(1.5, thicknessPx);
        barsCtx.beginPath();
        barsCtx.moveTo(x0, y0);
        barsCtx.lineTo(x1, y1);
        barsCtx.stroke();
    };

    const ref = Math.min(bw, bh);
    if (style === 'casement') {
        // Classic teahouse casement window: one slender vertical + one off-center horizontal wooden bar
        const barW = ref * 0.023;
        drawBar(0.47, -0.04, 0.47, 1.04, barW, 0.78);
        drawBar(-0.04, 0.41, 1.04, 0.41, barW * 0.92, 0.78);
        return true;
    }

    if (style === 'shoji') {
        // Delicate Japanese shoji kumiko wood lattice
        const thin = ref * 0.018;
        drawBar(0.32, -0.04, 0.32, 1.04, thin, 0.76);
        drawBar(0.68, -0.04, 0.68, 1.04, thin, 0.76);
        drawBar(-0.04, 0.27, 1.04, 0.27, thin * 0.92, 0.72);
        drawBar(-0.04, 0.55, 1.04, 0.55, thin * 0.92, 0.72);
        drawBar(-0.04, 0.82, 1.04, 0.82, thin * 1.25, 0.8);
        return true;
    }

    // 'tall-pane': single quiet high transom bar for sheer linen curtain
    drawBar(-0.04, 0.25, 1.04, 0.25, ref * 0.02, 0.68);
    return true;
}
