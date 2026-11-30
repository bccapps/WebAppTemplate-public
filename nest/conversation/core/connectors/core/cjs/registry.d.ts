import type { ButtonCodec, CardHandle, DeliveryCards } from './buttons.js';
import type { ChannelTarget, Connector } from './connector.js';
import type { Redactor } from './redaction.js';
import { ConnectorTracer } from './trace.js';
import type { DeliverRequest, DeliveryResult } from './types.js';
/** Where a `DeliverRequest` goes, as the host knows it (the core names only a participant and a key). */
export interface DeliveryTarget {
    readonly target: ChannelTarget;
    /** The conversation the delivery belongs to, handed on to the connector as `ExecuteRequest.conversationId` (a correlation id; absent = none). */
    readonly conversationId?: string;
    readonly cards: DeliveryCards;
    /** Host ms after which the signed buttons stop verifying (a ticket's `expiresAt`; a message card: the app's choice). */
    readonly buttonsExpireAt: number;
    /** Channel refs already delivered under `(channel, recipient, key)`: present = a resend is a `duplicate`, an `edit` replaces them. */
    readonly delivered?: readonly string[];
}
/** What the host records after an attempt (also after a failure: `sent` is then usually empty). */
export interface DeliveryRecord {
    readonly result: DeliveryResult;
    readonly sent: readonly string[];
    readonly handles: readonly CardHandle[];
}
/** The host's side of a delivery. Both methods may throw: the registry turns that into a failed result. */
export interface DeliveryHost {
    resolve(request: DeliverRequest): Promise<DeliveryTarget | undefined>;
    record(request: DeliverRequest, record: DeliveryRecord): Promise<void>;
}
/** The shape `@vx/conversation-nest` calls (its `DeliveryConnector`). */
export interface DeliverPort {
    deliver(request: DeliverRequest): Promise<DeliveryResult>;
}
export interface RegistryOptions {
    readonly host: DeliveryHost;
    /** Signs the buttons; without it a plan with buttons is refused (`NO_BUTTON_CODEC`). */
    readonly buttons?: ButtonCodec;
    /** Applied to every string of the plan before `execute` (default: `maskKnownSecrets`; a VX app passes vx-public's). */
    readonly redactor?: Redactor;
    readonly tracer?: ConnectorTracer;
    /** Channels whose `experimental` connector the host enables on purpose (default: none). */
    readonly allowExperimental?: readonly string[];
}
export declare class ConnectorRegistry {
    #private;
    constructor(options: RegistryOptions);
    /**
     * Adds a connector under its `channel`. Two for one channel, an experimental one not allowed, a channel or an
     * instance that cannot form a button audience (`channel:instance`), is a setup error (throws): never at delivery time.
     */
    register(connector: Connector): this;
    connector(channel: string): Connector | undefined;
    /** `@vx/conversation-nest`'s `ConnectorRegistry.connectorFor`: undefined for an unknown channel (the kit answers `unavailable`). */
    connectorFor(channel: string): DeliverPort | undefined;
    /** Executes one `DeliverRequest`. Never throws: an unexpected failure is `failed/transient/DELIVER_FAILED`, recorded and traced like any other. */
    deliver(request: DeliverRequest): Promise<DeliveryResult>;
}
