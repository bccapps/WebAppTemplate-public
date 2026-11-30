/** A peer id and the id of this hub (`instance`): the public name both sides sign (AgentHub hub ids fit: 8-64 of `[A-Za-z0-9._-]`). */
export declare const PEER_ID_SHAPE: RegExp;
export interface AgentPeer {
    /** The peer's id, as it signs it (`x-vcc-agent-peer` and the body's `peer`). */
    readonly id: string;
    /** A display name an administrator gave it: shown first in what its agents say (`<label> / <agent>`). Not a secret. */
    readonly label: string;
    /**
     * Ed25519 public keys, raw 32 bytes in hex (`publicKeyHexFromSpki` converts AgentHub's), current first; two while it rotates.
     * One key belongs to ONE peer: a directory where the same key is listed on two peers makes both unusable (fail closed).
     */
    readonly publicKeys: readonly string[];
    /** `false` = switched off, in both directions (default on). Anything but a boolean makes the entry unusable. */
    readonly enabled?: boolean;
    /** Where to deliver to this peer: the URL `ChannelTarget.address` must equal. Absent = inbound only. Two peers on one URL: a delivery there is refused. */
    readonly endpoint?: string;
    /** The agent ids this peer may speak as (each `AGENT_ID_SHAPE`). Absent = any (its own namespace: a sender ref is keyed by peer AND agent). */
    readonly agents?: readonly string[];
    /**
     * `true` = a gateway pseudo-peer (`fed-gw.<hub>`, `a2a.<key id>`): its transport is authenticated by the HOST (an A2A API key, an opened
     * federation envelope), and its messages come in through the framework's `PreAuthenticatedDoor` only (`parseUpdate` sees `via: 'host'`
     * and `source` = this id). It holds NO public key (`publicKeys` absent or empty: a key and the door would be two authentications of
     * one peer, so such an entry is no peer) and can never pass a signature check, so no signing key lives in the gateway. A peer without
     * this flag is heard through its signature only. Anything but `true` makes the entry unusable.
     */
    readonly preAuthenticated?: true;
}
export interface AgentPeerDirectory {
    peer(id: string): AgentPeer | undefined;
    peerByEndpoint(address: string): AgentPeer | undefined;
    /** EVERY entry of the snapshot, usable or not: the connector checks the whole directory for a key or an endpoint shared by two peers. */
    list(): readonly unknown[];
}
/** A fixed list as a directory (tests, small deployments); a host with a database keeps its own snapshot. */
export declare function staticPeerDirectory(peers: readonly AgentPeer[]): AgentPeerDirectory;
/**
 * A normalized COPY of the peer, only when it is well formed and switched on: a junk entry from the host is no peer (fail
 * closed). `enabled` is a boolean (or absent), `endpoint` a string (or absent), `agents` an array of agent ids (or absent):
 * a string where a list belongs (`'lead,dev'`) would otherwise become a substring allow-list.
 */
export declare function usablePeer(candidate: unknown): AgentPeer | undefined;
/**
 * Looks a peer up in the host's directory. An exception of the host is « no peer »; so is a peer whose public key is also
 * listed on another usable entry (a key vouches for ONE peer: a gateway key copied onto a real peer, or a duplicated record,
 * would let one of them sign as the other), whichever of the two is asked for.
 */
export declare function lookupPeer(directory: AgentPeerDirectory, find: (directory: AgentPeerDirectory) => unknown): AgentPeer | undefined;
/** True when more than one usable peer lists this endpoint (or the directory cannot be read: fail closed). */
export declare function endpointIsAmbiguous(directory: AgentPeerDirectory, address: string): boolean;
