# Conversation module (back)

> Plan d'intégration : `docs/conversation/integration-coeur-conversation.md` du projet AgentHub (phase P6, version 2), lots C1, C3a, C3b, C4a, C4b, C5a et C5b.
> Côté front : `react/conversation/README.md`. Licence MIT. **Dernière vérification contre les sources : 2026-11-30**
> (`nest/conversation/` ; cœur vendu `vx-conversation-core` `0.1.0+4a16668`, archive `dist/vx-conversation-core-0.1.0-wasm.tgz`).

## Rôle

L'hôte Nest du **cœur de conversation partagé** (`vx-conversation-core`, VCC) : le cœur WASM chargé une fois au démarrage, le kit serveur compilé
(`@vx/conversation-nest` : instantanés, bail, `Tick`, exécuteur d'actions, billets), le cadre des connecteurs de canal (registre, boutons signés,
masquage), la réservation des livraisons, les poignées de cartes, la rétention, le **canal Telegram** (flotte de relève par robot, liaisons par code, annuaire d'adresses, routes `channels`) et le **notifieur générique** (boîte `inapp`, Web Push, e-mail, webhook, préférences, routes `notify`). Le module **ne décide rien** : toute règle (qui peut répondre, ce
qui s'affiche, quand relancer) vient du cœur ; il écrit ce que le cœur demande, de façon conditionnelle et idempotente.

Il remplace `interaction` pour les apps qui migrent (une app lie l'un ou l'autre ; `interaction` est **gelé** : correctifs de sécurité seulement).
Rien n'y change pour les apps qui le lient encore. Le socle (C1) n'expose aucune route : les familles de routes `/me` sont **opt-in** (option `routes`, défaut :
aucune), chacune livrée par le lot qui en a besoin. Livré : `tickets` (C3a : lire et répondre à ses questions, avec la preuve récente), `channels` (C4a : mes canaux, lier ou délier Telegram) et `notify` (C5a : mes préférences, mon Web Push, ma boîte). Le lot C3a livre aussi
**l'effacement et la rétention des tables du noyau** (voir « Effacement et rétention ») : le bloquant des vraies conversations est levé.

## Architecture

| Fichier | Rôle |
| --- | --- |
| `core/` | La release vendue, **identique octet pour octet** (`facade/cjs`, `node/` WASM, `types/`, `kits/nest`, `connectors/core/cjs`, `schema/`, `VERSION`, `MANIFEST.json`, `SHA256SUMS`). Jamais modifiée à la main. |
| `scripts/vendor-core.mjs` | Vend une archive dans `core/` (voir « Cœur vendu »). Test : `scripts/vendor-core.test.mjs`. |
| `plugin.ts` | Fabrique `module: (options) => ConversationModule.forRoot(requirePluginOptions('conversation', options, ['directory']))`, type `ConversationPluginOptions`. |
| `ConversationModule.ts` | `ConversationModule.forRoot(options)` : module **global** (un seul appel, à la racine) ; `conversationProviders(options)`, `conversationKitModule(options)` (le `ConversationKitModule.forRootAsync` du kit, configuré depuis les fournisseurs du module). Ne fait **pas** `ScheduleModule.forRoot()` (l'app l'a : le sondeur du kit y inscrit son intervalle). |
| `conversationOptions.ts` | `ConversationModuleOptions` (`directory` obligatoire, `imports`, `ports`, `handlers`, `handlerFields`, `targets`, `participants`, `participantErasure`, `ticketStore`, `routes` (`tickets`, `channels`, `notify`), `telegram`, `notify`, `background`) et `resolveConversationOptions`. |
| `host/ConversationRegistry.ts` | L'index qui rend les tables du noyau effaçables : `register({ conversationId, userIds, retainUntil? })` (une transaction, insère ou ignore, refuse un compte inactif), `open(config, { userIds, retainUntil? })` = enregistrer **puis** `ConversationHost.open`, et `ask(conversationId, événement ask)` = enregistrer les comptes que nomment les destinataires (règle `participants`) **puis** `ConversationHost.submit`. **L'app ouvre ses conversations et pose ses questions par là.** |
| `host/ConversationErasure.ts` | L'effacement d'un compte dans les tables du noyau (voir « Effacement et rétention »). |
| `host/ConversationAlarms.ts` | Ce qui va mal dans CE processus, en comptes (instantanés non indexés, destinataires non enregistrés, effacements en échec) : posé par la purge et l'effacement, lu par le contributeur de santé. |
| `host/ConversationIndexRetention.ts` | La rétention de l'index : conversations sans billet (date ferme, plafond dur ou inactivité), billets orphelins, instantanés non enregistrés, destinataires non enregistrés. |
| `tickets/` | La famille de routes `tickets` (opt-in) : `ConversationTicketsController`, `ConversationTicketService` (lire, lister, répondre par le noyau), `ConversationAnswerProofs` (la preuve de step-up entre la route et le gestionnaire `consumeProof`), `ticketHandle.ts` (la **poignée** opaque d'un billet : voir « Identifiant d'un billet »), `humanSession.ts` (la garde), `ticketPorts.ts` (règle de session humaine, règle de participants, options), `ConversationTicketError.ts` (codes), `answerOutcome.ts`, `ticketBodies.ts`, `ticketDto.ts`, `proofHandler.ts`. |
| `telegram/TelegramFleet.ts` | La flotte : `add` / `remove` / `restart` / `sync` (à chaud), `tick(instance)` (un cycle de relève), `start` / `stop`, `status()`. Le robot de l'opérateur (`ownerUserId: null`) est enregistré `{ default: true }` **le premier** ; un robot personnel n'est enregistré qu'**après** lui (`OPERATOR_REQUIRED` sinon : seul, il deviendrait le défaut implicite du canal et recevrait les envois sans instance) et seulement si `getMe` confirme que son jeton est bien celui du robot dont il porte l'identifiant (`IDENTITY_REFUSED` : un jeton inventé ne peut pas occuper l'identifiant d'un robot d'autrui) ; le `@pseudo` d'un robot est celui de sa spécification, sinon celui que `getMe` a rendu au démarrage (C4b : l'écran de liaison bâtit `t.me/<pseudo>?start=<code>`, y compris pour le robot de l'opérateur) ; les robots personnels sont bornés (`maxPersonalBots`, 50) ; `sync` les ajoute dans un ordre fixe (propriétaire, référence) pour que tous les processus donnent un identifiant nommé par deux spécifications au même propriétaire. Un `background: false` ne coupe que les **boucles** de relève : la liste de l'app est lue et ses robots sont enregistrés quand même. Le jeton est lu **par référence** (`ConversationSecrets`, usage `telegram.botToken`, propriétaire exact) à l'ajout, confié au connecteur en `SecretRef`, jamais gardé ni tracé. |
| `telegram/ConnectorStateStore.ts` | `conv_connector_state` : bail, offset, santé, par `(canal, instance)`. SQL portable (voir « Bail »). |
| `telegram/TelegramUpdateRouter.ts` | Les gestionnaires de l'app (`register(handler)`, le premier qui rend `true` arrête la chaîne) derrière celui du module (`/start <code>`). Contexte d'une mise à jour : `instance`, `connector`, `linkOf(update)`, `resolvePress(update)`. Un gestionnaire qui lève est isolé. |
| `telegram/TelegramLinkStartHandler.ts` | `/start <code>` dont l'argument a la forme d'un code (`isLinkCode`) : consommé par `ConversationLinkService`, jamais vu par l'app, jamais tracé. |
| `telegram/telegramConstants.ts` | `TELEGRAM_PRESS_RULE` (règle d'appui, enregistrée dans `PressBindings` au démarrage), `TELEGRAM_DEFAULTS`, `updateIdOf`. |
| `telegram/spacedHttpClient.ts` | `HttpClient` par défaut des robots : le client du cadre (`fetchHttpClient`) espacé sur la voie `send` **par (robot, discussion)** de 1,1 s (la `chat_id` est lue dans le corps JSON, ou dans le premier champ d'un envoi de fichier) avec un plafond **par robot** d'environ 25 appels par seconde ; la file est bornée (200 appels en attente par robot, 30 s d'attente au plus) : au-delà, un refus transitoire 429 (`retry_after`), rien n'est envoyé (un `HttpClient` propre se donne par `telegram.http`). **Écart à la règle « `throttledFetch` pour toute API tierce »** : `throttledFetchJson` ne rend pas le corps d'une réponse non 2xx (le `retry_after` et les mots de `description` de Telegram servent à classer l'échec) et peut reprendre un POST (un second `sendMessage`) ; le client du cadre est celui que le connecteur attend. |
| `telegram/ConversationTelegramMigration.ts` | Fonctions de reprise idempotentes (voir « Reprise »). |
| `links/ConversationLinkService.ts`, `links/CoreLinkRules.ts` | Les liaisons par code ; les règles sont celles de `util linkIssue` / `linkRedeem` du cœur. |
| `links/ConversationTelegramTargets.ts` | Annuaire d'adresses pour le résolveur de cibles de l'app : `addressesOf(userId)` (toutes, la plus ancienne liaison d'abord), `addressOf(userId, instanceDeLaConversation?)`, `addressOfParticipant`, `deliveryOf`. Une liaison n'est une adresse que sur un robot enregistré ICI **et** qui est celui de l'opérateur ou le robot PROPRE de la personne (`TelegramFleet.specOf(instance).ownerUserId` nul ou égal) : jamais le robot personnel d'un autre (un identifiant de robot passé de main — le robot de l'opérateur remplacé puis enregistré par un utilisateur — ne transporte les messages de personne d'autre, revue C4b). |
| `links/ConversationMessageRefs.ts` | « Ce message du canal a été envoyé pour cette conversation » (`replyToRef` → conversation) : références à clé, unique `(canal, instance, ref)`. `userId` **obligatoire** (sans compte la ligne ne pourrait pas être effacée) et `subject` = identifiant **opaque** (128 caractères de `[A-Za-z0-9._:~-]`, jamais du texte libre ni une donnée personnelle : `record` lève sinon). Une référence déjà là (une carte redessinée garde son message) n'est pas réinsérée (`false`). Écrite aussi par l'hôte de livraison (`ResolvedDelivery.replyRefs`, C4b). |
| `links/ConversationLinkMaintenance.ts` | `purge(now)` : références de messages de plus de 90 jours et codes de liaison échus ; appelé une fois par jour par la maintenance du module (`ConversationTicketMaintenance.purge`). |
| `links/LinkReplyBudget.ts` | Budget de réponses aux `/start <code>` qui n'ouvrent rien : par robot (20 par heure, comme l'ancien relais), par expéditeur (5) et par discussion (5 s d'écart), en mémoire, borné. |
| `links/linkListeners.ts` | `ConversationLinkListeners` : l'app répond à la personne et prévient ses autres canaux (notice `security`). Le module n'écrit aucun texte. |
| `links/ConversationLinkErasure.ts` | Effacement et purge de compte pour `conv_channel_link`, `conv_link_code`, `conv_message_ref` (`user_id`, règles `delete`). |
| `channels/*` | La famille de routes `channels` (voir « Endpoints »). |
| `notify/ConversationNotifier.ts` | Le notifieur (G6) : `notify(notice, userIds, { excludeKinds?, now? })`. Pour chaque destinataire **actif** : valide la notice (`util validateNotice`), écrit la boîte `conv_notice` (toujours), rassemble ses canaux (`conv_user_channel` + adresses) et ses préférences (`conv_user_pref`), compte les envois de la dernière heure, demande le plan au cœur (`util planDelivery`, **seul jeu de règles** : heures calmes dans le fuseau de la personne, `approval` et `security` jamais muets, `critical` passe avec le contournement, plafonds par personne et par heure, routage), puis livre chaque `send` par le registre de connecteurs avec la réservation (`ConversationDeliveryHost`). Filet de sécurité : `enforceNeverMuted`. Rend les issues par canal (codes seulement). |
| `notify/NotifyConnectors.ts` | Le registre de connecteurs du lot (`ConnectorRegistry` du cadre sur un `ConversationDeliveryHost` **à lui**, même table `conv_delivery`, cible fournie par le notifieur : `NotifyTargetResolver`) : `webpush` (paire VAPID lue **par référence** à chaque envoi, clé de sujet et d'étiquette `NotifyKeys`), `email` (port `CONVERSATION_NOTIFY_EMAIL_SENDER`, défaut `EmailService` de `common`), `webhook` (**une instance par niveau de confiance** : `user` https et public, `admin` `allowPrivate`). Un connecteur n'existe que si ses options le demandent. |
| `notify/notifyContext.ts` | `withNotifyDelivery` / `NotifyTargetResolver` : la cible et la référence de clé d'**une** livraison voyagent par `AsyncLocalStorage` ; une requête qui n'est pas celle du contexte n'a aucune cible (`NO_TARGET`). |
| `notify/NotifySecretReader.ts` | Lecture par référence de la clé VAPID (usage `webpush.vapid`, `SecretRef`) et de la clé de signature d'un webhook (usage `webhook.signingKey`, propriétaire = la personne, jamais `null`), **toutes deux par `ConversationSecrets`** (une règle d'échec fermé, une trace : `conversation.secret.refused`) ; `ContextWebhookSecrets` : la clé de LA livraison en cours, pour exactement son adresse (une référence ou un propriétaire inconnu, `NOT_FOUND` du port : aucune clé, refus permanent `NO_SECRET` ; tout autre échec, dont un échec brut du magasin = `SECRET_UNREADABLE` : relancé, `SECRET_STORE_FAILED`, transitoire). |
| `notify/NotifyKeys.ts`, `notify/NotifyEmailSender.ts` | Clés du sujet Web Push et des Message-ID (HKDF du même secret salé que `ConversationKeyService`) ; adaptateur de `EmailService.sendEmail`. |
| `notify/ConversationNoticeInbox.ts` | La boîte `conv_notice` : `store` (au plus une entrée par `(personne, dedupKey)`), `list`, `markRead`, `purge`, `forgetUser`, `externalCounts` ; publie `conversation.notices` (flux de `common`, l'identifiant seulement). |
| `notify/ConversationNotifyPrefs.ts`, `ConversationWebPush.ts`, `ConversationNotifyTargets.ts`, `ConversationNotifyChannels.ts` | `conv_user_pref` ; `conv_webpush_subscription` (+ clé publique VAPID) ; `conv_notify_target` (e-mail vérifié, webhook + référence de clé) ; l'état des canaux d'une personne. |
| `notify/ConversationNotifyMigration.ts` | `importWebPushSubscriptions`, `importUserPrefs`, `importChannelTargets` (voir « Reprise » de la section Notifications). |
| `notify/ConversationNotifyController.ts`, `notifyErrors.ts`, `notifyDtos.ts`, `ConversationNotifyPrefsView.ts` | La famille de routes `notify` (voir « Endpoints »). |
| `notify/ConversationNotifyErasure.ts`, `ConversationNotifyMaintenance.ts` | Effacement et purge de compte pour les quatre tables ; purge quotidienne de la boîte (`conversation.notify.purge`). |
| `notify/notifyProviders.ts` | `conversationNotifyProviders(options.notify)`, `CONVERSATION_NOTIFY_EXPORTS`, `conversationNotifyControllers(options)`. |
| `telegram/telegramProviders.ts` | `conversationTelegramProviders(options)`, `CONVERSATION_TELEGRAM_EXPORTS`. |
| `ports.ts` | Les ports (annuaire, secrets, step-up, journal, préférences), les points d'extension `ConversationTargetResolver` et `ConversationParticipantErasure`, les jetons d'injection, `stepUpPurposeOf(conversationId, ticketId)`, `ConversationSecretError`. |
| `conversationConfigSchema.ts`, `ConversationConfig.ts` | Schéma de configuration (`conversation_*`) et lecteur typé (valeur hors bornes = défaut). |
| `conversationEntities.ts`, `entities/` | Les tables : `ConvDeliveryEntity`, `ConvCardHandleEntity`, `ConvConversationEntity`, `ConvConversationAccountEntity`, `ConvUserChannelEntity` (C3b), les quatre de Telegram (`CONVERSATION_TELEGRAM_ENTITIES` : `ConvConnectorStateEntity`, `ConvChannelLinkEntity`, `ConvLinkCodeEntity`, `ConvMessageRefEntity`), les quatre des notifications (`CONVERSATION_NOTIFY_ENTITIES` : `ConvNoticeEntity`, `ConvUserPrefEntity`, `ConvWebPushSubscriptionEntity`, `ConvNotifyTargetEntity`), tous à plat dans `entities/` (le mode routé de `database` ne lit pas les sous-dossiers), et `vccEntities.ts` qui **ré-exporte à dessein** les entités du kit vendu. |
| `host/loadConversationCore.ts` | Charge le WASM (`initFromDirectory`) et vérifie `CORE_API` ; échec = refus de démarrer (`ConversationCoreLoadError`). |
| `host/ConversationKeyService.ts` | Les trois clés dérivées par HKDF de `CRYPT_DB_MASTER_KEY` **salée par `CRYPT_DB_DERIVATION_SALT`** (boutons, poignées, références). |
| `host/ConversationDeliveryHost.ts` | Le `DeliveryHost` du cadre : réservation atomique, refs envoyées après `sent`, poignées de cartes. |
| `host/ConversationCardResolver.ts`, `host/pressBindings.ts` | `handle → carte` pour `resolvePress`, liée au compte, à la discussion et au message d'envoi ; règles par canal. |
| `host/ConversationConnectors.ts` | Le `ConnectorRegistry` du cadre branché sur l'hôte de livraison, le codec de boutons et le journal ; `register(connector, { default? })`, `unregister(canal, instance)`. |
| `host/ConversationSecrets.ts` | Lecture d'un secret par référence, pour un propriétaire exact et un usage (`kind`), échec fermé. |
| `host/ConversationTicketMaintenance.ts` | Purge quotidienne (billets clos, instantanés de conversations closes, conversations inactives sans billet, billets orphelins, livraisons, poignées, et par `ConversationLinkMaintenance` les références de messages et codes de liaison) ; **`forget(conversationIds)`** (C3b) : l'app oublie des conversations de billets (voir « Rétention »). |
| `host/ConversationUserChannels.ts` | Les interrupteurs de canal par personne (`conv_user_channel`, C3b) : `get`, `enabledFor(userIds, canal, { defaultEnabled })`, `setEnabled` (une instruction conditionnelle : jamais rallumé par la personne après un arrêt d'administrateur, `ADMIN_DISABLED`), `importRows` (reprise d'un ancien module : insertion ou rien, comptes ; l'arrêt d'administrateur de la source s'applique quand même à une ligne déjà posée — `admin_disabled` allumé, `enabled` éteint, instruction conditionnelle, compté `adminApplied` dans `present`), `setAdminDisabled(userId, canal, disabled)` (C5b : un administrateur coupe ou rétablit ; seul le drapeau `admin_disabled` est écrit, l'interrupteur de la personne reste le sien ; ligne créée éteinte si elle n'avait jamais choisi), `listAll(canaux, { limit?, offset?, userId? })` (C5b : la vue des administrateurs, métadonnées seulement, par pages de 5000 lignes au plus dans un ordre stable ; `userId` : celles d'une personne), `forgetUser`. Le module n'en décide rien : l'app les lit avant de livrer. |
| `host/ConversationAccountErasure.ts` | Participant à l'effacement et à la purge de compte : `user_id` des tables `conv_*` (`conv_user_channel` compris, C3b), **et** les conversations du noyau du compte (`ConversationErasure`). |
| `host/ConversationHealthContributor.ts` | `checks.conversation = { status, core, coreApi, schema }` de `GET /api/v1/health` (`degraded`, avec les **comptes** `unindexed`, `unregisteredRecipients`, `erasureFailures`, tant qu'une alarme de `ConversationAlarms` est levée dans ce processus) : s'enregistre dans le `HealthContributorRegistry` de `common` à `onModuleInit` (aucun fournisseur de `HEALTH_CONTRIBUTORS` en conflit avec `infra`). |
| `host/lazyHandlers.ts` | Les gestionnaires de l'app, passés au kit sans être instanciés (voir « Points d'extension »). |
| `host/conversationTrace.ts` | Journal par défaut (`vtrace`) et relais des enregistrements du cœur, du kit et du cadre en traces de validation. |
| `testing/` | Banc d'essai des specs (base réelle SQLite / Postgres, faux connecteur) ; hors du build. `testing/secretStore.testkit.ts` : `describeSecretStoreConformance(factory)`, **à passer par l'adaptateur de secrets de chaque app**. |
| `ddl/` | DDL de référence (`conversation.sqlite.sql`, `conversation.postgres.sql`) pour les apps en schéma `migrations` / `manual`, comparé aux entités par `ddl.spec.ts`. |
| `locales/`, `validation/checks.json` | Libellés `conversation_*` (fr, en) et situations à observer. |

## Dépendances

- Modules : `common` (`module.json` : `requires: ["common"]` ; le notifieur y prend `EmailService`, `EventStreamService` (facultatif), `CronLockService`, `InstanceRoleService`). Aucun import de `user`, `commerce` ni `infra` : tout passe par les ports et les points
  d'extension de `common/types/ExtensionPoints.ts` (`@AccountErasureParticipant()`, `@AccountPurgeParticipant()`).
- npm : **aucune dépendance propre** (`package.fragment.json` absent). Le kit vendu a des pairs que le socle des apps fournit déjà (`@nestjs/common`,
  `@nestjs/core`, `@nestjs/typeorm`, `@nestjs/schedule`, `typeorm`, `reflect-metadata`, `rxjs`) ; les specs du testkit du kit utilisent `@jest/globals`.
- Node `^24.22.1 || >=26.12.1` (déjà exigé par le socle ; NestJS 12 est ESM seul, chargé par `require(esm)`).
- Base : **Postgres et SQLite** (`databases: ["postgres", "sqlite"]`). Types portables seulement (`varchar`, `text`, `integer`, `bigint` ; instants en
  millisecondes d'époque), aucune SQL d'un seul moteur : insertion « ou ignorer » et `UPDATE … WHERE` conditionnels par le `QueryBuilder`.

## Intégration dans une app

1. `node scripts/add-module.mjs conversation` (back et front) ; l'app doit déjà avoir `ScheduleModule.forRoot()` et `CRYPT_DB_MASTER_KEY`, et avoir un `CRYPT_DB_DERIVATION_SALT` **propre à son déploiement, obligatoire** (`openssl rand -hex 32` dans `back/.env` ; sans lui l'app ne démarre pas, `run.sh` et `deploy-full.sh` refusent : voir « Clés »).
2. Options dans `back/src/config/pluginOptions.ts` (`routes` : voir « Endpoints exposés ») :

```ts
conversation: {
  directory: MyConversationDirectory,                 // obligatoire : actif, admin, langue, e-mail vérifié
  ports: { secretStore: MySecretStore, stepUp: MyStepUp, log: MyLog /* défaut : vtrace */, prefs: MyPrefs },
  handlers: MyGateHandlers,                            // checkAnswer, consumeProof, applyAnswer, dispatchOutcome, notifyTicket, resolved…
  targets: MyTargetResolver,                           // l'adresse d'une livraison (voir « Points d'extension »)
  participants: { idOf: (id) => `u:${id}`, userOf: parseU },  // facultatif (défaut u:<id>) : nomme un compte dans le cœur et en revient
  participantErasure: MyParticipantErasure,            // facultatif : masque la personne dans l'état d'une conversation partagée qu'elle quitte
  routes: { tickets: { humanSession: MyHumanSession }, channels: true, notify: true }, // familles de routes /me, chacune opt-in (défaut : aucune) ; `true` = les défauts
  telegram: { bots: MyBotSource, files: MyFilePort },    // facultatif : la liste des robots Telegram de l'app, ses fichiers (voir « Telegram »)
  notify: { appName, baseUrl, webpush, email, webhook }, // facultatif : les canaux du notifieur (voir « Notifications »)
  imports: [UserModule],                               // ce dont ces classes dépendent
}
```

3. **Lier le module = vouloir ses tables** : le glob `entities/` de `database` lit `conversationEntities` par `entities/*.ts` (jamais le dossier `core/`), donc
   `DB_SCHEMA_MODE=sync` crée `vcc_conversation_snapshot`, `vcc_ticket`, `conv_delivery`, `conv_card_handle`, `conv_conversation`, `conv_conversation_account`, `conv_user_channel`, `conv_connector_state`, `conv_channel_link`, `conv_link_code`, `conv_message_ref`, `conv_notice`, `conv_user_pref`, `conv_webpush_subscription`, `conv_notify_target` ; une app en `migrations` prend `ddl/`.
   Toutes sont **nouvelles** : aucune table existante n'est touchée. Une app qui garde ses propres tables de billets passe `ticketStore` (un `TicketStore`
   qui passe `describeTicketStoreConformance` du kit) : le module n'enregistre alors pas `vcc_ticket` pour ses dépôts et la purge ne touche pas aux billets.
4. Le gabarit fait le reste : `tsc` et Jest ignorent le `.js` de `core/` (règle générique `modules_shared/*/core`), le `postbuild` du gabarit copie `core/` dans
   `dist/` (voir « Cœur vendu »).

## Endpoints exposés (exhaustif)

Aucune route sans l'option `routes`. Trois familles : **`tickets`** (ci-dessous), **`channels`** (plus bas, après « Mise à jour en direct ») et **`notify`** (après `channels`). Famille **`tickets`** (`routes: { tickets: true | { humanSession?, surfaces?, freshProofMethods? } }`, refusée avec `ticketStore` : elle lit `vcc_ticket`).
Tous les chemins sont sous `/api/v1/conversation/me/tickets`. **Auth** : une **session humaine** (règle injectée `ConversationHumanSession`, voir « Session humaine ») ; toute autre requête
(pas de session, clé d'administration, `local-trust` sans la règle de l'app, jeton d'API, clé de service, MCP) reçoit **le même `401`**. Un billet qui n'est pas celui de la personne (inconnu,
d'un autre, conversation non enregistrée pour elle, compte désactivé, ou un `:id` qui n'est pas une poignée) est un **`404 NOT_FOUND`** identique. Erreurs : `{ code, message, statusCode, details? }`, le code est le contrat (`INVALID_INPUT`, `NOT_FOUND`, `CHANNEL_NOT_ALLOWED`, `STEP_UP_REQUIRED`, `ALREADY_ANSWERED`, `CANCELLED`, `EXPIRED`, `ANSWER_REFUSED`, `IN_PROGRESS`, `INTERNAL`) ; jamais un message d'exécution ni du SQL.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/conversation/me/tickets` (`?open=1` facultatif, seule valeur admise) | session humaine | Les questions **ouvertes** (pas échues) de la personne, échéance la plus proche d'abord, 100 au plus (liste vide pour un compte désactivé). `ConversationTicketDto[]`, dont `id` est la **poignée**. |
| GET | `/api/v1/conversation/me/tickets/:id` (`:id` = la **poignée** du billet) | session humaine | Une question de la personne : `id` (la poignée), résumé (textes du noyau `{ key, params? } \| { raw }`), actions (`allowedHere`), `answerableFrom`, `freshProofRequired`, `stepUpPurpose` (`conversation.ticket:<longueur>:<conversationId>:<ticketId>`), `status`, `expiresAt`, `answeredVia`, `answeredAt`, `answeredByMe`. `404` sinon. |
| POST | `/api/v1/conversation/me/tickets/:id/answer` (`:id` = la poignée) | session humaine, **30 / minute** | Corps `{ actionId, stepUpProof?, surface? }` (`surface` ∈ `routes.tickets.surfaces`, défaut `web`, `quest`). La réponse est une **entrée du noyau** (`press` du bouton, canal `inapp`, assurance `session`, ou `stepUp` avec une preuve **pour une question `freshProof` seulement**) soumise par `ConversationHost.submit` : le noyau refuse un non-destinataire, un billet clos ou échu, un canal hors `answerableFrom`, une assurance trop faible ; les gestionnaires de l'app (`checkAnswer`, `consumeProof`, `applyAnswer`) décident ; la **première réponse gagne** (écriture conditionnelle). `200` + le billet ; `404` (pas le sien, compte inactif), `400 INVALID_INPUT` (action ou surface inconnue, corps invalide), `403 CHANNEL_NOT_ALLOWED`, `403 STEP_UP_REQUIRED` (`details: { methods, purpose }` : les méthodes acceptées **que la personne a**), `409 ALREADY_ANSWERED` (`details: { via, at }`), `409 CANCELLED`, `410 EXPIRED`, `409 ANSWER_REFUSED` (`details.reason` : code du gestionnaire), `409 IN_PROGRESS` (une autre réponse est en cours d'application, ou conversation occupée ailleurs). |

**Identifiant d'un billet (la poignée).** Dans le kit, la clé de `vcc_ticket` est `(conversation_id, id)` : un id de billet n'est unique **que par conversation**, donc un id seul peut nommer deux billets de
deux conversations (dont la même personne est destinataire). Le module ne modifie pas la table du kit : l'identifiant public d'un billet (chemin `:id`, `ConversationTicketDto.id`, id des évènements en direct, props
du front) est une **poignée** opaque `<base64url(conversationId)>.<base64url(ticketId)>` (sans remplissage, UTF-8). Elle est analysée **strictement** (`parseTicketHandle` : un seul point, alphabet base64url, encodage canonique,
UTF-8 valide, 1 600 caractères au plus, `conversationId` de 1 à 256 caractères sans caractère de contrôle, `ticketId` de `^[A-Za-z0-9_.:-]{1,128}$`, jamais un id fait seulement de points) ; tout le reste, **l'id nu d'un billet compris**,
est le même `404`. Toute lecture se fait par `(conversation_id, id)`, la finalité du step-up et la trace nomment les deux parties. `encodeTicketHandle` / `parseTicketHandle` sont exportés (l'app qui notifie un lien vers un billet bâtit la poignée par là).

**Preuve récente (step-up).** Une question `freshProof` se répond en deux temps : sans preuve, `403 STEP_UP_REQUIRED` avec les méthodes et la finalité (aucune preuve n'est consommée) ; avec `stepUpProof`, la route
la garde **en mémoire pour la durée de la requête** (`ConversationAnswerProofs`, jamais stockée, tracée ni journalisée) et le noyau demande de la dépenser (`consumeProof`) **seulement une fois sa réservation du billet
confirmée** : le perdant d'une course ne dépense rien. La preuve est consommée par le port `CONVERSATION_STEP_UP` pour la finalité `stepUpPurposeOf(conversationId, ticketId)` = `conversation.ticket:<longueur du conversationId>:<conversationId>:<ticketId>` (les deux parties de la clé du billet ; le préfixe de longueur garde la finalité sans ambiguïté alors que les deux ids peuvent contenir `:`), **cette personne**, les méthodes `freshProofMethods`
(`wallet`, `totp`) et **la requête qui répond** (une preuve obtenue dans une autre session est refusée par le port). Sans gestionnaire `consumeProof` dans la classe `handlers` de l'app, le module fournit le sien
(`ConversationAnswerProofs.consume(request, context)`) ; une app qui définit le sien l'appelle aussi **avec le `(request, context)` du gestionnaire**. Une preuve envoyée pour le billet d'une autre conversation de même id est refusée avant d'être dépensée (`WRONG_TICKET`). L'attente du port est bornée par 10 s **et** par la réservation du cœur (`ProofRequest.until` moins 1 s) : réservation presque échue = preuve non demandée au port (`CLAIM_EXPIRED`), jamais brûlée pour rien.

**Mise à jour en direct.** Après une réponse acceptée, `conversation.tickets` (`ticket.closed`, `id` = la poignée, `data.status`) est publié par `EventStreamService` de `common` (s'il est là) aux comptes de la conversation **qui sont destinataires du billet** (un compte enregistré qui n'en est pas destinataire n'est averti de rien) ; l'app
publie la même chose à l'ouverture, à l'annulation et à l'expiration (le module n'a pas ces moments : ils sont dans ses gestionnaires).

**Famille `channels`** (`routes: { channels: true | { humanSession? } }`), sous `/api/v1/conversation/me/channels`, **Auth** : la même session humaine que `tickets` (voir « Session humaine » : une seule règle pour les deux familles).

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/conversation/me/channels` | personne (règle `CONVERSATION_HUMAN_SESSION`) | Mes canaux : `[{ channel, available, bots: [{ instance, scope: operator\|personal, username }], links: [{ id, instance, label, createdAt }] }]`. Seulement mes robots (celui de l'opérateur et le mien) et mes liaisons ; ni référence, ni identifiant de discussion. |
| POST | `/api/v1/conversation/me/channels/telegram/link-code` | idem, 10/min | Corps `{ instance? }` (identifiant public d'un robot que je peux utiliser ; sans lui : celui de l'opérateur, sinon le mien). Rend `{ code, expiresAt, instance, username }`, le code une seule fois. `404` pour un robot inconnu **ou d'un autre**, `400 INVALID_INPUT` (`details.field`), `409 CHANNEL_UNAVAILABLE`. |
| DELETE | `/api/v1/conversation/me/channels/telegram/links/:linkId` | idem | Délie. Rend le canal à jour. `404 NOT_FOUND` identique pour une liaison d'un autre, inconnue ou mal formée. |

Erreurs : `{ code, message, statusCode, details? }` (`INVALID_INPUT` 400, `NOT_FOUND` 404, `CHANNEL_UNAVAILABLE` 409, `INTERNAL` 500 : message fixe, jamais une valeur de la requête ; une erreur
inattendue ne montre ni SQL ni paramètre). Les codes sont des clés i18n du front (`conversation_error_<CODE>`).

**Famille `notify`** (`routes: { notify: true | { humanSession? } }`), sous `/api/v1/conversation/me`. **Auth** : la même session humaine que les autres familles (une seule règle) ; toute autre requête reçoit **le même `401`**. Une notice qui n'est pas celle de la personne est un **`404 NOT_FOUND`** identique à un id inconnu ou qui n'est pas un UUID. Erreurs : `{ code, message, statusCode, details? }`, codes `INVALID_INPUT` 400 (`details.field`), `NOT_FOUND` 404, `CHANNEL_UNAVAILABLE` 409, `ADMIN_DISABLED` 403, `LIMIT_REACHED` 409, `INTERNAL` 500 (message fixe, jamais du SQL ni une valeur de la requête) ; clés i18n `conversation.notify.error.<CODE>`.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/conversation/me/prefs` | session humaine | `{ quietHours: { start, end } \| null, timezone, criticalBypass, channels: [{ channel, enabled, adminDisabled, ready, notReadyCode }] }` : les canaux que l'app sert seulement. |
| PUT | `/api/v1/conversation/me/prefs`, **30 / minute** | idem | Corps `{ quietHours?: { start, end } \| null, timezone?, criticalBypass?, channels?: { webpush?: bool, … } }` (seuls les champs présents changent ; les deux bornes ou aucune ; fuseau IANA connu ; un canal que l'app ne sert pas est `INVALID_INPUT`). Le corps est vérifié **en entier** avant toute écriture : forme, puis `403 ADMIN_DISABLED` pour allumer un canal éteint par un administrateur (**avant** d'enregistrer les préférences : un corps refusé n'écrit rien), puis les règles des préférences. Un `ADMIN_DISABLED` qui surviendrait entre la vérification et l'écriture d'un interrupteur (bascule d'un administrateur en parallèle) laisserait les préférences enregistrées (limite connue, voir « Notifications »). Rend l'état en vigueur. |
| GET | `/api/v1/conversation/me/webpush` | idem | `{ available, publicKey, subscriptions }` : la clé **publique** VAPID pour `pushManager.subscribe` (jamais la privée, jamais sa référence), le nombre de navigateurs de la personne. |
| POST | `/api/v1/conversation/me/webpush`, **10 / minute** | idem | Corps `{ endpoint, keys: { p256dh, auth }, userAgent? }` (ou à plat). Refuse un point d'accès qui n'est pas d'un service de push connu (https, liste du connecteur : le serveur n'appelle jamais une adresse choisie par une personne) et des clés qui ne se décodent pas (`400 INVALID_INPUT`), `409 CHANNEL_UNAVAILABLE` sans paire VAPID, `409 LIMIT_REACHED` (10 navigateurs). Allume le canal `webpush` de la personne si elle n'avait jamais choisi. Un navigateur déjà abonné sous un autre compte **passe** à celui-ci **seulement s'il présente les clés (`p256dh` et `auth`) stockées pour ce point d'accès** (le point d'accès seul ne prouve rien) ; sinon `400 INVALID_INPUT` (`details.field` = `endpoint`), **la même réponse qu'un point d'accès mal formé** (rien ne dit que le point d'accès existe), ligne intacte, trace `move-refused`. |
| POST | `/api/v1/conversation/me/webpush/unsubscribe`, **10 / minute** | idem | Corps `{ endpoint }` (**jamais dans l'URL** : un point d'accès est une capacité, les journaux d'accès et les mandataires garderaient une adresse qui permet d'écrire à ce navigateur ; la route `DELETE …/me/webpush?endpoint=` n'existe plus). Retire l'abonnement **de la personne** pour ce point d'accès ; celui d'une autre personne ou un inconnu : rien n'est touché, même réponse. |
| GET | `/api/v1/conversation/me/notices` (`?unread=1`, `?limit=1..100`) | idem | La boîte de la personne, la plus récente d'abord (100 au plus) : `{ notices: [{ id, noticeType, source, category, priority, title, body, url, data, createdAt, read }], unread }` ; `title` et `body` sont le `Text` du cœur (`{ key, params? }` ou `{ raw }`), mis en mots par le front. |
| POST | `/api/v1/conversation/me/notices/:id/read`, **60 / minute** | idem | Lit (acquitte) une notice de la personne ; relire ne change rien. `404` identique pour celle d'un autre, un id inconnu ou qui n'est pas un UUID. |

## Session humaine (DP-3)

`ConversationHumanSession.userIdOf(request)` rend l'identifiant (> 0) de la personne derrière la requête, ou `null` (refus, **échec fermé** : une règle qui lève ou rend autre chose qu'un entier > 0 refuse). **Défaut :
`StandardHumanSession`** = la règle de `common` (`kind === 'user'`, `id > 0`, `isHumanSession === true`, pas `isApiToken`, ni `servicePrincipal`, `mcpPrincipal`, `mcpCredential`) : **`local-trust` et la clé d'administration
sont refusés**. La règle de la **variante bureau** est celle de l'app, qui possède l'ancre : une session humaine y est un principal `local-trust`, `id > 0`, **et** un `X-Local-Session` vivant ancré
(`LOCAL_UI_BOOT_ANCHOR`) ; `LOCAL_TRUST` sans ancre ne compte jamais. L'app fournit sa classe (`routes.tickets.humanSession`, `routes.channels.humanSession` ou `routes.notify.humanSession`) ; elle peut appeler `standardHumanSessionUserId(request)` pour le cas ordinaire. **Une seule règle pour toutes les familles actives** : le fournisseur `CONVERSATION_HUMAN_SESSION` est enregistré quand `tickets`, `channels` **ou** `notify` est actif (`routes.notify` seul suffit), avec la classe que l'une d'elles nomme (`StandardHumanSession` si aucune n'en nomme) ; les familles actives nommant des classes **différentes**, `forRoot` lève une erreur de configuration (jamais un choix silencieux qui élargirait ou réduirait une famille). La personne que la
route sert est celle que **la règle** nomme (jamais relue dans `req.user`).

## Entités

Quinze tables, toutes nouvelles (sept du noyau et de l'hôte, quatre de Telegram, quatre des notifications). Instants en `bigint` millisecondes (transformeur `epochMillis` du kit, lu en nombre sur Postgres).

| Table | Rôle | Colonnes notables |
| --- | --- | --- |
| `vcc_conversation_snapshot` | Une ligne par conversation (kit) : instantané du cœur, bail de l'écrivain, prochaine échéance. | `conversation_id` (clé), `snapshot`, `revision`, `wake_at`, `lease_owner`, `lease_until`, `updated_at`. |
| `vcc_ticket` | Billets (kit, `TypeOrmTicketStore`) : écriture conditionnelle en une instruction. | clé `(conversation_id, id)`, unique `(conversation_id, source, correlation_id)`, `status`, `expires_at`, `dispatch_state`, `body`. |
| `conv_delivery` | Livraisons **sans contenu** : la réservation avant envoi. | unique `(channel, instance, recipient, delivery_key)`, `state` (`reserved` / `delivered`), `owner`, `reserved_until`, `user_id`, `sent_refs`. |
| `conv_card_handle` | `handle → carte` des boutons signés, avec où la carte a été envoyée, en **références à clé**. | unique `(handle, channel, instance, account_ref, chat_ref)`, `kind`, `card_ref`, `message_refs`, `expires_at`, `user_id`. |
| `conv_conversation` | **Index des conversations du noyau** enregistrées par l'app (C3a) : la clé (`conversation_id`, celle des deux tables du noyau) et la date de rétention. Aucun contenu, aucun identifiant de participant. | `conversation_id` (clé), `retain_until` (date ferme, null = règle d'inactivité), `created_at`. |
| `conv_conversation_account` | Les **comptes** qu'une conversation enregistrée concerne (destinataire d'un billet, personne d'une conversation de messages). C'est par `user_id` que l'effacement retrouve les lignes du noyau. | clé `(conversation_id, user_id)`, index `user_id`, `created_at`. |
| `conv_user_channel` | Interrupteur d'une personne pour un canal de l'app (C3b ; AgentHub : `messaging`). Aucune adresse, aucun secret. | clé `(user_id, channel)`, `enabled`, `admin_disabled` (entiers 0 / 1 : types portables seulement), `position`, `created_at`, `updated_at` ; effacée avec le compte (`user_id`, règle `delete`). |
| `conv_connector_state` | Bail, offset et santé d'une instance (un robot). Aucune donnée personnelle. | clé `(channel, instance)`, `poll_offset` (pas `offset` : mot réservé), `lease_owner`, `lease_until`, `failures`, `last_code`, `last_polled_at`, `last_update_at` (nullable, **ajoutée** ; voir « Offset périmé »). |
| `conv_channel_link` | Compte d'une personne sur un canal, lié à un utilisateur par un robot. | unique `(channel, instance, sender_ref)`, `user_id`, `sender_ref` (à clé), `address` (**donnée personnelle en clair**), `label` (idem), `source` (`code`). |
| `conv_link_code` | Code de liaison (hachage seulement). | unique `code_hash`, `channel`, `instance`, `user_id`, `expires_at`, `used_at`, `outcome`. |
| `conv_message_ref` | Message envoyé → conversation (réponses, DC-7). | unique `(channel, instance, ref)` (référence à clé), `conversation_id`, `subject` (identifiant opaque), `user_id` (toujours posé par `record`), `created_at` ; purgée par âge (`ConversationLinkMaintenance`). |
| `conv_notice` | Boîte `inapp` d'une personne (C5a). Les mots peuvent nommer une personne : effacée avec le compte, purgée par âge (`notify.noticeRetentionDays`, 90). | `id`, `user_id`, `notice_type`, `source`, `category`, `priority`, `title` / `body` (JSON du `Text`), `url` (chemin relatif), `data`, `dedup_key` (unique avec `user_id`), `external_sent`, `created_at`, `read_at`. |
| `conv_user_pref` | Préférences de livraison, une ligne par personne. | `user_id` (clé), `quiet_start`, `quiet_end`, `timezone`, `critical_bypass` (0 / 1), `created_at`, `updated_at`. |
| `conv_webpush_subscription` | Abonnement d'un navigateur : `endpoint` (unique, donnée personnelle et capacité), clés publiques `p256dh` / `auth`. **La paire VAPID n'est pas ici** (référence). | `id`, `user_id`, `endpoint`, `p256dh`, `auth`, `user_agent`, `created_at`, `last_used_at`. |
| `conv_notify_target` | Où la personne reçoit un canal qui a une adresse : e-mail **vérifié** ou webhook + **référence** de sa clé de signature (jamais la clé). | clé `(user_id, channel)`, `address` (donnée personnelle), `secret_ref`, `verified`, `created_at`, `updated_at`. |

Données personnelles des notifications : `conv_notice.title` / `body` (les mots peuvent nommer une personne), `conv_webpush_subscription.endpoint` (capacité d'écrire à un navigateur) et `user_agent`, `conv_notify_target.address` (adresse e-mail ou URL de webhook), toutes effacées avec le compte (`ConversationNotifyErasure`) ; la clé de signature d'un webhook et la paire VAPID ne sont **jamais** stockées ici (références).

Données personnelles de Telegram : `conv_channel_link.address` et `label` (identifiant de discussion et pseudo, **en clair** : nécessaires pour écrire à la personne), `conv_channel_link.user_id`, `conv_link_code.user_id` et `conv_message_ref.user_id` (effacés avec le compte par `ConversationLinkErasure`, règles `delete`) ; `conv_delivery.sent_refs` peut contenir les identifiants de messages d'un canal (donc d'une discussion) ; `conv_card_handle` ne garde que
des références à clé (`ChannelRefHasher`), jamais l'identifiant brut d'un compte, d'une discussion ou d'un message. Ces deux lignes portent `user_id` : elles sont
supprimées à l'effacement et à la purge du compte (`ConversationAccountErasure`, règles `delete`). Les tables du noyau (`vcc_*`) **contiennent du contenu de personne** (résumés de questions, réponses, participants, texte
libre) et n'ont aucun `user_id` : c'est l'index ci-dessus qui les rattache à un compte.

## Telegram : flotte de relève, liaisons, routes `channels` (C4a)

Un connecteur Telegram **par robot** (`TelegramConnector` du cœur vendu, instance = identifiant public du robot), tous dans le `ConnectorRegistry` du module ; la
relève (`getUpdates`) est faite par **un seul processus à la fois** pour chaque robot. Les gestionnaires de l'app (`/start`, `/stop`, texte, note vocale,
appui) restent dans l'app : le module livre la flotte, le routeur de mises à jour, les liaisons par code, l'annuaire d'adresses et la reprise des données.

Les fichiers sont dans le tableau « Architecture » ci-dessus (`telegram/`, `links/`, `channels/`) ; les routes sont sous « Endpoints exposés », les tables sous « Entités ».

### Bail et offset (une relève par robot)

Par cycle : `INSERT … ON CONFLICT DO NOTHING` de la ligne `(canal, instance)`, puis un seul
`UPDATE conv_connector_state SET lease_owner = :moi, lease_until = :maintenant + :durée WHERE channel = :c AND instance = :i AND (lease_owner = :moi OR lease_owner IS NULL OR lease_until <= :maintenant)` :
de deux processus qui se disputent un bail libre ou échu, le verrou de ligne n'en laisse passer qu'un (`affected = 1`). Renouveler et avancer l'offset ne touchent que la ligne
du propriétaire (`… AND lease_owner = :moi`) ; l'offset ne fait que monter (`CASE WHEN poll_offset IS NULL OR poll_offset < :offset OR last_update_at IS NULL OR last_update_at < :seuil THEN :offset ELSE poll_offset END`) **sauf périmé** : voir « Offset périmé ». Chaque exécution de cycle a son **propriétaire de bail propre** (un UUID par robot enregistré) : un robot retiré puis ajouté (`restart`) pendant un cycle ne relève jamais à côté de l'ancien, dont le cycle libère le bail en finissant. Aucun verrou
consultatif, aucune transaction tenue : mêmes instructions sur Postgres et SQLite. Le bail dure 90 s (`telegram.leaseSeconds`, 60 à 900) : il dépasse une relève
(40 s au plus) ; il est renouvelé après la relève puis après **chaque** mise à jour. Le bail est renouvelé **avant** chaque gestionnaire (perdu : le gestionnaire ne tourne pas) et chaque gestionnaire a `handlerTimeoutMs` (un tiers du bail, 30 s par défaut) : au-delà la mise à jour compte comme échouée (`HANDLER_TIMEOUT`, il continue en tâche de fond) et le lot continue. Un processus qui perd son bail en cours de lot s'arrête là et **abandonne le lot** (trace `conversation.connector.poll`
`violation` `LEASE_LOST`), et le connecteur **oublie son offset en attente** (`resetOffset`) : sinon il confirmerait à Telegram, au sondage suivant, un lot que personne n'a traité ; le `updateRef` du cœur absorbe un rejeu. Le nouveau propriétaire saute les mises à jour sous l'offset enregistré (déjà traitées). Attente entre deux relèves :
`pollHealth().nextDelayMs` du connecteur (1 s, puis 5 s, 10 s… 15 min) ; un processus qui n'a pas le bail redemande au bout de 30 s. **Les horloges des processus doivent être synchronisées (NTP).**
Les boucles ne tournent que sur un processus `worker` avec `background` ; tous les processus enregistrent les connecteurs (une réponse peut partir d'un processus d'API).

**Offset périmé.** Bot API : après une semaine sans mise à jour, l'`update_id` suivant est tiré au hasard, peut-être sous l'offset enregistré, et tout serait écarté. `conv_connector_state.last_update_at` (nullable, ajoutée ; nulle = ligne d'une version antérieure = périmée) est posée à chaque mise à jour **traitée** (ignorée comprise : le compteur de Telegram a bougé) et à la création de la ligne. Après une relève **vide** (rien en attente), si le dernier traitement date de plus de six jours (`offsetStaleMs`, comme l'`OFFSET_STALE_MS` de l'ancien relais) : `clearStaleOffset` (une instruction, propriétaire du bail seulement) vide `poll_offset` et le connecteur oublie le sien (trace info `OFFSET_STALE`). Un connecteur ajouté sur un offset périmé démarre sans offset, et la première mise à jour traitée **remplace** l'offset périmé même s'il est plus bas. `importOffsets` ne copie pas un offset périmé (`lastUpdateAt` : obligatoire, `null` = inconnu = périmé ; compté `skipped`) ni plus grand que 4 294 967 295 (ids de 32 bits) : un offset absurde, lui, ne redescendrait jamais.

### Liaisons (`conv_channel_link`, `conv_link_code`)

`issueCode(userId, canal, instance)` : code de 32 octets (43 caractères base64url) montré **une fois**, SHA-256 seul stocké, durée et plafond de codes en attente par `util linkIssue`
(10 min, 5), lié au robot pour lequel il est fait. `redeem(...)` : lecture du code, consommation par `UPDATE … WHERE used_at IS NULL` (deux envois ne gagnent pas ensemble), puis
`util linkRedeem` (`unknown`, `expired`, `conflict`, `alreadyLinked`, `limit`, `linked` : l'hôte ne fournit que les faits : propriétaire du compte, nombre de liaisons par utilisateur et robot),
écriture, puis **seconde vérification après écriture** (« enregistrer, puis compter » : deux utilisateurs qui se disputent un compte le perdent tous deux, jamais plus de `maxLinks`).
Un code présenté à un autre robot que le sien est `unknown` et n'est pas brûlé. L'expéditeur est stocké en **référence à clé** (`refOf`, `r1:…`), jamais en clair ; `address` (identifiant
de la discussion privée) est la seule donnée en clair (nécessaire pour écrire à la personne), avec `label` (`@pseudo`, écran de liaison seulement) : effacés avec la liaison et le compte.
Seules les liaisons de type `code` existent (DP-1).

*Délier* (`unlink`) : une transaction, **d'abord** la révocation des cartes (`conv_card_handle` du compte et du robot, par la référence **`sender_ref` de la liaison**, pas par l'adresse), **puis** la suppression de la liaison ; une révocation qui échoue annule tout et lève : la liaison reste, l'utilisateur recommence. Le connecteur refuse (`NOT_PRIVATE`) une mise à jour « privée » dont l'identifiant de discussion n'est pas celui de l'expéditeur : en discussion privée les deux sont le même, et la liaison, l'adresse et la révocation s'appuient sur l'un ou l'autre.

*Budget de réponses* : un `/start <code>` qui n'ouvre aucun code (`unknown`) n'est répondu que dans le budget (`LinkReplyBudget`) ; au-delà il est **consommé en silence** et `LinkAttemptEvent.throttled` vaut `true` : l'app ne répond pas (elle peut encore prévenir les autres canaux de l'utilisateur). Une tentative qui porte un vrai code est celle du propriétaire du code : jamais freinée. Option : `startRepliesPerBotPerHour`.

### Options Telegram (`telegram`, `ConversationTelegramOptions`)

Toutes facultatives, bornées à l'initialisation (une valeur hors bornes retombe sur le défaut) : `bots` (`TelegramBotSource`), `files` (`FilePort`), `http` (`HttpClient`), `leaseSeconds` (60 à 900, défaut 90), `maxPersonalBots` (0 à 60, défaut 50),
`linkCodeTtlSeconds` (60 à 3600, défaut 600), `maxLinksPerBot` (1 à 100), `startRepliesPerBotPerHour` (0 à 1000, défaut 20 ; 0 = ne jamais répondre). Le nom d'une personne dans le cœur est la règle `participants` du module (pas une option Telegram).

### Points d'extension (Telegram)

- `telegram.bots` (`TelegramBotSource.list()`) : la liste des robots de l'app (`{ secretRef, ownerUserId, username? }`), lue au démarrage et toutes les 30 s ; ou l'app appelle `TelegramFleet.add / remove / sync`.
- `TelegramUpdateRouter.register(handler)` : ses gestionnaires. `ConversationLinkListeners.register(listener)` : réponse à la personne et notice de sécurité.
- Résolveur de cibles : `ConversationTelegramTargets.addressOf(userId, instance?)` puis `deliveryOf(adresse, { conversationId, cards, buttonsExpireAt })`.
- `telegram.files` (`FilePort`), `telegram.http` (`HttpClient`), `leaseSeconds`, `maxPersonalBots`, `linkCodeTtlSeconds`, `maxLinksPerBot`.
- Retirer un robot personnel : `fleet.remove(instance, { forget: true })` puis `links.removeInstance('telegram', instance)` (le module ne délie pas seul) ; `removeInstance` rend `{ links, codes, userIds }` (les personnes à prévenir), `userIdsOfInstance` les donne sans rien retirer (refuser un identifiant de robot qui porte encore les liaisons d'autrui).

### Reprise des données (`ConversationTelegramMigration`)

L'app lit **ses** lignes et les passe ; chaque fonction est idempotente (clé d'unicité de la cible), ne modifie jamais ses lignes, rend `{ source, copied, present, skipped, consistent }` et trace les comptes
(`conversation.telegram.migration`, `violation` si `source ≠ copied + present + skipped` : ne pas poser le marqueur).
`importLinks` (type `code` seulement ; `declined` et `declinedUsers` pour la notice DP-1 ; `chatId` = `telegramUserId` exigé ; `conflicts` : un même compte Telegram revendiqué par plusieurs utilisateurs, dans le lot ou déjà lié à un autre : **chacun** est refusé, comme au runtime ; `overLimit` : au-delà de `maxLinksPerBot`), `importOffsets` (l'offset ne fait que monter ; avant le démarrage de la flotte ; `lastUpdateAt` obligatoire, périmé ou absurde écarté), `importMessageRefs` (90 derniers jours ; `userId` obligatoire, `subject` opaque, sinon écarté).

### Traces (Telegram)

`conversation.connector.poll` (ok lot traité ; info attente avec `code` ; violation `LEASE_LOST` ou jeton de l'opérateur refusé), `conversation.telegram.bot` (`ADDED`, `REMOVED`, refus par code),
`conversation.telegram.update` (violation `HANDLER_FAILED`, `HANDLER_TIMEOUT`), `conversation.link`, `conversation.press` (ok, info avec le refus), `conversation.telegram.migration` (comptes). Registre : `validation/checks.json` (ids `conversation.telegram.*`). Jamais un jeton, un code, une référence, un identifiant de discussion, un pseudo ni un message d'erreur.

### Sécurité Telegram (relecture indépendante demandée)

Points à relire : lecture du jeton (`ConversationSecrets`, propriétaire exact, `SecretRef`, rien dans une trace ni un résultat), bail (conditionnel au propriétaire, offset monotone, saut sous l'offset),
consommation et règles des codes (unique, lié au robot, `linkRedeem`, seconde vérification), périmètre des routes (personne seulement, robot et liaison de l'appelant seulement, `404` identique),
`address` en clair (effacement, purge, classement), reprise (type `code` seulement, comptes), `spacedHttpClient` (client du cadre, pas `throttledFetch` : voir le tableau).

## Notifications : notifieur, boîte, Web Push, e-mail, webhook (C5a)

Le notifieur générique (`notify/`) : une app produit des **notices** (`ConversationNotifier.notify`), le module les écrit dans la boîte `inapp` de chaque destinataire et les livre par les canaux **que la personne a allumés**, selon les règles du cœur. Les services sont **toujours** enregistrés (leurs routes sont le seul opt-in, `routes.notify`) ; sans option `notify` la boîte et les préférences fonctionnent, aucun canal externe n'a de connecteur. Les fichiers sont dans le tableau « Architecture » (`notify/`), les routes sous « Endpoints exposés », les tables sous « Entités ».

- *Notice* : le `Notice` du cœur (`noticeType`, `source`, `category` `security | approval | info`, `priority` `normal | critical`, `title`, `body?`, `url?` chemin relatif, `dedupKey?`, `data?`). `ConversationNotifier.notify(notice, userIds)`.
- *Règles (toutes celles du cœur, `util planDelivery`)* : heures calmes dans le fuseau de la personne (`conv_user_pref`), **`approval` et `security` jamais muets** (test + filet `enforceNeverMuted` + trace `conversation.notify.muted` en violation), `critical` passe avec `criticalBypass`, plafonds par personne et par heure (par groupe : approbations ; info et sécurité), de l'app, plafond absolu ; routage `CONVERSATION_PREFS` s'il répond. Les plafonds sont comptés sur `conv_notice.external_sent` (envois `sent` seulement). **Plafonds et `security`** : le cœur plafonne `security` avec `info` (30 / heure par personne, 1000 / heure pour l'app) ; le notifieur (`enforceNeverMuted`) transforme ce `CAPPED` en envoi tant que le total des envois externes de la personne dans l'heure (toutes catégories, cette notice comprise) reste ≤ `criticalPerHour` (60, la règle même du cœur pour une notice `critical`), avec la trace `conversation.notify.cap-overridden` ; au-delà, elle reste plafonnée. `approval` garde son plafond par groupe (le sien : les notices ordinaires ne l'épuisent pas ; défendable, un flot d'approbations est ce que le plafond vise). Les entrées de boîte créées dans la dernière heure ne sont **jamais élaguées** (`maxNoticesPerUser`) : les plafonds les comptent.
- *Livraison* : clé `n:<32 hex du SHA-256 de dedupKey, sinon de l'id de l'entrée>` (+ `:s:<id d'abonnement>` pour Web Push : un envoi par navigateur) ; la réservation `conv_delivery` fait qu'une même `dedupKey` n'est livrée qu'une fois par canal, même avec deux processus ; une ligne de livraison porte le `user_id`.
- *Canaux* : l'interrupteur est `conv_user_channel` (`webpush`, `email`, `webhook` ; pas de ligne = éteint) ; « prêt » : un navigateur abonné ; une adresse **vérifiée** (cible, sinon `ConversationDirectory.verifiedEmailOf`) ; une cible webhook.
- *Web Push* : paire VAPID **par référence** (usage `webpush.vapid`), réutilisée telle quelle pour que les abonnements existants restent valides. Deux formes (C5b) : statique (`notify.webpush.publicKey` + `secretRef` + `secretOwnerUserId`) ou **source de clés** (`notify.webpush.keys` : une classe `ConversationVapidKeySource` de l'app, construite dans la portée du module, `current()` → `{ publicKey, secretRef, secretOwnerUserId? } | null`, jeton `CONVERSATION_VAPID_KEYS`) pour une app qui garde sa paire dans son propre magasin et la crée au premier usage (AgentHub : `AgentHubVapidKeys`). La même source sert la clé publique (`GET /me/webpush`, `ConversationWebPush.publicKey()`, asynchrone) et la signature (`NotifySecretReader.vapid`) : jamais une autre paire que celle des abonnements ; sans paire (`null`, ou une source qui échoue) le canal est indisponible (`available: false`, `409 CHANNEL_UNAVAILABLE`). L'une des deux formes est exigée (sinon le démarrage échoue) ; `SUBSCRIPTION_GONE` retire l'abonnement ; plusieurs abonnements refusés à la fois = `key-suspect` (rien n'est touché).
- *E-mail* : port `CONVERSATION_NOTIFY_EMAIL_SENDER` ; sans option `notify.email.sender`, **`EmailService` de `common` est injecté directement** (le module exige `common`), jamais un transporteur à soi.
- *Webhook* : deux instances du connecteur, `user` (https, adresses publiques) et `admin` (`allowPrivate`) ; une cible webhook **non vérifiée** n'est pas un canal prêt (`NOT_LINKED`) ; la clé de signature d'une personne est lue par référence pour **cette** livraison (`ContextWebhookSecrets`, usage `webhook.signingKey`, propriétaire = la personne, jamais `null`), jamais cherchée par adresse (deux personnes peuvent donner la même URL). **Secrets (règle unique)** : les deux usages (`webpush.vapid`, `webhook.signingKey`, membres de `CONVERSATION_SECRET_KINDS`) passent par `ConversationSecrets` : un usage ou un propriétaire que le magasin ne reconnaît pas est un `ConversationSecretError('NOT_FOUND')` (l'adaptateur le lève : pour une clé de webhook c'est « aucune clé », `NO_SECRET`, refus permanent) ; un échec **brut** du magasin ou une valeur vide est `SECRET_UNREADABLE` (relancé : `SECRET_STORE_FAILED`, transitoire, jamais pris pour une clé absente) ; chaque refus est tracé `conversation.secret.refused`. **Pour l'app (AgentHub, C5b, fait)** : son adaptateur de secrets mappe l'usage `webhook.signingKey` (`ac_secret` `webhook_secret`, propriétaire exact : le `user_id` de la personne) ; sans ce mappage, aucune notice webhook ne serait signée (`NO_SECRET`).
- *Reprise* : `ConversationNotifyMigration.importWebPushSubscriptions(rows)` (clé `endpoint`, jamais écrasée), `importUserPrefs(rows)` (une ligne par personne, la plus récente `updatedAt` gagne dans le lot, conflits comptés ; une personne qui a déjà une ligne la garde), `importChannelTargets(rows)` (e-mail vérifié seulement ; webhook avec la **référence** de sa clé). Comptes `source = copied + present + skipped`, trace `conversation.notify.migration`. **La paire VAPID ne se copie pas** : `notify.webpush.secretRef` pointe sur celle d'AgentHub.
- *Options* (`notify`) : `appName`, `baseUrl`, `webpush { keys? | (publicKey, secretRef, secretOwnerUserId?), contact, pushHosts?, ttlSeconds?, allowLocalDevOrigin? }`, `email { messageIdDomain, fallbackSubject, subjectPrefix?, instance?, sender? }`, `webhook { enabled }`, `quota { userPerHour (30), appPerHour (1000), criticalPerHour (60) }`, `noticeRetentionDays` (90), `maxNoticesPerUser` (200), `maxSubscriptionsPerUser` (10), `translations(lang)`. Une valeur hors bornes retombe sur le défaut. `routes.notify` : `true` ou `{ humanSession? }`.
- *Traces* : `conversation.notify.{plan,delivery,refused,muted,cap-overridden,webpush,prefs,inbox,migration,purge}` ; les lectures de secrets sont celles de `conversation.secret.refused` (usages `webpush.vapid`, `webhook.signingKey`) ; jamais une adresse, un point d'accès, une clé ni les mots de la notice. Registre : `validation/checks.json` (ids `conversation.notify.*`).
- *Lien d'une notice* : le cœur refuse un lien absolu ou avec requête ; le module refuse en plus (`INVALID_INPUT` `notice`, avant toute écriture) un chemin qui **se normalise** en lien protocole-relatif (`/.//hôte`, `/%2e//hôte`, `/a/..//hôte` : une redirection ouverte depuis un clic sur la notification). Le même refus est répété côté front (`noticeHref`, `clickTargetOf` du service worker) et dans le connecteur Web Push (`safeClickUrl`, y compris pour une URL absolue de la même origine dont le chemin commence par `//`).
- *Limites connues (relecture indépendante, niveau INFO)* : (1) un administrateur qui éteint un canal (`conv_user_channel.admin_disabled`) pendant qu'une requête `PUT /prefs` de la personne est en cours peut voir cette requête rejouer ses interrupteurs : l'interrupteur « allumer » est conditionnel en SQL (jamais défait), mais les préférences du même corps, déjà enregistrées, le restent ; (2) une notice qui **nomme une personne effacée** (ses mots sont ceux de l'app) reste dans la boîte des autres destinataires jusqu'à la purge par âge (`noticeRetentionDays`, 90 jours) : l'effacement du compte ne réécrit pas les boîtes des autres ; (3) une rafale de notices dépasse `maxNoticesPerUser` pendant une heure (jamais d'élagage de la dernière heure) ; (4) un navigateur qui change de compte après avoir perdu ses clés (réabonnement : nouveau point d'accès en pratique) n'est pas concerné ; un point d'accès repris avec d'autres clés est refusé.
- *Sécurité* : relecture indépendante de C5a faite ; points à relire : lecture des secrets par référence (propriétaire exact, aucun contenu dans une trace), déplacement d'un abonnement entre comptes (clés présentées), plafonds et `security` (`enforceNeverMuted`), liens de notice (redirection ouverte), cible webhook (https public pour une personne), effacement des quatre tables.

## Effacement et rétention des tables du noyau

> **Ce qui était le bloquant de C3 / C6 est traité.** Le noyau n'offre aucune API d'oubli (`forget`, `util`) : son état est un instantané opaque (`vcc_conversation_snapshot.snapshot`) et le billet entier est
> le `body` de `vcc_ticket` ; le module ne les édite donc jamais, il les **supprime par conversation** (et retire la personne des billets ouverts des conversations partagées).

1. **Enregistrer avant d'ouvrir, et poser les questions par le registre.** L'app ouvre chaque conversation par `ConversationRegistry.open(config, { userIds, retainUntil? })` (ou `register` puis `ConversationHost.open`) : une transaction
   `conv_conversation` + `conv_conversation_account` (insérer ou ignorer), qui **refuse un compte inactif** (effacé, clos, inconnu : une conversation n'est pas rouverte pour un compte effacé, trace `conversation.registry`).
   Elle pose chaque question par **`ConversationRegistry.ask(conversationId, événement ask)`** : les destinataires (ids de participants) sont convertis en comptes par la règle `participants` (`u:<id>` par défaut ; un participant qui
   n'est pas un compte est ignoré) et enregistrés **avant** `ConversationHost.submit`. **Une app qui soumet l'`ask` à l'hôte directement laisse ses destinataires hors de l'index** : la purge le **signale** (voir 6). Un instantané qu'aucun
   enregistrement ne couvre échappe à l'effacement : la purge les **compte** (`unindexed`, trace `conversation.unindexed`, violation tant qu'il en reste) sans jamais les supprimer.
2. **Effacement d'un compte** (`ConversationErasure.eraseAccount`, appelé par `ConversationAccountErasure.onAccountErased`, `sweepAccountData` et, dans la transaction de purge, `purgeAccountRows` ; idempotent, **toujours dans une
   transaction** : celle de l'appelant s'il passe un gestionnaire dedans, la sienne sinon) : pour chaque conversation enregistrée du compte, **une transaction et une seule porte**. La porte est `DELETE FROM conv_conversation WHERE
   conversation_id = … AND NOT EXISTS (un autre compte)`. **Seulement si elle a pris effet** (le compte était seul), on supprime sans autre condition les billets `vcc_ticket` de la conversation, son instantané `vcc_conversation_snapshot` et le lien
   du compte : un compte ajouté entre-temps arrive soit avant la porte (la conversation est gardée), soit après (elle est déjà entièrement supprimée), jamais entre les deux : **une conversation n'est jamais à moitié supprimée**. Un porteur du bail
   d'écriture dont la conversation est supprimée sous lui n'écrit rien (`saveAndRelease` ne trouve plus de ligne) : rien ne ressuscite. Avec un `ticketStore` propre à l'app, les billets sont l'affaire de son magasin (l'instantané et l'index
   partent quand même).
   **Une conversation partagée** avec un autre compte est gardée pour lui (le noyau garde un seul instantané par conversation, non éditable par participant) mais la personne n'y reste pas : (a) elle est **retirée de chaque billet ouvert qui la
   nomme** par l'évènement `revoke { t, ticketId, participantId }` du cœur, soumis par `ConversationHost.submit` en un cycle (le cœur retire le destinataire, l'avertit par `notifyTicket closed`, et annule le billet si c'était le dernier :
   `cancelReason = no_recipient` ; `revoked` dans la trace) ; (b) le **crochet de l'app `participantErasure.onParticipantErased(conversationId, participantId)`** est appelé (un lot de messagerie y masquera les parts de la personne dans l'état
   partagé ; idempotent) ; (c) **seulement alors** le lien du compte part (`shared` dans la trace). Un échec du cœur (bail tenu ailleurs) ou du crochet laisse le lien en place : l'effacement est tracé en échec et la passe suivante (`sweepAccountData`)
   le reprend. Le dernier compte qui part supprime la conversation (aussi quand l'effacement de l'autre compte la voyait encore partagée). Avec les billets du noyau (pas de `ticketStore` propre), les billets ouverts sont lus dans `vcc_ticket` (200 par conversation au plus) ;
   avec un `ticketStore` propre, rien n'est révoqué (le module ne lit pas ces billets) et seul le crochet s'exécute.
   **Jusqu'au dernier lien** : l'effacement relit des pages de 100 liens jusqu'à ce qu'il n'en reste plus, **sans plafond de pages** ; seul un garde-fou contre l'absence de progrès (3 pages de suite sans lien retiré) l'arrête. S'il reste des liens, c'est
   une violation `ERASURE_INCOMPLETE` (`remaining`), un `Logger.warn` (le nombre seulement) et un état `degraded` de `/health`, jamais un arrêt silencieux ; un échec est `ERASURE_FAILED`, avec le même avertissement.
3. **Rétention d'une conversation sans billet** (`ConversationIndexRetention.purgeIdle`, dans la purge quotidienne) : une conversation **enregistrée**, sans aucun billet, sans bail vivant, est supprimée (instantané par instruction conditionnelle sur
   la révision, puis ses lignes d'index) quand une **date ferme** est passée : son `retain_until`, ou le **plafond dur `conversation_maxRetentionDays` (730 par défaut) après son enregistrement, la plus proche des deux, même si la conversation est
   active** (une personne partie ne survit pas indéfiniment dans une conversation que d'autres continuent d'utiliser) ; une conversation éveillée (`wake_at`) n'attend pas : une date ferme passée l'emporte sur le réveil, jamais sur un bail vivant.
   Sans date ferme passée, elle est supprimée quand elle est enregistrée depuis plus de `conversation_idleRetentionDays` (365) **et** que son instantané n'a pas été écrit depuis (et seulement si elle n'est ni éveillée ni sous bail). Une conversation
   enregistrée mais pas encore ouverte (aucun instantané, récente) est gardée. Sans la table de billets du noyau (`ticketStore` de l'app), cette règle est sautée (elle ne peut pas savoir qu'une conversation n'a pas de billet).
4. Les conversations **à billets** gardent la règle des billets clos (`conversation_ticketRetentionDays`) ; leurs lignes d'index partent avec elles, **par une suppression conditionnelle** (`dropIndex` : une transaction, l'index d'abord puis les liens,
   chacun tant qu'aucun instantané n'existe : une conversation rouverte entre la suppression de l'instantané et celle de l'index garde ses lignes).
5. **Billets orphelins** (`purgeOrphanTickets`) : un billet **de tout statut** dont la conversation n'a ni instantané ni ligne d'index (ce qu'une écriture en vol laisse quand elle atterrit après un effacement ou une purge) et dont l'échéance date de plus d'un
   bail de livraison (`conversation_deliveryLeaseSeconds`) ne peut plus être répondu : supprimé. Un billet n'a pas de date de création : son échéance est sa seule horloge, donc un orphelin vit au plus jusqu'à son échéance plus un bail.
6. **Destinataires non enregistrés** (`countUnregisteredRecipients`) : la purge parcourt les billets ouverts (200 par page, 50 pages au plus par passe) et compte les destinataires qui sont des comptes (règle `participants`) sans lien dans
   `conv_conversation_account` pour la conversation du billet : trace `conversation.recipients.unregistered` (ok `count: 0`, violation sinon), `Logger.warn` (le nombre) et état `degraded`. **Les apps doivent poser leurs questions par `ConversationRegistry.ask`** :
   un destinataire non enregistré échappe à l'effacement de son compte.
7. **Alarmes visibles en production.** Les traces de validation n'existent pas en production : chaque alarme (`unindexed > 0`, destinataires non enregistrés, effacement en échec ou incomplet) fait aussi un `Logger.warn` (comptes, jamais d'identifiant) et lève
   `ConversationAlarms`, que `ConversationHealthContributor` rend en `degraded` (route 200) avec les comptes. L'état vit dans la mémoire du processus qui a détecté (le worker de la purge, le processus de l'effacement) : un processus qui n'a rien détecté
   ne rapporte rien ; le journal est ce qui couvre la flotte.

Garde-fous : `testing/erasure.testkit.ts` (SQLite et Postgres) ; `ConversationAccountErasure.spec.ts` échoue si la note de bloquant revient.

## Ports

Chaque port est une **classe fournie par l'app** (Nest injecte ses dépendances), sauf mention.

| Port (jeton) | Contrat | Défaut |
| --- | --- | --- |
| Annuaire (`CONVERSATION_DIRECTORY`), `ConversationDirectory` | `isActive(userId)`, `isAdmin(userId)` ; `localeOf?`, `verifiedEmailOf?` (e-mail vérifié : donnée personnelle, jamais tracée). | **obligatoire** |
| Secrets (`CONVERSATION_SECRET_STORE`), `ConversationSecretStore` | `reveal(ref, ownerUserId \| null, kind)` : lit un secret **par référence**, au moment de l'usage (jeton de bot, clé). L'adaptateur **DOIT** échouer fermé (lever, jamais rendre une valeur) sauf si les trois tiennent : la référence existe ; le **propriétaire est exact** (`null` ne correspond **qu'**à un secret dont le propriétaire EST NULL, c'est-à-dire l'opérateur ; un nombre ne correspond **qu'**à cet utilisateur : `null` n'est jamais un joker, un nombre n'atteint ni un secret d'opérateur ni celui d'un autre) ; `kind` est l'usage pour lequel le secret a été enregistré (`CONVERSATION_SECRET_KINDS` : `telegram.botToken`, `webpush.vapid`, `webhook.signingKey`). **Adaptateur d'AgentHub : `SecretService.decryptFor(id, propriétaire)` (il vérifie le propriétaire, `null` compris), JAMAIS `decrypt`**, qui ouvre n'importe quel secret. Tout adaptateur passe `describeSecretStoreConformance(factory)` (`testing/secretStore.testkit.ts` : le secret d'un autre avec `null`, celui d'un utilisateur avec un autre identifiant, celui d'un opérateur avec un identifiant, un mauvais usage, une référence inconnue, la clé de signature d'un webhook (propriétaire exact, jamais `null`, jamais rendue pour un autre usage), rien de secret dans l'erreur). Une référence ou un propriétaire inconnu : l'adaptateur lève un `ConversationSecretError('NOT_FOUND')` (c'est ce que le notifieur lit comme « aucune clé de webhook », refus permanent) ; toute autre erreur est `SECRET_UNREADABLE`. Le module le lit par `ConversationSecrets` (un usage inconnu est refusé avant d'interroger le magasin), qui ne garde rien (ni cache ni copie) et ne rend qu'un code (`SECRET_STORE_MISSING`, `NOT_FOUND`, `SECRET_UNREADABLE`) : jamais la référence ni la cause. | aucun : toute lecture échoue (`SECRET_STORE_MISSING`) |
| Step-up (`CONVERSATION_STEP_UP`), `ConversationStepUp` | `methods(userId)`, `consume(proofId, purpose, userId, context?)` : vrai **une seule fois** pour une preuve non échue de cette personne émise pour exactement ce `purpose` (`stepUpPurposeOf(conversationId, ticketId)` = `conversation.ticket:<longueur du conversationId>:<conversationId>:<ticketId>`), faux sinon, ne lève jamais pour une mauvaise preuve ; avec `context`, seulement une preuve d'une des méthodes obtenue dans la session qui envoie `context.request` (une implémentation qui ne sait pas la dire refuse). | aucun (`null`) |
| Session humaine (`CONVERSATION_HUMAN_SESSION`), `ConversationHumanSession` (familles `tickets`, `channels` et `notify`, `routes.<famille>.humanSession`, une seule classe) | `userIdOf(request)` : l'identifiant de la personne derrière la requête, ou `null` (voir « Session humaine »). | `StandardHumanSession` (sessions `user` seulement) |
| Journal (`CONVERSATION_LOG`), `ConversationLog` | `trace(check, outcome, fields?)` : `ok` / `violation` / `info`, identifiants et codes seulement. | `VtraceConversationLog` (`vtrace`) |
| Préférences (`CONVERSATION_PREFS`), `ConversationPrefs` | `deliveryPrefsOf(userId)` : heures calmes, contournement `critical`, routage (`DeliveryPrefs` du cœur). Lu par le notifieur (`ConversationNotifyPrefs.deliveryPrefsOf`) : s'il répond, ses heures calmes, son contournement et son routage remplacent ceux de `conv_user_pref` (le fuseau reste celui de la table). | aucun (`null`) |
| Cibles (`CONVERSATION_TARGET_RESOLVER`), `ConversationTargetResolver` | Hors des cinq ports : voir « Points d'extension ». | aucun : pas de cible (`NO_TARGET`) |
| Effacement d'un participant (`CONVERSATION_PARTICIPANT_ERASURE`), `ConversationParticipantErasure` | Hors des cinq ports : `onParticipantErased(conversationId, participantId)`, voir « Effacement et rétention » (option `participantErasure`). | aucun |

## Clés (HKDF)

`ConversationKeyService` lit `CRYPT_DB_MASTER_KEY` **comme `CryptService`** (hexadécimal si la valeur taillée est un hexadécimal de longueur paire, sinon base64 ;
32 octets au moins, sinon le démarrage échoue sans écrire la valeur) et en dérive trois clés distinctes, en **deux temps** : (1) le secret maître est
**salé par le déploiement** (`scopeMaster` : HKDF-SHA256(maître, sel = `CRYPT_DB_DERIVATION_SALT`, `info` = `vx.conversation.deployment.v1`, 32 octets)) ; (2) `deriveKey`
**du cadre** (HKDF-SHA256, `info` = `vcc.connectors.<libellé>`, 32 octets, sans sel propre : le cadre n'en offre pas) sur ce secret salé, avec les libellés que le cadre **exporte** (jamais une chaîne écrite ici) : la clé MAC des boutons
(`hkdfLabelButtonMac('a')` = `buttons.a`), la clé des poignées (`HKDF_LABEL_HANDLES`), la clé des références de canal (`HKDF_LABEL_REFS`). Une clé ne vérifie jamais
pour une autre et aucune ne peut égaler une clé de stockage de `CryptService` (`info` `web3c:db:<espace>`, avec sel). Gardées en mémoire, jamais stockées ni tracées.
**Le sel est OBLIGATOIRE** (décision 2026-11-30) : `CRYPT_DB_DERIVATION_SALT` tel quel (octets UTF-8, comme `CryptService`), **sans repli** sur la constante intégrée
(`STORAGE_SALT_FALLBACK` ; `CryptService` n'en a plus non plus : le sel est exigé dans toutes les apps, `requiredEnv` de `common`). Une valeur absente, vide ou faite d'espaces fait **échouer le démarrage** (`ConversationKeyService`
lève `DERIVATION_SALT_SETUP_ERROR` à la construction : le nom de la variable, `openssl rand -hex 32` ou `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
la ligne `CRYPT_DB_DERIVATION_SALT=<valeur>` à ajouter à `back/.env` (dev : `back/.env.dev` ; bureau : généré tout seul dans `secrets.json`), et l'avertissement que le changer
plus tard invalide les clés déjà émises ; jamais la clé maître ni le sel) et le processus sort en code non nul. Le même contrôle, avant tout démarrage, build ou envoi, est fait par
`scripts/check-required-env.mjs` (déclaré dans le `requiredEnv` du `module.json` de `common`) depuis `run.sh dev` et `deploy-full.sh`. Sans sel propre, deux apps qui partageraient
`CRYPT_DB_MASTER_KEY` auraient les mêmes clés (une même personne liable d'une app à l'autre) : d'où l'obligation. Les specs posent un sel d'essai (`useTestKeyEnv()` de `testing/conversationHarness.ts`).
**Exception héritée** : une install dont la ligne était présente mais **vide** avant l'obligation pose `CRYPT_DB_LEGACY_EMPTY_SALT=true` (opt-in de `common`, voir
son README « Configuration requise ») ; un sel vide donne alors `web3c:db` (`STORAGE_SALT_FALLBACK`) à ces clés, ce qu'elles prenaient pour une valeur vide avant le
2026-11-30, pour que les boutons déjà envoyés et les références déjà stockées restent valides (`CryptService` prend, lui, le sel vide).
Les vecteurs de référence sont figés dans `ConversationKeyService.spec.ts` (**gelés le 2026-11-30, avant tout bouton émis** : master `0f…0f`, sel `salt-a-deployment` ; un libellé,
un sel ou un `info` changé invaliderait tous les boutons et références déjà émis).
**Rotation** : changer `CRYPT_DB_MASTER_KEY` **ou `CRYPT_DB_DERIVATION_SALT`** change les trois (boutons déjà envoyés inactifs, références déjà stockées sans correspondance) ; pour la seule clé des
boutons, ajouter une clé `b` au trousseau (`buttonKeyring`, la première signe, toutes vérifient) avant de retirer `a`.

## Livraison

`ConversationDeliveryHost` est le `DeliveryHost` du `ConnectorRegistry` du cadre (`registry.deliver(request)` ne lève jamais ; le moteur n'émet pas d'action
`deliver` : l'app ou le lot qui notifie bâtit le `DeliverRequest`).

1. **`resolve`** : l'adresse vient de `ConversationTargetResolver` (son `instance`, le bot sur lequel vit la conversation, part au registre dans `DeliveryTarget.instance` ; absent ou `''` : l'instance par défaut du canal) ; une ligne `delivered` pour `(canal, instance, destinataire, clé)` rend ses refs (`duplicate`, ou
   `previous` d'un `edit`) ; sinon **réservation atomique** : INSERT qui perd contre l'index unique, puis un seul `UPDATE … WHERE state = 'reserved' AND reserved_until <= :now`
   qui reprend une réservation dont le bail est échu ; le gagnant est la ligne dont `owner` est le jeton de **cet appel**. Un autre processus tient la réservation :
   `DeliveryInFlightError` (le registre répond un échec transitoire, le cœur relance sous la même clé).
2. **`record`** : réglé **seulement** si cet appel a réservé (le registre rappelle `record` même quand `resolve` a échoué : un appel qui n'a rien réservé ne règle ni ne libère
   rien). `sent` : la ligne devient `delivered` avec les refs (`UPDATE … WHERE id AND owner AND state = 'reserved'`) ; autre résultat : la réservation est supprimée
   (sinon la relance du cœur serait prise pour un doublon et ne partirait jamais) — **sauf un échec incertain** : `transient` de code `TIMEOUT`, `NETWORK`, `BODY_TOO_LARGE`, `CONNECTOR_THREW`,
   `DELIVER_FAILED`, `HTTP_408` ou `HTTP_5xx` (la requête est partie et sa réponse est inconnue : le message a pu arriver). La réservation est alors **gardée jusqu'à l'échéance du bail**
   (trace `KEPT_UNCERTAIN`) : la relance immédiate du cœur reçoit « en cours » (`IN_FLIGHT`), puis reprend la ligne une fois le bail échu ; le message ne part pas deux fois. Les autres
   échecs (permanent, non autorisé, limité en débit, refus avant toute requête) libèrent tout de suite. Une réservation reprise pendant un envoi lent : l'`UPDATE` ne prend pas et la trace
   `conversation.delivery` est une **violation** (`DUPLICATE_SENT`). **Le bail est comparé à l'horloge du processus qui le lit** : les processus doivent garder leurs horloges
   synchronisées (NTP) ; un décalage mange la marge du bail.
3. **Poignées** : après `sent` seulement, une ligne `conv_card_handle` par carte signée et par discussion (mise à jour si elle existe : une carte éditée garde ses boutons).
4. **Références pour les réponses** (`ResolvedDelivery.replyRefs: { subject? }`, C4b) : après `sent` seulement, et seulement pour un compte (`userId`) sur un canal qui a une règle d'appui, chaque message envoyé
   devient une ligne `conv_message_ref` (`ConversationMessageRefs.record` : référence **à clé** de `sentRawId(instance, adresse, envoyé)`, `conversationId`, `subject` opaque) : une réponse entrante
   (`replyToRef`) retrouve la conversation par `lookup`. Un échec est tracé (`conversation.delivery` info `REPLY_REFS_FAILED`), jamais levé (le message est parti). Sans `replyRefs`, rien n'est inscrit.

## Cartes (`ConversationCardResolver`)

`forChannel(canal, instance)` (l'`instance` du connecteur qui a reçu l'appui, `Connector.instance`, sans valeur par défaut) rend le `CardResolver` de `resolvePress` ; la poignée d'une carte est rangée sous l'instance qui l'a **réellement** envoyée (`DeliveryRecord.instance`, sinon celle du résolveur de cibles) : un appui reçu par un autre bot ne la résout pas. Après la signature et l'échéance du bouton (vérifiées par le cadre sans rien lire), la carte n'est
rendue que si l'appui vient de **où elle a été envoyée** : même compte, même discussion, l'un des messages envoyés (références à clé, comparées en temps constant), et une ligne **non échue** (`expires_at > maintenant` : le bouton a sa propre
échéance, mais une ligne que la purge n'a pas encore supprimée n'ouvre pas une carte). Tout
autre cas, et tout canal sans règle, est `undefined` (un étranger n'apprend pas qu'une carte existe). Les conventions d'un canal (noms des faits de l'origine, identifiant brut
d'un message) sont une `PressBindingRule` **enregistrée par le code qui enregistre le connecteur** (`PressBindings.register(canal, règle)`) : aucune n'est écrite ici (Telegram enregistre la sienne, `TELEGRAM_PRESS_RULE`, au démarrage du module). Les cartes de message (`kind: 'part'`) n'ont pas encore d'`action` résolue : lot de la messagerie.

## Rétention (`ConversationTicketMaintenance`)

> Les conversations sans billet et les lignes d'index sont traitées par `ConversationIndexRetention` : voir « Effacement et rétention des tables du noyau ».

Chaque jour, sur un worker, une fois pour la flotte (`CronLockService.runIfDue('conversation.purge', 24 h)`), le kit ne purgeant rien :

- **conversations closes** : tous leurs billets sont clos (pas `open`), sans remise en cours (`dispatch_state` pas `pending`) et d'échéance antérieure à
  `conversation_ticketRetentionDays`. Les candidats sont lus **page par page** (200 par page), **par ordre de `conversation_id` et un curseur**, et une page ne contient que des conversations
  **purgeables maintenant** (`NOT EXISTS` un billet vivant, `NOT EXISTS` un instantané éveillé ou sous bail) : une conversation bloquée n'occupe jamais une page, donc ne fige pas la purge.
  Une passe boucle jusqu'à une page plus courte que la taille de page, et s'arrête après **50 pages** (10 000 conversations ; le reste attend la passe suivante, dans l'ordre) ; l'instantané est supprimé par **une instruction conditionnelle** (même révision, aucune échéance due, aucun bail vivant), et seulement si elle
  a pris effet, ses billets avec lui (conditionnellement aussi). Une conversation sans billet (de message) est retirée par `ConversationIndexRetention` ; les billets clos d'une conversation dont
  l'instantané a disparu le sont, et les lignes d'index d'une conversation purgée partent avec elle.
- livraisons (`delivered`, ou `reserved` au bail échu) et poignées de cartes plus vieilles que `conversation_deliveryRetentionDays`.

**Oubli à la demande (`forget(conversationIds)`, C3b)** : l'app a supprimé ce dont parlaient des conversations de billets (AgentHub : un projet) ; pour chacune, **quel que soit l'âge**, les billets clos, l'instantané inactif (même instruction conditionnelle que la purge), les poignées de cartes et l'index partent ; une conversation qui a encore quelque chose de vivant (billet ouvert, remise d'issue en cours, instantané éveillé ou sous bail) est gardée **entière** et comptée `open` : l'app annule ses billets puis rappelle. Ids inconnus ignorés (idempotent). Rend `{ forgotten, tickets, open }`, trace `conversation.forget` (comptes).
- tables de liaison (`ConversationLinkMaintenance.purge(now)`, appelée après les poignées, même horloge) : références de messages envoyés de plus de 90 jours et codes de liaison échus. Sans ce fournisseur (maintenance bâtie à la main) : `messageRefs` et `linkCodes` valent 0.

Trace `conversation.purge` (comptes : `conversations`, `tickets`, `deliveries`, `handles`, `messageRefs`, `expiredLinks` (le `linkCodes` du résultat : un champ dont le nom finit par « code » serait masqué), `idle`, `orphanTickets`, `unindexed`, `unregisteredRecipients`), `conversation.unindexed` et `conversation.recipients.unregistered` (ok `count: 0`, violation sinon, avec un `Logger.warn` et un état `degraded` de `/health`). Avec `ticketStore`, les billets ne sont pas touchés.

## Cœur vendu (`core/`) et règles du gabarit

```bash
# Re-vendre une archive (une seule commande, générique : tout dossier de l'archive est repris) :
node scripts/vendor-core.mjs --from /chemin/dist/vx-conversation-core-<version>-wasm.tgz    # --all | --only <préfixes> | --skip <préfixes>
node scripts/vendor-core.mjs --check                                                         # CI : copie fidèle
```

`vendor-core.mjs` vérifie le sha256 de l'archive contre le `SHA256SUMS` voisin, vérifie l'archive dépaquetée contre son `MANIFEST.json` (format 2 seulement ; aucun fichier
modifié, absent ou en trop ; `coreApi` et `schemaVersion` égaux à `types/index.d.ts`), copie **sans rien transformer** et écrit le `SHA256SUMS` de la copie. Par défaut il saute ce que
seul un navigateur lit (`web/`, les builds ESM, le kit React : `BACK_SKIP`). Les connecteurs de canal (`telegram`, `webpush`, `email`, `agent`, `webhook` : `connectors/<canal>/cjs`) sont vendus avec le reste ; le module n'**enregistre** que `telegram` (le lot qui branche un autre canal l'enregistre). `--check` vérifie que chaque fichier est celui du manifeste.

Règles génériques du gabarit pour **tout** `modules_shared/<module>/core/` (DC-12 ; elles remplacent la liste par module) :

| Où | Règle |
| --- | --- |
| `template/back/tsconfig*.json` | `exclude` de `**/modules_shared/*/core/**/*.js` : les types sont lus dans les `.d.ts`, le `.js` n'est ni compilé ni émis. |
| `template/back/jest.config.js` | `transformIgnorePatterns` : `/(nest\|react\|modules_shared)/[^/]+/core/.+\.js$` (chemin réel ou lié). |
| `template/scripts/copy-vendored-cores.mjs` (`postbuild` de `package.base.json`) | copie dans `dist/modules_shared/<module>/…` chaque dossier qui porte un `SHA256SUMS` sous `core/` (`core/`, ou `core/vendor/`) ; ne suit aucun lien symbolique vers un dossier (`lstat` : un cycle ne plante pas le build), un lien vers un fichier est déréférencé. Une app qui a son propre `postbuild` dans `package.local.json` garde le sien. |
| `template/scripts/check-theme-colors.mjs` (`theme:check`) | saute un dossier portant un `SHA256SUMS` **seulement** sous `modules_shared/<module>/core/` ou `.libs/<lib>/(nest\|react)/<module>/core/` (un marqueur ailleurs, `front/src` compris, est ignoré) et **affiche chaque dossier sauté** (`--json` : `skipped`). |
| `tools/license-headers.mjs`, glob d'entités de `database` | sautaient déjà un dossier à `SHA256SUMS` / `core/`. |

## Configuration (`conversation_*`)

| Clé | Défaut | Rôle |
| --- | --- | --- |
| `conversation_ticketRetentionDays` | 90 | Âge au-delà duquel un billet clos (et sa conversation close) est supprimé. |
| `conversation_idleRetentionDays` | 365 | Inactivité (aucune écriture de l'instantané) au-delà de laquelle une conversation **enregistrée sans billet** est supprimée avec ses liens de compte ; une date ferme `retain_until` donnée à l'enregistrement l'emporte. |
| `conversation_maxRetentionDays` | 730 | **Plafond dur** : une conversation enregistrée sans billet est supprimée cette durée après son enregistrement (ou à son `retain_until`, la plus proche des deux), même active, même éveillée (jamais sous un bail vivant). |
| `conversation_deliveryRetentionDays` | 30 | Âge au-delà duquel une livraison et une poignée expirée sont supprimées. |
| `conversation_deliveryLeaseSeconds` | 180 (minimum **120**, maximum 3600) | Durée du droit d'envoyer une livraison avant reprise par un autre processus ; aussi l'attente avant la relance d'un envoi au résultat incertain. |

**Pourquoi 120 s au moins** : le bail doit dépasser l'envoi le plus long d'un connecteur, sinon un second processus reprend la réservation pendant que le premier envoie encore (doublon). Pire cas d'un
plan sur le connecteur Telegram livré (`vx-conversation-core` 0.1.0) : au plus 3 morceaux de texte (`MAX_CHUNKS`), chacun un `sendMessage` borné par l'échéance dure de 15 s d'un appel de la Bot API, soit 45 s ;
puis une pièce jointe, un téléversement borné par `UPLOAD_TIMEOUT_MS` = 60 s : 105 s. Tout autre connecteur passe par le client HTTP gardé du cadre (échéance dure de 10 s par requête). 120 s ajoutent 15 s
pour les allers-retours de base de données. **Non couvert** (relever le bail) : un plan à **plusieurs** pièces jointes volumineuses (un téléversement de 60 s chacune, plus les lectures du `FilePort`, que le connecteur ne
borne pas). **Hypothèse** : les horloges des processus sont synchronisées (NTP). Le minimum est tenu par `conversationConfigSchema` et `ConversationConfig` (une valeur sous 120 retombe sur 180).

Libellés dans `locales/conversation.{fr,en}.json` (`conversation_<clé>` et `_description`).

## Points d'extension

- **`handlers`** : une classe (`HostHandlers` du kit : `checkAnswer`, `consumeProof`, `applyAnswer`, `dispatchOutcome`, `notifyTicket`, `resolved`, `reopened`…). Nest la construit
  comme un fournisseur ; le kit reçoit des **relais** qui la résolvent au premier appel (`lazyHandlers`), ce qui lui permet d'injecter `ConversationHost` sans cycle. Une
  méthode que la classe ne définit pas reste absente : le chemin « aucun gestionnaire » du kit (`conversation.unhandled`) est le choix de l'app. **Seules les méthodes du prototype sont visibles
  avant que l'instance existe** : un gestionnaire écrit en **champ de classe** (`checkAnswer = async () => …`, une flèche : propriété de chaque instance) doit être nommé dans l'option
  **`handlerFields`** pour être relayé ; un champ non nommé lève au premier appel d'un gestionnaire (« instance property… add it to the "handlerFields" option »), jamais un silencieux « aucun gestionnaire ».
- **`targets`** : `ConversationTargetResolver.resolve(request)` rend l'adresse d'une livraison (`target`, `conversationId`, `cards`, `buttonsExpireAt`, `instance` (l'instance de connecteur ; absente ou `''` = l'instance par défaut du canal), `userId`,
  `account`) ; le cœur ne nomme qu'un participant et une clé. Fourni par le lot qui possède les adresses.
- **`ConversationConnectors.register(connector, options?)`** : ajoute un connecteur sous `(canal, instance)` (une erreur d'installation lève : la même paire deux fois, un expérimental non autorisé, un second défaut pour le canal, plus d'instances que `maxInstancesPerChannel`). Enregistrer l'instance de l'opérateur **d'abord**, avec `{ default: true }`, quand le canal en tiendra plusieurs (bots personnels) : ensuite seule une instance par défaut explicite et vivante sert une livraison dont la cible n'en nomme aucune (`INSTANCE_REQUIRED` sinon). `unregister(canal, instance)` retire une instance (le défaut n'est jamais promu).
  `ConversationConnectors.codec` est le codec de boutons du module (`resolvePress`).
- **`PressBindings.register(canal, règle)`** : conventions d'un canal pour les appuis.
- **`ticketStore`** : un `TicketStore` propre à l'app (incompatible avec `routes.tickets`).
- **`ConversationRegistry`** (exporté) : `register` / `open` / `ask` : enregistrer une conversation et ses comptes **avant** de l'ouvrir et de poser une question (rend les tables du noyau effaçables ; **les apps posent leurs questions par `ask`**, pas par `submit`). `ConversationErasure` (exporté) : `eraseAccount(userId, manager?)`.
- **`participants`** : `{ idOf(userId), userOf(participantId) }` (défaut `u:<id>`, `conversationParticipantId` / `conversationUserOfParticipant`) : LA règle qui nomme un compte dans le cœur et en revient ; les routes `tickets` (qui est destinataire), les liaisons Telegram (`PendingLink.participantId`, `ConversationTelegramTargets.addressOfParticipant`), l'effacement (le participant à révoquer) et `ConversationRegistry.ask` (les comptes d'une question) l'utilisent, l'app construit les destinataires de ses conversations avec `idOf`. `userOf` doit défaire `idOf` (vérifié au démarrage).
- **`participantErasure`** : une classe `ConversationParticipantErasure` : `onParticipantErased(conversationId, participantId)`, appelée pour chaque conversation **partagée** que la personne quitte, avant le retrait de son lien (voir « Effacement et rétention »).
- **`routes.tickets`** : `humanSession` (la règle),
  `surfaces` (défaut `web`, `quest`), `freshProofMethods` (défaut `wallet`, `totp`). L'app y branche : ses gestionnaires `checkAnswer` / `applyAnswer` / `dispatchOutcome` (règles de réponse, preuve récente), `consumeProof`
  facultatif (défaut : `ConversationAnswerProofs.consume`), le port `stepUp`.
- **`routes.channels`** : `humanSession` (la même règle que `routes.tickets.humanSession` quand les deux sont actives). Les routes lisent les services de « Telegram » (`ChannelProviders`, `TelegramChannelProvider`, `ConversationLinkService`).
- **`routes.notify`** : `humanSession` (la même règle que les autres familles). Les routes lisent les services de « Notifications » (`ConversationNotifyPrefsView`, `ConversationWebPush`, `ConversationNoticeInbox`).
- **`notify`** : `appName`, `baseUrl`, `webpush`, `email` (dont `sender`), `webhook`, `quota`, `noticeRetentionDays`, `maxNoticesPerUser`, `maxSubscriptionsPerUser`, `translations` (voir « Notifications »). Exportés pour le code de l'app : `ConversationNotifier` (produire une notice), `ConversationNotifyPrefs`, `ConversationWebPush`, `ConversationNotifyTargets` (e-mail vérifié, webhook), `ConversationNoticeInbox`, `ConversationNotifyChannels`, `ConversationNotifyMigration`, `NotifyConnectors`.
- **`telegram`** : `bots`, `files`, `http`, `leaseSeconds`, `maxPersonalBots`, `linkCodeTtlSeconds`, `maxLinksPerBot`, `startRepliesPerBotPerHour` (voir « Telegram »). Les services Telegram sont **toujours** enregistrés (leurs routes sont le seul opt-in).
- **`ConversationKitModule`** : `ConversationHost`, `TickScheduler`, `ConversationStore` sont exportés par le module (global).

## Traces et validation

`conversation.core.loaded` (ok avec `version`, violation avec `code`), `conversation.delivery` (ok envoyé, info sauté avec `code` dont `KEPT_UNCERTAIN`, violation `DUPLICATE_SENT`),
`conversation.poisoned` et `conversation.unhandled` (violations relayées du kit), `conversation.kit`, `conversation.log`, `conversation.connector`,
`conversation.secret.refused` (**`info`** : un refus est attendu ; portée, usage, code), `conversation.purge`, `conversation.unindexed`, `conversation.registry` (info, `ACCOUNT_INACTIVE`),
`conversation.forget` (comptes ; info si `open`), `conversation.user-channel` (ok, info `ADMIN_DISABLED`), `conversation.user-channel.import` (comptes ; violation si incohérents), `conversation.erasure` (ok avec les comptes, `revoked` compris ; violation `ERASURE_FAILED` ou `ERASURE_INCOMPLETE` avec `remaining`), `conversation.recipients.unregistered` (ok `count: 0` / violation), `conversation.ticket.answer` (ok / info avec le code du refus / violation `INTERNAL` ; `conversationId` et `ticketId`), `conversation.ticket.stepup` (`required`, `consumed`, `refused` avec son code dont `WRONG_TICKET` et `CLAIM_EXPIRED` ; jamais la preuve), celles de Telegram (« Traces (Telegram) ») et celles des notifications (`conversation.notify.*`, voir « Notifications »). Aucun contenu, jeton, adresse ni identifiant personnel : des identifiants de corrélation (conversation, clé de livraison :
empreintes par `vtrace`), des codes, des comptes. Registre : `validation/checks.json` (`validation/checks.spec.ts` : chaque trace émise est déclarée, chaque champ passe l'assainisseur).

## Sécurité (relecture indépendante demandée)

Relecture indépendante faite le 2026-11-30 (correctifs de ce lot : purge paginée, contrat du port de secrets et son banc de conformité, sel de déploiement des clés, bail de livraison et échec incertain, échéance des poignées, `theme:check` ciblé).
Points à relire : la **dérivation des clés** (libellés exportés, sel de déploiement, séparation d'avec `CryptService`), le **port de secrets** (échec fermé, rien gardé, rien dans une
erreur ou une trace), les **écritures conditionnelles** (réservation d'une livraison, bail repris, `record` réglé seulement par le détenteur ; billets du kit), la **purge**
(instruction conditionnelle sur la révision, billets supprimés seulement après l'instantané), `ConversationCardResolver` (compte, discussion, message ; références à clé), et pour C3a : l'**effacement** (une
conversation partagée gardée, instruction qui revérifie « aucun autre compte »), la **règle de session humaine** (échec fermé, `local-trust` refusé par défaut), le chemin de la **preuve récente** (une seule dépense, par le gagnant,
pour cette personne et cette requête), et l'accès aux billets (le même 404 pour un étranger, un compte non enregistré, un non-destinataire).

Second tour (2026-11-30, correctifs de C3a) : **poignée de billet** (la clé du kit est `(conversation_id, id)` : routes, finalité du step-up, évènements en direct et front portent les deux parties), **effacement atomique** (une transaction et une porte par conversation, plus de conversation à moitié supprimée), **personne retirée des conversations partagées** (`revoke`, crochet `participantErasure`, plafond dur `conversation_maxRetentionDays`), effacement **jusqu'au dernier lien** (`ERASURE_INCOMPLETE`), billets orphelins de tout statut, `dropIndex` conditionnel, alarmes visibles en production (`Logger.warn`, santé `degraded`), `ConversationRegistry.ask` et le contrôle des destinataires non enregistrés, attente du step-up bornée par la réservation du cœur, listes et lectures qui refusent un compte désactivé.

## Tests

Depuis le back d'une app qui lie le module (Jest, `--maxWorkers=2`) : `npx jest src/modules_shared/conversation`. Sans app : le banc `testing/` ouvre SQLite en mémoire, ou un schéma d'un Postgres
**jetable** nommé par `CONVERSATION_TEST_PG_URL` (`postgres://user@127.0.0.1:port/db`, un schéma par test, supprimé à la fin ; ignoré sinon). `node --test scripts/vendor-core.test.mjs`.
`testing/erasure.testkit.ts` (registre, `ask`, effacement atomique et complet, conversations partagées, plafond dur, orphelins, alarmes, rétention de l'index) et `testing/ticketRoutes.testkit.ts` (la famille `tickets` de bout en bout par HTTP, noyau et WASM réels : poignées, preuve liée à la clé complète, effacement d'une personne d'un billet partagé) tournent sur SQLite **et** Postgres
(`host/ConversationErasure.{sqlite,postgres}.spec.ts`, `tickets/ConversationTickets.{sqlite,postgres}.spec.ts`).
`testing/userChannels.testkit.ts` (`conv_user_channel`, C3b) et `maintenance.testkit.ts` (dont `forget`) sur SQLite **et** Postgres (`host/ConversationUserChannels.*.spec.ts`, `host/ConversationTicketMaintenance.*.spec.ts`).
`testing/links.testkit.ts` (liaisons, codes, annuaire, effacement, règle `participants`), `testing/fleet.testkit.ts` (flotte, bail, offset, gestionnaires, routes `channels`) et `testing/migration.testkit.ts` (reprise) sur le banc `testing/telegramRig.testkit.ts` (faux Bot API, noyau WASM réel) tournent sur SQLite **et** Postgres (`links/ConversationLinkService.*.spec.ts`, `telegram/TelegramFleet.*.spec.ts`, `telegram/ConversationTelegramMigration.*.spec.ts`).
`notify/testing/*.testkit.ts` (`notifyServices`, `notifier`, `notifyRoutes`, sur le banc `notifyRig`, noyau WASM réel) sur SQLite **et** Postgres (`notify/ConversationNotifyServices.*.spec.ts`, `notify/ConversationNotifier.*.spec.ts`, `notify/ConversationNotifyRoutes.*.spec.ts`), avec `notify/NotifyConnectors.spec.ts`, `notify/notifyPlanner.spec.ts`, `notify/notifyOptions.spec.ts`, `notify/notify.principal.spec.ts`, `notify/notifyEntities.spec.ts`. `ConversationModule.spec.ts` démarre le module avec `routes.notify` seul (notifieur, boîte, contrôleur et règle de session humaine câblés).
Le testkit du kit (`describeTicketStoreConformance`, courses sur deux connexions, deux moteurs réels) rejoue sur les tables du module (`TicketStore.{sqlite,postgres}.spec.ts`).
