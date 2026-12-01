/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { DeliveryRouting } from '../core/types';
import { USER_CHANNEL_PATTERN } from '../host/ConversationUserChannels';
import { ConversationNotifyError } from './notifyErrors';

// The two preference fields of lot CX0 (`conv_user_pref.routing`, `conv_user_pref.inapp_display`): the parity of the former `interaction` module (deleted)'s
// preferences (routing of each category to channels, in-app display), so the apps that leave it keep what their people chose. Pure.

/** How a notice shows while the app is open: a toast, or a native notification of the browser (when permitted; the toast otherwise). */
export const INAPP_DISPLAYS = ['toast', 'browser'] as const;
export type InappDisplay = (typeof INAPP_DISPLAYS)[number];
export const DEFAULT_INAPP_DISPLAY: InappDisplay = 'toast';

const CATEGORIES = ['security', 'approval', 'info'] as const;
/** Categories whose route may never be empty: an approval or a security notice always has somewhere to go. */
const NEVER_EMPTY: readonly string[] = ['security', 'approval'];
const MAX_KINDS = 16;

export const isInappDisplay = (value: unknown): value is InappDisplay => typeof value === 'string' && (INAPP_DISPLAYS as readonly string[]).includes(value);

/** One category's route: distinct channel kinds (`USER_CHANNEL_PATTERN`), at most 16; empty only for `info`. Throws `INVALID_INPUT` (`routing`). */
function routeOf(category: string, value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_KINDS || !value.every((kind) => typeof kind === 'string' && USER_CHANNEL_PATTERN.test(kind))) throw new ConversationNotifyError('INVALID_INPUT', 'routing');
  const kinds = [...new Set(value as string[])];
  if (kinds.length === 0 && NEVER_EMPTY.includes(category)) throw new ConversationNotifyError('INVALID_INPUT', 'routing');
  return kinds;
}

/** A routing as a person sends it: `null` (no routing) or `{ security?, approval?, info? }` (an absent category is not routed). Anything else is `INVALID_INPUT`. */
export function parseRouting(value: unknown): DeliveryRouting | null {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new ConversationNotifyError('INVALID_INPUT', 'routing');
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !(CATEGORIES as readonly string[]).includes(key))) throw new ConversationNotifyError('INVALID_INPUT', 'routing');
  const routing: DeliveryRouting = {};
  for (const category of CATEGORIES) if (input[category] !== undefined) routing[category] = routeOf(category, input[category]);
  return routing;
}

/** The stored column back to a routing; a value that no longer parses is no routing (never a refusal at delivery time). */
export function routingOfColumn(text: string | null): DeliveryRouting | null {
  if (text === null) return null;
  try {
    return parseRouting(JSON.parse(text));
  } catch {
    return null;
  }
}

export const routingColumnOf = (routing: DeliveryRouting | null): string | null => (routing === null ? null : JSON.stringify(routing));

/** The stored column back to a display; an unknown value is the default. */
export const inappDisplayOfColumn = (value: string | null): InappDisplay => (isInappDisplay(value) ? value : DEFAULT_INAPP_DISPLAY);
