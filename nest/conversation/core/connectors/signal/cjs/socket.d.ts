import type { EndpointOptions, SignalEndpoint } from './endpoint.js';
import type { SocketTrust } from './socketSafety.js';
import type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport } from './transport.js';
/** The daemon's `--receive-mode` the line is meant for: `on-connection` pushes on connect, `manual` needs `subscribeReceive`. */
export type ReceiveMode = 'on-connection' | 'manual';
export interface SocketOptions extends EndpointOptions, SocketTrust {
    /** A line longer than this (bytes) is dropped and counted. Default 256 KiB. */
    readonly maxLineBytes?: number;
    /** Notifications buffered between two drains: lines and bytes; beyond, dropped and counted. Defaults 1000 and 4 MiB. */
    readonly maxBufferedLines?: number;
    readonly maxBufferedBytes?: number;
    /** Give up connecting after this long (ms). Default 5 s. */
    readonly connectTimeoutMs?: number;
    /** The daemon's receive mode (default `on-connection`: nothing is sent after connecting). `manual`: `subscribeReceive` after every (re)connect. */
    readonly receiveMode?: ReceiveMode;
    /** Default true. False: a send-only line, it never subscribes and drops (and counts) any notification instead of buffering it. */
    readonly receives?: boolean;
}
export declare class SignalSocketTransport implements SignalTransport {
    #private;
    constructor(endpoint: SignalEndpoint, options?: SocketOptions);
    /** The id of the current `subscribeReceive` subscription (`manual` mode, a receiving line), or null: nothing else of the answer is kept. */
    get subscription(): number | null;
    /**
     * FINAL. Closes the connection (pending calls end `DISCONNECTED`, waiting drains are released);
     * a connection being opened is destroyed when it completes; afterwards `call` and `drain` answer `UNREACHABLE` without touching the network.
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
