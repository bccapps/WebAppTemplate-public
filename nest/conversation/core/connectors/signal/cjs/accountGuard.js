"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The in-memory « the daemon speaks as ANOTHER account than the configured one » flag of a `single`-account setup (a connector with an
// `expectedAccount`). The poll line RAISES it when a notification names another account; a notification naming the expected account,
// with no foreign one in the same batch, CONFIRMS it away. While it is raised the connector refuses every send (`ACCOUNT_MISMATCH`): a
// send goes out under whatever number the daemon speaks as. A host whose send and poll lines are two connectors of one account hands the
// SAME guard to both (`SignalConnectorOptions.accountGuard`). A fresh guard is clear: before the first notification nothing can be
// verified (a single-account daemon names its account only in what it receives). Like the captcha guard it lives in one process.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignalAccountGuard = void 0;
class SignalAccountGuard {
    #mismatched = false;
    /** True while a notification named another account and none has named the expected one since. */
    get mismatched() {
        return this.#mismatched;
    }
    raise() {
        this.#mismatched = true;
    }
    confirm() {
        this.#mismatched = false;
    }
}
Object.defineProperty(exports, "SignalAccountGuard", { enumerable: true, get: function () { return SignalAccountGuard; } });
