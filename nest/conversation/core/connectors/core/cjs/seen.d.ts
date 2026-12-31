import type { DeliveryResult } from './types.js';
/** The reaction: one of those Telegram lets a bot use, and a plain emoji everywhere else (Slack names it `eyes`). */
export declare const SEEN_EMOJI = "\uD83D\uDC40";
/** Deadline of one mark. */
export declare const SEEN_TIMEOUT_MS = 8000;
/** Marks each message in turn. One that is gone is passed over; any other failure stops there and is the result. */
export declare function markEach(refs: readonly string[], mark: (ref: string) => Promise<DeliveryResult>): Promise<DeliveryResult>;
