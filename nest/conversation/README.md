# Conversation module (back)

> Plan d'intégration : `docs/conversation/integration-coeur-conversation.md` du projet AgentHub (phase P6, version 2), lot C1.
> Côté front : `react/conversation/README.md`. Licence MIT. **Dernière vérification contre les sources : 2026-11-30**
> (`nest/conversation/` ; cœur vendu `vx-conversation-core` `0.1.0+a8b4308`, archive `dist/vx-conversation-core-0.1.0-wasm.tgz`).

## Rôle

L'hôte Nest du **cœur de conversation partagé** (`vx-conversation-core`, VCC) : le cœur WASM chargé une fois au démarrage, le kit serveur compilé
(`@vx/conversation-nest` : instantanés, bail, `Tick`, exécuteur d'actions, billets), le cadre des connecteurs de canal (registre, boutons signés,
masquage), la réservation des livraisons, les poignées de cartes et la rétention. Le module **ne décide rien** : toute règle (qui peut répondre, ce
qui s'affiche, quand relancer) vient du cœur ; il écrit ce que le cœur demande, de façon conditionnelle et idempotente.

Il remplace `interaction` pour les apps qui migrent (une app lie l'un ou l'autre ; `interaction` est **gelé** : correctifs de sécurité seulement).
Rien n'y change pour les apps qui le lient encore. Ce lot (C1) livre le socle sans route HTTP : les familles de routes `/me` (billets, canaux,
préférences) arrivent avec les lots qui en ont besoin, chacune derrière une option.

## Architecture

| Fichier | Rôle |
| --- | --- |
| `core/` | La release vendue, **identique octet pour octet** (`facade/cjs`, `node/` WASM, `types/`, `kits/nest`, `connectors/core/cjs`, `schema/`, `VERSION`, `MANIFEST.json`, `SHA256SUMS`). Jamais modifiée à la main. |
| `scripts/vendor-core.mjs` | Vend une archive dans `core/` (voir « Cœur vendu »). Test : `scripts/vendor-core.test.mjs`. |
| `plugin.ts` | Fabrique `module: (options) => ConversationModule.forRoot(requirePluginOptions('conversation', options, ['directory']))`, type `ConversationPluginOptions`. |
| `ConversationModule.ts` | `ConversationModule.forRoot(options)` : module **global** (un seul appel, à la racine) ; `conversationProviders(options)`, `conversationKitModule(options)` (le `ConversationKitModule.forRootAsync` du kit, configuré depuis les fournisseurs du module). Ne fait **pas** `ScheduleModule.forRoot()` (l'app l'a : le sondeur du kit y inscrit son intervalle). |
| `conversationOptions.ts` | `ConversationModuleOptions` (`directory` obligatoire, `imports`, `ports`, `handlers`, `handlerFields`, `targets`, `ticketStore`, `background`) et `resolveConversationOptions`. |
| `ports.ts` | Les ports (annuaire, secrets, step-up, journal, préférences), le point d'extension `ConversationTargetResolver`, les jetons d'injection, `stepUpPurposeOf`, `ConversationSecretError`. |
| `conversationConfigSchema.ts`, `ConversationConfig.ts` | Schéma de configuration (`conversation_*`) et lecteur typé (valeur hors bornes = défaut). |
| `conversationEntities.ts`, `entities/` | Les tables : `ConvDeliveryEntity`, `ConvCardHandleEntity`, et `vccEntities.ts` qui **ré-exporte à dessein** les entités du kit vendu. |
| `host/loadConversationCore.ts` | Charge le WASM (`initFromDirectory`) et vérifie `CORE_API` ; échec = refus de démarrer (`ConversationCoreLoadError`). |
| `host/ConversationKeyService.ts` | Les trois clés dérivées par HKDF de `CRYPT_DB_MASTER_KEY` **salée par `CRYPT_DB_DERIVATION_SALT`** (boutons, poignées, références). |
| `host/ConversationDeliveryHost.ts` | Le `DeliveryHost` du cadre : réservation atomique, refs envoyées après `sent`, poignées de cartes. |
| `host/ConversationCardResolver.ts`, `host/pressBindings.ts` | `handle → carte` pour `resolvePress`, liée au compte, à la discussion et au message d'envoi ; règles par canal. |
| `host/ConversationConnectors.ts` | Le `ConnectorRegistry` du cadre branché sur l'hôte de livraison, le codec de boutons et le journal ; `register(connector, { default? })`, `unregister(canal, instance)`. |
| `host/ConversationSecrets.ts` | Lecture d'un secret par référence, pour un propriétaire exact et un usage (`kind`), échec fermé. |
| `host/ConversationTicketMaintenance.ts` | Purge quotidienne (billets clos, instantanés de conversations closes, livraisons, poignées). |
| `host/ConversationAccountErasure.ts` | Participant à l'effacement et à la purge de compte (`user_id` des tables `conv_*`). |
| `host/ConversationHealthContributor.ts` | `checks.conversation = { status, core, coreApi, schema }` de `GET /api/v1/health` : s'enregistre dans le `HealthContributorRegistry` de `common` à `onModuleInit` (aucun fournisseur de `HEALTH_CONTRIBUTORS` en conflit avec `infra`). |
| `host/lazyHandlers.ts` | Les gestionnaires de l'app, passés au kit sans être instanciés (voir « Points d'extension »). |
| `host/conversationTrace.ts` | Journal par défaut (`vtrace`) et relais des enregistrements du cœur, du kit et du cadre en traces de validation. |
| `testing/` | Banc d'essai des specs (base réelle SQLite / Postgres, faux connecteur) ; hors du build. `testing/secretStore.testkit.ts` : `describeSecretStoreConformance(factory)`, **à passer par l'adaptateur de secrets de chaque app**. |
| `ddl/` | DDL de référence (`conversation.sqlite.sql`, `conversation.postgres.sql`) pour les apps en schéma `migrations` / `manual`, comparé aux entités par `ddl.spec.ts`. |
| `locales/`, `validation/checks.json` | Libellés `conversation_*` (fr, en) et situations à observer. |

## Dépendances

- Modules : `common` (`module.json` : `requires: ["common"]`). Aucun import de `user`, `commerce` ni `infra` : tout passe par les ports et les points
  d'extension de `common/types/ExtensionPoints.ts` (`@AccountErasureParticipant()`, `@AccountPurgeParticipant()`).
- npm : **aucune dépendance propre** (`package.fragment.json` absent). Le kit vendu a des pairs que le socle des apps fournit déjà (`@nestjs/common`,
  `@nestjs/core`, `@nestjs/typeorm`, `@nestjs/schedule`, `typeorm`, `reflect-metadata`, `rxjs`) ; les specs du testkit du kit utilisent `@jest/globals`.
- Node `^24.22.1 || >=26.12.1` (déjà exigé par le socle ; NestJS 12 est ESM seul, chargé par `require(esm)`).
- Base : **Postgres et SQLite** (`databases: ["postgres", "sqlite"]`). Types portables seulement (`varchar`, `text`, `integer`, `bigint` ; instants en
  millisecondes d'époque), aucune SQL d'un seul moteur : insertion « ou ignorer » et `UPDATE … WHERE` conditionnels par le `QueryBuilder`.

## Intégration dans une app

1. `node scripts/add-module.mjs conversation` (back et front) ; l'app doit déjà avoir `ScheduleModule.forRoot()` et `CRYPT_DB_MASTER_KEY`, et régler `CRYPT_DB_DERIVATION_SALT` **propre à son déploiement** (voir « Clés »).
2. Options dans `back/src/config/pluginOptions.ts` :

```ts
conversation: {
  directory: MyConversationDirectory,                 // obligatoire : actif, admin, langue, e-mail vérifié
  ports: { secretStore: MySecretStore, stepUp: MyStepUp, log: MyLog /* défaut : vtrace */, prefs: MyPrefs },
  handlers: MyGateHandlers,                            // checkAnswer, consumeProof, applyAnswer, dispatchOutcome, notifyTicket, resolved…
  targets: MyTargetResolver,                           // l'adresse d'une livraison (voir « Points d'extension »)
  imports: [UserModule],                               // ce dont ces classes dépendent
}
```

3. **Lier le module = vouloir ses tables** : le glob `entities/` de `database` lit `conversationEntities` par `entities/*.ts` (jamais le dossier `core/`), donc
   `DB_SCHEMA_MODE=sync` crée `vcc_conversation_snapshot`, `vcc_ticket`, `conv_delivery`, `conv_card_handle` ; une app en `migrations` prend `ddl/`.
   Toutes sont **nouvelles** : aucune table existante n'est touchée. Une app qui garde ses propres tables de billets passe `ticketStore` (un `TicketStore`
   qui passe `describeTicketStoreConformance` du kit) : le module n'enregistre alors pas `vcc_ticket` pour ses dépôts et la purge ne touche pas aux billets.
4. Le gabarit fait le reste : `tsc` et Jest ignorent le `.js` de `core/` (règle générique `modules_shared/*/core`), le `postbuild` du gabarit copie `core/` dans
   `dist/` (voir « Cœur vendu »).

## Endpoints exposés (exhaustif)

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| — | **aucun** | — | Ce lot n'expose aucune route. Les routes génériques `/api/v1/conversation/me/...` arrivent par famille opt-in (billets, canaux, préférences) avec les lots qui en ont besoin. |

## Entités

Quatre tables, toutes nouvelles. Instants en `bigint` millisecondes (transformeur `epochMillis` du kit, lu en nombre sur Postgres).

| Table | Rôle | Colonnes notables |
| --- | --- | --- |
| `vcc_conversation_snapshot` | Une ligne par conversation (kit) : instantané du cœur, bail de l'écrivain, prochaine échéance. | `conversation_id` (clé), `snapshot`, `revision`, `wake_at`, `lease_owner`, `lease_until`. |
| `vcc_ticket` | Billets (kit, `TypeOrmTicketStore`) : écriture conditionnelle en une instruction. | clé `(conversation_id, id)`, unique `(conversation_id, source, correlation_id)`, `status`, `expires_at`, `dispatch_state`, `body`. |
| `conv_delivery` | Livraisons **sans contenu** : la réservation avant envoi. | unique `(channel, instance, recipient, delivery_key)`, `state` (`reserved` / `delivered`), `owner`, `reserved_until`, `user_id`, `sent_refs`. |
| `conv_card_handle` | `handle → carte` des boutons signés, avec où la carte a été envoyée, en **références à clé**. | unique `(handle, channel, instance, account_ref, chat_ref)`, `kind`, `card_ref`, `message_refs`, `expires_at`, `user_id`. |

> **BLOQUANT avant les vraies conversations de message (C3 / C6) : l'effacement et la rétention des instantanés et des corps de billets ne sont pas faits.**
> Les tables du kit `vcc_conversation_snapshot` et `vcc_ticket` n'ont pas de `user_id` : `ConversationAccountErasure` (effacement et purge de compte) ne les atteint
> pas, et la purge de rétention ne supprime **jamais** l'instantané d'une conversation sans billet (une conversation de message). Sans effet tant que C1 ne
> stocke aucune conversation réelle ; **à résoudre avant que C3 (billets) ou C6 (messages) n'écrivent de vraies conversations** : lier chaque conversation à un compte
> (colonne ou table de liaison), l'effacer à l'effacement du compte, et lui donner une échéance de rétention. Garde-fou : `ConversationAccountErasure.spec.ts`
> (« keeps the known erasure gap… ») échoue le jour où les règles changent, pour que ce paragraphe change avec elles.

Données personnelles : `conv_delivery.sent_refs` peut contenir les identifiants de messages d'un canal (donc d'une discussion) ; `conv_card_handle` ne garde que
des références à clé (`ChannelRefHasher`), jamais l'identifiant brut d'un compte, d'une discussion ou d'un message. Les deux lignes portent `user_id` : elles sont
supprimées à l'effacement et à la purge du compte (`ConversationAccountErasure`, règles `delete`).

## Ports

Chaque port est une **classe fournie par l'app** (Nest injecte ses dépendances), sauf mention.

| Port (jeton) | Contrat | Défaut |
| --- | --- | --- |
| Annuaire (`CONVERSATION_DIRECTORY`), `ConversationDirectory` | `isActive(userId)`, `isAdmin(userId)` ; `localeOf?`, `verifiedEmailOf?` (e-mail vérifié : donnée personnelle, jamais tracée). | **obligatoire** |
| Secrets (`CONVERSATION_SECRET_STORE`), `ConversationSecretStore` | `reveal(ref, ownerUserId \| null, kind)` : lit un secret **par référence**, au moment de l'usage (jeton de bot, clé). L'adaptateur **DOIT** échouer fermé (lever, jamais rendre une valeur) sauf si les trois tiennent : la référence existe ; le **propriétaire est exact** (`null` ne correspond **qu'**à un secret dont le propriétaire EST NULL, c'est-à-dire l'opérateur ; un nombre ne correspond **qu'**à cet utilisateur : `null` n'est jamais un joker, un nombre n'atteint ni un secret d'opérateur ni celui d'un autre) ; `kind` est l'usage pour lequel le secret a été enregistré (`CONVERSATION_SECRET_KINDS` : `telegram.botToken`, `webpush.vapid`). **Adaptateur d'AgentHub : `SecretService.decryptFor(id, propriétaire)` (il vérifie le propriétaire, `null` compris), JAMAIS `decrypt`**, qui ouvre n'importe quel secret. Tout adaptateur passe `describeSecretStoreConformance(factory)` (`testing/secretStore.testkit.ts` : le secret d'un autre avec `null`, celui d'un utilisateur avec un autre identifiant, celui d'un opérateur avec un identifiant, un mauvais usage, une référence inconnue, rien de secret dans l'erreur). Le module le lit par `ConversationSecrets` (un usage inconnu est refusé avant d'interroger le magasin), qui ne garde rien (ni cache ni copie) et ne rend qu'un code (`SECRET_STORE_MISSING`, `NOT_FOUND`, `SECRET_UNREADABLE`) : jamais la référence ni la cause. | aucun : toute lecture échoue (`SECRET_STORE_MISSING`) |
| Step-up (`CONVERSATION_STEP_UP`), `ConversationStepUp` | `methods(userId)`, `consume(proofId, purpose, userId, context?)` : vrai **une seule fois** pour une preuve non échue de cette personne émise pour exactement ce `purpose` (`stepUpPurposeOf(ticketId)` = `conversation.ticket:<id>`), faux sinon, ne lève jamais pour une mauvaise preuve ; avec `context`, seulement une preuve d'une des méthodes obtenue dans la session qui envoie `context.request` (une implémentation qui ne sait pas la dire refuse). | aucun (`null`) |
| Journal (`CONVERSATION_LOG`), `ConversationLog` | `trace(check, outcome, fields?)` : `ok` / `violation` / `info`, identifiants et codes seulement. | `VtraceConversationLog` (`vtrace`) |
| Préférences (`CONVERSATION_PREFS`), `ConversationPrefs` | `deliveryPrefsOf(userId)` : heures calmes, contournement `critical`, routage (`DeliveryPrefs` du cœur). Lu par le notifieur d'un lot suivant. | aucun (`null`) |
| Cibles (`CONVERSATION_TARGET_RESOLVER`), `ConversationTargetResolver` | Hors des cinq ports : voir « Points d'extension ». | aucun : pas de cible (`NO_TARGET`) |

## Clés (HKDF)

`ConversationKeyService` lit `CRYPT_DB_MASTER_KEY` **comme `CryptService`** (hexadécimal si la valeur taillée est un hexadécimal de longueur paire, sinon base64 ;
32 octets au moins, sinon le démarrage échoue sans écrire la valeur) et en dérive trois clés distinctes, en **deux temps** : (1) le secret maître est
**salé par le déploiement** (`scopeMaster` : HKDF-SHA256(maître, sel = `CRYPT_DB_DERIVATION_SALT`, `info` = `vx.conversation.deployment.v1`, 32 octets)) ; (2) `deriveKey`
**du cadre** (HKDF-SHA256, `info` = `vcc.connectors.<libellé>`, 32 octets, sans sel propre : le cadre n'en offre pas) sur ce secret salé, avec les libellés que le cadre **exporte** (jamais une chaîne écrite ici) : la clé MAC des boutons
(`hkdfLabelButtonMac('a')` = `buttons.a`), la clé des poignées (`HKDF_LABEL_HANDLES`), la clé des références de canal (`HKDF_LABEL_REFS`). Une clé ne vérifie jamais
pour une autre et aucune ne peut égaler une clé de stockage de `CryptService` (`info` `web3c:db:<espace>`, avec sel). Gardées en mémoire, jamais stockées ni tracées.
**Le sel** est choisi **comme `CryptService`** : `CRYPT_DB_DERIVATION_SALT` tel quel (octets UTF-8), sinon la constante intégrée (`STORAGE_SALT_FALLBACK`) ; une valeur **vide**
compte comme absente (`CryptService` la prendrait pour un sel vide ; le `.env.example` du gabarit livre la variable vide). **Sans sel configuré, deux apps qui partagent
`CRYPT_DB_MASTER_KEY` ont les mêmes clés** (boutons, poignées, références : une même personne est alors liable d'une app à l'autre) : en production le démarrage
avertit une fois (`ConversationKeys`) ; régler un sel propre à chaque déploiement.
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

## Cartes (`ConversationCardResolver`)

`forChannel(canal, instance)` (l'`instance` du connecteur qui a reçu l'appui, `Connector.instance`, sans valeur par défaut) rend le `CardResolver` de `resolvePress` ; la poignée d'une carte est rangée sous l'instance qui l'a **réellement** envoyée (`DeliveryRecord.instance`, sinon celle du résolveur de cibles) : un appui reçu par un autre bot ne la résout pas. Après la signature et l'échéance du bouton (vérifiées par le cadre sans rien lire), la carte n'est
rendue que si l'appui vient de **où elle a été envoyée** : même compte, même discussion, l'un des messages envoyés (références à clé, comparées en temps constant), et une ligne **non échue** (`expires_at > maintenant` : le bouton a sa propre
échéance, mais une ligne que la purge n'a pas encore supprimée n'ouvre pas une carte). Tout
autre cas, et tout canal sans règle, est `undefined` (un étranger n'apprend pas qu'une carte existe). Les conventions d'un canal (noms des faits de l'origine, identifiant brut
d'un message) sont une `PressBindingRule` **enregistrée par le code qui enregistre le connecteur** (`PressBindings.register(canal, règle)`) : aucune n'est écrite ici (le lot
Telegram enregistrera la sienne). Les cartes de message (`kind: 'part'`) n'ont pas encore d'`action` résolue : lot de la messagerie.

## Rétention (`ConversationTicketMaintenance`)

Chaque jour, sur un worker, une fois pour la flotte (`CronLockService.runIfDue('conversation.purge', 24 h)`), le kit ne purgeant rien :

- **conversations closes** : tous leurs billets sont clos (pas `open`), sans remise en cours (`dispatch_state` pas `pending`) et d'échéance antérieure à
  `conversation_ticketRetentionDays`. Les candidats sont lus **page par page** (200 par page), **par ordre de `conversation_id` et un curseur**, et une page ne contient que des conversations
  **purgeables maintenant** (`NOT EXISTS` un billet vivant, `NOT EXISTS` un instantané éveillé ou sous bail) : une conversation bloquée n'occupe jamais une page, donc ne fige pas la purge.
  Une passe boucle jusqu'à une page plus courte que la taille de page, et s'arrête après **50 pages** (10 000 conversations ; le reste attend la passe suivante, dans l'ordre) ; l'instantané est supprimé par **une instruction conditionnelle** (même révision, aucune échéance due, aucun bail vivant), et seulement si elle
  a pris effet, ses billets avec lui (conditionnellement aussi). Une conversation sans billet (de message) n'est jamais purgée ici ; les billets clos d'une conversation dont
  l'instantané a disparu le sont.
- livraisons (`delivered`, ou `reserved` au bail échu) et poignées de cartes plus vieilles que `conversation_deliveryRetentionDays`.

Trace `conversation.purge` (comptes). Avec `ticketStore`, les billets et instantanés ne sont pas touchés.

## Cœur vendu (`core/`) et règles du gabarit

```bash
# Re-vendre une archive (une seule commande, générique : tout dossier de l'archive est repris) :
node scripts/vendor-core.mjs --from /chemin/dist/vx-conversation-core-<version>-wasm.tgz    # --all | --only <préfixes> | --skip <préfixes>
node scripts/vendor-core.mjs --check                                                         # CI : copie fidèle
```

`vendor-core.mjs` vérifie le sha256 de l'archive contre le `SHA256SUMS` voisin, vérifie l'archive dépaquetée contre son `MANIFEST.json` (format 2 seulement ; aucun fichier
modifié, absent ou en trop ; `coreApi` et `schemaVersion` égaux à `types/index.d.ts`), copie **sans rien transformer** et écrit le `SHA256SUMS` de la copie. Par défaut il saute ce que
seul un navigateur lit (`web/`, les builds ESM, le kit React : `BACK_SKIP`). Les connecteurs de canal autres que `core` (`telegram`, `webpush`, `email`, `agent`, `webhook` : `connectors/<canal>/cjs`) ne sont **pas** vendus ici : le module n'importe que `connectors/core/cjs`, le lot qui branche un canal ajoute son préfixe (`--skip` sans lui) et l'enregistre. `--check` vérifie que chaque fichier est celui du manifeste.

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
- **`ticketStore`** : un `TicketStore` propre à l'app.
- **`ConversationKitModule`** : `ConversationHost`, `TickScheduler`, `ConversationStore` sont exportés par le module (global).

## Traces et validation

`conversation.core.loaded` (ok avec `version`, violation avec `code`), `conversation.delivery` (ok envoyé, info sauté avec `code` dont `KEPT_UNCERTAIN`, violation `DUPLICATE_SENT`),
`conversation.poisoned` et `conversation.unhandled` (violations relayées du kit), `conversation.kit`, `conversation.log`, `conversation.connector`,
`conversation.secret.refused` (**`info`** : un refus est attendu ; portée, usage, code), `conversation.purge`. Aucun contenu, jeton, adresse ni identifiant personnel : des identifiants de corrélation (conversation, clé de livraison :
empreintes par `vtrace`), des codes, des comptes. Registre : `validation/checks.json` (`validation/checks.spec.ts` : chaque trace émise est déclarée, chaque champ passe l'assainisseur).

## Sécurité (relecture indépendante demandée)

Relecture indépendante faite le 2026-11-30 (correctifs de ce lot : purge paginée, contrat du port de secrets et son banc de conformité, sel de déploiement des clés, bail de livraison et échec incertain, échéance des poignées, `theme:check` ciblé).
Points à relire : la **dérivation des clés** (libellés exportés, sel de déploiement, séparation d'avec `CryptService`), le **port de secrets** (échec fermé, rien gardé, rien dans une
erreur ou une trace), les **écritures conditionnelles** (réservation d'une livraison, bail repris, `record` réglé seulement par le détenteur ; billets du kit), la **purge**
(instruction conditionnelle sur la révision, billets supprimés seulement après l'instantané) et `ConversationCardResolver` (compte, discussion, message ; références à clé).

## Tests

Depuis le back d'une app qui lie le module (Jest, `--maxWorkers=2`) : `npx jest src/modules_shared/conversation`. Sans app : le banc `testing/` ouvre SQLite en mémoire, ou un schéma d'un Postgres
**jetable** nommé par `CONVERSATION_TEST_PG_URL` (`postgres://user@127.0.0.1:port/db`, un schéma par test, supprimé à la fin ; ignoré sinon). `node --test scripts/vendor-core.test.mjs`.
Le testkit du kit (`describeTicketStoreConformance`, courses sur deux connexions, deux moteurs réels) rejoue sur les tables du module (`TicketStore.{sqlite,postgres}.spec.ts`).
