import type { EndpointOptions, SignalEndpoint } from './endpoint.js';
import type { SocketTrust } from './socketSafety.js';
import type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport } from './transport.js';
/** What the line does about receiving: `on-connection` subscribes to nothing (the daemon pushes: `--receive-mode on-start` or `on-connection`), `manual` sends `subscribeReceive`. */
export type ReceiveMode = 'on-connection' | 'manual';
export interface SocketOptions extends EndpointOptions, SocketTrust {
    /** A line longer than this (bytes) is dropped and counted. Default 256 KiB. */
    readonly maxLineBytes?: number;
    /** Notifications buffered between two drains: lines and bytes; beyond, dropped and counted. Defaults 1000 and 4 MiB. */
    readonly maxBufferedLines?: number;
    readonly maxBufferedBytes?: number;
    /** Give up connecting after this long (ms). Default 5 s. */
    readonly connectTimeoutMs?: number;
    /** Default `on-connection`: nothing is sent after connecting. `manual`: `subscribeReceive` after every (re)connect (the daemon should run `--receive-mode manual`). */
    readonly receiveMode?: ReceiveMode;
    /** Default true. False: a send-only line, it never subscribes and drops (and counts) any notification instead of buffering it. */
    readonly receives?: boolean;
    /**
     * `manual` mode on a daemon that serves SEVERAL accounts: the account (E.164) this line subscribes to, sent as `params: { account }` of
     * `subscribeReceive`. Without it the daemon subscribes the line to EVERY account (other accounts' messages are fetched, acknowledged and read
     * here). A single-account daemon ignores it. Checked at construction, never echoed, never written anywhere else.
     */
    readonly subscribeAccount?: string;
}
export declare class SignalSocketTransport implements SignalTransport {
    #private;
    constructor(endpoint: SignalEndpoint, options?: SocketOptions);
    /** Notification lines held for the next drain (always 0 after `close()`: message plaintext is not kept). */
    get buffered(): number;
    /** The id of the current `subscribeReceive` subscription (`manual` mode, a receiving line), or null: nothing else of the answer is kept. */
    get subscription(): number | null;
    /**
     * FINAL. Closes the connection (pending calls end `DISCONNECTED`, waiting drains are released) and forgets the buffered lines (message plaintext
     * is not kept past the line); a connection being opened is destroyed when it completes; afterwards `call` and `drain` answer `UNREACHABLE`
     * without touching the network.
     */
    close(): void;
    drain(options: DrainOptions): Promise<DrainResult>;
    call(request: CallRequest): Promise<CallReply>;
}
/**
 * The reference transport for an endpoint written `unix:/absolute/path` (recommended) or, with `allowTcpLoopback: true`,
 * `tcp:127.0.0.1:7583`. Throws (without echoing the value) for anything that is not local: see `parseSignalEndpoint`.
 */
export declare function connectSignalTransport(spec: string, options?: SocketOptions): SignalSocketTransport;
