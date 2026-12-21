import type { MonsteraSunlightControls, SunlightVariantId } from '../sunlight/controls';

export type AnimationId = SunlightVariantId | (string & {});

export type EffectTuning = {
    opacity: number;
    particleDensity: number;
    /** Visual scale multiplier (1 = default). */
    particleSize: number;
};

export type AnimationOptions = {
    /** Mutable per-effect tuning (preview). */
    tuning?: EffectTuning;
    /** Simulation clock multiplier (1 = real-time feel; 0.25 = quarter speed). */
    timeScale?: number;
    /** Mutable ref updated live from preview sliders without restarting. */
    monsteraSunlight?: MonsteraSunlightControls;
    /** Optional deterministic seed for procedural foliage generation (live-mutable). */
    seed?: number;
};

export type { MonsteraSunlightControls, SunlightVariantId } from '../sunlight/controls';

export type ParticlePalette = {
    solid: string;
    steamInner: string;
    steamMid: string;
    steamOuter: string;
    steamComposite: GlobalCompositeOperation;
};

export type AnimationMeta<Id extends string = AnimationId> = {
    id: Id;
    name: string;
    vibe: string;
    description: string;
};

export type PhysicsSliderSpec = {
    key: string;
    label: string;
    shortLabel?: string;
    min: number;
    max: number;
    step: number;
    digits: number;
};

export type DensitySliderSpec = {
    /** Multiply stored density for slider display (e.g. 1000 -> per 1k px width). */
    scale: number;
    min: number;
    max: number;
    step: number;
    digits: number;
    label: string;
    title: string;
    /** Optional short label override for the preview lab count slider (defaults to "Particles"). */
    countLabel?: string;
};

export type EffectSliderSpec = {
    opacity: { min: number; max: number; step: number; digits: number };
    density: DensitySliderSpec;
    particleSize: { min: number; max: number; step: number; digits: number };
};

export type AnimationPreviewConfig<PhysicsKey extends string = string> = {
    sliderSpec: EffectSliderSpec;
    physicsSliders?: PhysicsSliderSpec[];
    /** Key on AnimationOptions for live physics store (preview). */
    physicsOptionsKey?: PhysicsKey;
    physicsPanelTitle?: string;
};

export type AnimationDefinition<
    Id extends string = AnimationId,
    Options extends AnimationOptions = AnimationOptions,
    PhysicsKey extends string = string
> = {
    meta: AnimationMeta<Id>;
    defaults: EffectTuning;
    /** How particle count scales with viewport. */
    density: 'width' | 'area';
    productionOptions?: () => Partial<Options>;
    preview?: AnimationPreviewConfig<PhysicsKey>;
    start: (canvas: HTMLCanvasElement, options?: Options) => () => void;
};
