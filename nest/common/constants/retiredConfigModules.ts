/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Modules retired in favour of a successor whose `config` rows (`<moduleId>_*`) may stay in the table of an app that unlinked them:
 * the rows are deleted with the module's tables, after a backup and the owner's confirmation, never by `common`. Unlinked, the module
 * no longer registers its schema, so `ConfigurationService` would lose which of its keys are `secret`. While a listed module is NOT
 * registered, `ConfigurationService` hides every row under its prefix from the public `GET /configurations` and from the admin
 * « General » list, and `PUT /configurations` refuses to change one (`CFG_UNKNOWN_KEY`). A listed module still linked registers its
 * schema and keeps its rows exactly as before.
 */
export const RETIRED_CONFIG_MODULES: readonly string[] = [
  // `interaction`: successor `conversation`; the module itself was deleted (lot CZ, 2026-12-01; its code is readable at vx-public `07f5e85`).
  // The entry stays until no app database holds the `interaction_*` rows (manual drop, after a backup and the owner's confirmation).
  'interaction',
];
