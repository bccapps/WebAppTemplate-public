import type { ReactElement } from 'react';
import type { Participant, RenderPlan, Ticket } from '../../../facade/esm/index.js';
import type { Answerable } from '../types.js';
export interface QuestionCardProps {
    ticket: Ticket;
    /** The plan of the ticket (`util project` with `ProjectInput::ticket`): its question while open, its outcome once closed. */
    plan: RenderPlan;
    answerable?: Answerable;
    presentation?: 'inline' | 'modal';
    /** Modal only: whether it is shown (the app decides when to open it). */
    open?: boolean;
    onClose?: () => void;
    /** Names of the participants (host data); defaults to the enclosing thread's. */
    participants?: Participant[];
}
/**
 * A question of the app, inline or in a modal (the same component, contract §2): the summary, a countdown on the host's clock
 * (`urgent` under a minute, announced politely once), the actions, an optional free-text field, and, once the ticket is closed
 * here or elsewhere, the outcome in place of the actions. An answer in flight shows « sending », disables every action and
 * blocks the frame's close (R4); nothing answers without a gesture (R5); a question this surface cannot answer shows the
 * channels that can (R3).
 */
export declare function QuestionCard(props: QuestionCardProps): ReactElement | null;
