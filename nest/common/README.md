# Common Module

## Rôle
Fournit l'infrastructure transversale du backend : configuration applicative, internationalisation, chiffrement des transports et notifications.

## Capabilities principales
| Domaine | Description |
| --- | --- |
| Configuration | `ConfigurationController` + `ConfigurationService` exposent/chargent les paramètres depuis `ConfigurationEntity` (TypeORM). `ConfigurationService.get()` lit un cache en mémoire chargé au démarrage ; **`refresh()`** relit la base tout de suite (une relecture déjà en cours, peut-être partie avant l'écriture, est attendue puis refaite). `ConfigSeederService` et `ModuleConfigSeederService` l'appellent après chaque insertion : une clé semée après le chargement du cache n'est plus lue « absente » (incident du 2026-11-20 : un `user_registrationMode` neuf lu absent a ouvert l'inscription de Maestro pendant un jour).
| Module Config | `ModuleConfigController` + `ModuleConfigService` + `ModuleConfigRegistry` permettent aux modules d'exposer leurs propres variables de configuration avec métadonnées.
| Localisation | `LocaleController` / `LocaleService` servent les locales distantes (JSON) consommées par le front.
| Transport chiffré | `CryptController`, `CryptService`, `CryptSessionService` et `TransportCryptInterceptor` gèrent la négociation ECDH et l'AES-256-GCM pour toutes les réponses HTTP comportant `x-crypt-session`.
| Redis partagé | `RedisService` expose **un** client `ioredis` partagé pour tout le backend (PERFORMANCE_PLAN.md §7.9). Voir « Redis partagé » plus bas.
| Notifications | `ProwlService` publie des alertes push via l'API Prowl.
| Email | `EmailService` envoie des emails via Brevo (SMTP relay) ou un serveur SMTP custom, configurable depuis l'admin via `emailConfigSchema`. Le transport est recréé automatiquement lorsqu'un paramètre change.
| Démarrage HTTP | `bootstrap/configureHttpApp.ts` : `configureHttpApp(app, options?)` applique le durcissement commun (voir « Démarrage HTTP » plus bas). |
| Service du front | `bootstrap/serveFrontend.ts` : `serveFrontend(app, dir)`, option activée par `SERVE_FRONT_DIR` (voir « Servir le front » plus bas). |
| Démarrage complet | `bootstrap/startApp.ts` : `startApp({ appModule, swagger, http?, early?, beforeCreate?, beforeInit? })` enchaîne toutes les étapes communes dans le bon ordre (voir « Démarrage de l'app » plus bas). |
| Arrêt propre | `bootstrap/gracefulStop.ts` : `installGracefulStop(app)`, appelée par `startApp` (voir « Arrêt propre » plus bas). |
| Arrêt avec le parent | `bootstrap/watchParentProcess.ts` : `exitWhenParentGone()`, active si `DESKTOP_PARENT_PID` est défini (voir « Arrêt si le parent disparaît » plus bas). |
| Santé | `HealthController` : `GET /api/v1/health` public, agrège les contributeurs `HEALTH_CONTRIBUTORS` et ceux de `HealthContributorRegistry` (un module de plus s'y enregistre). |
| Limiteur de débit | `throttle/` : garde globale `CommonThrottlerGuard`, toujours active, stockage Redis à échec ouvert. Voir « Limiteur de débit » plus bas. |
| Plugins | `plugins/` : `NestModulePlugin` (`module` ou fabrique, `modules`, `order`), `resolvePluginModules`. Voir « Plugins » plus bas. |
| Flux d'événements | `EventStreamService` + `EventStreamController` (`event-stream/`) : poussée serveur → navigateur en SSE (`GET /api/v1/events/stream`). Voir « Flux d'événements serveur » plus bas. |
| Stockage d'images | `ImageStorageService` écrit sur disque local (défaut) ou sur un bucket Cloudflare R2, configurable depuis l'admin via `storageConfigSchema`. Voir « Stockage R2 » plus bas.
| Validation par observation | `validation/` : `vtrace()` / `ValidationTraceService` (traces JSONL en dev, en preprod sur opt-in, inertes en production), champs en liste blanche par check, relais des traces du front, registre `checks.json` par module. Voir « Validation par observation » plus bas. |

## Intégrations clés
- `TypeOrmModule.forFeature([ConfigurationEntity])` doit rester importé pour fournir les repositories utilisés par les services.
- L'interceptor `TransportCryptInterceptor` est enregistré globalement (`APP_INTERCEPTOR`). Toute route sensible profitera donc du chiffrement sans configuration supplémentaire, sauf celles marquées `@NoTransportCrypt()` (voir « Exemption sélective » plus bas).
- L'interceptor `CacheControlInterceptor` est également enregistré globalement (`APP_INTERCEPTOR`) mais n'agit que sur les routes marquées `@CacheControl(...)` — aucun effet ailleurs.
- Les autres modules importent `CommonModule` pour réutiliser `ConfigurationService`, `LocaleService`, `CryptService`, etc.

## Endpoints exposés (exhaustif)

### Configuration (`ConfigurationController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/configurations` | Public | Récupère la configuration applicative, sans les champs `secret` des schémas, les noms sensibles, les réglages d'exploitation (`isOperationalKey` : e-mail, stockage, `infra_*`, destinataires d'alerte, compte technique ; à lire par les routes admin) ni les lignes d'un module retiré non lié (« Modules retirés » ci-dessous). **Exemptée du chiffrement de transport** (`@NoTransportCrypt`, décision C — voir plus bas) ; `Cache-Control: public, max-age=60, stale-while-revalidate=600` (durées configurables). |
| `GET` | `/api/v1/admin/configurations` | Admin | Onglet « Général » : la configuration sans les clés des schémas de modules, les `api_url_*` ni les lignes d'un module retiré non lié. |
| `GET` | `/api/v1/admin/configurations/module-urls` | Admin | Les seules clés `api_url_*` (URL d'API des modules). |
| `PUT` | `/api/v1/configurations` | Admin (pas de jeton API) | Met à jour des clés **existantes** (tableau `{ name, value, description }`). Validé par `ConfigurationService.updateFromAdmin` — voir « Écriture de la configuration : validation » ci-dessous. |

### Module Config (`ModuleConfigController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/module-configs/schemas` | Admin | Récupère tous les schémas de configuration de modules. |
| `GET` | `/api/v1/admin/module-configs` | Admin | Récupère tous les modules avec leurs valeurs actuelles. |
| `GET` | `/api/v1/admin/module-configs/:moduleId` | Admin | Récupère un module avec ses valeurs. |
| `GET` | `/api/v1/admin/module-configs/:moduleId/secret/:key` | Admin (pas de jeton API) | Déchiffre et renvoie la valeur d'un champ `secret` donné (`{ value }`), **seulement s'il déclare `revealable: true`** ; un secret sans ce drapeau est en écriture seule (400, jamais renvoyé). |
| `PUT` | `/api/v1/admin/module-configs/:moduleId` | Admin (pas de jeton API) | Met à jour les valeurs de configuration d'un module (clés hors schéma ignorées ; valeurs modifiées validées par le champ du schéma — voir ci-dessous). |

#### Écriture de la configuration : validation

Les deux routes d'écriture admin valident ce qu'elles stockent, **uniquement pour les valeurs qui changent** : une entrée dont la valeur est identique à celle stockée est acceptée telle quelle (les écrans renvoient la liste entière, et une valeur stockée peut précéder le schéma). Tout le payload est vérifié avant la première écriture (un refus n'écrit rien). Les erreurs sont des `FunctionalException` (HTTP 400) dont le `code` est stable ; le message est en anglais, cite la clé et la règle, **jamais la valeur soumise** (elle peut être un secret). Clés i18n (fr + en) `common.config.error.<code>` dans `locales/common.*.json`.

| Code | Cas |
| --- | --- |
| `CFG_UNKNOWN_KEY` | `PUT /configurations` : `name` absent de la table `config`, de `defaultConfigEntries` et des schémas de modules enregistrés (la route n'invente plus de clés) ; ou nouvelle valeur d'une ligne d'un module retiré non lié (« Modules retirés »). |
| `CFG_INVALID_FORMAT` | Valeur non textuelle (objet/tableau) pour une clé simple, `string`, `secret` ou `select` ; `pattern` du schéma non respecté (message = `patternMessage` si présent) ; liste invalide pour un `multiselect`. |
| `CFG_INVALID_NUMBER` / `CFG_OUT_OF_RANGE` | Champ `number` non numérique / hors `validation.min`–`max`. |
| `CFG_INVALID_BOOLEAN` | Champ `boolean` hors `true/false/'true'/'false'/'1'/'0'/1/0`. |
| `CFG_INVALID_OPTION` | `select`/`multiselect` hors `options` (non vérifié si le champ a `dynamicOptionsKey` ou aucune `options`). |
| `CFG_INVALID_JSON` | Champ `json` fourni en chaîne non parsable (un objet/tableau est accepté). |
| `CFG_VALUE_TOO_LONG` | Valeur de plus de 1 000 000 caractères (`CONFIG_VALUE_MAX_LENGTH`). |
| `CFG_SECRET_READONLY` | `PUT /configurations` : nouvelle valeur non vide pour un champ `secret` (elle serait stockée en clair ; les secrets passent par `PUT /admin/module-configs/:moduleId`, qui les chiffre). |
| `CFG_PROOF_REQUIRED` | `PUT /configurations` : nouvelle valeur d'un champ `requiresProof` quand une garde est enregistrée (voir ci-dessous) : ces champs passent par `PUT /admin/module-configs/:moduleId`. |

- Une valeur vide (`''`, `null`) est toujours acceptée (c'est ainsi que les écrans vident un champ) ; sur un champ `secret`, elle **n'écrase pas** le secret stocké (comportement historique conservé sur les deux routes).
- `PUT /configurations` → `ConfigurationService.updateFromAdmin`. `ConfigurationService.updateAll` reste la primitive **interne** non validée (crée les clés inconnues), utilisée par `ModuleConfigService`, `LlmResolverService` et les modules d'app : ne pas l'exposer sur une route.
- **Modules retirés** (`constants/retiredConfigModules.ts`, `RETIRED_CONFIG_MODULES` : aujourd'hui `interaction`, remplacé par `conversation` ; le module a été supprimé le 2026-12-01, lot CZ, son entrée reste tant qu'une base garde ses lignes `interaction_*`) : une app qui délie un tel module garde ses lignes `<moduleId>_*` dans `config` (leur suppression va avec celle des tables du module, après sauvegarde et confirmation du propriétaire, jamais par `common`), mais plus son schéma, donc plus la liste de ses `secret`. Tant que le module n'est **pas** enregistré, `ConfigurationService` cache toutes ses lignes de `GET /configurations` (public) et de `GET /admin/configurations` (onglet « Général »), et `PUT /configurations` ne les change jamais : la valeur inchangée renvoyée par une page chargée avant le retrait est ignorée, toute autre est refusée (`CFG_UNKNOWN_KEY`). Lu côté serveur (`get`), rien ne change ; un module listé **encore lié** garde ses lignes exactement comme avant. Les motifs de noms sensibles ne sont **pas** élargis pour autant (y ajouter `token` cacherait des clés non secrètes que des apps publient sous ce nom). Tests : `services/ConfigurationService.spec.ts`.
- `PUT /admin/module-configs/:moduleId` → `ModuleConfigService.updateModuleConfig` (aussi appelé côté serveur : bascules `data-ingestion`, calibration TradeKong…), même validation par champ ; les clés hors schéma restent ignorées silencieusement. Règles de type : `utils/configValueValidation.ts` (`validateConfigFieldValue`).
- **Champs `requiresProof`** (réglages qui protègent la connexion ou acheminent ses codes, dont le serveur d'envoi des e-mails) : leur changement par la route admin passe par la garde `ModuleConfigRegistry.changeGuard` (`ConfigChangeGuard`, `types/ModuleConfigSchema.ts`), qui reçoit les clés réellement changées, la requête et le champ `stepUpProof` du corps (`CONFIG_PROOF_FIELD`, jamais une clé de configuration) ; un refus n'écrit rien. Le module `user` enregistre la sienne (`ConfigChangeStepUpGuard`) ; sans garde, ce sont des champs ordinaires. Un appelant serveur (`updateModuleConfig` sans `request`) n'est pas soumis à la garde.
- Tests : `utils/configValueValidation.spec.ts`, `services/ConfigAdminWrites.spec.ts` (règles + rejeu des payloads réels d'`AdminPage`, `AdminModules`, `AdminFeatures`, `ModuleConfigForm`, `AdminAuth`, `AdminUsertradingplatform`, `AdminLlmChat`, appelants serveur).

### Session admin (`AdminSessionController`, enregistré par `AuthCoreModule`, pas par `CommonModule`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin-session` | Admin | Renvoie `{ admin: true, mode }` (`mode` = `users` \| `anonymous` \| `local-trust`). Sert au front (`AdminTokenGate`) à valider la clé admin ou à détecter le mode local de confiance. |

### Session d'interface locale (`LocalUiSessionController`, enregistré par `AuthCoreModule`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/local-ui/session` | Public | `{ required, active }` : l'app exige-t-elle la session d'interface (`LOCAL_TRUST` + `LOCAL_UI_BOOT_ANCHOR`, fournisseur anonyme), la requête en porte-t-elle une vivante (et est-elle une vraie requête locale). Aucun secret dans la réponse. |
| `POST` | `/api/v1/local-ui/session` | Public, requête locale de confiance seulement | Corps `{ code }` (64 hex) : échange **unique** du code d'amorçage contre `{ token, ttlMs, renewAfterMs }`. Code faux, rejoué, requête non locale, session non exigée ⇒ 401 identique. |
| `POST` | `/api/v1/local-ui/session/renew` | Public, requête locale + `X-Local-Session` vivant | Rotation : nouveau `{ token, ttlMs, renewAfterMs }` ; l'ancien passe encore `DEFAULT_GRACE_MS` (60 s) puis plus jamais, et ne renouvelle **qu'une fois** (un second essai : 409 `LOCAL_UI_SESSION_RENEWED`). Sinon 401. |
| `GET` | `/api/v1/local-ui/shell-proof?nonce=<64 hex>` | Public, socket de boucle locale, sans en-tête de proxy | Défi du lanceur : `{ proof }` = HMAC-SHA256 du nonce sous `LOCAL_UI_SHELL_KEY` (clé par lancement, dans l'environnement du back seulement). La coquille de bureau n'envoie la fenêtre, ni le code d'amorçage, qu'au back qui le prouve. Sans clé : 404. |

Les quatre routes sont hors du limiteur de débit global (`@SkipThrottle`) : tous les processus locaux partagent l'adresse de boucle locale, un agent qui les inonde ne doit pas épuiser le budget de la fenêtre ; chaque requête ne coûte qu'un SHA-256 (ou un HMAC). Les refus de code sont journalisés une fois par minute, avec leur nombre, sans valeur.

### Flux d'événements (`EventStreamController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/events/stream?topics=a.b,c.d:1` | Tout principal authentifié | Flux SSE (`text/event-stream`), **exempté du chiffrement de transport** et du limiteur de débit. Détails : « Flux d'événements serveur ». |

### Locales (`LocaleController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/locales/:category` | Public | Récupère les traductions pour une catégorie donnée, mémoïsées par catégorie (même TTL de 5 min que `/locales` ; seules les catégories adossées à un fichier sont gardées, `clearAllLocalesCache()` vide aussi ce cache). **Exemptée du chiffrement de transport** (`@NoTransportCrypt`, appliqué au niveau classe — voir plus bas) ; `Cache-Control: public, max-age=300, stale-while-revalidate=86400`. |
| `GET` | `/api/v1/locales` | Public | Toutes les catégories, toutes langues confondues. Query `?lang=fr` (optionnel) : ne renvoie que cette langue (`{ fr: {...} }`) au lieu de toutes — le front ne charge que la langue active au boot (PERFORMANCE_PLAN.md §1.3), et bascule sur l'autre à la demande (`LocaleService.ensureLangLoaded`, voir README front `reactcommon/common`). Payload mémoïsé côté service (TTL 5 min) — voir `LocaleService.getAllLocales`. **Exemptée du chiffrement de transport** ; `Cache-Control` idem ci-dessus. `?lang=` fait partie de l'URL donc du cache key (pas de `Vary` nécessaire). |

### Transport chiffré (`CryptController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/crypt/public-key` | Public | Clé publique ECDH du serveur et durée de session (`{ publicKey, ttlMs }`). |
| `POST` | `/api/v1/crypt/session` | Public | Initie une session de chiffrement ECDH (échange de clés publiques, `clientPublicKey` ≤ 256 caractères ; clé invalide : 400). Budget `CRYPT_SESSION_THROTTLE` (30 / min par IP, voir « Limiteur de débit »). Sessions vivantes plafonnées par `common_cryptSessionMaxLive` (défaut 50 000) : au-delà, `CryptSessionService` évince les plus anciennes (mémoire : ordre d'insertion ; Redis : ensemble trié `crypt:session-index` + script Lua atomique) ; une session évincée fait seulement repartir les réponses en clair (sur HTTPS) jusqu'à la renégociation du navigateur. |
| `POST` | `/api/v1/crypt/admin/decrypt` | Admin (pas de jeton API) | Déchiffre une valeur de colonne chiffrée (`DecryptPayloadDto`). `@Public()` est posé route par route, jamais sur la classe : sinon l'intercepteur d'auth global ne pose pas `req.user` et `AdminOnlyInterceptor` refusait tout le monde (corrigé 2026-10-29). |

#### Compression avant chiffrement (compress-then-encrypt)
`TransportCryptInterceptor` peut deflater le JSON **avant** l'AES-GCM (PERFORMANCE_PLAN.md §2.3) — un
ciphertext base64 étant incompressible, `app.use(compression())` ne peut rien faire une fois le payload
chiffré, donc la compression doit avoir lieu en amont, sur le clair.

- **Négociation (obligatoire, pas opportuniste)** : le client envoie l'en-tête de requête
  `x-crypt-accept-encoding` sur chaque appel chiffré (voir `TRANSPORT_ACCEPT_ENCODING_HEADER` dans
  `crypt.constants.ts`) :
  - absent → client legacy (bundle front antérieur à cette évolution) : le serveur répond toujours au
    format `v1` (4 segments, jamais compressé) ;
  - `identity` → client conscient du format `v2` mais dont le navigateur n'a pas `DecompressionStream`
    (~4 % du trafic, vérifié le 2026-09-07) : format `v2`, jamais compressé ;
  - `deflate` → client capable de décompresser : format `v2`, compressé si le clair dépasse
    `common_transport_deflate_threshold`.
- **Format de payload auto-descriptif** : `CryptService.encryptForTransport`/`decryptFromTransport`
  distinguent les deux versions par le nombre de segments séparés par `:` — 4 segments = `v1` (legacy,
  jamais compressé), 5 segments = `v2` (`version:flag:iv:cipher:tag`, `flag` = `0`/`1`). Les deux formats
  sont acceptés en déchiffrement des deux côtés (back ET front `reactcommon`), pour survivre à un
  déploiement où un bundle front en cache navigateur parle à un back déjà à jour, ou l'inverse.
- **Chiffrement asynchrone** : `TransportCryptInterceptor` appelle `CryptService.encryptForTransportAsync`
  (deflate `zlib.deflate` promisifié, sur le pool de threads libuv — plus de `deflateSync` qui bloquait
  la boucle d'événements ~50 ms sur une série de 1,4 Mo). Niveau **1** (`Z_BEST_SPEED`) dans les deux
  variantes : 2 à 5× plus rapide que le niveau 6 par défaut pour une sortie 5 à 17 % plus grosse ; le
  format de fil (v2) est inchangé, tout niveau se décompresse pareil. `encryptForTransport` (synchrone)
  reste disponible pour les appelants qui ne peuvent pas attendre.
- **Format de compression** : `zlib.deflate`/`inflateSync` côté Node — format zlib (RFC1950),
  l'exact pendant de `DecompressionStream('deflate')` côté navigateur. **Pas** `deflate-raw` (RFC1951) ni
  `gzip` (RFC1952) — une confusion ici casse le déchiffrement en silence (voir le test dédié dans
  `CryptService.spec.ts`).
- **Seuil configurable** : `common_transport_deflate_threshold` (Module Config Schema, groupe
  `performance`, défaut `1024` octets) — même principe que `common_gzip_threshold` pour la compression
  HTTP classique.
- La compression reste sans effet sur l'anti-pompage : le payload sur le fil demeure un ciphertext opaque
  de bout en bout, seul son contenu (compressible ou non) change avant chiffrement.

#### Exemption sélective du chiffrement + `Cache-Control` (décision C, PERFORMANCE_PLAN.md §2.0/§2.1)
`TransportCryptInterceptor` chiffre par défaut toute réponse portant `x-crypt-session`. Trois routes
d'infrastructure, ne portant aucune donnée métier, en sont exemptées via un décorateur dédié :
- **`@NoTransportCrypt()`** (`common/decorators/NoTransportCrypt.ts`) : posé sur une méthode ou une
  classe de contrôleur, lu par `TransportCryptInterceptor` via
  `Reflector.getAllAndOverride(NO_TRANSPORT_CRYPT_KEY, [handler, class])` — même patron que
  `@RequireFeature`/`FeatureGuard`. L'exemption court-circuite aussi le lookup Redis
  (`CryptSessionService.peekSession`) : ces routes ne paient plus le `GET` par requête. Liste
  exhaustive et fermée (ne pas en ajouter sans mettre à jour PERFORMANCE_PLAN.md §2.0) :
  `GET /api/v1/health`, `GET /api/v1/configurations`, `GET /api/v1/locales[/:category]`, `GET /api/v1/indicators/available`
  (module `blockchainIndicator`, décorée au niveau méthode uniquement). Toute route de **valeurs**
  (`/indicatorvalues/**`, séries du workshop) reste chiffrée.
- **`@CacheControl({ visibility, maxAgeConfigKey, staleWhileRevalidateConfigKey?, vary? })`**
  (`common/decorators/CacheControl.ts`) + **`CacheControlInterceptor`** (nouvel `APP_INTERCEPTOR`
  global, `CommonModule`) : pose l'en-tête `Cache-Control`, durées résolues à la requête depuis le
  Module Config Schema (jamais en dur). N'a de sens qu'associé à `@NoTransportCrypt()` — un
  ciphertext étant unique par requête (IV aléatoire), un `Cache-Control` dessus ne cache rien de
  réutilisable. `visibility: 'private'` doit être utilisé dès que la réponse varie par visiteur
  (ex. `/indicators/available`, dont le champ `locked` dépend du token optionnel résolu) même si la
  route elle-même est publique/anonyme. ⚠️ `private` **ne suffit pas** dans ce cas : il interdit
  seulement aux caches *partagés* de stocker la réponse, pas au cache du navigateur de rejouer une
  réponse anonyme pour une requête authentifiée ultérieure sur la même URL. Toute route `private`
  dont le payload dépend de l'identité doit donc déclarer `vary: ['Authorization']` — l'interceptor
  l'ajoute via `response.vary()` (append, ne écrase pas un `Vary: Origin` posé par CORS), ce qui
  sépare l'entrée de cache anonyme de l'entrée authentifiée.
- Tests : `TransportCryptInterceptor.spec.ts` (bloc « `@NoTransportCrypt()` exemption ») prouve
  qu'une requête avec `x-crypt-session` sur une route exemptée revient en clair (pas de
  `x-crypt-encrypted`, pas d'appel à `peekSession`) tandis qu'une route non exemptée reste
  chiffrée. `CacheControlInterceptor.spec.ts` couvre le format de l'en-tête.

### Santé (`HealthController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Public | Sonde de vivacité pour Docker/compose et la supervision externe. Réponse `{ status: 'ok' \| 'degraded' \| 'down', timestamp, uptime, version, checks }` ; `checks` contient une entrée par contributeur (`{ <key>: { status, ...détails } }`). **Exemptée du chiffrement de transport** (`@NoTransportCrypt`, route d'infrastructure sans donnée métier). 200 sauf si un contributeur est `down` (ou lève une erreur, ou ne répond pas en 3 s) : 503. `degraded` reste 200. |

Sans contributeur, la route répond `{ status: 'ok', checks: {} }` : un projet public seul a donc un healthcheck valide. `version` vient de `APP_VERSION`, sinon `npm_package_version`, sinon `unknown`.

**Point d'extension `HEALTH_CONTRIBUTORS`** (`types/ExtensionPoints.ts`) : un module qui sait sonder quelque chose fournit un `HealthContributor { key, check() }` (ou un tableau) sous ce token (`{ provide: HEALTH_CONTRIBUTORS, useExisting: MonContributeur }`) et l'exporte depuis un scope global ; `HealthController` l'injecte en `@Optional()`. Un seul fournisseur du token par projet (celui du dernier module chargé l'emporte) : un module qui a plusieurs sondes fournit un tableau. **Un deuxième module qui veut contribuer ne fournit pas ce token : il enregistre sa sonde dans `HealthContributorRegistry`** (`services/HealthContributorRegistry.ts`, fournie et exportée par `CommonModule` : `constructor(registry: HealthContributorRegistry) {…}` puis `registry.register({ key, check })` dans `onModuleInit`). `HealthController` lit le registre à **chaque requête**, à la suite des sondes du token ; une clé présente des deux côtés garde la sonde enregistrée, une clé enregistrée deux fois garde la dernière (avertissement dans le journal). Les projets qui ne fournissent que le token (`infra`) sont inchangés. **Une seule route `/api/v1/health` doit exister** : un module ne déclare jamais son propre contrôleur sur ce chemin (`infra` fournit le contributeur `infra`, plus de contrôleur). Exemple : `infra` (vx-private).

### Email (`EmailController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/admin/email/test` | Admin | Envoie un email de test à l'adresse fournie (`TestEmailDto { to }`). Retourne `{ success, messageId?, error? }`. |

### Cookie consent (`CookieConsentController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/cookie-consent` | Public | Journalise un choix de consentement (`CookieConsentLogDto { categories: { necessary: true, audienceMeasurement: boolean } }`, validé) — preuve de consentement CNIL, anonyme (pas de résolution d'utilisateur, `userId` toujours `null` aujourd'hui — voir `CookieConsentController`). Appelé en fire-and-forget par `CookieConsentBanner`/`CookieConsentSettingsModal` (front), erreurs ignorées côté client. IP enregistrée = `req.ip` (`extractClientIp`, jamais le premier `X-Forwarded-For`) ; budget `COOKIE_CONSENT_THROTTLE` (10 / 10 min par IP) ; corps borné par le DTO (`whitelist`) et les troncatures du service (IP ≤ 128, user-agent ≤ 256). |

### Signalement de bug (`BugReportController`)
| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/common/bug-report` | Principal authentifié (sans jeton en mode `anonymous`) | Envoie le rapport (`BugReportDto`) à `common_bugReport_recipientEmail`. Budget `BUG_REPORT_THROTTLE` (5 / h par utilisateur ou IP) : chaque appel envoie un e-mail. |

DTO des corps (2026-10-18, `dtos/`) : `CookieConsentLogDto`, `BugReportDto` (`POST /api/v1/common/bug-report` : sujet ≤ 300, description ≤ 20 000 ; l'id du rapporteur vient de `req.user`, les champs sont échappés dans l'email HTML), `ThemeCreateDto` / `ThemeCssUpdateDto` (thèmes admin, CSS ≤ 1 000 000), `TestEmailDto`, `DecryptPayloadDto` (`admin/decrypt`). `PUT /configurations` (tableau) et `PUT /admin/module-configs/:moduleId` (map dynamique) restent sans DTO de classe : leur validation est faite dans le service (voir « Écriture de la configuration : validation »), car elle compare chaque entrée à la valeur stockée.

### Dons (`DonationController`)
Widget de don non-custodial : affiche une adresse/QR/lien à payer, ne confirme ni ne suit jamais un paiement (pas de webhook, pas d'indexeur on-chain). Paramétrage via `donationsConfigSchema` (champs `donations_*`, groupe `donations`, tous `hidden: true` — gérés par l'écran admin dédié `AdminDonations.tsx`, pas par le formulaire générique). Prix live (BTC/ETH/SOL uniquement, USDC/USDT traités 1:1 USD) : `DonationPriceService`, CoinGecko via `throttledFetchJson('donations-coingecko', …)`, cache mémoire 60 s. Catalogue des contrats EVM (USDC/USDT par chaîne) et du mint USDC Solana : `constants/donationEvmCatalog.ts` — **adresses à revérifier sur un explorateur de blocs avant mise en production**, voir l'avertissement en tête de ce fichier.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/donations/config` | Public | Configuration publique (méthodes activées, adresses, chaînes/actifs activés, montants prédéfinis) — ne renvoie jamais la clé secrète Stripe, seulement si elle est définie. |
| `GET` | `/api/v1/donations/quote` | Public | `{ chain, asset, amountUsd }` → `{ amount, uri, chainId? }` : montant dans l'unité native + URI prête pour un wallet (BIP21 Bitcoin, EIP-681 EVM natif/ERC-20, Solana Pay). Refuse une combinaison chaîne/actif non activée par l'admin. |
| `POST` | `/api/v1/donations/stripe/checkout-session` | Public | `{ amountUsd, successUrl, cancelUrl }` → `{ url }` : crée une session Stripe Checkout (carte/Apple Pay/Google Pay) et renvoie son URL de redirection. `amountUsd` entre 0,5 et 999 999. `successUrl`/`cancelUrl` (≤ 2048) : URL absolue d'une origine de `CLIENT_ORIGINS` ou chemin `/…` résolu sur la première, sinon 400 (`resolveFrontRedirectUrl`, `bootstrap/clientOrigins.ts` : pas de redirection ouverte depuis la page Checkout de l'opérateur ; `//hôte`, `javascript:`, identifiants dans l'URL refusés ; `*` ne correspond à rien). Budget `DONATION_CHECKOUT_THROTTLE` (10 / 10 min par IP). |

### Validation par observation (`ValidationTraceController`, dev/preprod uniquement)
Contrôleur enregistré **seulement** quand les traces sont actives (`APP_ENV=dev`, ou `preprod` avec `VALIDATION_TRACE=on`) : en production la route n'existe pas (404), et les gestionnaires répondent encore 404 si les traces sont coupées à l'exécution. Détail : « Validation par observation » plus bas.

| Méthode | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/validation/trace` | Principal authentifié (sans jeton en mode `anonymous`), jeton d'API refusé (`RejectApiTokenInterceptor`) | Une trace du front (`ValidationTraceDto { check, outcome, fields? }`) : `check` doit être un nom de trace d'un check `"sources": ["front"]` qu'aucun check back-only n'utilise (sinon 400) ; `fields` objet de ≤ 24 clés et ≤ 2 Kio sérialisé (sinon 400) dont seuls les champs déclarés par le check sont gardés, puis assainis ; écrit avec `source: "front"` (jamais de `requestId` remonté). 204. Budget `VALIDATION_TRACE_THROTTLE` (120 / min), échantillonnage par client et part du fichier réservée au front. |
| `POST` | `/api/v1/validation/trace/public` | Public | Même chose avant connexion, pour les seuls checks `"preLogin": true` (sinon 400). Budget `VALIDATION_TRACE_PUBLIC_THROTTLE` (30 / min par IP). |

## Configuration requise
- **Chiffrement (obligatoire, le back ne démarre pas sans)** : `CRYPT_DB_MASTER_KEY` (32 octets, base64 ou hex), `CRYPT_SESSION_PRIVATE_KEY` et
  `CRYPT_DB_DERIVATION_SALT` (décision 2026-11-30 : obligatoire dans **toutes** les apps, `requiredEnv` de `module.json`, donc vérifié aussi par
  `run.sh` et `deploy-full.sh` avant tout démarrage, build ou envoi). Le sel est propre au déploiement et sale toute clé dérivée de la clé maître
  (colonnes chiffrées de `CryptService`, clés de `conversation`) ; il est lu tel quel (octets UTF-8, sans `trim`). Absent, vide ou fait d'espaces :
  `CryptService` lève `DERIVATION_SALT_REQUIRED_ERROR` **à la construction** (au démarrage, ou dès l'import pour `EncryptedColumnTransformer`, qui en
  construit un au chargement), sans repli : le nom de la variable, `openssl rand -hex 32`, la ligne à ajouter à `back/.env` (dev : `back/.env.dev` ;
  bureau : généré dans `secrets.json`), et les deux cas d'une install qui a tourné avant l'obligation (sinon ses données chiffrées deviennent
  illisibles) : variable **absente** avant (aucune ligne, ou commentée) → `CRYPT_DB_DERIVATION_SALT=web3c:db` (`STORAGE_SALT_FALLBACK`, l'ancien
  repli, plus utilisé comme tel) ; ligne **présente mais vide** avant (`CRYPT_DB_DERIVATION_SALT=`, livrée ainsi par `.env.example` depuis le
  2026-11-11 : l'ancien code prenait alors un sel **vide**) → laisser la ligne vide et poser l'opt-in `CRYPT_DB_LEGACY_EMPTY_SALT=true`
  (`LEGACY_EMPTY_SALT_ENV`, jamais par défaut, ignoré dès que le sel a une valeur ; `legacyEmptySaltEnabled(env?)`, `true` sans casse) : le sel de
  stockage redevient la valeur vide (comportement exact d'avant), et les clés de `conversation` prennent `web3c:db` (ce qu'elles prenaient pour une
  valeur vide). `check-required-env.mjs` accepte alors le sel vide (`allowEmptyWhen` du `requiredEnv`). Ne jamais changer le sel ensuite. Tests : le
  `test-setup.ts` du template pose une clé et un sel de test quand ils manquent.
- Variables d'environnement Prowl : `PROWL_API_KEY`, `PROWL_API_URL` (optionnel), `PROWL_APPLICATION_NAME`.
- **Email** : Configuré via le Module Config Schema (`emailConfigSchema`, groupe `email`). Clés de configuration :

| Clé | Type | Défaut | Description |
| --- | --- | --- | --- |
| `common_email_provider` | select | `none` | Fournisseur : `none`, `brevo`, `mailjet`, `smtp` |
| `common_email_fromAddress` | string | _(vide)_ | Adresse expéditeur |
| `common_email_fromName` | string | _(vide)_ | Nom affiché de l'expéditeur |
| _(option `sendEmail`)_ `fromName` | string | — | Remplace `common_email_fromName` pour un seul message (adresse inchangée ; ignoré si `from` est fourni) |
| _(option `sendEmail`)_ `messageId` | string | — | `Message-ID` du message, de forme `<local@domaine>` (un seul `@`, ASCII imprimable sans `<`, `>`, `@`, guillemet, parenthèse, virgule, deux-points, point-virgule, crochet ni barre oblique inverse, donc ni blanc, CR/LF, U+0085, ni lettre accentuée ; 255 caractères au plus) : un appelant qui chaîne les conversations (fil d'e-mails) connaît l'identifiant avant la réponse du relais. Absent : nodemailer en génère un. Valeur invalide : l'envoi échoue (`success: false`, `error: 'Invalid messageId'`), rien n'est envoyé |
| _(option `sendEmail`)_ `inReplyTo` | string | — | En-tête `In-Reply-To` : `Message-ID` (`<local@domaine>`) du message auquel celui-ci répond ; même validation (`'Invalid inReplyTo'`) |
| _(option `sendEmail`)_ `references` | string[] | — | En-tête `References` : `Message-ID` du fil, le plus ancien d'abord ; chacun validé (`'Invalid references'`) ; **50 au plus sont envoyés, les plus récents** (`MAX_REFERENCES`, `cappedReferences`) |
| `common_email_brevoApiKey` | secret | _(vide)_ | Clé API Brevo |
| `common_email_brevoUser` | string | _(vide)_ | Login Brevo |
| `common_email_mailjetApiKey` | string | _(vide)_ | Clé API publique Mailjet (identifiant SMTP) |
| `common_email_mailjetSecretKey` | secret | _(vide)_ | Clé secrète Mailjet (mot de passe SMTP) |
| `common_email_smtpHost` | string | _(vide)_ | Hôte SMTP |
| `common_email_smtpPort` | number | `465` | Port SMTP (1–65535) |
| `common_email_smtpSecure` | boolean | `true` | Connexion TLS |
| `common_email_smtpUser` | string | _(vide)_ | Utilisateur SMTP |
| `common_email_smtpPassword` | secret | _(vide)_ | Mot de passe SMTP |
| `common_email_brevoRestApiKey` | secret | _(vide)_ | Clé `xkeysib-…` de l'API v3 Brevo. **Distincte de la clé SMTP** : le relais authentifie avec une clé SMTP, l'API REST attend cette clé dans un en-tête `api-key`. Requise pour les statistiques et le solde de crédits. |
| `common_email_maxConnections` | number | `5` | Connexions SMTP ouvertes en parallèle (pool nodemailer). |
| `common_email_ratePerSecond` | number | `10` | Débit maximal appliqué de notre côté. Aucun prestataire ne publie de limite SMTP exploitable : leurs réponses 4xx sont le vrai signal de contre-pression. |
| `common_email_monthlyAllowance` | number | `0` | Quota mensuel du forfait, utilisé pour calculer un solde quand le prestataire n'en expose pas (cas Mailjet). `0` = ne rien afficher. |
| `common_email_costPer1000` | number | `0` | Prix pour 1 000 envois, servant à l'estimation affichée avant un envoi. |
| `common_email_currency` | string | `EUR` | Devise de l'estimation. |
| `common_email_webhookSecret` | secret | _(vide)_ | Chaîne placée dans l'URL de rappel du prestataire. |

- **Identité du site & réseaux sociaux** : `brandConfigSchema`, groupes `brand` et `social`. Le backend n'avait auparavant **aucune** URL absolue (`VITE_APP_URL` existe côté front mais n'est jamais lu), ce qui rendait tout lien généré inutilisable dans un e-mail.

| Clé | Type | Défaut | Description |
| --- | --- | --- | --- |
| `common_brand_siteUrl` | string | _(vide)_ | Racine publique du site, sans barre oblique finale. Base de tous les liens absolus vers une page front (recherche, désinscription, mentions légales…). |
| `common_brand_apiUrl` | string | _(vide)_ | Racine publique du backend, sans barre oblique finale. Repli sur `common_brand_siteUrl` si vide. Base des liens qui doivent résoudre sur le backend (pixel d'ouverture, suivi de clic, webhook fournisseur, images CMS) — nécessaire dès que front et back ne partagent pas le même domaine. |
| `common_brand_siteName` | string | _(vide)_ | Nom affiché en en-tête d'e-mail. |
| `common_brand_logoUrl` | string | _(vide)_ | Absolue ou relative au site. |
| `common_brand_headerBannerUrl` | string | _(vide)_ | Absolue ou relative au site. Bannière pleine largeur affichée en en-tête d'e-mail à la place du logo + nom du site quand elle est renseignée — voir `renderDefaultHeaderContent()` ci-dessous. |
| `common_brand_accentColor` | string | `#F4B000` | Couleur `#RRGGBB` des éléments mis en avant. |
| `common_brand_legalLine` | string | _(vide)_ | Mention légale du pied d'e-mail. |
| `common_brand_postalAddress` | string | _(vide)_ | Adresse postale du pied d'e-mail (exigée par la plupart des législations anti-spam). |
| `common_social_x` / `_youtube` / `_linkedin` / `_instagram` / `_telegram` / `_discord` | string | _(vide)_ | URL de profil. Une clé vide n'affiche rien. |

- **Stockage R2** : `storageConfigSchema`, groupe `storage`. Sélectionne où `ImageStorageService` écrit une image uploadée depuis `RichTextEditor` (entête/pied de page d'un motif, corps d'une communication, description de palier — tout appelant de `InlineImageController`/`ImageStorageService`).

| Clé | Type | Défaut | Description |
| --- | --- | --- | --- |
| `common_storage_provider` | select | `local` | `local` (disque, volume `SHARED_DIRECTORY`) ou `r2` (bucket Cloudflare R2). |
| `common_storage_r2_accountId` | string | _(vide)_ | Account ID Cloudflare (tableau de bord → R2). |
| `common_storage_r2_accessKeyId` | string | _(vide)_ | Access Key ID du jeton API R2 (permission Object Read & Write, scopé au bucket). |
| `common_storage_r2_secretAccessKey` | secret | _(vide)_ | Secret Access Key du même jeton — affiché une seule fois par Cloudflare à sa création. |
| `common_storage_r2_bucket` | string | _(vide)_ | Nom du bucket R2. |
| `common_storage_r2_publicBaseUrl` | string | _(vide)_ | Domaine personnalisé connecté au bucket (recommandé — `r2.dev` n'est pas garanti pour de la production par Cloudflare) ou son URL `r2.dev`. Sert de préfixe aux URLs renvoyées après upload. |

- **Stockage privé** : mêmes `storageConfigSchema` / groupe `storage`. Sélectionne où `PrivateStorageService` écrit les fichiers qui ne doivent **jamais** être publics (PDF de factures, logo de facture du module `commerce`). Les champs R2 ne s'affichent que si le fournisseur est `r2`.

| Clé | Type | Défaut | Description |
| --- | --- | --- | --- |
| `common_private_storage_provider` | select | `local` | `local` (disque : `<APP_DATA_DIR>/private/` si défini, sinon `<cwd>/storage/` — pas `SHARED_DIRECTORY`, qu'un front auto-hébergé peut servir publiquement) ou `r2` (bucket Cloudflare R2 **privé**). |
| `common_private_storage_r2_bucket` | string | _(vide)_ | Nom du bucket R2 privé (sans domaine personnalisé ni `r2.dev`). Jamais repris du bucket public. |
| `common_private_storage_r2_accountId` | string | _(vide)_ | Vide → reprend `common_storage_r2_accountId`. |
| `common_private_storage_r2_accessKeyId` | string | _(vide)_ | Vide → reprend `common_storage_r2_accessKeyId`. À renseigner si le jeton du stockage public est scopé à son seul bucket (cas recommandé) : jeton Object Read & Write sur le bucket privé. |
| `common_private_storage_r2_secretAccessKey` | secret | _(vide)_ | Vide → reprend `common_storage_r2_secretAccessKey`. |

- **Dons (widget `DonateButton`)** : `donationsConfigSchema`, groupe `donations`, tous les champs `hidden: true` (gérés par `AdminDonations.tsx` côté front, pas par le formulaire générique). Voir aussi « Dons (`DonationController`) » plus haut.

| Clé | Type | Défaut | Description |
| --- | --- | --- | --- |
| `donations_enabledMethods` | multiselect | `[]` | Parmi `bitcoin`, `evm`, `solana`, `stripe`, `paypal` — n'affiche que les méthodes à la fois activées ici et dont l'adresse/l'identifiant requis est renseigné. |
| `donations_presetAmountsUsd` | json | `[1, 5, 10]` | Boutons de montant rapide (USD), avant la saisie libre. |
| `donations_bitcoinAddress` | string | _(vide)_ | Adresse BTC de réception. |
| `donations_evmAddress` | string | _(vide)_ | Adresse EVM de réception, valable sur les 4 chaînes supportées. |
| `donations_evmChains` | multiselect | toutes | Parmi `ethereum`, `bsc`, `base`, `arbitrum`. |
| `donations_evmAssets` | multiselect | `ETH,USDC,USDT` | Parmi `ETH`, `USDC`, `USDT`. |
| `donations_solanaAddress` | string | _(vide)_ | Adresse SOL de réception. |
| `donations_solanaAssets` | multiselect | `SOL,USDC` | Parmi `SOL`, `USDC`. |
| `donations_stripeSecretKey` | secret | _(vide)_ | Clé secrète d'un compte Stripe, utilisée pour créer des sessions Checkout. |
| `donations_paypalMeUsername` | string | _(vide)_ | Identifiant paypal.me. |

`local` reste le défaut : aucun changement de comportement pour une app qui ne configure rien. Passer à `r2` n'affecte que les **nouveaux** uploads — les fichiers déjà écrits sur disque restent servis tels quels par `GET /api/v1/inline-image/:filename` (`InlineImageController`, module `user`), jamais lus depuis R2. Motivation : un volume Docker nommé (`SHARED_DIRECTORY` → `/app/shared`) est partagé entre les *replicas* d'un même hôte, jamais entre plusieurs hôtes physiques distincts — un fichier écrit via une requête tombée sur l'hôte A serait invisible depuis l'hôte B. `POST /api/v1/admin/inline-image` renvoie désormais `{ filename, url }` : `url` est l'URL publique R2 (`ImageStorageService.publicUrl()`) quand ce provider est actif, `null` sinon — le front (`InlineImageService.uploadInlineImage()`, README `user`) l'utilise directement au lieu de composer une URL vers ce backend, puisqu'un fichier R2 n'y est jamais joignable.

`BrandService` lit ces clés et expose `getIdentity()`, `getSiteUrl()`, `getApiUrl()`, `absoluteUrl(path)`, `apiAbsoluteUrl(path)`, `getSocialLinks()`. `absoluteUrl()`/`apiAbsoluteUrl()` renvoient une chaîne vide quand la racine correspondante n'est pas renseignée : l'appelant masque le lien plutôt que d'émettre un lien relatif mort.

`EmailLayoutService` construit la coquille HTML partagée par tous les e-mails sortants (en-tête de marque, carte de contenu, pied sombre avec réseaux, mentions légales et désabonnement). Volontairement en tables avec styles inline : les clients de messagerie ne sont pas des navigateurs — Outlook ignore flexbox et grid, Gmail supprime les blocs `<style>` et le SVG inline, plusieurs clients abandonnent les feuilles externes. Les réseaux sont rendus en `<img>` pointant sur `<siteUrl>/images/social/<clé>.png` : le raster est la seule forme d'icône que tous les clients affichent, d'où la génération au build côté app (`npm run icons:social`). Chaque image porte le nom du réseau en `alt`, donc une app sans jeu d'icônes dégrade en lien texte lisible plutôt qu'en image cassée.

`EmailLayoutOptions` accepte désormais `headerHtml?`/`footerHtml?` : quand l'un est non-vide, `wrap()` l'utilise **verbatim** dans la ligne en-tête/pied plutôt que de générer la coquille générique (consommé par `CommunicationRenderService` du module `user`, pour le chrome par-topic — `templateHeader`/`templateFooter` de `CommunicationTopicEntity`, voir README du module `user`). Le contenu générique lui-même est désormais exposé par deux méthodes **publiques** (auparavant privées), réutilisables aussi bien pour le rendu réel par destinataire que pour amorcer un contenu par défaut ailleurs (ex. le seed de template d'un topic) : `renderDefaultHeaderContent(): string` et `renderDefaultFooterContent(options: EmailLayoutOptions): string`. `renderDefaultHeaderContent()` affiche la bannière `common_brand_headerBannerUrl` (pleine largeur, `${CONTENT_WIDTH}px` max) quand elle est configurée ; sinon elle retombe sur la composition logo + nom du site. `EmailLayoutOptions` accepte aussi `headerBackgroundColor?`/`footerBackgroundColor?` (`#RRGGBB`) : couleur de fond appliquée sur la `<td>` de la ligne, indépendamment du `headerHtml`/`footerHtml` — vide/absent conserve le fond générique (transparent pour l'en-tête — la seule valeur exportée pour l'en-tête, `DEFAULT_HEADER_BACKGROUND` = `#17140f`, n'amorce que le seed d'un nouveau topic, elle n'est pas appliquée en repli système ici ; `DEFAULT_FOOTER_BACKGROUND` — exporté, `#17140f` — pour le pied, celui-ci toujours appliqué en repli). `EmailLayoutService` reçoit désormais aussi `LocaleService` en dépendance, pour `buildFooterLinks(lang: string): Promise<EmailLayoutFooterLink[]>` (déplacée depuis `CommunicationRenderService`, qui délègue maintenant ici) — construit les liens légaux/RGPD du pied de page (mentions légales, confidentialité, CGU) dans la langue demandée.

`wrap()` entoure désormais les lignes en-tête/pied de commentaires HTML marqueurs (`<!--email-header-start/end-->`, `<!--email-footer-start/end-->` — invisibles pour tout client mail) afin que `reapplyChrome(html: string, options: EmailLayoutOptions): string | null` puisse, sur un e-mail déjà entièrement composé (`renderedHtml`/`renderedByLocale` d'une `CommunicationEntity` déjà figée), remplacer uniquement ces deux lignes par un nouveau rendu — sans jamais toucher au corps entre les deux. Retourne `null` si les marqueurs sont absents (e-mail figé avant l'ajout de cette fonctionnalité — rien à remplacer). Consommée par `CommunicationRenderService.reapplyTopicChrome()` (module `user`) pour répercuter un topic edité sur ses communications déjà envoyées/préparées, à la demande explicite de l'admin — voir README du module `user`.

**Images responsives (entête, corps, pied de page).** `wrap()` (sur `bodyHtml`) et `renderHeaderRow()`/`renderFooterRow()` (sur `headerHtml`/`footerHtml`, y compris via `reapplyChrome()` qui régénère ces deux lignes seules) passent désormais leur contenu par `ensureResponsiveImages()` (privée, non exportée) : chaque `<img>` sans propriété CSS `max-width`/`height` se voit ajouter `max-width:100%;height:auto` dans son `style` (fusion propriété par propriété, jamais un écrasement total — un `style` déjà présent, y compris le pixel de tracking `width:1px;height:1px` ou la bannière générique déjà responsive, reste intact). Corrige une image insérée via `RichTextEditor` (`setImage({src, alt})` côté `common-react` ne fixe aucune taille) qui forçait sinon tout le tableau à 600px+ de large sur un viewport étroit (aperçu mobile de l'admin, client mail mobile réel) — corrige rétroactivement tout contenu déjà enregistré, sans réédition. `display` n'est ajouté que dans le cas « image seule » ci-dessous (jamais autrement) : un entête/pied de page en mode `imagesInline` (rangée d'icônes côte à côte) casserait sinon en `display:block`.

**Entête/pied de page réduit à une seule image : padding retiré.** `renderHeaderRow()`/`renderFooterRow()` détectent, via `extractSoleImage()` (privée), le cas où `headerHtml`/`footerHtml` ne contient rien d'autre qu'une image unique (typiquement le rendu `RichTextEditor` en mode `imagesInline` : `<p style="text-align:center"><img …></p>`, éventuellement enveloppée d'un `<a href>` pour une bannière cliquable). Dans ce cas, le `padding` de la ligne (`0 0 24px 0` en-tête, `28px 24px` pied de page par défaut) passe à `0`, et l'image reçoit `display:block` (sinon un `<img>` inline/inline-block laisse un fin filet de la couleur de fond apparaître sous l'image — l'espace réservé à la ligne de base du texte). Le `<p>` enveloppant est retiré (son margin par défaut recréerait sinon l'espace qu'on vient de retirer via le padding), mais le `<a href>` est conservé intact — une bannière cliquable le reste. Dès qu'il y a plus d'une image, ou du contenu en plus (texte, plusieurs paragraphes), le padding normal et `display` inchangé sont conservés — la détection ne se déclenche que sur le cas strict « une seule image, rien d'autre ».

`EmailProviderService` est le point d'entrée unique vers le prestataire actif (`MailjetProviderClient`, `BrevoProviderClient`, ou rien pour `none`/`smtp`). Il expose `buildSendHeaders()`, `getQuota()`, `estimateCost()`, `fetchEvents()`, `parseWebhook()` et `registerWebhook()`. **Mailjet n'expose aucun endpoint de solde de crédits** — vérifié contre `/myprofile`, `/user`, `/apikey`, `/apikeytotals` et `/sender` — d'où le champ `source` (`api` | `computed` | `unavailable`) que tout appelant doit afficher tel quel.

Relais utilisés par `EmailService` selon `common_email_provider` :

| Provider | Hôte SMTP | Port | `secure` | Identifiant | Mot de passe |
| --- | --- | --- | --- | --- | --- |
| `brevo` | `smtp-relay.brevo.com` | 587 | `false` (STARTTLS) | `common_email_brevoUser` | `common_email_brevoApiKey` |
| `mailjet` | `in-v3.mailjet.com` | 587 | `false` (STARTTLS) | `common_email_mailjetApiKey` | `common_email_mailjetSecretKey` |
| `smtp` | `common_email_smtpHost` | `common_email_smtpPort` | `common_email_smtpSecure` | `common_email_smtpUser` | `common_email_smtpPassword` |

---

## Module Configuration Schema

Le système de configuration de module permet à chaque module d'exposer ses propres variables de configuration avec métadonnées (type, validation, description, groupes). Ces configurations sont ensuite affichées dans l'interface d'administration en blocs dédiés par module.

### Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Backend                                 │
├─────────────────────────────────────────────────────────────────┤
│  ModuleConfigRegistry  ←── register(schema)                     │
│         │                                                       │
│         ▼                                                       │
│  ModuleConfigService   ←── getModuleConfigWithValues()          │
│         │                  updateModuleConfig()                 │
│         ▼                                                       │
│  ModuleConfigController ── GET/PUT /v1/admin/module-configs     │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend                                │
├─────────────────────────────────────────────────────────────────┤
│  ModuleConfigService   ←── getAllWithValues()                   │
│         │                  updateModuleConfig()                 │
│         ▼                                                       │
│  ConfigurationSettings ←── Composant React avec accordéons      │
│                            par module                           │
└─────────────────────────────────────────────────────────────────┘
```

### Types

Les types sont définis dans `types/ModuleConfigSchema.ts` :

```typescript
type ConfigFieldType = 'string' | 'number' | 'boolean' | 'select' | 'multiselect' | 'json' | 'secret';

type ConfigFieldSchema = {
  key: string;           // Clé de configuration (ex: 'tokensApi_maxRetries')
  label: string;         // Label affiché dans l'UI
  description?: string;  // Description / aide
  type: ConfigFieldType; // Type de champ
  defaultValue?: any;    // Valeur par défaut
  required?: boolean;    // Champ requis
  options?: ConfigFieldOption[];  // Pour type 'select'
  validation?: ConfigFieldValidation;  // min/max/pattern
  group?: string;        // Groupe pour organiser les champs
  hidden?: boolean;      // Masque le champ dans l'UI générique (géré par une UI dédiée)
  visibleWhen?: { field: string; in: string[] };  // Visibilité conditionnelle — voir ci-dessous
  requiresProof?: boolean; // Changement soumis à une preuve d'identité récente (« Champs `requiresProof` »)
  revealable?: boolean;  // type 'secret' : l'admin peut relire la valeur (route /secret/:key, bouton 👁). Absent = écriture seule
};

type ModuleConfigSchema = {
  moduleId: string;      // ID unique du module (ex: 'tokensApi')
  moduleName: string;    // Nom affiché (ex: 'Token Data Sources')
  description?: string;  // Description du module
  icon?: string;         // Icône (ex: 'database', 'settings')
  fields: ConfigFieldSchema[];
};
```

### Comment exposer la configuration d'un module

#### 1. Créer le schéma de configuration dans le module

```typescript
// monModule/configSchema.ts
import { ModuleConfigSchema } from '../common/types/ModuleConfigSchema';

export const monModuleConfigSchema: ModuleConfigSchema = {
  moduleId: 'monModule',
  moduleName: 'Mon Module',
  description: 'Configuration de mon module',
  icon: 'settings',
  fields: [
    {
      key: 'monModule_pollingInterval',
      label: 'Polling Interval (ms)',
      description: 'Intervalle entre les requêtes',
      type: 'number',
      defaultValue: 60000,
      group: 'polling',
      validation: { min: 5000, max: 600000 },
    },
    {
      key: 'monModule_enabled',
      label: 'Activer le module',
      type: 'boolean',
      defaultValue: true,
      group: 'general',
    },
    {
      key: 'monModule_source',
      label: 'Source de données',
      type: 'select',
      defaultValue: 'api1',
      options: [
        { value: 'api1', label: 'API 1' },
        { value: 'api2', label: 'API 2' },
      ],
      group: 'sources',
    },
  ],
};
```

#### 2. Enregistrer le schéma au démarrage

Créer un service qui implémente `OnApplicationBootstrap` :

```typescript
// monModule/services/MonModuleConfigRegistration.ts
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ModuleConfigService } from '../../common/CommonModule';
import { monModuleConfigSchema } from '../configSchema';

@Injectable()
export class MonModuleConfigRegistration implements OnApplicationBootstrap {
  constructor(private readonly moduleConfigService: ModuleConfigService) {}

  onApplicationBootstrap(): void {
    this.moduleConfigService.register(monModuleConfigSchema);
  }
}
```

#### 3. Ajouter le service au module

```typescript
// monModule/MonModule.ts
@Module({
  imports: [CommonModule],
  providers: [
    MonModuleConfigRegistration,
    // ... autres providers
  ],
})
export class MonModule {}
```

#### 4. Utiliser les valeurs de configuration

```typescript
// Dans un service
@Injectable()
export class MonService {
  constructor(private readonly configService: ConfigurationService) {}

  getPollingInterval(): number {
    const value = this.configService.get('monModule_pollingInterval');
    return value ? Number(value) : 60000;
  }
}
```

### API Endpoints

| Méthode | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/v1/admin/module-configs/schemas` | Récupère tous les schémas |
| GET | `/api/v1/admin/module-configs` | Récupère tous les modules avec valeurs actuelles |
| GET | `/api/v1/admin/module-configs/:moduleId` | Récupère un module avec ses valeurs |
| GET | `/api/v1/admin/module-configs/:moduleId/secret/:key` | Déchiffre et renvoie la valeur d'un champ `secret` déclaré `revealable: true` (`{ value }`) |
| PUT | `/api/v1/admin/module-configs/:moduleId` | Met à jour les valeurs d'un module (valeurs modifiées validées par le champ du schéma : codes `CFG_*`, voir « Écriture de la configuration : validation ») |

### Seeding automatique des valeurs par défaut

Le `ModuleConfigSeederService` insère automatiquement les valeurs par défaut dans la table `config` au démarrage de l'application. Ce seeding s'exécute après l'enregistrement des schémas par les modules.

**Comportement :**
- Parcourt tous les schémas enregistrés dans `ModuleConfigRegistry`
- Pour chaque champ ayant un `defaultValue`, vérifie si la clé existe déjà en base
- Insère les valeurs par défaut sérialisées des clés absentes, en **une seule requête idempotente** (`insertConfigIfAbsent`, `utils/insertConfigIfAbsent.ts` : `ON CONFLICT DO NOTHING` sous Postgres, `INSERT OR IGNORE` sous SQLite). `ConfigSeederService` (valeurs par défaut de l'app) et `ModuleConfigSeederService` (schémas) s'exécutent en même temps au premier démarrage : un « lire puis insérer » provoquait `UNIQUE constraint failed: config.name` pour une clé déclarée par les deux (ou en double dans `defaultConfig.ts`) ; les lignes existantes ne sont jamais modifiées. Test : `services/ConfigSeeding.sqlite.integration.spec.ts` (SQLite en mémoire ; SQL Postgres vérifié sans connexion).
- Les valeurs existantes ne sont jamais écrasées
- **Priorité sur base neuve** : si une clé figure aussi dans `defaultConfig.ts` de l'app, **la valeur de l'app l'emporte** (l'app est plus spécifique que le schéma d'un module). `seedSchema` ignore les clés de `defaultConfigEntries` (elles appartiennent à `ConfigSeederService`) : le résultat ne dépend donc pas de l'ordre d'exécution des deux seeders, sans dépendre d'un ordre de hooks Nest. Une valeur déjà en base n'est jamais modifiée : sur une base existante, changer un défaut ne change rien, il faut éditer la valeur dans l'administration. Tests : `describe('seed precedence…')` du spec d'intégration.

**Sérialisation des types :**
- `boolean` → `'true'` / `'false'`
- `number` → `String(value)`
- `json` / `multiselect` → `JSON.stringify(value)`
- autres → `String(value)`

### Convention de nommage des clés

**Important** : Les clés de configuration doivent être préfixées par l'ID du module pour éviter les conflits :

```
{moduleId}_{configKey}
```

Exemples :
- `tokensApi_maxRetries`
- `tokensApi_defaultPollingInterval`
- `commerce_defaultCurrency`

---

## Démarrage de l'app (`startApp`)

`main.ts` d'un projet ne contient que ce qui lui est propre : `startApp({ appModule: AppModule, swagger: { title, tag }, ... })`. `startApp` fait, dans l'ordre : cache DNS (`cacheable-lookup`), `beforeCreate`, ligne de log du moteur de base, `NestFactory.create`, middlewares `early`, `configureHttpApp(app, http)`, gzip paresseux, Swagger (si `resolveSwaggerEnabled()`), `serveFrontend` (si `SERVE_FRONT_DIR`), `beforeInit(app)`, `app.init()`, `listen` (`resolveListenHost()`), `exitWhenParentGone()`, puis les rapports Prowl des erreurs non gérées. Tout ce qui précède `app.init()` y est enregistré avant lui (voir « Ordre des middlewares » plus bas) : un correctif du démarrage se fait ici, une seule fois, et arrive dans tous les projets avec `update_common.sh`.

| Option | Rôle |
|---|---|
| `appModule`, `swagger` | Module racine ; document Swagger : `title`, `tag?`, `description?`, `enabled?` (sinon `resolveSwaggerEnabled()`), `customize?(builder)` (clé d'API, bearer...). |
| `nest` | Options de `NestFactory.create` (logger, niveaux de log). |
| `http` | Options de `configureHttpApp` : `jsonLimit`, `validation: false`, `extraCorsHeaders`, `publicCorsPaths`, `corsOriginPolicy`... |
| `early` | Middlewares posés avant tout le reste (réécriture d'URL). |
| `beforeCreate` | Avant la création de l'app (peut être asynchrone) : journalisation fichier (`installFileLogging`), garde de schéma. |
| `afterCreate` | Juste après la création, avant tout middleware : réglages Express, handlers de processus (pas `enableShutdownHooks` : `startApp` pose l'arrêt propre après `init()`, voir plus bas). |
| `afterListen` | Une fois l'app à l'écoute : étape propre au projet (par exemple couper les crons d'une instance API). |
| `beforeInit` | Après les middlewares communs, avant `init()` : middleware ou route propres au projet. |

Un `main.ts` qui appelle encore `configureHttpApp`, `serveFrontend` ... à la main continue de fonctionner (ces fonctions restent exportées) mais ne reçoit plus les correctifs du démarrage : migrer vers `startApp`. Swagger obéit à `SWAGGER_ENABLED` (pas de documentation publique en production par défaut) sauf `swagger.enabled` explicite. `NODE_PORT` absent : le démarrage échoue avec un message (sinon Node écouterait sur un port aléatoire).

## Démarrage HTTP (`bootstrap/`)

`configureHttpApp(app, options?)` est appelée par `template/back/src/main.ts` **avant `app.init()`** (les middlewares doivent précéder les parseurs de Nest et le routeur, sinon un preflight CORS répond 404) ; une app qui a un `main.ts` personnalisé l'appelle de la même façon. Elle applique, dans l'ordre : `trust proxy`, `helmet` (CSP désactivée : l'API sert du JSON et Swagger, le front pose sa propre CSP), CORS, capture du `rawBody`, limites de corps, `ValidationPipe({ whitelist: true, transform: true })` global (désactivable, voir ci-dessous). Elle **lève** une erreur (au lieu de quitter) sur une configuration dangereuse : `main.ts` laisse le rejet de `bootstrap()` arrêter le processus. Elle retourne les options résolues. `resolveListenHost()` renvoie l'hôte d'écoute.

| Variable | Défaut | Effet |
| --- | --- | --- |
| `CLIENT_ORIGINS` | `http://localhost:<FRONT_PORT>` | Liste CORS séparée par des virgules. `*` reflète toute origine sans credentials ; **refusé** avec `NODE_ENV=production`. |
| `HOST` | `0.0.0.0` | Adresse d'écoute (`resolveListenHost`). Obligatoirement de boucle locale avec `LOCAL_TRUST=true`. |
| `TRUST_PROXY` | `1` en production, désactivé sinon | `true`, `false`, nombre de sauts, ou **liste** séparée par des virgules d'adresses, de CIDR et des noms Express `loopback`, `linklocal`, `uniquelocal` (normalisée par `parseTrustProxy`, compilée par `proxy-addr` : une entrée invalide fait **échouer le démarrage**). Décide `req.ip`, donc le limiteur de débit et les IP journalisées : voir « IP du client derrière les proxys » ci-dessous. `true` en production : avertissement au démarrage (tout client choisit son IP). |
| `RAW_BODY_PATHS` | `/webhook,/webhooks` | Fragments dont le corps JSON d'un **POST** est aussi disponible en `req.rawBody` (signatures de webhooks : Stripe `constructEvent`, Alchemy, Coinbase…). Correspondance sur des **segments entiers** du chemin, insensible à la casse : `/webhook` couvre `/api/v1/x/stripe/webhook` et `/api/v1/communications/webhook/:p/:s`, pas `/api/v1/webhooks` (d'où `/webhooks` dans le défaut : `wallet-intelligence/webhooks/…`) ni `/api/v1/…/test-webhook`. Un fragment `/a/b` exige les deux segments consécutifs. Jusqu'au 2026-10-29 : sous-chaîne, tout chemin contenant `/webhook` (même sans route) était parsé jusqu'à 50 Mo avant le routage. |
| `RAW_ONLY_BODY_PATHS` | `/raw-webhooks` | Fragments (segments entiers, même règle) dont le corps d'un **POST** n'est **jamais analysé** : seuls ses octets exacts sont gardés en `req.rawBody` (tout type de contenu, limite `WEBHOOK_BODY_LIMIT` ; un corps compressé — `Content-Encoding` autre qu'`identity` — est refusé `415`, jamais décompressé : la signature porte sur les octets envoyés), `req.body` reste vide, les parseurs JSON et formulaire suivants l'ignorent. Pour une route qui vérifie une signature **avant toute lecture** (RB3 : les webhooks des canaux du module `conversation`, `/api/v1/conversation/raw-webhooks/…`, lots C9.1, C9.2 d'AgentHub ; un formulaire signé de Slack y arrive aussi). Passe avant `RAW_BODY_PATHS`. |
| `WEBHOOK_BODY_LIMIT` | `1mb` | Limite de corps de ces routes (taille `body-parser` : `512kb`, `1mb`, `10mb`… ; valeur invalide : échec du démarrage). Les autres routes : `jsonLimit` (5 Mo). Le parsing a lieu avant le routage : un chemin qui ressemble seulement à un webhook coûte au plus cette limite. |

Limites ajustables par option (`jsonLimit`, `rawBodyLimit` ; l'option l'emporte sur `WEBHOOK_BODY_LIMIT`, ex. ChainTradingDataAPI garde 50 Mo pour les lots Helius).

- **`jsonLimit` (5 Mo par défaut) est le réglage à baisser** pour une API exposée : les corps JSON et urlencoded de **toute** route, y compris un chemin sans route, sont parsés avant le routage jusqu'à cette taille. Le défaut reste 5 Mo parce que des apps envoient de gros corps (ComptaFacile 50 Mo) ; une app qui n'en a pas besoin passe `http: { jsonLimit: '1mb' }` à `startApp`, et garde une limite plus haute seulement sur ses familles de routes qui en ont besoin (middleware `early`, exemple : `largeBodyRoutes.ts` de ChainTradingDataAPI).
- **Erreurs de corps du client dans les journaux** : `configureHttpApp` pose après les parseurs un middleware d'erreur (`tagBodyParserErrors`, `utils/bodyParserErrors.ts`) qui marque la requête quand `body-parser` refuse le corps (413 trop gros, 400 JSON mal formé ou corps interrompu, 415 charset/encodage non pris en charge, 413 trop de paramètres) ; l'erreur suit son cours. `AppExceptionFilter` répond comme avant (même statut, même forme de réponse) mais la journalise en **une ligne WARN sans pile** (`Client body error (<statut> <type>) | ip=<req.ip> | endpoint=<méthode> <chemin caviardé>`, jamais l'objet d'erreur ni un extrait du corps ; chemin : voir « Chemins dans les journaux »), au plus `BODY_ERROR_LOG_PER_MINUTE` (5) lignes par catégorie (statut + type) et par minute, puis une ligne de compte (`… N more "413 entity.too.large" line(s) suppressed`) à la fin de la minute (`utils/rateLimitedLog.ts`, `RateLimitedLog`). Les vraies erreurs serveur restent en ERROR avec la pile (et la notification Prowl). Sans le marqueur (app qui n'appelle pas `configureHttpApp`), le filtre reconnaît encore 413/415 à leur `type`, pas le JSON mal formé (Nest le transforme en `BadRequestException` anonyme). Tests : `utils/rateLimitedLog.spec.ts`, `utils/bodyParserErrors.spec.ts`, `exceptions/AppExceptionFilter.spec.ts`, `bootstrap/configureHttpApp.spec.ts` (« client body errors in the logs »).

#### Chemins dans les journaux (`utils/redactPath.ts`)

Des secrets voyagent dans des chemins d'URL (`/api/v1/communications/webhook/:provider/:secret`, AgentHub `/api/v1/agenthub/hooks/:postId/:secret`, `/share-info/:token`, liens de désabonnement, jetons d'aperçu ou d'invitation). Tout chemin écrit dans un journal par `common` passe par `redactPath(url)` : query string et fragment retirés, chaque segment qui ressemble à un secret remplacé par `[redacted]`, coupé à 200 caractères. `redactUrlIn(texte, url)` caviarde aussi l'URL citée dans un message (le 404 de Nest : `Cannot GET /…`) ou un détail d'exception. Un segment est un secret s'il :

- commence par un préfixe de jeton connu (`SECRET_SEGMENT_PREFIXES` : les formats `inUrl` du registre `validation/secret-formats.json`, aujourd'hui AgentHub `acs_`, `ahe_`, `ahf_`, `ahi_`, `ahr_` ; tiers `sk_`, `rk_`, `whsec_`, `ghp_`…, `glpat-`, `xoxb-`, `xkeysib-`) suivi d'au moins 8 caractères ;
- ou compte au moins 20 caractères URL-sûrs (`[A-Za-z0-9_-.~+=]`, après décodage `%`) d'allure aléatoire : au moins 2 chiffres, ou au moins 2 majuscules et 2 minuscules.

Restent lisibles : les ids numériques, les mots de route même longs (`notification-channels`, `project-creation-defaults`, `wallet-intelligence-v2`). Sont caviardés : jetons base64url/hex, empreintes, **et les UUID** (choix : un UUID v4 porte 122 bits aléatoires, exactement la forme d'un jeton de capacité ; la méthode, les autres segments, l'IP et le statut suffisent pour diagnostiquer). Limite : un secret court choisi à la main (moins de 20 caractères, sans préfixe connu) n'est pas reconnu ; générer ces secrets aléatoires et longs. Utilisé par `AppExceptionFilter` (toutes ses lignes, la notification Prowl des 5xx et les lignes des erreurs de corps) ; la réponse HTTP garde l'URL du client telle quelle. Tests : `utils/redactPath.spec.ts`, `exceptions/AppExceptionFilter.spec.ts` (« logged paths never carry secrets »).

#### IP du client derrière les proxys (`TRUST_PROXY`)

Chaîne de production du gabarit : client → reverse proxy (hôte d'entrée, TLS) → `back-lb` (nginx du `docker-compose.yml`, réseau docker) → `back`. Chaque proxy **ajoute** l'adresse de son pair à droite de `X-Forwarded-For` (`$proxy_add_x_forwarded_for`) sans effacer ce que le client a écrit à gauche. Express part de la droite (le pair TCP du back = `back-lb`) et remonte tant que l'adresse est de confiance : `req.ip` est la première qui ne l'est pas.

- **Nombre de sauts (`1`, défaut en production)** : fragile. Il faut exactement le nombre de proxys de la chaîne ; avec `1`, seul `back-lb` est cru, et `req.ip` devient l'adresse du **reverse proxy pour tous les clients** : le limiteur compte tout le trafic anonyme dans un seul seau (une panne pour tout le monde dès le seuil). Avec un saut de trop, le client choisit son IP. Le nombre change dès qu'on ajoute ou retire un proxy (CDN, second reverse proxy, accès direct au port).
- **Liste (recommandée)** : `TRUST_PROXY=loopback,linklocal,uniquelocal,<IP du reverse proxy>[,<autre reverse proxy>]` (`uniquelocal` couvre `back-lb` et la passerelle docker). Une adresse est crue pour ce qu'elle est, quel que soit le nombre de sauts ; un client qui écrit une IP (même celle d'un proxy de la liste) dans son `X-Forwarded-For` n'obtient que sa vraie adresse, et un client qui contourne le reverse proxy en visant directement `back-lb` aussi. Condition : le port de `back-lb` n'est joignable que par ces proxys (pare-feu), et aucun hôte non fiable n'est dans les réseaux privés listés.
- Rien dans `common` ne lit `X-Forwarded-For` à la main : `extractClientIp(req)` (`utils/clientRequest.ts`) renvoie `req.ip`, puis l'adresse de la socket ; `LOCAL_TRUST` ne lit que la socket. Tests : `bootstrap/configureHttpApp.spec.ts` (« client IP behind reverse proxy → back-lb → back »), `utils/clientRequest.spec.ts`.

`allowedClientOrigins()` (`bootstrap/clientOrigins.ts`) renvoie la liste CORS appliquée par `configureHttpApp` (ou, avant lui, celle de l'environnement), et `resolveFrontRedirectUrl(url, origins)` valide une URL de redirection vers le front (utilisé par les dons Stripe) : un service n'analyse jamais `CLIENT_ORIGINS` lui-même.

| Option | Défaut | Effet |
| --- | --- | --- |
| `extraCorsHeaders` | aucun | En-têtes de requête ajoutés à `allowedHeaders` du CORS (ex. `['x-company-id']`), en plus de `Content-Type`, `Authorization`, `x-crypt-session`, `x-crypt-accept-encoding`, `Last-Event-ID` (reprise du flux SSE). Une app n'a plus besoin de réécrire `enableCors`. |
| `publicCorsPaths` | aucun | Préfixes de chemin (ex. `['/api/v1/inline-image/']`) servis à toute origine : CORS ouvert **sans credentials** (l'origine opaque `null` d'une iframe `sandbox` incluse, reflétée telle quelle) et `Cross-Origin-Resource-Policy: cross-origin` (helmet pose `same-origin`, qui empêche un `<img>` d'une autre origine). Pour des routes publiques sans identifiants (images, pixels de suivi) ; les autres routes gardent la liste `CLIENT_ORIGINS`, y compris pour `Origin: null`. Correspondance par préfixe sur le chemin sans query string. |
| `corsOriginPolicy` | aucun | `(origin, { path, method }) => boolean \| { credentials: boolean } \| undefined`, appelée pour une origine **hors** `CLIENT_ORIGINS` (jamais sans en-tête `Origin`). `undefined` ou `false` : refus (`CORS_FORBIDDEN`, comportement par défaut) ; `true` : autorisée **avec** cookies ; `{ credentials }` : autorisée, cookies selon la valeur. Pour un préflight, `method` est la méthode demandée (`Access-Control-Request-Method`) et `path` le chemin sans query string. Les origines de `CLIENT_ORIGINS` gardent toutes les routes sans appel à la politique ; `publicCorsPaths` l'emporte. Exemple : une origine `chrome-extension://<id>` autorisée avec cookies sur les seules routes de l'extension. |
| `validation` | `{ whitelist: true, transform: true }` | Options du `ValidationPipe` global (`whitelist`, `transform`, `forbidNonWhitelisted`) ; les champs donnés remplacent les défauts. `{ validateOnly: true }` : `ValidateOnlyPipe` (`bootstrap/ValidateOnlyPipe.ts`) — les DTO class-validator sont vérifiés (400), mais le handler reçoit la valeur de la requête **inchangée** (ni whitelist, ni transformation : les `uid`/`user` posés par les intercepteurs restent, les chaînes de query ne sont pas converties) ; pour une app dont tous les DTO ne sont pas décorés. Les pipes déclarés sur une route s'appliquent ensuite normalement. `false` : aucun pipe global (une app sans `ValidationPipe` à migrer, dont les DTO sans décorateurs perdraient leurs champs sous `whitelist` — une classe **sans aucun décorateur** est entièrement vidée par `whitelist`). |

Tests : `bootstrap/configureHttpApp.spec.ts`, `bootstrap/clientOrigins.spec.ts`, `throttle/CommonThrottlerGuard.spec.ts` (suivi par utilisateur, throttlers nommés et leurs trackers, budgets des routes anonymes), `auth/GlobalAuthInterceptor.spec.ts`.

### Servir le front (`serveFrontend`)

Option pour un déploiement même origine (bureau, conteneur unique) : URL d'API relatives, pas de CORS. `main.ts` lit `resolveFrontDir()` (variable `SERVE_FRONT_DIR`, chemin relatif résolu depuis le dossier de travail du back) et appelle `serveFrontend(app, dir)` **avant `app.init()`** si elle est définie. Sans variable, rien n'est monté.

- Fichiers statiques via `express.static` (aucune dépendance ajoutée) ; `index.html` répond `Cache-Control: no-cache`, `/assets/*` répond `public, max-age=31536000, immutable` (noms hachés par Vite).
- Repli SPA : tout `GET` qui accepte du HTML et n'est ni `/api`, ni `/api/*` (Swagger sur `/api`, API sur `/api/v1`), ni `/.well-known`, ni `/.well-known/*`, ni `/assets/*` reçoit `index.html`. Un fichier absent sous `/assets/` donne un 404, jamais l'index. Les autres méthodes et les requêtes `Accept: application/json` ne sont pas interceptées. Attention : « accepte du HTML » est vrai aussi pour `Accept: */*` et pour une requête **sans** en-tête `Accept` (curl, la plupart des clients HTTP, les clients OAuth/MCP), d'où l'exclusion explicite des chemins techniques.
- Chemins techniques jamais servis par le repli : `/api` et `/api/*` (`isApiPath`), `/.well-known` et `/.well-known/*` (`isWellKnownPath` : RFC 8615, par exemple `/.well-known/oauth-protected-resource` ou `oauth-authorization-server` du module `mcp-access`). La comparaison ignore la casse (le routeur d'Express ne la distingue pas : `/.WELL-KNOWN/x` atteint la même route Nest). Sur ces chemins le repli passe la main : une route Nest répond, sinon le 404 de Nest (JSON) ; jamais `index.html` en 200, qu'un client de découverte prendrait pour un document valide. Un fichier du dossier du front sous `/.well-known/` n'est pas servi non plus (`express.static` ignore les dossiers cachés par défaut, comportement inchangé) : une app qui en a besoin (`assetlinks.json`, `apple-app-site-association`) le sert par une route Nest.
- Elle s'enregistre avant `app.init()` : le repli SPA ignore `/api` et `/api/*` et `/.well-known` et `/.well-known/*`, donc il ne masque ni les routes Nest ni le 404 JSON de Nest sur un chemin technique inconnu (testé, y compris avec `Accept: */*` et sans `Accept`). Elle **lève** une erreur si `dir/index.html` est absent (démarrage en échec plutôt que 404 silencieux).
- Hors périmètre : la CSP (posée par le front ou nginx), la compression des fichiers statiques (`compression` de `main.ts`).

Tests : `bootstrap/serveFrontend.spec.ts` (dossier temporaire, supertest).

### Arrêt propre (`installGracefulStop`)

Posé par `startApp` une fois l'app initialisée, pour toutes les apps. À `SIGTERM` (`docker stop`, redémarrage) ou `SIGINT` (Ctrl+C) : plus aucune connexion acceptée, puis les crochets de Nest (`onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown` : baux rendus, tampons écrits, base fermée), puis la sortie. Les requêtes et flux encore ouverts ont `CONNECTION_GRACE_MS` (3 s) ; l'arrêt entier a `STOP_BUDGET_MS` (8 s, sous les 10 s de Docker), au-delà le processus sort avec le code 1. Un second signal ne change rien.

- **Un crochet d'arrêt tourne donc en production** : il doit être bref, borné, et ne rien écrire qui laisse croire à un échec.
- Avant la fin de l'initialisation, un signal coupe le processus tout de suite.
- `run.sh` attend 10 s avant de tuer le processus, la version bureau 6 s (`desktop/README.md`, « Shutdown ») : assez pour un arrêt normal (3 s au plus quand un flux reste ouvert).
- Journal : `[Stop] SIGTERM received`, puis `[Stop] stopped in <n> ms`, ou `[Stop] not finished after 8000 ms`.
- Une app qui appelle déjà `enableShutdownHooks` dans `afterCreate` garde ses propres écouteurs (Nest ne les pose pas deux fois) : l'arrêt reste propre, mais il finit par un signal renvoyé au processus, qu'un conteneur ignore. L'appel est à retirer.

### Arrêt si le parent disparaît (`DESKTOP_PARENT_PID`)

La coquille de bureau (`template/desktop/`) lance le back et lui transmet son propre pid dans `DESKTOP_PARENT_PID`. Si la coquille meurt sans arrêt propre (kill -9, plantage), `exitWhenParentGone()` (appelée par `main.ts` du gabarit après `app.listen()`) détecte la disparition de ce pid (sonde `process.kill(pid, 0)` toutes les 2 s, minuterie `unref`) et termine le processus (code 0), pour ne laisser aucun orphelin. Variable absente ou invalide : aucune action. Helpers : `resolveParentPid`, `isProcessAlive`, `watchParentProcess(pid, onGone, { intervalMs, isAlive })` (renvoie la fonction d'arrêt de la surveillance). La coquille a en plus ses propres filets (sentinelle Unix, Job Object Windows) : voir `template/desktop/README.md`. Tests : `bootstrap/watchParentProcess.spec.ts`.

### Ordre d'enregistrement dans `main.ts`

Nest ajoute son handler 404 et son filtre d'exceptions à la **fin** de `app.init()`. Tout middleware ou route ajouté à Express après `init()` est donc derrière eux et n'est jamais atteint (prouvé par `bootstrap/httpMiddlewareOrder.spec.ts` : `GET /api` donne 404 si Swagger est monté après `init()`, aucune compression). Ordre obligatoire :

1. `configureHttpApp(app)` (proxy, helmet, CORS, corps, pipe) ;
2. `app.use(lazyCompression(getThreshold))` : le seuil `common_gzip_threshold` n'est en base qu'après `init()` (seed), `getThreshold` est donc appelée **à la première requête** et l'instance `compression` est mise en cache ; seuil invalide ou lecture en échec : 1024 octets (`DEFAULT_GZIP_THRESHOLD`) ; **Les flux `text/event-stream` ne sont jamais compressés** (`shouldCompress`) : `compression` garde chaque écriture dans son buffer jusqu'à la fin de la réponse, donc un flux SSE (réponse LLM streamée, keep-alive compris) arrivait d'un bloc à la fin chez un client envoyant `Accept-Encoding` (axios), dont l'idle timeout coupait alors un flux sain (incident TradeKong 2026-11-12, mesuré : tous les octets à t=fin avec `br`, en temps réel sans compression). Un flux d'un autre type qui doit rester temps réel pose `Cache-Control: no-transform` (`openStreamingResponse`).
3. `SwaggerModule.setup('api', app, document)`, **seulement si `resolveSwaggerEnabled()`** (`bootstrap/swaggerEnabled.ts` : `SWAGGER_ENABLED=true|false`, sinon actif hors production uniquement) : la documentation de l'API n'est jamais publique en production par défaut ;
4. `serveFrontend(app, dir)` si `SERVE_FRONT_DIR` ;
5. `await app.init()`, puis `app.listen()` ;
6. `exitWhenParentGone()` après l'écoute (sans effet sans `DESKTOP_PARENT_PID`).

Une modification du seuil en base après la première requête n'est prise en compte qu'au redémarrage (comportement identique à l'ancien code, qui le lisait une fois).

## Services exportés

| Service | Description |
| --- | --- |
| `ConfigurationService` | Lecture/écriture de la configuration applicative (DB). |
| `ConfigSeederService` | Seed des valeurs par défaut de configuration au bootstrap. |
| `ConfigurationMapper` | Sérialisation des entités de configuration. |
| `LocaleService` | Chargement et merge des fichiers de traduction. `translate(key, lang, params?)` traduit une clé côté serveur (nécessaire pour ce que le backend rend lui-même : corps d'e-mails), avec cache en mémoire et `clearTranslationCache()`. Une clé absente est renvoyée telle quelle, délibérément : une traduction manquante doit se voir. `getAllLocales(lang?)` (utilisée par `GET /api/v1/locales`) mémoïse le payload fusionné (TTL 5 min, `clearAllLocalesCache()` pour forcer un refresh) au lieu de re-scanner/re-lire/re-parser ~345 Ko de JSON à chaque appel HTTP (PERFORMANCE_PLAN.md §1.3) ; `lang` filtre le résultat mémoïsé sans re-scanner le disque. |
| `ProwlService` | Envoi de notifications push via l'API Prowl. |
| `EmailService` | Envoi d'emails via Brevo, Mailjet ou SMTP custom. Méthodes : `sendEmail(to, subject, html, options?)`, `sendTestEmail(to)`, `getProvider()`. `options` accepte `headers` (corrélation prestataire), `text` (alternative texte, qui améliore sensiblement la délivrabilité en masse) et, pour le chaînage des conversations, `messageId`, `inReplyTo`, `references` (forme `<local@domaine>`, validée par `isValidMessageId` ; tous optionnels, appels existants inchangés) ; le résultat porte `messageId` et `response`. Le transport est mutualisé (pool) et débité selon `common_email_maxConnections` / `common_email_ratePerSecond`. Le chiffrement est exigé (`requireTLS`) avec Brevo, Mailjet et tout serveur SMTP public : si le relais ne propose pas STARTTLS, l'envoi échoue au lieu de partir en clair. Exception : un relais interne (`isInternalMailHost` : nom sans point, adresse privée ou de bouclage). |
| `BrandService` | Identité du site : `getIdentity()`, `getSiteUrl()`, `getApiUrl()`, `absoluteUrl(path)`, `apiAbsoluteUrl(path)`, `getLogoUrl()`, `getAccentColor()`, `getSocialLinks()`. |
| `EmailLayoutService` | Coquille HTML des e-mails sortants : `wrap(bodyHtml, options)` (`options.headerHtml?`/`footerHtml?` remplacent la coquille générique quand non-vides), `renderButton(label, url)`, `renderArticleCard(article, accentColor)`, `renderDefaultHeaderContent()`, `renderDefaultFooterContent(options)`, `buildFooterLinks(lang)`, `reapplyChrome(html, options)`. Helpers exportés : `escapeHtml`, `escapeAttr`, `truncateWords`. |
| `EmailProviderService` | Façade du prestataire actif : `buildSendHeaders()`, `getQuota()`, `estimateCost(n)`, `fetchEvents(campaignRef, since)`, `parseWebhook(provider, payload)`, `registerWebhook(apiPrefix)`, `getWebhookSecret()`, `buildWebhookUrl(apiPrefix)`. |
| `CryptService` | Utilitaires de chiffrement AES-256-GCM (stockage : clés HKDF de `CRYPT_DB_MASTER_KEY` salées par `CRYPT_DB_DERIVATION_SALT`, obligatoires ; transport). `readStorageDerivationSalt(env?)` lit le sel ou lève `DERIVATION_SALT_REQUIRED_ERROR` (vide sous l'opt-in `CRYPT_DB_LEGACY_EMPTY_SALT=true`, `legacyEmptySaltEnabled(env?)` ; voir « Configuration requise »). |
| `RedisService` | Client `ioredis` partagé — voir « Redis partagé » ci-dessous. |
| `CryptSessionService` | Gestion des sessions ECDH. |
| `ModuleConfigRegistry` | Registre en mémoire des schémas de configuration de modules. |
| `ModuleConfigService` | CRUD des valeurs de configuration de modules (DB). |
| `ModuleConfigSeederService` | Seed automatique des `defaultValue` des schémas enregistrés. |
| `CronLockService` | Verrou de cron + tables `polling_lock` et `cron_lease` (créées en DDL brut au démarrage, quel que soit `DB_SCHEMA_MODE`). **Postgres** : `runExclusive(key, fn, { leaseTtlMs? })` prend un **bail** (`cron_lease`: `lease_key`, `holder` = hôte:pid:uuid, `expires_at`) par deux requêtes courtes en autocommit (insert-si-absent puis `UPDATE … WHERE lease_key = ? AND (expires_at < now OR holder = moi)`), exécute le callback **sans tenir de connexion ni de transaction**, renouvelle le bail tous les tiers de TTL pendant le job, puis le supprime ; une seconde exécution concurrente de la même clé dans le même processus est refusée. TTL par défaut `CRON_LEASE_TTL_MS` (10 min) — il ne borne pas la durée du job (renouvelé), seulement le blocage après la mort du processus détenteur (le bail expire, une autre instance le reprend). Avant 2026-10-18, `runExclusive` gardait une connexion du pool *idle in transaction* (`pg_try_advisory_xact_lock`) pendant tout le job. `runIfDue(key, intervalMs, fn)` (throttle cross-instance) garde un advisory-lock transactionnel, mais seulement autour de sa réclamation (lock relâché **avant** le callback). **SQLite** (détecté sur le pilote du `DataSource`) : verrou **en mémoire du processus** (ensemble de clés tenues, non bloquant), donc une **seule instance** applicative par base ; la table `polling_lock` (dates ISO-8601 UTC) conserve les délais entre redémarrages. Aussi : `markRun(key)` (marque « exécuté maintenant », insert ou update), `clearLastRun(key)`, `getLastRunAt(key)`, `getLastRunAts(keys)` — portables, utilisés par `DiskAlertService`. Les requêtes brutes à placeholders `$n` passent par `portableQuery` (`utils/dbEngine.ts`), qui les convertit en `?` sous SQLite. |
| `InstanceRoleService` | Résout le rôle du process via `NODE_ROLE` (`worker` défaut \| `api` \| `all`). `isWorker()` / `isApi()` / `role`. |
| `ImageStorageService` | Stockage générique d'images, **deux providers** sélectionnés par `common_storage_provider` (voir `storageConfigSchema` ci-dessous) : `local` (défaut, inchangé) écrit sur le volume partagé (`SHARED_DIRECTORY`, repli `<APP_DATA_DIR>/shared` si `APP_DATA_DIR` est défini, sinon `/app/shared` en prod / `tmp/shared` en dev) ; `r2` envoie vers un bucket Cloudflare R2 (S3-compatible, `@aws-sdk/client-s3`) servi directement depuis son URL publique — voir la section « Stockage R2 » plus bas. `write(namespace, baseName, file)` (valide mimetype png/jpeg/webp/svg et taille ≤ `IMAGE_MAX_BYTES` = 5 Mo — un SVG est refusé s'il contient `<script`, `<foreignObject`, un gestionnaire `on…=` ou une URL `javascript:` : fichier public, jamais un vecteur de XSS stocké, retourne le nom de fichier stocké — même contrat quel que soit le provider) / `read(namespace, filename)` (résout le chemin absolu + `mimeType`, `null` si absent — **disque local uniquement**, jamais consultée pour un fichier R2) / `publicUrl(namespace, filename)` (URL publique R2, `null` si provider `local`) / `remove(namespace, filename)` (2026-11-03 : supprime le fichier du disque local — provider `local`, ou écrit avant un passage à R2 — et, si le provider est `r2`, l'objet du bucket ; absent = pas d'erreur ; nom de fichier nu seulement, sinon `FunctionalException` ; les deux emplacements sont toujours tentés, puis l'échec est levé ; un CDN peut garder une copie en cache jusqu'à l'expiration de son `cache-control`) / `removeAllFormats(namespace, baseName)` (`remove` de `${baseName}.png`, `.jpg` et `.webp` : pour un appelant à nom déterministe, qui ignore le format stocké et dont un nouvel envoi dans un autre format a laissé l'ancien ; tous tentés, premier échec levé ensuite — utilisé par la suppression d'un compte du module `user`) / `getProvider()`. Namespace-scopé pour que des appelants indépendants ne collisionnent pas (ex. `user-inline` pour `InlineImageController`, `user-avatar` pour les avatars — les deux dans le module `user`). Volontairement générique — pas de logique métier — pour être réutilisé par n'importe quel module ayant besoin de stocker des images issues d'un upload, sans dépendre d'une notion de propriétaire (contrairement à `CmsArticleService`, qui garde sa propre implémentation similaire mais scopée à un article). Les avatars (2026-09-14, `UserService.saveAvatar`/`getAvatarFile`, `UserInfoMapper.avatarUrl`) utilisent un nom de fichier **déterministe** (`${userId}${ext}`, réutilisé à chaque nouvel upload) au lieu du nom unique horodaté d'`InlineImageController` — ils passent donc un `cacheControl` court explicite à `write()` plutôt que le défaut d'un an immuable (voir le commentaire de `write()` : un appelant qui réutilise un nom de fichier DOIT le faire, sous peine de resservir les anciens octets pendant un an après un remplacement). |
| `PrivateStorageService` | Stockage d'octets pour des fichiers **non publics** (PDF de factures, logo de facture), sans URL publique — contrepartie privée d'`ImageStorageService`. API : `put(key, body: Buffer, contentType)` / `get(key): Buffer \| null` / `remove(key)` (clé absente = pas d'erreur) / `getProvider()`. La `key` est relative (`invoices/SHOP-2026-0001.pdf`) ; `..`, `//`, `\\` et chemins absolus sont refusés. Fournisseur choisi par `common_private_storage_provider` (voir « Stockage privé » ci-dessus) : `local` écrit sous `<APP_DATA_DIR>/private/<key>` ou `<cwd>/storage/<key>` (disposition historique des apps : les fichiers existants restent valides), `r2` envoie vers un bucket R2 privé (`@aws-sdk/client-s3`, compte/identifiants repris du stockage public s'ils sont vides). Le client S3 est reconstruit uniquement quand la configuration change. |
| `CookieConsentService` / `CookieConsentRetentionCronService` (2026-09-14) | Système de consentement cookies, générique comme `ImageStorageService` (pas de propriétaire métier). `CookieConsentEntity` (`cookie_consent_log`) est une table **append-only** (une ligne par action banner/modale, jamais mise à jour) — preuve de consentement CNIL. `CookieConsentService.log({ip, userAgent, categories})` fait l'insertion, appelée par `CookieConsentController` (voir endpoints ci-dessus). `CookieConsentRetentionCronService` (même pattern que `UserAnonymizationCronService` du module `user` : `@Cron(EVERY_DAY_AT_3AM)` + garde `InstanceRoleService.isWorker()` + `CronLockService.runIfDue` pour survivre à un redémarrage) supprime les lignes de plus de **6 mois** — durée de validité du consentement CNIL, identique au `Max-Age` du cookie client `vx_cookie_consent` (`front/.libs/reactcommon/common/utils/cookieConsent.ts`) pour que le bandeau se re-déclenche exactement quand la ligne de preuve correspondante sort de la fenêtre de rétention. Aucune infrastructure de mesure d'audience n'est câblée à ce jour (aucun outil choisi) — `hasConsent('audienceMeasurement')` (front) est le point de contrôle prêt à l'emploi pour un futur chargement conditionnel de script, qui devra lui-même plafonner ses propres cookies à **13 mois** (exemption CNIL mesure d'audience) — rien à appliquer aujourd'hui côté backend pour un script qui n'existe pas. Pas d'interface admin pour consulter `cookie_consent_log` (hors périmètre, à ajouter si un jour nécessaire pour répondre à un contrôle). |
| `AppExceptionFilter` | Filtre global d'exceptions HTTP. Les erreurs 4xx levées par les middlewares Express (body-parser : 413 corps trop gros, 400 JSON mal formé) gardent leur statut et ne déclenchent plus de notification Prowl « Unhandled Exception » (elles répondaient 500 + alerte, donc un visiteur pouvait déclencher des alertes). Journalisation : la ligne d'une `AppException` porte son code et son statut HTTP (`TechnicalException (TEC, 500) : …`), pour distinguer une faute du serveur d'un refus. Toute réponse **4xx** donne une ligne WARN sans pile, limitée en débit (`RateLimitedLog`) pour qu'un appelant anonyme ne puisse pas noyer les journaux : erreurs de corps `body-parser` au plus `BODY_ERROR_LOG_PER_MINUTE` (5) lignes par minute et par catégorie statut + type (voir « Démarrage HTTP », « Erreurs de corps du client dans les journaux ») ; les autres 4xx (404 route inconnue, 401 jeton invalide, 403, 429 du limiteur, 400 de validation…) au plus `CLIENT_ERROR_LOG_PER_MINUTE` (20) lignes par minute et par code de statut ; au-delà, une ligne de compte (`… N more "404" line(s) suppressed`) en fin de minute. Chemins et messages des lignes (et de la notification Prowl) caviardés par `redactPath` (« Chemins dans les journaux ») ; réponses inchangées. Les **5xx ne sont jamais limitées** : `HttpException`/`AppException` 5xx gardent leur ligne WARN, une erreur inconnue reste en ERROR avec la pile + notification Prowl. Tests : `exceptions/AppExceptionFilter.spec.ts`. Une erreur que personne n'attendait (ni `HttpException`, ni erreur 4xx de middleware) répond la phrase constante `Internal server error` et un `errorId` : le vrai message (requête SQL, hôte, chemin) n'est que dans le journal et l'alerte, sous ce même identifiant. Pour dire quelque chose à l'utilisateur, lever une `FunctionalException` / `HttpException`, jamais `new Error(...)`. |
| `events/` (2026-09-23) | Flux d'événements **en pull** entre apps : `EventFeedEntityBase` (colonnes `id`/`type`/`payload` JSON portable — `jsonb` sur Postgres, `simple-json` sur SQLite —/`createdAt` d'une table outbox propre à chaque module), `appendFeedEvent`, `readEventFeed(repo, afterId, limit)` (`{ events, latestId }`, sans `afterId` = `latestId` seul), `purgeEventFeed(repo, jours)`. Côté consommateur, `RemoteEventFeedPollerService.poll({ feedId, url, onEvent })` (identifié par `remoteApiAuthHeaders()`) : lit les événements après son curseur (Redis `event-feed-cursor:<feedId>`, mémoire à défaut), avance le curseur après chaque événement traité, démarre à `latestId` sans rejouer l'historique, ne lève jamais. Le producteur n'appelle jamais ses consommateurs. Utilisé par `wallet-intelligence` / `breakout-intelligence` et leurs `-remote`. |
| `utils/portableTypes.ts`, `utils/dbDialect.ts`, `utils/dbDate.ts`, `utils/dbErrors.ts` | **Portabilité Postgres/SQLite** (ajouts, sans effet sous Postgres) : `applyPortableColumnTypes()` adapte automatiquement les décorateurs d'entités sous SQLite (`jsonb`→`simple-json`, `timestamptz`→`datetime`, enums, tableaux, défauts, index Postgres) ; `dialect()`/`dialectOf()` fournissent le SQL par moteur (`ilike`, `monthBucket`, `jsonExtract`, `jsonArrayContains`, `now`, `lockForWrite`…) ; `parseDbDate`, `toNumber`, `isUniqueViolation`/`isForeignKeyViolation`/`isNotNullViolation`. Détail et limites : `database/README.md` (« Portabilité automatique Postgres → SQLite »), garde-fou `npm run db:check`. Tests : `portableTypes.spec.ts`, `dbDialect.spec.ts`. |
| `utils/dbEngine.ts` | Utilitaires purs de moteur de base, sans dépendance au module `database` (qui les ré-exporte) : `resolveEngine`, `isSqlite`, `isSqliteDataSource`, types de colonnes portables `jsonColumnType()` / `timestampColumnType()` (`jsonb`/`timestamptz` en Postgres, `simple-json`/`datetime` en SQLite), `portableQuery` (SQL brut `$n` → `?` sous SQLite), `readConnectionEnv`, `MAIN_CONNECTION`. Les entités de `common` et de `voice` les importent d'ici : ne jamais importer `database` depuis `common`/`voice`. Tests : `sqlite.integration.spec.ts`, `portableEntities.spec.ts`. |
| `utils/remoteApiAuth.ts` (2026-10-18) | `remoteApiAuthHeaders()` : en-têtes d'identification des appels **serveur** vers l'API de données distante des modules `-remote` (ChainTradingDataAPI). `REMOTE_API_KEY` (clé `api-access` à scopes, envoyée en `X-API-Key`) en priorité ; à défaut l'ancien `TECH_TOKEN` en `Authorization: Bearer` (un avertissement par processus — repli de bascule, inopérant dès que l'API distante change son secret JWT) ; sinon aucun en-tête. Utilisé par `RemoteEventFeedPollerService` et les services `-remote` / `CandleFetchService` / `RemoteIngestionSourceProvider` de vx-private. Jamais côté navigateur. |
| `utils/throttledFetch.ts` (2026-09-22) | Protection générique pour tout appel HTTP sortant vers une API tierce (surtout les API gratuites/free-tier, qui imposent presque toujours un quota strict) : espacement minimal entre deux appels par `sourceId` + backoff exponentiel avec jitter sur 429/5xx, respecte l'en-tête `Retry-After` quand le transport peut le fournir. Ne jette jamais — `throttledFetchJson(sourceId, url, opts)` renvoie `{ data, stale, status, rateLimited }`. `opts.init` (2026-09-23) : méthode/en-têtes/corps pour le transport `fetch` par défaut (POST, en-tête d'auth). `opts.transport` est un point d'injection optionnel (`(url, signal) => Promise<{status, body, retryAfter?}>`) pour un appelant qui a déjà son propre transport testable (ex. les collecteurs `market-data`) au lieu du `fetch` réel par défaut. `resetThrottleBuckets()` (tests uniquement) vide l'état interne. Généralisé à partir de `market-data/utils/fetchJson.ts`, qui délègue maintenant ici et garde uniquement sa table d'intervalles par source et sa signature historique `RequestInit`. |
| `utils/rateLimitLedger.ts` (2026-09-22) | Ledger PROACTIF générique : plusieurs fenêtres nommées (`kind: 'rolling'` glissante en ms, ou `'calendar-day'` alignée sur minuit UTC) et plusieurs compteurs nommés par fenêtre (ex. `requests`, `tokens`), chacun optionnellement plafonné — sert à vérifier/décrémenter un budget **avant** l'appel (ex. router vers un autre credential plutôt que de déclencher un vrai 429). `rollRateLimitLedger`, `isUnderRateLimitLedger` (avec marge de sécurité `marginPct`), `applyRateLimitLedgerUsage` — toutes pures, l'appelant persiste lui-même l'état renvoyé (`RateLimitLedgerState`, sérialisable JSON). Généralisé à partir du ledger RPM/RPD/TPM/TPD de `llm-proxy/llmProxyRateLimitUtils.ts`, qui délègue maintenant ici en interne (signature externe inchangée — `LlmProxyCredentialService` et le schéma DB de `LlmProxyCredentialEntity` n'ont pas bougé). Toute nouvelle intégration avec un quota documenté de type "N requêtes/minute ou /jour" peut réutiliser ce fichier directement plutôt que de re-dériver la même logique de fenêtre glissante/calendaire. |
| `utils/CrossEnvDbConnection.ts` | Plumbing générique de connexion cross-environnement pour les actions admin de publication prod→preprod (ce n'est pas une classe injectable, un ensemble de fonctions exportées). `parseEnvFile(path)` (parseur minimal `KEY=VALUE`), `buildTargetConfig(envFilePath, certBaseDir)` (config `pg` depuis les variables `DB_*`, gère `DB_SSLMODE`/`DB_SSLROOTCERT`), `poolRunner(pool)` (adapte un `Pool` `pg` — dont `.query()` résout un `QueryResult`, pas un tableau — au contrat `Runner` que `DataSource.query()` respecte déjà nativement), `openTargetPool(dataSource, envFilePath, certBaseDir)` (ouvre le pool cible, refuse si host+database résolvent vers la connexion `dataSource` courante — protection contre une instance preprod qui publierait sur elle-même), `assertProductionEnvironment()` (2026-09-08 — lève une `BadRequestException` si `process.env.APP_ENV !== 'prod'`, à appeler en tout premier dans `preview()`/`publish()` : contrairement à `openTargetPool`, qui ne protège que contre l'auto-ciblage, celle-ci garantit que l'action ne peut être **déclenchée** que depuis le process prod lui-même, même via un appel direct de l'API qui contournerait le bouton désactivé côté front). **Postgres uniquement** (pool `pg` vers un autre environnement ; sans objet avec SQLite). Extrait de `workshop/services/GraphCrossEnvPublishService.ts` (module applicatif, historiquement le premier consommateur) pour être réutilisé par `cms/services/CmsCrossEnvPublishService.ts` sans dupliquer cette logique sensible (SSL, parsing de `.env`) — toute nouvelle action de publication cross-environnement doit s'appuyer dessus plutôt que la réécrire. |
| `utils/crossEnvBackup.ts` (2026-12-31) | Instantané de ce qu'une publication prod → preprod va remplacer. `resolveCrossEnvBackupDir(domain)` : `PUBLISH_BACKUP_DIR` (absolu), sinon `<APP_DATA_DIR>/backups`, sinon `<journaux>/backups` ; refuse un dossier sous `SHARED_DIRECTORY`, que nginx sert (`/images/graphs`). `writeCrossEnvBackup(domain, name, snapshot)` l'écrit en 0600 dans un dossier 0700 et rend son chemin. Utilisé par `cms`, `user` (paliers), `commerce` et les publications de l'app. |
| `utils/csv.ts` (2026-12-31) | Exports CSV : `csvCell(value)` met chaque cellule entre guillemets et empêche un tableur de la lire comme une formule (`=`, `+`, `-`, `@`, même après des espaces invisibles ou après un séparateur placé dans le texte : un Excel français découpe sur `;`) ; `neutralizeFormula(text)` pour un export qui garde ses propres guillemets (texte seulement : un nombre négatif serait marqué aussi). Même fichier côté front (`react/common/utils/csv.ts`). |
| `utils/streamingResponse.ts` (2026-11-04) | Ouverture d'une réponse **streamée** longue (NDJSON ou SSE) derrière des intermédiaires qui retiennent le début du flux. `openStreamingResponse(res, { format: 'ndjson' \| 'sse', contentType?, padding? })` pose `Cache-Control: no-cache, no-transform` + `X-Accel-Buffering: no`, envoie les en-têtes (`flushHeaders`), écrit un **bourrage** aléatoire d'environ 16 Ko (`buildStreamPadding`, `STREAM_PADDING_BYTES` = 12 Ko avant base64 ; ligne NDJSON `{"type":"pad","d":…}` ou commentaire SSE `: …`, ignorés des clients) puis renvoie `write(chunk)` (écriture + flush, sans effet une fois la réponse terminée). Pourquoi : un intermédiaire (Cloudflare soupçonné ; un enchaînement nginx simple a été écarté en reproduction locale) peut garder les petits premiers écrits jusqu'à un certain volume — le navigateur reçoit alors les en-têtes très tard, ou jamais avant le 524 (~125 s), alors que le serveur a tout vidé tout de suite. Les événements et la pulsation restent à l'appelant (forme propre au protocole). Consommateur : TradeKong (`StrategiesController`). **À valider** sur le flux réel : sans effet constaté (en-têtes encore tardifs), retirer le bourrage (`padding: false`) plutôt que de le garder. Tests : `utils/streamingResponse.spec.ts`. |

## Authentification (port)

`common/auth/` découple l'authentification du module `user` : un module public n'a besoin que du port.
L'AppModule importe `AuthCoreModule.forRoot()` (voir « Plugins » pour le fournisseur `user`).

| Classe | Rôle |
| --- | --- |
| `AuthPort` / `AUTH_PORT` | Contrat : `mode: 'users' \| 'anonymous'`, `resolveToken(token): Promise<AuthPrincipal \| null>` et, facultatif, `resolveRequest(req)` (principal accordé sans jeton : mode local de confiance). |
| `AuthPrincipal` | `{ id, admin, kind: 'user' \| 'admin-token' \| 'local-trust' }` posé dans `req.user`. |
| `AnonymousAuthProvider` | Mode `anonymous` : seul identité = admin via `ADMIN_TOKEN` (comparaison à temps constant, principal `{ id: 0, admin: true, kind: 'admin-token' }`). `ADMIN_TOKEN` vide ou < 32 caractères ⇒ warn au démarrage et admin désactivé. Avec `LOCAL_TRUST=true`, `resolveRequest` accorde `{ id: 0, admin: true, kind: 'local-trust' }` aux requêtes locales (voir ci-dessous), et seulement avec la session d'interface quand `LOCAL_UI_BOOT_ANCHOR` est posé (« Session d'interface locale »). |
| `GlobalAuthInterceptor` | Intercepteur global (`APP_INTERCEPTOR`). Commence TOUJOURS par `resetRequestIdentity(req)` (avant le retour `@Public()`) : tout `user`/`uid` fourni par le client dans body, query ou params est supprimé, puis seul `req.user` (posé par le serveur) est recopié. Ignore ensuite `@Public()`, idempotent si `req.user` existe. Mode `users` : token obligatoire (comportement de l'ancien `AuthInterceptor` de `user`). Mode `anonymous` : sans token la requête passe, avec le principal de `port.resolveRequest` s'il y en a un, sinon sans `req.user` ; token invalide ⇒ 401. Pose `req.user` + `uid`/`user` dans body/params/query. |
| `RequireUserInterceptor` | Routes propres à un utilisateur : 401 si pas de `req.user` ou `kind` `admin-token` / `local-trust` (donc 401 en mode anonyme). |
| `RequireAuthInterceptor` | Tout principal authentifié (user **ou** admin-token) : équivaut à l'ancien `AuthInterceptor` en mode `users`, seul l'admin passe en mode `anonymous`. |
| `AdminOnlyInterceptor` | (existant) exige `req.user.admin`. |
| `authUserId(req)` (`auth/authRequest.ts`, 2026-10-20) | Id du principal authentifié (`req.user.id`, posé par `GlobalAuthInterceptor`) ; lève une `SecurityException` 401 sans principal. À utiliser dans les controllers derrière l'intercepteur d'auth plutôt que `(req as any).user.id`. |
| `auth/requestIdentity.ts` | `scrubClientIdentity(req)`, `applyUserIdentity(req, principal)`, `resetRequestIdentity(req)`, `ownQuery(req)`. Sous **Express 5** `req.query` est un getter qui re-parse l'URL à chaque accès : les écritures y étaient perdues et `@Query('uid')` lisait la valeur du client (IDOR, ex. `trading` `SmcBacktestController.listRuns`). `ownQuery` remplace `req.query` par une propriété propre et modifiable. Utilisé par `applyPrincipal`/`ensureRequestMembers` et ré-exporté par les intercepteurs du module `user`. Test bout en bout : `auth/requestIdentity.http.spec.ts`. |
| `AuthCoreModule.forRoot({ imports?, provider? })` | Module global : fournit `AUTH_PORT` (provider par défaut `AnonymousAuthProvider`), `GlobalAuthInterceptor`, `AdminSessionController` et `LocalUiSessionController`. |
| `@ApiScope(scope)` / `SERVICE_KEY_AUTH` (`decorators/ApiScope.ts`, `auth/ServiceKeyAuth.ts`) | Clés de service (machine à machine), facultatives. Une route de **lecture** marquée `@ApiScope('tradingplatform:read')` accepte, en plus du jeton utilisateur, une clé API portant ce scope, si un module fournit `SERVICE_KEY_AUTH` (`ServiceKeyAuthenticator`, fourni par `api-access`). `GlobalAuthInterceptor` consulte le fournisseur avant le jeton Bearer, uniquement sur ces routes : clé admise ⇒ `req.servicePrincipal = { kind: 'service', scope, tenantId, keyId }` et **pas de `req.user`** (`RequireUserInterceptor` et toute route par utilisateur restent fermées ; `servicePrincipalOf(req)` pour le lire) ; clé invalide ⇒ 401, scope absent ⇒ 403. Sans fournisseur, le décorateur ne change rien. Jamais sur une route d'écriture, d'admin ou par utilisateur. |

Variable d'environnement : `ADMIN_TOKEN` (>= 32 caractères) — clé admin en mode anonyme, envoyée en `Authorization: Bearer`.

### Jetons API et sessions humaines (`interceptors/`, 2026-11-10)

Un « jeton API » utilisateur (JWT `aud=api`, `sid=0`, sans expiration) passe l'authentification comme une session. Le module `user` marque `req.user` (voir `user/README.md`, sessions humaines) : `isApiToken === true` pour un jeton API, `isHumanSession === true` (et `kind: 'user'`) pour une vraie session. Deux intercepteurs **duck-typés** (aucun import de `user`) exportés par `interceptors/index.ts` refusent le jeton API sur les routes critiques, avec UN corps uniforme `{ statusCode: 403, code, message }` (`PrincipalRefusedException`, jamais de jeton dans le message) :

| Intercepteur | Sens | Passe si | Sinon |
| --- | --- | --- | --- |
| `RequireHumanSessionInterceptor` | **Positif**, échec fermé | `req.user.kind === 'user'` avec un `id` entier positif ET `isHumanSession === true` (booléen strict) ET `isApiToken !== true`, sans `req.servicePrincipal`, `req.mcpPrincipal` ni `req.mcpCredential` à côté (la règle de l'ancien module `interaction`, 2026-11-11, aujourd'hui supprimé ; `isHumanSessionRequest` exporté) | 403 `HUMAN_SESSION_REQUIRED` (jeton API, local-trust, admin-token, clé de service, principal sans marqueur, `'true'` texte, pas d'utilisateur) |
| `RejectApiTokenInterceptor` | **Négatif** | `req.user?.isApiToken !== true` (tout le reste passe, y compris l'absence d'utilisateur) | 403 `API_TOKEN_NOT_ALLOWED` |

Aucun des deux n'authentifie : ils se placent APRÈS l'auth de l'app (auth globale, puis l'intercepteur d'auth/admin de la route : l'ordre dans `@UseInterceptors(AuthInterceptor, RequireHumanSessionInterceptor)` compte ; une requête non authentifiée garde le 401 de la couche d'auth).

Quand utiliser lequel :
- **Positif** pour les routes que seules des personnes connectées utilisent (clés d'échange, ordres, tokens du proxy LLM, clés de fournisseurs). Attention : un principal `local-trust` / `admin-token` n'a pas de marqueur de session et est refusé, tout comme le chemin legacy `AuthInterceptor` seul (sans `AuthCoreModule` + `UserAuthProvider`).
- **Négatif** quand le positif casserait un flux légitime sans session :
  - routes derrière `OptionalAuthInterceptor` (commande/paiement de `commerce`) : le visiteur anonyme (sans jeton) n'existe que sur les apps legacy / en mode anonyme, et un contrôle positif le casserait. Sur une app avec `AuthCoreModule` + un fournisseur `users`, l'intercepteur global répond déjà 401 sans jeton (ces routes ne sont pas `@Public`) : la garde négative n'y écarte que le jeton API statique ;
  - principal `local-trust` (`LOCAL_TRUST=true`, `auth/localTrust.ts`) : `kind: 'local-trust'` n'a pas de marqueur `isHumanSession`, le positif le refuse. Seul consommateur connu : la variante bureau d'AgentHub (application hors de cette base, `shared-modules.desktop.json` lie `llm-client` et `voice`) ; ces modules (routes utilisateur de `llm-client` et `voice`) utilisent donc le négatif ;
  - mode anonyme `ADMIN_TOKEN` (principal `admin-token`) ;
  - toutes les routes **admin d'écriture** (après `AdminOnlyInterceptor`/`AdminAuthInterceptor`, dont les sessions admin passent) : un jeton API d'administrateur ne doit pas pouvoir révéler un secret, réécrire une configuration, créer/supprimer un accès fournisseur, ni déchiffrer.
- Posés ici : `ConfigurationController` (`PUT /configurations`), `ModuleConfigController` (révélation de secret + `PUT`), `CryptController` (`POST admin/decrypt`).

Garde-fou de dérive : `testing/controllerInterceptors.testkit.ts` (sans app ni base, d'après les métadonnées Nest) :
- `routesOf(controller)` énumère les routes (méthode, chemin, intercepteurs de classe puis de route) ;
- `findRouteMismatches(controller, CRITICAL_ROUTES)` vérifie que chaque route listée existe et porte les intercepteurs attendus dans l'ordre ;
- `findUnclassifiedWriteRoutes(controller, CRITICAL_ROUTES, OPEN_ROUTES)` exige que TOUTE route non-GET du contrôleur soit dans `CRITICAL_ROUTES` ou dans `OPEN_ROUTES` (`{ method, path, reason }`, une raison d'une ligne : webhook signé, checkout anonyme, lecture par `POST`…), signale une entrée `OPEN_ROUTES` sans raison, périmée ou doublon, et une route à paramètre déclarée avant une sœur statique qu'elle masquerait (`findShadowedRoutes`, `PUT :id` avant `PUT default-model`). Une nouvelle route d'écriture sans décision fait donc échouer le spec.

Chaque contrôleur concerné a un `*.principal.spec.ts` avec ses listes `CRITICAL_ROUTES` et `OPEN_ROUTES` : une nouvelle route sensible s'ajoute à la première, une exception assumée à la seconde. Tests des intercepteurs : `interceptors/principalGuards.spec.ts`.

### Mode local de confiance (`LOCAL_TRUST`, `auth/localTrust.ts`)

Pour une application de bureau mono-utilisateur : pas de clé à saisir. `LOCAL_TRUST=true` (ou `1`) n'agit que dans `AnonymousAuthProvider` : **sans effet quand le module `user` fournit l'auth** (`UserAuthProvider` n'implémente pas `resolveRequest`). Garanties :

- **Refus de démarrer** : le constructeur du fournisseur lève une erreur si `HOST` (`resolveListenHost`, `0.0.0.0` par défaut) n'est pas une adresse de boucle locale (`127.0.0.1`, `127.x.x.x`, `::1`, `localhost`). Le rejet de `bootstrap()` arrête le processus.
- Une requête est administrateur **seulement si** : l'adresse de la **socket** (`req.socket.remoteAddress`) est une boucle locale (jamais `req.ip` ni `X-Forwarded-For` : `trust proxy` les rend falsifiables) ; aucun en-tête de proxy (`X-Forwarded-*`, `Forwarded`, `X-Real-IP`) n'est présent (un proxy local relaie du trafic distant) ; `Host` est `127.0.0.1`, `localhost` ou `[::1]` sur le port `NODE_PORT` (barre le DNS rebinding) ; avec `APP_ENV=dev` **uniquement**, le port `FRONT_PORT` est aussi accepté (le proxy de Vite peut conserver le `Host` du navigateur ; il n'ajoute aucun `X-Forwarded-*` tant que `xfwd` n'est pas posé — ne pas l'activer, sinon la requête est refusée) ; le **contexte navigateur** est celui de l'application : sans `Origin`, `Sec-Fetch-Site` est absent (client non navigateur : curl, natif) ou vaut `same-origin`/`none` ; avec un `Origin`, c'est une origine `http(s)` de boucle locale **égale à celle de l'application** (même hôte:port que `Host`) ou listée dans `CLIENT_ORIGINS` (avec `APP_ENV=dev`, le port `FRONT_PORT` aussi). Sont donc refusés : `Origin: null` (iframe `sandbox`), une autre origine de boucle locale (serveur de dev d'un agent, aperçu de projet), `tauri://`, et un `fetch` `same-site`/`cross-site` sans `Origin` autorisé — une page servie depuis cette machine ne devient pas administrateur (durcissement, revue de sécurité 2026-10 : auparavant toute origine de boucle locale, sur n'importe quel port, ou aucune origine, était acceptée).
- Sinon : comportement anonyme normal (le jeton `ADMIN_TOKEN` reste accepté). Le principal est `kind: 'local-trust'` : `RequireUserInterceptor` le refuse comme `admin-token`.
- `GET /api/v1/admin-session` renvoie alors `mode: 'local-trust'` (le front masque la saisie de clé et le bouton de déconnexion).
- **Limite** : ces contrôles écartent les pages web, pas un **processus local** (un agent que l'app fait tourner, un script, le processus d'un autre compte du poste) : une connexion TCP de boucle locale ne porte pas l'uid du client, et un client non navigateur n'envoie ni `Origin` ni `Sec-Fetch-Site`. D'où la session d'interface ci-dessous, que la coquille de bureau exige.

Helpers purs exportés : `allowedHostPorts`, `isLocalTrustEnabled`, `isLoopbackAddress`, `isLoopbackListenHost`, `assertLocalTrustHost`, `isLocalHostHeader`, `isLocalOrigin`, `allowedLocalOrigins`, `isTrustedBrowserContext`, `isLocalTrustRequest`. Tests : `auth/localTrust.spec.ts` (matrice socket × `Host` × `Origin` × en-têtes de proxy), `auth/localTrust.http.spec.ts` (Nest + supertest, `trust proxy` actif, refus au démarrage avec `HOST=0.0.0.0`).

### Session d'interface locale (`LOCAL_UI_BOOT_ANCHOR`, `auth/localUiSession.ts`)

Avec `LOCAL_TRUST=true` **et** `LOCAL_UI_BOOT_ANCHOR` (64 hex), une requête n'est l'administrateur local que si elle passe **tous** les contrôles ci-dessus **et** porte la session d'interface (`X-Local-Session`), un secret que seule la fenêtre de l'app détient. Exigée pour **tout** principal `local-trust` (`AnonymousAuthProvider.resolveRequest`, seule source de ce principal : l'intercepteur global, le limiteur de débit et les identités d'app qui appellent `port.resolveRequest` en héritent), lectures comprises : pas de liste de routes sensibles qui dériverait. Sans elle : principal anonyme (401 hors routes publiques) ; `ADMIN_TOKEN` reste accepté.

- **Amorçage** : le lanceur (la coquille de bureau, `template/desktop/README.md`) tire à chaque lancement un code d'amorçage (32 octets aléatoires, hex), donne au back **seulement** son SHA-256 (`LOCAL_UI_BOOT_ANCHOR` : pas un secret, il ne permet que de reconnaître le code) et ouvre la fenêtre sur `http://127.0.0.1:<port>/#vx-local-ui=<code>`. Un fragment d'URL n'est jamais envoyé au serveur ni journalisé ; le code n'est écrit ni sur disque, ni dans l'environnement d'un processus, ni dans un journal.
- **Échange** (`POST /api/v1/local-ui/session`, requête locale de confiance seulement) : SHA-256(code) comparé à l'ancre à temps constant (`timingSafeEqual`), puis l'ancre est **oubliée** : un code rejoué ou un second code est refusé (401 identique, journal `interface boot code refused` sans valeur). Réponse : un jeton aléatoire (32 octets, base64url), gardé côté serveur **haché** (SHA-256), en mémoire seulement (un redémarrage repart de zéro).
- **Fenêtre d'amorçage** : l'ancre est oubliée si le code n'est pas échangé dans `DEFAULT_BOOT_WINDOW_MS` (2 min) après que l'app est prête (`onApplicationBootstrap`) : un code qui traînerait (journal, historique) ne sert plus.
- **Vérification** : à chaque requête, SHA-256(jeton) comparé à temps constant à **chaque** jeton vivant (au plus `DEFAULT_MAX_SESSIONS` = 4, le plus ancien sort), sans sortie anticipée.
- **Expiration et rotation** : un jeton vit `DEFAULT_TTL_MS` (12 h) sur l'horloge **monotone** du processus (`performance.now` : en pause pendant la veille sous macOS et Linux, non vérifié sous Windows ; un changement d'heure ne l'allonge ni ne l'écourte). La page le renouvelle toutes les `renewAfterMs` (10 min, `POST …/renew`) : l'ancien passe encore `DEFAULT_GRACE_MS` (60 s, requêtes déjà envoyées), jamais plus que ce qu'il lui restait ; un jeton ne renouvelle qu'une fois (pas de seconde chaîne depuis une copie). Plafond en heure murale : une chaîne vit au plus `DEFAULT_MAX_CHAIN_WALL_MS` (7 jours) depuis l'échange, quels que soient les renouvellements. Jeton perdu ou expiré ⇒ rouvrir l'application (un nouveau lancement, un nouveau code).
- **WebSocket** : inchangé, les sockets du navigateur passent par un ticket à usage unique obtenu en HTTP (donc avec la session).
- **Ce qui ne change pas** : `isLocalTrustRequest` (socket de boucle locale, jamais `req.ip` ni `X-Forwarded-For`, `Host`, `Origin`) reste exigé en plus ; une ancre mal formée sous `LOCAL_TRUST` **empêche le démarrage** (échec fermé, jamais de repli silencieux sur la confiance locale nue).
- **Clients locaux légitimes** : jamais par la confiance locale nue. Un script, une CLI ou un agent présente une clé d'API de l'app (scopée) ; les processus internes ont leur propre lien (un runner : son jeton de lien ; un moteur : le sien) ; la santé (`/api/v1/health`) reste publique.
- **Hors bureau** : facultatif. Sans `LOCAL_UI_BOOT_ANCHOR`, la confiance locale se comporte comme avant (serveur de développement, `./run.sh`). Pour l'essayer avec un back de dev lancé avec `LOCAL_TRUST=true` : `code=$(openssl rand -hex 32)`, `export LOCAL_UI_BOOT_ANCHOR=$(printf %s "$code" | shasum -a 256 | cut -d' ' -f1)` avant de lancer le back, puis ouvrir `http://localhost:<port du front>/#vx-local-ui=$code` (le code s'affiche dans **votre** terminal : à ne lancer ni dans un panneau d'agent ni vers un journal partagé). Un seul onglet reçoit la session (elle n'est jamais passée à un autre document) ; un autre onglet, ou un onglet fermé, demande une nouvelle ancre (redémarrer le back). Le jeton n'est envoyé qu'aux requêtes de **même origine** (front servi par le back, ou proxy Vite) : un front d'une autre origine (`CLIENT_ORIGINS`) ne l'enverrait pas. `./run.sh` ne pose pas l'ancre : un back de dev lancé avec `LOCAL_TRUST=true` reste en confiance locale nue (tout processus local est administrateur) ; proposition : que `run.sh` tire l'ancre et ouvre le navigateur avec le code quand `LOCAL_TRUST` est vrai (non fait, décision attendue).
- **Limites** : contre un processus du **même** compte système, la session ne ferme que le chemin trivial (il lit l'environnement du back par `ps eww` / `/proc/<pid>/environ`, la base, les secrets) ; le port du back reste visible (`lsof`, `netstat`). Sous Windows, WebView2 (Chromium) peut écrire `sessionStorage` sur disque (étape E4 de l'étude d'isolation).

Côté front : `react/common/README.md` (« Session d'interface locale »). Tests : `auth/localUiSession.spec.ts` (échange unique, rejeu, jeton faux ou malformé, expiration sur horloge simulée, rotation et délai de grâce, plafond, ancre mal formée, fournisseur avec et sans ancre, contrôles locaux toujours exigés), `auth/localTrust.http.spec.ts` (bout en bout : requête locale sans session refusée, échange puis admission, rejeu, requêtes non locales, rotation, `ADMIN_TOKEN`, sans `LOCAL_TRUST`), `auth/LocalUiSessionController.principal.spec.ts`.

### Portabilité et dossier de données (`APP_DATA_DIR`, `utils/appDataDir.ts`)

`APP_DATA_DIR` (optionnel) est la racine des données inscriptibles : base par défaut de `SHARED_DIRECTORY` (`<dir>/shared`), de `LOG_DIR` (`<dir>/logs`, `fileLogger.ts` du gabarit) et d'un `DB_PATH` SQLite **relatif** (sinon résolu depuis `back/`). Non défini : comportement inchangé. Une valeur explicite de `SHARED_DIRECTORY`, `LOG_DIR` ou un `DB_PATH` absolu l'emporte. La coquille de bureau le dirige vers le dossier de données de l'OS. Helpers : `resolveAppDataDir`, `appDataSubdir`.

`SystemInfoService` mesure le disque avec `fs.statfs` (Node >= 18.15) sur le volume de `APP_DATA_DIR` (s'il existe), sinon la racine du lecteur courant : aucune commande système, donc identique sous Windows. `DiskAlertService` s'appuie sur lui. Plus aucun `execSync`/`exec` dans `nest/`.

## Flux d'événements serveur (`event-stream/`)

Remplace le polling : le serveur **publie**, le navigateur reçoit sur un seul flux par onglet. Les événements sont surtout
des **invalidations** (`{ topic, type, id?, version?, data? }`, `data` petit : progression, statut) ; le client relit par
REST quand il faut le détail, donc le contrôle d'accès reste celui de l'API. Règle du gabarit : **pas de polling pour une
mise à jour en direct, publier via `EventStreamService`**. Le côté React (`useServerEvents`, `useLiveResource`, `EventStreamClient`) est décrit dans
`react/common/README.md` (« Flux d'événements — `core/events/` »).

### Publier (services, tâches planifiées, workers)

```ts
import { EventStreamService } from '<common>'; // exporté par CommonModule, injectable partout

constructor(private readonly events: EventStreamService) {}

// 1. Invalidation simple. Audience = qui peut recevoir (au moins un champ, sinon personne).
this.events.publish('ocr.document:12', { type: 'status', id: 5, data: { ocrStatus: 'completed' } }, { userId: 3 });

// 2. Événement fréquent : au plus un par clé et par seconde, le dernier gagne.
this.events.publishThrottled(`run:${runId}`, 1000, `tradingbot.run:${runId}`, { type: 'metrics', data: snapshot }, { userId });
```

- `publish(topic, event, audience): void` : sans attente, **ne lève jamais** ; sujet invalide, `type` vide, audience vide
  ou événement > 16 Ko : journalisé et abandonné.
- `publishThrottled(key, intervalMs, topic, event, audience): void` : le premier appel part tout de suite, puis un seul
  événement par intervalle (le dernier appel de l'intervalle).
- **Audience** `{ userId?, tenantId?, admin?: true, public?: true }` : tout champ présent doit correspondre au principal de
  la connexion (`id`, propriété `tenantId`, `admin`) ; `public: true` = toute connexion authentifiée abonnée au sujet.
  **Aucun champ = remis à personne** (pas de diffusion implicite). L'audience filtre la remise ; l'autorisation
  à l'abonnement (ci-dessous) filtre l'accès au sujet : les deux s'appliquent.
- **Sujets** : `<module>.<ressource>[:<clé>]` (`tradingbot.runs`, `tradingbot.run:<id>`, `ocr.document:<companyId>`).
- Un **worker** (`NODE_ROLE=worker`) publie avec le même service, sans contrôleur : l'événement passe par Redis
  (`PUBLISH <PROJECT_NAME>:SSE`) jusqu'aux répliques API qui tiennent les connexions.

### Autoriser un sujet à l'abonnement

```ts
this.events.registerTopicAuthorizer('ocr.document:*', async (principal, { key }) =>
  this.companies.isMember(principal.id, Number(key)),
);
```

`pattern` = sujet exact ou avec `*` (un ou plusieurs caractères ; `key` = le texte capturé). Plusieurs autorisations qui
correspondent : toutes doivent accepter ; une exception vaut refus. Sans autorisation enregistrée, seul le filtre
d'audience s'applique. Retourne une fonction de désinscription. Sujets refusés : listés dans `denied` de l'événement
`ready` ; **403** si aucun des sujets demandés n'est autorisé.

### Producteurs à la demande (données qui ne « changent » pas en base)

```ts
this.events.registerTopicProducer('tradingbot.candle:*', {
  intervalMs: 2000,
  authorize: (principal, { key }) => this.runs.isOwner(principal.id, key), // obligatoire
  produce: async ({ key }) => ({ type: 'candle', data: await this.platform.lastCandle(key) }), // objet, tableau ou rien
});
```

Le producteur démarre sur ce processus à l'arrivée du premier abonné local d'un sujet, s'arrête au départ du dernier ;
un appel par intervalle et par sujet quelle que soit le nombre d'onglets, jamais deux `produce` simultanés pour un
sujet, erreurs journalisées sans arrêter la boucle. Ses événements vont aux seuls abonnés **de ce processus** (pas de
Redis) et n'ont pas de filtre d'audience : `authorize` est l'unique barrière, d'où son caractère obligatoire.

### Recevoir côté serveur (alimenter un état par processus)

```ts
const off = this.events.subscribeRemote('dataIngestion.logs:*', (event, audience) => this.buffer.append(event));
```

`subscribeRemote(pattern, handler): () => void` : le processus reçoit les événements **publiés par les autres processus**
sur les sujets correspondants (sujet exact ou `*` final), avec leur audience, **sans navigateur connecté**. Tant qu'un
abonnement (ou une connexion) existe, le processus reste abonné au transport (Redis : `SUBSCRIBE`) ; un worker qui
n'a ni connexion ni abonnement n'écoute toujours pas. Les événements publiés par le processus lui-même ne sont **jamais**
livrés (pas de doublon : le publieur détient déjà la donnée). Une exception du gestionnaire est journalisée et ignorée.
Sans Redis (transport en mémoire, un seul processus) rien n'arrive jamais : l'état local suffit. Usage : un état en
mémoire propre à chaque réplique qui doit refléter ce que fait un autre processus (tampon de journaux d'ingestion).

### Flux HTTP

`GET /api/v1/events/stream?topics=a.b,c.d:1` (`@Sse`, `@NoTransportCrypt()` : Nest envoie les en-têtes SSE au premier
message). L'authentification est celle de toute requête (Bearer d'un utilisateur, clé admin, `LOCAL_TRUST`) ; sans principal,
**401**. `EventSource` ne sait pas envoyer `Authorization` : le client utilise `fetch` (`HttpService.streamGet`, voir `react/common/README.md`).

| Trame (`event:`) | Contenu |
| --- | --- |
| `ready` | `{ topics, denied, transport }`, première trame |
| `event` | `{ topic, type, id?, version?, data? }` ; `id:` SSE = `<instance>.<seq>` pour `Last-Event-ID` |
| `transport` | `{ state: 'degraded' \| 'ok' }` : Redis configuré mais injoignable (les événements des autres processus manquent ; les clients repassent en polling) puis rétabli |
| `resync` | reprise `Last-Event-ID` impossible (autre instance, tampon de 500 dépassé) : tout relire |
| `expired` | jeton expiré (`exp` du principal ou du JWT), le serveur ferme ; le client rouvre avec un jeton rafraîchi |

Un commentaire `: ping` toutes les 20 s maintient la connexion (Cloudflare coupe vers 100 s d'inactivité).
**Limites** (dépassement journalisé et refusé : 400 ou 429) : 50 sujets par connexion, 10 connexions par principal
(`kind:id`), 16 Ko par événement, tampon de reprise de 500 événements.

### Transport et pannes

Sans `REDIS_URL` : transport en mémoire (une seule instance). Avec `REDIS_URL` : `RedisTransport` s'abonne par
`client.duplicate()` (seulement tant qu'il y a une connexion locale) au canal `${PROJECT_NAME}:SSE` ; le service livre
toujours d'abord à ses propres connexions, donc une panne Redis n'interrompt jamais la remise locale. Redis injoignable
(abonné coupé ou `PUBLISH` en échec) : état `degraded` diffusé aux connexions locales, `ok` au rétablissement ; ioredis se
reconnecte et se réabonne seul. Après un retour à `ok`, relire les ressources (des événements ont pu être perdus).
`useTransport(...)` et `InMemoryBus` permettent de simuler plusieurs instances en test.

### Raccords

- **Limiteur de débit** : le contrôleur porte `@SkipThrottle()` de `@nestjs/throttler` (dépendance de `common`) : une
  reconnexion du flux ne compte pas dans la limite (voir « Limiteur de débit »).
- **Contre-pression** : un client qui ne lit plus fait grossir le tampon de sa socket côté serveur. À chaque trame et à
  chaque pulsation, le contrôleur compare `res.writableLength` à `maxPendingBytes` (1 Mo par défaut) ; au-delà, la
  connexion est détachée du service et sa socket détruite. Le client se reconnecte (backoff) et reçoit `resync` si
  la reprise est impossible. `EventStreamService.connectionCount` donne le nombre de connexions ouvertes du processus.
- **Proxys** (`template/front/nginx.conf`, bloc `back-lb` de `template/scripts/docker-compose.yml`) : `location
  /api/v1/events/` avant `/api/`, avec `proxy_buffering off`, `proxy_cache off`, `gzip off`, `proxy_read_timeout 3600s`,
  `proxy_http_version 1.1` et `Connection ""` (pas de `upgrade`). nginx envoie aussi, pour cette location,
  `Cache-Control: no-cache, no-transform` et `X-Accel-Buffering: no` (`add_header`, après `proxy_hide_header
  Cache-Control` pour ne pas dupliquer celui de Nest). `docker-compose-cloud.yml` ne tamponne pas déjà
  (`proxy_buffering off`, délais de 3600 s sur `/`) : pas de règle dédiée. Les apps reçoivent ces fichiers par lien
  (`front/nginx.conf` et `scripts/` pointent vers le gabarit) : vérifier qu'une app n'en garde pas une copie.
- **Cloudflare (Free/Pro)** : coupe toute connexion proxied vers ~100 s — **constaté en reproduction live (2026-10-29,
  TradeKong) : la pulsation `: ping` de 20 s ne suffit PAS à l'éviter**, ni les deux en-têtes ci-dessus (524 reproduit
  à l'identique, à 125 s, avec et sans eux). Rien côté nginx/Cloudflare ne contourne ce palier sur ces plans ; la seule
  parade vérifiée est côté serveur : `EventStreamOptions.cycleMs` (env `EVENT_STREAM_CYCLE_MS`, désactivé par défaut)
  termine proprement une connexion saine avant ce délai — le client la rouvre tout de suite avec `Last-Event-ID` (même
  chemin qu'un redémarrage de back, déjà exercé). À activer uniquement pour un déploiement derrière un tel proxy
  (ex. TradeKong : 80000).
- **Proxy de dev Vite** (`viteConfig.ts`) : `http-proxy` relaie le flux sans le tamponner et Vite n'ajoute aucune
  compression ; la compression est celle du back (écartée par `no-transform`). Aucun réglage requis.
- Options (tests, réglage) : `{ provide: EVENT_STREAM_OPTIONS, useValue: { heartbeatMs, cycleMs, maxTopicsPerConnection, maxPendingBytes, ... } }`.

## Points d'extension (`types/ExtensionPoints.ts`)

Un module consomme une capacité d'un module **optionnel** sans l'importer : le fournisseur enregistre son service sous
le token (`{ provide: TOKEN, useExisting: Service }`) et l'exporte d'un scope global ; le consommateur l'injecte en
`@Optional() @Inject(TOKEN)` et se dégrade sans lui. Un seul fournisseur par token et par projet.

| Token | Interface | Fourni par | Consommé par |
| --- | --- | --- | --- |
| `KEY_VALUE_CACHE` | `KeyValueCache` | `infra` (`InfraModule.forRoot()`) | `user` (voir son README, « Modules optionnels ») |
| `USER_METRICS_SINK` | `UserMetricsSink` | `infra` (Prometheus) | `user` |
| `TIER_PRICING_PROVIDER` | `TierPricingProvider` | `commerce` | `user` |
| `HEALTH_CONTRIBUTORS` | `HealthContributor` (ou tableau) ; un module de plus : `HealthContributorRegistry.register` | `infra` (token) ; `conversation` (registre) | `HealthController` (voir « Santé ») |
| `ACCOUNT_ERASURE_PARTICIPANT` (2026-11-13) | `AccountErasureParticipant` (liste, décorateur `@AccountErasureParticipant()`) | `conversation` (`ConversationAccountErasure`, `ConversationNotifyErasure`, `ConversationLinkErasure`) | `user` (`AccountErasureParticipants`, fermeture d'un compte) |
| `ACCOUNT_PURGE_GUARD` (2026-11-25) | `AccountPurgeGuard { purgeGuardKey; retainedRecords(userId, context?) }` (liste, `@AccountPurgeGuard()`) | `commerce` (`CommerceAccountPurgeGuard`), une app | `user` (`AccountPurgeService`, suppression physique d'un compte, **opt-in par app** — `user_accountPurgeEnabled`, désactivée par défaut — : refusée tant qu'un compte > 0 — conservation **légale**, durable, `ACCOUNT_PURGE_RETAINED_RECORDS` ; un obstacle passager n'en est pas un : `purgeBlockers` ci-dessous) |
| `ACCOUNT_PURGE_PARTICIPANT` (2026-11-25) | `AccountPurgeParticipant { purgeKey; purgeColumnRules?; purgeBlockers?(userId, context?); purgePreview?(userId, context?); beforeAccountPurge?(userId, context?); purgeAccountRows?(userId, manager, context?); afterAccountPurge?(userId, context?) }` (liste, `@AccountPurgeParticipant()` ; tout facultatif), `AccountPurgePreviewLine { key; count?; items? }`, `AccountPurgeContext { adminId }` (dernier argument de **chaque** crochet, gardes compris : l'exécution tourne en arrière-plan après un `202`, sans contexte de requête — `currentRequest()` n'y existe pas) et `AccountPurgeHookFailure` (contrat sans import : un crochet qui échoue APRÈS un effet irréversible hors base lève une `Error` portant `partial: true` et un `code` stable ⇒ `details.partial = true`, compte non supprimé) | `commerce` (et sa règle `commerce_refund.adminId`), `conversation` et `mcp-access` (règles de colonnes de leurs tables seulement : un module partagé classe lui-même ses tables), une app | `user` (`AccountPurgeService` : `purgeBlockers` avant la preuve de l'administrateur — un compte > 0 ou une erreur ⇒ `409 ACCOUNT_PURGE_BLOCKED`, à réessayer —, hors base avant la transaction, dans la transaction avant le filet de sécurité générique, `afterAccountPurge` après la validation, isolé, n'annule rien ; `AccountPurgePreviewService` : `purgePreview`, lignes passées telles quelles à l'aperçu `GET /users/admin/:id/purge-preview`, libellé `user.admin.accountAction.preview.<purgeKey>.<key>` dans la locale de l'app) |
| `USER_CONTACT` (2026-10-27) | `UserContactProvider { emailOf(userId): Promise<string \| null>; localeOf?(userId): Promise<string \| null> }` | `user` (`UserContactModule`, `@Global()`, importé par `UserModule`) | `issue-report` (e-mail de clôture d'un signalement) |

`USER_CONTACT` est le sens inverse des autres : il permet à un module **public** de joindre un utilisateur sans importer
le module privé `user` et sans garder sa propre copie de l'adresse. `emailOf` ne renvoie l'adresse que d'un compte actif
et non supprimé (`null` sinon), `localeOf` sa langue préférée. Sans `user`, le token est absent : le consommateur
n'envoie rien et le dit une fois dans le journal.

**Participants d'effacement de compte** (`ACCOUNT_ERASURE_PARTICIPANT`, 2026-11-13, lot 5.15) : contrairement aux tokens
ci-dessus, une **liste**. Chaque module qui garde des données d'un compte fournit un provider singleton dont la classe porte
`@AccountErasureParticipant()` et implémente `AccountErasureParticipant { erasureKey; beforeAccountDeletion?(userId);
onAccountErased?(userId); sweepAccountData?(userId) }` (`sweepAccountData`, 2026-11-25 : le balayage RGPD profond d'un compte fermé, comptes par table) ; `user` (`AccountErasureParticipants`) les trouve par le `DiscoveryService` de Nest **au moment de
l'appel** (jamais injectés dans `UserService` : un participant peut dépendre de `UserService` sans cycle), un appel isolé par
participant (un échec est journalisé — clé et code d'erreur seulement — et tracé `user.account.erasure.participant` en
`violation`, sans bloquer les autres ni la fermeture). `beforeAccountDeletion` : avant l'anonymisation de la ligne (après le
crochet unique `ACCOUNT_DELETION_HOOK` de `commerce`, inchangé) ; `onAccountErased` : après, et de nouveau quand le balayage
RGPD atteint un compte fermé plus tôt — d'où l'**idempotence** exigée. Fourni par `conversation` (`ConversationAccountErasure` et ses deux
autres participants : `forgetUser`). Sans `user`, rien ne les appelle.

## Plugins

`common/plugins/NestModulePlugin.ts` définit le descripteur que chaque module lié peut exporter (`<module>/plugin.ts`, export `plugin`) :

```ts
interface NestModulePlugin<TOptions = never> {
  id: string;
  module?: Type | DynamicModule | ((options: TOptions) => DynamicModule); // module, ou fabrique
  modules?: (Type | DynamicModule)[];  // autres modules du même dossier, enregistrés après `module`
  order?: number;                       // défaut 100 (DEFAULT_PLUGIN_ORDER) ; croissant ; égalité = ordre de shared-modules.json
  auth?: AuthCoreOptions;               // au plus un plugin ; remplace le fournisseur anonyme
}
```

- **Génération** : `link-shared.mjs` écrit `src/modules_shared/plugins.generated.ts` : `sharedPlugins` (descripteurs, ordre de
  `shared-modules.json`) et `sharedPluginModules = resolvePluginModules(sharedPlugins, pluginOptions)`, la liste à importer dans
  `AppModule`. `pluginOptions` est importé de `src/config/pluginOptions.ts` seulement si ce fichier existe (les apps qui câblent
  à la main, ou dont le fichier généré date d'avant, continuent de marcher telles quelles).
- **Fabrique et options** : l'app fournit `export const pluginOptions: PluginOptions = { '<id>': { ... } }` ; la fabrique reçoit
  `pluginOptions[id]` (`undefined` si absent) et doit appeler `requirePluginOptions(id, options, ['cléRequise'])`, qui lève
  `PluginOptionsError` (« Plugin "<id>" needs options (missing: ...) ») : l'application s'arrête au démarrage avec un message clair.
  Une fabrique est reconnue au fait que ce n'est pas une classe (`class …` dans sa source).
- **Exclusion par l'app** : `pluginOptions[id] = false` désactive le plugin ; `pluginOptions[id] = { excludeModules: ['NomDeClasse', …] }`
  retire des entrées de `modules` (nom de classe, y compris celle d'un module dynamique ; un nom qui ne correspond à rien est une
  erreur explicite au démarrage). Les fabriques reçoivent leurs options sans la clé `excludeModules`. Usage : écarter les tâches
  planifiées d'un dossier multi-modules que l'app n'utilise pas (ex. `tradingplatform` : `PlatformMarketCacheModule`, `MarketDownloadModule`).
- **API** (`plugins/resolvePlugins.ts`) : `sortPlugins(plugins)` (tri stable par `order`), `pluginModules(plugin, options)`,
  `resolvePluginModules(plugins, options)`, `requirePluginOptions(id, options, requiredKeys)`, `PluginOptionsError`.
- **Règle des bibliothèques** : un module que d'autres modules importent eux-mêmes (dépendance) n'a **pas** de plugin ; il reste
  listé dans `shared-modules.json` (le lien symbolique est ce dont dépendent les imports). **Jamais** de plugin qui appelle un
  `forRoot` qu'un autre module appelle aussi : Nest créerait une seconde instance (services et tâches planifiées en double).
- Exemples : `user/plugin.ts` (fournisseur d'auth `UserAuthProvider`), `voice/plugin.ts` (`{ id, module }`, format historique inchangé).

## Limiteur de débit (`throttle/`)

`CommonModule` enregistre une garde globale (`APP_GUARD`, `CommonThrottlerGuard`, dérivée de `ThrottlerGuard` de `@nestjs/throttler`,
dépendance de `package.base.json`). Elle est **toujours active** depuis le 2026-10-30 (l'interrupteur `common_throttleEnabled` a été
retiré ; une ligne restée en base n'a plus d'effet). Ses budgets se règlent dans l'admin sans redémarrage (lus à chaque requête).

| Clé | Défaut | Rôle |
| --- | --- | --- |
| `common_throttleDefaultLimit` | `300` | requêtes par identité et par fenêtre |
| `common_throttleDefaultTtlMs` | `60000` | fenêtre, en ms |

- **Clés de service** (2026-10-30) : sur une route qui accepte une clé de service (`@ApiScope(scope)`, ou `@ServiceKeyRoute()` que pose
  l'`@ApiCredit` d'`api-access`), une requête dont la clé est **vérifiée** par le fournisseur `SERVICE_KEY_AUTH` (méthode optionnelle
  `verifiedKeyId` : une recherche, rien de décompté, réutilisée ensuite par le fournisseur) n'est pas comptée ici : la limite propre de
  la clé la gouverne (un back consommateur sert tous ses utilisateurs depuis une adresse). Clé absente, inconnue, révoquée, fournisseur
  sans `verifiedKeyId`, ou toute autre route (une route de connexion) : comptée comme d'habitude.
- **Identité** : l'utilisateur authentifié (`user:<id>`) sinon l'adresse IP (`ip:<adresse>`, `req.ip` : voir « IP du client derrière les proxys » ;
  normalisée par `@nestjs/throttler` : un client IPv6 compte par /64, une adresse IPv4 mappée en IPv6 comme l'IPv4). La garde
  s'exécute **avant** l'intercepteur d'auth global (`req.user` n'est donc pas encore posé) : elle résout elle-même le principal par
  `AUTH_PORT` (optionnel : sans port, tout est compté par IP), sans rien écrire sur la requête (`req.user` reste posé par l'intercepteur).
  Jeton absent, inconnu ou rejeté (le `resolveToken` du port qui lève, ex. JWT expiré) : IP. Sans jeton, en mode `anonymous`,
  `resolveRequest` (mode local de confiance) donne `user:0`. Le résultat de `resolveToken` est mémorisé sur la requête
  (`resolveTokenOnce`, `auth/authRequest.ts`) : l'intercepteur ne résout pas le jeton une seconde fois et relève la même erreur. Un contrôleur s'exclut avec `@SkipThrottle()` (le flux SSE `EventStreamController` l'est) ; une route peut
  surcharger la limite avec `@Throttle({ default: { limit, ttl } })`. Les compteurs sont **par route** (la clé de stockage contient
  la classe et la méthode) : un budget de route ne consomme pas celui des autres routes.
- **Budgets des routes anonymes de `common`** (constantes exportées) :

  | Route | Constante | Budget |
  | --- | --- | --- |
  | `POST /api/v1/crypt/session` | `CRYPT_SESSION_THROTTLE` | 30 / min |
  | `POST /api/v1/cookie-consent` | `COOKIE_CONSENT_THROTTLE` | 10 / 10 min |
  | `POST /api/v1/donations/stripe/checkout-session` | `DONATION_CHECKOUT_THROTTLE` | 10 / 10 min |
  | `POST /api/v1/common/bug-report` | `BUG_REPORT_THROTTLE` | 5 / h |

  Les autres routes publiques (`/health`, `/configurations`, `/locales`, `/themes/*`, `/donations/config|quote`) gardent le budget
  `default` ; le plafond des sessions de transport (`common_cryptSessionMaxLive`) est une limite à part, du service.
- **Throttlers nommés** (`ThrottleRegistry`, exporté par `CommonModule`) : en plus de `default`, une app déclare des limiteurs supplémentaires,
  chacun avec ses compteurs, ses en-têtes (`X-RateLimit-Limit-<nom>`, `Retry-After-<nom>`) et sa clé (utilisateur ou IP). Enregistrement
  au démarrage, avant la première requête (constructeur d'un module de l'app, ou `app.get(ThrottleRegistry)` dans `main.ts` avant `app.init()`) :

  ```ts
  registry.register({
    name: 'indicatorSeries',                 // unique ; « default » est réservé
    limit: (ctx) => Number(config.get('blockchainIndicator_throttleLimit') ?? 60), // nombre, ou fonction lue à chaque requête
    ttlMs: 60_000,                           // fenêtre en ms (nombre ou fonction)
    paths: ['/api/v1/indicatorvalues'],      // optionnel : ne s'applique qu'aux chemins commençant par l'un de ces préfixes (casse ignorée)
    skipIf: (ctx) => false,                  // optionnel : prédicat, évalué après `paths`
  });
  ```

  Sans `paths` ni `skipIf`, la règle s'applique à toutes les routes. Les préfixes de `paths` se comparent **sans tenir compte de la casse**
  (chemin de la requête et préfixe passés en minuscules, comme le routage d'Express : `/API/V1/IndicatorValues/…` atteint le même
  gestionnaire que `/api/v1/indicatorvalues/…`, il ne doit donc pas échapper au budget de la règle). Le `skipIf` d'une règle reçoit
  le contexte brut : c'est à lui de comparer sans casse s'il teste un chemin.

  **Identité d'une requête sans utilisateur** (`registry.registerIdentity(resolver)`, 2026-10-30) : un module qui a VÉRIFIÉ un
  identifiant présenté par la requête (clé d'API, runner) la fait compter sous cet identifiant au lieu de son adresse, pour `default`
  et toute règle sans tracker propre — tous les clients d'une machine (ou d'une passerelle Docker) partagent sinon une adresse. Le
  résolveur rend `user:<id>` pour un identifiant qui agit pour un utilisateur (les budgets de cet utilisateur : multiplier les
  identifiants n'en ajoute pas), sinon une clé à lui (comptée sous `id:<clé>`, jamais confondue avec une adresse) ; rien, ou une
  exception (journalisée au plus une fois par minute) : l'adresse. Un utilisateur connecté passe avant. Appelé sur chaque requête
  sans utilisateur, pour chaque budget : mémoriser la vérification sur la requête. Exemple : `agentApiKeyIdentity` d'AgentHub.

  **Clé de comptage propre à une règle** (`tracker?: ThrottleTracker`, optionnel, 2026-10-29) : par défaut une règle compte, comme
  `default`, par utilisateur authentifié sinon par IP. Une règle peut compter par autre chose (clé d'API, runner) :

  ```ts
  // ThrottleTracker = (req: Request, context: ExecutionContext) => string | null | undefined | Promise<string | null | undefined>
  registry.register({
    name: 'mcp',
    limit: 120,
    ttlMs: 60_000,
    paths: ['/api/v1/agenthub/mcp'],
    // Id d'une clé VÉRIFIÉE (cache) — jamais le secret ni une valeur non vérifiée : un client choisirait un seau neuf par requête.
    tracker: async (req) => (await apiKeys.verifiedKeyId(req.headers['x-api-key'])) ?? undefined,
  });
  ```

  La garde l'appelle avant l'intercepteur d'auth (`req.user` n'est pas encore posé) et compte sous `key:<valeur>` (espace distinct de
  `user:`/`ip:`). `undefined`, `null`, `''` ou une exception : repli sur la clé par défaut (utilisateur, sinon IP), jamais une erreur
  500 ; une exception est journalisée au plus une fois par minute et par règle. Seule cette règle est concernée (`default` et les autres
  règles gardent utilisateur/IP) ; un `@Throttle({ mcp: { getTracker } })` de route l'emporte toujours. `registry.trackerOf(name)`
  rend le tracker d'une règle. Comme toute règle, les compteurs restent **par route** (la clé de stockage contient la classe et la
  méthode) : une règle sur plusieurs routes donne un budget par route et par clé, pas un budget commun.

  Comme dans `@nestjs/throttler`, une route surcharge un throttler par nom :
  `@Throttle({ indicatorSeries: { limit: 10, ttl: 60_000 } })`, ou l'ignore : `@SkipThrottle({ indicatorSeries: true })`. Un nom en double, `default`,
  une limite ou fenêtre non positive : erreur à l'enregistrement. Toutes les règles s'appliquent à la fois (une requête doit passer chacune).
- **Stockage** : `FailOpenThrottlerStorage` compte dans Redis (client partagé `RedisService`, script Lua atomique, fenêtre fixe) quand
  `REDIS_URL` est définie, sinon (ou si une commande Redis échoue) dans une table en mémoire du processus : **échec ouvert**, jamais
  de rejet à cause du stockage. Sans Redis et avec N réplicas, la limite effective est N fois la limite configurée.
- **Toujours active (2026-10-30)** : l'interrupteur `common_throttleEnabled` (éteint par défaut jusqu'au 2026-10-29, allumé le
  2026-10-30, puis retiré le même jour) servait aux apps qui déclaraient leur propre `ThrottlerModule` + `ThrottlerGuard` global (chaque
  requête comptée deux fois) : il n'y en a plus dans la flotte (TradeKong et PapangWorkspace ont basculé) ; une app qui en garde un doit
  le retirer. **Une app passe donc sous le limiteur à sa première mise à jour de `common`** : déployer avec elle `TRUST_PROXY` = la
  liste de ses proxys (rôle Ansible `webapp-env-update`) — le comptage par IP lit `req.ip`, qui vaudrait sinon l'adresse du proxy pour
  tous les visiteurs anonymes (un seul budget partagé ; front Cloudflare ou non, même condition ; un utilisateur connecté compte à
  part). `configureHttpApp` l'annonce au démarrage en production quand `TRUST_PROXY` est un nombre de sauts (ou absent : 1). En cas
  de besoin, les budgets se relèvent depuis l'admin (`common_throttleDefaultLimit`, et ceux des règles nommées de l'app) ; les
  `@Throttle` des routes, eux, sont dans le code. Les fournisseurs de `common` (options, stockage) sont limités à `CommonModule` : ils ne touchent pas à
  `ThrottlerModule` de l'app. Une garde de route (`@UseGuards`, ex. `AgentHubApiKeyThrottlerGuard`) n'est pas globale : elle s'ajoute.
- **Bascule d'une app existante** (tâches D9 et D10) : supprimer `ThrottlerModule.forRoot(...)`, `ThrottlerRedisStorage` et
  l'`APP_GUARD ThrottlerGuard` de son `AppModule` (limite/fenêtre dans la configuration). Les `@Throttle()` / `@SkipThrottle()` déjà posés sur les routes continuent de s'appliquer. Les variables
  `THROTTLE_DEFAULT_TTL` / `THROTTLE_DEFAULT_LIMIT` de TradeKong sont remplacées par les clés de configuration.
- **Nouvelle app** : rien à régler (`create-project` écrivait `common_throttleEnabled = true` dans son `defaultConfig.ts` jusqu'au
  2026-10-30 ; une telle ligne, dans une app plus ancienne, est inerte et peut être retirée).

## Redis partagé (`RedisService`)

PERFORMANCE_PLAN.md §7.9 (prérequis au scaling horizontal) : **un seul** client `ioredis`
pour tout le backend — un seul cycle de vie, une seule politique de reconnexion, un seul
signal de santé. Généralise le pattern qu'avait `CryptSessionService` avant cette
évolution (son `initRedis()` ad hoc a été extrait ici à l'identique : mêmes options
`retryStrategy`/`reconnectOnError`/`maxRetriesPerRequest`).

- `getClient(): Redis | null` — `null` quand `REDIS_URL` n'est pas définie (ou si
  `ioredis` n'a pas pu être chargé). **Contrat fail-open obligatoire pour tout
  consommateur** : traiter `null` — et toute commande qui échoue plus tard sur un client
  non-null (panne transitoire) — comme « replier sur un comportement local/mémoire,
  journaliser », jamais comme une raison de faire échouer l'appelant. `RedisService`
  lui-même ne lance jamais d'exception.
- `isConfigured(): boolean` — un client existe (REDIS_URL était définie), sans garantir
  que la connexion est up à l'instant T.
- `isReady(): boolean` — connexion effectivement établie (`status === 'ready'`), pour un
  affichage de santé, pas comme garde par requête.
- `onModuleDestroy()` ferme proprement la connexion (`quit()`).

**Consommateurs actuels** : `CryptSessionService` (sessions de transport — repli mémoire
inchangé), le stockage du limiteur de débit (`FailOpenThrottlerStorage`, voir « Limiteur de débit »),
`SeriesAccessMetricsService` (`nestcommon/blockchainIndicator`, compteurs de détection
`HINCRBY`/HyperLogLog `PFADD`/`PFCOUNT`), et `RedisCacheStore` (a project-specific module,
cache des signaux résolus). Tous suivent le même contrat fail-open : sans `REDIS_URL`,
le comportement est strictement identique à avant l'introduction de Redis dans ce projet.

⚠️ **`REDIS_URL` n'est actuellement définie ni dans `back/.env` ni dans le service `back`
de `scripts/docker-compose.yml`** (alors qu'un conteneur `redis:7-alpine` y tourne) — donc
tout ce qui précède tourne aujourd'hui en mode 100 % dégradé (mémoire locale par
instance), en dev comme potentiellement en prod. Câbler Redis nécessite d'ajouter
`REDIS_URL=redis://redis:6379` (ou l'équivalent du nom de service compose) aux deux
endroits — décision de déploiement, hors périmètre de ce README.

## Rôle d'instance & gating du travail de fond (`InstanceRoleService`)

`NODE_ROLE` sépare les process en deux rôles (voir `ARCHITECTURE.md` §3 de l'app) :

- **`worker`** (défaut) : exécute tout le travail de fond (schedulers, moteurs, workers de run, feeds).
- **`api`** : sert l'HTTP uniquement, à condition que l'application coupe son travail de fond sur ce rôle.
  **Ni `startApp` ni `common` ne suppriment les jobs `@Cron` / `@Interval` / `@Timeout`** : une application
  qui veut un `api` sans travail de fond le fait elle-même, soit en vidant le `SchedulerRegistry` dans
  son `main.ts` (TradeKong le fait), soit par une garde dans chaque handler. Sans l'une des deux, les
  jobs tournent dans les deux processus.

`isWorker()` vaut aussi `true` quand `NODE_ROLE` n'est pas posé (processus unique : dev, bureau) : pour
distinguer « worker d'un déploiement scindé » de « processus unique », lire `NODE_ROLE` explicitement.

`NODE_ROLE=all` est le rôle explicite du processus unique (API + travail de fond) : `isWorker()` vaut `true`, `isApi()` vaut `false`, sans avertissement « non reconnu ». C'est ce que `deploy-full.sh` pose sur `back` avec `BACK_WORKER=off` (pas de conteneur `back-worker`) ; seul `back` gère le schéma (`back-worker` tourne en `DB_SCHEMA_MODE=manual`).

**Convention pour un nouveau travail de fond :**

1. Travail piloté par `@Cron`/`@Interval`/`@Timeout` → gating explicite : soit `main.ts` vide le
   `SchedulerRegistry` sur le rôle `api`, soit le handler commence par `if (this.instanceRole.isApi()) return;`.
2. Travail dans `onModuleInit`/`onApplicationBootstrap`/`setInterval` brut (feeds, boucles) →
   injecter `InstanceRoleService` et `if (this.instanceRole.isApi()) return;`.
3. Exception : quand des clients persistants (WebSocket) ne joignent que le processus `api` derrière le
   répartiteur (AgentHub et ses runners), le travail qui dépend d'eux tourne au contraire dans `api` et le
   worker reste inerte pour ce module (`NODE_ROLE=worker` explicite).
4. **Tâche singleton (non idempotente)** → l'envelopper dans `CronLockService` même avec un seul
   worker : un rolling deploy fait coexister brièvement deux workers. Choix de la primitive :
   - poller réseau / `@Interval` → `runIfDue(key, intervalMs, fn)` (pas de transaction tenue) ;
   - job sans cadence persistée (exclusion seule) → `runExclusive(key, fn)` (bail renouvelé, aucune
     transaction tenue, quelle que soit la durée du job) ;
   - job à cadence (« au plus une fois par N ») → `runIfDue`.

## Validation par observation (`validation/`)

L'utilisateur ne valide pas chaque fonctionnalité à la main : chaque fonctionnalité sensible émet, à ses points de décision et de contrôle, une trace `vtrace(check, outcome, fields)` ; en **dev**, et en **preprod sur opt-in explicite**, ces traces sont écrites en JSONL ; chaque module déclare dans `validation/checks.json` ce que les traces doivent montrer **et les champs qu'elles peuvent porter** ; `scripts/validation-report.mjs` confronte les journaux au registre (`OBSERVED_OK`, `VIOLATION`, `NOT_YET_OBSERVED`) et cherche les fuites de secrets. La règle de travail est dans le `CLAUDE.md` du gabarit (« Validation by observation ») ; ce chapitre est la seule référence technique.

### Activation (fail-closed)
| Variable | Défaut | Effet |
| --- | --- | --- |
| `APP_ENV` | — | `dev` : actif par défaut. `preprod` : actif **seulement** avec `VALIDATION_TRACE=on`. Toute autre valeur (`prod`, `desktop`, `staging`…) ou absence : **inactif**. |
| `VALIDATION_TRACE` | _(vide)_ | `on` : opt-in (obligatoire en preprod) ; `off` ou toute autre valeur : coupé. N'active jamais hors dev/preprod. Sous Jest (`NODE_ENV=test`) : inactif sauf `on`. Un déploiement de production (`deploy-full.sh` avec `back/.env`) ajoute toujours `VALIDATION_TRACE=off` à l'environnement livré et avertit si `APP_ENV` ≠ `prod` (`scripts/lib/validation-guard.sh`). |
| `VALIDATION_TRACE_PER_MINUTE` | `20` (1–1000) | lignes détaillées par (source, `check`, `outcome`) et par minute |
| `VALIDATION_TRACE_MAX_MB` | `20` (1–500) | plafond du fichier du jour (parts par classe ci-dessous) |
| `VALIDATION_TRACE_RETENTION_DAYS` | `7` (1–90) | jours de fichiers conservés |
| `LOG_DIR` / `APP_DATA_DIR` | — | même dossier que `back-<jour>.log` (`fileLogger.ts`) : `LOG_DIR`, sinon `<APP_DATA_DIR>/logs`, sinon `<cwd>/logs` (`back/logs` en dev, `/app/logs` dans l'image) |
| `CRYPT_DB_MASTER_KEY` | — | source (HKDF) de la clé des empreintes ; absente : clé aléatoire par processus |

Front : `VITE_APP_ENV=dev` (sauf `VITE_VALIDATION_TRACE=off`), ou `preprod` avec `VITE_VALIDATION_TRACE=on`.

L'état est lu une fois (premier appel, ou import de `CommonModule`) ; `configureValidationTrace({ env, now, sink, log, checkRoots })` le relit (tests). Inactif, `vtrace` coûte un test booléen : rien n'est évalué (passer `fields` sous forme de fonction quand les calculer coûte), rien n'est écrit, le contrôleur du front n'est pas enregistré.

### API
```ts
// back, hors DI ou dans un service (module partagé : '../common/validation' ; app : 'src/modules_shared/common/validation')
import { vtrace } from '../common/validation';
vtrace('user.login.otp-required', 'ok', () => ({ method: 'email', attempts }));
// injectable (exporté par CommonModule) : constructor(private readonly validation: ValidationTraceService) → this.validation.trace(check, outcome, fields?)
```
- `check` : nom de trace `^[a-z0-9]+([._-][a-z0-9]+)*$`, ≤ 100 caractères, préfixé par le module. Nom ou issue invalide : trace ignorée, un avertissement.
- `outcome` : `ok` (le contrôle s'est comporté comme spécifié), `violation` (non-conformité observée : un bug), `info` (contexte).
- `fields` (optionnel) : objet ou fonction paresseuse. **Seuls les champs que le check déclare (`"fields"` de son `checks.json`) sont gardés**, avec leur type ; une trace qu'aucun check ne déclare perd tous ses champs (un avertissement). `requestId` / `corrId` d'une trace back sont remontés sur la ligne sous forme d'empreinte.
- `ValidationTraceService.enabled` / `isValidationTraceEnabled()` ; `flushValidationTrace()` écrit les résumés en attente (appelé à l'arrêt).
- **Ne lève jamais** : un échec (disque, champ piégé, fonction paresseuse qui lève) est journalisé une fois (`validation trace file disabled (<code>)`, `validation trace dropped (<raison>)`), la trace est perdue, l'appelant continue.

Front (`react/common/utils/validationTrace.ts`) : `validationTrace(check, outcome, fields?, { preLogin? })` ; valeurs simples seulement, champs au nom sensible retirés avant envoi ; ne lève pas, n'attend rien, n'affiche rien. Le back n'accepte que les noms des checks `"sources": ["front"]` qu'aucun check back-only n'utilise, et n'en garde que les champs déclarés ; `preLogin: true` passe par la route publique, réservée aux checks `"preLogin": true`.

Où tracer : aux points de décision et de contrôle d'une fonctionnalité sensible (authentification, argent, exécution, droits, données personnelles, intégrations) — branche refusée, branche acceptée, invariant vérifié (« jamais de session sans OTP ») ; pas dans une boucle chaude sans raison. **Un check `critical`/`high` se prouve par des traces back** : une trace du front (route publique comprise) ne le rend jamais `OBSERVED_OK`.

### Format (`validation-YYYY-MM-DD.jsonl`, jour UTC, fichier 0600, dossier 0700 avec un `.gitignore` `*`)
```json
{"v":1,"ts":"2026-11-11T10:00:00.000Z","app":"myapp","env":"dev","check":"user.login.otp-required","outcome":"ok","source":"back","requestId":"hmac:1f2e3d4c5b6a7980","fields":{"method":"email"}}
```
Résumé d'échantillonnage : `{"v":1,…,"check":…,"outcome":…,"source":…,"kind":"summary","suppressed":37,"windowMs":60000}`. Plafond atteint : une ligne complète `{"v":1,…,"env":…,"check":"validation.trace.capped","outcome":"info","fields":{"traceClass":"front|back|violation","maxBytes":…}}`. La même ligne part au Logger Nest (contexte `validation`, niveau `log`), donc aussi dans `back-<jour>.log`.

### Champs déclarés, puis assainissement : un **filet de sécurité**, pas une garantie
Le contrôle premier est la **liste blanche** du registre : un champ non déclaré n'est jamais écrit, et la relecture du `checks.json` (noms et types des champs) fait partie de la revue de la fonctionnalité. Types : `string` (texte libre, assaini), `number`, `boolean`, `id` (toujours remplacé par son empreinte), ou une liste de valeurs permises (gardées telles quelles, les autres écartées). `"*"` (tout champ simple, clés et valeurs passées au filet) n'est admis que pour un check back-only, avec `fieldsJustification`.

Le filet (`traceSanitizer.ts`) s'applique ensuite à toute valeur non énumérée. Il réduit fortement le risque mais **ne peut pas reconnaître un secret court sans structure** (un mot de passe de 8 caractères ou un code à 6 chiffres sous un nom anodin, un nom propre dans du texte libre ; le domaine d'un e-mail est gardé) : c'est la liste blanche qui l'empêche.
- **nom de champ sensible** — fragments `secret`, `token`, `password`, `passwd`, `passphrase`, `pphrase`, `credential`, `signature`, `mnemonic`, `cookie`, `session`, `bearer`, `authoriz`, `oauth`, `apikey`, `accesskey`, `privatekey`, `cipher`, `recovery`, `seed`, `salt`, `jwt`, `otp`, `hmac`, `csrf`, `xsrf`, `nonce`, `verification`, `cardnumber`, `creditcard`, `cvv`, `proof`, `mfa`, `2fa`, `passcode`, `passkey`, `privkey` ; fin d'un nom d'un seul mot (`smscode`, `pincode`, `backupcodes`, `userpass`) `code(s)`, `key(s)`, `pin`, `pass`, `pwd` ; mots entiers du nom (`newPass` → new, pass) `pass`, `pwd`, `pw`, `mdp`, `creds`, `cred`, `sid`, `sig`, `key(s)`, `auth`, `code`, `pin`, `cvc`, `cvn`, `card`, `cc`, `pan`, `phrase`, `iv`, `entered`, `verify`, `verifier`, `challenge`, `answer`, `tan` (exceptions exactes : `statusCode`, `errorCode`, `httpCode`, `reasonCode`, `countryCode`, `currencyCode`, `languageCode`, `localeCode`) : `[redacted:<longueur>]` pour une chaîne, `[redacted]` sinon ; booléens et `null` passent ;
- **donnée personnelle** — fragments `email`, `phone`, `iban`, `firstname`, `lastname`, `fullname`, `surname`, `nickname`, `username`, `birth`, `street`, `postal`, `zipcode`, `address`, `ipaddr`, `clientip`, `remoteaddr`, `userip` ; mots `ip`, `ips`, `addr`, `tel`, `mobile`, `name`, `dob`, `login`, `ssn`, `zip`, `city`, `lat`, `lng`, `imei`, `bic` : empreinte (corrélation possible, valeur jamais) ;
- **code à usage unique** : 4 à 8 chiffres sous un nom évocateur (`verification`, `entered`, `confirm`, `challenge`, `digits`, `response`, `answer`, `otp`, `code`, `pin`, `tan`) : masqué ;
- **valeur qui ressemble à un secret ou à une donnée personnelle**, où qu'elle soit dans la chaîne, examinée telle quelle, normalisée NFKC (pleine chasse), décodée `%xx`, sans caractères invisibles : JWT, `Bearer …`, `Basic …`, bloc PEM, identifiants dans une URL, `password=…` / `token: …` / « password X », jeton Telegram, préfixes connus (tous ceux du registre `validation/secret-formats.json`, puis les tiers `sk-`, `pk_live_`, `rk_live_`, `AIza`, `github_pat_`, `xapp-`, `npm_`, `SG.`, `AKIA`… et ceux de `utils/redactPath.ts`), hex ≥ 12 (chiffres et lettres), base32 ≥ 16, ≥ 16 chiffres, numéro de carte (Luhn, 13–19 chiffres, espacés ou non, chaîne ou nombre), base64 ≥ 20 aléatoire, ≥ 10 caractères mêlant majuscules, minuscules et chiffres, clé minuscule ≥ 16 avec chiffres, lettres ≥ 12 sans voyelles, adresse IPv4/IPv6, numéro de téléphone international (`+33 6 12 34 56 78`), suite de 11 mots courts (phrase de récupération, aussi jointe par `-`, `_`, `.`, en majuscules ou numérotée), « pseudo-e-mail » (`Summer@abcd1234`) : la chaîne entière devient `hmac:<16 hex>;len=<n>` ;
- au-delà de **1 Kio**, une chaîne est remplacée par son empreinte sans être examinée (aucun motif ne tourne sur une entrée longue : pas de ReDoS) ;
- e-mails réels masqués (`maskEmailAddresses` : `j***@example.fr`), caractères de contrôle C0/C1 remplacés, caractères invisibles et de direction (bidi) retirés ;
- types simples seulement : objet imbriqué → `[object]` (jamais sérialisé), `Error` → `[error]`, `Date` → ISO ; plafonds : ≤ 24 champs (`_droppedFields` compte le reste), clé ≤ 48 (une clé qui ressemble à un secret est écartée), chaîne ≤ 200, ligne ≤ 4 Kio (sinon `fields: { "_truncated": true }`) ;
- **empreintes** : HMAC-SHA-256 tronqué à 16 hex, sous une clé dérivée (HKDF) de `CRYPT_DB_MASTER_KEY`, du projet et de l'environnement, jamais écrite nulle part — stable entre redémarrages et entre processus **seulement si `CRYPT_DB_MASTER_KEY` est défini** ; sinon clé aléatoire par processus (une même valeur n'a pas la même empreinte dans `back` et `back-worker`, ni après un redémarrage). Sans la clé, une empreinte de date de naissance ou de téléphone ne se retrouve pas par énumération ;
- jamais de corps de requête ni de réponse.

Preuves : `traceSanitizer.spec.ts` (jeux `MUST_NOT_LEAK` et `MUST_STAY_HIDDEN` de `secretFixtures.testkit.ts`, construits à l'exécution ; 500 tirages base64 ; entrées hostiles de 100 Ko et 1 Kio en moins de 100 ms ; empreintes non réversibles sans la clé), `validationTrace.spec.ts`, `ValidationTraceController.spec.ts`. Les détecteurs de l'analyseur sont un sous-ensemble de ce que le filet retire (à garder alignés).

### Registre des formats de secrets (`validation/secret-formats.json`)

Liste **unique** des secrets à préfixe émis par les apps et bibliothèques VX : préfixe, alphabet (`base64url`, `base62`, `hex`, `keyText`), longueur, entropie minimale attendue (bits par caractère, mesure de gitleaks), jetons OAuth `<préfixe>at_|rt_|cs_` de `mcp-access`, passage dans les URL, et **où il est émis** (dépôt, fichier). Les identifiants publics à préfixe (`cmp_`, `dcr_`) y sont listés à part : ce ne sont pas des secrets.

- **Lecteurs** : `validation/secretFormats.ts` (vue typée, contrôlée au chargement ; exports `SECRET_FORMATS`, `SECRET_FORMAT_PREFIXES`, `URL_SECRET_PREFIXES`, `secretFormatOf`, `secretFormatPattern`), donc le filet des traces (tous les préfixes) et `redactPath` (formats `inUrl`) ; l'analyseur de fuites des journaux (`template/scripts/lib/validation-logs.mjs`) ; les règles gitleaks de chaque projet (`template/scripts/gitleaks-config.mjs`, README du gabarit, « Secret scanning »). Aucun autre fichier ne liste un préfixe d'app.
- **Nouveau secret à préfixe** : une entrée dans le JSON, dans le même changement que le code qui l'émet ; les projets reçoivent la règle gitleaks au prochain `update_common.sh`.
- **Secret d'un tiers, reconnu par sa forme** (`thirdPartyShapes` : jeton de bot Discord, jeton d'accès Meta `EAA…`) : identifiants que l'hôte stocke sans les émettre, sans préfixe `<minuscules>_`, donc hors de `formats` (le préfixe y est validé). Une entrée = `id`, `provider`, `regex` (syntaxe commune à RE2 et JavaScript, **sans look-around** : `(?<=`, `(?<!`, `(?=`, `(?!` et les groupes nommés sont refusés au chargement ; **un seul groupe** = le secret ; une borne est `\b`, ou des caractères consommés `(?:^|[^…])` avant et `(?:[^…]|$)` après, comme le jeton Meta : 80 caractères alphanumériques au moins, jamais au milieu de base64), `minEntropy` (même mesure, sous le minimum de tirages aléatoires de la forme la plus courte ; un faux positif est au-dessus du seuil : comparaison `>` de gitleaks), `keywords` (préfiltre gitleaks, peut être vide), `fakeAfter` (ce qui précède le marqueur d'une fausse valeur : `EAAFAKE…`). Lecteurs : `secretFormats.ts` (`SECRET_SHAPES`, forme contrôlée au chargement), `gitleaks-config.mjs` (règle `vx-<id>` + liste d'autorisation des fausses valeurs), `validation-logs.mjs` (détecteur de fuite, gravité `high`). Les mêmes formes sont masquées par `maskKnownSecrets` du module `conversation` (cadre des connecteurs du cœur).
- **Valeur volontairement fausse écrite en clair** (spec, doc) : le marqueur `FAKE` ou `EXAMPLE` juste après le préfixe (`tk_FAKE…`). Seul le scanner du dépôt l'accepte ; le filet des traces la masque comme une vraie. Dans une spec, préférer une valeur construite à l'exécution (`secretFormatFixtures()` de `secretFixtures.testkit.ts` : une valeur aléatoire par format et par jeton OAuth).

Preuves : `secretFormats.spec.ts` (formes de tiers : regex, seuil d'entropie, texte ordinaire ignoré, entrée mal formée refusée ; chaque format reconnu, clé et jeton OAuth disjoints par la longueur, seuils d'entropie sous 2 000 tirages et au-dessus des valeurs bouche-trou, chaque préfixe masqué par le filet même suivi de 10 lettres, jetons `inUrl` caviardés par `redactPath`, registre mal formé refusé).

### Volume et rétention
- Échantillonnage par (source, `check`, `outcome`) : au plus `VALIDATION_TRACE_PER_MINUTE` lignes détaillées par minute, ensuite seulement comptées ; une ligne `kind: "summary"` en fin de fenêtre, au premier appel suivant ou à l'arrêt. Le front a en plus un budget **par client** (utilisateur, sinon IP ; 5 lignes par minute et par check/issue), gardé en mémoire sous forme d'empreinte, jamais écrit.
- Parts du plafond du jour : le **front** ≤ 25 % (ses propres octets) ; les lignes **back `ok`/`info`** (et le front) s'arrêtent à 85 % du fichier ; les 15 % restants sont **réservés aux violations back**. Chaque classe qui atteint sa part écrit une ligne `validation.trace.capped` (`traceClass`), puis plus rien ce jour-là.
- Rétention : à la première écriture de chaque jour, les `validation-YYYY-MM-DD.jsonl` plus vieux que `VALIDATION_TRACE_RETENTION_DAYS` jours (date du nom) sont supprimés ; aucun autre fichier n'est touché.
- Écriture : une écriture par ligne sur un descripteur `O_APPEND` ouvert avec `O_NOFOLLOW` (un lien symbolique planté est refusé), `fchmod` 0600 ; `back` et `back-worker` partagent le dossier (plafond alors approximatif).
- Git : le dossier de traces reçoit son propre `.gitignore` (`*`) ; `project-docs.mjs` (lancé par `update_common.sh`) ajoute `logs/` et `.validation-cache/` au `.gitignore` d'un projet qui ne les a pas ; l'analyseur avertit sinon.

### Registre : `<module>/validation/checks.json`
Un fichier par module **back** (`nest/<m>/validation/` d'une librairie, `back/src/modules/<m>/validation/` d'une app), y compris pour les traces émises par le front ; mis à jour **dans le même changement** que la fonctionnalité. Schéma : `validation/checks.schema.json` (référençable par `"$schema"`).
```json
{
  "checks": [
    {
      "id": "user.login.otp-required",
      "module": "user",
      "title": "La connexion exige l'OTP",
      "description": "Une session n'est délivrée qu'après la vérification de l'OTP.",
      "scenario": "Un utilisateur se connecte par e-mail et saisit le code reçu.",
      "expect": { "traces": ["user.login.otp-required"], "outcome": "ok" },
      "mustNotHappen": ["user.login.session-without-otp"],
      "fields": { "method": ["email", "sms"], "attempts": "number" },
      "severity": "critical",
      "since": "2026-11-11"
    }
  ]
}
```
- `id` unique dans le projet ; `module` = dossier du fichier ; `expect.traces` : noms `vtrace` qui prouvent le comportement ; `expect.outcome` : `ok` ou `info` ; `mustNotHappen` : `<trace>` ou `<trace>:<outcome>`, une seule occurrence suffit à la violation ; `fields` : la liste blanche ci-dessus (absent = aucun champ) ; `fieldsJustification` : obligatoire avec `"*"` ; `severity` : `critical` | `high` | `medium` | `low` ; `since` : date d'introduction.
- `sources` (défaut `["back"]`) : `"front"` met les noms de trace du check sur la liste blanche du relais ; `preLogin: true` (exige `front`, **refusé pour un check `critical`/`high`**) les accepte aussi sur la route publique. Un nom de trace envoyé par le front ne peut pas servir à un check back-only (refusé par le registre, et retiré de la liste blanche à l'exécution) ; `"*"` est refusé pour un check qui a une source front.
- `optionalGroup` (facultatif) : les checks d'une fonctionnalité OPT-IN d'un module partagé (ex. `anomalies` dans `mcp-access`) portent le même `optionalGroup`. Tant qu'AUCUNE trace d'un check du groupe (même module) n'a jamais été vue, ils sont `OPTIONAL_INACTIVE` (option non activée dans cette app) et ne comptent pas comme `NOT_YET_OBSERVED` ; dès qu'une trace du groupe apparaît (ok, info ou violation), tout le groupe se comporte normalement. Une violation n'est jamais masquée.
- Statut, **par source** : une trace front ne compte jamais pour un check qui ne déclare pas `"front"` (comptée à part : « ignorée ») ; `VIOLATION` si une trace attendue a l'issue `violation` ou si un `mustNotHappen` apparaît — sauf quand ces violations viennent **seulement du front sur un check `preLogin`** (n'importe qui peut les envoyer) : `VIOLATION_TO_CONFIRM`, affiché, jamais bloquant, à reproduire avec une trace back ; sinon `OBSERVED_OK` si une trace attendue **back** a l'issue `expect.outcome` — ou une trace front pour un check `medium`/`low` ; sinon `NOT_YET_OBSERVED` (le cas ne s'est pas encore présenté).
- Découverte : modules liés de `shared-modules.json` (`scripts/lib-roots.mjs`, comme les README) puis modules de l'app ; à l'exécution, le back lit `src/modules_shared/*/validation/checks.json` et `src/modules/*/validation/checks.json` (relus au plus toutes les 30 s ; l'image Docker les embarque comme les `locales`).
- Porte CI : `node scripts/validation-report.mjs --check-registry` (schéma, `module` = dossier, `id` unique, `preLogin` ⇒ `front`, `"*"`, noms partagés front/back-only, types de champs contradictoires) ; dans vx-public, `template/scripts/validation-report.test.mjs` valide tous les `checks.json` du dépôt.

### Analyse : `scripts/validation-report.mjs`
| Commande | Effet |
| --- | --- |
| `node scripts/validation-report.mjs` | dev : `back/logs` du projet |
| `… --preprod` | récupère les traces de preprod en SSH lecture seule (ci-dessous) dans `.validation-cache/preprod/`, puis analyse (`--env preprod`) ; `--no-fetch` : la dernière copie |
| `… --logs <dossier\|archive.tar.gz>` | journaux fournis ; une archive est lue sans `tar` : seuls ses fichiers réguliers `validation-*.jsonl` sont copiés (aucun lien créé), ≤ 300 Mio |
| `… --since 24h` (`30m`, `7d`, `YYYY-MM-DD`), `--env dev\|preprod`, `--only <module>`, `--json` | filtres, sortie JSON |
| `… --follow-up` | seulement les changements depuis la dernière exécution de la même source : statuts, nouvelles violations, nouvelles fuites, checks ajoutés ou retirés (état : `.validation-cache/report-state.json`) |
| `… --show-values` | lignes d'exemple avec leurs valeurs (repassées dans les détecteurs) ; **refusé pour la preprod** (`--preprod`, `--env preprod`, une source sous `.validation-cache/` ou toute ligne lue d'env `preprod`) ; par défaut seuls les **noms** des champs sont affichés |
| `… --check-registry` | valide le registre seulement |

Par check : statut, comptes **par source** (`ok(back)` / `ok(front)`, `info`, `violation`, `must-not-happen`, résumés inclus), traces front ignorées, première et dernière occurrence, 3 lignes d'exemple ; aussi les traces sans check, les plafonds atteints, les lignes illisibles, un `logs/` non ignoré par git. Sortie : `0` ; `1` une `VIOLATION` d'un check `critical`/`high`, une fuite `high` ou un **plafond back atteint dans la période** (lignes `BLOCKING:` ; le plafond de la part front n'est qu'un avertissement, la route publique pouvant le remplir) ; `2` usage ou registre invalide (ou `.validation-cache` lien symbolique) ; `3` récupération preprod ou lecture des journaux en échec.

**Contrôle permanent « fuite de secret dans les logs »** : chaque fichier du dossier de logs (tous les journaux, pas seulement les traces) est parcouru, les lignes longues par tranches de 16 Kio qui se chevauchent : JWT, `Bearer`, jetons préfixés, clé AWS, clé privée PEM, identifiants dans une URL, affectation `password=` / `api_key:`… (`high`), e-mails complets (`high` dans un fichier de traces, `medium` ailleurs), hex 64 et base64 long (`high` dans un fichier de traces, `low` ailleurs : seulement comptés par type). **La valeur n'est jamais affichée** : type, longueur, `fichier:ligne` et, pour une valeur d'au moins 12 caractères, une empreinte HMAC (`hmac:<16 hex>`, clé locale `.validation-cache/fingerprint.key`, 0600), regroupés par empreinte. Tous les motifs sont ancrés et bornés (temps linéaire).

### Preprod : `scripts/fetch-preprod-validation-logs.mjs`
Copie en **lecture seule** les `validation-*.jsonl` des conteneurs `back` et `back-worker` du projet compose de `deploy-full.sh` (`<PROJECT_NAME>-back-<hôte>`), sur chaque hôte de `BACK_HOSTS`, par le canal du déploiement : mêmes variables de `back/.env.preprod` (`BACK_HOSTS` | `BACK_REMOTE_HOST` | `REMOTE_HOST`, `BACK_REMOTE_USER` | `REMOTE_USER`, `BACK_SSH_PORT` | `REMOTE_SSH_PORT`, `BACK_SSH_KEY_FILE` | `SSH_KEY_FILE`, `PROJECT_NAME`, `LOG_DIR` / `APP_DATA_DIR`), puis `docker` sur l'hôte avec cet utilisateur SSH.
- Seules ces clés sont lues (fichier jamais exécuté, valeurs multi-lignes entre guillemets reconnues, valeurs jamais affichées ni exportées) ; chaque valeur doit passer un motif strict, sinon refus (sortie 2) sans la citer.
- Commandes distantes en liste blanche fixe (`REMOTE_COMMANDS`) : `docker ps` filtré par projet compose, `docker exec <conteneur> ls -1 -- <dossier>`, `docker exec <conteneur> tail -c <octets> -- <dossier>/validation-YYYY-MM-DD.jsonl` ; arguments vérifiés (aucun `..`) puis entre apostrophes ; aucun autre fichier (ni `.env`, ni `back-*.log`), aucune écriture distante, aucun `sudo`.
- `ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10`, aucune redirection (`ForwardAgent=no`, `ClearAllForwardings=yes`…), environnement minimal (`PATH`, `HOME`, `USER`, `LOGNAME`, `SSH_AUTH_SOCK`) ; hôte inconnu, clé refusée, hôte injoignable : message clair (sans nom d'hôte), arrêt immédiat, sortie 3.
- Bornes : `--since` (7 j par défaut, ≤ 31 j), `--max-files` par conteneur (8, ≤ 31), `--max-mb` par fichier (20, ≤ 100 ; au-delà, la fin du fichier, première ligne coupée retirée), 300 Mio au total.
- Destination : `.validation-cache/preprod/host<n>/<service>-<k>/` (dossiers 0700, fichiers 0600, `.validation-cache/.gitignore` = `*`, lien symbolique refusé), **remplacée atomiquement** à chaque récupération (copie complète dans un dossier temporaire, puis échange ; un échec laisse la copie précédente). `--dry-run` montre les commandes avec des substituts.
- **Préalables en preprod** : `VALIDATION_TRACE=on` dans `back/.env.preprod` (et `VITE_VALIDATION_TRACE=on` côté front pour ses traces). Les journaux sont dans `/app/logs`, le volume dédié `back_logs` (monté sur `back` et `back-worker` seulement, jamais sur le front, conservé entre déploiements) : **ne jamais pointer `LOG_DIR` vers `/app/shared`**, que le front sert sous `/images/graphs/` (nginx refuse en plus `/images/graphs/logs/`).
- Un projet dont le `back/Dockerfile` est une copie locale qui ne crée pas `/app/logs` obtient un volume neuf possédé par `root` : l'utilisateur `node` ne peut pas y écrire — **échec sûr** (`fileLogger` retombe sur la sortie standard, le puits des traces se désactive avec un avertissement unique, rien n'est écrit ailleurs). Correctif : revenir au Dockerfile du gabarit (lien `config-links.json`), ou une fois sur l'hôte `docker run --rm -v <projet-compose>_back_logs:/logs alpine sh -c 'chown 1000:1000 /logs && chmod 700 /logs'`.
- En dev, des `back-<jour>.log` créés avant ce changement restent en 0644 (le mode ne s'applique qu'à la création ; le fichier de traces du jour est remis en 0600 à chaque ouverture) : `chmod 600 back/logs/*.log` une fois.

### Analyse périodique
- En session : au début de chaque session et à la demande, `node scripts/validation-report.mjs` (ou `--follow-up` pour la seule nouveauté) ; rapporter les `VIOLATION` (critiques et hautes d'abord), les `NOT_YET_OBSERVED`, les plafonds atteints et toute fuite, proposer un correctif. Les valeurs ne sont affichées qu'avec `--show-values`, en dev, sur demande.
- Dans une session Claude Code ouverte : `/loop 30m lance node scripts/validation-report.mjs --follow-up et rapporte les changements` (rien de neuf : « no change »).
- Une routine planifiée distante (`/schedule`) n'a ni les journaux locaux ni la clé SSH : la réserver à une machine qui a les deux (`--preprod --follow-up`), ou utiliser `cron` / `launchd` sur la machine de l'utilisateur avec `--json`.

## Hooks pour une IA
- Pour ajouter un nouveau service transverse, l'exporter depuis `providers` et `exports` afin qu'il soit réutilisable par les autres modules.
- Les DTO/mappers sont situés dans `./dtos` et `./mappers` pour faciliter la sérialisation automatique.
- Pour exposer des variables de configuration d'un module : créer un `configSchema.ts`, un service d'enregistrement, et l'ajouter aux providers du module.
- Pour envoyer un email depuis un autre module : importer `CommonModule`, injecter `EmailService`, appeler `sendEmail(to, subject, html, options?)`.
