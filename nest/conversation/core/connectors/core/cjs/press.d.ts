import type { ButtonCodec, ButtonRefusal, CardAddress } from './buttons.js';
import type { Connector, InboundEnvelope, PressOrigin } from './connector.js';
import type { InboundEvent, PressedAction } from './types.js';
import type { ConnectorTracer } from './trace.js';
/** The card behind a handle, as the host stored it when it sent the buttons; `action` for a message card (inbound.md §8). */
export interface ResolvedCard {
    readonly card: CardAddress;
    readonly action?: PressedAction;
}
/**
 * The host's lookup: the card it stored under `handle`, ONLY if the press comes from where the card was sent (the
 * account, chat and message of `origin`: vx-public `pressMatchesBinding`); otherwise undefined. Called after the MAC.
 */
export interface CardResolver {
    resolve(handle: string, index: number, origin: PressOrigin): Promise<ResolvedCard | undefined>;
}
export type PressRefusal = ButtonRefusal | 'UNKNOWN_CARD' | 'HANDLE_MISMATCH';
export type PressResult = {
    readonly ok: true;
    readonly inbound: InboundEvent;
    readonly conversationId: string;
} | {
    readonly ok: false;
    readonly code: PressRefusal;
};
export interface PressInput {
    readonly envelope: InboundEnvelope;
    readonly data: string;
    readonly origin: PressOrigin;
}
export interface PressDeps {
    readonly codec: ButtonCodec;
    readonly resolver: CardResolver;
    /** Host ms now (expiry is judged against it). */
    readonly now: number;
    readonly tracer?: ConnectorTracer;
}
/** Turns a parsed press into the contract input, or refuses it with a code. Never throws on a hostile payload. */
export declare function resolvePress(connector: Connector, press: PressInput, deps: PressDeps): Promise<PressResult>;
