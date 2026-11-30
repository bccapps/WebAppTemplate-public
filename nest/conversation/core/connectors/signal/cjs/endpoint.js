"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_SOCKET_PATH_BYTES = void 0;
Object.defineProperty(exports, "isLoopbackLiteral", { enumerable: true, get: function () { return isLoopbackLiteral; } });
Object.defineProperty(exports, "parseSignalEndpoint", { enumerable: true, get: function () { return parseSignalEndpoint; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Where the `signal-cli daemon` listens, as a host writes it, and the refusal of everything that is not local. The daemon has NO
// authentication: whoever can reach its socket can send as the account and read its messages. So the endpoint is a Unix socket
// (the recommended transport: no network exposure at all, access governed by file permissions) or, only when the host says so on
// purpose (`allowTcpLoopback`), a TCP socket on a LOOPBACK IP LITERAL (`127.0.0.0/8`, `::1`; never a name, which resolves to
// whatever DNS or /etc/hosts says). `http:` is not supported (see README: a web page can POST to a loopback HTTP port; the
// daemon would execute it). Anything else (a remote host, `0.0.0.0`, a name, a URL) is refused, and the error never echoes the value.
const node_net_1 = require("node:net");
/** The longest socket path: `sun_path` is 104 bytes on macOS and 108 on Linux, and a longer path would be silently cut. */
exports.MAX_SOCKET_PATH_BYTES = 100;
const refuse = (why) => {
    throw new Error(`signal endpoint refused: ${why}`);
};
/** An absolute path with no NUL, no relative segment and a length a socket can hold. */
function unixEndpoint(path) {
    if (!path.startsWith('/') || path.includes('\0') || path.endsWith('/'))
        return refuse('a Unix socket is an absolute file path');
    if (path.split('/').some((segment) => segment === '..' || segment === '.'))
        return refuse('no relative segment in the socket path');
    if (Buffer.byteLength(path, 'utf8') > exports.MAX_SOCKET_PATH_BYTES)
        return refuse('the socket path is too long');
    return { kind: 'unix', path };
}
/** True for an IPv4 address of 127.0.0.0/8 or `::1`, written as a literal. */
function isLoopbackLiteral(host) {
    if ((0, node_net_1.isIPv4)(host))
        return host.startsWith('127.');
    return (0, node_net_1.isIPv6)(host) && host === '::1';
}
/** `[::1]:7583` or `127.0.0.1:7583` → host and port. */
function tcpEndpoint(rest) {
    const match = /^(?:\[([0-9a-f:]+)\]|([0-9.]+)):(\d{1,5})$/.exec(rest);
    const host = match?.[1] ?? match?.[2];
    const port = Number(match?.[3]);
    if (host === undefined || !isLoopbackLiteral(host))
        return refuse('TCP only on a loopback IP literal (127.x.x.x or ::1)');
    if (!Number.isInteger(port) || port < 1 || port > 65_535)
        return refuse('a TCP port is 1-65535');
    return { kind: 'tcp', host, port };
}
/**
 * `unix:/run/user/1000/signal-cli/socket` or (opt-in) `tcp:127.0.0.1:7583` / `tcp:[::1]:7583`. Throws, without echoing the value,
 * for anything else: another scheme, a remote or wildcard address, a host name, a relative or over-long socket path.
 */
function parseSignalEndpoint(spec, options = {}) {
    if (typeof spec !== 'string' || spec.length > 512)
        return refuse('not an endpoint');
    if (spec.startsWith('unix:'))
        return unixEndpoint(spec.slice('unix:'.length));
    if (spec.startsWith('tcp:'))
        return options.allowTcpLoopback === true ? tcpEndpoint(spec.slice('tcp:'.length)) : refuse('TCP is not enabled (allowTcpLoopback)');
    return refuse('only unix:<absolute path> (or tcp:<loopback ip>:<port> when enabled) is accepted');
}
