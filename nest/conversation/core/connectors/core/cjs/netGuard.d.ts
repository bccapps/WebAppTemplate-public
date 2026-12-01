/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { LookupAddress } from 'node:dns';
export type NetGuardCode = 'ADDRESS_REFUSED' | 'HTTPS_REQUIRED' | 'CREDENTIALS_IN_URL' | 'INVALID_URL';
/** How addresses are resolved and judged. `allowPrivate`: an administrator's own target (checked by the host). */
export interface AddressGuard {
    readonly allowPrivate: boolean;
    /**
     * The stricter administrator mode (absent = false; Matrix sets it, the webhook and agent connectors do not): with
     * `allowPrivate`, link-local and cloud-metadata addresses stay refused (`isAlwaysBlockedAddress`), and a plain `http` target
     * is reached only when EVERY address of its name is non-public (a bearer token must not cross the Internet in clear).
     */
    readonly strictPrivate?: boolean;
    resolve(hostname: string): Promise<LookupAddress[]>;
    isBlocked(address: string): boolean;
}
/** The IPv4 an IPv6 address carries: mapped `::ffff:0:0/96`, compatible `::/96`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`. */
export declare function embeddedIpv4(ip: string): string | null;
/** True for every address a user's target must not reach; anything that is not an IP literal is blocked too. */
export declare function isBlockedAddress(address: string): boolean;
/** True for a link-local or cloud-metadata address, an IPv4 one carried by an IPv6 address included; anything that is not an IP literal is true too. */
export declare function isAlwaysBlockedAddress(address: string): boolean;
/**
 * Whether the guard refuses to connect to `address`, for a plain `http` target (`plain`) or an `https` one. Outside
 * `allowPrivate`: the blocked ranges. Under `allowPrivate`: nothing, unless the guard is `strictPrivate` (always-blocked
 * addresses; over plain http, any public address).
 */
export declare function isAddressRefused(address: string, guard: AddressGuard, plain: boolean): boolean;
/** A name that designates the host itself or its local network, refused without asking a resolver. */
export declare function isLocalName(hostname: string): boolean;
export type UrlVerdict = {
    readonly ok: true;
    readonly url: URL;
} | {
    readonly ok: false;
    readonly code: NetGuardCode;
};
/**
 * A URL a user gives: `https` (an administrator may use `http`), no user name nor password, no fragment, 2 048
 * characters at most. The WHATWG parser normalises numeric hosts (`2130706433`, `0177.0.0.1`, `0x7f.1` → `127.0.0.1`),
 * so the address checks see the canonical form. The address itself is judged by `checkReachable`.
 */
export declare function validateTargetUrl(value: unknown, options: {
    readonly admin: boolean;
    readonly maxLength?: number;
}): UrlVerdict;
/** Every resolved address must pass (`plain`: the target is `http`); a resolver failure or an empty answer is a refusal. */
export declare function checkResolved(hostname: string, guard: AddressGuard, plain?: boolean): Promise<LookupAddress[] | NetGuardCode>;
/** The host of a URL judged now: a literal IP against the ranges, a local name refused, a name through a fresh resolution. Null = reachable. */
export declare function checkReachable(url: URL, guard: AddressGuard): Promise<NetGuardCode | null>;
