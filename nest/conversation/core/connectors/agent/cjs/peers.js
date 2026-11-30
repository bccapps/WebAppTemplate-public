"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PEER_ID_SHAPE = void 0;
Object.defineProperty(exports, "staticPeerDirectory", { enumerable: true, get: function () { return staticPeerDirectory; } });
Object.defineProperty(exports, "usablePeer", { enumerable: true, get: function () { return usablePeer; } });
Object.defineProperty(exports, "lookupPeer", { enumerable: true, get: function () { return lookupPeer; } });
Object.defineProperty(exports, "endpointIsAmbiguous", { enumerable: true, get: function () { return endpointIsAmbiguous; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The peers an instance talks to (the host's directory, docs/connectors.md N9): who they are, which public keys vouch for
// them, where to deliver to them, and which agents they may speak as. The directory is SYNCHRONOUS (`verifyWebhook` is):
// the host keeps an in-memory snapshot and refreshes it when an administrator changes a peer; a removed or switched-off
// peer stops being heard and stops being written to at the next call (the kill switch of AgentHub federation).
const ids_js_1 = require("./ids.js");
const signature_js_1 = require("./signature.js");
/** A peer id and the id of this hub (`instance`): the public name both sides sign (AgentHub hub ids fit: 8-64 of `[A-Za-z0-9._-]`). */
exports.PEER_ID_SHAPE = /^[A-Za-z0-9._-]{3,64}$/;
/** A fixed list as a directory (tests, small deployments); a host with a database keeps its own snapshot. */
function staticPeerDirectory(peers) {
    return {
        peer: (id) => peers.find((peer) => peer.id === id),
        peerByEndpoint: (address) => peers.find((peer) => peer.endpoint !== undefined && peer.endpoint === address),
        list: () => peers,
    };
}
/**
 * A normalized COPY of the peer, only when it is well formed and switched on: a junk entry from the host is no peer (fail
 * closed). `enabled` is a boolean (or absent), `endpoint` a string (or absent), `agents` an array of agent ids (or absent):
 * a string where a list belongs (`'lead,dev'`) would otherwise become a substring allow-list.
 */
function usablePeer(candidate) {
    if (typeof candidate !== 'object' || candidate === null)
        return undefined;
    const { id, label, publicKeys, enabled, endpoint, agents, preAuthenticated } = candidate;
    if (typeof id !== 'string' || !exports.PEER_ID_SHAPE.test(id) || typeof label !== 'string')
        return undefined;
    if (enabled !== undefined && enabled !== true)
        return undefined;
    if (endpoint !== undefined && typeof endpoint !== 'string')
        return undefined;
    if (preAuthenticated !== undefined && preAuthenticated !== true)
        return undefined;
    if (!usableKeys(publicKeys, preAuthenticated === true))
        return undefined;
    if (agents !== undefined && !(Array.isArray(agents) && agents.every((agent) => typeof agent === 'string' && ids_js_1.AGENT_ID_SHAPE.test(agent))))
        return undefined;
    return {
        id, label, publicKeys: preAuthenticated === true ? [] : [...publicKeys],
        ...(endpoint === undefined ? {} : { endpoint }), ...(agents === undefined ? {} : { agents: [...agents] }),
        ...(preAuthenticated === true ? { preAuthenticated: true } : {}),
    };
}
/** A signed peer holds 1 to `MAX_PEER_KEYS` public keys; a pre-authenticated one holds none (absent or an empty list). */
function usableKeys(publicKeys, preAuthenticated) {
    if (preAuthenticated)
        return publicKeys === undefined || (Array.isArray(publicKeys) && publicKeys.length === 0);
    return Array.isArray(publicKeys) && publicKeys.length > 0 && publicKeys.length <= signature_js_1.MAX_PEER_KEYS && publicKeys.every(signature_js_1.isPublicKeyHex);
}
function usablePeers(directory) {
    return directory.list().flatMap((entry) => usablePeer(entry) ?? []);
}
const holdsAny = (peer, keys) => peer.publicKeys.some((key) => keys.has(key.toLowerCase()));
/**
 * Looks a peer up in the host's directory. An exception of the host is « no peer »; so is a peer whose public key is also
 * listed on another usable entry (a key vouches for ONE peer: a gateway key copied onto a real peer, or a duplicated record,
 * would let one of them sign as the other), whichever of the two is asked for.
 */
function lookupPeer(directory, find) {
    try {
        const peer = usablePeer(find(directory));
        if (peer === undefined)
            return undefined;
        const keys = new Set(peer.publicKeys.map((key) => key.toLowerCase()));
        return usablePeers(directory).filter((other) => holdsAny(other, keys)).length > 1 ? undefined : peer;
    }
    catch {
        return undefined;
    }
}
/** True when more than one usable peer lists this endpoint (or the directory cannot be read: fail closed). */
function endpointIsAmbiguous(directory, address) {
    try {
        return usablePeers(directory).filter((peer) => peer.endpoint === address).length > 1;
    }
    catch {
        return true;
    }
}
