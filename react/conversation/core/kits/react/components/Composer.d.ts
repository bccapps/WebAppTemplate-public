import type { ReactElement } from 'react';
import type { CommandSpec, IntentEntry, SlotEntry } from '../../../facade/esm/index.js';
export interface ComposerShortcut {
    command: string;
    /** The host's label for the shortcut (a menu entry of the app). */
    label: string;
    slots?: Record<string, string>;
}
export interface ComposerProps {
    /** Reason the host locks the field (`conv.composer.locked.<reason>`); nothing is sent while locked. */
    lock?: string;
    intents?: IntentEntry[];
    usedIntents?: string[];
    /** Kind of conversation: restricts the chips in play. */
    kind?: string;
    /** The host's translations of the registry's keys (the same table it gives `project`). */
    translations?: Record<string, string>;
    commands?: CommandSpec[];
    slots?: Record<string, SlotEntry[]>;
    /** A draft the host gives back (after a failure): it replaces the field when it changes. */
    draft?: string;
    /**
     * Keeps the field (text and staged files) per conversation through the `drafts` port: one key, one draft. Default: the id of the
     * conversation of the thread above, else none (nothing is kept).
     */
    draftKey?: string;
    replyTo?: string;
    replyToCard?: string;
    threadId?: string;
    shortcuts?: ComposerShortcut[];
    /** Emit `typing` while the person types (default true). */
    typingEvents?: boolean;
}
/**
 * The field of a conversation. Enter sends, Shift+Enter breaks the line; `/name args` goes out as `command`; a line the core
 * recognises as an intent chip goes out with its `intent` (and « Did you mean: … ? » offers the chip); a phrase the core
 * would run as a command shows a hint (never a decision: the line still goes out as `text`). Lines are never merged and the
 * field is not blocked between two quick lines (the burst is the core's); a locked field says why and sends nothing.
 *
 * Optional, through ports (the composer is complete without any): `mentions` (`@` suggestions, keyboard-driven), `drafts` (the field
 * kept per conversation, in memory by default), `files` (files staged and sent with the message), `suggestions` (the app's chips above the field).
 */
export declare function Composer(props: ComposerProps): ReactElement;
