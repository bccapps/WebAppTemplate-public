"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifiedFixture = verifiedFixture;
exports.assertParseRefusesUnverified = assertParseRefusesUnverified;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Test helpers for connector lots (N1-N9). TEST-ONLY and deliberately NOT a package export: it holds the one way to
// brand a body as verified outside `ingest*`. A lot under `connectors/ts/<channel>/` imports it by RELATIVE path
// (`../../core/src/testing.ts`) from its tests; production code never imports it (nothing in `index.ts` does).
const strict_1 = __importDefault(require("node:assert/strict"));
const webhook_js_1 = require("./webhook.js");
/** A fixture's JSON as the `VerifiedUpdate` `parseUpdate` takes. */
function verifiedFixture(body, via = 'webhook', source) {
    return (0, webhook_js_1.brandVerified)(body, via, source);
}
/** What a hostile caller can build without `brandVerified`: the brand symbol copied off a real one, a spread, a look-alike, junk. */
function forgeries(real, body) {
    const [brand] = Object.getOwnPropertySymbols(real);
    const withSymbol = brand === undefined ? {} : { [brand]: true };
    return [{ ...withSymbol, via: 'webhook', body }, { ...real, body }, { via: 'webhook', body }, { body }, body, null, undefined];
}
function produced(connector, update, context) {
    try {
        return connector.parseUpdate(update, context).length;
    }
    catch {
        return 0;
    }
}
/**
 * The conformance check every N lot calls (docs/connectors.md §7, rule (a)): `parseUpdate` refuses an object that is
 * not a `VerifiedUpdate` this package built (it throws, or returns no update), even when it carries a body the
 * connector would parse. `validBody` is a fixture the connector turns into at least one update when verified.
 */
function assertParseRefusesUnverified(connector, context, validBody) {
    const real = (0, webhook_js_1.brandVerified)(validBody, 'webhook');
    strict_1.default.ok((0, webhook_js_1.isVerified)(real), 'the testing brand must be recognised');
    strict_1.default.ok(produced(connector, real, context) > 0, 'validBody must give at least one update when verified');
    for (const forged of forgeries(real, validBody)) {
        strict_1.default.equal(produced(connector, forged, context), 0, 'parseUpdate must refuse an unverified update (check isVerified first)');
    }
}
