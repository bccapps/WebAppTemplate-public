import type { ComponentType } from 'react';
import type { MessagePart, Participant, RenderButton, RenderPlan } from '../../facade/esm/index.js';
import type { Translate } from './i18n.js';
import type { SkinSpec } from './skinTypes.js';
import type { Answerable, KitPorts } from './types.js';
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
/** App-owned renderings (contract §2.4): a rich card by `cardType`. The level-1 conformance is judged without any. */
export interface KitSlots {
    cards?: Record<string, ComponentType<CardSlotProps>>;
}
export interface KitContextValue {
    ports: KitPorts;
    skin: SkinSpec;
    t: Translate;
    slots: KitSlots;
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
