/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { MatrixNotices } from '../core/connectors/matrix/cjs';

/** What reads a translation (`LocaleService.translate`): the key itself when there is none (a missing translation shows). */
export interface NoticeTranslator {
  translate(key: string, lang: string): Promise<string>;
}

/** The module's two sentences a Matrix bot posts when it refuses a room (`locales/conversation.{en,fr}.json`). Fixed words: no data of the person, no name. */
export const MATRIX_NOTICE_KEYS = Object.freeze({ encrypted: 'conversation_matrix_encrypted', notDirect: 'conversation_matrix_notDirect' });
/** The languages the module words them in. */
export const MATRIX_NOTICE_LANGS = ['en', 'fr'] as const;
export const MATRIX_DEFAULT_LANG = 'en';

/** The language of an instance (`fr`, `en-US`…): its primary subtag when the module words it, else English. Pure. */
export function matrixLangOf(lang: string | null | undefined): string {
  const primary = typeof lang === 'string' ? lang.split('-')[0].toLowerCase() : '';
  return (MATRIX_NOTICE_LANGS as readonly string[]).includes(primary) ? primary : MATRIX_DEFAULT_LANG;
}

/**
 * The connector's `notices` of an instance, in its language. A sentence the translator cannot give (the key comes back, or it throws) is left out: the
 * connector then refuses the room (rejected invitation, leaving) without posting anything, rather than posting a translation key to a person.
 */
export async function matrixNoticesOf(translator: NoticeTranslator | undefined, lang: string | null | undefined): Promise<MatrixNotices> {
  if (translator === undefined) return {};
  const language = matrixLangOf(lang);
  const read = async (key: string): Promise<string | undefined> => {
    const text = await translator.translate(key, language).catch(() => key);
    return text && text !== key ? text : undefined;
  };
  const encrypted = await read(MATRIX_NOTICE_KEYS.encrypted);
  const notDirect = await read(MATRIX_NOTICE_KEYS.notDirect);
  return { ...(encrypted === undefined ? {} : { encrypted }), ...(notDirect === undefined ? {} : { notDirect }) };
}
