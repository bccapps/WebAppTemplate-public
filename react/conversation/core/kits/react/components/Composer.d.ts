import type { ReactElement, ReactNode, Ref } from 'react';
import type { CommandSpec, IntentEntry, SlotEntry } from '../../../facade/esm/index.js';
import type { ComposerEdit, ComposerHandle } from '../types.js';
export interface ComposerShortcut {
    command: string;
    /** The host's label for the shortcut (a menu entry of the app). */
    label: string;
    slots?: Record<string, string>;
}
/** What the composer does with the typing signal (`ComposerProps.typing`). */
export interface TypingOptions {
    /**
     * While the person keeps typing, `typing { active: true }` is sent again at this interval (host clock, milliseconds), after the first
     * one, until the quiet moment sends `false`: for a host whose peers show « writing… » for a few seconds only. Default: sent once.
     */
    repeatMs?: number;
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
    /**
     * The commands the core may recognise in a phrase (the hint « Command recognised »). `false`: the composer reads no command at all:
     * a line that starts with `/` goes out as a plain `text`, as typed, and no command hint shows. Default: `/name args` is a command.
     */
    commands?: CommandSpec[] | false;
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
    /** Emit `typing` while the person types (default true; never while an edit is open). */
    typingEvents?: boolean;
    /** How the typing signal behaves while `typingEvents` is on (repeat interval). Default: sent once until the quiet moment. */
    typing?: TypingOptions;
    /** A line of the app above the field, between the offers and the field: the quote of the message being answered, drawn by the app (wrapped in `.vcc-composer__quote`). */
    quote?: ReactNode;
    /** A line of the app under the field (and its counter and staged files): a hint, a note about the field, drawn by the app (wrapped in `.vcc-composer__note`). */
    note?: ReactNode;
    /** What the app can do with the field (focus it, read it, replace it, clear it): `ref={…}` gets a `ComposerHandle`. */
    ref?: Ref<ComposerHandle>;
    /** The longest text the field takes (UTF-16 units, like the field itself); a counter shows near the limit and Send waits past it. Default: none. */
    maxLength?: number;
    /**
     * Edit mode: the field shows this message's text (the field and the staged files it held come back when the edit closes, drafts are
     * paused meanwhile), the button reads « Save », and the output is `edit { target, text }`, never a `text` or a command. No intent
     * chips, offers, hints, typing signal, files or shortcuts while it is open.
     */
    edit?: ComposerEdit;
    /** Escape in the field (when no mention list is open and no edit is: the edit's `onCancel` takes it then), e.g. to leave a quote. */
    onEscape?: () => void;
    /** ArrowUp in an empty field (not while an edit is open), e.g. to open the last own message in edit mode. */
    onArrowUpEmpty?: () => void;
}
/**
 * The field of a conversation. Enter sends, Shift+Enter breaks the line; `/name args` goes out as `command`; a line the core
 * recognises as an intent chip goes out with its `intent` (and « Did you mean: … ? » offers the chip); a phrase the core
 * would run as a command shows a hint (never a decision: the line still goes out as `text`). Lines are never merged and the
 * field is not blocked between two quick lines (the burst is the core's); a locked field says why and sends nothing.
 *
 * Optional, through ports (the composer is complete without any): `mentions` (`@` suggestions, keyboard-driven), `drafts` (the field
 * kept per conversation, in memory by default), `files` (files staged and sent with the message: per-file state, one grouped send),
 * `suggestions` (the app's chips above the field, fed by the typed text). Optional, through props: `edit` (edit mode), `maxLength`,
 * `onEscape`, `onArrowUpEmpty`, `commands: false` (no `/` command), `typing.repeatMs`, `quote` and `note` (lines of the app above and
 * under the field), and a `ref` that focuses, reads and replaces the field.
 */
export declare function Composer(props: ComposerProps): ReactElement;
