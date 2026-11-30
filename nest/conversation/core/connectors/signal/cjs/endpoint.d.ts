export type SignalEndpoint = {
    readonly kind: 'unix';
    readonly path: string;
} | {
    readonly kind: 'tcp';
    readonly host: string;
    readonly port: number;
};
export interface EndpointOptions {
    /** Accept `tcp:<loopback ip>:<port>` (weaker than a Unix socket: any local process and cross-protocol requests can reach it). Default false. */
    readonly allowTcpLoopback?: boolean;
}
/** The longest socket path: `sun_path` is 104 bytes on macOS and 108 on Linux, and a longer path would be silently cut. */
export declare const MAX_SOCKET_PATH_BYTES = 100;
/** True for an IPv4 address of 127.0.0.0/8 or `::1`, written as a literal. */
export declare function isLoopbackLiteral(host: string): boolean;
/**
 * `unix:/run/user/1000/signal-cli/socket` or (opt-in) `tcp:127.0.0.1:7583` / `tcp:[::1]:7583`. Throws, without echoing the value,
 * for anything else: another scheme, a remote or wildcard address, a host name, a relative or over-long socket path.
 */
export declare function parseSignalEndpoint(spec: string, options?: EndpointOptions): SignalEndpoint;
