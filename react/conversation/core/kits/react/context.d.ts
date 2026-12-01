import type { ComponentType } from 'react';
import type { Message, MessagePart, Participant, RenderButton, RenderPlan } from '../../facade/esm/index.js';
import type { TextDecorator } from './decorate.js';
import type { Translate } from './i18n.js';
import type { SkinSpec } from './skinTypes.js';
import type { BubbleTone } from './tone.js';
import type { Answerable, DraftsPort, KitPorts, MessageItem } from './types.js';
/** What an app's card slot receives: the same inputs as `ActionCard` (contract §2.4), and no way to add or remove an action. */
export interface CardSlotProps {
    cardType: string;
    part: MessagePart | undefined;
    plan: RenderPlan;
    buttons: RenderButton[];
    answerable: Answerable;
    busy: boolean;
    /** Emits the same `press` the default card emits for this button of the plan. */
    press(button: RenderButton): void;
}
/** What a bubble slot receives: the message, its plan, how it is drawn for the reader, and the host's marks. */
export interface BubbleSlotProps {
    item: MessageItem;
    message: Message;
    plan: RenderPlan;
    tone: BubbleTone;
    /** The message was written by the participant who looks. */
    mine: boolean;
    /** The message was deleted: its body is the « deleted » line (a slot usually draws nothing then). */
    deleted: boolean;
}
/**
 * Places around the body of every bubble (contract §2.4): `header` between the author line and the body (a provenance chip, a reply
 * quote), `aside` right after the body, as an `<aside>` (reactions, side marks), `footer` after the states and gestures. A
 * slot reads the thread with `useThread()`; a gesture it offers leaves through `useEmit()` (a contract input, R6).
 */
export interface BubbleSlots {
    header?: ComponentType<BubbleSlotProps>;
    aside?: ComponentType<BubbleSlotProps>;
    footer?: ComponentType<BubbleSlotProps>;
}
/** App-owned renderings (contract §2.4): a rich card by `cardType`, the places of a bubble, the decoration of text runs. The level-1 conformance is judged without any. */
export interface KitSlots {
    cards?: Record<string, ComponentType<CardSlotProps>>;
    bubble?: BubbleSlots;
    /** Draws parts of the plan's text apart (mentions…) without being able to change a character of it: see `TextDecorator`. */
    textDecorator?: TextDecorator;
}
export interface KitContextValue {
    ports: KitPorts;
    skin: SkinSpec;
    t: Translate;
    slots: KitSlots;
    /** The host's `drafts` port, or the provider's own in-memory store. */
    drafts: DraftsPort;
}
export declare const KitContext: import("react").Context<KitContextValue | null>;
export declare function useKit(): KitContextValue;
/** What the thread tells the components below it: who is talking and who looks (names are host data). */
export interface ThreadContextValue {
    conversationId?: string;
    participants: Participant[];
    selfId?: string;
}
export declare const ThreadContext: import("react").Context<ThreadContextValue>;
export declare function useThread(): ThreadContextValue;
/** Display name of a participant (host data, rendered as text); `undefined` when unknown. */
export declare function findName(participants: Participant[], id: string): string | undefined;
/** Display name, the id when the participant is unknown. */
export declare function participantName(participants: Participant[], id: string): string;
