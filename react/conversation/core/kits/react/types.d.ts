/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement, ReactNode } from 'react';
import type { InboundInput, Message, MessageTarget, Notice, ProfileRef, ProjectInput, RenderPlan, Text, Ticket, UtilRequest, UtilResponse } from '../../facade/esm/index.js';
export type MaybePromise<T> = T | Promise<T>;
/** The skins of the kit: one component tree, the skin picks the profile, the leaf primitives and the token table. */
export type SkinId = 'web' | 'scene';
/**
 * The files that travel with one output when the host asked for grouped sends (`FilesPort.grouped`, contract §10.1): every ready
 * file of the send in the order shown, the first one being the file `input` itself names. Never present otherwise.
 */
export interface OutputGroup {
    attachments: PickedAttachment[];
}
/**
 * What a kit hands to the host (contract §2.2): a contract input with its send id, or a focus. Never the envelope. `group` only
 * accompanies an `attachment` input, and only for a host that opted in with `FilesPort.grouped`.
 */
export type KitOutput = {
    input: InboundInput;
    sendId: string;
    group?: OutputGroup;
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
/**
 * What the app says about one staged file: still being uploaded (Send waits), ready, or refused with the app's own reason
 * (drawn as text; the file stays listed, with its remove button, and is not sent).
 */
export type FileStatus = {
    state: 'uploading';
} | {
    state: 'ready';
} | {
    state: 'refused';
    reason: string;
};
/** The files the person staged in the composer, sent with the message; the app uploads and owns them (opaque `ref`s). */
export interface FilesPort {
    /** Opens the app's picker and uploads what was chosen: the file(s) as opaque references, or `null` (or `[]`) when nothing was picked. */
    pick(): Promise<PickedAttachment | PickedAttachment[] | null>;
    /** The person removed a staged file before sending: the app may delete its upload. A failure changes nothing for the person. */
    remove?(file: PickedAttachment): MaybePromise<void>;
    /** Most files that can be staged at once; default: no limit. */
    maxFiles?: number;
    /**
     * Per-file state, for an app that uploads after `pick` has returned: `pick` hands back the files at once, with their opaque `ref`s,
     * and this tells what became of each (default, or `undefined`: ready). A port that throws counts as ready.
     */
    status?(ref: string): FileStatus | undefined;
    /** Tells the kit that some `status` changed (it asks again); returns the way to stop listening. */
    subscribe?(listener: () => void): () => void;
    /**
     * One send for the whole set: the text (possibly empty) and every ready file leave as ONE output, an `attachment` input for the
     * first file (the text as its caption) carrying `group` with all the files; the app turns it into a single message. Default: one
     * `attachment` output per file, the core's only way to receive files (docs/inbound.md §5).
     */
    grouped?: boolean;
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
    /** The `@` list also opens while an edit is open (`ComposerProps.edit`). `false`: no list during an edit. Default: `true`. */
    inEdit?: boolean;
}
/** What the composer keeps for a conversation between two visits: the typed text and the staged files. */
export interface ComposerDraft {
    text: string;
    files?: PickedAttachment[];
}
/**
 * The staged files of a draft that comes back from the store (a reload, another visit): the app owns the references, so it says which
 * are still usable. A `ref` that was local to the page that wrote it needs the app to bring it back to life (or to drop it).
 */
export interface DraftFilesPort {
    /**
     * Called once with the files a loaded draft holds (before they are staged), with the draft's key. The app answers the files to
     * stage, in the order to show: the same ones, revived ones (new `ref`s), fewer. A failure drops the files, never the text.
     */
    restore(files: PickedAttachment[], key: string): MaybePromise<PickedAttachment[]>;
}
/** Where drafts are kept, by conversation: the app's storage. Default (no port): an in-memory store of the provider. */
export interface DraftsPort {
    load(key: string): MaybePromise<ComposerDraft | undefined>;
    /** `null` forgets the draft (the field was emptied or sent). Called at each change: a slow store debounces itself. The draft carries `files` when files are staged: the app stores them (or leaves them out). */
    save(key: string, draft: ComposerDraft | null): void;
    /** What becomes of the staged files of a draft that comes back. Default: they are staged as `load` gave them. */
    files?: DraftFilesPort;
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
    /**
     * Instead of anything the kit sends or fills, the chip runs this action of the app, which gets the field to clear or replace
     * (a failure shows `ACTION_FAILED`). Wins over `command` and `mode`; nothing is emitted by the kit.
     */
    run?(field: ComposerHandle): MaybePromise<void>;
}
export interface SuggestionsContext {
    conversationId?: string;
    threadId?: string;
    /** The text of the field, only for a port that asked for it (`byText`). */
    text?: string;
}
/** The app's current offers; `subscribe` tells the kit when they change. */
export interface SuggestionsPort {
    list(context: SuggestionsContext): MaybePromise<ComposerSuggestion[]>;
    subscribe?(listener: () => void): () => void;
    /**
     * Asks `list` again as the person types, with the text of the field in `context.text`, once typing paused for `debounceMs` (host
     * clock; default 250). Default: `list` is asked at mount and when `subscribe` fires, never with the text.
     */
    byText?: boolean | {
        debounceMs?: number;
    };
}
/**
 * What the app can do with the field of the composer, from a `ref` on `Composer` or from a suggestion's `run`. It reads and writes
 * the field and takes the focus; it never sends (a send is the person's gesture, or a suggestion's own line).
 */
export interface ComposerHandle {
    /** Puts the focus in the field. */
    focus(): void;
    /** Replaces the text of the field (the caret goes to its end) and takes the focus. */
    setText(text: string): void;
    /** Empties the field (staged files stay). */
    clear(): void;
    /** The text of the field right now. */
    getText(): string;
}
/** The text of an edit the composer offers: see `ComposerProps.edit`. */
export interface ComposerEdit {
    /** The message edited, as the host's store knows it (the contract's `MessageTarget`). */
    target: MessageTarget;
    /** The message's own text, put in the field when the edit opens. */
    text: string;
    /** Escape or the Cancel button: the app leaves the edit (the `edit` prop goes away). Without it there is no Cancel button. */
    onCancel?(): void;
    /** The app took the edit (the `edit` output went through): leave the edit. */
    onDone?(): void;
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
/**
 * A row of the app in the thread (contract §10.1): drawn by `render`, which receives the rows of `items` already drawn by the kit
 * (same layout, bubbles, separators), or `undefined` when the row has none. A line between two messages is a host row without
 * `items`; « N exchanges » folded behind one toggle is a host row without `items` while folded, and with the run as `items` once open.
 */
export interface HostItem {
    kind: 'host';
    id: string;
    render(children: ReactNode | undefined): ReactNode;
    items?: ThreadItem[];
}
export interface TicketItem {
    kind: 'ticket';
    ticket: Ticket;
    plan: RenderPlan;
    answerable?: Answerable;
}
export type ThreadItem = MessageItem | NoticeItem | TicketItem | HostItem;
/** A gesture whose right depends on the message (`MessageActions.canAct`). */
export type MessageGesture = 'reply' | 'edit' | 'delete';
export interface MessageActions {
    reply?: boolean;
    edit?: boolean;
    delete?: boolean;
    /**
     * The right to a gesture for ONE message (only my own, not a deleted one, not one still local…): a gesture is offered on a
     * message when its flag above is on AND this does not answer `false` for that message and gesture. A predicate that throws
     * refuses. Default: the flags alone, for every message.
     */
    canAct?(item: MessageItem, gesture: MessageGesture): boolean;
    /** Reply is the app's: this runs instead of the inline reply field (e.g. the app quotes the message in its `Composer`). */
    onReply?(message: Message): void;
    /** Edit is the app's: this runs instead of the inline edit field (e.g. the app opens its `Composer` in edit mode, `ComposerProps.edit`). */
    onEdit?(message: Message): void;
    /**
     * Delete is the app's: this runs instead of the kit's own `delete` output (e.g. the app asks for a confirmation first), with the
     * whole item (the same one `canAct` receives). The kit emits nothing then; the app emits the `delete` input itself once it is
     * sure, with `useEmit()` inside the kit's provider: `emit({ type: 'delete', target: { messageId, author, at } })`, the three
     * fields of `item.message` (`id`, `author`, `at`). Rights are unchanged: `delete` and `canAct(item, 'delete')` still decide
     * whether the gesture is drawn at all.
     */
    onDelete?(item: MessageItem): void;
    /** Reactions offered (the host's palette); empty or absent: none (the `quest` profile has none). */
    reactions?: string[];
}
