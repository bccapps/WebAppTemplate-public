/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HttpAnswer, IngestedUpdate } from '../core/connectors/core/cjs';
import { interactionAnswer, interactionNotices, type InteractionNotices } from '../core/connectors/discord/cjs';

/** The module's two ephemeral sentences of a Discord interaction (`locales/conversation.{en,fr}.json`): « received », and « not here » for an ignored one. */
export const DISCORD_NOTICE_KEYS = Object.freeze({ received: 'conversation_discord_received', refused: 'conversation_discord_refused' });
export const DISCORD_NOTICE_LANGS = ['en', 'fr'] as const;
/** The language of an interaction that names none (an ignored one carries no `locale`) when the instance gives none. */
export const DISCORD_DEFAULT_LANG = 'en';

/** The notices per language (`interactionNotices`: escaped, defused, cut to 2000, never blank). */
export type DiscordNotices = Readonly<Record<string, InteractionNotices>>;

/** What reads a translation (`LocaleService.translate`): the key itself when there is none (a missing translation shows). */
export interface NoticeTranslator {
  translate(key: string, lang: string): Promise<string>;
}

/** The notices of every language the module words, read once when the instance is built. Throws when a sentence is blank (a setup error). */
export async function discordNoticesOf(translator: NoticeTranslator | undefined): Promise<DiscordNotices> {
  const read = async (key: string, lang: string): Promise<string> => (translator === undefined ? key : await translator.translate(key, lang).catch(() => key));
  const notices: Record<string, InteractionNotices> = {};
  for (const lang of DISCORD_NOTICE_LANGS) notices[lang] = interactionNotices(await read(DISCORD_NOTICE_KEYS.received, lang), await read(DISCORD_NOTICE_KEYS.refused, lang));
  return notices;
}

/** The notices of a language tag (`fr`, `en-US`…): its primary subtag when the module words it, else `fallback`'s, else English. Pure. */
export function noticesFor(notices: DiscordNotices, lang: string | undefined, fallback: string = DISCORD_DEFAULT_LANG): InteractionNotices {
  const primary = typeof lang === 'string' ? lang.split('-')[0].toLowerCase() : '';
  return notices[primary] ?? notices[fallback] ?? notices[DISCORD_DEFAULT_LANG];
}

const langOf = (update: IngestedUpdate | undefined): string | undefined => (update !== undefined && update.type === 'inbound' ? update.lang : undefined);

/**
 * The answer of an accepted Discord call (the instance's `answer` hook, lot C9.3): the connector's own `interactionAnswer` — `PONG` for the `PING`,
 * `{"type":6}` for a press, an ephemeral « received » for a command, an ephemeral « not here » for an ignored interaction — in the sender's language
 * (the interaction's `locale`), else `fallbackLang`. The words are the module's; their shape (escaping, the ephemeral flag, no mention) the connector's.
 */
export function discordAnswerOf(notices: DiscordNotices, fallbackLang?: string | null): (updates: readonly IngestedUpdate[]) => HttpAnswer {
  return (updates) => interactionAnswer(updates, noticesFor(notices, langOf(updates[0]), fallbackLang ?? DISCORD_DEFAULT_LANG));
}
