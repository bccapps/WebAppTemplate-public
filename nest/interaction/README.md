# Interaction module (back)

> Contrat : `docs/plans/2026-11-09-mcp-access/04-canaux-c0-contrat.md` (projet ChainTradingDataAPI), §20 et §21 prioritaires.
> Côté front : `react/interaction/README.md`. Lot C1 (socle). Licence MIT.

## Rôle

Canaux de notification **par utilisateur** et **questions avec réponse**, pour toute app qui a des comptes :

- `inapp` (notice dans la boîte de l'app + toast / notification du navigateur + modale de question) : **toujours** dans le
  plan, jamais désactivable, repli garanti (invariant 1) ;
- `browser` : Web Push (VAPID, `web-push`) vers les navigateurs abonnés de l'utilisateur ;
- `telegram` : bot propre de l'utilisateur (`own`) ou bot de l'exploitant (`operator`), liaison par `/start <code>`,
  questions en carte à boutons signés ;
- point d'extension pour les canaux de l'app (`email`, `webhook`, `prowl`… : **non livrés** par ce lot).

Une **notice** informe (`notify`), une **question** (`ask`) attend une réponse : première réponse gagnante, refus après
l'échéance, issue remise au gestionnaire de l'app (`onAnswer`) au moins une fois. Aucun texte brut d'outil : le module ne
transporte que le résumé fourni par l'app, caviardé (`maskKnownSecrets`) et tronqué.

## Architecture

| Fichier | Rôle |
| --- | --- |
| `InteractionModule.ts` | `InteractionModule.forRoot(options)` : module **global** (un seul appel, à la racine de l'app). `interactionProviders(options)` / `interactionControllers(options)` (partagés avec la suite de conformité). |
| `plugin.ts` | Fabrique `module: (options) => InteractionModule.forRoot(requirePluginOptions('interaction', options, ['directory']))`, type `InteractionPluginOptions`. |
| `interactionOptions.ts` | `InteractionModuleOptions` (§4.8) : `directory` (obligatoire), `builtIn { browser, telegram }`, `providers`, `imports`, `ports`, `routes { user, admin, telegramWebhook }`, `background`, `allowCodeProof` (défaut `false`, §22), `pushHostAllowlist` (hôtes Web Push en plus de `DEFAULT_PUSH_HOSTS`), `allowAnyPublicPushHost` (défaut `false`), **`core`** (opt-in du cœur de conversation partagé, `InteractionCoreOptions { dir? }`, défaut absent : rien n'est chargé, voir « Cœur de conversation partagé »). |
| `interactionConfigSchema.ts` | Schéma de configuration (`moduleId: 'interaction'`, clés `interaction_*`). |
| `interactionEntities.ts` | Les 14 entités (`INTERACTION_ENTITIES`). |
| `types/` | `interactionTypes.ts` (vocabulaire, notice, question, billet, issue, rapport), `providerTypes.ts` (point d'extension), `ports.ts` (ports et jetons d'injection). |
| `errors/` | `InteractionError(code, details)`, table des statuts HTTP ; `InteractionHttpException` + `InteractionErrorInterceptor` (corps `{ code, message, details? }`, `Retry-After`). |
| `services/UserInteractionService.ts` | Ce que l'app utilise : `notify`, `notifyMany`, `notifyAdmins`, `ask`, `cancel`, `reopen`, `getTicket`, `onAnswer(kind, handler, { source })`, `answerFromProvider`, `reachableKinds`, `forgetTickets`, `forgetUser`. Le billet rendu par `ask` / `getTicket` (`InteractionTicket`, côté serveur seulement, jamais un DTO) nomme la question qu'il pose (`kind`, `source`, `correlationId`) : un canal `reply` de l'app y applique ses propres règles avant `answerFromProvider` (C2, AgentHub). |
| `services/InteractionDeliveryService.ts` | Algorithme de livraison (§7) : validation, inactif, `inapp`, plan, réservation, plafonds, envoi concurrent sous délai, rapport. `ping()` (envoi de test). |
| `services/InteractionTicketService.ts` | Cycle de vie d'une question (§8) : création, réponse (UPDATE conditionnel), expiration, annulation, remise de l'issue (relances persistées), fermeture des autres surfaces. |
| `services/InteractionChannelService.ts` | Canaux de l'utilisateur (configuration par le fournisseur, interrupteur, ordre, suppression, test) et vue / interrupteur administrateur. |
| `services/InteractionInboxService.ts` | Boîte `inapp` (notices, billets ouverts, lu / non lu). |
| `services/InteractionPrefService.ts` | Préférences (heures calmes, fuseau, `critical_bypass`, routage, affichage). |
| `services/InteractionSendQuotaService.ts` | Plafonds persistés des envois demandés par l'utilisateur (`email_code`, `channel_test`, `link_code`). |
| `services/InteractionProviderRegistry.ts` | Fournisseurs intégrés puis ceux de l'app ; capacité `proof` déclarée et vérifiée au démarrage (`code` refusé sans `allowCodeProof`) ; `enabledKinds()`, `replyKinds()`, `proofOf()`, `answerChannels()`. |
| `services/InteractionRenderer.ts` | Langue du destinataire, traduction (`LocaleService`), URL absolues (`BrandService`). |
| `services/InteractionKeyService.ts` | Clés dérivées de `CRYPT_DB_MASTER_KEY` (HKDF, `info` par usage : `INTERACTION_KEY_INFO`) : signature des boutons Telegram, secret du webhook Telegram. Copie le décodage de la clé maîtresse et du sel de `CryptService` (le lot ne modifie pas `common`) ; `InteractionKeyService.spec.ts` échoue si les deux divergent. |
| `services/InteractionTicketCardStore.ts` | Cartes des canaux `reply` (exporté pour les fournisseurs de l'app). |
| `services/InteractionMaintenanceService.ts` | Workers seulement : balayage d'expiration + relances (`runExclusive('interaction.expire')`), purge quotidienne (`runIfDue('interaction.purge')`). |
| `services/InteractionRuntime.ts` | `InteractionBackground` (travail en arrière-plan suivi), `InteractionSignals` (signaux internes), `InteractionHooks` (`registerRenderHook`). |
| `services/InteractionConfig.ts` | Lecture typée de `interaction_*` (repli sur le défaut du schéma) ; enregistre le schéma au démarrage. |
| `adapters/` | Ports par défaut : `CryptInteractionSecretStore`, `EventStreamRealtime`, `LoggerAuditSink`, `ConfigVapidKeySource`. |
| `providers/browser/` | `BrowserChannelProvider`, `WebPushSender` (via la garde réseau). |
| `providers/telegram/` | `TelegramChannelProvider`, `TelegramBotClient`, `TelegramSender` (file par bot), `TelegramLinkService`, `TelegramBotStateStore`, `TelegramUpdateHandler`, `TelegramBotPoller`, `TelegramBotFleet`, `TelegramInboundRegistry`. |
| `controllers/` | `InteractionMeController`, `InteractionAdminController`, `TelegramWebhookController` ; `interactionRequest.ts` (`RequireHumanSessionInterceptor`). |
| `pure/` | Fonctions pures : textes, validation, plan de livraison, codes, boutons Telegram, mises à jour Telegram, corps HTTP. |
| `utils/` | `maskKnownSecrets.ts` (formes de clés et de jetons connues : OpenAI / Anthropic, Stripe, GitHub, GitLab, Slack, AWS, Google, Telegram, JWT, **jeton de bot Discord, jeton d'accès Meta `EAA…` (80 caractères alphanumériques au moins, ni précédé ni suivi d'un caractère base64 : une donnée base64 comme un fichier audio embarqué n'en est pas un)**, bloc de clé privée, en-tête `Authorization` ; **temps linéaire**, chaque motif testé sur une suite hostile : le bloc de clé privée est trouvé en un seul passage par `maskPrivateKeys`, non par un motif paresseux `[\s\S]*?` quadratique sur un texte à nombreux `-----BEGIN` sans `-----END` ; le JWT commence au début d'une suite de son alphabet, non à un `\b` qui se déclenche après chaque `-` et rendait `eyJ-eyJ-…` quadratique : un JWT collé juste après un `-` n'est donc plus reconnu), `netGuard.ts` (garde SSRF extraite d'AgentHub ; `guardedRequest` : délai d'inactivité `timeoutMs` **et échéance ferme totale `deadlineMs`**, voir « Sécurité »). |
| `dtos/`, `mappers/` | DTO du §11.4, conversions entité → DTO. |
| `testing/` | `interactionConformance.testkit.ts` (suite du §17), `interactionHardening.testkit.ts` (durcissement C1), `interactionConcurrency.testkit.ts` (Postgres seulement), `interactionHarness.ts`, `interactionFakes.ts`, `sqliteEngineEnv.ts`. |
| `locales/interaction.{fr,en}.json` | Libellés de la configuration (`interaction_*`) et textes rendus par le serveur (`interaction.server.*`). |
| `ddl/interaction.{postgres,sqlite}.sql` | DDL de référence des 14 tables (apps en `migrations` / `manual`). |
| `core/` | **Copie vendue, jamais éditée à la main** de l'archive de release de vx-conversation-core (`facade/cjs`, `node` (WASM), `types`, `kits/nest`, `VERSION`, `MANIFEST.json`, `SHA256SUMS`) : voir « Cœur de conversation partagé ». |
| `conversation/` | Ce que le module écrit autour du cœur : `loadConversationCore.ts` (chargement, vérification `CORE_API` et plage de schéma), `interactionCoreProviders.ts` (fournisseurs `INTERACTION_CORE` et `InteractionCoreRules`, trace `interaction.core.loaded`), `interactionCoreEntities.ts` (`INTERACTION_CORE_ENTITIES`, opt-in) ; **lot H2a** : `coreRules.ts` (l'interrupteur `off | shadow | on` des règles pures, comparaison et trace `interaction.core.shadow`), `coreRuleAdapters.ts` (le côté cœur de chaque règle : requête `util` et retour à la forme du module), `InteractionCoreRules.ts` (installe le cœur chargé derrière les règles). |
| `scripts/vendor-core.mjs` | Vend l'archive dans `core/` (vérifie, copie, ne transforme rien) ; `--check` pour la CI. |
| `validation/checks.json` | Situations à valider par l'usage (`interaction.core.loaded`, `interaction.core.shadow`, groupe optionnel `core`). |
| `ddl/vcc.snapshot.{postgres,sqlite}.sql` | DDL de référence de `vcc_conversation_snapshot` seule (apps en `migrations` / `manual` qui activent `core`). |

## Dépendances

- `common` seulement (`module.json` : `requires: ["common"]`, `databases: ["postgres", "sqlite"]`) : `CryptService`,
  `ModuleConfigService`, `ConfigurationService`, `LocaleService`, `BrandService`, `EventStreamService`, `CronLockService`,
  `InstanceRoleService`, `throttledFetch`, `isUniqueViolation`, `jsonColumnType()` / `timestampColumnType()`,
  `RequireUserInterceptor`, `AdminOnlyInterceptor`, `@Public()`, `AppException`. Jamais `vx-private` : l'accès aux comptes
  passe par le port `InteractionDirectory`.
- **npm** : `web-push` (`package.fragment.json`), chargé à la demande au premier envoi Web Push (les clés VAPID sont générées
  par `crypto`, sans la bibliothèque).
- **Environnement** : aucune variable nouvelle ; `CRYPT_DB_MASTER_KEY` (déjà requis par `CryptService`) est obligatoire.
- **Optionnel** : `USER_CONTACT` (`common/types/ExtensionPoints.ts`) pour la langue de l'utilisateur quand l'annuaire n'a pas
  `localeOf`.
- Il faut des comptes utilisateurs (`AuthPort` en mode `users`) : sans eux, les routes `/me` répondent `401`.
- **Avec l'option `core`** seulement : Node `^24.22.1 || >=26.12.1` (le kit Nest est compilé pour NestJS 12, ESM seul, chargé par `require(esm)`), et les
  pairs du kit à la charge de l'app : `@nestjs/common`, `@nestjs/core`, `@nestjs/typeorm`, `@nestjs/schedule`, `typeorm`, `reflect-metadata`, `rxjs`
  (versions de `core/kits/nest/package.json`). Rien de tout cela n'est chargé sans l'option.

## Intégration dans une app (C3)

1. Lier le module (`node scripts/add-module.mjs interaction`, back et front).
2. `back/src/config/pluginOptions.ts` :
   ```ts
   interaction: { directory: AppInteractionDirectory, imports: [UserModule], builtIn: { browser: true, telegram: true } }
   ```
   `AppInteractionDirectory implements InteractionDirectory` (actif, admin, administrateurs, noms, e-mail vérifié, langue).
   Sans plugin : `InteractionModule.forRoot({ … })` **une fois** dans l'`AppModule`. Les consommateurs n'importent jamais le
   module : ils injectent `UserInteractionService`.
3. Suppression d'un compte : avec le module `user`, **rien à câbler** (depuis le lot 5.15) — `InteractionAccountErasure`
   (`services/InteractionAccountErasure.ts`, `@AccountErasureParticipant()` de `common/types/ExtensionPoints.ts`) est trouvé par
   `user` à la fermeture du compte (`UserService.anonymizeUserRow`) et quand le balayage RGPD atteint un compte fermé plus tôt
   (`eraseClosedAccountIdentifiers`) ; il appelle `forgetUser(userId)` (idempotent ; un échec est journalisé et tracé par `user`
   sans bloquer la fermeture). Sans le module `user`, appeler `userInteraction.forgetUser(userId)` soi-même à la suppression d'un
   compte. Un balayage de secours propre à l'app (TradeKong : `TkInteractionForgetSweep`) n'est plus utile que pour les comptes
   fermés AVANT cette version, ou supprimés physiquement (voir le README de `user`).
4. Schéma : `DB_SCHEMA_MODE=sync` crée les tables ; sinon migration propre depuis `ddl/`.
5. Configuration (admin) : `interaction_enabledKinds`, `interaction_telegramMode` (+ jeton de l'exploitant si `operator`),
   `interaction_vapidSubject`.
6. **Cœur de conversation (opt-in, lot H1 de la phase P6)** : voir « Cœur de conversation partagé » ci-dessous ; sans l'option `core`, rien ne change.

```ts
constructor(private readonly interaction: UserInteractionService) {
  // Bound to its source: an `ask` of this kind from another module is refused, a ticket of another source never reaches it.
  // The handler still checks the source and the ticket it stored for this approval (idempotent by ticketId).
  interaction.onAnswer('mcp.approval', async (a) => {
    if (a.source !== 'mcp-access') return;
    const approval = await approvals.findByTicket(a.ticketId); // the ticketId stored when `ask` returned
    if (!approval || approval.id !== a.correlationId) return;
    await approvals.decide(approval.id, a.status, a.actionId, a.via, a.answeredBy);
  }, { source: 'mcp-access' });
}
await interaction.notify(ownerId, { type: 'mcp.credential.suspended', source: 'mcp-access', category: 'security',
  title: { key: 'mcp.notice.suspended.title' }, url: `/mcp/credentials/${id}`, dedupKey: `suspended:${id}:${at}` });
const ticket = await interaction.ask(ownerId, { kind: 'mcp.approval', source: 'mcp-access', correlationId: approval.id,
  category: 'approval', summary: { title: { raw: approval.title }, fields: [...] },
  actions: [{ id: 'approve', label: { key: 'mcp.approve' }, style: 'primary' }, { id: 'deny', label: { key: 'mcp.deny' }, style: 'danger' }],
  expiresAt, answerableFrom: ['inapp', 'telegram'] });
```

## Cœur de conversation partagé (opt-in, phase P6, lot H1)

Le module est l'hôte Nest du cœur de conversation partagé (vx-conversation-core, MIT : WASM + façade TypeScript + kit serveur Nest). Le lot H1 le **vend et le
charge** ; les règles, les billets, Telegram et la messagerie ne l'utilisent pas encore (lots H2 et suivants, chacun derrière un réglage). Plan et décisions :
`docs/conversation/integration-coeur-conversation.md` du projet AgentHub.

**Opt-in.** `forRoot({ …, core: {} })` (option de plugin `core`, `InteractionCoreOptions { dir? }`). Absente (ou `false`) : la liste des fournisseurs, les exports,
les imports et `INTERACTION_ENTITIES` sont **exactement** ceux d'avant, aucun fichier de `core/` n'est lu, aucune table n'est ajoutée (spécification :
`conversation/coreOptIn.spec.ts`, qui gèle la liste des fournisseurs et des 14 entités). Présente : un fournisseur asynchrone `INTERACTION_CORE` (`LoadedConversationCore` :
façade, versions, dossier) est ajouté et exporté ; il charge le WASM une fois au démarrage, vérifie `CORE_API` et la plage de schéma du kit, et **le module refuse de
démarrer** si le cœur ne se charge pas (`ConversationCoreLoadError.code` : `CORE_NOT_VENDORED`, `WASM_LOAD_FAILED`, `INCOMPATIBLE_CORE_API`, `SCHEMA_REFUSED`). Trace :
`interaction.core.loaded` (`ok` avec `stamp`, `coreApi`, `schema` ; `violation` avec `code`), entrée `validation/checks.json` du module (groupe optionnel `core`).

**Contenu de `core/`** (3,2 Mo, 253 fichiers, estampille dans `core/VERSION`) : `facade/cjs/` (façade compilée CommonJS, sans `import.meta`), `node/` (glue wasm-bindgen
`--target nodejs` + `.wasm`), `types/` (contrat en `.d.ts`), `kits/nest/` (kit serveur compilé : `ConversationHost`, `TickScheduler`, `ConversationStore`, `TicketStore`,
`testing/`, `ddl/`), `MANIFEST.json`, `SHA256SUMS`. Pas de `web/` (le WASM du navigateur est vendu en H6, côté `react/interaction`, DP-6), pas de `connectors/` (H8).
`node scripts/vendor-core.mjs --from <archive.tgz>` vend (sha256 de l'archive contre son `SHA256SUMS`, chaque fichier contre `MANIFEST.json` (format 2 : tableau `{ sha256, path }`, le format 1 est refusé), `VERSION`, `CORE_API` et
`SCHEMA_VERSION` ; copie sans rien transformer) ; `node scripts/vendor-core.mjs --check` vérifie la copie (somme, manifeste, aucun fichier étranger).
Le dossier `core/` porte un `SHA256SUMS` : c'est le marqueur d'une release vendue. Le manifeste est au format 2 pour qu'un scan de secrets (gitleaks `generic-api-key`) ne trouve rien dans `core/` : un `"<chemin>": "<sha256>"` (format 1) levait 12 faux positifs.

**Entités.** `vcc_conversation_snapshot` (une ligne par conversation : instantané du cœur, bail de l'écrivain, prochain réveil) est exportée **à part** :
`INTERACTION_CORE_ENTITIES` (`conversation/interactionCoreEntities.ts`, **pas** dans `index.ts` : l'importer charge le kit vendu). Les globs d'entités de `database`
(`modules_shared/*/entities/*.{js,ts}`, `modules_shared/*/!(core)/**/entities/*.{js,ts}`) **ne lisent pas** le dossier `core/` d'un module : la table n'existe que dans
une app qui exporte la liste depuis un de ses propres dossiers `entities/` (AgentHub : `back/src/modules/agenthub/interaction/entities/InteractionCoreEntities.ts`).
Table nouvelle, types portables (`varchar`, `text`, `integer`, `bigint` ; instants en millisecondes) : `sync` la crée ; sinon `ddl/vcc.snapshot.{postgres,sqlite}.sql`.
`INTERACTION_ENTITIES` n'a pas changé (les migrations de ChainTradingDataAPI, TradeKong et fleetforge-gateway la comparent à leurs tables).

**Build de production.** `tsc` n'émet ni le `.wasm` ni les `.js` qui ont un `.d.ts` voisin : l'app copie `core/` dans `dist` après le build (AgentHub : le `postbuild` de
`back/package.local.json` liste `interaction/core`, ignoré quand le module n'est pas lié, comme dans la variante bureau) ; le chargeur lit `core/` à côté des sources compilées,
sinon la copie des sources (`process.cwd()/src/modules_shared/interaction/core`). Une app qui active `core` ajoute la même ligne à son build.

**Règles pures sur le cœur (`interaction_coreRules`, lot H2a).** Sept règles de `pure/*` ont une contrepartie dans le `util` du cœur. Elles gardent leur nom, leur
signature et leur export (sept apps les utilisent) et passent par `applyCoreRule` (`conversation/coreRules.ts`), qui lit **à chaque appel** le réglage
`interaction_coreRules` (select, défaut `off`) :

| État | Ce qui est rendu | Ce qui est calculé en plus |
|---|---|---|
| `off` | l'ancien code, seul | rien |
| `shadow` | l'ancienne réponse (ou son refus, relancé tel quel) | la réponse du cœur, comparée ; un écart est tracé `interaction.core.shadow`, jamais une exception : un cœur qui échoue ne change rien à la réponse |
| `on` | la réponse du cœur ; un refus de validation est relancé en `InteractionError` du module | rien ; si le cœur refuse la requête (borne de son contrat) ou échoue, **l'ancienne réponse** est rendue et l'écart tracé `violation` |

**Sans l'option `core` (les six autres apps), le réglage est sans effet** : `InteractionCoreRules` n'est fourni qu'avec l'option, rien n'est installé, `currentCoreRulesMode()`
vaut `off` quoi que dise la configuration (même `on` posé dans l'écran d'administration), aucun fichier de `core/` n'est lu et aucune erreur n'est levée (`conversation/coreOptIn.spec.ts`,
`conversation/InteractionCoreRules.spec.ts`). Le fichier `coreRules.ts` n'importe du cœur que des types : les règles pures le chargent sans charger le WASM. Une règle appelée depuis
une autre (une validation appelle le masqueur) reste sur son ancien code : une trace par appel de règle, pas par texte masqué.

| Règle du module (`pure/`) | Fonction du cœur | Comment |
|---|---|---|
| `planDelivery` (`deliveryPlan.ts`) | `util planDelivery` | l'hôte résout la minute du jour du destinataire (`localMinuteOf`, extrait de `withinQuietHours` sans changer sa réponse) : fenêtre sans effet si une borne n'est pas `HH:MM` ou si le fuseau est inconnu, comme avant ; routage `null` = tous les canaux ; pas de `quota` (les plafonds horaires restent à `InteractionDeliveryService.overCap`) |
| `answerableKinds` (`validation.ts`) | `util answerableKinds` | `in_app` → `inApp` ; une liste vide du cœur redevient `['inapp']` (règle du module : le canal dans l'app répond toujours) |
| `validateNotice`, `validateQuestion` (`validation.ts`) | `util validateNotice`, `util validateQuestion` | `type` ↔ `noticeType`, `Date` ↔ ms, champs absents ↔ `null` ; un refus du cœur (`INVALID_REQUEST`, avec le pointeur JSON du champ fautif) devient `InteractionError('INVALID_NOTICE' \| 'INVALID_QUESTION', { field })` avec le nom de champ du module |
| masquage de `safeText` (`text.ts` : donc `sanitizeText`, `renderText`, les textes des validations) | `util maskSecrets` | `maskKnownSecrets` reste exporté et inchangé (fleetforge-gateway l'appelle) ; un texte de plus d'1 Mio (borne du cœur) garde le masqueur TS |
| `backoffMs` (`telegramUpdate.ts`) | `util planRetry` (`transient`, jamais abandonné) | même échelle 5 s × 2^(n-1), 15 min au plus ; un nombre d'échecs non entier garde l'ancien code |
| `chunkForTelegram` (`telegramUpdate.ts`) | `util project` d'un message `plain` sur un profil en ligne (`maxLen` = `max`, `maxChunks`) | `max` < 32 (borne du cœur) garde l'ancien code |

**Non enveloppées**, faute de fonction équivalente exposée par le cœur : `cleanText`, `truncate`, `fillParams`, `sanitizeRelativeUrl` (la validation de lien est faite *dans*
`validateNotice` / `validateQuestion`), `normalizeRecipients` (l'hôte normalise ses destinataires, `util` n'en a pas), `bringsFreshProof` et `compareChannels` / `withinQuietHours` /
`quietHoursHoldBack` (internes au plan et à `answerableKinds`), `classifyTelegramStatus` (le cœur ne classe pas les statuts d'un canal : le connecteur rend `code` + `failure`, lot H3b),
`pressOf` / `startCommandOf` / `messageOf` / `updateIdOf` / `botIdOf` / `isBotToken` (lecture des mises à jour Telegram : connecteur N1, lot H3b), les codes, corps de route et hôtes Web Push.

**Écarts constatés** (corpus de conformité du cœur et suites du module ; chacun nommé dans `pure/coreParity.spec.ts` ou `conversation/coreRuleAdapters.spec.ts`, qui échouent si un écart nouveau
apparaît **ou si un écart listé disparaît**) :

| Écart | Cause | Traitement |
|---|---|---|
| Un lien avec `?requête` ou `#fragment` est **refusé** par le cœur (`/notice/url`), accepté par le module | le cœur n'accepte qu'un chemin sans requête (aucun `?token=` dans un lien) ; plus strict | tracé `core_refused` (`violation`) en `shadow`, refusé `INVALID_NOTICE:url` / `INVALID_QUESTION:summary.url` en `on`. **À vérifier par app avant `on`** : AgentHub n'en pose pas (`/agents/<id>`) |
| Une question `freshProof` dont `answerableFrom` ne contient pas `inapp` est refusée par le cœur, acceptée par le module (qui retombe sur `inapp`) | règle du cœur (seule l'app apporte la preuve) | `core_refused` en `shadow`, `INVALID_QUESTION:answerableFrom` en `on`. AgentHub ne fixe jamais `answerableFrom` |
| Un texte `{ raw, key }` (les deux champs) est accepté par le module (`raw` gagne), refusé par le cœur | contrat du cœur : une seule variante | idem ; le type TypeScript l'interdit |
| Une valeur hors énumération (`category`, `priority`, `style`) est refusée par le cœur au pointeur de l'objet englobant : champ `notice` / `question` au lieu de `category` / `actions` | message de décodage du cœur | même refus, même code : tracé `refusal_field` (`info`) ; la spec `pure.spec.ts` attend `INVALID_NOTICE:notice` en `on` |
| Ordre des canaux d'une sorte qui n'est pas intégrée : `_` contre un chiffre à la même place (`a_b` avant `a1` pour le module, après pour le cœur) | `localeCompare` (dépend de la langue) contre l'ordre des octets du cœur ; les sortes sont `^[a-z][a-z0-9_]{1,15}$` | `result_differs` (`violation`) si une app a deux telles sortes. `agenthub_msg` est seul de sa forme ; la correction éventuelle est dans le module (ordre par octets), décision à part |
| `chunkForTelegram` : le cœur **replie** les suites de lignes vides, coupe une longue ligne à une espace de sa seconde moitié (le module : en plein mot), retire les caractères de contrôle et masque les secrets | projection du cœur | mise en page seule (mêmes mots) : `chunk_layout` (`info`) ; un mot de plus ou de moins, un secret masqué par un seul : `result_differs`. Les textes qui arrivent ici ont déjà passé `safeText` |
| Plan de livraison : une fenêtre calme mal formée, un code d'état mal formé, une minute hors du jour sont **refusés** par le cœur ; le module les ignore | contrat du cœur | l'adaptateur fait déjà ce que le module faisait pour la fenêtre (aucune fenêtre) ; un `notReadyCode` mal formé : `core_refused`, `on` garde l'ancienne réponse |
| Le module n'a, dans `planDelivery`, ni les plafonds horaires (`quota` du cœur), ni d'abandon dans `backoffMs` (`giveUp` de `planRetry`) | les plafonds sont comptés par `InteractionDeliveryService`, `DISPATCH_MAX_ATTEMPTS` est celui du service des billets (H2b) | hors périmètre H2a |
| `renderText` : la projection du cœur replie aussi les suites de lignes vides d'un corps (`notice-multiline`) | projection | `renderText` n'est pas enveloppée (seul son masquage l'est) : écart sans effet |

`maskKnownSecrets` contre `util maskSecrets` (DP-11) : **aucun écart** sur les formes de secret, les cas limites du bloc de clé privée, le texte pointé ordinaire et les suites hostiles
(`utils/maskKnownSecrets.coreParity.spec.ts`). Le même fichier épingle ce que fleetforge-gateway attend (`LaunchSummaryBuilder.completeSummary` refuse un texte que `maskKnownSecrets` change :
un texte de résumé ordinaire revient identique, un secret est changé).

**Trace** : `interaction.core.shadow` (`validation/checks.json`, groupe optionnel `core`, sévérité `high`) ; `ok` = même réponse ; `violation` : `diff` ∈ `result_differs` (avec `at`, le chemin pointé du
premier écart, noms de clés fixes seulement), `core_refused`, `core_failed`, `legacy_refused`, `refusal_differs` ; `info` : `refusal_field`, `chunk_layout`. Champs : `rule`, `diff`, `at`, `subject`
(un type de notice ou un genre de question, forme de code) ; jamais un texte, un identifiant de personne ni un secret. `mustNotHappen` : `interaction.core.shadow:violation`. Critère pour passer une
règle en `on` : zéro `violation` sur le corpus et sur 14 jours d'usage réel.

**Corpus.** `pure/coreParity.spec.ts` rejoue `corpus/delivery` (18 cas, 36 appels `planDelivery`, et les 4 appels de l'échelle de `planRetry` que `backoffMs` exprime) et `corpus/projection` (56 cas : masquage de chaque chaîne, titres et corps de notices
et de questions, validation des notices et des questions, `answerableKinds`, découpe des cas de texte sur `signal` et `whatsapp`) par la règle seule et par la réponse du cœur. Le corpus n'est **pas**
vendu avec la release : il est lu dans `VCC_CORPUS_DIR`, sinon dans `~/Dev/Apps/vx-conversation-core/corpus` ; absent, les rejeux sont ignorés (avertissement) et le reste de la spec tourne.
Cas de `corpus/delivery` que le module n'exprime pas : les dix `plan-caps-*` (plafonds : service), `plan-quiet-no-minute` (la minute est dérivée de `now` et du fuseau), les cinq `plan-invalid-*` /
`plan-null-refused` (refus du cœur seulement). Tous les autres cas de `corpus/projection` que les règles ne couvrent pas (cartes, pièces jointes, boutons, flux, billets clos : rendu du cœur, lots H4 à H6)
ne sont pas rejoués.

**Aucune route nouvelle** : la section « Endpoints exposés » est inchangée.

## Endpoints exposés (exhaustif)

Toutes les routes `/me` : **session utilisateur humaine** seulement, et la règle **échoue fermé** (`RequireUserInterceptor` :
ni `admin-token`, ni `local-trust`, ni clé de service, ni absence de session ; puis `RequireHumanSessionInterceptor` n'admet
qu'un principal `kind: 'user'` portant le marqueur POSITIF `req.user.isHumanSession === true`, jamais un principal marqué
`req.user.isApiToken === true`, ni une requête portant aussi un principal de service ou MCP). **Contrat avec le module
`user` (lot S)** : il pose `isHumanSession` sur les principaux des vraies sessions (`sid > 0`) et `isApiToken` sur les JWT
utilisateur émis comme jetons d'API (`POST /users/admin/:id/api-token`, `aud=api`). Un principal sans l'un ni l'autre (un
`AuthPort` qui ne les pose pas encore) est refusé : **l'adoption (C3) suppose le lot S** ; tout refus est la même `401`.
Un identifiant de chemin d'un
autre utilisateur répond **404** comme un identifiant inconnu. Une erreur qui n'est pas celle du module (base de données…)
répond `500 INTERNAL` (« Internal error »), jamais son message ; elle est journalisée par sa classe / son code. Erreurs :
`{ code, message, statusCode, details? }` (codes ci-dessous). Désactivables par `routes: { user: false, admin: false }`.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/interaction/me/channels` | Utilisateur | `inapp` puis chaque `kind` proposé → `InteractionChannelDto[]` (`view` = vue propriétaire, jamais un secret ; `capabilities`, `proof` = `in_app` \| `link` \| `code`, §22). |
| `PUT` | `/api/v1/interaction/me/channels/:kind` | Utilisateur, 10/min | Configure (corps propre au fournisseur, ex. Telegram `{ mode?, token?, inbound? }`) → `InteractionChannelSaveDto` (`secret` non nul **une fois** pour une clé de webhook ; jamais un jeton de bot). `ADMIN_DISABLED`, `KIND_DISABLED`, `INVALID_CONFIG`, `BOT_IN_USE`, `UPSTREAM_UNAVAILABLE`. |
| `PATCH` | `/api/v1/interaction/me/channels/:kind` | Utilisateur | `{ enabled?, position? }` → `InteractionChannelDto` ; réactiver un canal coupé par un admin : `409 ADMIN_DISABLED`. |
| `DELETE` | `/api/v1/interaction/me/channels/:kind` | Utilisateur | Oublie le canal (secret détruit, bot arrêté, liens et abonnements supprimés) → `{ success: true }` ; `409 ADMIN_DISABLED` si coupé par un admin. |
| `POST` | `/api/v1/interaction/me/channels/:kind/verify` | Utilisateur, 10/min | `{ code }` → `InteractionChannelDto` (fournisseurs à vérification ; sinon `VERIFICATION_FAILED { reason: NO_PENDING }`). |
| `POST` | `/api/v1/interaction/me/channels/:kind/test` | Utilisateur, 10/min | Envoi de test (plafonds `channel_test`) → `{ ok, code }`. |
| `POST` | `/api/v1/interaction/me/channels/webhook/secret` | Utilisateur, 10/min | Nouvelle clé d'un fournisseur `webhook` de l'app (`rotateSecret`), montrée une fois → `InteractionChannelSaveDto`. |
| `POST` | `/api/v1/interaction/me/channels/telegram/link-code` | Utilisateur, 10/min | Code de liaison (plafond `link_code`) → `{ code, deepLink, expiresAt }` (`https://t.me/<bot>?start=<code>`, 10 min, usage unique) ; `429 RATE_LIMITED { cap: 'pending' }` si, sous appels parallèles, ce code n'est déjà plus parmi les 5 plus récents. |
| `DELETE` | `/api/v1/interaction/me/channels/telegram/links/:linkId` | Utilisateur | Délie un compte Telegram de l'utilisateur → `InteractionChannelDto`. |
| `GET` | `/api/v1/interaction/me/webpush/public-key` | Utilisateur | `{ publicKey }` (VAPID, généré au premier usage). |
| `POST` | `/api/v1/interaction/me/webpush/subscriptions` | Utilisateur, 10/min | `{ endpoint (https, ≤ 2 048, sans identifiants, sur un service de push connu : `DEFAULT_PUSH_HOSTS` + `pushHostAllowlist`, port par défaut, sauf `allowAnyPublicPushHost`), keys: { p256dh, auth } (base64url, ≤ 256 caractères remplissage compris), userAgent? (≤ 256) }` → `{ success: true }` ; un endpoint déjà enregistré par **un autre** utilisateur ne lui passe qu'avec les **mêmes** `p256dh` et `auth` (preuve du même navigateur : appareil partagé), sinon refus `400 INVALID_INPUT { field: 'endpoint' }` comme un endpoint mal formé ; le sien est renouvelé ; le front (`<InteractionHost />`) désabonne ce navigateur quand l'utilisateur connecté change ; 20 navigateurs au plus par utilisateur (« enregistrer puis compter » : sous appels parallèles, jamais plus de 20, les autres `429 RATE_LIMITED { cap: 'user' }`, jamais une violation d'unicité brute). |
| `DELETE` | `/api/v1/interaction/me/webpush/subscriptions` | Utilisateur | `{ endpoint }` (corps) → `{ success: true }` (le navigateur de l'utilisateur seulement). |
| `POST` | `/api/v1/interaction/me/webpush/subscriptions/remove` | Utilisateur | Même chose en `POST` (le `HttpService` du front n'envoie pas de corps en `DELETE` ; un endpoint ne passe jamais dans une URL). |
| `GET` | `/api/v1/interaction/me/prefs` | Utilisateur | → `InteractionPrefDto`. |
| `PUT` | `/api/v1/interaction/me/prefs` | Utilisateur | `InteractionPrefBody` (champs optionnels) → `InteractionPrefDto` ; `422 ROUTE_REQUIRED` pour un routage `approval` / `security` vide. |
| `GET` | `/api/v1/interaction/me/inbox` | Utilisateur | → `{ tickets (ouverts), notices (non lues hors billets, ≤ 100), unread }`. |
| `GET` | `/api/v1/interaction/me/notices/:id` | Utilisateur | → `InteractionNoticeDto` (404 si pas la sienne). |
| `POST` | `/api/v1/interaction/me/notices/read` | Utilisateur | `{ ids: string[] (≤ 100) }` ou `{ all: true }` → `{ success: true }`. |
| `GET` | `/api/v1/interaction/me/tickets/:id` | Utilisateur | → `InteractionTicketDto` (non destinataire ⇒ 404, identique à un id inconnu). |
| `POST` | `/api/v1/interaction/me/tickets/:id/answer` | Utilisateur, 30/min | `{ actionId, stepUpProof? }` → `InteractionTicketDto` ; `403 CHANNEL_NOT_ALLOWED { required }`, `403 STEP_UP_REQUIRED { methods, purpose }`, `409 ALREADY_ANSWERED { via, at }`, `409 CANCELLED`, `409 ANSWER_REFUSED { reason }` / `409 IN_PROGRESS` (porte de réponse du `kind`), `410 EXPIRED`, `400 INVALID_INPUT`. |
| `GET` | `/api/v1/admin/interaction/channels?userId=&kind=` | Admin (toutes les routes `/admin` : jamais un jeton d'API, `RejectApiTokenInterceptor`, C2) | → `InteractionChannelAdminDto[]` (métadonnées : jamais adresse, URL, `chat_id`, id Telegram, endpoint, jeton). |
| `PATCH` | `/api/v1/admin/interaction/users/:userId/channels/:kind` | Admin | `{ adminDisabled: boolean }` (crée la ligne si absente) → `{ success: true }` ; journalisé sans cible. |
| `GET` | `/api/v1/admin/interaction/telegram/bots` | Admin | → `TelegramBotAdminDto[]` (état de réception, compteurs, `@username`). |
| `POST` | `/api/v1/admin/interaction/telegram/operator/check` | Admin | `getMe` du bot de l'exploitant → `{ ok, botUsername, code }`. |
| `GET` | `/api/v1/admin/interaction/deliveries?userId=&kind=&status=&from=&to=` | Admin | → `InteractionDeliveryAdminDto[]` (codes, jamais de contenu ; 500 au plus). |
| `GET` | `/api/v1/admin/interaction/tickets?status=&source=` | Admin | → `InteractionTicketAdminDto[]` (sans résumé ; 200 au plus). |
| `POST` | `/api/v1/admin/interaction/tickets/:id/cancel` | Admin | `{ reason }` (code court) → `{ cancelled }` ; issue `cancelled` au gestionnaire. |
| `POST` | `/api/v1/interaction/telegram/webhook/:botRef/:botId` | Public (`@Public()`) | Seulement avec `routes.telegramWebhook` **et** `interaction_telegramInbound = webhook` (tous deux coupés par défaut) : `X-Telegram-Bot-Api-Secret-Token` comparé (temps constant) au secret dérivé de `botRef` + `botId` **avant toute lecture de base ou déchiffrement** ; puis le bot doit toujours être `botId` ; sinon `404` identique. Chaque mise à jour est traitée **au plus une fois** : son `update_id` est réclamé dans l'ensemble des mises à jour vues (`interaction_telegram_update`, clé `(bot_ref, update_id)`, INSERT) **avant** le traitement ; une rediffusion est acquittée sans être traitée, une mise à jour plus ancienne arrivée après une plus récente est traitée une fois ; un gestionnaire qui échoue n'est pas relancé (choix assumé : les gestionnaires de messages de l'app ne sont pas idempotents ; un plantage pendant le traitement perd cette mise à jour plutôt que de la traiter deux fois). L'ensemble est gardé 2 jours ; un `message` daté d'avant (rejeu d'un trafic capturé) et une requête sans `update_id` sont acquittés sans traitement. → `{ ok: true }`. |

Temps réel : `GET /api/v1/events/stream?topics=interaction.inbox` (route de `common`) ; événements d'invalidation
`{ type: 'notice' | 'ticket.opened' | 'ticket.closed' | 'channels.changed', id?, data? }`, audience `{ userId }`, sans texte ;
seule une session `kind: 'user'` peut s'abonner au sujet.

Codes d'erreur (§12) : `INVALID_INPUT`, `INVALID_CONFIG { field, reason }`, `VERIFICATION_FAILED { reason }`,
`CHANNEL_NOT_ALLOWED`, `STEP_UP_REQUIRED`, `NOT_FOUND`, `ADMIN_DISABLED`, `KIND_DISABLED`, `NOT_CONFIGURED`, `BOT_IN_USE`,
`ALREADY_ANSWERED`, `CANCELLED`, `EMAIL_UNAVAILABLE`, `EXPIRED`, `ANSWER_REFUSED { reason }` (409, porte de réponse), `IN_PROGRESS` (409), `ROUTE_REQUIRED`, `RATE_LIMITED { cap }` (`user`, `ip`, `target`, `global`, `pending` ; + `Retry-After`),
`UPSTREAM_UNAVAILABLE`, `INTERNAL` (500, toute erreur qui n'est pas celle du module ; le front la lit comme `UNKNOWN`). Levées vers l'app : `INTERACTION_NO_HUMAN`, `INVALID_QUESTION { field }`, `UNKNOWN_QUESTION_KIND`,
`STEP_UP_UNAVAILABLE`, `INVALID_NOTICE { field }`, `SECRET_UNREADABLE`. Codes de remise (`interaction_delivery.code`,
`last_error`) : `DISABLED`, `ADMIN_DISABLED`, `KIND_DISABLED`, `ROUTED_OFF`, `QUIET_HOURS`, `CAPPED`, `NOT_CONFIGURED`,
`NOT_LINKED`, `NO_SUBSCRIPTION`, `TIMEOUT`, `NETWORK`, `HTTP_<statut>`, `ADDRESS_REFUSED`, `REDIRECT_REFUSED`,
`TELEGRAM_<statut>`, `QUEUE_FULL`, `SECRET_UNREADABLE`, `ERROR` — jamais un message libre.

## Livraison (`notify`, §7)

1. Validation (`INVALID_NOTICE`), rendu dans la langue du destinataire, caviardage, coupe (titre 120, corps 1 000).
2. `directory.isActive` faux ⇒ `outcome: 'inactive'`, rien d'autre.
3. `inapp` d'abord, toujours : ligne `interaction_delivery` réservée (`(user, dedupKey, 'inapp')`), notice, événement `notice`.
4. Plan des canaux externes : `kind` proposé, `enabled`, non coupé par un admin, prêt, routage de la catégorie ; ordre :
   `position`, puis `browser`, `telegram`, `email`, `webhook`, puis l'alphabet. Chaque canal non retenu : `skipped` + code.
5. `approval` / `security` jamais muets : si le routage ne retient aucun canal prêt, tous les canaux prêts sont retenus.
6. Heures calmes : `info` seulement (pas `critical` avec `critical_bypass`) ⇒ `skipped QUIET_HOURS`.
7. Réservation (unique `(user_id, dedup_key, kind)`, avant l'envoi : un doublon ⇒ `duplicate`, rien n'est envoyé), puis
   plafonds « enregistrer puis compter » (`interaction_maxPerUserHour` pour `info` + `security`, `interaction_askMaxPerUserHour`
   pour les questions, `interaction_maxExternalPerHour` pour toute l'app) ⇒ `skipped CAPPED`. **Une notice `critical`** (arrêt
   d'urgence de TradeKong…) est exemptée de ces plafonds (par utilisateur et global) depuis le lot 5.15 — jamais du
   dédoublonnage — et n'est retenue que par le plafond absolu `CRITICAL_MAX_PER_USER_HOUR` (60 remises externes de
   l'utilisateur dans l'heure, toutes catégories et priorités comptées : garde-fou contre une boucle ; au-delà `skipped CAPPED`
   et un avertissement dans le journal). La notice `inapp` est toujours écrite. Les remises `critical` comptent ensuite dans
   les plafonds des notices `normal`.
8. Envoi : tous les fournisseurs en même temps, chacun sous `AbortSignal` de `interaction_providerTimeoutMs` ; une
   exception ou un délai devient un code (`ERROR`, `TIMEOUT`) sur la ligne et sur le canal (`last_error`), sans retarder
   les autres. Pas de relance automatique.
9. Rapport : `delivered` si au moins un externe `sent`, sinon `inapp_only`.

## Questions (`ask`, §8, §21)

- **Porte de réponse** (C2, `onAnswer(kind, handler, { source, gate })`, `InteractionAnswerGate`, revue humaine requise) : rend les réponses
  d'un `kind` EFFECTIVES et atomiques avec l'état de l'app (un billet n'est jamais `answered` quand l'app refuse la réponse). Ordre : contrôles du
  module → `gate.check` (sans effet : un refus laisse le billet intact et ne dépense aucune preuve) → **réservation** du billet
  (`dispatch_status = 'applying'` jusqu'à `now + timeoutMs + 30 s` ; une réponse concurrente attend 3 s puis `409 IN_PROGRESS` ; le balayage
  d'expiration et `cancel` laissent une réservation vivante) → preuve `freshProof` consommée par le réservataire seul → `gate.apply` (l'effet,
  borné par `timeoutMs`, 30 s par défaut, 120 s au plus ; un refus lève la réservation, billet ouvert, `409 ANSWER_REFUSED { reason: <code> }` —
  une `InteractionError` passe telle quelle, jamais un message ; un dépassement garde la réservation jusqu'à son échéance) → `open → answered`
  lié à la réservation, sans condition d'échéance (l'effet est fait). `PendingAnswer.freshProof` dit à la porte que la question exige une preuve :
  `check` la voit avant sa consommation, `apply` seulement après (une app qui exige sa propre preuve pour le même effet s'appuie sur celle-ci au
  lieu d'en redemander une). `gate.isUncertain?(error)` : une erreur de `apply` dont l'effet peut encore arriver (l'app a cessé d'attendre son propre
  système) est traitée comme un dépassement — réservation gardée jusqu'à échéance, pas de seconde réponse, `ANSWER_REFUSED { reason }`.
  `openTickets` rend aussi `freshProof` (une app dont la règle s'est durcie annule et redemande). Un réservataire mort laisse un billet ouvert dont la réservation échoit
  (reprise par la réponse suivante, le balayage ou `cancel`). `openTickets(source, { correlationId?, limit? })` → `[{ ticketId, correlationId,
  applying, recipients }]` (500 au plus) : l'app réconcilie ses billets ouverts avec son état ; `revokeRecipient(source, correlationId, userId,
  reason)` retire un destinataire (ligne, notices, cartes fermées, `ticket.closed` ; billet annulé quand plus personne) : le billet lui devient
  inconnu (`NOT_FOUND`).
- `forgetTickets(source, correlationIds)` (2026-11-25) → `{ forgotten, open }` : l'app a supprimé ce dont parlaient ces questions ; leurs
  billets **clos** (répondus, expirés, annulés) disparaissent pour de bon, avec tout ce qui les nomme : la ligne du billet (le texte de la
  question, `summary`), ses destinataires, ses cartes, les notices de la boîte de réception et les lignes de livraison. Un billet **ouvert**
  n'est jamais oublié (compté dans `open`) : `cancel` d'abord (fermeture des surfaces, remise de l'issue au gestionnaire), puis rappeler. Un
  billet clos dont l'issue est encore en cours de remise est oublié quand même (la remise ne trouve plus rien : l'app n'en a plus besoin) ;
  un billet rouvert entre-temps (`reopen`) est épargné (suppression conditionnelle). Les cartes déjà affichées sur un canal externe y restent
  telles quelles. Idempotent (ids inconnus ignorés) ; par lots de 200 (limite de paramètres de SQLite) ; `INVALID_INPUT` pour une source mal
  formée (une erreur de programmation, jamais ignorée en silence). Facultative dans le contrat `UserInteractionApi` (comme `reopen`).
- `onAnswer(kind, handler, { source })` : un gestionnaire par `kind` ; `source` lie le `kind` à UNE source : un `ask` de ce
  `kind` venu d'une autre source est refusé (`INVALID_QUESTION { field: 'source' }`), un billet stocké d'une autre source
  n'est jamais remis au gestionnaire (sa remise passe `failed` aussitôt). Le gestionnaire vérifie quand même `a.source` et
  le `ticketId` qu'il a stocké (un `kind` non lié accepte toutes les sources). La liaison n'est **pas une frontière contre
  du code hostile du même processus** : la source est une chaîne qu'un module de l'app peut écrire lui-même (`ask` ou
  `cancel(source, correlationId)` au nom de `mcp-access`) ; elle protège d'une confusion entre modules, pas d'un module
  malveillant.
- `ask(recipients ≤ 20, question)` : validation (`INVALID_QUESTION`), gestionnaire du `kind` requis (`UNKNOWN_QUESTION_KIND`),
  `freshProof` sans port `stepUp` ⇒ `STEP_UP_UNAVAILABLE` ; **preuve d'une réponse `freshProof` (revue R3 S-1, 2026-11-20)** : `consume(…, { methods: FRESH_PROOF_METHODS, request })` — wallet ou TOTP seulement (`FRESH_PROOF_METHODS`, jamais un code e-mail ni Google), obtenue dans la session humaine qui répond (`AnswerInput.request` : route `inapp`, `answerFromProvider` via `ProviderAnswerInput.request` ; sans requête : refus) ; `STEP_UP_REQUIRED` n'offre que ces méthodes que la personne possède (liste vide possible : le front affiche « liez un wallet ou activez le TOTP ») ; `(source, correlationId)` existant ⇒ le billet existant ;
  destinataires inactifs filtrés (aucun ⇒ `INTERACTION_NO_HUMAN`). Écrit billet, destinataires, notices `inapp`,
  remises `inapp` (`dedupKey = t:<ticketId>`), publie `ticket.opened`, réserve les canaux externes (`queued`) et **rend la
  main** ; l'envoi externe suit en arrière-plan. Un canal `reply` dans `answerableFrom` reçoit une carte à boutons ; les
  autres une notice avec un lien vers l'app.
- `answerableFrom` : défaut = les canaux `reply` (`inapp`, `telegram`, ceux de l'app) ; une question `freshProof` n'est
  répondable que par les canaux dont la capacité déclarée `proof` est `in_app` (la modale `inapp`, un canal de l'app situé
  dans l'app comme la messagerie d'AgentHub : 04 §22) ; un canal `link` (Telegram, navigateur) n'y reçoit qu'un lien vers
  l'app ; `code` n'y répond jamais en v1.
- Réponse : destinataire (sinon `NOT_FOUND`), destinataire toujours actif (`directory.isActive`, sinon `NOT_FOUND`), canal
  dans `answerableFrom` (`CHANNEL_NOT_ALLOWED`), pour tout canal autre que `inapp` : `kind` proposé (`KIND_DISABLED`), ligne
  du canal de l'utilisateur présente et allumée (`CHANNEL_NOT_ALLOWED { reason: 'CHANNEL_OFF' }`) et non coupée par un
  administrateur (`ADMIN_DISABLED`) — les interrupteurs arrêtent aussitôt les réponses, cartes déjà envoyées comprises ;
  vérifié une première fois puis **de nouveau dans l'UPDATE qui décide** (sous-requête `EXISTS` sur la ligne du canal :
  un interrupteur basculé pendant l'attente d'une réservation ou l'appel au port de step-up bloque encore la réponse) —,
  action connue (`INVALID_INPUT`), puis **un** `UPDATE … SET status='answered', answered_at=:t … WHERE id=? AND
  status='open' AND expires_at > :t`, `:t` lu **à l'instant de cet UPDATE** (jamais avant une étape lente : une réponse
  n'est jamais acceptée après `expires_at`) : un seul gagnant ; les autres reçoivent `ALREADY_ANSWERED`, `EXPIRED` ou
  `CANCELLED`. Chaque réponse (`ticket.answer`) et chaque refus (`ticket.answer_refused`, avec son code) est écrit dans le
  journal d'audit : id du billet, `kind` de la question, source, action, canal, acteur — jamais le texte de la question.
- `answerFromProvider(provider, { ticketId, userId, actionId, stepUpProof? })` : la réponse reçue par un canal `reply` de
  l'app **situé dans l'app** (messagerie d'AgentHub, C2). `provider` doit être l'instance enregistrée pour son `kind`,
  déclarer `proof: 'in_app'` et la capacité `reply` (sinon `CHANNEL_NOT_ALLOWED`) ; ensuite exactement les règles
  ci-dessus (canal de l'utilisateur allumé, preuve d'une question `freshProof` consommée par le seul gagnant, audit) →
  `InteractionTicket`.
- `freshProof` (revue humaine requise) : canal `proof: 'in_app'` (sinon `CHANNEL_NOT_ALLOWED { required }`), preuve fournie
  (sinon `STEP_UP_REQUIRED { methods, purpose }`) ; le billet est d'abord **réservé** par un UPDATE conditionnel
  (`status` reste `open`, `dispatch_status = 'claimed'` pendant 15 s, l'instant de fin servant de jeton) ; seul le
  réservataire appelle `StepUpPort.consume(proofId, 'interaction.ticket:<id>', userId)` (borné à 10 s) ; preuve valide ⇒
  l'UPDATE `open → answered` lié à cette réservation, jugé à l'instant où il s'exécute (une vérification qui déborde
  `expires_at` donne `EXPIRED`, de même qu'une attente de réservation qui la déborde) ; invalide ⇒ réservation levée, billet toujours ouvert,
  `STEP_UP_REQUIRED`. Une réponse concurrente attend la fin de la réservation sans toucher à sa propre preuve (le perdant
  d'une course ne consomme jamais la sienne). Un réservataire mort laisse un billet **ouvert** dont la réservation expire
  (reprise par la réponse suivante ; rien n'est remis au gestionnaire) : jamais de réponse sans preuve consommée. Une
  annulation ou le balayage qui ferment le billet pendant la vérification l'emportent (la preuve, liée à ce billet, est
  alors perdue sans effet). Une transaction autour de l'appel au port a été écartée : SQLite partage une connexion entre
  requêtes concurrentes, et sur Postgres un verrou de ligne tenu pendant l'appel peut épuiser le pool dont le port a
  besoin.
- Issue : remise au gestionnaire en arrière-plan ; échec ⇒ relances persistées (10 s, 1 min, 5 min, 30 min ; au 5ᵉ échec
  `failed` + notice `security` `interaction.dispatch_failed` aux administrateurs) ; au moins une fois (le gestionnaire doit être
  idempotent par `ticketId`), y compris après un redémarrage.
- Fermeture : `ticket.closed` à chaque destinataire, cartes redessinées sans bouton, notices du billet lues ; une réponse
  donnée hors de l'app laisse une notice `security` `interaction.answered_elsewhere` dans la boîte des destinataires — pas
  celle d'un canal dont l'interface est dans l'app (`proof: 'in_app'`, ex. la messagerie d'AgentHub, C2).
- Expiration : refus dès `expires_at` ; balayage (workers, `interaction_expirySweepMs`) ⇒ `expired` remise une fois.
- **Réouverture** (`reopen(source, correlationId, { expiresAt? })`, lot 5.15, revue humaine requise) : un billet **annulé** alors
  que sa question attendait encore (AgentHub : le balayage des dialogues orphelins l'annule, puis le runner revient et le dialogue
  est rouvert ; `ask` du même `(source, correlationId)` rend le billet annulé tel quel) est rouvert par **un** UPDATE conditionnel
  `cancelled → open` écrit seulement si le billet n'a jamais été répondu (`answered_at` / `answer_action` nuls), si la remise de
  son annulation est terminée (`dispatch_status` `done` ou `failed` : aucun gestionnaire ne la reçoit en ce moment) et si son
  échéance (la stockée, ou `expiresAt` donné, dans `(now, now + interaction_askMaxTtlSeconds]`, sinon
  `INVALID_QUESTION { field: 'expiresAt' }`) est à venir. Un seul gagnant : des appels concurrents ne notifient qu'une fois.
  Le gagnant efface l'annulation (`cancel_reason`, état de remise remis à `none`, tentatives à 0), notifie de nouveau ses
  destinataires **actifs** exactement comme `ask` (notice `inapp`, `ticket.opened`, canaux externes selon préférences, heures
  calmes et plafonds, sous une clé de remise propre `t:<id>:r:<instant>`), et écrit `ticket.reopen` au journal d'audit pour
  chacun (ids seulement). Résultat `{ outcome, ticket }` : `reopened` ; `already_open` (rien n'est fait : idempotent) ;
  `not_found` ; `answered` et `expired` (**jamais rouverts**, même avec une nouvelle échéance) ; `no_recipient` (plus aucun
  destinataire — retiré par `revokeRecipient` ou `forgetUser` — ou aucun actif) ; `busy` (remise de l'annulation en cours ou
  en attente de relance : réessayer plus tard). Un destinataire retiré le reste ; le gestionnaire `onAnswer` du `kind` reste
  requis (`UNKNOWN_QUESTION_KIND`). L'annulation déjà remise au gestionnaire ne lui est pas retirée : il reçoit ensuite l'issue
  finale du billet rouvert (réponse, expiration ou nouvelle annulation) — il doit donc rester idempotent par `ticketId` et
  accepter un billet `cancelled` puis `answered`.

## Telegram (§8.3, §9)

- Modes (`interaction_telegramMode`) : `own` (bot propre : jeton vérifié par `getMe`, refusé s'il sert un autre utilisateur ou
  l'exploitant ⇒ `BOT_IN_USE`, gardé dans le stockage de secrets au nom de l'utilisateur, **jamais** renvoyé), `operator`
  (bot de l'exploitant, `interaction_telegramOperatorBotToken`, secret en écriture seule), `both`, `off`.
- Liaison : code de 32 octets montré une fois, SHA-256 seul stocké, 10 min, usage unique (UPDATE conditionnel), 5 codes en
  attente par (bot, utilisateur) (« enregistrer puis élaguer » : identifiants ordonnés dans le temps, les 5 plus récents
  restent, le plus ancien tombe, même sous appels parallèles), refus `conflict` si le compte Telegram appartient à un
  autre utilisateur (vérifié aussi après l'écriture), 5 comptes par bot propre / par utilisateur sur le bot de
  l'exploitant (« enregistrer puis compter » : sous liaisons parallèles, jamais plus de 5, l'excédent `limit`) ; réponses
  à `/start` plafonnées par bot et par heure. Toute nouvelle liaison émet une notice `security` sur les **autres** canaux
  de l'utilisateur. Un bot propre ne sert qu'un utilisateur : index unique `(kind, external_key)`, deux enregistrements
  simultanés du même bot ⇒ l'un garde le bot, l'autre `BOT_IN_USE` (sans secret conservé). Un jeton donné va toujours dans
  un **nouveau** secret (jamais réécrit sur place) et les liens du bot abandonné (ou du bot de l'exploitant) ne sont
  supprimés qu'après l'écriture : un `BOT_IN_USE` tardif (l'index refuse au moment d'écrire) laisse le canal, le secret et
  les liens du perdant exactement comme avant, et un seul bot interroge le bot disputé.
- Carte : `callback_data = ix:<cardKey 12>:<i>:<mac 8>` (26 octets), `mac` = HMAC-SHA256 de `"ix|" + botRef + "|" + cardKey +
  "|" + i` avec une clé dérivée de `CRYPT_DB_MASTER_KEY`. Un appui n'est accepté que si **tout** tient : signature (avant
  tout accès base), carte ouverte, liaison complète (bot, chat, message, compte Telegram), lien `source: 'code'` qui nomme
  toujours l'utilisateur de la carte, canal Telegram de cet utilisateur allumé, non coupé par un administrateur et dans le
  mode de ce bot (bot de l'exploitant ⇔ `operator`, `u<id>` ⇔ `own`), utilisateur actif ; puis les règles de réponse.
  Sinon : « Ce bouton n'est plus actif »
  (`answerCallbackQuery` toujours appelé), rien d'appris, rien de modifié. Seuls les liens `code` reçoivent des boutons ;
  un lien `declared` / `legacy` reçoit les notices sans bouton.
- Réception : long polling (`getUpdates` 25 s), un poller par bot sur toutes les instances (bail), offset sauvé après chaque
  mise à jour ; bot d'un utilisateur coupé par un admin : jamais interrogé. Webhook optionnel (voir les routes) : le module
  pose `setWebhook(<api>/api/v1/interaction/telegram/webhook/<botRef>/<botId>, <secret du bot>, max_connections: 1)` (une
  mise à jour à la fois, dans l'ordre ; l'ensemble des mises à jour vues accepte de toute façon une plus ancienne arrivée en
  retard, une seule fois).
- `TelegramInboundRegistry` (exporté) : `addCallbackFamily(prefix, handler)` (`ix:` réservé), `addCommandHandler`,
  `setMessageHandler`, `setVoiceHandler`, `onNotificationSent` — seulement pour un expéditeur lié par `/start <code>`
  (pas `declared` / `legacy`), dont l'utilisateur est actif et dont le canal Telegram est allumé, non coupé par un
  administrateur et dans le mode de ce bot (et, pour un bot propre, réception allumée).

## Entités

Toutes portables (Postgres et SQLite : `uuid`, `integer`, `varchar`, `boolean`, `text`, `jsonColumnType()`,
`timestampColumnType()`), sans clé étrangère vers `user` (`forgetUser` à la suppression d'un compte). Nouvelles tables
seulement : `sync` les crée ; sinon `ddl/interaction.postgres.sql` / `ddl/interaction.sqlite.sql`.

| Table | Rôle | Index |
| --- | --- | --- |
| `interaction_user_channel` | Canal configuré d'un utilisateur (`config` non secret, `verification`, `secret_id`, `external_key`, `admin_disabled*`, `last_*`) | unique `(user_id, kind)`, unique `(kind, external_key)` (NULL distincts) |
| `interaction_user_pref` | Préférences (PK `user_id`) | — |
| `interaction_webpush_subscription` | Navigateur abonné (`endpoint` = cible) | unique `endpoint`, `(user_id)` |
| `interaction_notice` | Boîte `inapp` (`title` / `body` en `InteractionText`) | `(user_id, read_at, created_at)` |
| `interaction_delivery` | Journal **sans contenu** et dédoublonnage | unique `(user_id, dedup_key, kind)`, `(user_id, kind, created_at)`, `(kind, created_at)` |
| `interaction_ticket` | Question (`status`, `expires_at`, réponse, `fresh_proof`, `dispatch_*` ; `dispatch_status` : `none`, `claimed` (billet encore ouvert, preuve en vérification), `pending`, `done`, `failed`) | unique `(source, correlation_id)`, `(status, expires_at)`, `(dispatch_status, dispatch_next_at)` |
| `interaction_ticket_recipient` | Destinataires (PK `(ticket_id, user_id)`) | `(user_id)` |
| `interaction_ticket_card` | Carte d'un canal `reply` (`card_key` aléatoire, `binding`, `state`) | unique `card_key`, `(ticket_id)` |
| `interaction_telegram_link` | Compte Telegram lié (`bot_ref`, `source` `code` / `declared` / `legacy`) | unique `(bot_ref, telegram_user_id)`, `(telegram_user_id)`, `(user_id)` |
| `interaction_link_code` | Code de liaison (SHA-256 seul ; `id` ordonné dans le temps) | unique `code_hash`, `(bot_ref)` |
| `interaction_telegram_bot` | État de réception d'un bot (offset, bail, compteurs) | PK `id` (`bot_ref`) |
| `interaction_telegram_update` | Webhook : mises à jour déjà prises (au plus une fois), 2 jours | PK `(bot_ref, update_id)`, `(seen_at)` |
| `interaction_send_counter` | Envois demandés (codes, tests, liaisons), 48 h | `(kind, at)`, `(kind, user_id, at)`, `(kind, ip, at)`, `(kind, target_hash, at)` |
| `interaction_secret` | Secrets (chiffrés par `CryptService`, namespace `interaction:secret:<id>`) | PK `id` |

Rétention (purge quotidienne) : remises 30 j, notices 30 j, billets clos 90 j (avec cartes et destinataires), codes de
liaison 1 j après expiration, compteurs 48 h, mises à jour vues du webhook 2 j.

**Note de migration** (index unique `UQ_ix_user_channel_kind_key (kind, external_key)`, qui remplace l'index non unique
`IDX_ix_user_channel_kind_key`) : sur une base existante, deux lignes d'un même `kind` portant la même `external_key` (un bot
Telegram enregistré par deux utilisateurs avant ce lot) font échouer `synchronize` comme la migration : les résoudre
**avant** (garder la plus ancienne, supprimer les autres avec leur secret), par exemple
`SELECT kind, external_key, count(*) FROM interaction_user_channel WHERE external_key IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1`.

## Configuration (`interaction_*`)

`allowUsers` (`false` : cloche d'en-tête et page `/interaction` réservées aux admins ; lu par le front via la configuration publique), `enabledKinds` (`browser, telegram`), `inappDisplayDefault` (`toast`), `defaultTimezone` (`Europe/Paris`),
`maxPerUserHour` (60), `askMaxPerUserHour` (30), `maxExternalPerHour` (0 = aucun), `providerTimeoutMs` (10 000),
`askDefaultTtlSeconds` (300), `askMaxTtlSeconds` (86 400), `expirySweepMs` (30 000), `emailCodesPerUserHour` /
`PerIpHour` / `PerAddressDay` / `GlobalHour` (5 / 10 / 3 / 60), `testsPerUserHour` / `PerIpHour` / `GlobalHour`
(20 / 40 / 300), `linkCodesPerUserHour` (10), `telegramMode` (`own`), `telegramOperatorBotToken` (secret, écriture seule),
`telegramInbound` (`poll`), `telegramMaxUserBots` (50), `telegramStartRepliesPerHour` (20), `linkCodeTtlMinutes` (10),
`emailCodeTtlHours` (24), `vapidPublicKey` / `vapidPrivateKey` (générées, la privée en écriture seule), `vapidSubject`,
`deliveryRetentionDays` / `noticeRetentionDays` / `ticketRetentionDays` (30 / 30 / 90), `coreRules` (`off` ; `shadow`, `on` : règles pures sur le cœur, sans effet sans l'option `core`, voir « Règles pures sur le cœur »). Lues à chaque usage ; une valeur hors
bornes reprend le défaut. Libellés : `locales/interaction.<lang>.json` (`interaction_<clé>` et `interaction_<clé>_description`).

## Points d'extension

- **Fournisseur de canal** (`InteractionChannelProvider`, `types/providerTypes.ts`) : une classe passée à
  `forRoot({ providers: [MyProvider], imports: [...] })`, son `kind` ajouté à `interaction_enabledKinds`, une carte de
  réglage côté front (`registerInteractionChannelCard`). Il déclare `proof` (04 §22) : `'in_app'` si son interface est dans
  l'app authentifiée (il passe alors `stepUpProof` avec la réponse), `'link'` s'il ne fait que conduire à l'app ;
  `'code'` est refusé au démarrage sauf `forRoot({ allowCodeProof: true })` (et ne répond jamais à une question
  `freshProof` en v1) ; sans déclaration valide, le module ne démarre pas. `externalKey` est unique par `kind` (un conflit
  à l'écriture est `BOT_IN_USE`) et ne doit **jamais être une cible** (adresse e-mail, URL, numéro) : l'index unique ferait
  de `BOT_IN_USE` un oracle disant à un utilisateur qu'un autre a enregistré cette cible. `configure` ne détruit rien :
  ce que le changement abandonne (liens d'un bot précédent…) va dans `afterSave`, exécuté par le module seulement une fois
  la ligne écrite (jamais après un refus : `BOT_IN_USE`, `ADMIN_DISABLED`, une écriture concurrente). Un fournisseur
  `in_app` transmet les réponses par `UserInteractionService.answerFromProvider`.
  `send` ne lève pas (sinon capturé), renvoie un code ; `readiness`
  optionnel (raison du « pas prêt ») ; `rotateSecret` optionnel (clé montrée une fois) ; un fournisseur `reply` écrit ses
  cartes avec `InteractionTicketCardStore`. Libellé du kind : `interaction.channels.<kind>.title` (front de l'app).
- **Ports** (`forRoot({ ports })`) : `secretStore` (`InteractionSecretStore`), `realtime` (`InteractionRealtimePort`), `audit`
  (`InteractionAuditSink`), `stepUp` (`InteractionStepUpPort` : `methods`, `begin`, `complete`, `consume` — implémentation
  `UserStepUpService` du lot S), `vapidKeys` (`VapidKeySource`). `directory` (`InteractionDirectory`) est obligatoire.
- **Participant d'effacement de compte** (`InteractionAccountErasure`, `@AccountErasureParticipant()` de
  `common/types/ExtensionPoints.ts`) : trouvé par `user` (découverte Nest, jamais un import), il oublie le compte fermé
  (`forgetUser`). Aucune option. Depuis le 2026-11-25, la même classe est aussi **participant de suppression totale**
  (`@AccountPurgeParticipant()`, clé `interaction`) avec des règles de colonnes seulement (`INTERACTION_PURGE_COLUMN_RULES`) :
  `interaction_link_code.user_id` et `interaction_telegram_link.user_id` (nullables, mais les lignes du compte) sont
  **supprimées** au lieu d'être vidées par le filet de sécurité de `user` ; toute app qui lie `interaction` et `user` les reçoit
  (spécification : `services/InteractionAccountErasure.spec.ts`).
- **Services exportés** : `UserInteractionService`, `TelegramInboundRegistry`, `InteractionHooks`
  (`registerRenderHook((ctx) => RenderedMessage)`), `InteractionTicketCardStore`, `INTERACTION_SECRET_STORE`.
- **Cœur de conversation** (option `core`) : jeton `INTERACTION_CORE` (`types/ports.ts`, injecté par les lots suivants : hôte, billets ; `InteractionCoreRules` s'en sert pour les règles pures), `loadConversationCore()`
  et `ConversationCoreLoadError` (exportés par `index.ts`), `INTERACTION_CORE_ENTITIES` (import par chemin, voir « Cœur de conversation partagé »).
- `routes: { user: false, admin: false }` : l'app sert ses propres façades (AgentHub, C2).

## Sécurité (revue humaine requise)

- Aucune cible (adresse, URL, `chat_id`, id Telegram, endpoint) ni secret (jeton, clé, code) dans une vue admin, un journal,
  un événement temps réel ou `interaction_delivery` ; les journaux portent des ids et des codes.
- Secrets : `CryptInteractionSecretStore` échoue fermé (`SECRET_UNREADABLE`, jamais le chiffré), propriétaire vérifié
  (`NOT_FOUND`) ; jeton du bot de l'exploitant et clé VAPID privée en champs `secret` de configuration (écriture seule) ;
  une valeur de configuration qui n'a pas la forme attendue (repli texte clair de `ModuleConfigService`) est refusée.
  L'écriture d'un canal est un compare-and-swap sur `secret_id` : deux configurations concurrentes laissent une ligne
  cohérente et aucun secret orphelin.
- Jeton de bot jamais journalisé : `throttledFetchJson` (de `common`) journalise le message d'un `fetch` en échec ; tous les
  appels de l'API Bot passent par `botApiTransport`, qui remplace toute erreur (undici, polyfill citant l'URL, abandon,
  corps illisible) par un code (`NETWORK`, `TIMEOUT`). `WebPushSender` réduit toute erreur de `web-push` (dont
  `WebPushError`, qui porte l'endpoint et le corps) à `HTTP_<statut>` / `TIMEOUT` / `NETWORK` / un code de la garde.
- Interrupteur administrateur jamais défait par une écriture du propriétaire : `PATCH`, `PUT` (pendant un `getMe`) et
  `DELETE` n'écrivent que leurs colonnes, sous condition `admin_disabled = false` ; et il arrête les réponses (cartes
  Telegram déjà envoyées comprises, modes `own` et `operator`) et les messages / boutons transmis à l'app.
- Erreurs de base de données : jamais renvoyées au client ni journalisées avec leurs paramètres par le module (routes :
  `500 INTERNAL` ; tâches de fond : classe / code seulement) ; les clés Web Push sont bornées à la taille de leur colonne.
- `dedupKey` d'une notice d'app espacé par sa source (stocké `n:` + SHA-256 de la source et de la clé) : la notice d'un
  module ne supprime jamais celle d'un autre ; les billets gardent `t:<ticketId>`.
- Web Push : endpoints sur les services de push des navigateurs (`DEFAULT_PUSH_HOSTS` : `fcm.googleapis.com`,
  `*.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com`) + `pushHostAllowlist` ; ailleurs refusé à
  l'abonnement et à l'envoi (`ADDRESS_REFUSED`), sauf `allowAnyPublicPushHost`, et alors avec un `sub` VAPID neutre (URL
  du site, sinon `mailto:webpush@example.invalid`), jamais l'adresse de contact de l'app. Paire VAPID : générée sous verrou
  avec une relecture fraîche de la configuration (le cache de `common` garde 5 s), une deuxième instance ne l'écrase
  jamais.
- Comparaisons à temps constant (signature des boutons, secret du webhook Telegram) ; codes de liaison hachés.
- Garde SSRF (`utils/netGuard.ts`) pour les endpoints Web Push : HTTPS, adresse littérale privée refusée avant, résolution
  contrôlée à la connexion (rebinding compris, IPv6 mappée / traduite SIIT / NAT64 / 6to4), jamais d'adresse privée, pas
  de redirection suivie, URL normalisée passée à `web-push` (même hôte que celui jugé) ; socket borné (`limitSocket` :
  échéance ferme = délai du fournisseur, 64 Kio reçus au plus), car `web-push` accumule toute la réponse et n'a qu'un délai
  d'inactivité. `guardedRequest` (un échange HTTP, sans redirection) a deux horloges : `timeoutMs` (inactivité du socket) et
  `deadlineMs`, **échéance ferme** sur tout l'échange (connexion, en-têtes, corps) : à son terme la requête est détruite et
  rejetée `TIMEOUT`, même si le serveur distille un octet à la fois (l'inactivité ne se déclenche alors jamais). Défaut de
  `deadlineMs` : `max(timeoutMs, DEFAULT_GUARDED_DEADLINE_MS = 30 s)` (`guardedDeadlineMs`), donc les appelants existants
  (`timeoutMs` seul) sont inchangés ; la valeur est **toujours finie et bornée à [1 ms, `MAX_GUARDED_DEADLINE_MS` = 10 min]**
  (un `deadlineMs` non fini est ignoré au profit du défaut, un `timeoutMs` infini donne 10 min : `Infinity` serait un minuteur
  de 1 ms), et son minuteur est `unref()` (il ne retient pas le processus). Le corps est lu jusqu'à `maxBodyBytes` ; **dès qu'il
  les dépasse**, la réponse est rendue (statut, corps coupé) et la connexion détruite, sans attendre l'échéance.
- Routes `/me` en session utilisateur humaine seulement (jeton d'API refusé) ; `/admin` administrateurs ; webhook Telegram
  `404` uniforme, secret vérifié avant tout accès base, chaque mise à jour traitée au plus une fois.

## Tests

`conformance.sqlite.spec.ts` et `conformance.postgres.spec.ts` exécutent la suite de conformité
(`testing/interactionConformance.testkit.ts`, 22 tests : les 21 du §17 côté back + un parcours HTTP complet ; le test 2 est
côté front). SQLite exige `better-sqlite3` (sinon ignoré) ; Postgres exige `INTERACTION_TEST_PG_URL` vers une base
**jetable** (un schéma par test, supprimé à la fin ; sinon ignoré). Une app peut rejouer la suite avec
`describeInteractionConformance(label, { database })`.

- `testing/interactionForget.testkit.ts` (`forget.sqlite.spec.ts`, et `conformance.postgres.spec.ts` pour Postgres, 2026-11-25) :
  `forgetTickets` — billet clos oublié avec destinataires, cartes, notices et livraisons, billet ouvert et autre source épargnés,
  idempotence, oubli pendant la remise de l'issue, source mal formée refusée.
- `testing/interactionHardening.testkit.ts` (`hardening.sqlite.spec.ts`, et `conformance.postgres.spec.ts` pour Postgres) :
  capacité `proof` (liste des canaux, question `freshProof` répondue par un canal `in_app` de l'app avec preuve, jamais
  par un canal `link`), preuve consommée par le seul gagnant (course de deux preuves valides, preuve invalide qui libère
  la réservation, réservataire mort repris, annulation pendant la vérification), premières écritures et plafonds sous
  appels parallèles (abonnements Web Push et plafond de 20, configuration d'un canal et d'un bot propre sans secret
  orphelin, interrupteur administrateur, préférences, codes de liaison), interrupteur administrateur jamais défait par
  `PATCH` / `PUT` / `DELETE` du propriétaire, et un parcours où l'API Bot et le service de push échouent de toutes les
  façons sans qu'un jeton, un secret de webhook, un code de liaison ou un endpoint apparaisse dans un journal, une erreur,
  une ligne d'audit ou une ligne de base.
- `testing/interactionGate.testkit.ts` (`gate.sqlite.spec.ts`, et `conformance.postgres.spec.ts`) : portes de réponse (effet puis billet,
  refus de `check` / `apply` qui laissent le billet ouvert, preuve non dépensée avant tout effet, réponses concurrentes, `IN_PROGRESS`, réservation
  vivante respectée par `cancel` et le balayage même après l'échéance, dépassement, crash puis reprise, `openTickets`, `revokeRecipient`).
  `controllers/interactionControllers.principal.spec.ts` : chaque route d'écriture classée (gardes des contrôleurs).
- `testing/interactionReview.testkit.ts` (`review.sqlite.spec.ts`, et `conformance.postgres.spec.ts` pour Postgres) : les
  constats F1-F9 de la revue indépendante, chaque exploit retourné en test de non-régression (jeton d'API refusé,
  interrupteurs qui arrêtent les réponses et les gestionnaires Telegram en mode `operator`, `kind` lié à sa source,
  réponse jamais acceptée après `expires_at` avec un port de step-up lent, un bot par utilisateur, clés Web Push trop
  longues et erreur de base assainie, webhook (secret avant toute lecture, rediffusion traitée une fois), `dedupKey` par
  source, hôtes de push et `sub` VAPID neutre, endpoint d'un autre utilisateur non repris, 5 comptes par bot, audit des
  réponses, utilisateur désactivé, `answerFromProvider`) ; puis ceux de la deuxième passe : `S1` / `S1b` (`BOT_IN_USE`
  tardif sans demi-état : canal, secret et liens du perdant intacts, un seul bot interroge le bot disputé), `S2`
  (interrupteur basculé pendant le step-up ou après la vérification précoce ⇒ refus à la décision), `S3` (webhook au plus
  une fois, gestionnaire en échec non relancé), `S4` (endpoint déplacé seulement avec les mêmes clés), `F1 / S6` (règle
  fermée : principal sans `isHumanSession` refusé).
- `testing/interactionReopenCap.testkit.ts` (`reopenCap.sqlite.spec.ts`, et `conformance.postgres.spec.ts`) : lot 5.15 — réouverture
  d'un billet annulé (de nouveau dans la boîte, cartes et push renvoyés, répondable ; idempotente et une seule notification sous
  cinq appels concurrents ; jamais un billet répondu ou expiré ; nouvelle échéance bornée ; personne à notifier ; remise de
  l'annulation en cours ; préférences respectées), notices `critical` hors plafonds par utilisateur et global mais
  dédoublonnées et retenues par `CRITICAL_MAX_PER_USER_HOUR`, et le participant d'effacement de compte trouvé par découverte.
- `testing/interactionConcurrency.testkit.ts` (**Postgres seulement**, depuis `conformance.postgres.spec.ts`) : variantes
  parallèles des tests 4, 9, 10, 11, 12, 15, 17 sur un pool de 24 connexions (`trackPoolUsage` prouve que plusieurs
  connexions étaient prises en même temps ; `reset(n)` arme une barrière de départ : les connexions ne sont remises aux
  concurrents qu'une fois `n` prises ensemble, sinon une requête courte finit avant que la suivante ne parte et le pic
  dépendrait de la charge et des connexions déjà ouvertes ; au-delà de `GATHER_TIMEOUT_MS` la barrière s'ouvre et le test
  échoue sur son pic), plus le bail de réception Telegram, la purge, les types de colonnes, et les
  courses du durcissement (abonnements Web Push et leur plafond, premières écritures dont le bot propre, propriétaire
  contre interrupteur administrateur, codes de liaison, preuves de step-up) et de la revue (même bot par deux utilisateurs,
  5 comptes par bot, rediffusions parallèles d'une mise à jour du webhook). Chaque test boucle
  `INTERACTION_CONCURRENCY_ROUNDS` fois (défaut 5 ; 20 pour une campagne d'endurance).
- `ddl/ddl.postgres.spec.ts` (avec `INTERACTION_TEST_PG_URL`) : le DDL de référence est exactement ce que TypeORM prévoit,
  le DDL **exécuté** sur un schéma vide donne le même catalogue (tables, colonnes, index, contraintes) que `synchronize`
  sur les entités, et TypeORM ne voit plus aucune différence ; `ddl/ddl.sqlite.spec.ts` pour SQLite.
- Cœur de conversation (H1, sans base sauf SQLite en mémoire) : `scripts/vendorCore.spec.ts` (`vendor-core.mjs` sur une archive synthétique : copie octet pour octet, somme de l'archive
  fausse refusée, fichier modifié / ajouté / estampille discordante refusés, `--check` sur une copie modifiée, y compris avec sa ligne `SHA256SUMS` rafraîchie ; la copie réelle passe `--check`),
  `conversation/loadConversationCore.spec.ts` (vrai WASM chargé, `CORE_API` et schéma lus ; `CORE_NOT_VENDORED`, `INCOMPATIBLE_CORE_API`, `WASM_LOAD_FAILED`, `SCHEMA_REFUSED` sur des dossiers factices),
  `conversation/interactionCoreProviders.spec.ts` (trace `ok` / `violation`, échec relancé), `conversation/coreOptIn.spec.ts` (sans `core` : entités, fournisseurs, exports et imports inchangés, `core/` jamais lu),
  `conversation/interactionCoreEntities.spec.ts` (types portables, DDL de référence égal à celui du kit et au schéma de `synchronize`).
- Règles pures sur le cœur (H2a) : `conversation/coreRules.spec.ts` (les trois états, comparaison, trace sans valeur, replis, règle imbriquée), `conversation/coreRuleAdapters.spec.ts` (côté cœur de chaque règle sur le
  vrai WASM, champs de refus, écarts plus stricts), `conversation/InteractionCoreRules.spec.ts` (installation, réglage lu à chaque appel, sans option : sans effet), `pure/pure.spec.ts` (les mêmes attentes **trois fois** :
  rien d'installé, `shadow` sans écart tracé, `on`), `pure/coreParity.spec.ts` (corpus du cœur), `utils/maskKnownSecrets.coreParity.spec.ts` (DP-11, fleetforge-gateway),
  `coreRules.sqlite.spec.ts` (conformité, durcissement, porte, revue, réouverture et plafonds, oubli, sur SQLite, en `shadow` sans `violation` puis en `on`).
- Sans base : `pure/pure.spec.ts` (fonctions pures), `module.spec.ts` (plugin, locales, caviardage, garde réseau, client
  Telegram, clés dérivées, VAPID), `portableEntities.spec.ts` (types Postgres),
  `services/InteractionKeyService.spec.ts` (équivalence avec `CryptService` : un chiffré de `CryptService` s'ouvre avec la
  clé et le sel décodés par le module, clés hex / base64, avec et sans `CRYPT_DB_DERIVATION_SALT` ; séparation des
  usages ; rotation), `services/InteractionProviderRegistry.spec.ts` (déclaration `proof`, `code` refusé),
  `providers/telegram/TelegramBotClient.spec.ts` (chaque méthode × chaque mode d'échec, aucun jeton, secret ni texte dans
  un journal ou un résultat), `providers/browser/WebPushSender.spec.ts` (erreurs de `web-push` réduites à des codes,
  endpoint jamais cité), `controllers/interactionRequest.spec.ts` (`isHumanSessionRequest` : marqueur positif exigé, jeton
  d'API et identifiants machine refusés), `providers/browser/WebPushSender.real.spec.ts` (la vraie bibliothèque `web-push`, si installée :
  rebinding refusé par l'agent gardé), `adapters/ConfigVapidKeySource.spec.ts` (deux instances, caches périmés, verrou
  non bloquant : une seule paire écrite), `utils/netGuard.spec.ts` (formes d'adresses, identifiants, ports, sockets bornés, échéance ferme de `guardedRequest` contre un serveur qui distille son corps ou ses en-têtes), `utils/maskKnownSecrets.spec.ts` (formes Discord / Meta et texte pointé ordinaire laissé intact, blocs de clé privée identiques au motif paresseux d'origine, temps linéaire en forme de rapport : un quart de l'entrée contre l'entrée entière, jamais une borne absolue).
