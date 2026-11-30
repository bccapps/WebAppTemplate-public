/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Mac`: sign a button payload (the `ix:<cardKey>:<index>` format of vx-public); the key stays with the host.
 *
 * The four `Mac*` structs are port shapes reserved for the host's side (a connector signing the buttons it
 * delivers, checking those pressed, `kits/nest`): the engine has no `mac*` action or event, the core never sees a
 * signature (`press.cardRef` arrives resolved, docs/contract.md §3.7).
 */
export type MacSignRequest = {
    requestId: number;
    payload: string;
};
