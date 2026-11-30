import type { ReactElement } from 'react';
import type { IntentEntry, RenderButton } from '../../../facade/esm/index.js';
import type { BlockEnv } from '../render/env.js';
export interface IntentChipsProps {
    /** The app's intent registry (`IntentEntry[]`), chips are drawn in the order of `util orderIntents`. */
    entries: IntentEntry[];
    /** Ids already sent (dimmed, still usable). */
    used: string[];
    /** The kind of conversation (restricts the chips in play, as the core does). */
    kind?: string;
    threadId?: string;
    replyTo?: string;
    onSent?: (intentId: string) => void;
}
export interface ChoiceChipsProps {
    /** The plan's `choices` part: its prompt (a text of the plan), and the plan's buttons for it. */
    prompt?: string | undefined;
    buttons?: RenderButton[];
    env?: BlockEnv;
    /** The intent chips of the composer. */
    intents?: IntentChipsProps;
}
/**
 * The options of a message (`press { cardRef, actionIndex }`, from the plan's buttons) and the intent chips (`text { text,
 * intent }`). A chip already used is dimmed and says so; a press in flight disables the others.
 */
export declare function ChoiceChips({ prompt, buttons, env, intents }: ChoiceChipsProps): ReactElement;
