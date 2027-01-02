# Project Name

## Quick Start

All environments are managed through the unified `scripts/run.sh` launcher.

The `user` module accepts the public wallet project ID under `VITE_REOWN_PROJECT_ID` or `WALLET_CONNECT_ID` (the former wins when both are non-blank). The shared Vite factory exposes these exact names using the active Vite mode; it does not expose other unprefixed environment variables. IDs are embedded at build time, so restart the dev server or rebuild the front after changing them.

### Dev
```bash
./scripts/run.sh dev              # Infra (postgres + optional redis) + backend (watch) + frontend (vite)
./scripts/run.sh dev --infra-only # Only infrastructure containers
./scripts/run.sh dev --pull-only  # Library sync only pulls (update_common.sh --pull-only): no commit, no push, no ref bump
```
With `DB_ENGINE=sqlite` no container is started: the database is a file read by the back
process; Docker is used only when `REDIS_URL` is set, and `--infra-only` then has nothing to start (it says so).
Ctrl+C stops everything (back, front, containers).

**Extra dev services (opt-in hook):** if the project has an executable
`scripts-local/dev-services.sh` (path overridable with `DEV_SERVICES_HOOK`), `run.sh dev` starts it
once back + front are ready — with `back/.env.dev` already loaded (`NODE_PORT`, …) — logs it to
`logs/dev-services.log` and stops it with the rest on Ctrl+C. Use it for any extra local process the
app needs in dev (worker, daemon, local agent…). No such file = no change. Example: a project can start
its local runner this way (URL derived from `NODE_PORT`, token from `back/.env.dev`). Keep it
dev-only: never put dev-only secrets in `back/.env`, which is shipped to production.

### Preprod
```bash
./scripts/run.sh preprod          # Deploys through deploy-full.sh (back/.env.preprod + front/.env.preprod)
```
Requires `back/.env.preprod`.

### Prod
```bash
./scripts/run.sh prod             # Deploys through deploy-full.sh (back/.env + front/.env)
```
Requires `back/.env` (production).

### Deploy options, versions and rollback

`preprod` and `prod` run `update_common.sh` (library commit + push) first, then `deploy-full.sh`. Flags:

| Flag | Effect |
|---|---|
| `--no-update-common` (or `SKIP_UPDATE_COMMON=1`) | Skip the library sync (used by Agent Hub's deploy button; never forwarded to `deploy-full.sh`) |
| `--target=all\|back\|front` | What to deploy |
| `--migrate` | Run DB migrations first (Postgres; refused for SQLite); also forces the pre-deploy dump |
| `--force-db-backup` | Postgres (self-hosted or cloud): dump even when the last one is younger than `DEPLOY_DB_BACKUP_MIN_AGE_HOURS` |
| `--no-auto-rollback` | On failure keep the failed state (exit 1, maintenance stays ON) instead of rolling back |
| `--harden` | Deploy (and migrate / roll back) with the hardened compose profile `scripts/docker-compose-hardened.yml` (« Hardened compose profile » below); accepted in any position (`prod --harden --migrate`, `--harden prod`), also by `deploy-full.sh`, `migrate-db.sh` and `restart.sh`. Strictly equivalent to `COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml` (a project override file, if any, is merged on top: « Project compose override ») |

Deploy settings (`back/.env`, or the environment): `DEPLOY_DB_BACKUP_KEEP` (2: backups kept on each host and locally), `DEPLOY_DB_BACKUP_MIN_AGE_HOURS` (72: at most one Postgres dump per period, `0` = every deploy), `DEPLOY_DB_BACKUP_DOWNLOAD` (`0`: no local copy), `DEPLOY_CLOUD_DB_BACKUP` (`0`: no pre-deploy dump of a cloud database — `supabase`/`neon`/`cloud`, otherwise dumped under the self-hosted conditions, from the deploying machine, by `backup-db.sh` into `./backups/deploy-<environment>/` of the project, also when the deploy runs from a clean clone; needs `pg_dump` there), `DEPLOY_DB_BACKUP_COMPRESSION` (`zstd:9`: a `pg_dump --compress` value, `gzip:<level>`, `lz4`, `none`; for the SQLite local copy `gzip:<1-9>` sets the gzip level, `none` keeps a plain tar, anything else, the default included, gives `gzip:6`), `DEPLOY_SSH_MUX` (`0`: one SSH connection per call, as before), `DEPLOY_NPM_INSTALL` (`always`: run the local `npm install` even when nothing changed).

**Env files are data** (2026-12-30). No script runs an env file any more: they read it with `load_env_file` (`scripts/lib/env-file.sh`; rules in `lib/env-file.mjs`), which gives the values `source` gave for `NAME=value`, `'…'`, `"… $NAME ${NAME}"`, `~/…` and comments.
- **Refused**, with the line and the name and never the value, before anything starts: a command (`$(…)`, `` `…` ``, `NAME=a b`, `;`), any other `${…}` form, a variable defined nowhere. Write the value itself, or `'…'` to keep a `$`.
- **Left out, with a message**: names that make another program run (`PATH`, `BASH_ENV`, `NODE_OPTIONS`, `npm_config_*`, every `GIT_*`…) and those that only a caller sets (`DEPLOY_GIT_REF`, `DEPLOY_REVISION`, `DEPLOY_FROM_MAIN_COPY`…); a value bash would run in place of a number (`a[$(…)]`). The file still reaches the containers whole.
- **Checked**: what the scripts put in a command of a host (`PROJECT_NAME`, `REMOTE_APP_DIR`, `BACK_HOSTS`, `DEPLOY_*`…) holds no quote nor any sign a shell reads; a port or `BACK_REPLICAS` holds digits. The file is UTF-8.
- **The caller wins** over the file for `DEPLOY_FROM_MAIN` and the registry, builder and host variables (`DI_CALLER_VARS`, `lib/deploy-images.sh`).
- A `*_HOOK` is a relative path inside the project; with `DEPLOY_FROM_MAIN`, the hooks, `COMPOSE_FILE_NAME` and `COMPOSE_OVERRIDE_FILE` must be files of the deployed commit, unchanged.
- **Not a sandbox**: who can write `scripts/` in the working copy still decides what a deploy does. Never write `source <env file>` in a new script. Tests: `node --test scripts/env-file.test.mjs`.

**`DEPLOY_FROM_MAIN=true`** (`back/.env`, off by default: unset, a deploy ships whatever is checked out). For a project working on `dev` that publishes `main`: every deploy (`run.sh preprod|prod`, Agent Hub's button, `deploy-full.sh`) ships `origin/main` from a clean temporary clone and **never touches the working copy**, which other sessions share: no checkout, no stash, no branch switch, none of its uncommitted or untracked files reach the build (`scripts/lib/deploy-from-main.sh`, user decision 2026-10-29):
- `git fetch origin main` (only `refs/remotes/origin/main` moves); local `main` commits not pushed are NOT deployed (warning);
- a **checked copy** of that commit into a new repository in `$TMPDIR` (a transfer, never `git clone --shared`: git names every object again after its content, so one altered in the project's `.git` stops the deploy; nothing written there), `origin/main` checked out detached, every submodule, nested ones included, at the commit **`main` records** (not the latest `main` of each library), each cloned with a checked copy of the project's own checkout at hand (only missing objects are downloaded); the tree must be exactly that commit (empty `git status`, clean submodules);
- **`DEPLOY_EXPECTED_COMMIT=<full sha>`** (set by the caller, as Agent Hub does; never read from an env file): when `origin/main` is another commit after the fetch, nothing is deployed;
- copied in from the working copy because git does not hold them: `back/.env*`, `front/.env*` (the deploy's back env file loses its `DEPLOY_FROM_MAIN` line, so the uploaded remote `.env` does too), `back/<DB_SSLROOTCERT>` (`.crt`, `.pem`, `.cer`, `.cert`), SSH key files kept inside the project (they start with `-----BEGIN `), `back/*.tgz`, and `DEPLOY_FROM_MAIN_COPY` (space-separated project-relative paths of other git-ignored inputs the build needs; a path `main` holds or does not ignore stops the deploy); never a source file. The `src/modules_shared` links are created in the tree; `./backups` (local database backup copies) links to the project's `backups/`;
- `node_modules`, per stack: when `main`'s `package.json` (regenerated) and `package-lock.json` are byte-identical to the working copy's and its `node_modules` was installed from that lock (`node_modules/.package-lock.json` not older than `package-lock.json`), a directory of links to the working copy's packages plus the install stamp (no install; the build caches it writes stay in the tree); otherwise `npm install` into the tree (`DEPLOY_NPM_INSTALL=always`: always);
- then **the tree's own `deploy-full.sh`** (the version `main` records, consistent with its compose files, Dockerfiles and libraries; a warning says when it differs from the one launched: publish `main` to deploy newer scripts) runs from the tree with `DEPLOY_LIBS_SYNCED=1` and `DEPLOY_REVISION` = `main`'s short sha; its exit code (0, 1, 3, 4) is the deploy's. The tree is removed at exit: success, failure, rollback, Ctrl-C; a SIGTERM / SIGHUP is acted on once the inner deploy has stopped (signal the process group to stop it); `KEEP_BUILD_CONTEXT=1` keeps it. Timings: `main: fetch origin/main`, `main: clean clone + submodules`, `main: local inputs + node_modules`.
- Not covered: `rollback` (builds nothing: runs in place, with the working copy's compose file) and `--migrate`, whose `migrate-db.sh` runs in `run.sh` before `deploy-full.sh` and builds its image from the **working copy**.
- **Another branch or a tag: `run.sh preprod|prod --branch <name>` / `--git-tag <name>`** (`--branch=<name>` also works; one of the two). Same clean-clone deploy, whatever `DEPLOY_FROM_MAIN` says (even unset), of `origin/<name>` (fetches `refs/remotes/origin/<name>` only) or of the tag (`refs/tags/<name>`, annotated or not) instead of `origin/main`; the revision is that commit's short sha. Handed to `deploy-full.sh` as `DEPLOY_GIT_REF` + `DEPLOY_GIT_REF_KIND=branch|tag` (cleared for the tree's own run, never forwarded as an argument, so an older `deploy-full.sh` recorded by that ref is fine). `run.sh` refuses (exit 1, nothing deployed): both flags, a missing or invalid ref name, and `--migrate` (the migrations run from the working copy, not from that ref). The library sync is skipped (the ref records its own library commits). The flag is not `--tag`: `--tag=<tag>` is the **image** tag of registry mode.
- Tests: `node --test scripts/deploy-from-main.test.mjs` and `scripts/run-git-ref.test.mjs` (real git against local origins, the stubs of `deploy-versions.test.mjs`; skipped without bash, python3 or git ≥ 2.29).

Every deploy keeps the previous version on each host, so it can be undone:

- **Revision**: `DEPLOY_REVISION` (env var, else `git rev-parse --short HEAD`, plus `-dirty` when the work tree has changes) is injected into the back env and returned as `revision` by `GET /api/v1/health` (`null` when the back was not deployed by the script).
- **Public address of the back**: `PUBLIC_API_URL` is injected into the back env from the front's `VITE_API_URL` when that one is absolute (`https://api.example.com/api/v1` → `https://api.example.com`; a relative `/api/v1` gives nothing), so an app that hands its own address out (MCP, callbacks) needs no second setting. A non-empty `PUBLIC_API_URL` already in the back env wins.
- **Images**: before building, `<image>:latest` is tagged `:previous` (back image `${PROJECT_NAME}_back`, front image `<compose project>-front`); the remote `.env` is copied to `.env.previous`; after a successful switch `REMOTE_APP_DIR/.deploy/current.json` (`revision`, `environment`, `date`, `dbBackup`) replaces `previous.json`.
- **Database backup** (`scripts/lib/deploy-versions.sh`): **SQLite** → at every switch, once the old back is stopped and before `up` (no writer), a copy of the file in the volume, `/data/backups/<project>-pre-<revision>-<UTC time>.db` (the automatic rollback restores it); a failure aborts and rolls back. **Self-hosted Postgres** → only with `--migrate`, `--force-db-backup` or `DB_SCHEMA_MODE=sync`, taken right after the image build **while the old back still serves** (outside the maintenance window: `pg_dump` reads a consistent snapshot, writes made between the dump and the switch are not in it) with `pg_dump --format=custom --compress=zstd:9` inside the `db` container (gzip:6 when the server lacks zstd; `postgres:17-alpine` has it), written **on the server** in `<REMOTE_APP_DIR>/backups/<project>_pre-<revision>_<UTC time>.dump`; at most one per `DEPLOY_DB_BACKUP_MIN_AGE_HOURS` (a more recent dump is reused and recorded), `db` is never stopped for it; a failure stops the deploy before the switch (exit 1, the running version untouched). It is taken after `run.sh`'s migration step: use `./scripts/backup-db.sh` first for a pre-migration copy; no automatic restore, the `pg_restore` command is printed. **Cloud DB** (supabase, neon...) → warning only. `DEPLOY_DB_BACKUP_KEEP` backups are kept on each host, and the newest one is copied at the end of the deploy (after every switch) to `./backups/deploy-<environment>/` (`.dump`; SQLite `.db.tar.gz`: the file with its `-wal`/`-shm`, tarred and gzip-compressed in the container before the transfer, then read back end to end on arrival; `.db.tar` with `none`; the copy on the volume stays uncompressed, the rollback restores it during the switch), at most once per `DEPLOY_DB_BACKUP_MIN_AGE_HOURS` unless forced, same count kept.
- **Automatic rollback** (default): when the new back is not healthy within 180 s, or any command fails after maintenance mode was enabled, every host switched in this run goes back (`previous` → `latest`, `.env.previous`, `up -d` without build, wait healthy, maintenance off). The SQLite backup of this run is restored too (the new back never served traffic). A front container that does not stay up rolls back the front hosts only (the healthy new back is kept, no data restore). Without a previous image (first deploy) there is nothing to roll back to.
- **Cloudflare Pages upload**: `wrangler` from `front/node_modules` when the project locks it (`devDependencies` of `front/package.local.json`, an exact version), else a version fixed in `deploy-full.sh`. Never « whatever npm serves today »: this tool holds the Cloudflare token.
- **Checked before the switch** (2027-01-02): Compose reads the staged project (`config -q`: every env file, variable and the syntax) while the current version still serves, in a deploy as in a manual rollback; a missing file stops there. The env files the compose file names besides `back/.env` and `front/.env` (`docker-compose.yml`: `back/.env.dev` for `db`) are staged in every mode, a tag already pushed (`--deploy --tag=`) and a rollback included: an app was down for 4 minutes without it.
- **Restart** (`./scripts/restart.sh preprod|prod [--back-only|--front-only]`): the same containers, in place, `back` and `back-worker` first, then `back-lb` and `front`. They keep the image and the environment of their deploy (`SERVER_IP`, `DEPLOY_REVISION`, internal `DB_HOST` / `REDIS_URL`). A changed `back/.env` is **not** applied: deploy for that.
- **Manual rollback**: `./scripts/run.sh rollback <preprod|prod> [--restore-db] [--target=all|back|front]` swaps `latest` ↔ `previous`, `.env` ↔ `.env.previous` and `current.json` ↔ `previous.json` (running it twice rolls forward again) (a rollback, automatic or not, names the variables of `.env` that go back to their previous value: after a secret rotation, delete `.env.previous` on each host once the deploy is confirmed), with maintenance on/off around the restart. It never syncs libraries, builds or updates submodules, and refuses (exit 1, nothing changed) when a host has no `:previous` image. `--restore-db` (SQLite only) first restores the backup recorded in the current `current.json` (writes made since that deploy are lost); with Postgres/cloud it only warns. The front on Cloudflare Pages is not handled (use the Cloudflare dashboard).

**back-worker and the schema.** Only `back` manages the database schema: in both compose files `back-worker` runs with `DB_SCHEMA_MODE: manual` (no synchronize, no migrations; this overrides `DB_SCHEMA_MODE` of `back/.env`, a per-connection `<PREFIX>SCHEMA_MODE` of another connection is NOT overridden) and `depends_on: back: condition: service_healthy`. Two processes running the schema sync together on one SQLite file lock each other (`database is locked`, observed in production) or see a half-applied table rebuild. `deploy-full.sh` therefore starts the other services, waits for `back` to be healthy, THEN starts `back-worker` (`up -d --no-build --no-deps back-worker`, marker `==> [BACK:<host>] Starting back-worker (after back is healthy)`), and only then lifts maintenance mode, in the normal switch and in the rollback alike. A worker that fails to start after the switch takes the usual failure path (automatic rollback, exit 3/4).

**`BACK_WORKER=on|off`** (`back/.env`, default `on`; also `true|false|1|0`, anything else is refused before any host is touched). With `off` there is no `back-worker`: it is not built nor started, an existing container is stopped and removed by the switch (`==> [BACK:<host>] back-worker disabled (BACK_WORKER=off): removed if present`), and `back` becomes a single process with `NODE_ROLE=all` (API + background work: crons gated on `InstanceRoleService.isWorker()` keep running). The compose files read `NODE_ROLE: ${BACK_NODE_ROLE:-api}`; `deploy-full.sh` exports `BACK_NODE_ROLE=all` into the environment of every `docker compose` call (rollbacks included, from the local `back/.env`) and leaves it unset otherwise.

**`PRE_DEPLOY_HOOK`** (opt-in, default `./scripts-local/pre-deploy.sh` when it exists and is executable; absent = nothing changes; `PRE_DEPLOY_HOOK=` empty = none; an explicit path that is not an executable file stops the deploy). A project-owned executable `deploy-full.sh` runs **once**, as early as possible: after the `DEPLOY_FROM_MAIN` clone (working directory = the project root of the tree that ships), after `back/.env` is loaded, before the voice-engine resolution and before any build, upload or connection to a host; never for a rollback. It receives `DEPLOY_TARGET` and `BACK_ENV_FILE`; a non-zero exit **stops the deploy** (exit 1, nothing built, pushed or started). It may hand variables to the rest of the deploy by appending plain `NAME=value` lines (no quotes, `$` or backticks; anything else stops the deploy) to the file named by `$PRE_DEPLOY_ENV_FILE`, which are exported once the hook succeeded. Typical use: refuse to ship a stale embedded library, or prepare a local build input. Tests: `node --test scripts/pre-deploy-hook.test.mjs`.

**`VOICE_ENGINE=on|off`** (`back/.env`, default `off`; also `true|false|1|0`). `on` builds and starts the optional `voice-engine` service (compose profile `voice`, `scripts/voice-engine/Dockerfile`): the binary of a private GitHub release of `vx-voice-engine` (`VOICE_ENGINE_VERSION`, tag without `v`; unset, empty or `latest` = the latest published, non-draft, non-prerelease release, resolved by `deploy-full.sh` through the GitHub API `releases/latest` endpoint with the same credential — passed to curl as a config on stdin, never in argv, the environment or a log — printed in the deploy output as `VOICE_ENGINE_VERSION` and refused, before anything is built, when it cannot be resolved or is not semver-like; an explicit `x.y.z` pins the deploy and must be a release version, never with a leading `v`; `main` builds no release image: no release is resolved, no GitHub credential is asked, and the image comes from the build context the project gives `voice-engine` through its compose override (refused when there is none; the image is tagged `:main`); the resolution only happens when a back host is deployed, and in registry mode `--deploy --tag` without `--build` refuses an unpinned version; the deployed version is recorded as `voiceEngineVersion` in the host's `.deploy/current.json` and as `VOICE_ENGINE_VERSION` in its `.env`; the engine image is also tagged `:latest`, the one it replaces `:previous`, and an automatic or manual rollback puts it back with the back image), downloaded at build time (release tag `v<version>`, else `<version>`) with a BuildKit secret: a read credential for `github.com/<VOICE_ENGINE_REPO>` (default `svax974/vx-voice-engine`) that `deploy-full.sh` asks from git (`git credential fill`, no prompt) right before the build and gives to that command only — on a deploy launched by an administrator from Agent Hub, the runner answers with the hub's technical read token; from a terminal, this machine's git credential helper (osxkeychain, gh…) does, as for `git push`; never read from an environment variable, never exported nor written to `back/.env`; no credential: the deploy stops before building, internal network only (port 7840), named volumes `<project>_voice_models` / `<project>_voice_cache`; `VOICE_ENGINE_TOKEN` (shared with the back) is required. The image is built before the switch (a failure stops the deploy, the running version keeps serving); the service is started after the switch, best-effort. `off`: nothing is built, a container left by an earlier `on` is removed (volumes kept). Single back host only (the engine's volumes are host-local; refused at the start of the deploy otherwise), with a compose file that defines the `voice-engine` service (`docker-compose.yml`, `docker-compose-preprod.yml` and `docker-compose-cloud.yml` do, the cloud one included, so a SQLite app can use it; the hardened one does not); a compose file without it is refused at the start of the deploy too. The back side (variables, connection) belongs to the vx-private `voice-live` module.

Exit codes of a deploy: `0` ok · `3` failed, previous version restored · `4` failed, rollback failed or impossible (maintenance may still be ON) · `1` any other failure (before the switch, or `--no-auto-rollback`). `rollback`: `0` done, `1` refused/failed.

**Switch order and speed.** Everything that does not need the old version stopped runs while it serves: libraries, local builds, upload, image build on the server, Postgres dump. Only then maintenance mode is enabled, `back` and `back-worker` (and `vmagent`) are stopped, the new ones started; `db` and a colocated Redis are never stopped (`up -d` recreates them only when their configuration changed), back-lb is reloaded before maintenance is lifted. Containers holding a fixed name are removed only when they belong to another compose project (renamed host/project), never the running ones. The front is replaced by `up -d` in one step (no stop beforehand). All SSH, scp and `docker --context` calls of a deploy share one connection per host (`scripts/lib/ssh-mux.sh`, ControlMaster). After `update_common.sh`, `deploy-full.sh` does not fetch the library submodules again (`DEPLOY_LIBS_SYNCED=1`, only a missing one is initialised). Every phase is timed (`scripts/lib/deploy-timing.sh`): one `==> [TIME] <phase>: <duration>` line each (local npm install (skipped when `package.json`, `package-lock.json` and the Node version are those of the last install, after regenerating `package.json`) and build per stack, server image build, Postgres dump, maintenance window split into maintenance on / stop of the old containers (graceful shutdown) / leftover scan / SQLite backup / new back boot / reload + maintenance off, front switch, local backup copy, plus `update_common.sh` and migrations measured by `run.sh`) and a summary with the total at exit, also on failure.

Progress markers (`==> ` lines parsed by Agent Hub): `[BACK:<host>] Tagging current images as previous`, `[BACK:<host>] Backing up database`, `[BACK|FRONT:<host>] Rolling back to previous version` / `Rolled back to previous version` / `Rollback failed`, then `Deployment failed, previous version restored` (3), `Deployment failed, rollback failed` (4) or `Rollback completed`. The logic lives in `scripts/lib/deploy-versions.sh`; tests: `node --test scripts/deploy-versions.test.mjs` (stub executables, no host is contacted).

### Registry mode: build once, push a tag, every host pulls it

Without a registry every host builds its own image from an uploaded context (N hosts = N builds) and a rollback is only the `:previous` tag kept on each host. Set `DEPLOY_REGISTRY` (`back/.env` or the environment; the caller's environment wins over the file) and the images are built **once**, pushed under an immutable tag, and each host only pulls that tag — what was built (and tested on preprod) is what runs on prod. Unset, nothing changes.

```bash
./scripts/run.sh prod                        # build + push + deploy (no phase flag = all three)
./scripts/run.sh prod --build                # compile + build on the builder; nothing pushed, no host touched, no migration
./scripts/run.sh prod --push                 # build and push (implies --build); no host touched
./scripts/run.sh prod --deploy --tag=<tag>   # pull an already pushed tag on every host and switch; builds nothing,
                                             # skips the library sync. A deploy of an older tag is a rollback by tag.
./scripts/run.sh prod --builder=local        # assemble the image on this machine (buildx, linux/amd64) instead of the builder host
```

| Setting | Meaning |
|---|---|
| `DEPLOY_REGISTRY` | `host[:port]` the **hosts** pull from (turns the mode on). Images: `<registry>/<PROJECT_NAME>/<service>:<tag>`, one per compose service that has a `build:` and no `profiles:` (`back`, `front`; the back image does not depend on the environment, the front tag carries it: `<tag>-prod`) |
| `DEPLOY_REGISTRY_PUSH` | name the **builder** pushes to (default `DEPLOY_REGISTRY`); `localhost:<port>` when the builder is the registry machine |
| `DEPLOY_BUILDER` | `remote` (default: a Docker daemon reached through an SSH context, `DEPLOY_BUILDER_HOST`=`[user@]host`, `DEPLOY_BUILDER_SSH_PORT`, `DEPLOY_BUILDER_SSH_KEY_FILE`; amd64-native, already logged in to the registry) or `local` (this machine, `DEPLOY_PLATFORM`, default `linux/amd64`, this machine's `docker login`) |
| `DEPLOY_IMAGE_TAG` / `--tag=` | tag to build or ship; default the git short sha (`-dirty-<timestamp>` for a dirty tree, so an immutable tag is never overwritten) |
| `DEPLOY_BACK_HOSTS`, `DEPLOY_FRONT_HOSTS` | override `BACK_HOSTS` / `FRONT_HOSTS` of the file (the infrastructure, not the app, decides where it runs) |
| `DEPLOY_MANAGE_UFW=0` | do not apply the ufw rules of `PROXY_HOSTS`/`WHITELIST` (decorative for ports published by Docker) |

On each host the pulled image is tagged with the name the compose file uses, so the maintenance window, `:previous` and the automatic/manual rollbacks work unchanged; `.deploy/current.json` also records `imageTag` and `imageDigest`. The host pulls with **its own** registry login (this machine never holds a registry secret in remote mode). Guards: an image context must be a whitelist (`*`, the prebuilt variants) or exclude `.env*` files — an image that goes to a registry never carries an env file — and the compose model kept in the staged context drops the values `compose config` inlines from `env_file`. Progress marker: `==> [IMAGE:<project>] service=<s> tag=<t> digest=<sha256:…> host=<h>|builder=<h>`. Logic: `scripts/lib/deploy-images.sh`; tests: `node --test scripts/deploy-registry.test.mjs` (stubs, no host contacted; harness shared with the other suite in `scripts/deploy-test-kit.mjs`).

### Hardened compose profile

`scripts/docker-compose-hardened.yml` (`COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml` in `back/.env`) is for an app that must stay isolated from the machine it shares, typically one that holds credentials of other systems and runs next to something more sensitive (FleetForge deploys its MCP gateway with it, beside the fleet's control node: profile `webapp_hardening`). Same deploy flow as `docker-compose.yml` (staging, maintenance, back-lb reload, rollbacks); why each option is there: the file's header.

**Selecting it: `--harden` (or the variable).** `./scripts/run.sh prod --harden --no-update-common` (same for `preprod`, `rollback`, `--migrate`; `./scripts/run.sh --harden prod` works too) is **strictly equivalent** to having `COMPOSE_FILE_NAME=scripts/docker-compose-hardened.yml` in `back/.env` or in the environment, which keeps working unchanged (what the deployment tooling writes today). The flag exists because the variable is invisible (not in `--help`) and, forgotten, silently deploys the default non-hardened compose file. With `--harden` the choice is never silent: the script **stops with exit 1, before the library sync and before anything is built or started**, when `scripts/docker-compose-hardened.yml` does not exist (relative to the project root; no fallback to the default file) or when `COMPOSE_FILE_NAME` already names another file (the message says where it comes from: the environment or the env file); `COMPOSE_FILE_NAME` naming the hardened file itself is not a conflict. The flag reaches `migrate-db.sh` and `deploy-full.sh` through `DEPLOY_HARDEN=1` (also accepted as a variable: `1|true|on|yes`; any other non-empty value but `0|false|off|no` is refused) and `run.sh` also exports `COMPOSE_FILE_NAME` so an older `deploy-full.sh` (the one of a `DEPLOY_FROM_MAIN` clone, which ignores the flag) deploys the same file. With `DEPLOY_FROM_MAIN=true`, `deploy-full.sh` itself does the same check and export before the clone (also when launched directly with `--harden`: a conflict or a missing file stops it before the fetch) and pins `COMPOSE_FILE_NAME` at the end of the env file copied into the tree (an empty `COMPOSE_FILE_NAME=` line of `back/.env` would otherwise override the export for an older script). `--harden` with `dev`, `stop` or `status` is refused. One resolver, `scripts/lib/compose-file.sh` (`resolve_compose_file_path`), is shared by `run.sh`, `deploy-full.sh`, `migrate-db.sh` and `restart.sh`; without the flag and without the variable it returns exactly what they computed before (`COMPOSE_FILE_NAME` or the default of the DB engine).

- **Code services** (`back`, `back-worker`): a dedicated host account (`user: HARDEN_RUNTIME_UID:HARDEN_RUNTIME_GID`, never root nor `node`), read-only root filesystem with a `/tmp` tmpfs (`HOME=/tmp`), every capability dropped, `no-new-privileges`, memory/CPU/process limits (`HARDEN_BACK_MEM_LIMIT` 1g, `HARDEN_BACK_CPUS` 1.0), no published port. The image creates `/app/shared`, `/app/logs` and `/data` owned by that account (build arg `APP_RUNTIME_OWNER` of `back/Dockerfile` and `Dockerfile.prebuilt`, default `node:node`), so the new named volumes are writable by it. Volumes: `shared_directory` on `/app/shared` (**served publicly** by the front under `/images/graphs`, mounted read-only there), `back_logs` on `/app/logs` (`LOG_DIR` pinned to it), `app_data` on `/data` (private, unused unless the app sets `APP_DATA_DIR=/data`).
- **Network**: one project network on a fixed `/24` (`HARDEN_SUBNET`), `front` and `back-lb` at fixed addresses (`HARDEN_FRONT_IP`, `HARDEN_BACK_LB_IP`), so the host firewall and the back's `TRUST_PROXY` (an explicit list: relays, front, back-lb) can name them. Ports with a literal address: `0.0.0.0:${VITE_PORT}:80` and `0.0.0.0:${NODE_PORT}:${NODE_PORT}` (IPv4 only, filtered in `DOCKER-USER` by the host), Postgres and Redis on `127.0.0.1` only.
- **back-lb**: trusts `X-Forwarded-For` only from `HARDEN_BACK_LB_REALIP` (`set_real_ip_from <IPv4>;` directives on one line, checked before nginx starts) and REWRITES it to the client address for the back (never appends); 128 KB body limit, 180 s read timeout, maintenance 503 as usual. No `Upgrade` header (no WebSocket through `NODE_PORT`; SSE works: buffering off), no `proxy_next_upstream` (a failing replica is not retried on another one).
- **Redis**: `REDIS_PASSWORD` required (characters `[A-Za-z0-9._~+/=-]`), `REDIS_MAXMEMORY` (`[0-9]+(b|kb|mb|gb)?`) and `REDIS_MAXMEMORY_POLICY` (a Redis eviction policy) checked before Redis starts, all written to a 0600 config file on its volume, never on a command line (`ps`); healthcheck through `REDISCLI_AUTH`.
- **Never**: a host path mount, the Docker socket, `vmagent` (it mounts the socket: no `PROMETHEUS_REMOTE_WRITE_URL(S)`), `voice-engine` (`VOICE_ENGINE=on` is refused), any service but `back`, `back-worker`, `back-lb`, `front`, `db`, `redis`, an `external`/named volume or network. `db` and `front` get no `env_file` (the app's secrets stay in the code services).
- **Fail closed**: every variable above (and `NODE_PORT`, `VITE_PORT`, `DB_PORT`, `REDIS_PORT`, `DB_USER`, `DB_NAME`, `DB_PASSWORD`) is `${VAR:?…}`: unset or empty, Compose refuses the file and nothing starts. They are written to `back/.env` by the deployment tooling (FleetForge's `webapp` family), which also checks the file before deploying and the running containers after.
- **Limits**: self-hosted Postgres only (it defines `db`: refused for `sqlite`/cloud engines; a SQLite variant would be a separate file without `db`, with the `sqlite_data` volume). Volumes have no fixed name: the database volume is `<PROJECT_NAME>-back-<host>_postgres_data`, so a renamed host or project, or an app switching from `docker-compose.yml`, starts on an EMPTY database (restore a dump). Front and back on the same host (one compose project, one network). An app that writes outside `/tmp`, `/data`, `SHARED_DIRECTORY` and its log dir (e.g. `PrivateStorageService` without `APP_DATA_DIR`) fails on the read-only root: set `APP_DATA_DIR=/data` — **never** a path under `/app/shared`, which the front publishes. `/tmp` is a tmpfs without a size of its own, bounded only by `mem_limit` (the deployment check requires exactly `/tmp`).
  - **What the file alone does not guarantee.** Compose only refuses EMPTY variables: `HARDEN_RUNTIME_UID=0` (or `root`, `-5`), `HARDEN_BACK_CPUS=0` or `HARDEN_BACK_MEM_LIMIT=0` pass `docker compose config`. "Never root, never `node`, limits > 0" comes from the deployment tooling: FleetForge writes the uid/gid only when they match `^[1-9][0-9]*$` (`render.yml`, account it created) and its run-time check compares each container's `Config.User`, `Memory > 0` and `NanoCpus > 0`, stopping the app otherwise. The back keeps its image's entrypoint, so there is no `id -u` guard in the container. Egress is not filtered either: the back reaches whatever the host routes (Internet, `169.254.169.254`, the bridge gateway `.1` and through it the host's ports); restricting it is the host firewall's job (FleetForge profile), not this file's. `db` uses `POSTGRES_HOST_AUTH_METHOD: md5` like `docker-compose.yml` (`scram-sha-256` is preferable, to change in every file at once). `db`, `redis`, `back-lb`, `front` keep the capabilities their images need to drop to their own user (only unused ones are dropped) and `back-lb` keeps a writable root (maintenance flag).
- Tests: `node --test scripts/docker-compose-hardened.test.mjs` (invariants; the rendered checks need the Docker CLI, no daemon), the hardened cases of `scripts/deploy-versions.test.mjs` and `node --test scripts/harden-flag.test.mjs` (the `--harden` flag vs the variable, refusals, option positions; stubs, no Docker, no host).

### Project compose override (`COMPOSE_OVERRIDE_FILE`)

A project that needs one more volume, `group_add`, environment variable or label on a template service (a host socket directory for a sidecar, say) writes a small **override file** instead of copying a template compose file and keeping the copy aligned by hand. Compose merges it on top of the compose file the deployment already uses (`docker-compose.yml`, `docker-compose-cloud.yml`, a `COMPOSE_FILE_NAME` copy, or the hardened profile).

- **Which file.** `COMPOSE_OVERRIDE_FILE` (`back/.env*` or the environment): a path relative to the project root, inside it (no absolute path, no `..`; a leading `./` is fine). Unset: `scripts-local/docker-compose.override.yml` **when it exists**, otherwise nothing: a project without the file and without the variable deploys byte-for-byte as before. An explicit value naming a missing file **stops the script (exit 1) before anything is synchronised, built, pushed or started** (`run.sh` checks it before the library sync; no fallback to the default file or to none). `COMPOSE_OVERRIDE_FILE=` (set, empty) disables the override, the default file included: the one case where an empty value differs from an unset one (`COMPOSE_FILE_NAME=` empty is read as unset). The environment variable `COMPOSE_FILE` (Compose's own) is refused while an override is active: it would replace the file list.
- **Merge semantics** (Compose's own): maps (`environment`, `labels`) merge key by key and scalars of the override replace those of the base; lists such as `group_add`, `ports` or `cap_add` are **appended**; `volumes` are merged by mount point (same target: the override wins, otherwise appended) — checked by the real-Compose test of the suite for `group_add`, `volumes` and `environment`. A service the override names must exist in the base file, or carry its own `image`/`build`. `back-worker` is a separate service from `back`: name both when both need the change (with `BACK_WORKER=off` there is only `back`). The file is interpolated with the same variables as the base (`back/.env*`, as staged); a required one is written `${VAR:?message}`. Write relative paths as the template files do, from `scripts/` (`../back`, `../front`): the staged copy gets the same rewrite as the main file.
- **Staging.** `deploy-full.sh` copies it into the build context next to `docker-compose.yml`, named `docker-compose.override.yml`, which Compose loads on its own whenever a call gives `--project-directory <context>` and no `-f`: every `docker compose` call of `deploy-full.sh` and `lib/deploy-versions.sh` (build, up, rm, ps, exec, the compose model of registry mode, automatic and manual rollbacks, stop of the old containers, the DB backup steps) is exactly that, so no call site can miss it. A rollback stages it too. `migrate-db.sh` (`--file`) and `restart.sh` (`-f`) name their compose file, which disables that auto-load: they pass the override as a second file. Resolver and staging: `scripts/lib/compose-file.sh` (`resolve_compose_override_path`, `stage_compose_override`, `override_preflight`).
- **`--harden`.** The override is merged on top of the hardened file as well. The hardened profile's guarantees (no host path mount, no extra capability, fixed network...) are **not** re-checked on the result: an override can loosen them, and what it adds is the project's responsibility.
- **`DEPLOY_FROM_MAIN=true`.** The override is a tracked project file: the clean tree stages **main's version**, never the working copy's. The path resolved in the working copy (default or explicit) must exist in `origin/main`, and main must record deploy scripts that know the variable (`lib/compose-file.sh` with `resolve_compose_override_path`); otherwise the deploy stops before anything is built (`commit and push it first`, or `COMPOSE_OVERRIDE_FILE=` to deploy main without it): never a deploy of main silently without the override. This is the existing pattern: only git-ignored inputs are copied from the working copy, tracked files come from main.
- **Not covered.** `run.sh dev` and `stop.sh` use their own compose files (`docker-compose-dev.yml`, `docker-compose-preprod.yml`) and ignore it; `stop.sh` brings a project down by name, which does not need the override.
- **Example** (`scripts-local/docker-compose.override.yml`; a host socket directory readable through a group, `BACK_WORKER=off`):

```yaml
services:
  back:
    group_add:
      - "${SIGNAL_SOCKET_GID:?SIGNAL_SOCKET_GID is required}"
    volumes:
      - /srv/vx-signal/run:/run/vx-signal
```

- Tests: `node --test scripts/compose-override.test.mjs` (resolver, every compose call of a deploy, rollbacks, `--harden`, `migrate-db.sh`, `restart.sh`, the real Compose CLI for the merge rule; stubs, no host) and the `DEPLOY_FROM_MAIN` cases of `scripts/deploy-from-main.test.mjs`.

### Stop & Status
```bash
./scripts/run.sh stop dev         # Stop dev environment
./scripts/run.sh stop preprod     # Stop preprod environment
./scripts/run.sh stop all         # Stop everything
./scripts/run.sh status           # Show running services
```

## Environment Files

| File | Purpose |
|------|---------|
| `back/.env.dev` | Local development |
| `back/.env.preprod` | Pre-production (cloud DB + optional cloud Redis) |
| `back/.env` | Production |

### Required Environment Variables

| Category | Variables | Description |
|----------|-----------|-------------|
| **Project** | `PROJECT_NAME`, `NODE_PORT`, `FRONT_PORT` | Project identity and port mapping |
| **Database** | `DB_ENGINE`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_NAME`, `DB_PASSWORD` | Postgres connection (`DB_ENGINE`: `postgres`, `cloud`, `supabase`, `neon`) |
| **DB options** | `DB_SSLMODE`, `DB_SSLROOTCERT`, `DB_POOLSIZE`, `DB_SCHEMA_MODE` | SSL, pool tuning, schema management (`sync` / `migrations` / `manual`) |
| **SQLite** | `DB_ENGINE=sqlite`, `DB_PATH` | Local file database instead of Postgres, single instance (see `modules_shared/database/README.md`). Written by the wizard (`DB_PATH=data/<project>.db`); `better-sqlite3` is added to `back/package.local.json` |
| **Database engine (scripts)** | `DB_ENGINE` | The only engine variable (the former `DATABASE_ENGINE` is refused by the back and by every script: rename it). `scripts/lib/db-engine.sh` is the single reader: `postgres`/`selfhosted` use `docker-compose.yml` (the `db` Postgres service), every other engine (`cloud`, `supabase`, `neon`, `sqlite`) uses `docker-compose-cloud.yml`, which has no database container; a compose file with a `db` service is refused for those engines. With `sqlite`, deploys keep the file on the `sqlite_data` volume (`DB_PATH=/data/<project>.db` set by the compose file, `/data` owned by the `node` user), require a single back host, `backup-db.sh` / `restore-db.sh` handle SQLite (online backup of the file, local or inside the remote back container; remote restore is manual), while `migrate-db.sh`, `migrate-server.sh` and `populate-db.sh` refuse to run (Postgres only) |
| **Security** | `ADMIN_TOKEN`, `CRYPT_DB_MASTER_KEY`, `CRYPT_DB_DERIVATION_SALT`, `CRYPT_SESSION_PRIVATE_KEY`, `CLIENT_ORIGINS` | Anonymous-mode admin key, encryption keys, CORS (`*` refused in production) |
| **HTTP server** | `HOST`, `TRUST_PROXY`, `RAW_BODY_PATHS`, `WEBHOOK_BODY_LIMIT`, `APP_VERSION`, `LOG_DIR`, `LOG_TO_FILE`, `APP_DATA_DIR` | Listen address, proxy trust, webhook raw-body paths and their body limit (1mb), version in `/api/v1/health`, file logs (all optional, see `back/.env.example` and `nest/common/README.md`) |
| **Front served by the back** | `SERVE_FRONT_DIR` | Optional same-origin front (directory of the built front); see « Servir le front » in `nest/common/README.md` |
| **With the `user` module only** | `VITE_REOWN_PROJECT_ID`, `VITE_AUTH_CHAIN_POLICY`, `ADMIN_WALLET`, `TECH_TOKEN`, `JWT_SECRET` | Reown/WalletConnect auth, wallet admin, JWT (see `back/.env.example`) |
| **Deployment** | `FRONT_HOSTS`, `BACK_HOSTS`, `REMOTE_USER`, `REMOTE_SSH_PORT`, `SSH_KEY_FILE`, `REMOTE_CONTEXT_NAME`, `REMOTE_APP_DIR` | Remote Docker deployment |
| **Notifications** | `PROWL_API_KEY` | Push notifications (optional) |

**Behind a reverse proxy, set `TRUST_PROXY` to a list.** In production the chain is client → your reverse proxy → `back-lb`
(the nginx of `scripts/docker-compose.yml`) → `back`, each proxy appending its peer to `X-Forwarded-For`. The production default
`TRUST_PROXY=1` trusts `back-lb` only, so `req.ip` is the reverse proxy for every client and the rate limiter puts all anonymous
traffic in one bucket. Set `TRUST_PROXY=loopback,linklocal,uniquelocal,<reverse proxy IP>[,<other proxy IP>]` (trust by address, any
number of hops) and keep the `back-lb` port reachable only through those proxies. Why a hop count is fragile and what the list
guarantees: `nest/common/README.md`, « IP du client derrière les proxys ».

## Needed Customizations

- [ ] Update `back/src/config/defaultConfig.ts` with project-specific defaults
- [ ] Configure `back/.env` and `back/.env.dev`
- [ ] Update `FEATURES.md` with project capabilities
- [ ] Run the back once to seed the configuration, then start the front and check that the config resolves
- [ ] New features: create the module on both stacks with its translations and config schema upfront, reuse the shared utilities

## Dockerfiles

| File | Purpose |
|------|---------|
| `back/Dockerfile` | Full multi-stage build (deps, `nest build`, runtime; env at runtime), built by both compose files |
| `back/Dockerfile.prebuilt` + `back/.dockerignore.prebuilt` | Used by `deploy-full.sh` when the back was compiled locally (the usual path): prod deps + runtime only, whitelist context (`package*.json`, `*.tgz`, `*.crt`, `dist`, top-level `_*` staged entries) |
| `front/Dockerfile` | Full build (Vite) then nginx |
| `front/Dockerfile.prebuilt` + `front/.dockerignore.prebuilt` | Used by `deploy-full.sh` after a local front build: nginx + `dist` only |

Env files never enter a build context: `.dockerignore` excludes them by pattern (`**/.env*`), and a registry build is refused when it does not. `scripts/tarball.sh` leaves them (and the logs) out of the archive too.

Every project builds from these files: `back/Dockerfile`, `back/.dockerignore`, `front/Dockerfile` and `front/nginx.conf` are links from `config-links.json`, the `*.prebuilt` files are read from the template by `deploy-full.sh` and never copied into a project. `deploy-full.sh` refuses to deploy when one of the linked Docker files is a project copy or points elsewhere (`node scripts/link-config.mjs --check --only=<target>,...`; without `--only`, every shared config file). A `back/Dockerfile.selfhosted` left in a project is unused (every compose file builds `Dockerfile`). Build args of the back image: `APP_RUNTIME_DIR` (writable runtime dir under `/app`, `shared` in the compose files) and `APP_RUNTIME_OWNER` (owner of that dir, `/data` and `/app/logs`, default `node:node`; the hardened compose passes its dedicated account).

`front/nginx.conf` is shared (linked from the template). An app that needs its own `location` blocks (a streaming gateway, large request bodies, long timeouts) writes them in a real file `front/nginx.locations.conf`: `deploy-full.sh` splices it at the `# @app-locations` marker, before the generic `/api/` block (`scripts/merge-nginx-locations.mjs`). Never replace the shared `nginx.conf` for that.

**Security headers and `add_header` inheritance**: the server block sends `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and the report-only CSP (its value written once, `map … $vx_csp_report_only` at the top of `nginx.conf`). nginx drops ALL of them in a location that sets any `add_header` of its own, so every such location (the SPA `location /` and its PWA/asset sub-locations, the OAuth consent and error pages `/oauth/consent` and `/oauth/error`: enforced `frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin`, `Cache-Control: no-store`) repeats the four lines first; an app location in `front/nginx.locations.conf` that adds a header must do the same (`add_header Content-Security-Policy-Report-Only $vx_csp_report_only always;`). Check: `node scripts/nginx-security-headers.mjs <nginx.conf>` (on a merged file too; spec `scripts/nginx-security-headers.test.mjs`): it also checks the VALUES (`X-Frame-Options` is `DENY` or `SAMEORIGIN`, `X-Content-Type-Options` is `nosniff`; a variable is refused, it cannot be verified), requires `always` on each of the four (without it nginx omits the header on error responses), and treats an `if { … }` that adds a header like a location (it replaces the headers of the level above, so it repeats the four). It also refuses `Referrer-Policy` `unsafe-url` / `no-referrer-when-downgrade`, an empty report-only CSP, any `add_header_inherit` (it changes the replace-not-merge inheritance the guard models) and any `add_header` statement it cannot parse. Not an `include` snippet: the prebuilt image ships `nginx.conf` alone.

**App extra headers** (`scripts-local/nginx-extra-headers.conf`, optional, at the PROJECT root): response headers that only one app needs on its documents (for example `Document-Isolation-Policy`), ADDED to the template's, never replacing them. `deploy-full.sh` (`prepare_front_build`) reads the file on the host and replaces every `# @app-extra-headers` marker of the staged `nginx.conf` by its lines (`scripts/merge-nginx-extra-headers.mjs`), after `nginx.locations.conf` and before the guard above; the prebuilt image still ships `nginx.conf` alone and the Docker build context never needs `scripts-local/` (the merge happens before any build path). The markers are only in the locations that serve the app's documents and scripts: `location /` (the SPA and its HTML fallback), the PWA files and the hashed assets (a nested location replaces its parent's headers, so each one repeats the app's lines); never in `/api`, the SSE location, the `/oauth` pages or an app's own `nginx.locations.conf` blocks (`/connectors/oauth`, `.well-known`…). The build FAILS on anything but blank lines, `#` comments and single `add_header <Name> "<value>" always;` statements (quoted value without `$ { } ;`), on a header the template already sets (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, the CSPs, `Cache-Control`: a second `add_header` would send it twice) and on a file whose `nginx.conf` has no marker. No file = `nginx.conf` untouched, byte for byte: the other apps of the template are unaffected (spec `scripts/merge-nginx-extra-headers.test.mjs`, which also runs `nginx -t` on the result when nginx is installed). A static host other than nginx (Cloudflare Pages `_headers`) states its own headers itself.

## Common dependency baseline (front)

`front/package.base.json` is the single source for any dependency more than
one consuming app needs. A dependency of a feature unique to an app goes in
the `package.fragment.json` of that feature (`<stack>/src/modules/<feature>/`,
merged after the shared modules' fragments; two fragments disagreeing on a
version print a warning). `package.local.json` (project-wide overlay) stays
minimal: `scripts` (only project-specific ones; the base provides `dev`, `build`, `test`, `test:watch`, `update:libs` on the front and `start:prod`, `migrate` (`.env.dev`), `migrate:prod` (`.env`), `update:libs` on the back), `overrides`/pins and tooling used by project scripts. Before adding a new dependency to a project's `package.local.json`,
check whether another app on the template already carries the same package;
if so, it belongs in the base instead, so all apps track one version instead
of drifting apart silently.

Web3 / auth dependencies (`wagmi`, `viem`, `@reown/*`, `@openfort/openfort-js`, `@tanstack/react-query`,
`@base-org/account`, and on the back `bip322-js`, `jsonwebtoken`, `otplib`, `qrcode`, `tweetnacl`, `viem`) are NOT in this baseline anymore: they live in the `user` module's `package.fragment.json`
(react and nest) and are merged by `build-package.mjs` only when `user` is listed in `shared-modules.json`.
The version pins and the rationale for the `@wagmi/core` overrides are documented in `reactcommon/user/README.md`.

## User management (optional)

User management is enabled **only by listing `user` in `shared-modules.json`** (no environment variable).

- **Without `user`** (public default: `common`, `database`, optionally `voice`): anonymous mode. No login button, no web3 dependency
  in the bundle. The admin area (`/admin/*`) is protected by the `ADMIN_TOKEN` back env variable (>= 32 random chars,
  `openssl rand -hex 32`; empty = admin disabled). The front asks for the key once, keeps it in `sessionStorage` and sends it as
  `Authorization: Bearer`; a logout button appears in the header when it is set. `GET /api/v1/admin-session` returns 401 without a valid token.
  **Local trust mode** (single-user desktop/local app): `LOCAL_TRUST=true` + `HOST=127.0.0.1` makes requests from the loopback interface (socket address, local `Host` on `NODE_PORT`, `Origin` absent or local, no proxy header) administrators without a key; `admin-session` then answers `mode: 'local-trust'` and the front hides the key form and the logout button. The back refuses to start if `LOCAL_TRUST=true` and `HOST` is not a loopback address; the mode has no effect with the `user` module. Never enable it on a server. Details: `nest/common/README.md`.
- **With `user`**: full accounts, Reown login, wallet-based admin (`ADMIN_WALLET`), `/admin/user`. `user` needs only `common`
  (and `database`); `commerce` and `infra` are optional extras, see below. Nothing else to configure besides the usual `user` variables.

How it works: every shared module may expose a plugin (`plugin.ts` on the back, `plugin.tsx` on the front). `link-shared.mjs`
generates `back/src/modules_shared/plugins.generated.ts`; `front/src/plugins.ts` uses `import.meta.glob`. `AppModule.ts`, `App.tsx`,
`Router.tsx`, `Header.tsx` and `AppSidebar.tsx` read the plugins, so adding a module needs no edit there. The npm dependencies of a
module (e.g. wagmi/Reown for `user`) live in its `package.fragment.json`, merged by `build-package.mjs` when the module is linked.
On the back, `link-shared.mjs` warns about a listed module that has no plugin and that no file imports (candidates for removal from `shared-modules.json`).

Back plugin format (`NestModulePlugin`, details in `nest/common/README.md`, « Plugins »): `{ id, module?, modules?, order?, auth? }`.
`module` is a Nest module or a **factory** `(options) => DynamicModule`; `modules` adds further modules of the same folder; `order`
(default 100, lower first, ties in `shared-modules.json` order) sets the registration order. `AppModule.ts` imports
`sharedPluginModules` (generated). The options of factory plugins are given by the app in `back/src/config/pluginOptions.ts`
(created empty by the template, typed `PluginOptions`, keyed by plugin id); a missing option stops the app at startup with the plugin id
and the missing keys. Listed modules without a plugin are libraries imported by other modules: never write a plugin for them.

**Rate limiter**: `common` ships a global limiter (`@nestjs/throttler`, in `package.base.json`), ALWAYS ON since 2026-10-30 (the
`common_throttleEnabled` switch was removed: an existing app comes under it at its first update of `common`) — limits
`common_throttleDefaultLimit` 300 / `common_throttleDefaultTtlMs` 60000 (admin configuration), plus the route budgets of `common`'s
anonymous routes; `REDIS_URL` shares the counters between replicas. It counts per user, else per `req.ip`: deploy `TRUST_PROXY` =
the list of the app's proxies with it (Ansible role `webapp-env-update`). An app must not register its own global `ThrottlerModule` +
`ThrottlerGuard` (each request would be counted twice).

## Optional shared modules (`infra`, `commerce`, `oauth`)

`user` never imports `infra` or `commerce`, so a project can run with accounts only. They are plain shared modules: list them
in `shared-modules.json` with `node scripts/add-module.mjs <id>` (`--remove <id>` to drop them). **No edit of `AppModule.ts`**:
each ships a `plugin.ts` that `link-shared.mjs` collects into `plugins.generated.ts`.

| Module | Adds | Without it |
|---|---|---|
| `commerce` | products, orders, subscriptions; a tier is paid when an active recurring product grants it (`TIER_PRICING_PROVIDER`) | every tier is free |
| `infra` | health contributor (`HEALTH_CONTRIBUTORS`; `GET /api/v1/health` itself ships with `common`, so Docker healthchecks work without `infra`), Redis cache (`KEY_VALUE_CACHE`), Prometheus incl. `app_total_users` / `app_active_users_24h` (`USER_METRICS_SINK`) | tiers are read from the DB each time, no user gauges |
| `oauth` | OAuth2 token toolkit (parsing, refresh, PKCE) | n/a |

`helmet` is in the base `package.json` of every generated project (HTTP hardening in `common/bootstrap`); an existing project gets it the next time its `package.json` is regenerated (`build-package.mjs`).

The extension-point tokens are defined in `nest/common/types/ExtensionPoints.ts`; the optional module provides them globally and
`user` injects them with `@Optional() @Inject(TOKEN)`. The wizard adds `commerce` when you answer "selling", `infra` when you
answer "monitoring/health/Redis cache".

## Architecture

- **Monorepo**: `front/` (React + Vite + TypeScript) and `back/` (NestJS + TypeORM + Postgres)
- **Shared libraries**: modules from `.libs/vx-public` (MIT: common, database, voice) and `.libs/vx-private` (user, commerce, infra, ...),
  with `.libs/apptemplate` as alias of the template (legacy layout: `nestcommon`, `reactcommon`) — symlinked into `modules_shared/` by `link-shared.mjs`
- **Module-first**: business domains as dedicated modules, mirrored between front and back
- **Configuration**: seeded to DB via `defaultConfig.ts` (project-specific) + `configSchema.ts` (module-level)
- **Internationalization**: `back/src/locales/` — `common.*.json` + `custom.*.json`

## Create a project

```bash
./template/scripts/create-project.sh            # interactive wizard (Node >= 24: npm 11, see `engines` of the package bases)
./template/scripts/create-project.sh my-app ~/projects --yes --entity "Acme" --email me@acme.io
./template/scripts/create-project.sh --answers project.config.json --yes     # replay / CI
./template/scripts/create-project.sh --dry-run ...                           # print the plan, write nothing
```

The wizard **never edits code**: it picks modules and produces configuration; the wiring goes through the modules'
plugins (`plugin.ts` / `plugin.tsx`). Questions (Enter = default; each has a CLI equivalent, see `--help`):

| # | Question | Effect |
|---|---|---|
| 1 | name, site name, publisher entity, contact email, ports | placeholders, `.env.dev` |
| 2 | access to the private modules? | mounts `vx-private` (`--private`) |
| 2b | **desktop application (Tauri)?** (`--desktop` / `--no-desktop`, default no; `--desktop-name` [site name], `--desktop-identifier` [`com.example.<name>`]; asked before the database) | writes the `desktop` section of `project.config.json` (`enabled`, `productName`, `identifier`, `sidecars: []`); enabled: SQLite becomes the proposed database, multi-user is not asked, local trust (3') is proposed (default yes); copies `desktop/` (the shell, `desktop.config.json` filled with the name and the reverse-domain identifier, `tauri.conf.json` synced) and `.github/workflows/build-desktop.yml`, and adds `desktop:dev` and `desktop:build` to `back/package.local.json` (see « Desktop application »). Refused with the `user` module, with a database other than SQLite or with an identifier that is not a reverse domain (letters, digits, hyphens, at least two dot-separated parts) |
| 3 | **multi-user application** (accounts, login)? | yes: the `user` module and what it `requires` (`common` only); no: anonymous mode, `ADMIN_TOKEN` generated in `back/.env.dev` |
| 3' | **single-user local application (local trust mode)?** (asked last, only without the user module; `--local-trust`) | writes `LOCAL_TRUST=true` and `HOST=127.0.0.1` in `back/.env.dev` (`ADMIN_TOKEN` is still generated) |
| 3a-c | login methods, sign-up (open / invitation / waiting list), several organizations | seeded values in `back/src/config/defaultConfig.ts` (+ `waitlist` / `tenant` modules); declared by the `user` manifest |
| 4 | **selling** (products, subscriptions)? | `features.commerce.enabled` seeded `true` / `false` and adds the `commerce` module (declining leaves it out); needs multi-user |
| 4b | **monitoring / health / Redis cache** (`infra`)? | adds the `infra` module (default yes when multi-user, else no) |
| 5 | functional modules (grouped by category, with description) | closure of `requires` shown before confirmation |
| 6 | database (selfhosted / cloud / supabase / neon / **sqlite**), Redis (default no) | `DB_ENGINE`, `.env` blocks; sqlite: `DB_PATH=data/<project>.db`, no `DB_*` Postgres variables, `better-sqlite3` in `back/package.local.json`. The question is asked **before** the modules: those that do not support the engine are not offered |
| 6b | **installable app (PWA)?** (`--pwa` / `--no-pwa`, default no; `--pwa-name`, `--pwa-short-name` (12 characters at most), `--pwa-theme-color`, `--pwa-background-color`) | writes the `pwa` section of `project.config.json` (`enabled`, `name`, `shortName`, `themeColor`, `backgroundColor`; name defaults to the site name, colors to a neutral pair); enabled: copies `front/pwa.plugin.ts`, `front/pwa-assets.config.ts`, `front/src/sw.ts`, `front/src/components/PwaInstallButton.tsx`, keeps the PWA tags of `front/index.html`, the `Header` button and the PWA lines of `front/public/_headers`, and adds `vite-plugin-pwa`, `@vite-pwa/assets-generator`, `workbox-*` and the `pwa:icons` script to `front/package.local.json` (see « Front public files and PWA ») |
| 7 | languages | `back/src/locales/custom.<lang>.json`, `back/src/locales/common.<lang>.json` (canonical subset of `back/locales/`), `localesLanguages`, `localeDefault` |
| 8 | recap | confirmation, then generation |

Files produced: `shared-modules.json`, `project.config.json` (the answers: replay or add a module later),
`back/.env.dev` + `back/.env.example` and `front/.env.dev` + `front/.env.example` (the `# @module <id>` ... `# @end`
blocks of the template examples are kept only for the linked modules; `# @module !user` = "when `user` is NOT linked"),
`.env.example` being generated like `package.json`: `build-package.mjs` rewrites it on every install/build from the
template example, the `env` of the linked modules' `module.json` and the project's `<stack>/.env.example.local`
(project-specific variables and notes — the only file to edit), so it follows the template and the module list,
all `.env*` files use the same 3 sections (`# ===== 1. Common — required =====`, `2. Common — optional`, `3. App-specific`): section 1 and 2 come from the template and module manifests, section 3 is the content of `<stack>/.env.example.local` (the generator adds its header),
`back/src/config/defaultConfig.ts`. Inconsistent answers are refused with a message (private module without private access,
selling without accounts, a module that does not support the chosen database, unknown module...).

### Front build — public env guard (`viteConfig.ts`)

Every `VITE_*` value is inlined into the public bundle: never put a secret there (Prowl keys and `TECH_TOKEN` belong to
`back/.env`; the template no longer ships `VITE_PROWL_API_KEY` / `VITE_TECH_TOKEN` nor registers a tech token in
`front/src/config/configApis.ts`). `createViteConfig()` adds `envGuardPlugin()` (`vx-env-guard`, first plugin):
- it rewrites `import.meta.env ? import.meta.env.X : void 0|undefined` (and `import.meta.env && import.meta.env.X`) to
  `import.meta.env.X` — the guard of zustand's devtools middleware (pulled in by wagmi / Reown) made Vite inline the
  WHOLE env object, every `VITE_*` value included, into the `vanilla-*.js` chunk;
- at `generateBundle`, it **fails the build** (since 2026-10-18; it only warned before) when the value of a `VITE_*`
  variable whose name matches `/TOKEN|SECRET|PASSWORD|PRIVATE|API_KEY/i` (8 characters or more) is found in an emitted
  file, without printing the value. A key that is public by design (e.g. a publishable key) is listed per app:
  `createViteConfig({ allowPublicEnv: ['VITE_OPENFORT_PUBLISHABLE_KEY'] })`. Only `vite build` runs this check (not the
  dev server); variables of the build machine's shell count too (`loadEnv` reads them).

### Front public files and PWA

Every project gets `front/public/` (copied once, then project-owned): `robots.txt` (allow all), `_redirects` (SPA fallback
`/*  /index.html  200` for Cloudflare Pages), `_headers` (`index.html` never cached, `/assets/*` immutable) and a neutral
`favicon.svg` (replace it with your logo: the header, the landing page and the route loader of the template use it, there is no `images/logo-main.*` file). `front/src/main.tsx` installs a **one-shot reload on `vite:preloadError`** (a tab
opened before a deploy asks for a chunk the new deploy removed): `installPreloadErrorReload` from
`common/utils/preloadReload.ts`, guarded against loops through `sessionStorage` (see `react/common/README.md`).

With the PWA enabled, the app is installable: `pwa.plugin.ts` (`vite-plugin-pwa`, `injectManifest`; manifest values come from
`project.config.json`), `src/sw.ts` (precache of the build assets + SPA navigation fallback; **`/api/` is never cached**,
data always comes from the network) and a header install button (`PwaInstallButton`, a dressing of the shared `common/pwa/components/PwaInstallButton`; shown
only when the browser offers the installation, and on iOS, where a press shows the steps of the Share menu). After creation, put your logo in
`front/public/favicon.svg` and run `npm run pwa:icons` in `front/` to generate the icons (`public/pwa-*.png`,
`maskable-icon-512x512.png`, `apple-touch-icon-180x180.png`, `favicon.ico`). `front/nginx.conf` serves `sw.js`,
`registerSW.js` and `manifest.webmanifest` with `Cache-Control: no-cache` (a cached service worker would block updates).
The wizard answers are in the `template/component-templates.json` « pwa » group; the `{{#PWA}}` ... `{{/PWA}}` blocks of
the copied files are kept or dropped according to `pwa.enabled`. Existing apps keep their own files.

An existing project gets the same result with `add-pwa.mjs` (nothing is overwritten):

```bash
node scripts/add-pwa.mjs --dry-run                       # print what would happen
node scripts/add-pwa.mjs --name "My App" --theme-color '#0a0a0a' --background-color '#0a0a0a' --source ~/logo-512.png
```

It copies the four PWA files, writes the `pwa` section of `project.config.json` (when the file exists), patches
`front/vite.config.ts` (`extraPlugins`), `front/index.html` (the missing tags only: a project `theme-color` is kept) and
`front/public/_headers`, adds the packages and `pwa:icons` to `front/package.local.json`, regenerates `front/package.json`, runs
`npm install` and generates the icons from `--source` (default `front/public/favicon.svg`; `--no-install`, `--no-icons` skip the last
steps). A file whose shape it does not recognise is left alone and the manual edit is printed. It does not wire `PwaInstallButton`
into the header (each project's differs): it prints the two lines to add. It is refused when the PWA files exist, or when the project
already has **another service worker** (a scope has one: move its `push` / `notificationclick` handlers into `src/sw.ts` and delete
the old file, or `--allow-existing-sw` to install first and merge after; AgentHub did this for its Web Push worker). The padded icons
(maskable, iOS) are filled with the `backgroundColor`. Icons of a **pixel-art** logo: upscale the source with nearest-neighbour to
512 px first, the generator resamples smoothly. Tests: `node --test scripts/add-pwa.test.mjs`.

Module manifest `<nest|react>/<module>/module.json`: `id`, `title`, `description`, `visibility`, `category`
(`core|users|business|ai|content|other`), `requires` (verified against the real imports by
`tools/check-boundaries.mjs --check-manifests`), `env` (variables added to `.env.example`), `questions` (module-specific
wizard questions with their effects: `config`, `configJson`, `env`, `modules`), and the optional `databases` (engine families the module
supports among `postgres` | `sqlite`; absent = all). A module that is not ported to SQLite (entities with Postgres-only
types or raw SQL) declares `"databases": ["postgres"]`; `create-project.mjs` and `add-module.mjs` then refuse it with a SQLite project
(`module "user" does not support the sqlite database (it supports: postgres)`), and so refuse the modules that `require` it.

The optional `requiredEnv` lists the variables the app **cannot start without**, `{ "name": "CRYPT_DB_DERIVATION_SALT", "generate": "openssl rand -hex 32", "hint": "why" }`
each (`name` UPPER_SNAKE_CASE, `generate` a shell command that prints a value, `hint` an optional line, `allowEmptyWhen` an optional `"OTHER_VAR=value"`: a blank
value is then accepted while OTHER_VAR has that value, trimmed and case-insensitive; when several modules declare the variable, only if they all declare the same
condition). A required value written in a file with `${` or `$(` outside single quotes is refused too (docker compose interpolates `${VAR}`, the scripts
refuse `$(...)`, see « Env files are data »): quote it `NAME='value'`. `scripts/check-required-env.mjs back [--root <project>]
[--no-process-env] <envFile...>` collects those of the modules `shared-modules.json` links and exits 1 (a message per variable on stderr: name, module, `generate`
command, file to edit, never a value) when one has no non-blank value in the env file(s) or, without `--no-process-env`, in the process environment (a file that
defines the variable wins, as with env-cmd). It runs in `run.sh dev` right after the library sync (it brings the manifests) and before anything starts (against `back/.env.dev`, not with `--infra-only`), in
`run.sh preprod|prod` before the database migrations (against the target env file, file only), and first in `deploy-full.sh` (against
`BACK_ENV_FILE`, file only since that is what ships; before the `DEPLOY_FROM_MAIN` clone, then again in its inner run against the clone's own manifests; not for
`--rollback` nor `--target=front`, which build and start no back), hence for `deploy-back.sh`, `deploy-front.sh` (back check skipped) and `run.sh preprod|prod`.
`common` declares `CRYPT_DB_DERIVATION_SALT` (required in every app since 2026-11-30; `CryptService` also refuses to build without it), with
`allowEmptyWhen: "CRYPT_DB_LEGACY_EMPTY_SALT=true"` for an install that ran with a blank salt (`nest/common/README.md`, « Configuration requise »). A variable several linked modules
declare is checked once, the message naming each of them. Tests:
`node --test scripts/check-required-env.test.mjs`.

Add or remove a module later (no code file is modified; `shared-modules.json`, `.env.example` blocks, `defaultConfig.ts`,
`package.json` and the module links are updated):

```bash
node scripts/add-module.mjs voice
node scripts/add-module.mjs --remove voice      # refused when another linked module requires it
```

It only touches what belongs to the modules added (the app's own files are never normalized): `project.config.json` keeps
its content (explicit `modules` list, stored answers, no `desktop` key added; only the answers of the questions the new
modules make applicable are stored, plus `--answer`s), `back/.env.dev` / `front/.env.dev` receive only the variables the new
modules declare (commented, appended when absent; a value is set only when the variable is not already set), `defaultConfig.ts`
receives only the entries the new modules bring (never those of the modules already linked), and the effects of a question
already applicable are not replayed (an unanswered `infra` question never links `infra` behind your back). A removal appends
nothing anywhere. Tests: `node --test scripts/create-project.test.mjs scripts/project-engine.test.mjs`.

### Desktop application

The desktop option turns the project into a Tauri 2 application (shell in `desktop/`, packaging scripts in `scripts/desktop/`,
details and `desktop.config.json` keys in `desktop/README.md`). Nothing is copied unless the option is chosen; the shell
runs the back with `DB_ENGINE=sqlite` and `LOCAL_TRUST=true`, hence the refusal with the `user` module or another
database. Declare extra processes (a Python engine...) in `desktop.sidecars` of `project.config.json` before creation, or in
`desktop/desktop.config.json` afterwards (`desktop.config.json` is the source of truth once the shell is installed).

```bash
node scripts/add-desktop.mjs --dry-run                 # existing project: print what would happen
node scripts/add-desktop.mjs --name "My App" --identifier org.acme.myapp
cd back && npm run desktop:dev                          # needs the Rust toolchain; builds nothing, uses back/dist and front/dist
./scripts/app.sh                                        # builds the app for this machine and launches it (--no-run, --no-build, --clean)
./scripts/bundle.sh                                     # packages in desktop/dist/: this machine's installer + win-x64 zip + linux-x64 tar.gz
./scripts/install.sh macos                              # builds for this machine and installs it (/Applications, /usr/local, %LOCALAPPDATA%\Programs)
```

`app.sh`, `bundle.sh` and `install.sh` (details in `desktop/README.md`, « Build and package scripts ») build back + front, call the project's
optional `scripts-local/desktop-prepare.sh <target>` (what `packaging.extraResources` copies, e.g. an embedded engine), then
`scripts/desktop/build-desktop.mjs`. `npm run desktop:build` (from `back/`) is `app.sh --no-run`.

`add-desktop.mjs` has the same effects as answering yes to the question: it copies `desktop/` and the workflow, writes the
`desktop` section of `project.config.json`, fills `desktop/desktop.config.json`, adds the two scripts to
`back/package.local.json` and regenerates `back/package.json`. It overwrites nothing: it is refused when the option is already
enabled, when `desktop/` or the workflow already exists, with the `user` module, with a database other than SQLite and with an
invalid identifier. The identifier names the OS data folder of the app: change the `com.example.*` placeholder before shipping.

## Vendored releases of shared modules (`modules_shared/<module>/core/`)

A shared module may vend a release built elsewhere (the WASM cores `voice-live`, `llm-client`, `conversation`: compiled JavaScript, `.d.ts`, `.wasm`) in its `core/` folder, byte for byte, with a `SHA256SUMS` in the folder that holds it (the module's `scripts/vendor-core.mjs` writes it). The template treats **every** such folder the same way, with no per-module list:

| Where | Rule |
|---|---|
| `back/tsconfig*.json` | `exclude` `**/modules_shared/*/core/**/*.js`: the types come from the `.d.ts`, the `.js` is neither compiled nor emitted. |
| `back/jest.config.js` | `transformIgnorePatterns` keeps `/node_modules/` and `/(nest\|react\|modules_shared)/[^/]+/core/.+\.js$`: the vendored `.js` is final (an app's `jest.transformIgnorePatterns` in `package.local.json` REPLACES the array: list both entries again). |
| `back/package.base.json` `postbuild` | `scripts/copy-vendored-cores.mjs` copies each folder that holds a `SHA256SUMS` under a linked module's `core/` into `dist/modules_shared/<module>/…` (links to files dereferenced, a link to a directory never followed so a cycle cannot crash the build; nothing for an app without such a folder). An app's own `postbuild` in `package.local.json` overrides it: drop it to use the generic one. |
| `back/nest-cli.json` `exec` | `nest start` / `start:dev` / `start:debug` never run `postbuild` and `deleteOutDir` empties `dist` at each launch, so the same script runs before every (re)start of the app (`node …/copy-vendored-cores.mjs && node`, executed in a shell, the nest default): without it a fresh clone dies on `Cannot find module './core/…'`. |
| `npm run theme:check` | skips a folder holding a `SHA256SUMS` ONLY under `modules_shared/<module>/core/` or `.libs/<lib>/(nest\|react)/<module>/core/` (a marker anywhere else, `front/src` included, is ignored) and prints each skipped folder (`--json`: `skipped`). |
| `tools/license-headers.mjs`, the entity glob of `database` | already skip such a folder / a module's `core/`. |

A module's own sources never go under `core/` with a `SHA256SUMS` (those are copied, not compiled).

## Library scripts (vx-public / vx-private)

| Script | Purpose |
|---|---|
| `scripts/create-project.sh [options] [<name> [dir]]` | New project (wizard above): mounts `vx-public` (+ `vx-private`) in `back/.libs` and `front/.libs`, `.libs/apptemplate` symlinks, `shared-modules.json`, env files. URLs: `VX_PUBLIC_URL` / `VX_PRIVATE_URL` (defaults: `https://github.com/bccapps/WebAppTemplate-{public,private}.git`) |
| `scripts/add-module.mjs <id>... [--remove]` | Add / remove shared modules in an existing project |
| `scripts/add-desktop.mjs [--name <text>] [--identifier <id>] [--dry-run]` | Add the desktop shell (Tauri) to an existing project (see « Desktop application ») |
| `scripts/add-pwa.mjs [--name <text>] [--source <image>] [--dry-run]` | Add the installable-app option (PWA) to an existing project (see « Front public files and PWA ») |
| `scripts/update_common.sh [--push-only\|--pull-only]` | For each mounted library: switch to `main` (mounts default to a detached HEAD), commit local changes of the back mount, fetch, rebase on `origin/main`, push; then the same on the front mount (it rebases on what back just pushed); both end on the same SHA; the parent repo gets a `chore: bump <lib>` commit. Then the shared cores (« Shared cores » below). Then symlinks, root `CLAUDE.md` imports / `AGENTS.md`, `package.json` regeneration (also with `--pull-only`), `npm install`, secret scanning (« Secret scanning ») and an auto-commit when something changed (a commit refused by a hook, the refs bump included, is an error: the other steps still run, exit 1). `git push` the parent afterwards. Refuses a legacy app (run the migration first) |
| `scripts/secret-scan.mjs setup\|config\|workflow\|hooks\|status [<root>]` | Secret scanning of the project (run by `update_common.sh`; `status` is read-only): see « Secret scanning » |
| `scripts/gitleaks-config.mjs [--check] [<root>]` | Writes the generated `.gitleaks.toml` (`--check`: exit 1 when stale; exit 3: a hand-written file is kept) |
| `scripts/migrate-to-webapptemplate.sh` | One-shot, idempotent migration of a legacy app (`nestcommon`/`reactcommon`/`apptemplate` submodules). Does not commit |
| `scripts/loadtest/loadtest.mjs <command>` | Load test of a deployed environment (k6 + health monitoring of hosts, Postgres, Redis + automatic guards). Generic engine, per-project `loadtest.config.json`: see `scripts/loadtest/README.md` (French) |
| `scripts/validation-report.mjs [--preprod] [--logs <dir\|archive>] [--since 24h] [--env dev\|preprod] [--only <module>] [--json] [--follow-up] [--show-values] [--check-registry]` | Validation by observation: compares the dev/preprod validation traces (`back/logs/validation-*.jsonl`) with the `<module>/validation/checks.json` registry, per source (`OBSERVED_OK` / `VIOLATION` / `NOT_YET_OBSERVED`; a critical/high check needs back traces) and scans every log file for leaked secrets (never printing them). Samples show field names only (`--show-values`, dev only, adds the scrubbed values). Exit 1 on a critical/high violation, a high-severity leak or a daily cap reached. Detail: `nest/common/README.md`, « Validation par observation » |
| `scripts/fetch-preprod-validation-logs.mjs [--since 7d] [--max-files 8] [--max-mb 20] [--dry-run]` | Read-only copy of the preprod validation traces over SSH (same `back/.env.preprod` settings as `deploy-full.sh`, fixed allow-list of remote commands, minimal ssh environment) into `.validation-cache/preprod/` (git-ignored, replaced atomically); run by `validation-report.mjs --preprod`. Preprod needs `VALIDATION_TRACE=on`; logs live in the `back_logs` volume (`/app/logs`), never under `/app/shared` (served by the front). A production deploy forces `VALIDATION_TRACE=off` (`scripts/lib/validation-guard.sh`) |
| `scripts/deploy-full.sh` | Deploys with the **latest `main`** of the libraries, not the refs pinned by the app commit: `git submodule update --init --remote`, skipped when `run.sh` just ran `update_common.sh` (same result). With `DEPLOY_FROM_MAIN=true`: the refs `main` records (« Deploy options, versions and rollback ») |

### Shared cores

No version is pinned: in a normal run (neither `--push-only` nor `--pull-only`), `update_common.sh` brings each shared core the app uses to the
`main` of its own repository (`scripts/lib/shared-cores.sh`). "Uses" = its module is listed in `shared-modules.json`.

| Module | Core repository | Library | Explicit checkout |
|---|---|---|---|
| `conversation` | vx-conversation-core | vx-public | `VX_CONVERSATION_CORE_DIR` |
| `llm-client` (+ its access-setup kits) | vx-llm-core | vx-private | `VX_LLM_CORE_DIR` |
| `voice-live` | vx-voice-engine | vx-private | `VX_VOICE_ENGINE_DIR` |
| `lora` | vx-lora | vx-private | `VX_LORA_DIR` |

- The checkout (else a sibling of the project, `~/Dev/Apps`, `~/projects`) is fast-forwarded on `origin/main`. Its stamp differs from the vendored one:
  its archive is built, vendored, committed (`chore(<module>): vendor <core> <stamp>`) and the library is pushed, so every other app gets it
  with its next sync. Same stamp: nothing is built.
  A repository without a remote is taken from its local `main`.
- Only what `origin/main` publishes is vendored. A checkout holding local work (a branch, unpushed commits, uncommitted files) is not touched:
  the core is built from a detached copy of `origin/main` kept in `~/.cache/vx-cores` (`VX_CORE_SNAPSHOTS`), with a warning. The copy builds in a
  `target` of its own, deleted afterwards (several GB), never in the checkout's: cargo would take the build of one for the other. Such a build is longer.
- No checkout or no network: a warning, the vendored core is kept. A failed build or vendoring restores the files and is an error (exit 1).
- A core left as it was without an error (no network, refusal of the memory guard) is named on the last line of the run, which then no longer says
  « in sync » alone: run it again.
- **Deploying `main`** (`DEPLOY_FROM_MAIN=true`): the sync commits on the branch checked out (`dev`), not on `main`. Right after it, before any migration
  or build, `run.sh preprod|prod` publishes these commits (`scripts/lib/publish-main.sh`): pushed to `dev` and `main` by itself when they are all `main`
  lacks; asked for in the terminal, commits listed, when `dev` holds other unpublished work and `main` lacks a shared core `dev` has. A « no », no terminal,
  or a `main` that has moved away from `dev` stops the deploy; it never merges nor forces. Without a missing core, unpublished work on `dev` is
  neither published nor mentioned. `--no-update-common` skips all of it.
- **Copies an app keeps itself** (outside the libraries): an executable `scripts-local/shared-core-copies.sh` refreshes and commits them from the same
  build (contract: header of `scripts/lib/shared-cores.sh`; example: AgentHub's runner).
- The build runs under the memory guard `VX_GUARD` (default: `tools/guarded_run.sh` of an AICompanion checkout next to the core; ceiling
  `VX_GUARD_RSS_MB`, 5000). A refusal of the guard is a warning: re-run later.

## Project layout and agent docs

- **Lib roots** (`scripts/lib-roots.mjs`): a module listed in `shared-modules.json` is resolved in `<stack>/.libs/vx-public/<nest|react>/<m>`,
  then `.libs/vx-private/...`, then the legacy `.libs/nestcommon` | `.libs/reactcommon`; a module present in both public and private is
  an error. Package scripts call `.libs/apptemplate/scripts/*.mjs` directly (no per-project copy of `link-shared.mjs`).
- **Agent docs** (`scripts/project-docs.mjs`, run by `update_common.sh`): the root `CLAUDE.md` is a real file made of `@imports`
  (`@front/.libs/apptemplate/CLAUDE.md`, plus `@front/.libs/vx-private/CLAUDE.private.md` when vx-private is mounted), the marker
  `<!-- project-specific notes below -->` and the project notes (kept across refreshes). The wizard, migration and
  `update_common.sh` generate a short, git-ignored `AGENTS.md` that tells agents to read `CLAUDE.md` in full and its
  `@imports` recursively, resolving each path relative to the importing file. No rules or project notes are duplicated;
  edit their source files, never `AGENTS.md`.
  A project may keep its `CLAUDE.md` out of git (`/CLAUDE.md` in its `.gitignore`): `update_common.sh` then commits only what is tracked
  (`.gitignore` when it changed), never forces an ignored file in, and an empty commit is skipped, not an error (`scripts/lib/git-paths.sh`).

### Shared config files

`config-links.json` lists the config files shared from the template (`tsconfig.json`, `viteConfig.ts`, `vitestConfig.ts`, `Dockerfile`, ...), materialized as
symlinks by `scripts/link-config.mjs` (`--check` reports deviations, read-only, exit 1). Every project uses them as they are: the linker leaves a real file untouched, but a
project copy is not allowed (it misses every later template fix) — a project need goes into the template, generically
(e.g. `nest-cli.json` copies the `.proto` files of any linked module). `main.ts` / `main.tsx`
are project-specific on purpose. Both stacks resolve modules in `bundler` mode, which reads the `exports` of each package:
a subpath-`exports` package (`pkg/subpath`, e.g. `@base-org/account/node`) needs no `compilerOptions.paths` entry. The back keeps
`module: commonjs` and `strict: false`; `tsconfig.build.json` sets `rootDir: ./src` so the build still emits `dist/main.js`.

### Verification loop

When tests run, and which: `CLAUDE.md` §8. Each project records, in the notes of its root `CLAUDE.md`, the measured duration of its checks (machine, date), and re-measures
when they drift by more than ~2×:

| Command | Scope | Duration |
|---|---|---|
| `cd back && npm run lint` / `cd front && npm run lint` | lint | _to measure_ |
| `cd back && npm run build` | type-check + compile (`nest build`) | _to measure_ |
| `cd front && npx tsc -b` | type-check only (the full build adds `vite build`) | _to measure_ |
| `cd back && npx jest <file>` | one spec file | _to measure_ |
| `cd back && npm test` | all back unit tests | _to measure_ |
| `cd front && npx vitest run <file>` | one front spec | _to measure_ |
| `npm run i18n:check` | missing locale keys | _to measure_ |
| `cd front && npm run theme:check` | color literals outside tokens/themes | _to measure_ |

Memory (2026-10-23: a full back run with Jest's default 13 workers on a 14-core, 36 GB Mac grew to ~25 GB, next to a browser and IDEs,
and the machine froze until a watchdog panic): `back/jest.config.js` and `createVitestConfig()` cap the workers at half the cores
(`maxWorkers: '50%'`) and Jest restarts a worker whose heap passed 1 GB between two files (`workerIdleMemoryLimit`; with
`--experimental-vm-modules` Node keeps every test file's context alive in its worker). That limit only works while a worker stays
light: ts-jest transpiles without checking types (`isolatedModules` in the shared config; an override of `transform` must keep it),
otherwise each worker loads the whole TypeScript program and is restarted after every file. `npm run typecheck:specs` checks the
types. A project overrides the caps only downwards
(`--maxWorkers=2` for an agent's targeted run). Run a full suite or a build through `scripts/guarded_run.sh` (rules, limits and exit
codes: its header): several heavy commands may run together as long as available memory covers what each one is expected
to need, which the guard learns from past runs. A full back suite can need more than the default limit: raise `--max-rss-mb` to its measured
peak plus a margin. A Docker build runs in the
Docker VM: the guard sees its effect on free memory, not its own size. Tests: `node --test scripts/guarded-run.test.mjs`.

A slow suite is a signal: look for real timers or vendored directories scanned by the analyzer before accepting it. The embedded
Node of the desktop app is pinned in `scripts/desktop/lib.mjs` (latest 24.x published at least two weeks ago).

### Repo map

`scripts/repo_map.py` writes `.repo-map.md` (TypeScript, Python, Dart, Go; follows the `modules_shared` symlinks into `.libs/`).
`## Signatures`: detailed signatures within `--max-tokens` (default 8,000), app code before shared code, most recently modified
first; `## Index`: every other file, one line each (`--no-index` drops it). Tests, generated files, `vendor/`/`third_party/`,
`*_build/` and symlinks leaving the repo are excluded; a language it does not extract is invisible (`--stats`), and `--check`
then answers "up to date" whatever changes there. Use `python3`, not `python`.

## Secret scanning

No secret in a repository: gitleaks runs before each commit and push and in CI, with rules generated from one registry.

The libraries are covered too: `update_common.sh` installs the same hooks in each library mount before it commits and pushes it; a refused commit stops that library, nothing of it is published.

- **Registry**: `nest/common/validation/secret-formats.json` (vx-public), the single list of the prefixed secrets the VX apps
  and libraries mint (prefix, alphabet, length, entropy floor, mcp-access OAuth tokens `<prefix>at_|rt_|cs_`, where it is
  minted). A new prefixed secret is added there in the same change as the code that mints it; the trace sanitizer, the path
  redaction, the log leak scan of `validation-report.mjs` and every project's gitleaks rules read it (`nest/common/README.md`,
  « Registre des formats de secrets »).
- **`.gitleaks.toml` is generated** (`scripts/gitleaks-config.mjs`, by `update_common.sh`): gitleaks' default rules, one
  exact rule per format (`vx-<id>`; percent-encoded forms are decoded by gitleaks itself), one per family of OAuth tokens, one per
  third-party shape of the registry (`thirdPartyShapes`: Discord bot token, Meta `EAA…` access token; `vx-<id>`), an
  allowlist by value for fake secrets, then `.gitleaks.local.toml` copied verbatim: the project's own rules and allowlists
  (no `title`, `[extend]`, `[allowlist]` or `vx-*` id). Never edit `.gitleaks.toml`. A hand-written one is kept, with a
  warning, until it is migrated: move the project's own rules and allowlists to `.gitleaks.local.toml` (a key rule of an app
  is now generated: drop it), delete `.gitleaks.toml`, re-run `update_common.sh`.
- **Fake secrets**: in a spec, build them at run time (`secretFormatFixtures()` of `nest/common/validation/secretFixtures.testkit.ts`);
  written in clear (doc, fixture), they carry `FAKE` or `EXAMPLE` right after the prefix (`tk_FAKE…`). Other exceptions go
  in `.gitleaks.local.toml` by value, never by path; a deliberate vector already committed: its fingerprint in `.gitleaksignore`.
  `gitleaks:allow` comments are ignored everywhere (hooks, CI).
- **A configuration change applies from the next change, never to itself**: the hooks scan with the `.gitleaks.toml` and
  `.gitleaksignore` of HEAD (pre-commit) or of what the remote already has (pre-push), the workflow with those of the base
  branch (pull request) or of the previous tip (push). A change of `.gitleaks.toml`, `.gitleaks.local.toml` or
  `.gitleaksignore` is allowed and reported; a pull request that makes one fails until a human has reviewed it: commit
  such a change on its own. `GITLEAKS_CONFIG*` from the environment is ignored.
- **Git hooks**: `.git/hooks/pre-commit` (the staged changes) and `pre-push` (the commits no remote-tracking branch has,
  merge commits included) =
  `scripts/git-hooks/vx-secret-scan.sh`, shared by linked worktrees, values redacted, silent when clean. `update_common.sh`
  installs them only when gitleaks 8.30 or later is on the PATH (`brew install gitleaks`; otherwise a warning), refreshes
  them, keeps a project hook already there as `<hook>.local` (run after a clean scan) and leaves `core.hooksPath` setups
  alone (call it from those hooks: `vx-secret-scan.sh pre-commit`, `vx-secret-scan.sh pre-push "$@"`). An installed hook without gitleaks refuses the
  commit or push with the way to install it; a gitleaks failure (an unreadable configuration) is reported as such, not as
  a finding. A finding: remove the secret from what you commit or push, and revoke or
  rotate it if it was ever pushed or shared (removing it from git is not enough); never bypass the hook.
- **CI**: `.github/workflows/secret-scan.yml`, copied from `template/.github/workflows/` and refreshed while it keeps its
  `vx-template: secret-scan workflow` line (remove the line to own the file): the gitleaks CLI pinned and checksum-verified, no
  secret, read-only token, actions pinned by commit SHA; a push to `main` or `dev` scans the pushed commits (a new branch:
  those no other branch has; a force-push whose previous tip is gone: the commits GitHub lists for the push), a pull
  request its commits, a manual run (`workflow_dispatch`) the whole history, merge commits included. A newer push never
  cancels the scan of an older one (a pull request's is). It uses GitHub Actions minutes on a private repository. vx-public runs the same scan in its own CI.
- `node scripts/secret-scan.mjs status` tells what is installed. Not covered: a secret without a recognizable shape (a short
  password) and GitHub's own secret scanning / push protection (paid on private repositories, not used).

## DB SSL Connection

For cloud DB providers with self-signed certificates, place the certificate at `back/<cert-file>` and set `DB_SSLROOTCERT=<cert-file>` in your `.env`.

## Utilities

### URL-encode a complex password
```bash
python3 -c "from urllib.parse import quote; import sys; print(quote(sys.argv[1], safe=''))" "PASSWORD"
```

### Extract and restore a table
```bash
# Export
pg_dump "$DATABASE_URL" --data-only --table=<table_name> --column-insert --no-owner > table_dump.sql
# Import
psql "$TARGET_DATABASE_URL" < table_dump.sql
```

### Enable Row Level Security (RLS) on all tables
```sql
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT table_schema, table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY;', r.table_schema, r.table_name);
  END LOOP;
END;
$$;
```

### Copy a table record between environments
Export from the source DB, then import into the target. Pass credentials via
environment (`PGPASSWORD`, `DATABASE_URL`) — never hardcode them in commands or commit them.
```bash
# Export (source)
PGPASSWORD="$SRC_DB_PASSWORD" psql -h "$SRC_HOST" -p "$SRC_PORT" -U "$SRC_USER" -d "$SRC_DB" \
  -c "\copy (SELECT ... FROM <table> WHERE <filter>) TO 'export.csv' WITH CSV HEADER"

# Import (target) — copy export.csv to the target host / container, then:
PGPASSWORD="$DST_DB_PASSWORD" psql -h "$DST_HOST" -p "$DST_PORT" -U "$DST_USER" -d "$DST_DB" \
  -c "\copy <table> (...) FROM '/tmp/export.csv' WITH CSV HEADER"
```
