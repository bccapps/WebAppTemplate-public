import type { ReactNode } from 'react';
import type { Participant } from '../../facade/esm/index.js';
/** The only inline elements a decoration can become (R1): nothing else an app returns ever reaches the DOM. */
export type DecorationElement = 'mark' | 'span';
/** A piece of a text run the app wants drawn apart (a mention, a highlight): its text, and how it is marked. */
export interface TextDecoration {
    type: DecorationElement;
    /** The exact characters of the run it covers: the decorated pieces must read back as the original run. */
    text: string;
    /** A tone (`mention`, `accent`…) that adds the class `vcc-deco--<tone>`: its colours are `--vcc-deco-<tone>-*` tokens. */
    tone?: string;
    /** An extra class of the app's sheet (letters, digits, `-`, `_` and spaces only; anything else is dropped). */
    className?: string;
    /** Plain-text tooltip. */
    title?: string;
    /** An opaque id (a participant id…) kept as `data-vcc-ref`. */
    ref?: string;
}
/** What a decorator returns for a run: plain strings and decorations, in order. */
export type DecoratedRun = string | TextDecoration;
export interface TextRunContext {
    messageId?: string;
    author?: string;
    /** The text belongs to a message written by the participant who looks. */
    mine: boolean;
    conversationId?: string;
    participants: Participant[];
}
/**
 * The app's decoration of the text of a plan (`slots.textDecorator`): it receives a **plain text run** (never markup, never
 * code) and returns the same characters cut into plain strings and decorations. The kit draws the decorations itself as
 * `<mark>` or `<span>`; a result whose characters do not add up to the run, or that throws, is ignored and the run is drawn
 * as it is, so a decorator can neither add, drop nor reorder text (R1, R2).
 */
export type TextDecorator = (run: string, context: TextRunContext) => DecoratedRun[] | undefined;
/** A run through the app's decorator, kept only when the pieces read back as the run itself; otherwise the run, untouched. */
export declare function decorateRun(run: string, decorator: TextDecorator, context: TextRunContext): ReactNode;
/** The decoration of a text run for the component that draws it, or `undefined` when the app gave no decorator. */
export declare function useDecorate(): ((run: string) => ReactNode) | undefined;
