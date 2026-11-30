/** What the host trusts besides this process's own user: both are explicit, none is guessed. */
export interface SocketTrust {
    /** A user id (the dedicated daemon user) whose ownership of the socket and its folder is accepted. */
    readonly trustedOwnerUid?: number;
    /** A group id whose members may write to the socket and its folder (never any other group, never "others"). */
    readonly trustedGid?: number;
}
/** The part of a `Stats` the rules read (a plain object in the tests of the rules). */
export interface EntryStat {
    readonly uid: number;
    readonly gid: number;
    readonly mode: number;
}
/** Throws (without echoing anything) when a trust option is not a user or group id. */
export declare function checkTrust(trust: SocketTrust): void;
/** The socket file or its folder: owned by `uid` or the trusted owner; written by no other and by a group only when it is the trusted one. */
export declare function isTrustedEntry(stat: EntryStat, trust: SocketTrust, uid: number | undefined): boolean;
/** True when a folder others can write to has the sticky bit (they cannot rename or remove what they do not own). */
export declare function isSafeAncestor(stat: EntryStat): boolean;
/** True when `path` is a socket under the rules above; false for anything else, and for anything that cannot be read. */
export declare function isSafeUnixSocket(path: string, trust?: SocketTrust): boolean;
