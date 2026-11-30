/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { describe, expect, it } from '@jest/globals';
import type { HealthContributor } from '../types/ExtensionPoints';
import { HealthContributorRegistry } from './HealthContributorRegistry';

const contributor = (key: string): HealthContributor => ({ key, check: () => ({ status: 'ok' }) });

describe('HealthContributorRegistry', () => {
  it('starts empty and keeps the registration order', () => {
    const registry = new HealthContributorRegistry();
    expect(registry.all()).toEqual([]);
    const [a, b] = [contributor('a'), contributor('b')];
    registry.register(a);
    registry.register(b);
    expect(registry.all()).toEqual([a, b]);
  });

  it('replaces a contributor registered under the same key instead of duplicating it', () => {
    const registry = new HealthContributorRegistry();
    const [first, second] = [contributor('k'), contributor('k')];
    registry.register(first);
    registry.register(second);
    expect(registry.all()).toEqual([second]);
    registry.register(second);
    expect(registry.all()).toHaveLength(1);
  });
});
