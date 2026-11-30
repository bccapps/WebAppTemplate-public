import type { WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { InboundMail, InboundMailAdapter } from './types.js';
export interface HmacInboundOptions {
    /** The secret shared with the relay (32 bytes or more), configuration of the host. */
    readonly secret: Uint8Array | string;
    /** Host ms clock (the replay window is judged against it). */
    readonly now: () => number;
    readonly signatureHeader?: string;
    /** `null` = the signature covers the body alone. */
    readonly timestampHeader?: string | null;
    readonly replayWindowMs?: number;
}
/** One generic mail body to `InboundMail`, or null when it is not one. */
export declare function mailOfBody(body: unknown): InboundMail | null;
/** The generic HMAC-signed JSON scheme (see the header of this file). */
export declare class HmacInboundAdapter implements InboundMailAdapter {
    #private;
    constructor(options: HmacInboundOptions);
    verify(request: WebhookRequest): WebhookVerdict;
    normalize(body: unknown): readonly InboundMail[];
}
