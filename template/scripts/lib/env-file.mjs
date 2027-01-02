/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * An env file read as DATA, for the scripts that used to `source` it (`lib/env-file.sh`, `load_env_file`): a line of the file can set a value, never run a
 * command. Same values as `source` for what an env file holds: `NAME=value`, optional `export`, `'literal'`, `"with $NAME or ${NAME}"`, `# comments`, a quoted
 * value on several lines. Anything else (a command, `$(...)`, a second word, `${NAME:-x}`…) stops the script, with the line and the name, never the value.
 *
 * A value can still make a program run something else (`PATH`, `BASH_ENV`, `NODE_OPTIONS`…) or change what is deployed behind the caller's back
 * (`DEPLOY_GIT_REF`): those names are left out, with a message. The names the scripts put in a command of a host (`PROJECT_NAME`, `REMOTE_APP_DIR`…) take
 * plain characters only, and the ones they count with, digits. The file itself is untouched: it still reaches the containers whole. This list is no sandbox:
 * who writes the scripts of the working copy still decides what they do.
 *
 * Usage: node env-file.mjs <file>   prints NAME NUL value NUL … then one empty name, only when the whole file was read. Exit 1: refused.
 */

import { readFileSync, realpathSync } from 'fs';
import process from 'process';
import { fileURLToPath } from 'url';
import { TextDecoder } from 'util';

/** Set by the caller only: a name of this list in an env file is not taken from it. */
const NOT_FROM_A_FILE = new RegExp(
  `^(${[
    // How the shell and the programs it starts are found and set up.
    'PATH|HOME|SHELL|IFS|CDPATH|GLOBIGNORE|PS[0-4]|PROMPT_COMMAND|TMPDIR|BASH\\w*|SHELLOPTS|LD_\\w+|DYLD_\\w+|XDG_\\w+',
    'NODE_OPTIONS|NODE_PATH|TS_NODE_\\w+|TSX_\\w+|JITI_\\w+|PYTHON\\w+|PERL\\w+|RUBY\\w+|(JAVA_TOOL|_JAVA|JDK_JAVA)_OPTIONS|OPENSSL_CONF|OPENSSL_MODULES|CURL_HOME',
    // Read by npm whatever its case, and a program or a library a build tool loads instead of its own.
    '[Nn][Pp][Mm]_\\w+|(YARN|PNPM|COREPACK|NAPI_RS)_\\w+|\\w*_(BINARY|LIBRARY|EXECUTABLE)(_PATH)?',
    'EDITOR|VISUAL|PAGER|LESSOPEN|TAR_OPTIONS|RSYNC_RSH|RSYNC_CONNECT_PROG|DOCKER_CONFIG|DOCKER_CLI_\\w+|DOCKER_SSH_COMMAND|BUILDX_\\w+|SSH_ASKPASS\\w*|SSH_AUTH_SOCK',
    'PSQLRC|PSQL_\\w+|AWS_(CONFIG_FILE|SHARED_CREDENTIALS_FILE)',
    // All of them: they also decide what a commit holds (`GIT_REPLACE_REF_BASE`), and no script reads one from a file.
    'GIT_\\w+',
    // What is deployed: decided by the command line or by the program that started the deploy.
    'DEPLOY_GIT_REF|DEPLOY_GIT_REF_KIND|DEPLOY_EXPECTED_COMMIT|DEPLOY_REVISION|DEPLOY_FROM_MAIN_TREE|DEPLOY_FROM_MAIN_COPY|DEPLOY_LIBS_SYNCED',
    // The scripts' own.
    'SCRIPT_DIR|PROJECT_ROOT|TEMPLATE_ROOT|ROLLBACK_MODE|RESTORE_DB|SKIP_DB|NO_DROP|YES|DRY_RUN|FORCE_(POOLER|RESTORE)|(BACK|FRONT)_ONLY|IS_(CLOUD_FRONT|SQLITE_DB|SELF_HOSTED_DB)|(DI|DFM|DV|DR|DT|CF)_\\w+|__\\w+',
  ].join('|')})$`,
);

/** Put by the scripts in the command line of a host, an option of ssh or docker, a path. */
const PLAIN = new RegExp(
  `^(${[
    'PROJECT_NAME|DB_(HOST|USER|NAME|ENGINE|SSLMODE|SSLROOTCERT|PATH|SCHEMA_MODE|DIRECT_HOST)|DATABASE_ENGINE|REDIS_HOST|(BACK_|FRONT_)?(REMOTE_\\w+|HOSTS|SSH_KEY_FILE|WHITELIST\\w*)',
    'WHITELIST\\w*|PROXY_(HOSTS|IPS)|DEPLOY_\\w+|COMPOSE_\\w+|VOICE_ENGINE(_VERSION|_REPO)?|CLOUDFLARE_PAGES_\\w+|\\w+_HOOK',
  ].join('|')})$`,
);
const NOT_PLAIN = /['"`$\\;&|<>(){}*?!#\u0000-\u001f\u007f]|(^|[\s,@])-/;
/** Bash runs the command of `a[$(command)]` wherever it expects a number, whatever the name: such a value is of no use to a script. */
const RUN_AS_NUMBER = /\[[^]*(\$\(|`)/;
/** Compared or counted by the scripts, where bash would run a command written in place of a number. */
const NUMBER = /^((NODE|VITE|DB|REDIS|FRONT)_PORT|(\w+_)?SSH_PORT|BACK_REPLICAS)$/;

const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;

class Refused extends Error {}

/** The text of an env file. Refused rather than changed: a byte that is no UTF-8 (a password would silently become another), a NUL (it ends a value below). */
export function envFileText(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    // Told below.
  }
  throw new Refused('not a UTF-8 text');
}

/**
 * @param {string} text
 * @param {Record<string, string | undefined>} [env] what `$NAME` may name besides the names already read in the file
 * @returns {{ entries: Array<[string, string]>, skipped: string[] }} in the order of the file
 */
export function readEnvFile(text, env = process.env) {
  if (text.includes('\0')) throw new Refused('not a UTF-8 text');
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const known = new Map();
  const entries = [];
  const skipped = [];
  let at = 0;
  let start = 0; // of the assignment being read

  const refuse = (why, name) => {
    throw new Refused(`line ${source.slice(0, start).split('\n').length}${name ? ` (${name})` : ''}: ${why}`);
  };
  const match = (pattern) => {
    pattern.lastIndex = at;
    const found = pattern.exec(source);
    if (found) at = pattern.lastIndex;
    return found?.[0];
  };
  /** `$NAME` or `${NAME}`, just after the `$`; a `$` before anything a shell does not read stays one. No message quotes it: it may be a piece of a password. */
  const variable = (name, quoted) => {
    const next = source[at] ?? '';
    const braces = next === '{';
    if (next === '(' || next === '[' || (!quoted && /['"]/.test(next))) refuse("a command or a special quote after a $: none is run, write the value itself, or quote it with '…'", name);
    if (/[0-9@*#?!$-]/.test(next)) refuse("a $ before a digit or a sign, that a shell would replace: quote the value with '…' to keep it", name);
    if (!braces && !/[A-Za-z_]/.test(next)) return '$';
    if (braces) at += 1;
    const used = match(NAME);
    if (!used || (braces && source[at] !== '}')) refuse('only ${NAME} is read, no other "${…}" form', name);
    if (braces) at += 1;
    const value = known.get(used) ?? env[used];
    if (value === undefined) refuse("uses a $NAME defined neither above nor by the caller (a $ that belongs to the value: quote it with '…')", name);
    return value;
  };
  const double = (name) => {
    let value = '';
    for (at += 1; source[at] !== '"'; ) {
      const char = source[at];
      if (char === undefined) refuse('a " that is never closed', name);
      if (char === '`') refuse("no command (`…`) is run: write the value itself, or quote it with '…'", name);
      at += 1;
      if (char === '$') value += variable(name, true);
      else if (char === '\\' && /[$`"\\\n]/.test(source[at] ?? '')) {
        if (source[at] !== '\n') value += source[at];
        at += 1;
      } else value += char;
    }
    at += 1;
    return value;
  };

  const single = (name) => {
    const end = source.indexOf("'", at + 1);
    if (end === -1) refuse("a ' that is never closed", name);
    const value = source.slice(at + 1, end);
    at = end + 1;
    return value;
  };

  const home = (name) => {
    if (!/^(?:[/:\s]|$)/.test(source.slice(at + 1, at + 2))) refuse('"~user" is not read', name);
    at += 1;
    return env.HOME ?? refuse('"~" without a HOME', name);
  };

  const word = (name) => {
    const first = at;
    let value = '';
    for (;;) {
      const char = source[at];
      if (char === undefined || /[ \t\n]/.test(char)) return value;
      if (char === '"') value += double(name);
      else if (char === "'") value += single(name);
      else if (char === '~' && (at === first || source[at - 1] === ':')) value += home(name);
      else if (/[;&|<>()`]/.test(char)) refuse(`"${char}" outside quotes: quote the value`, name);
      else {
        at += 1;
        if (char === '$') value += variable(name, false);
        else if (char === '\\') {
          if (source[at] !== '\n') value += source[at] ?? '';
          at += 1;
        } else value += char;
      }
    }
  };

  for (;;) {
    match(/[ \t\n]*/y);
    start = at;
    if (at >= source.length) return { entries, skipped };
    if (source[at] === '#') {
      match(/[^\n]*/y);
      continue;
    }
    match(/export[ \t]+/y);
    const name = match(NAME);
    if (!name || source[at] !== '=') refuse('not a NAME=value line: a command is not run from an env file');
    at += 1;
    const value = word(name);
    match(/[ \t]+/y);
    if (source[at] === '#') match(/[^\n]*/y);
    if (at < source.length && source[at] !== '\n') refuse('a second word after the value: quote the whole value', name);
    if (NOT_FROM_A_FILE.test(name) || (!PLAIN.test(name) && RUN_AS_NUMBER.test(value))) {
      skipped.push(name);
      continue;
    }
    // A hook is a program of the project; a user or a host that starts with "-" would be read as an option by ssh.
    if (/_HOOK$/.test(name) && value && (/^[/~]/.test(value) || `/${value}/`.includes('/../'))) refuse('a hook is a file of the project: a relative path, without ".."', name);
    if (PLAIN.test(name) && NOT_PLAIN.test(value)) refuse('goes into the command line of a host: no quote, no sign a shell reads, no "-" at the start of a word', name);
    if (NUMBER.test(name) && !/^[\d, ]*$/.test(value)) refuse('a number is expected', name);
    known.set(name, value);
    entries.push([name, value]);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const file = process.argv[2];
  try {
    const { entries, skipped } = readEnvFile(envFileText(readFileSync(file)));
    if (skipped.length > 0) console.error(`[env-file] ${file}: ${[...new Set(skipped)].join(', ')} not taken from this file (set by the caller only); the rest is read.`);
    process.stdout.write(`${entries.map(([name, value]) => `${name}\0${value}\0`).join('')}\0`);
  } catch (error) {
    console.error(`[env-file] ${file}: ${error instanceof Refused ? error.message : `cannot be read (${error.code ?? error.name})`}. Nothing was started.`);
    process.exitCode = 1;
  }
}
