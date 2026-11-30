"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "embeddedIpv4", { enumerable: true, get: function () { return embeddedIpv4; } });
Object.defineProperty(exports, "isBlockedAddress", { enumerable: true, get: function () { return isBlockedAddress; } });
Object.defineProperty(exports, "isLocalName", { enumerable: true, get: function () { return isLocalName; } });
Object.defineProperty(exports, "validateTargetUrl", { enumerable: true, get: function () { return validateTargetUrl; } });
Object.defineProperty(exports, "checkResolved", { enumerable: true, get: function () { return checkResolved; } });
Object.defineProperty(exports, "checkReachable", { enumerable: true, get: function () { return checkReachable; } });
const node_net_1 = require("node:net");
const BLOCKED_V4 = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
    ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const BLOCKED_V6 = [
    // No `::ffff:0:0/96` entry: BlockList checks every IPv4 against it as a mapped address (all of IPv4 would be
    // blocked); a mapped address is unwrapped by `embeddedIpv4` and judged against the IPv4 ranges instead.
    ['::', 96], ['::ffff:0:0:0', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32],
    ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
    // IANA special-purpose blocks added since the port: documentation `3fff::/20` (RFC 9637), SRv6 SIDs `5f00::/16`
    // (RFC 9602), the deprecated ORCHID `2001:10::/28` and ORCHIDv2 `2001:20::/28`.
    ['3fff::', 20], ['5f00::', 16], ['2001:10::', 28], ['2001:20::', 28],
];
const BLOCKED = new node_net_1.BlockList();
for (const [network, prefix] of BLOCKED_V4)
    BLOCKED.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of BLOCKED_V6)
    BLOCKED.addSubnet(network, prefix, 'ipv6');
/** The 8 groups of an IPv6 address (`::` expanded, a trailing dotted IPv4 accepted), or null. */
function ipv6Groups(ip) {
    let text = ip;
    let tail = [];
    const dotted = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
    if (dotted?.[1] !== undefined) {
        const [a = 0, b = 0, c = 0, d = 0] = dotted[1].split('.').map(Number);
        tail = [(a << 8) | b, (c << 8) | d];
        text = text.slice(0, dotted.index + 1) + '0:0';
    }
    const [head = '', rest] = text.split('::');
    const left = head === '' ? [] : head.split(':');
    const right = rest === undefined || rest === '' ? [] : rest.split(':');
    const missing = 8 - left.length - right.length;
    if (missing < 0 || (rest === undefined && missing !== 0))
        return null;
    const groups = [...left, ...new Array(rest === undefined ? 0 : missing).fill('0'), ...right].map((group) => parseInt(group, 16));
    if (groups.length !== 8 || groups.some((group) => !Number.isFinite(group) || group < 0 || group > 0xffff))
        return null;
    if (tail.length === 2)
        groups.splice(6, 2, ...tail);
    return groups;
}
function v4Of(high, low) {
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
}
/** The IPv4 an IPv6 address carries: mapped `::ffff:0:0/96`, compatible `::/96`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`. */
function embeddedIpv4(ip) {
    const g = ipv6Groups(ip);
    if (g === null)
        return null;
    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
    const zeroHead = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
    if (zeroHead && (g5 === 0xffff || g5 === 0))
        return v4Of(g6, g7);
    if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
        return v4Of(g6, g7);
    if (g0 === 0x2002)
        return v4Of(g1, g2);
    return null;
}
/** True for every address a user's target must not reach; anything that is not an IP literal is blocked too. */
function isBlockedAddress(address) {
    const ip = address.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
    const family = (0, node_net_1.isIP)(ip);
    if (family === 4)
        return BLOCKED.check(ip, 'ipv4');
    if (family !== 6)
        return true;
    if (BLOCKED.check(ip, 'ipv6'))
        return true;
    const embedded = embeddedIpv4(ip);
    return embedded !== null && BLOCKED.check(embedded, 'ipv4');
}
const LOCAL_NAME = /(?:^|\.)(?:localhost|local|internal|home\.arpa|localdomain)\.?$|^ip6-(?:localhost|loopback)\.?$/i;
/** A name that designates the host itself or its local network, refused without asking a resolver. */
function isLocalName(hostname) {
    return LOCAL_NAME.test(hostname);
}
/**
 * A URL a user gives: `https` (an administrator may use `http`), no user name nor password, no fragment, 2 048
 * characters at most. The WHATWG parser normalises numeric hosts (`2130706433`, `0177.0.0.1`, `0x7f.1` → `127.0.0.1`),
 * so the address checks see the canonical form. The address itself is judged by `checkReachable`.
 */
function validateTargetUrl(value, options) {
    if (typeof value !== 'string' || value.trim() === '' || value.length > (options.maxLength ?? 2048))
        return { ok: false, code: 'INVALID_URL' };
    let url;
    try {
        url = new URL(value.trim());
    }
    catch {
        return { ok: false, code: 'INVALID_URL' };
    }
    const allowed = options.admin ? ['https:', 'http:'] : ['https:'];
    if (!allowed.includes(url.protocol))
        return { ok: false, code: 'HTTPS_REQUIRED' };
    if (url.username !== '' || url.password !== '')
        return { ok: false, code: 'CREDENTIALS_IN_URL' };
    url.hash = '';
    return { ok: true, url };
}
/** Every resolved address must pass; a resolver failure or an empty answer is a refusal. */
async function checkResolved(hostname, guard) {
    let addresses;
    try {
        addresses = await guard.resolve(hostname);
    }
    catch {
        return 'ADDRESS_REFUSED';
    }
    if (addresses.length === 0)
        return 'ADDRESS_REFUSED';
    if (!guard.allowPrivate && addresses.some((entry) => guard.isBlocked(entry.address)))
        return 'ADDRESS_REFUSED';
    return addresses;
}
/** The host of a URL judged now: a literal IP against the ranges, a local name refused, a name through a fresh resolution. Null = reachable. */
async function checkReachable(url, guard) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
        return 'ADDRESS_REFUSED';
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if ((0, node_net_1.isIP)(host) !== 0)
        return !guard.allowPrivate && guard.isBlocked(host) ? 'ADDRESS_REFUSED' : null;
    if (!guard.allowPrivate && isLocalName(host))
        return 'ADDRESS_REFUSED';
    const resolved = await checkResolved(host, guard);
    return typeof resolved === 'string' ? resolved : null;
}
