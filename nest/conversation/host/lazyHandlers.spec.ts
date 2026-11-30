/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, jest } from '@jest/globals';
import type { HostHandlers } from '../core/kits/nest';
import { HANDLER_NAMES, lazyHandlers } from './lazyHandlers';

class Partial {
  async checkAnswer(ticketId: string): Promise<{ type: 'allow' }> {
    return { type: 'allow' };
  }

  async dispatchOutcome(): Promise<boolean> {
    return true;
  }
}

describe('lazyHandlers', () => {
  it('defines only the methods the class defines (the kit\'s « no handler » path is the app\'s choice)', () => {
    const handlers = lazyHandlers(Partial, () => new Partial() as unknown as HostHandlers);
    expect(Object.keys(handlers).sort()).toEqual(['checkAnswer', 'dispatchOutcome']);
    expect(HANDLER_NAMES).toContain('applyAnswer');
  });

  it('does not build the instance at construction, builds it once at the first call, and forwards arguments and `this`', async () => {
    const resolve = jest.fn(() => new Partial() as unknown as HostHandlers);
    const handlers = lazyHandlers(Partial, resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(await handlers.checkAnswer?.('t1', 'u', {} as never, { conversationId: 'c' })).toEqual({ type: 'allow' });
    expect(await handlers.dispatchOutcome?.({} as never, 1, { conversationId: 'c' })).toBe(true);
    expect(resolve).toHaveBeenCalledTimes(1);
    class WithState { calls: string[] = []; async consumeProof(): Promise<boolean> { this.calls.push('consumeProof'); return true; } }
    const state = new WithState();
    await lazyHandlers(WithState, () => state as unknown as HostHandlers).consumeProof?.({} as never, { conversationId: 'c' });
    expect(state.calls).toEqual(['consumeProof']);
  });

  it('propagates what a handler throws (the kit refuses the answer on a failing handler)', async () => {
    class Failing { async applyAnswer(): Promise<never> { throw new Error('boom'); } }
    await expect(lazyHandlers(Failing, () => new Failing() as unknown as HostHandlers).applyAnswer?.('t', {} as never, 1, { conversationId: 'c' })).rejects.toThrow('boom');
  });

  it('forwards a handler written as a class field when its name is listed, and calls it with the instance', async () => {
    class Fields {
      readonly seen: string[] = [];
      checkAnswer = async (ticketId: string): Promise<{ type: 'allow' }> => { this.seen.push(ticketId); return { type: 'allow' }; };
      async dispatchOutcome(): Promise<boolean> { return true; }
    }
    const instance = new Fields();
    const handlers = lazyHandlers(Fields, () => instance as unknown as HostHandlers, ['checkAnswer']);
    expect(Object.keys(handlers).sort()).toEqual(['checkAnswer', 'dispatchOutcome']);
    expect(await handlers.checkAnswer?.('t7', 'u', {} as never, { conversationId: 'c' })).toEqual({ type: 'allow' });
    expect(instance.seen).toEqual(['t7']);
  });

  it('fails loudly, at the first handler call, when a field handler was not listed (it would silently be « no handler »)', () => {
    class Hidden {
      resolved = async (): Promise<void> => undefined;
      async dispatchOutcome(): Promise<boolean> { return true; }
    }
    const handlers = lazyHandlers(Hidden, () => new Hidden() as unknown as HostHandlers);
    expect(handlers.resolved).toBeUndefined();
    const call = () => handlers.dispatchOutcome?.({} as never, 1, { conversationId: 'c' });
    expect(call).toThrow('"resolved" is an instance property');
    expect(call).toThrow('handlerFields'); // every call, not only the first: the instance is never kept half-checked
  });

  it('fails loudly when a listed name is not a function on the instance', () => {
    const handlers = lazyHandlers(Partial, () => new Partial() as unknown as HostHandlers, ['applyAnswer']);
    expect(Object.keys(handlers).sort()).toEqual(['applyAnswer', 'checkAnswer', 'dispatchOutcome']);
    expect(() => handlers.checkAnswer?.('t', 'u', {} as never, { conversationId: 'c' })).toThrow('"applyAnswer" is listed or declared but');
  });
});
