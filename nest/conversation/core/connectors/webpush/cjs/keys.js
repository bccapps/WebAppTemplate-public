"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tagOf = exports.topicOf = exports.isTopicKey = exports.HKDF_LABEL_WEBPUSH_TOPIC = void 0;
Object.defineProperty(exports, "webPushTopicKey", { enumerable: true, get: function () { return webPushTopicKey; } });
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The one key of the connector: it keys the `Topic` header and the notification `tag` (both are keyed hashes of the delivery key).
// Derived like the framework's own purpose keys (docs/connectors.md §4): `deriveKey(master, label)`, HKDF-SHA256, distinct from every
// other label, so it never verifies or collides with a button MAC, a handle or a channel ref.
const index_js_1 = require("../../core/cjs/index.js");
/** FIXED, like every HKDF label: a label changed re-labels every `Topic` and `tag` (a pending message of the old topic is no longer replaced). */
exports.HKDF_LABEL_WEBPUSH_TOPIC = 'webpush.topic';
const MIN_KEY_BYTES = 32;
const TOKEN_CHARS = 32;
/** The topic and tag key of an app: `deriveKey(master, HKDF_LABEL_WEBPUSH_TOPIC)` (32 bytes). */
function webPushTopicKey(master) {
    return (0, index_js_1.deriveKey)(master, exports.HKDF_LABEL_WEBPUSH_TOPIC);
}
/** True for a key long enough to key an HMAC (32 bytes or more). */
const isTopicKey = (key) => key instanceof Uint8Array && key.length >= MIN_KEY_BYTES;
Object.defineProperty(exports, "isTopicKey", { enumerable: true, get: function () { return isTopicKey; } });
const token = (key, purpose, deliveryKey) => (0, index_js_1.hmacBase64url)(key, `vcc.webpush.${purpose}\0${deliveryKey}`).slice(0, TOKEN_CHARS);
/** RFC 8030 §5.4: a `Topic` is at most 32 base64url characters; HMAC of the delivery key, so the push service never sees an app id nor can it test a guess. */
const topicOf = (key, deliveryKey) => token(key, 'topic', deliveryKey);
Object.defineProperty(exports, "topicOf", { enumerable: true, get: function () { return topicOf; } });
/** The notification `tag` (what the service worker passes to `showNotification`): a keyed hash too, never the raw delivery key. Stable per key: a re-send replaces the notification on screen. */
const tagOf = (key, deliveryKey) => token(key, 'tag', deliveryKey);
Object.defineProperty(exports, "tagOf", { enumerable: true, get: function () { return tagOf; } });
