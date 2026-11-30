/** FIXED, like every HKDF label: a label changed re-labels every `Topic` and `tag` (a pending message of the old topic is no longer replaced). */
export declare const HKDF_LABEL_WEBPUSH_TOPIC = "webpush.topic";
/** The topic and tag key of an app: `deriveKey(master, HKDF_LABEL_WEBPUSH_TOPIC)` (32 bytes). */
export declare function webPushTopicKey(master: Uint8Array): Uint8Array;
/** True for a key long enough to key an HMAC (32 bytes or more). */
export declare const isTopicKey: (key: unknown) => key is Uint8Array;
/** RFC 8030 §5.4: a `Topic` is at most 32 base64url characters; HMAC of the delivery key, so the push service never sees an app id nor can it test a guess. */
export declare const topicOf: (key: Uint8Array, deliveryKey: string) => string;
/** The notification `tag` (what the service worker passes to `showNotification`): a keyed hash too, never the raw delivery key. Stable per key: a re-send replaces the notification on screen. */
export declare const tagOf: (key: Uint8Array, deliveryKey: string) => string;
