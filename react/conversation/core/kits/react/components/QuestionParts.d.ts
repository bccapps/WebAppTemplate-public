import type { ReactElement } from 'react';
import type { Phase } from '../ticketState.js';
/**
 * The time left, drawn each tick but never announced each second (R10): the polite status below is filled once, when the
 * card enters `urgent`.
 */
export declare function Countdown({ phase, left }: {
    phase: Phase;
    left: number;
}): ReactElement;
export interface FreeTextProps {
    disabled: boolean;
    /** Sends the text; resolves `true` when the host took it (the field is cleared), `false` otherwise (the text stays). */
    onSubmit: (text: string) => Promise<boolean>;
}
/** The free-text answer of a question (`allowFreeText`): sent as `text { replyToCard }`, by a gesture on the form only. */
export declare function FreeText({ disabled, onSubmit }: FreeTextProps): ReactElement;
