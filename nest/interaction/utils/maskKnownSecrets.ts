/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Extracted from AgentHub (`services/conversationSecrets.ts`, 04 §13): masks the well-known SHAPES of keys and tokens in a
// text before it is rendered or stored. Pure. Masking too much is accepted, leaking a key is not. Additions for this
// module: Telegram bot tokens, webhook signing keys (`whsec_`), the Stripe-like `sk_live_` / `rk_live_` keys, Discord bot
// tokens and Meta (`EAA…`) access tokens (same patterns, same order as vx-conversation-core `redaction.ts` / `secrets.rs`).
// LINEAR on hostile input (every pattern is tested on a hostile 100 KB run in `maskKnownSecrets.spec.ts`): the private-key
// block is found by `maskPrivateKeys` (one pass), not by a lazy `[\s\S]*?` pattern, which is quadratic on a text with many
// `-----BEGIN` markers and no `-----END`; the JWT pattern starts at the start of a run of its alphabet (look-behind), not at
// a `\b`, which fires after every `-` of the alphabet and made `eyJ-eyJ-…` quadratic. The Meta token is `EAA` + 80 or more
// alphanumerics (real Graph tokens are about 150 to 250 characters) that is neither preceded nor followed by a base64
// character (`+`, `/`, `=` included), so base64 data (an embedded audio file) is not taken for one.

export const SECRET_MASK = '[secret hidden]';

const TOKEN_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}/g, // OpenAI, Anthropic (`sk-ant-…`), OpenRouter (`sk-or-…`), DeepSeek
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g, // Stripe secret / restricted keys
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g, // GitLab
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{35}/g, // Google API key
  /\bac_live_[A-Za-z0-9_-]{16,}/g, // AgentHub API keys
  /\bwhsec_[A-Za-z0-9_-]{16,}/g, // webhook signing keys
  /\b\d{6,12}:[A-Za-z0-9_-]{30,}/g, // Telegram bot token (`<bot id>:<secret>`)
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT, from the start of a run (`\b` also fires after each `-`: quadratic on `eyJ-eyJ-…`)
  // Discord bot token: `<base64url of the bot's user id>.<6 characters>.<27 or more>`; the first part is the base64url of a
  // decimal snowflake, so it starts with `M`, `N` or `O` and has 23 to 26 characters.
  /\b[MNO][A-Za-z0-9_-]{22,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/g,
  /(?<![A-Za-z0-9+/])EAA[A-Za-z0-9]{80,}(?![A-Za-z0-9+/=])/g, // Meta (Facebook, WhatsApp Cloud API) access token: never inside a base64 run
];

/** `Authorization: Bearer <token>`: the scheme stays readable. */
const AUTH_HEADER = /\b(Bearer|Basic|Token)(\s+)([A-Za-z0-9._~+/=-]{20,})/gi;

const PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const PRIVATE_KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/g;

/**
 * Every `-----BEGIN … PRIVATE KEY----- … -----END … PRIVATE KEY-----` block replaced by `SECRET_MASK`: the same blocks as
 * the single lazy pattern it replaces (leftmost `BEGIN`, first `END` after it), found in one pass. A `BEGIN` with no `END`
 * after it leaves the text alone, and so does every later `BEGIN` (an `END` after a later one is after this one too), so
 * the first failed `END` search ends the scan: linear, where the lazy pattern re-scanned the rest for each marker.
 */
function maskPrivateKeys(text: string): string {
  if (!text.includes('-----BEGIN ')) return text;
  let out = '';
  let position = 0;
  for (;;) {
    PRIVATE_KEY_BEGIN.lastIndex = position;
    const begin = PRIVATE_KEY_BEGIN.exec(text);
    if (begin === null) break;
    PRIVATE_KEY_END.lastIndex = begin.index + begin[0].length;
    const end = PRIVATE_KEY_END.exec(text);
    if (end === null) break;
    out += text.slice(position, begin.index) + SECRET_MASK;
    position = end.index + end[0].length;
  }
  return out + text.slice(position);
}

/** `text` with every well-known key / token shape replaced by `SECRET_MASK`. Linear in the length of `text`. */
export function maskKnownSecrets(text: string): string {
  let out = maskPrivateKeys(text);
  for (const pattern of TOKEN_PATTERNS) out = out.replace(pattern, SECRET_MASK);
  return out.replace(AUTH_HEADER, (_match, scheme: string, space: string) => `${scheme}${space}${SECRET_MASK}`);
}
