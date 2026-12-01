/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement, ReactNode } from 'react';
import type { InboundInput, Message, Notice, ProfileRef, ProjectInput, RenderPlan, Text, Ticket, UtilRequest, UtilResponse } from '../../facade/esm/index.js';
export type MaybePromise<T> = T | Promise<T>;
/** The skins of the kit: one component tree, the skin picks the profile, the leaf primitives and the token table. */
export type SkinId = 'web' | 'scene';
/** What a kit hands to the host (contract §2.2): a contract input with its send id, or a focus. Never the envelope. */
export type KitOutput = {
    input: InboundInput;
    sendId: string;
} | {
    focus: {
        target?: string;
    };
};
/** The host's answer to `dispatch`: `code` is a contract `RejectReason` or an app code (`^[A-Za-z0-9_.:-]{1,64}$`). */
export type DispatchResult = {
    ok: true;
} | {
    ok: false;
    code: string;
};
/** A plan with the core schema version it comes from (contract §1: the one a remote server returns, not a local facade's). */
export interface ProjectResult {
    plan: RenderPlan;
    schemaVersion: string;
}
export interface I18nPort {
    lang: string;
    /** The app's text for a catalogue id, or `undefined` (or the id itself) when it has none: the kit catalogue answers then. */
    t?(id: string, params?: Record<string, string | number>): string | undefined;
    /** The app's rendering of a contract `Text` (a label of an intent or an action): the kit never translates a key itself (R2). */
    text?(text: Text): string;
}
/** Time of the host's timeline (the clock that stamps the core events `t`, milliseconds). Never `Date.now()` in a component. */
export interface ClockPort {
    now(): number;
    /** Calls `listener` about every `intervalMs` until the returned function is called. */
    subscribe(listener: () => void, intervalMs: number): () => void;
}
export interface FrameProps {
    title: string;
    busy: boolean;
    onClose: () => void;
    children: ReactNode;
}
/** The frame of a modal (MUI `Dialog`, `PixelDialog`…): `busy` blocks the cross, Escape and the backdrop. */
export type FramePort = (props: FrameProps) => ReactElement | null;
export interface PickedAttachment {
    ref: string;
    mime: string;
    name: string;
    size: number;
}
export interface AttachmentsPort {
    /** Opens the file behind an opaque `ref` (the files stay with the host). */
    open(ref: string): void;
    preview?(ref: string): void;
    /** Lets the person pick and upload a file: the host answers with the opaque reference, or `null` when nothing was picked. */
    pick?(): Promise<PickedAttachment | null>;
}
/** The files the person staged in the composer, sent with the message; the app uploads and owns them (opaque `ref`s). */
export interface FilesPort {
    /** Opens the app's picker and uploads what was chosen: the file(s) as opaque references, or `null` (or `[]`) when nothing was picked. */
    pick(): Promise<PickedAttachment | PickedAttachment[] | null>;
    /** The person removed a staged file before sending: the app may delete its upload. A failure changes nothing for the person. */
    remove?(file: PickedAttachment): MaybePromise<void>;
    /** Most files that can be staged at once; default: no limit. */
    maxFiles?: number;
}
/** A person (or anything the app can name in a message) offered after an `@` in the composer. */
export interface MentionSuggestion {
    id: string;
    /** Drawn in the list (host data, as text). */
    label: string;
    /** A second line (a role, an address), drawn as text. */
    detail?: string;
    /** What replaces the typed `@query` in the field (a space follows); default `@<label>`. */
    insert?: string;
}
export interface MentionContext {
    conversationId?: string;
    threadId?: string;
}
/** The app's suggestions for `@query` (the text typed after an `@`, possibly empty): the kit shows at most 8, in the order given. */
export interface MentionsPort {
    suggest(query: string, context: MentionContext): MaybePromise<MentionSuggestion[]>;
}
/** What the composer keeps for a conversation between two visits: the typed text and the staged files. */
export interface ComposerDraft {
    text: string;
    files?: PickedAttachment[];
}
/** Where drafts are kept, by conversation: the app's storage. Default (no port): an in-memory store of the provider. */
export interface DraftsPort {
    load(key: string): MaybePromise<ComposerDraft | undefined>;
    /** `null` forgets the draft (the field was emptied or sent). Called at each change: a slow store debounces itself. */
    save(key: string, draft: ComposerDraft | null): void;
}
/** An offer of the app shown as a chip above the field (a Quest offer, a quick reply). */
export interface ComposerSuggestion {
    id: string;
    /** Drawn on the chip (host data, as text). */
    label: string;
    /** What the chip writes (default: `label`). */
    text?: string;
    /** `send` (default): the text goes out as a line, like an intent chip; `fill`: it is put in the field for the person to edit. */
    mode?: 'send' | 'fill';
    /** Instead of a line, the chip invokes this command (an `invoke` input). */
    command?: string;
    slots?: Record<string, string>;
}
export interface SuggestionsContext {
    conversationId?: string;
    threadId?: string;
}
/** The app's current offers; `subscribe` tells the kit when they change. */
export interface SuggestionsPort {
    list(context: SuggestionsContext): MaybePromise<ComposerSuggestion[]>;
    subscribe?(listener: () => void): () => void;
}
export interface ThemePort {
    /** Extra `--vcc-*` custom properties set on the kit root (a theme may rather override them in CSS). */
    tokens?: Record<string, string>;
}
/** Ids only (R11): a conversation, message or ticket id, an input type, a code: never a text, a name or a typed value. */
export type TraceFields = Record<string, string | number | boolean>;
/** The ports a `render` kit expects from the app (contract §3.1). */
export interface KitPorts {
    dispatch(output: KitOutput): Promise<DispatchResult>;
    project(input: ProjectInput, profile: ProfileRef): MaybePromise<ProjectResult>;
    core(request: UtilRequest): MaybePromise<UtilResponse>;
    i18n: I18nPort;
    clock: ClockPort;
    frame?: FramePort;
    openLink?(href: string): void;
    attachments?: AttachmentsPort;
    /** Files staged in the composer and sent with the message (takes the place of `attachments.pick` in the composer). */
    files?: FilesPort;
    /** `@` suggestions in the composer. */
    mentions?: MentionsPort;
    /** Drafts by conversation (default: in memory). */
    drafts?: DraftsPort;
    /** Offers shown as chips above the field. */
    suggestions?: SuggestionsPort;
    theme?: ThemePort;
    trace?(tag: string, fields: TraceFields): void;
    /** Idempotent-retry id of an output; default: derived from the clock and a counter. */
    sendId?(): string;
}
/** What the host knows about who may answer a question here (from `util answerableKinds` and the plan's `channel`). */
export interface Answerable {
    here: boolean;
    on: string[];
}
export type SendState = 'sending' | 'sent' | 'failed';
/** A message of the thread with its plan for the kit's surface and the host's marks. */
export interface MessageItem {
    kind?: 'message';
    message: Message;
    plan: RenderPlan;
    send?: SendState;
    /** The agent line is being written letter by letter (skin `scene` only; the host marks the fresh line). */
    typed?: boolean;
    /** Mark of the host: this message's reply was interrupted by that participant (an `interrupt { by }` resolution). */
    interruptedBy?: string;
    /** Who may answer the actionable element of the message here (R3); default: this surface. */
    answerable?: Answerable;
}
export interface NoticeItem {
    kind: 'notice';
    id: string;
    notice: Notice;
    plan: RenderPlan;
}
export interface TicketItem {
    kind: 'ticket';
    ticket: Ticket;
    plan: RenderPlan;
    answerable?: Answerable;
}
export type ThreadItem = MessageItem | NoticeItem | TicketItem;
export interface MessageActions {
    reply?: boolean;
    edit?: boolean;
    delete?: boolean;
    /** Reactions offered (the host's palette); empty or absent: none (the `quest` profile has none). */
    reactions?: string[];
}
