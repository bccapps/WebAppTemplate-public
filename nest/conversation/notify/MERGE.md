# Lot C5a — liste de fusion (à appliquer après l'arrivée de C4b)

Le lot C5a (notifieur générique) est **entièrement** dans `nest/conversation/notify/` et `react/conversation/notify/` : aucun fichier existant du module n'a été modifié.
Ce fichier liste **exactement** ce qu'il faut ajouter aux fichiers partagés pour le brancher. À supprimer (ou à garder hors du module) une fois la fusion faite.

Vérifié le 2026-11-30 contre les sources (`ConversationModule.ts`, `conversationEntities.ts`, `conversationOptions.ts`, `index.ts` tels qu'avant C4b : refaire un `diff` si C4b a bougé).

## 0. Ordre conseillé

1. Entités et DDL (§1, §2) → `ddl.spec.ts` régénéré.
2. Options et module (§3, §4).
3. `index.ts`, registre `checks.json`, README (§5 à §8).
4. Front (§9).
5. Tests de la fusion (§10).

## 1. `nest/conversation/conversationEntities.ts`

```ts
import { CONVERSATION_NOTIFY_ENTITIES } from './notify/notifyEntities';
// …
export const CONVERSATION_HOST_ENTITIES = [ConvDeliveryEntity, ConvCardHandleEntity, ConvConversationEntity, ConvConversationAccountEntity, ConvUserChannelEntity, ...CONVERSATION_TELEGRAM_ENTITIES, ...CONVERSATION_NOTIFY_ENTITIES];
```

Quatre tables **nouvelles** (aucune table existante touchée) : `conv_notice`, `conv_user_pref`, `conv_webpush_subscription`, `conv_notify_target`.

**Mode routé de `database`** : le glob `modules_shared/*/!(core)/**/entities/*.{js,ts}` lit déjà `notify/entities/` (connexion unique, le cas d'AgentHub). Le commentaire de `conversationEntities.ts` dit que le mode routé ne lit pas les sous-dossiers : par prudence, mettre les quatre fichiers à plat dans `entities/` au moment de la fusion :

```bash
cd back/.libs/vx-public/nest/conversation   # ou front/.libs/vx-public/nest/conversation (montage canonique)
git mv notify/entities/Conv*.ts entities/
sed -i '' "s#'./entities/#'../entities/#" notify/notifyEntities.ts
sed -i '' "s#'../../core/kits/nest/entities/columns'#'../core/kits/nest/entities/columns'#; s#'../../entities/ConvUserChannelEntity'#'./ConvUserChannelEntity'#" entities/ConvNoticeEntity.ts entities/ConvUserPrefEntity.ts entities/ConvWebPushSubscriptionEntity.ts entities/ConvNotifyTargetEntity.ts
grep -rln "notify/entities/" notify | xargs sed -i '' "s#./entities/Conv#../entities/Conv#"
```

(refaire `tsc` ensuite : les imports des quatre entités dans `notify/*.ts` sont `./entities/Conv…` ; après le déplacement ils sont `../entities/Conv…`.)

## 2. DDL

`CONVERSATION_WRITE_DDL=1 npx jest ddl.spec` (SQLite, puis avec un Postgres jetable) régénère `ddl/conversation.{sqlite,postgres}.sql` depuis les entités fusionnées. Les fragments exacts du lot sont dans `notify/ddl/conversation.notify.{sqlite,postgres}.sql` (générés par `notifyEntities.spec.ts`, comparés à chaque exécution).

`ddl/ddl.spec.ts` : la phrase « eleven tables » devient **quinze tables** ; ajouter à la liste `host` :
`'conv_notice', 'conv_notify_target', 'conv_user_pref', 'conv_webpush_subscription'` (ordre alphabétique, entre les autres `conv_*`).

## 3. `nest/conversation/conversationOptions.ts`

```ts
import type { ConversationNotifyOptions, ConversationNotifyRoutesOptions } from './notify/notifyOptions';
```

Dans `routes` (après `channels`) :

```ts
    /**
     * `GET|PUT /api/v1/conversation/me/prefs`, `GET|POST|DELETE …/me/webpush`, `GET …/me/notices`, `POST …/me/notices/:id/read` for the signed-in person (`true`, or its
     * options: human-session rule). Needs the notification services of the module (always registered).
     */
    notify?: boolean | ConversationNotifyRoutesOptions;
```

Après `telegram?` :

```ts
  /** The notification lot (notifier, in-app box, Web Push, e-mail, webhook, caps, retention); every key is optional, a notifier without channels still fills the in-app box. */
  notify?: ConversationNotifyOptions;
```

## 4. `nest/conversation/ConversationModule.ts`

Imports :

```ts
import { CONVERSATION_NOTIFY_EXPORTS, conversationNotifyControllers, conversationNotifyProviders } from './notify/notifyProviders';
```

`conversationProviders`, après `...conversationTelegramProviders(options.telegram),` :

```ts
    // The notifier, the in-app box, the preferences, the Web Push subscriptions and the connectors of its own registry: always registered (their routes are the opt-in `routes.notify`).
    ...conversationNotifyProviders(options.notify),
```

`routeControllers` :

```ts
function routeControllers(options: ConversationModuleOptions): Type<unknown>[] {
  return [...(options.routes?.tickets ? [ConversationTicketsController] : []), ...(options.routes?.channels ? [ConversationChannelsController] : []), ...conversationNotifyControllers(options)];
}
```

`exports` : ajouter `...CONVERSATION_NOTIFY_EXPORTS,` après `...CONVERSATION_TELEGRAM_EXPORTS,`.

**`humanSessionProviders` (OBLIGATOIRE)** : le fournisseur `CONVERSATION_HUMAN_SESSION` n'existe que si `tickets` ou `channels` est actif ; avec `routes.notify` seul, `ConversationNotifyController` ne démarrerait pas. Remplacer la fonction par :

```ts
function humanSessionProviders(options: ConversationModuleOptions): Provider[] {
  const { tickets, channels, notify } = options.routes ?? {};
  if (!tickets && !channels && !notify) return [];
  const named = [tickets, channels, notify].flatMap((family) => (typeof family === 'object' && family.humanSession !== undefined ? [family.humanSession] : []));
  if (new Set(named).size > 1) {
    throw new Error('[conversation] the route families name different human-session classes (routes.tickets / routes.channels / routes.notify): they share one human-session rule (name the same class, or only one)');
  }
  return port(CONVERSATION_HUMAN_SESSION, named[0], StandardHumanSession);
}
```

(`ConversationModule.spec.ts` : le message d'erreur change ; adapter l'attente du cas « deux classes différentes » et ajouter `routes: { notify: true }` seul → le fournisseur existe.)

`resolveConversationOptions` : rien à ajouter (le lot lit `options.notify` lui-même, `resolveNotifyOptions`).

`ConversationModule.forRoot` n'importe pas `EventStreamService` : `ConversationNoticeInbox` l'injecte en `@Optional()` (publication `conversation.notices` si `common` le fournit).

## 5. `nest/conversation/index.ts`

```ts
export * from './notify';
```

(`notify/index.ts` existe : entités, options, notifieur, boîte, préférences, abonnements, cibles, migration, effacement, erreurs, DTO.)

## 6. `nest/conversation/ports.ts` (facultatif, consolidation)

- `CONVERSATION_SECRET_KINDS` : ajouter `webhookSigningKey: 'webhook.signingKey'` (le noyau de ce lot n'a **pas** besoin de la modification : `NotifySecretReader` applique le même contrat, échec fermé, pour ce usage). Après l'ajout, `NotifySecretReader.webhookKey` peut passer par `ConversationSecrets.reveal(ref, owner, CONVERSATION_SECRET_KINDS.webhookSigningKey)` (supprimer alors `NOTIFY_WEBHOOK_SECRET_KIND` et le cast, étendre `describeSecretStoreConformance` au nouvel usage, ajouter l'usage à l'énumération `kind` de `conversation.secret.fail-closed`, et basculer la trace `conversation.notify.secret` sur `conversation.secret.refused`). L'adaptateur d'AgentHub doit de toute façon connaître l'usage `webhook.signingKey` (lecture par `SecretService.decryptFor`, propriétaire exact).
- Commentaire de `ConversationPrefs` : « Lu par le notifieur d'un lot suivant » → « Lu par le notifieur (`ConversationNotifyPrefs.deliveryPrefsOf`) : s'il répond, ses heures calmes, son contournement et son routage remplacent ceux de `conv_user_pref` (le fuseau reste celui de la table). »

## 7. `nest/conversation/validation/checks.json`

Ajouter les huit entrées de `notify/validation/checks.notify.json` (tableau `checks`, mêmes champs) : `conversation.notify.never-muted`, `.delivery`, `.webpush`, `.secret`, `.prefs`, `.inbox`, `.migration`, `.purge`. Commande :

```bash
node -e "const fs=require('fs');const a='nest/conversation/validation/checks.json';const m=JSON.parse(fs.readFileSync(a));const n=JSON.parse(fs.readFileSync('nest/conversation/notify/validation/checks.notify.json'));m.checks.push(...n.checks);fs.writeFileSync(a,JSON.stringify(m,null,2)+'\n')"
```

`validation/checks.spec.ts` (traces émises = traces déclarées) passe ensuite avec les traces de `notify/` : dix noms (`conversation.notify.{plan,delivery,refused,muted,webpush,secret,prefs,inbox,migration,purge}`). Une fois fusionné, `notify/validation/checks.notify.spec.ts` n'a plus d'objet pour la partie « registre à part » : le garder (il lit `checks.notify.json`) ou le réécrire sur `checks.json`.

## 8. READMEs (texte à coller)

### `nest/conversation/README.md`

**En-tête** : « lots C1, C3a, C3b, C4a, C4b et C5a » ; « Livré : `tickets` (C3a), `channels` (C4a) et `notify` (C5a : mes préférences, mon Web Push, ma boîte) ».

**Architecture** (lignes à ajouter au tableau) :

| Fichier | Rôle |
| --- | --- |
| `notify/ConversationNotifier.ts` | Le notifieur (G6) : `notify(notice, userIds, { excludeKinds?, now? })`. Pour chaque destinataire **actif** : valide la notice (`util validateNotice`), écrit la boîte `conv_notice` (toujours), rassemble ses canaux (`conv_user_channel` + adresses) et ses préférences (`conv_user_pref`), compte les envois de la dernière heure, demande le plan au cœur (`util planDelivery`, **seul jeu de règles** : heures calmes dans le fuseau de la personne, `approval` et `security` jamais muets, `critical` passe avec le contournement, plafonds par personne et par heure, routage), puis livre chaque `send` par le registre de connecteurs avec la réservation (`ConversationDeliveryHost`). Filet de sécurité : `enforceNeverMuted`. Rend les issues par canal (codes seulement). |
| `notify/NotifyConnectors.ts` | Le registre de connecteurs du lot (`ConnectorRegistry` du cadre sur un `ConversationDeliveryHost` **à lui**, même table `conv_delivery`, cible fournie par le notifieur : `NotifyTargetResolver`) : `webpush` (paire VAPID lue **par référence** à chaque envoi, clé de sujet et d'étiquette `NotifyKeys`), `email` (port `CONVERSATION_NOTIFY_EMAIL_SENDER`, défaut `EmailService` de `common`), `webhook` (**une instance par niveau de confiance** : `user` https et public, `admin` `allowPrivate`). Un connecteur n'existe que si ses options le demandent. |
| `notify/notifyContext.ts` | `withNotifyDelivery` / `NotifyTargetResolver` : la cible et la référence de clé d'**une** livraison voyagent par `AsyncLocalStorage` ; une requête qui n'est pas celle du contexte n'a aucune cible (`NO_TARGET`). |
| `notify/NotifySecretReader.ts` | Lecture par référence de la clé VAPID (`ConversationSecrets`, usage `webpush.vapid`, `SecretRef`) et de la clé de signature d'un webhook (`webhook.signingKey`, propriétaire = la personne, échec fermé) ; `ContextWebhookSecrets` : la clé de LA livraison en cours, pour exactement son adresse. |
| `notify/NotifyKeys.ts`, `notify/NotifyEmailSender.ts` | Clés du sujet Web Push et des Message-ID (HKDF du même secret salé que `ConversationKeyService`) ; adaptateur de `EmailService.sendEmail`. |
| `notify/ConversationNoticeInbox.ts` | La boîte `conv_notice` : `store` (au plus une entrée par `(personne, dedupKey)`), `list`, `markRead`, `purge`, `forgetUser`, `externalCounts` ; publie `conversation.notices` (flux de `common`, l'identifiant seulement). |
| `notify/ConversationNotifyPrefs.ts`, `ConversationWebPush.ts`, `ConversationNotifyTargets.ts`, `ConversationNotifyChannels.ts` | `conv_user_pref` ; `conv_webpush_subscription` (+ clé publique VAPID) ; `conv_notify_target` (e-mail vérifié, webhook + référence de clé) ; l'état des canaux d'une personne. |
| `notify/ConversationNotifyMigration.ts` | `importWebPushSubscriptions`, `importUserPrefs`, `importChannelTargets` (voir « Reprise » plus bas). |
| `notify/ConversationNotifyController.ts`, `notifyErrors.ts`, `notifyDtos.ts`, `ConversationNotifyPrefsView.ts` | La famille de routes `notify` (voir « Endpoints »). |
| `notify/ConversationNotifyErasure.ts`, `ConversationNotifyMaintenance.ts` | Effacement et purge de compte pour les quatre tables ; purge quotidienne de la boîte (`conversation.notify.purge`). |
| `notify/notifyProviders.ts` | `conversationNotifyProviders(options.notify)`, `CONVERSATION_NOTIFY_EXPORTS`, `conversationNotifyControllers(options)`. |

**Endpoints exposés** — nouvelle famille **`notify`** (`routes: { notify: true | { humanSession? } }`), sous `/api/v1/conversation/me`. **Auth** : la même session humaine que les autres familles (une seule règle) ; toute autre requête reçoit **le même `401`**. Une notice qui n'est pas celle de la personne est un **`404 NOT_FOUND`** identique à un id inconnu ou qui n'est pas un UUID. Erreurs : `{ code, message, statusCode, details? }`, codes `INVALID_INPUT` 400 (`details.field`), `NOT_FOUND` 404, `CHANNEL_UNAVAILABLE` 409, `ADMIN_DISABLED` 403, `LIMIT_REACHED` 409, `INTERNAL` 500 (message fixe, jamais du SQL ni une valeur de la requête) ; clés i18n `conversation.notify.error.<CODE>`.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/conversation/me/prefs` | session humaine | `{ quietHours: { start, end } \| null, timezone, criticalBypass, channels: [{ channel, enabled, adminDisabled, ready, notReadyCode }] }` : les canaux que l'app sert seulement. |
| PUT | `/api/v1/conversation/me/prefs`, **30 / minute** | idem | Corps `{ quietHours?: { start, end } \| null, timezone?, criticalBypass?, channels?: { webpush?: bool, … } }` (seuls les champs présents changent ; les deux bornes ou aucune ; fuseau IANA connu ; un canal que l'app ne sert pas est `INVALID_INPUT`). Le corps est vérifié **en entier** avant toute écriture. `403 ADMIN_DISABLED` pour allumer un canal éteint par un administrateur. Rend l'état en vigueur. |
| GET | `/api/v1/conversation/me/webpush` | idem | `{ available, publicKey, subscriptions }` : la clé **publique** VAPID pour `pushManager.subscribe` (jamais la privée, jamais sa référence), le nombre de navigateurs de la personne. |
| POST | `/api/v1/conversation/me/webpush`, **10 / minute** | idem | Corps `{ endpoint, keys: { p256dh, auth }, userAgent? }` (ou à plat). Refuse un point d'accès qui n'est pas d'un service de push connu (https, liste du connecteur : le serveur n'appelle jamais une adresse choisie par une personne) et des clés qui ne se décodent pas (`400 INVALID_INPUT`), `409 CHANNEL_UNAVAILABLE` sans paire VAPID, `409 LIMIT_REACHED` (10 navigateurs). Allume le canal `webpush` de la personne si elle n'avait jamais choisi. Un navigateur déjà abonné sous un autre compte **passe** à celui-ci. |
| DELETE | `/api/v1/conversation/me/webpush?endpoint=` (ou corps `{ endpoint }`), **10 / minute** | idem | Retire l'abonnement **de la personne** pour ce point d'accès ; celui d'une autre personne ou un inconnu : rien n'est touché, même réponse. (Le front passe `?endpoint=` : `HttpService` n'envoie pas de corps sur un DELETE.) |
| GET | `/api/v1/conversation/me/notices` (`?unread=1`, `?limit=1..100`) | idem | La boîte de la personne, la plus récente d'abord (100 au plus) : `{ notices: [{ id, noticeType, source, category, priority, title, body, url, data, createdAt, read }], unread }` ; `title` et `body` sont le `Text` du cœur (`{ key, params? }` ou `{ raw }`), mis en mots par le front. |
| POST | `/api/v1/conversation/me/notices/:id/read`, **60 / minute** | idem | Lit (acquitte) une notice de la personne ; relire ne change rien. `404` identique pour celle d'un autre, un id inconnu ou qui n'est pas un UUID. |

**Entités** (lignes à ajouter) :

| Table | Rôle | Colonnes notables |
| --- | --- | --- |
| `conv_notice` | Boîte `inapp` d'une personne (C5a). Les mots peuvent nommer une personne : effacée avec le compte, purgée par âge (`notify.noticeRetentionDays`, 90). | `id`, `user_id`, `notice_type`, `source`, `category`, `priority`, `title` / `body` (JSON du `Text`), `url` (chemin relatif), `data`, `dedup_key` (unique avec `user_id`), `external_sent`, `created_at`, `read_at`. |
| `conv_user_pref` | Préférences de livraison, une ligne par personne. | `user_id` (clé), `quiet_start`, `quiet_end`, `timezone`, `critical_bypass` (0 / 1), `created_at`, `updated_at`. |
| `conv_webpush_subscription` | Abonnement d'un navigateur : `endpoint` (unique, donnée personnelle et capacité), clés publiques `p256dh` / `auth`. **La paire VAPID n'est pas ici** (référence). | `id`, `user_id`, `endpoint`, `p256dh`, `auth`, `user_agent`, `created_at`, `last_used_at`. |
| `conv_notify_target` | Où la personne reçoit un canal qui a une adresse : e-mail **vérifié** ou webhook + **référence** de sa clé de signature (jamais la clé). | clé `(user_id, channel)`, `address` (donnée personnelle), `secret_ref`, `verified`, `created_at`, `updated_at`. |

**Notifications (C5a)** (section à ajouter, après « Telegram ») :

- *Notice* : le `Notice` du cœur (`noticeType`, `source`, `category` `security | approval | info`, `priority` `normal | critical`, `title`, `body?`, `url?` chemin relatif, `dedupKey?`, `data?`). `ConversationNotifier.notify(notice, userIds)`.
- *Règles (toutes celles du cœur, `util planDelivery`)* : heures calmes dans le fuseau de la personne (`conv_user_pref`), **`approval` et `security` jamais muets** (test + filet `enforceNeverMuted` + trace `conversation.notify.muted` en violation), `critical` passe avec `criticalBypass`, plafonds par personne et par heure (par groupe : approbations ; info et sécurité), de l'app, plafond absolu ; routage `CONVERSATION_PREFS` s'il répond. Les plafonds sont comptés sur `conv_notice.external_sent` (envois `sent` seulement).
- *Livraison* : clé `n:<32 hex du SHA-256 de dedupKey, sinon de l'id de l'entrée>` (+ `:s:<id d'abonnement>` pour Web Push : un envoi par navigateur) ; la réservation `conv_delivery` fait qu'une même `dedupKey` n'est livrée qu'une fois par canal, même avec deux processus ; une ligne de livraison porte le `user_id`.
- *Canaux* : l'interrupteur est `conv_user_channel` (`webpush`, `email`, `webhook` ; pas de ligne = éteint) ; « prêt » : un navigateur abonné ; une adresse **vérifiée** (cible, sinon `ConversationDirectory.verifiedEmailOf`) ; une cible webhook.
- *Web Push* : paire VAPID **par référence** (`notify.webpush.secretRef`, `secretOwnerUserId`, usage `webpush.vapid`), réutilisée telle quelle pour que les abonnements existants restent valides ; `SUBSCRIPTION_GONE` retire l'abonnement ; plusieurs abonnements refusés à la fois = `key-suspect` (rien n'est touché).
- *E-mail* : port `CONVERSATION_NOTIFY_EMAIL_SENDER` ; sans option `notify.email.sender`, **`EmailService` de `common` est injecté directement** (le module exige `common`), jamais un transporteur à soi.
- *Webhook* : deux instances du connecteur, `user` (https, adresses publiques) et `admin` (`allowPrivate`) ; la clé de signature d'une personne est lue par référence pour **cette** livraison (`ContextWebhookSecrets`), jamais cherchée par adresse (deux personnes peuvent donner la même URL).
- *Reprise* : `ConversationNotifyMigration.importWebPushSubscriptions(rows)` (clé `endpoint`, jamais écrasée), `importUserPrefs(rows)` (une ligne par personne, la plus récente `updatedAt` gagne dans le lot, conflits comptés ; une personne qui a déjà une ligne la garde), `importChannelTargets(rows)` (e-mail vérifié seulement ; webhook avec la **référence** de sa clé). Comptes `source = copied + present + skipped`, trace `conversation.notify.migration`. **La paire VAPID ne se copie pas** : `notify.webpush.secretRef` pointe sur celle d'AgentHub.
- *Options* (`notify`) : `appName`, `baseUrl`, `webpush { publicKey, secretRef, secretOwnerUserId?, contact, pushHosts?, ttlSeconds?, allowLocalDevOrigin? }`, `email { messageIdDomain, fallbackSubject, subjectPrefix?, instance?, sender? }`, `webhook { enabled }`, `quota { userPerHour (30), appPerHour (1000), criticalPerHour (60) }`, `noticeRetentionDays` (90), `maxNoticesPerUser` (200), `maxSubscriptionsPerUser` (10), `translations(lang)`. Une valeur hors bornes retombe sur le défaut.
- *Traces* : `conversation.notify.{plan,delivery,refused,muted,webpush,secret,prefs,inbox,migration,purge}` ; jamais une adresse, un point d'accès, une clé ni les mots de la notice.
- *Sécurité (relecture indépendante demandée)* : voir le rapport du lot (fichiers et hypothèses).

**Dépendances** : `common` (`EmailService`, `EventStreamService` facultatif, `CronLockService`, `InstanceRoleService`). **Tests** : `notify/` — `ConversationNotifyServices.*.spec.ts`, `ConversationNotifier.*.spec.ts`, `ConversationNotifyRoutes.*.spec.ts` sur SQLite **et** Postgres (bancs `notify/testing/*.testkit.ts`), `NotifyConnectors.spec.ts`, `notifyPlanner.spec.ts`, `notifyOptions.spec.ts`, `notify.principal.spec.ts`, `notifyEntities.spec.ts`, `validation/checks.notify.spec.ts`.

### `react/conversation/README.md`

Structure (lignes) : `notify/` — `types/notifyTypes.ts`, `services/notifyApi.ts` (`conversationNotifyApi.{prefs, updatePrefs, webpush, subscribe, unsubscribe, notices, readNotice}`, `toNotifyError`), `pure/{notifyView,pushSubscription,pushHandlers}.ts`, `hooks/{useConversationNotifyPrefs,useWebPushSubscription,useConversationNotices}.ts` (flux `conversation.notices` par `useLiveResource`), `components/{ConversationNotifyPrefs,ConversationWebPush,ConversationNotices}` (+ `…View` purs), `styles/{tokens,notify}.css`, `locales/`.

Services (tableau) :

| Méthode | Endpoint | Description |
| --- | --- | --- |
| GET | `/conversation/me/prefs` (`conversationNotifyApi.prefs`) | Préférences et canaux de la personne. |
| PUT | `/conversation/me/prefs` (`updatePrefs(patch)`) | Enregistre les champs donnés (heures calmes, fuseau, contournement, interrupteurs de canal). |
| GET | `/conversation/me/webpush` (`webpush`) | Disponible ?, clé publique VAPID, nombre de navigateurs. |
| POST | `/conversation/me/webpush` (`subscribe(body)`) | Abonne ce navigateur. |
| DELETE | `/conversation/me/webpush?endpoint=` (`unsubscribe(endpoint)`) | Désabonne ce navigateur. |
| GET | `/conversation/me/notices` (`notices({ unread?, limit? })`) | La boîte, avec le compte de non lues. |
| POST | `/conversation/me/notices/:id/read` (`readNotice(id)`) | Lit (acquitte) une notice. |

Composants : `ConversationNotifyPrefs` (props `surface?`), `ConversationWebPush` (`surface?`), `ConversationNotices` (`surface?`) — mêmes corps sur le web et dans Quest (`surface="quest"` change le cadre, pas le contenu). **Service worker** : dans le `sw.ts` de l'app, `installConversationPushHandlers(self)` (le `push` montre `{ title, body, tag, url }` avec son `tag` ; le clic n'ouvre qu'un chemin de l'app ou une URL de son origine). Le module n'enregistre aucun service worker.

Jetons : `--conversation-notify-{quest-bg,quest-fg,quest-border,field-bg,field-fg,field-border,switch-on,switch-off,notice-bg,notice-border,notice-unread-bg,notice-security-accent,notice-approval-accent,notice-info-accent,notice-critical-accent}` (défauts sur `common/theme/tokens.css` dans `:where(:root)`).

Libellés : `conversation.notify.*` (voir §9).

## 9. Front

`react/conversation/index.ts`, à la fin :

```ts
// Notifications (notify routes): preferences, Web Push, the in-app box, the service worker's handlers.
export * from './notify';
```

**Libellés** : plier `notify/locales/locales.{en,fr}.json` dans `locales/locales.{en,fr}.json` (les libellés front d'un module sont lus dans `locales/`) :

```bash
cd front/.libs/vx-public/react/conversation
for l in en fr; do node -e "const fs=require('fs');const a='locales/locales.$l.json';const m={...JSON.parse(fs.readFileSync(a)),...JSON.parse(fs.readFileSync('notify/locales/locales.$l.json'))};fs.writeFileSync(a,JSON.stringify(m,null,2)+'\n')"; done
```

puis `locales/locales.spec.ts` : ajouter `used.delete('conversation.notices');` à côté de `used.delete('conversation.tickets')` (nom d'un flux, pas un libellé), supprimer `notify/locales/notifyLocales.spec.ts` ou le pointer sur les fichiers fusionnés. `npm run i18n:check` et `localeFiles.spec.ts` ensuite.

`plugin.tsx` : rien. Les feuilles `notify/styles/*.css` sont importées par les composants. `npm run theme:check` (front) : aucun littéral de couleur (vérifié par `notify/styles/notifyTheme.spec.ts`).

## 10. Tests de la fusion

`ConversationModule.spec.ts` (cas « deux classes différentes », cas `routes.notify` seul), `ddl.spec.ts` (§2), `checks.spec.ts` (§7), `locales.spec.ts` (§9), puis les specs de `notify/` sur les deux moteurs.
