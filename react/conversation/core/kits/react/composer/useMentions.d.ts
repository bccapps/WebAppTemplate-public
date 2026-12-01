import type { KeyboardEvent } from 'react';
import type { MentionContext, MentionSuggestion, MentionsPort } from '../types.js';
/** Most suggestions shown at once. */
export declare const MENTION_MAX = 8;
export interface MentionsInput {
    port: MentionsPort | undefined;
    text: string;
    caret: number;
    context: MentionContext;
    /** The field's new text and caret once a suggestion is chosen. */
    onPick: (text: string, caret: number) => void;
}
export interface Mentions {
    open: boolean;
    items: MentionSuggestion[];
    active: number;
    listId: string;
    optionId: (index: number) => string;
    choose: (index: number) => void;
    /** Handles the keys of an open list; `true` when the key was taken (the caller prevents its default). */
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
}
/**
 * The `@` suggestions of the composer: asks the `mentions` port for the text typed after the `@` at the caret, keeps the answer in
 * order, and handles ArrowDown / ArrowUp (wrapping), Enter or Tab (choose), Escape (close until the token changes).
 */
export declare function useMentions({ port, text, caret, context, onPick }: MentionsInput): Mentions;
