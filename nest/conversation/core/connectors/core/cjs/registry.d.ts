import type { ButtonCodec, CardHandle, DeliveryCards } from './buttons.js';
import type { ChannelTarget, Connector } from './connector.js';
import type { Redactor } from './redaction.js';
import { ConnectorTracer } from './trace.js';
import type { DeliverRequest, DeliveryResult } from './types.js';
/** Where a `DeliverRequest` goes, as the host knows it (the core names only a participant and a key). */
export interface DeliveryTarget {
    /**
     * The connector instance the delivery goes through (`Connector.instance`: Telegram's bot id). Absent = the channel's default
     * instance. A reply goes out through the instance that received the message: the host keeps it with the conversation.
     */
    readonly instance?: string;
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
    /** The channel asked for and the instance the attempt used (or, when none could be picked, the one the host named): the refs in `sent` belong to that instance's account. */
    readonly channel: string;
    readonly instance?: string;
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
    /** Instances one channel may hold (default 64, 1-1024): beyond, `register` throws. AgentHub: an operator bot and 50 personal ones. */
    readonly maxInstancesPerChannel?: number;
}
export interface RegisterOptions {
    /**
     * Makes this instance the one a delivery uses when the host names none (one default per channel). Register the operator's
     * instance FIRST and with `default: true`: from the moment a channel has held a second instance or a named default, only a live
     * explicit default serves an undirected delivery (see `ConnectorRegistry.unregister`). A channel that only ever held one instance
     * needs none: the only instance is its implicit default.
     */
    readonly default?: boolean;
}
/** Instances one channel may hold when `maxInstancesPerChannel` is not given. */
export declare const DEFAULT_MAX_INSTANCES_PER_CHANNEL = 64;
export declare class ConnectorRegistry {
    #private;
    constructor(options: RegistryOptions);
    /**
     * Adds a connector under its `(channel, instance)`. The same pair twice, an experimental one not allowed, a channel or an
     * instance that cannot form a button audience (`channel:instance`), a second default for a channel, or more instances than
     * `maxInstancesPerChannel`, is a setup error (throws): never at delivery time.
     */
    register(connector: Connector, options?: RegisterOptions): this;
    /**
     * Removes one instance (a personal bot deleted); true when it was there. The default is dropped with it, and the channel KEEPS
     * needing an explicit default: with the operator's instance gone, the personal one left is NOT promoted (an undirected delivery
     * is `INSTANCE_REQUIRED` until a default is registered again).
     */
    unregister(channel: string, instance: string): boolean;
    /** The instances registered for a channel, in registration order. */
    instances(channel: string): string[];
    /** The connector of `(channel, instance)`; without `instance`, the channel's default one (undefined when it has none). */
    connector(channel: string, instance?: string): Connector | undefined;
    /** `@vx/conversation-nest`'s `ConnectorRegistry.connectorFor`: undefined for a channel with no instance (the kit answers `unavailable`). The instance is the host's (`DeliveryTarget.instance`). */
    connectorFor(channel: string): DeliverPort | undefined;
    /** Executes one `DeliverRequest`. Never throws: an unexpected failure is `failed/transient/DELIVER_FAILED`, recorded and traced like any other. */
    deliver(request: DeliverRequest): Promise<DeliveryResult>;
}
