/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Chrome, Edge-Chromium, Opera, Samsung (Firebase Cloud Messaging), Firefox (Mozilla autopush), legacy Edge / Windows (WNS),
 * Safari (`web.push.apple.com`). `*.` = any subdomain (not the domain itself).
 */
export declare const DEFAULT_PUSH_HOSTS: readonly string[];
/** Longest endpoint accepted (the same bound as the net guard's URL rule). */
export declare const MAX_ENDPOINT_CHARS = 2048;
/** The default list plus the app's extra hosts (lower-cased); throws on a malformed one (an installation error, never a delivery one). */
export declare function pushHostPatterns(extra: readonly string[] | undefined): string[];
/** How strict the URL shape is: production = `https` on the default port; the test seam relaxes both for a local server. */
export interface EndpointShape {
    readonly relaxed?: boolean;
}
/**
 * The endpoint as a parsed URL when it is acceptable, else null: a string of at most 2 048 characters, `https` on the default port,
 * no credentials, no fragment, and a host that is one of `patterns` (exact, or a subdomain of a `*.` pattern). A host name ending in `.`
 * (a rooted name: `fcm.googleapis.com.`, also written `%2e` or `。`, which the URL parser normalises to `.`) is refused: no push
 * service hands out one, and the connection layer would not see the same name as this list. `anyPublicHost`
 * drops the host test only (a self-hosted push service); the net guard still refuses every private address.
 */
export declare function allowedPushEndpoint(endpoint: unknown, patterns: readonly string[], anyPublicHost: boolean, shape?: EndpointShape): URL | null;
/** A short, non-secret name of the service an endpoint belongs to, for traces (never the host name or the path). */
export declare function pushServiceOf(url: URL): string;
