/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MentionSpan, SuggestedMention } from '../../facade/esm/index.js';
import type { TextDecorator, TextRunContext } from './decorate.js';
import type { MaybePromise, MentionContext, MentionSuggestion, MentionsPort } from './types.js';
/** The host's call to `util suggestMentions` for what was typed after the `@` (local WASM or its server). */
export type SuggestMentions = (query: string, context: MentionContext) => MaybePromise<readonly SuggestedMention[]>;
/** The host's call to `util mentionSpans` for a run of text (synchronous: a decorator draws at once); `undefined` = none. */
export type MentionSpansOf = (text: string, context: TextRunContext) => readonly MentionSpan[] | undefined;
export interface MentionsPortOptions {
    /** The second line of an option (« Expert — Intendant »), drawn as text; `undefined` = none. */
    describe?: (suggestion: SuggestedMention) => string | undefined;
    /** `MentionsPort.inEdit`. */
    inEdit?: boolean;
}
/** One core suggestion as an option of the composer's `@` list: its label is what it inserts. */
export declare function suggestionOf(suggestion: SuggestedMention, describe?: MentionsPortOptions['describe']): MentionSuggestion;
/**
 * The composer's `mentions` port from the core's `util suggestMentions` (contract 1.13.0): the core decides which names are
 * offered and in what order (the same names a mention and a vocative read), the kit only draws them. The kit never calls the
 * facade itself: the host passes the call.
 */
export declare function mentionsPortOf(suggest: SuggestMentions, options?: MentionsPortOptions): MentionsPort;
export interface MentionDecoratorOptions {
    /** A class of the app's sheet on every mention. */
    className?: string;
    /** A class added on the mentions of the reader's own messages (`TextRunContext.mine`). */
    mineClassName?: string;
    /** A class added on a mention several participants could be (`MentionSpan.ambiguous`). */
    ambiguousClassName?: string;
    /** Plain-text tooltip of a mention (who it designates); `undefined` = none. */
    title?: (span: MentionSpan, context: TextRunContext) => string | undefined;
}
/**
 * The text decorator (`slots.textDecorator`) that marks exactly what the core's `util mentionSpans` says is addressed
 * (contract 1.13.0): `@William Riker` whole, never an `@foo` nobody answers to; tone `mention`, the participant id as `ref` when
 * the mention designates one participant. The spans are UTF-16 offsets, the indexes of the run. Pass `context.author` as the
 * `sender` of the call: a name of the author designates nobody.
 */
export declare function mentionDecoratorOf(spans: MentionSpansOf, options?: MentionDecoratorOptions): TextDecorator;
