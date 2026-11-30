"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCHEMA_VERSION = exports.CORE_API = exports.util = exports.ConversationCore = exports.IncompatibleCoreApi = exports.ConversationCoreError = exports.coreVersions = exports.initConversationCore = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var glue_js_1 = require("./glue.js");
Object.defineProperty(exports, "initConversationCore", { enumerable: true, get: function () { return glue_js_1.initConversationCore; } });
Object.defineProperty(exports, "coreVersions", { enumerable: true, get: function () { return glue_js_1.coreVersions; } });
var errors_js_1 = require("./errors.js");
Object.defineProperty(exports, "ConversationCoreError", { enumerable: true, get: function () { return errors_js_1.ConversationCoreError; } });
Object.defineProperty(exports, "IncompatibleCoreApi", { enumerable: true, get: function () { return errors_js_1.IncompatibleCoreApi; } });
var conversation_js_1 = require("./conversation.js");
Object.defineProperty(exports, "ConversationCore", { enumerable: true, get: function () { return conversation_js_1.ConversationCore; } });
var util_js_1 = require("./util.js");
Object.defineProperty(exports, "util", { enumerable: true, get: function () { return util_js_1.util; } });
var types_js_1 = require("./types.js");
Object.defineProperty(exports, "CORE_API", { enumerable: true, get: function () { return types_js_1.CORE_API; } });
Object.defineProperty(exports, "SCHEMA_VERSION", { enumerable: true, get: function () { return types_js_1.SCHEMA_VERSION; } });
