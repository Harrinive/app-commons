/** Preview / simulation knobs shared by all sunlit window shadow variants. */

export type SunlightVariantId =
    | 'sunlit-monstera'
    | 'sunlit-monstera-window'
    | 'sunlit-tree'
    | 'sunlit-bamboo'
    | 'sunlit-curtain';

export type MonsteraSunlightControls = {
    /** Static monochrome Gaussian grain intensity (0 = off, ~0.048 = sunlit.place feel). */
    grain: number;
    /** Breeze amplitude multiplier for damped cantilever sway. */
    wind: number;
    /** Optical penumbra blur multiplier (1 = natural window-distance gradient). */
    softness: number;
    /** Sun slant angle offset in degrees (-25 to +25). */
    sunAngle: number;
    /** Dark-mode quiet moonlit window patch intensity (0 = pure dark room, ~0.20 = clearly readable). */
    nightGlow: number;
    /** Slow passing-cloud contrast modulation depth (0 = steady sun). */
    cloudDrift: number;
    /** Dusk / dawn theme transition duration in seconds. */
    transitionSec: number;
};

export const DEFAULT_MONSTERA_SUNLIGHT: MonsteraSunlightControls = {
    grain: 0.048,
    wind: 0.8,
    softness: 1.0,
    sunAngle: 0,
    nightGlow: 0.21,
    cloudDrift: 0.14,
    transitionSec: 2.2
};

export function defaultMonsteraSunlightControls(): MonsteraSunlightControls {
    return { ...DEFAULT_MONSTERA_SUNLIGHT };
}

/** Allowed richness / foliage count bounds for the preview lab slider. */
export const MONSTERA_LEAF_COUNT_MIN = 3;
export const MONSTERA_LEAF_COUNT_MAX = 8;
export const MONSTERA_LEAF_COUNT_DEFAULT = 6;
