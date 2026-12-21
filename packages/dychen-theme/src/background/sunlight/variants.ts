/** Curated sunlit and moonlit window shadow variants. */

import type { AnimationDefinition } from '../core/types';
import { MONSTERA_LEAF_COUNT_DEFAULT, type SunlightVariantId } from './controls';
import { createSunlightVariant } from './engine';

export const sunlitMonstera = /*#__PURE__*/ createSunlightVariant({
    meta: {
        id: 'sunlit-monstera',
        name: 'Monstera',
        vibe: 'Open wall, lush',
        description:
            'Potted Monstera rising from bottom-right with 3D ray projection, varied maturity (solid hearts to split leaves), fresh seed on reload, and moonlit dark mode (click ●).'
    },
    defaults: { opacity: 0.9, particleDensity: MONSTERA_LEAF_COUNT_DEFAULT, particleSize: 1.0 },
    foliage: 'monstera',
    windowStyle: 'open',
    sharpnessMul: 1.0,
    shadowMul: 1.0
});

export const sunlitMonsteraWindow = /*#__PURE__*/ createSunlightVariant({
    meta: {
        id: 'sunlit-monstera-window',
        name: 'Monstera + window',
        vibe: 'Indoor, framed',
        description:
            'Same 3D procedural Monstera framed inside a softly projected diagonal casement window pane with slender wooden mullions — anchors the indoor teahouse feel.'
    },
    defaults: { opacity: 0.9, particleDensity: MONSTERA_LEAF_COUNT_DEFAULT, particleSize: 1.0 },
    foliage: 'monstera',
    windowStyle: 'casement',
    sharpnessMul: 0.96,
    shadowMul: 1.05
});

export const sunlitTree = /*#__PURE__*/ createSunlightVariant({
    meta: {
        id: 'sunlit-tree',
        name: 'Tree canopy',
        vibe: 'Airy, komorebi',
        description:
            'Arching courtyard branch entering from top-right with tapering twigs, alternate phyllotaxis, and 3D foreshortened olive/ficus leaves dancing in dappled light.'
    },
    defaults: { opacity: 0.9, particleDensity: 5, particleSize: 1.0 },
    foliage: 'tree',
    windowStyle: 'open',
    sharpnessMul: 0.88,
    shadowMul: 1.08
});

export const sunlitBamboo = /*#__PURE__*/ createSunlightVariant({
    meta: {
        id: 'sunlit-bamboo',
        name: 'Bamboo + shoji',
        vibe: 'Quiet, teahouse',
        description:
            'Slender jointed bamboo culms rising from bottom-right with elastic sway and fanning lanceolate leaf sprays behind a soft wooden shoji lattice.'
    },
    defaults: { opacity: 0.9, particleDensity: 5, particleSize: 1.0 },
    foliage: 'bamboo',
    windowStyle: 'shoji',
    sharpnessMul: 0.82,
    shadowMul: 1.15
});

export const sunlitCurtain = /*#__PURE__*/ createSunlightVariant({
    meta: {
        id: 'sunlit-curtain',
        name: 'Sheer curtain',
        vibe: 'Minimal, calm',
        description:
            'Soft translucent linen window folds pinned above and gently billowing inward in a damped indoor draft — ultra-clean architectural light.'
    },
    defaults: { opacity: 0.85, particleDensity: 6, particleSize: 1.0 },
    foliage: 'curtain',
    windowStyle: 'tall-pane',
    sharpnessMul: 0.92,
    shadowMul: 1.06
});

export const sunlightVariants: Record<SunlightVariantId, AnimationDefinition<SunlightVariantId>> = {
    'sunlit-monstera': sunlitMonstera,
    'sunlit-monstera-window': sunlitMonsteraWindow,
    'sunlit-tree': sunlitTree,
    'sunlit-bamboo': sunlitBamboo,
    'sunlit-curtain': sunlitCurtain
};

export const sunlightVariantIds: SunlightVariantId[] = [
    'sunlit-monstera',
    'sunlit-monstera-window',
    'sunlit-tree',
    'sunlit-bamboo',
    'sunlit-curtain'
];

export const defaultPreviewSunlightId: SunlightVariantId = 'sunlit-monstera-window';
