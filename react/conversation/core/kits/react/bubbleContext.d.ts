import type { BubbleTone } from './tone.js';
/** What the text drawn inside a bubble knows about it (the decorator's context). Absent outside a bubble (a question, a notice). */
export interface BubbleContextValue {
    messageId: string;
    author: string;
    tone: BubbleTone;
    mine: boolean;
}
export declare const BubbleContext: import("react").Context<BubbleContextValue | null>;
export declare function useBubble(): BubbleContextValue | null;
