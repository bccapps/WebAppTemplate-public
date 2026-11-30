import type { Connector, ExecuteOutcome, ExecuteRequest, ParseContext, ParsedUpdate, VerifiedUpdate, WebhookRequest, WebhookVerdict } from '../../core/cjs/index.js';
import type { LinkVerdict } from './links.js';
import type { EmailConnectorConfig } from './types.js';
export declare class EmailConnector implements Connector {
    #private;
    readonly channel = "email";
    readonly profile = "email";
    readonly instance: string;
    /** Throws at construction on a bad configuration (a setup error, never at run time). */
    constructor(config: EmailConnectorConfig);
    verifyWebhook(request: WebhookRequest): WebhookVerdict;
    parseUpdate(update: VerifiedUpdate, context: ParseContext): ParsedUpdate[];
    execute(request: ExecuteRequest): Promise<ExecuteOutcome>;
    /**
     * The host's link route calls this first with the URL it was reached at: `{ ok: true, data }` where `data` is the signed
     * payload for `resolvePress(connector, { envelope, data, origin }, deps)` (which checks its MAC and expiry), or a refusal.
     * A route that acts on a GET is wrong (mail scanners open links): it shows a confirmation and presses on the POST.
     */
    verifyLink(url: string): LinkVerdict;
}
