"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The contract types are the generated ones (core/bindings/ts, ts-rs): the facade defines no contract type of its own
// (`CoreConfig`, `StepResult`, `CoreError` included, since contract 1.1.0).
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCHEMA_VERSION = exports.CORE_API = void 0;
var contract_js_1 = require("./contract.js");
Object.defineProperty(exports, "CORE_API", { enumerable: true, get: function () { return contract_js_1.CORE_API; } });
Object.defineProperty(exports, "SCHEMA_VERSION", { enumerable: true, get: function () { return contract_js_1.SCHEMA_VERSION; } });
