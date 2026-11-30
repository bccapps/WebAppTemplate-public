/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan } from './types.js';
import type { SignedButton } from './connector.js';
import type { MacPort } from './mac.js';
/** The card a button belongs to: a question / ticket (`cardRef` = ticket id) or a part of a message (`cardRef` = message id). */
export type CardAddress = {
    readonly conversationId: string;
    readonly kind: 'question';
    readonly cardRef: string;
} | {
    readonly conversationId: string;
    readonly kind: 'part';
    readonly cardRef: string;
    readonly partIndex: number;
};
export type ButtonRefusal = 'MALFORMED' | 'BAD_MAC' | 'EXPIRED';
export type ButtonVerdict = {
    readonly ok: true;
    readonly handle: string;
    readonly index: number;
} | {
    readonly ok: false;
    readonly code: ButtonRefusal;
};
/** The longest payload `encode` writes (asserted by the tests): Telegram allows 64 bytes. */
export declare const MAX_BUTTON_PAYLOAD_BYTES = 45;
export declare const MAX_BUTTON_INDEX: number;
/** True for an audience `encode` / `decode` accept (`channel:instance`: `[A-Za-z0-9_.:-]`, 128 characters at most). */
export declare function isAudience(audience: string): boolean;
/** The audience of a connector instance's buttons: a payload signed for one bot never verifies for another. */
export declare function audienceOf(connector: {
    readonly channel: string;
    readonly instance: string;
}): string;
/** Encodes, verifies and binds button payloads. Keys: the `Mac` port (rotation) and a separate handle key. */
export declare class ButtonCodec {
    #private;
    constructor(mac: MacPort, handleKey: Uint8Array);
    /** The 12-character handle of a card: stable (an edited card keeps its buttons), unguessable without the key. */
    handleOf(card: CardAddress): string;
    /** True when `handle` is this card's (constant time): the check after the host has read the card behind a handle. */
    matches(card: CardAddress, handle: string): boolean;
    /** The payload of button `index` of `card`, valid until `expiresAtMs`, for the connector instance `audience`. */
    encode(audience: string, card: CardAddress, index: number, expiresAtMs: number): string;
    /** Checks a payload WITHOUT reading anything: shape, MAC (constant time), then expiry against `nowMs`. */
    decode(audience: string, data: string, nowMs: number): ButtonVerdict;
}
/** The cards of one delivery: the ticket behind `source: question` buttons, the message behind `source: part` ones. */
export interface DeliveryCards {
    readonly conversationId: string;
    readonly ticketId?: string;
    readonly messageId?: string;
}
/** One card whose buttons were signed: the host stores `handle → card` for its `CardResolver`. */
export interface CardHandle {
    readonly handle: string;
    readonly card: CardAddress;
}
export type SignedButtonsRefusal = 'BUTTON_UNSOURCED' | 'BUTTON_NO_CARD' | 'BUTTON_INDEX_INVALID' | 'BUTTON_EXPIRY_INVALID';
export type SignedButtons = {
    readonly ok: true;
    readonly buttons: SignedButton[];
    readonly handles: CardHandle[];
} | {
    readonly ok: false;
    readonly code: SignedButtonsRefusal;
};
/**
 * One signed payload per button of the plan, in order (docs/inbound.md §3: `source` and `index` say what a press
 * answers). A button without `source` / `index` (a plan of a core older than contract 1.3.0) or whose card the host
 * did not name cannot be signed: the delivery is refused rather than sent with a button nobody can resolve. An index out of
 * range or an expiry that cannot be written is refused by a code too (never a throw: the host supplies the expiry).
 */
export declare function signPlanButtons(codec: ButtonCodec, audience: string, plan: RenderPlan, cards: DeliveryCards, expiresAtMs: number): SignedButtons;
