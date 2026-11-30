/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RawText } from "./RawText";
import type { TranslatedText } from "./TranslatedText";
/**
 * `{ key, params? } | { raw }`: the shape of `InteractionText` (vx-public `interaction`), kept so that its values
 * are accepted as they are. The host/kit adapter still normalises the vx-public shapes it meets (vx-public `params`
 * values are string or number only, a subset of [`Scalar`]). The one union of the contract not tagged by `type`:
 * the two shapes share no field, and each refuses unknown fields.
 */
export type Text = TranslatedText | RawText;
