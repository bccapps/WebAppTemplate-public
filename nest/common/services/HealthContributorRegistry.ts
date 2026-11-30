/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable, Logger } from '@nestjs/common';
import type { HealthContributor } from '../types/ExtensionPoints';

/**
 * Where the modules of a project register their `GET /api/v1/health` contributors. Unlike the `HEALTH_CONTRIBUTORS` token (ONE provider per
 * project: the last loaded module wins, the others are never read), any number of modules can call `register` (in their `onModuleInit`, or
 * their constructor): `HealthController` reads this registry at every request, next to the token's contributors.
 * A key registered twice keeps the latest contributor (a module that re-registers on a hot restart replaces itself, nothing is duplicated).
 */
@Injectable()
export class HealthContributorRegistry {
  private readonly logger = new Logger(HealthContributorRegistry.name);
  private readonly contributors = new Map<string, HealthContributor>();

  /** Adds (or replaces, by `key`) a contributor of the health route. */
  register(contributor: HealthContributor): void {
    const previous = this.contributors.get(contributor.key);
    if (previous && previous !== contributor) this.logger.warn(`health contributor "${contributor.key}" registered twice: the latest one replaces the former`);
    this.contributors.set(contributor.key, contributor);
  }

  /** The registered contributors, in registration order. */
  all(): HealthContributor[] {
    return [...this.contributors.values()];
  }
}
