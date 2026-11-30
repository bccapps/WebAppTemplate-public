"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The push services a subscription endpoint may point at. A browser's `PushSubscription.endpoint` is a URL of its vendor's push
// service; a user could post any `https` URL instead (a blind POST relay, a probe of the internal network). Adapted from
// `nest/interaction/pure/pushHosts.ts` of vx-public (same default list, same pattern grammar); the net guard at connection time
// (`guardedHttpClient`) still judges every address the host name resolves to.
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_ENDPOINT_CHARS = exports.DEFAULT_PUSH_HOSTS = void 0;
Object.defineProperty(exports, "pushHostPatterns", { enumerable: true, get: function () { return pushHostPatterns; } });
Object.defineProperty(exports, "allowedPushEndpoint", { enumerable: true, get: function () { return allowedPushEndpoint; } });
Object.defineProperty(exports, "pushServiceOf", { enumerable: true, get: function () { return pushServiceOf; } });
/**
 * Chrome, Edge-Chromium, Opera, Samsung (Firebase Cloud Messaging), Firefox (Mozilla autopush), legacy Edge / Windows (WNS),
 * Safari (`web.push.apple.com`). `*.` = any subdomain (not the domain itself).
 */
exports.DEFAULT_PUSH_HOSTS = ['fcm.googleapis.com', '*.push.services.mozilla.com', '*.notify.windows.com', '*.push.apple.com'];
const PATTERN = /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
/** Longest endpoint accepted (the same bound as the net guard's URL rule). */
exports.MAX_ENDPOINT_CHARS = 2048;
/** The default list plus the app's extra hosts (lower-cased); throws on a malformed one (an installation error, never a delivery one). */
function pushHostPatterns(extra) {
    const out = new Set(exports.DEFAULT_PUSH_HOSTS);
    for (const raw of extra ?? []) {
        const pattern = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!PATTERN.test(pattern))
            throw new Error('WebPushConnector: a push host must be a host name or *.domain');
        out.add(pattern);
    }
    return [...out];
}
function hostMatches(host, pattern) {
    return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern;
}
/**
 * The endpoint as a parsed URL when it is acceptable, else null: a string of at most 2 048 characters, `https` on the default port,
 * no credentials, no fragment, and a host that is one of `patterns` (exact, or a subdomain of a `*.` pattern). A host name ending in `.`
 * (a rooted name: `fcm.googleapis.com.`, also written `%2e` or `。`, which the URL parser normalises to `.`) is refused: no push
 * service hands out one, and the connection layer would not see the same name as this list. `anyPublicHost`
 * drops the host test only (a self-hosted push service); the net guard still refuses every private address.
 */
function allowedPushEndpoint(endpoint, patterns, anyPublicHost, shape = {}) {
    if (typeof endpoint !== 'string' || endpoint.length > exports.MAX_ENDPOINT_CHARS)
        return null;
    let url;
    try {
        url = new URL(endpoint);
    }
    catch {
        return null;
    }
    if (url.username !== '' || url.password !== '' || url.hash !== '')
        return null;
    if (shape.relaxed !== true && (url.protocol !== 'https:' || url.port !== ''))
        return null;
    const host = url.hostname.toLowerCase();
    if (host.endsWith('.'))
        return null;
    return anyPublicHost || patterns.some((pattern) => hostMatches(host, pattern)) ? url : null;
}
/** A short, non-secret name of the service an endpoint belongs to, for traces (never the host name or the path). */
function pushServiceOf(url) {
    const host = url.hostname.toLowerCase();
    if (host === 'fcm.googleapis.com')
        return 'fcm';
    if (host.endsWith('.push.services.mozilla.com'))
        return 'mozilla';
    if (host.endsWith('.notify.windows.com'))
        return 'windows';
    if (host.endsWith('.push.apple.com'))
        return 'apple';
    return 'other';
}
