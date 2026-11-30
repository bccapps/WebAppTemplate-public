"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "checkTrust", { enumerable: true, get: function () { return checkTrust; } });
Object.defineProperty(exports, "isTrustedEntry", { enumerable: true, get: function () { return isTrustedEntry; } });
Object.defineProperty(exports, "isSafeAncestor", { enumerable: true, get: function () { return isSafeAncestor; } });
Object.defineProperty(exports, "isSafeUnixSocket", { enumerable: true, get: function () { return isSafeUnixSocket; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Who may be on the other end of the daemon's Unix socket: whoever can write to the socket file (or replace it, by writing to its
// folder or to a folder above it) can send as the account and read its messages. The rules, checked at every connection:
//  - the socket is a socket (not a link), and it and its folder belong to THIS process's user, or to `trustedOwnerUid` (a dedicated
//    daemon user the host named on purpose); anybody else's file is refused;
//  - nobody but the owner may write to the socket or its folder, except the GROUP `trustedGid` the host named (a daemon user and a
//    hub user sharing one group: folder 0750, socket 0660); no other group, and NEVER the "others" write bit;
//  - no folder from the socket's folder up to the root may be writable by others without the sticky bit (anybody could rename the
//    folder away and put their own in its place). The path is resolved first, so a link in it is judged by where it leads.
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const OTHERS_WRITE = 0o002;
const GROUP_WRITE = 0o020;
const STICKY = 0o1000;
const isId = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0;
/** Throws (without echoing anything) when a trust option is not a user or group id. */
function checkTrust(trust) {
    if (trust.trustedOwnerUid !== undefined && !isId(trust.trustedOwnerUid))
        throw new Error('signal socket: trustedOwnerUid is a user id (a non-negative integer)');
    if (trust.trustedGid !== undefined && !isId(trust.trustedGid))
        throw new Error('signal socket: trustedGid is a group id (a non-negative integer)');
}
/** The socket file or its folder: owned by `uid` or the trusted owner; written by no other and by a group only when it is the trusted one. */
function isTrustedEntry(stat, trust, uid) {
    const owned = uid === undefined || stat.uid === uid || (trust.trustedOwnerUid !== undefined && stat.uid === trust.trustedOwnerUid);
    const groupOk = (stat.mode & GROUP_WRITE) === 0 || (trust.trustedGid !== undefined && stat.gid === trust.trustedGid);
    return owned && groupOk && (stat.mode & OTHERS_WRITE) === 0;
}
/** True when a folder others can write to has the sticky bit (they cannot rename or remove what they do not own). */
function isSafeAncestor(stat) {
    return (stat.mode & OTHERS_WRITE) === 0 || (stat.mode & STICKY) !== 0;
}
/** The folders from `directory` (resolved) up to the root, each judged by `isSafeAncestor`. */
function ancestorsSafe(directory) {
    for (let current = directory;; current = (0, node_path_1.dirname)(current)) {
        if (!isSafeAncestor((0, node_fs_1.lstatSync)(current)))
            return false;
        if ((0, node_path_1.dirname)(current) === current)
            return true;
    }
}
/** True when `path` is a socket under the rules above; false for anything else, and for anything that cannot be read. */
function isSafeUnixSocket(path, trust = {}) {
    try {
        const uid = process.getuid?.();
        const socket = (0, node_fs_1.lstatSync)(path);
        const directory = (0, node_fs_1.lstatSync)((0, node_path_1.dirname)(path));
        if (!socket.isSocket() || !directory.isDirectory() || !isTrustedEntry(socket, trust, uid) || !isTrustedEntry(directory, trust, uid))
            return false;
        return ancestorsSafe((0, node_fs_1.realpathSync)((0, node_path_1.dirname)(path)));
    }
    catch {
        return false;
    }
}
