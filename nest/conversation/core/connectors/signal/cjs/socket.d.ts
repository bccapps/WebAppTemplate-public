import type { EndpointOptions, SignalEndpoint } from './endpoint.js';
import type { SocketTrust } from './socketSafety.js';
import type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport } from './transport.js';
export interface SocketOptions extends EndpointOptions, SocketTrust {
    /** A line longer than this (bytes) is dropped and counted. Default 256 KiB. */
    readonly maxLineBytes?: number;
    /** Notifications buffered between two drains: lines and bytes; beyond, dropped and counted. Defaults 1000 and 4 MiB. */
    readonly maxBufferedLines?: number;
    readonly maxBufferedBytes?: number;
    /** Give up connecting after this long (ms). Default 5 s. */
    readonly connectTimeoutMs?: number;
}
export declare class SignalSocketTransport implements SignalTransport {
    #private;
    constructor(endpoint: SignalEndpoint, options?: SocketOptions);
    /** Closes the connection; pending calls end `DISCONNECTED`. The transport reconnects if used again. */
    close(): void;
    drain(options: DrainOptions): Promise<DrainResult>;
    call(request: CallRequest): Promise<CallReply>;
}
/**
 * The reference transport for an endpoint written `unix:/absolute/path` (recommended) or, with `allowTcpLoopback: true`,
 * `tcp:127.0.0.1:7583`. Throws (without echoing the value) for anything that is not local: see `parseSignalEndpoint`.
 */
export declare function connectSignalTransport(spec: string, options?: SocketOptions): SignalSocketTransport;
