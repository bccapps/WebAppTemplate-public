/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { RenderButton, RenderField } from '../../../facade/esm/index.js';
export interface ButtonRowsProps {
    /** All the buttons of the plan: a button's position in it is the `actionIndex` fallback. */
    all: RenderButton[];
    /** The buttons of the plan for this element, in the plan's order. */
    buttons: RenderButton[];
    disabled: boolean;
    /** `cardRef:index` in flight (the button shows it, all the others stay disabled by the caller's `disabled`). */
    busyKey: string | null;
    cardRef: (button: RenderButton) => string | null;
    onPress: (button: RenderButton, position: number) => void;
}
/** The buttons of a plan, grouped by `row` in the plan's order; labels are the plan's (already cut and masked). */
export declare function ButtonRows({ all, buttons, disabled, busyKey, cardRef, onPress }: ButtonRowsProps): ReactElement | null;
/** `label: value` pairs of a card, a summary or a notice: host data drawn as text. */
export declare function FieldsView({ fields }: {
    fields: RenderField[];
}): ReactElement | null;
/** The address a plan wrote for a card, a notice or a question; opened by the app's `openLink` on a gesture, else shown as text. */
export declare function LinkLine({ url }: {
    url: string;
}): ReactElement;
/** The title, body, fields and link of a notice or of a question. */
export declare function SummaryView(props: {
    title: string;
    body?: string | undefined;
    fields: RenderField[];
    url?: string | undefined;
}): ReactElement;
export interface AttachmentData {
    ref: string;
    mime: string;
    name: string;
    size: number;
    carried: boolean;
}
/** A file tile (name, type, size); opening goes through the `attachments` port, with the opaque `ref` only. */
export declare function AttachmentTile({ file }: {
    file: AttachmentData;
}): ReactElement;
/** The text of a progress part (`label (45%)`); the bar is only a decoration read from `permille`. */
export declare function ProgressLine({ label, permille }: {
    label: string;
    permille?: number | undefined;
}): ReactElement;
/** R3: the channels that can answer, as text (not only a tooltip), from the catalogue's channel names. */
export declare function AnswerOnView({ channels }: {
    channels: string[];
}): ReactElement;
/** The failure of a press or of a send, with the host's code (kept to the contract's shape). */
export declare function ErrorLine({ code }: {
    code: string;
}): ReactElement;
/** The `notice` part of a message, in the line of the thread: the plan's text, nothing to press. */
export declare function NoticeLine({ text }: {
    text: string;
}): ReactElement;
