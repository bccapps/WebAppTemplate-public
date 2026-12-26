/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * Shared jest configuration for every back/ stack. Linked into each project as
 * `back/jest.config.js` (see config-links.json). Run jest from `back/`.
 *
 * `roots` lists the project sources plus the directory of every module listed in
 * shared-modules.json (vx-public / vx-private / legacy nestcommon), resolved by
 * scripts/lib-roots.mjs — only LINKED modules are tested: the specs of an unlinked module
 * cannot compile (its dependencies are absent). Without a readable shared-modules.json, every
 * existing library root is used (jest fails on a root that does not exist, hence the filtering).
 *
 * App overrides: the `jest` object of `<cwd>/package.local.json` (if any) is deep-merged over this
 * config by scripts/merge-jest.mjs (objects merged, e.g. `moduleNameMapper` / `transform` key by
 * key; arrays and scalars replaced). build-package.mjs drops `jest` from the generated package.json.
 */

const path = require('path');

/** The `.js` of a vendored release: `<nest|react|modules_shared>/<module>/core/…/*.js` (see `transformIgnorePatterns` below). */
const VENDORED_CORE_JS = '/(nest|react|modules_shared)/[^/]+/core/.+\\.js$';

module.exports = async () => {
  const { linkedModuleDirs } = await import('../scripts/lib-roots.mjs');
  const { mergeJestConfig, readLocalJest } = await import('../scripts/merge-jest.mjs');
  const stackDir = process.cwd();
  const libDirs = linkedModuleDirs('back', stackDir);
  const shared = {
    moduleFileExtensions: ['js', 'json', 'ts'],
    rootDir: path.join(stackDir, 'src'),
    testRegex: '.*\\.spec\\.ts$',
    // ts-jest only transpiles (`isolatedModules`, laid over the project's tsconfig.json); `npm run typecheck:specs` checks the types.
    // Type-checking here made every worker load the whole program (1.7 GB for one small file), pass `workerIdleMemoryLimit` below and be
    // restarted after EACH file: 47 min instead of 4.5 for 1,853 files, same results (AgentHub, 2026-12-26).
    transform: { '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: { isolatedModules: true } }] },
    // Not transformed: node_modules (Jest's default) and the `.js` of the vendored releases of the shared modules (`<module>/core/`:
    // llm-client's ESM `core/vendor/`, voice-live's and conversation's compiled `core/`), which ts-jest's `^.+\.(t|j)s$` rule would
    // rewrite to CommonJS (`ReferenceError: exports is not defined`). Jest compares the real path (`.libs/<lib>/{nest,react}/<module>/core/`),
    // the linked one (`modules_shared/<module>/core/`) too. The array is REPLACED by an app's `jest.transformIgnorePatterns` in
    // package.local.json (see below): such an override must list these entries again.
    transformIgnorePatterns: ['/node_modules/', VENDORED_CORE_JS],
    collectCoverageFrom: ['**/*.(t|j)s'],
    coverageDirectory: '../coverage',
    testEnvironment: 'node',
    roots: ['<rootDir>', ...libDirs],
    moduleNameMapper: { '^src/(.*)$': '<rootDir>/$1' },
    setupFiles: ['<rootDir>/test-setup.ts'],
    // Memory: with `--experimental-vm-modules` Node keeps every test file's context alive in its worker; Jest's default (cores - 1
    // workers, never restarted) took a 36 GB machine down on 2026-10-23. Half the cores, and a worker past 1 GB is restarted between files.
    maxWorkers: '50%',
    workerIdleMemoryLimit: '1GB',
    // vx-private specs import vx-public modules by relative path: see scripts/jest-resolver.cjs
    resolver: path.join(__dirname, '..', 'scripts', 'jest-resolver.cjs'),
  };
  return mergeJestConfig(shared, readLocalJest(stackDir));
};
