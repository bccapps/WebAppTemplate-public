/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export declare class SignalAccountGuard {
    #private;
    /** True while a notification named another account and none has named the expected one since. */
    get mismatched(): boolean;
    raise(): void;
    confirm(): void;
}
