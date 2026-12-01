/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import type { SkinId } from './types.js';
export type ButtonKind = 'primary' | 'danger' | 'neutral' | 'chip' | 'plain';
export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'className' | 'type'> {
    kind: ButtonKind;
    /** A chip already sent: dimmed, still usable. */
    used?: boolean;
    /** The press is in flight. */
    busy?: boolean;
    onClick: () => void;
}
/**
 * The leaf primitives a skin supplies (contract §10.1 (2)): a button, the waiting dots of an agent that is composing, and
 * the line of an agent (written letter by letter in `scene`). Every component reads them from here; none tests the skin.
 */
export interface Primitives {
    Button(props: ButtonProps): ReactElement;
    Dots(props: {
        label: string;
    }): ReactElement;
    /** `decorate`, when the app gave a text decorator, turns a run of the line into nodes with the same characters (a skin that ignores it is still correct). */
    Line(props: {
        text: string;
        typed: boolean;
        decorate?: (run: string) => ReactNode;
    }): ReactElement;
}
/** A skin: the profile projected, the primitives, and (in `tokens.css`, keyed by `data-skin`) the token table. */
export interface SkinSpec {
    id: SkinId;
    /** The shipped surface profile the plans are projected with. */
    profile: 'web' | 'quest';
    primitives: Primitives;
}
