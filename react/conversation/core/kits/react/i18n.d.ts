import type { I18nPort } from './types.js';
export type Params = Record<string, string | number>;
export type Translate = (id: string, params?: Params) => string;
/** Fills `{name}` markers; a marker without a value stays as written (contract §5). */
export declare function fill(template: string, params?: Params): string;
/**
 * Resolution of contract §5: (1) the app's `i18n.t`, (2) the kit catalogue in `lang`, (3) the `en` catalogue, (4) the id
 * itself. Never empty, never throws.
 */
export declare function createTranslate(i18n: I18nPort): Translate;
/** The ids of the kit catalogue in a language (for the tests of contract §5). */
export declare function catalogueIds(lang: string): string[];
