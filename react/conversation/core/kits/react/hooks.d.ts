import type { InboundInput, Text, UtilRequest, UtilResponse } from '../../facade/esm/index.js';
import type { DispatchResult, OutputGroup } from './types.js';
/** Sends one input of the kit's surface to the host through `dispatch`; never throws (a failure is a `DispatchResult`). */
export declare function useEmit(): (input: InboundInput, group?: OutputGroup) => Promise<DispatchResult>;
/** The app's `openLink` for a link of a plan (a gesture opens it), or `undefined` when the app gave none. */
export declare function useOpenLink(): ((href: string) => void) | undefined;
/**
 * The rendering of a contract `Text` (the label of an action or of an intent chip) by the app's `i18n.text`; without it a
 * `raw` text is itself and a key shows as its identifier, so a missing translation is visible (the kit translates nothing).
 */
export declare function useTextOf(): (text: Text) => string;
/**
 * The host's time, refreshed through the `clock` port every `intervalMs` while `active` (never the system clock).
 * Inactive: the value is read once and nothing is subscribed.
 */
export declare function useNow(active: boolean, intervalMs: number): number;
/** Result of a `core` port request (`intentOfLine`, `orderIntents`, `matchCommand`), `null` until it arrives or when it fails. */
export declare function useCore<F extends UtilResponse['fn']>(request: UtilRequest | null, fn: F): Extract<UtilResponse, {
    fn: F;
}> | null;
/**
 * `value` once it has stayed the same for `ms` on the host's clock (never a system timer: the kit sets none). While `enabled` is off
 * the value passes through at once and nothing is subscribed.
 */
export declare function useDebounced<T>(value: T, ms: number, enabled: boolean): T;
