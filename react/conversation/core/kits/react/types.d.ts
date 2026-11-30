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
