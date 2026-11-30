import type { SkinSpec } from './skinTypes.js';
import type { SkinId } from './types.js';
export interface SceneSkinOptions {
    /** Extra class on every button of the `scene` skin: the app's pixel button (`ac-pixel-button` in AgentHub). */
    buttonClassName?: string;
}
/** The skin `web`: profile `web` (md, 12 buttons, 4 per row), plain buttons, still lines. */
export declare const webSkin: SkinSpec;
/** The skin `scene`: profile `quest` (plain, 6 buttons, 1 per row), the app's pixel button, typed agent lines. */
export declare function createSceneSkin(options?: SceneSkinOptions): SkinSpec;
export declare const sceneSkin: SkinSpec;
/** Picks the skin table for an id (the only switch on a skin id in the kit). */
export declare function resolveSkin(skin: SkinId | SkinSpec): SkinSpec;
