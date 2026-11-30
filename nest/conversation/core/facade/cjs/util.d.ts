import type { UtilRequest, UtilResponse } from './types.js';
/**
 * The stateless functions of the core (`project` today): the request goes in as JSON, the response comes back typed.
 * A `{ "fn": "error" }` answer is thrown as a `ConversationCoreError` carrying the core's code and message.
 */
export declare function util(request: UtilRequest): UtilResponse;
