/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HostHandlers } from '../core/kits/nest';

/** The handler methods of the kit (`HostHandlers`): the only names forwarded. */
export const HANDLER_NAMES = [
  'resolved',
  'notifyTicket',
  'checkAnswer',
  'consumeProof',
  'applyAnswer',
  'dispatchOutcome',
  'reopened',
  'confirmRemind',
  'confirmExpired',
] as const satisfies readonly (keyof HostHandlers)[];

export type HandlerName = (typeof HANDLER_NAMES)[number];

type Handler = (...args: unknown[]) => unknown;

/**
 * The app's handlers as the kit wants them (an object), built from the app's CLASS without instantiating it: each method the class defines
 * becomes a forwarder that resolves the instance at its FIRST call (`resolve`). The kit builds its host from these options, and a handler
 * typically needs `ConversationHost` (to submit events): resolving at construction would be a dependency cycle. A method the class does not
 * define stays undefined, so the kit's « no handler » path (`conv.kit.unhandled`) is exactly the app's choice.
 *
 * Only methods of the PROTOTYPE are visible before the instance exists. A handler written as a class field (`checkAnswer = async () => …`,
 * an arrow function: an own property of each instance) is invisible: list its name in `fieldNames` (`options.handlerFields`) to forward it. A
 * field handler left out would silently fall into « no handler », so at the first call the instance is checked: an own function property that
 * is neither a prototype method nor listed throws (a setup error, loud, at the first handler call), and so does a listed name that the instance
 * does not define as a function.
 */
export function lazyHandlers(handlerClass: { prototype: object }, resolve: () => HostHandlers, fieldNames: readonly HandlerName[] = []): HostHandlers {
  const lazy: Record<string, Handler> = {};
  const forwarded = HANDLER_NAMES.filter((name) => typeof (handlerClass.prototype as Record<string, unknown>)[name] === 'function' || fieldNames.includes(name));
  let instance: HostHandlers | undefined;
  const instanceOf = (): HostHandlers => {
    if (instance === undefined) {
      const built = resolve();
      checkFields(built, forwarded);
      instance = built;
    }
    return instance;
  };
  for (const name of forwarded) {
    lazy[name] = (...args) => {
      const target = instanceOf();
      return (target[name] as Handler).apply(target, args);
    };
  }
  return lazy as HostHandlers;
}

/** A forwarded name must be a function on the instance, and a handler name the instance defines must have been forwarded. */
function checkFields(built: HostHandlers, forwarded: readonly HandlerName[]): void {
  const record = built as unknown as Record<string, unknown>;
  for (const name of forwarded) {
    if (typeof record[name] !== 'function') throw new Error(`[conversation] handler "${name}" is listed or declared but the handlers instance has no such function`);
  }
  for (const name of HANDLER_NAMES) {
    if (!forwarded.includes(name) && typeof record[name] === 'function') {
      throw new Error(`[conversation] handler "${name}" is an instance property (a class field): add it to the "handlerFields" option so the kit gets it`);
    }
  }
}
