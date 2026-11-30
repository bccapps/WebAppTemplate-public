import type { RenderButton } from '../../facade/esm/index.js';
export interface PressIds {
    /** The id of the message the plan belongs to (the `cardRef` of a button whose source is a part). */
    messageId?: string | undefined;
    /** The id of the ticket (the `cardRef` of a button whose source is the question). */
    ticketId?: string | undefined;
}
/**
 * The `cardRef` of a press, by the single rule of docs/inbound.md §3: a question button names the ticket, a message-part
 * button names the message (the host resolves the part), never the `ref` of a block. A button without `source` (a plan of
 * a core older than 1.3) uses the id of what the plan belongs to; a source this kit does not know routes nowhere (R7).
 */
export declare function cardRefOf(button: RenderButton, ids: PressIds): string | null;
export interface PressState {
    /** `cardRef:index` of the press in flight, `null` when none. */
    busyKey: string | null;
    /** The host's code of the last failed press (shown as `conv.question.error`). */
    error: string | null;
    press(button: RenderButton, position: number): void;
    /** Frees a control held after a success (the ticket it answered has just been closed). */
    release(): void;
}
/**
 * The press of a plan button: one answer in flight at a time (R4), the failure kept for display. With `hold`, a success leaves
 * the control busy (a question waits for its closing ticket, then `release`); otherwise it is released at once.
 */
export declare function usePress(messageId: string | undefined, ticketId: string | undefined, hold: boolean): PressState;
