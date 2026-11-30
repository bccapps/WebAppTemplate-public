"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CORE_SCHEMA_RANGE = void 0;
exports.isSchemaAccepted = isSchemaAccepted;
exports.assertSchemaAccepted = assertSchemaAccepted;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const errors_1 = require("../util/errors");
/** The `SCHEMA_VERSION` range this kit accepts (kits/CONTRACT.md §1: `>= coreSchemaMin` and the same major). */
exports.CORE_SCHEMA_RANGE = '>=1.3.0 <2.0.0';
const MIN = [1, 3, 0];
const MAJOR = 1;
function parse(version) {
    const match = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(version);
    if (match === null)
        return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}
/** Whether `version` is inside `CORE_SCHEMA_RANGE` (a version that does not parse is outside). */
function isSchemaAccepted(version) {
    const parsed = parse(version);
    if (parsed === null || parsed[0] !== MAJOR)
        return false;
    if (parsed[1] !== MIN[1])
        return parsed[1] > MIN[1];
    return parsed[2] >= MIN[2];
}
/** Throws `SchemaRefusedError` (`conv.kit.schemaRefused`) outside the range; called before any port is used. */
function assertSchemaAccepted(found) {
    if (!isSchemaAccepted(found))
        throw new errors_1.SchemaRefusedError(exports.CORE_SCHEMA_RANGE, found);
}
