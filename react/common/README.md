# Common module

This module contains common services and utils used by other modules.

## Configuration
In tsconfig.app.json, add the following in the compiler options :
    /* Path Resolution */
    "paths": {
      "@/*": ["./src/*"]
    }
In vite.config.ts, add the following :
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },


In App.tsx :
import { PreloaderGate } from '@/modules_shared/common/core/preload/PreloaderGate';

Then embed everything in the PreloaderGate with the needed services :
    <PreloaderGate
    services={[configurationService, localeService, userService]}
    >
        {children}
    </PreloaderGate>

### Loading order — two waves, not fully serial
`Preloader.load()` (`core/preload/Preloader.ts`) resolves `ConfigurationService` alone
first (`add()` always `unshift`s it to the front for this reason), then starts every
other registered service's `init()` **in parallel** — the other services only ever read
config values ConfigurationService sets up, they aren't dependencies of each other
(PERFORMANCE_PLAN.md §1.1). `ready()`/`nb_loaded()`/the single `ready` event stay
correct under concurrent completions (see `Preloader.spec.ts`). If your app doesn't pass
a `ConfigurationService`, everything just loads in parallel from the start.

**Background services** — `preloader.addBackground(service)` (`PreloaderGate` prop `background`, normally fed by `buildPreloadPlan`
from the plugins' `preload: [{ ..., mode: 'background' }]`): started with the second wave, never awaited by `ready()`.

**Keep barrier-blocking services to the strict minimum.** Only put a service in the
`PreloaderGate`/`AppPreloaderGate` `services` array if something renders incorrectly
without its data. `CryptService` in particular should NOT be listed — it self-heals
lazily (`ensureSession()` runs on every wrapped request via `HttpService`), so blocking
the whole app on its handshake buys nothing; call `cryptService.init()` yourself in a
background effect instead (fire-and-forget, its own `init()` never rejects). A service
whose reads are used synchronously by a handful of call sites (e.g.
`BlockchainIndicatorService.getAvailable()`) can similarly be started in parallel with
`ConfigurationService`'s wave-2 batch or right after it resolves, and expose a
`whenReady(): Promise<void>` so only the call sites that actually need the data await
it — see `blockchainIndicator/services/BlockchainIndicatorService.ts` for the pattern
(promise memoized, resolved on both the success AND the failure path so a network error
never hangs a caller forever).

---

## `utils/environment.ts` — détection de l'environnement courant (2026-09-08)

`isProductionEnvironment()` / `currentEnvironmentLabel()` lisent `import.meta.env.VITE_APP_ENV` (variable Vite, définie au build par app — `VITE_APP_ENV=production` en prod, `preprod`/`dev` sinon). **La valeur "prod" côté front est la string `'production'`**, différente de la valeur backend `process.env.APP_ENV === 'prod'` (voir `nestcommon/common/utils/CrossEnvDbConnection.ts#assertProductionEnvironment` côté backend) — ne pas confondre les deux. Utilisé par `EnvBadge.tsx` (app-level, badge d'environnement du header) et par chaque module exposant une copie de données prod→preprod — nommé `AdminCopyProdToPreprod.tsx` par convention (celui du module `cms`, celui du module `workshop` app-level) — pour désactiver leur bouton hors production — un confort d'UX uniquement, la vraie barrière est le garde `assertProductionEnvironment()` côté backend.

---

## `utils/validationTrace.ts` — traces de validation (dev/preprod, 2026-11-11)

`validationTrace(check, outcome, fields?, { preLogin? })` envoie une trace de validation au back (`POST /api/v1/validation/trace`, ou `/trace/public` avec `preLogin`) **seulement** si `VITE_APP_ENV=dev` (sauf `VITE_VALIDATION_TRACE=off`) ou `VITE_APP_ENV=preprod` avec `VITE_VALIDATION_TRACE=on` (`isValidationTraceActive()`) : en production rien n'est évalué ni envoyé. Ne lève jamais, n'attend rien, n'affiche rien ; les champs au nom sensible et les valeurs non simples ne partent pas. Le nom doit être déclaré `"sources": ["front"]` dans le `validation/checks.json` du module back, qui liste aussi les champs gardés ; une trace du front ne prouve jamais un check `critical`/`high`. Registre, assainissement et analyse : `nest/common/README.md`, « Validation par observation ». Tests : `utils/validationTrace.spec.ts`.

---

## `utils/csv.ts` — cellules CSV sans formule (2026-12-31)

`csvCell(value)` et `neutralizeFormula(text)`, mêmes règles que `nest/common/utils/csv.ts` : à utiliser pour tout export dont une cellule vient d'un
formulaire ou d'une requête (un tableur exécuterait `=HYPERLINK(…)`, en début de cellule comme après un séparateur `;`, `,`, tabulation ou saut de ligne).

## `utils/preloadReload.ts` — rechargement unique après un déploiement

Un onglet ouvert avant un déploiement peut demander un chunk lazy que le nouveau déploiement a supprimé : Vite émet alors
`vite:preloadError`. `installPreloadErrorReload({ target, storage, reload, schedule? })` (appelé par `main.tsx` du gabarit avec
`window`, `sessionStorage` et `window.location.reload`) recharge **une seule fois** pour récupérer le nouvel `index.html`.
Garde anti-boucle : la clé `vite-preload-reloaded` de `sessionStorage` (`claimPreloadReload` / `releasePreloadReload`) ; elle est
effacée 5 s après un chargement sans erreur, pour que le déploiement suivant ait sa propre tentative. Stockage indisponible
(mode privé) : pas de rechargement (pas de boucle possible). Tests : `utils/preloadReload.spec.ts`.

## PWA — `pwa/` (installation de l'application)

`pwa/hooks/usePwaInstallPrompt.ts` (`canInstall`, `isIos`, `isInstalled`, `prompt`), `pwa/types.ts` (`PwaConfig`) et
`pwa/components/PwaInstallButton.tsx` (props `size`, `sx`, `onIosGuide`), le bouton d'installation à poser dans un en-tête :
sur Chromium il ouvre la fenêtre du navigateur ; sur iPhone et iPad, où une page ne peut pas lancer l'installation, il affiche
les étapes du menu Partager (`IosInstallDialog`). Textes : `common.pwa.*`, dans les `locales/` du module. Le `PwaInstallButton`
du gabarit (copié seulement si le projet active la PWA) n'en est que l'habillage. Tests : `pwa/components/PwaInstallButton.spec.tsx`. La
configuration du plugin Vite, le service worker (jamais de cache de `/api/`) et les options de l'assistant sont décrits dans
`template/README.md` (« Front public files and PWA »).

## Toasts — `ToastService` et `toastService.notice` (2026-11-10)

`toastService.success/error/warning/info(titreCle, texteCle?, options?)` affichent un toast à partir de **clés i18n** (inchangé). `toastService.notice(input)` (ajout pour l'ancien module `interaction`, remplacé par `conversation`) affiche un toast **cliquable** : `ToastNotice` = `{ id, level, title, body?, hint?, onOpen? }`, où chaque texte est `{ key, params? }` (clé i18n, `{param}` nommés) ou `{ raw }` (texte déjà rendu, affiché comme **texte**, jamais comme HTML). Un nouvel appel avec le même `id` **met à jour** le toast affiché au lieu d'en empiler un second ; un clic exécute `onOpen` puis ferme le toast ; `hint` (« Cliquer pour ouvrir ») n'apparaît qu'avec `onOpen`. Styles : `.vx-toast-notice`, `--clickable`, `-hint` dans `components/ui/toast/ToastZone.css` (aucune couleur : `cursor`, `opacity`, couleur héritée). Tests : `core/toast/ToastService.spec.ts`.

## `HttpService` — déduplication des requêtes en vol (opt-in)

Depuis PERFORMANCE_PLAN.md §6.3/§2.2 b, `HttpService.get/post/put/patch/delete/gets` acceptent une
option `{ dedupe: true }` (`HttpRequestOptions.dedupe`, `core/http/HttpService.ts`) : quand un second
appel avec la **même clé** (méthode + URL + corps sérialisé JSON) est fait pendant qu'un appel
identique est encore en vol, il **réutilise la même exécution** au lieu de tirer une seconde requête
HTTP. L'entrée est retirée du registre (`Map` privée `inFlightRequests`) à la résolution, succès
**comme** échec — un appel ultérieur repart toujours d'une requête fraîche.

- **Opt-in strict, jamais une heuristique sur le verbe** : `HttpService` ne peut pas savoir si un
  `POST` donné a des effets de bord ou non (ex. `seriebyday-batch` est un POST mais un pur read).
  Ne passez `dedupe: true` que sur un appel dont vous savez qu'il est sûr à partager entre plusieurs
  appelants — jamais sur une mutation (create/update/delete). Sans l'option, le comportement est
  strictement inchangé (passthrough direct vers `runRequest`).
- **Chaque appelant reçoit son propre `HttpResult`**, avec ses propres callbacks
  (`.then()/.error()/.fail()/.notAuthorized()`) — la promesse axios partagée en interne est un
  `Promise` natif, et un `Promise` fan-out nativement vers tous ses `.then()/.catch()` attachés ; il
  n'y a pas de plomberie supplémentaire à écrire côté appelant.
- **Interaction avec le rafraîchissement de token** : le retry-sur-401 de `runRequest` (voir
  `setTokenRefresher`) se rejoue via un appel direct à `runRequest` (pas re-dédupliqué), donc il
  s'exécute **à l'intérieur** de la promesse partagée avant qu'elle ne se résolve — une entrée
  dédupliquée ne reste jamais bloquée sur la tentative 401 initiale, tous les appelants reçoivent le
  résultat de la tentative rejouée.
- **Changement de session (2026-12-18)** : la clé de déduplication est préfixée par une **époque de session** que
  `HttpService` incrémente à chaque événement `appSession` de la clé `'user'` (`SESSION_USER_EVENT_KEY`, égale à
  `SESSION_AUTH_KEY` de `auth/sessionAuth` — importée ici impossible : cycle via `adminTokenAuth` ; un test garde les
  deux égales) : connexion, déconnexion, changement d'utilisateur ou de clé admin. Un appel émis après ce
  changement ne rejoint donc jamais une requête encore en vol de la session précédente (il aurait reçu la réponse
  de l'ancien utilisateur) ; l'ancienne requête va à son terme pour ses appelants d'origine et retire elle-même son
  entrée. Aucun changement d'API ni de signature ; un événement `'user'` pendant un appel partagé coûte au pire une
  requête en double.
- Utilisation actuelle : `blockchainIndicator/services/BlockchainIndicatorService.ts`
  (`getSerieByDay`, `getSerieByDayBatch`) — deux composants demandant la même série au même instant ne
  tirent qu'une requête. Voir `core/http/HttpService.spec.ts` pour les cas testés (dedupe par défaut
  désactivé, opt-in GET/POST, clé différente = pas de partage, purge sur succès/échec, interaction
  401).

## `HttpService` — détection globale du mode maintenance (2026-09-26)

`setGlobalMaintenanceHandler(handler: (active: boolean) => void)` (`core/http/HttpService.ts`), même
principe que `setGlobalUnauthorizedHandler` pour les 401 : `handler(true)` est appelé dès qu'une
réponse porte le marqueur `503` + corps `{ maintenance: true }`, `handler(false)` au prochain succès
(2xx) — sur **n'importe quel** appel déjà en cours, il n'y a pas d'endpoint dédié interrogé en
continu. Ce marqueur est produit par le reverse-proxy `back-lb` (nginx) quand son fichier
`/etc/nginx/maintenance.flag` existe — voir `deploy-full.sh`/`deploy_back_host()` côté apptemplate,
qui le pose avant d'arrêter `back`/`back-worker` et le retire une fois le nouveau `back` `healthy`,
sans jamais fermer le port public. N'appelle jamais le handler à la place de `.error()/.fail()` du
`HttpResult` de l'appel concerné — celui-ci continue de recevoir son callback normalement, le
handler global est un signal **en plus**, pas un remplacement. Consommateur type : un composant
app-level monté une fois (ex. `MaintenanceOverlay`) qui écoute un event DOM déclenché par ce handler
depuis `main.tsx` et affiche un écran plein écran tant que `active === true`.

## `HttpService.post/put/patch` — fichier brut

Un `Blob` ou un `File` passé comme corps part tel quel, avec son propre type en `Content-Type` (`application/octet-stream` sans type ;
`rawBodyContentType`). axios seul l'étiquetterait `application/x-www-form-urlencoded` : le lecteur de formulaires du serveur viderait le
fichier avant la route. Passer `{ skipTransport: true }` (octets, pas de JSON chiffré).

## `HttpService.upload` — envoi multipart avec progression

`httpService.upload(url, formData, { headers?, onProgress?, signal?, skipTransport?, withCredentials? })` renvoie un `HttpResult`
comme `post` (`.then/.fail/.error/.notAuthorized`). Il passe par le même chemin que les autres appels : jeton d'API enregistré pour
le préfixe de l'URL, sinon Bearer en mémoire, session de transport, rafraîchissement préventif et un rejeu sur 401 (le rejeu renvoie le
même `FormData`). `headers` s'ajoute à la requête (un `Authorization` explicite l'emporte sur le jeton enregistré) ; ne pas fixer
`Content-Type` (le navigateur ajoute la frontière multipart). `onProgress({ loaded, total, percent })` reçoit la progression réelle
(`percent` vaut `null` tant que le total est inconnu, `toUploadProgress`) ; `signal` annule la requête. Pas de déduplication.
Remplace les intercepteurs axios temporaires des apps (ex. `postFormData` de ComptaFacile). Tests : `core/http/HttpService.spec.ts`.

## Coquille de bureau — `useDesktopDownloads`

Dans l'application de bureau (`template/desktop/`), le navigateur embarqué ne montre rien quand un `<a download>` aboutit : la
coquille enregistre le fichier dans le dossier Téléchargements puis déclenche sur `window` l'événement `desktop-download`
(`detail: { path, success }`). `useDesktopDownloads(onDownload?)` (`hooks/useDesktopDownloads.ts`) l'écoute et, par défaut, affiche
un toast `ToastService` (succès : `common.desktop.download.saved` / `savedIn` avec le nom du fichier ; échec : `failed` / `failedFile`,
clés fr + en dans `locales/`). À monter **une fois** dans la mise en page de l'application ; sans coquille (navigateur) l'événement
n'est jamais émis, le hook est inerte. Tant qu'il est monté il pose `window.__desktopHandlesDownloads = true`, ce qui supprime la
notification de secours de la coquille. Un `onDownload` personnalisé remplace le toast.

La logique pure (`parseDesktopDownload`, `downloadFileName`, `toDownloadToast`, `subscribeDesktopDownloads`, constantes
`DESKTOP_DOWNLOAD_EVENT` et `DESKTOP_HANDLES_DOWNLOADS_FLAG`) est dans `core/desktop/desktopDownloads.ts` (sans dépendance React) ;
le nom de l'événement et du drapeau est à garder identique à `downloads.rs` de la coquille. Tests : `core/desktop/desktopDownloads.spec.ts`.

## Transport chiffré — `CryptService`

`CryptService` (`services/CryptService.ts`) négocie une session AES-256-GCM (ECDH P-256) avec le
backend et déchiffre transparemment les réponses de `HttpService` (`core/http/HttpService.ts`) dès
qu'une session de chiffrement est active — voir le README du module `common` back
(`back/src/modules_shared/common/README.md`) pour le détail des endpoints (`CryptController`) et de
l'interceptor (`TransportCryptInterceptor`).

### Compression avant chiffrement (compress-then-encrypt)
Depuis PERFORMANCE_PLAN.md §2.3, le backend peut deflater le JSON avant de le chiffrer (un ciphertext
base64 étant incompressible, gzip ne peut plus rien faire une fois chiffré). Ce bundle négocie cette
capacité et gère les deux versions du format de payload :

- **Négociation** : `HttpService.runRequest` appelle `cryptService.getTransportCapabilityHeaders()` et
  envoie l'en-tête `x-crypt-accept-encoding` sur chaque requête chiffrée — `'deflate'` si
  `typeof DecompressionStream !== 'undefined'`, sinon `'identity'`. Absence de l'en-tête = comportement
  legacy (pas de session active).
- **Décompression** : `decryptTransport` (privé) détecte le nombre de segments du payload (`:`-séparés)
  pour distinguer `v1` (4 segments, legacy, jamais compressé) de `v2` (5 segments,
  `version:flag:iv:cipher:tag`) et, si `flag` indique `deflate`, décompresse via
  `DecompressionStream('deflate')` (format zlib/RFC1950 — l'exact pendant de `zlib.deflateSync` côté
  Node, **pas** `'deflate-raw'`/RFC1951 ni `'gzip'`/RFC1952).
- **Compatibilité montante/descendante** : les deux versions de payload sont acceptées en déchiffrement
  (`TRANSPORT_PAYLOAD_VERSION` = `v2` courant, `TRANSPORT_PAYLOAD_VERSION_LEGACY` = `v1`), pour qu'un
  bundle en cache navigateur continue de fonctionner contre un backend déjà mis à jour, et vice versa.
- Ces constantes (`crypt.constants.ts`) doivent rester octet-pour-octet synchronisées avec leur copie
  `nestcommon` — ne pas les modifier d'un seul côté.

---

## Flux d'événements — `core/events/`

Client React du flux SSE serveur (`GET /api/v1/events/stream`, voir « Flux d'événements serveur » dans
`nest/common/README.md` pour le format des trames, les sujets et les audiences). Remplace le polling : le serveur
publie des **invalidations**, le client relit par REST.

- **`useServerEvents(topics, handler)`** : appelle `handler(event)` pour chaque événement des sujets tant que le
  composant est monté. Le handler peut changer à chaque rendu sans réabonnement.
- **`useLiveResource(fetcher, { topics, match?, fallbackPollMs, refetchOnResync? })`** : charge `fetcher()`, relit sur
  événement correspondant (relectures regroupées sur 250 ms, jamais deux lectures simultanées), relit sur `resync`,
  au retour de visibilité de l'onglet et à la sortie du mode `fallback`, et **interroge toutes les `fallbackPollMs`**
  tant que le flux est en `fallback`. Renvoie `{ data, loading, error, refetch, streamState }`.
- **`eventStreamClient`** (singleton, `EventStreamClient`) : une seule connexion par onglet. `subscribe(topics, handler,
  { onResync? })` compte les abonnements par sujet et les regroupe (50 ms) ; la connexion est rouverte quand
  l'ensemble des sujets change. `getState()` / `onStateChange()` : `connecting | open | fallback`.

```tsx
// Liste relue sur chaque changement ; polling toutes les 10 s seulement si le flux est indisponible.
const { data: runs, loading } = useLiveResource(() => fetchRuns(), {
  topics: ['tradingbot.runs'],
  fallbackPollMs: 10_000,
});

// Réaction directe à un événement (progression), sans relecture.
useServerEvents([`ocr.document:${companyId}`], (event) => {
  if (event.type === 'status') setStatus(event.data?.['ocrStatus'] as string);
});

// Un seul document : ne relire que pour le bon identifiant.
useLiveResource(() => fetchRun(id), {
  topics: [`tradingbot.run:${id}`],
  match: (e) => e.id === id,
  fallbackPollMs: 5000,
});
```

Comportement du client :

- **Authentification** : `HttpService.streamGet(url, { signal, headers })` (`fetch` + `ReadableStream`, `EventSource`
  ne sait pas envoyer `Authorization`) applique les règles de jeton de `streamFetch` (jeton API par préfixe,
  rafraîchissement préventif, un nouvel essai sur 401), sans chiffrement de transport. L'erreur `StreamHttpError`
  porte `status`. `HttpService.onTokenRefreshed(listener)` notifie chaque rafraîchissement réussi : le flux ouvert
  est alors rouvert avec le nouveau jeton.
- **Session** : l'événement `user` de `appSession` passant à `null` ferme le flux (pas de reconnexion) ; un changement
  d'identité (`id`) le rouvre sans `Last-Event-ID`. L'URL est `getApiUrl()` + `/events/stream`.
- **Reconnexion** : 1 s, 2 s, 4 s ... plafonnée à 30 s, facteur aléatoire +-20 % (`computeBackoff`), `Last-Event-ID`
  renvoyé, valeur `retry:` du serveur respectée. Trame `expired` : reconnexion immédiate avec jeton rafraîchi (comptée
  comme un échec si le flux a duré moins de 5 s). Trame `resync` : `onResync` des abonnés.
- **`fallback`** : après 3 échecs consécutifs, sur 404 (module absent côté serveur : définitif jusqu'au prochain
  changement de session) et tant que le serveur annonce un transport `degraded` (Redis injoignable). Les tentatives
  continuent en arrière-plan après 3 échecs ; `ready` remet l'état à `open`.
- **Analyseur SSE** maison (`SseParser`, `readSse`) : lignes multiples, commentaires, `id`, `event`, `retry`,
  terminateurs `\n`, `\r`, `\r\n` coupés n'importe où.
- **Sujets refusés** : le champ `denied` de `ready` est exposé par abonné : option `onDenied(denied)` de `subscribe`
  (appelée à chaque changement, `[]` quand il disparaît ; vidée à la déconnexion de session) et
  `getDeniedTopics(topics)`. Un sujet refusé ne reçoit jamais d'événement : `LiveResourceController`/`useLiveResource`
  interrogent alors la ressource toutes les `fallbackPollMs`, même flux `open`, et s'arrêtent dès que plus aucun de ses
  sujets n'est refusé (pas d'interrogation si `fallbackPollMs` vaut 0).

Tests : `sseParser.spec.ts`, `EventStreamClient.spec.ts`, `liveResourceController.spec.ts` (logique des hooks, sans
DOM) et la section `streamGet` de `core/http/HttpService.spec.ts`.

---

## `ConfigurationService` / `LocaleService` — idempotent `init()`

Both services guard `init()` with a `loaded` flag + a shared in-flight promise:
a call while a load is already pending piggybacks on it (no second HTTP request), and
a call after the first load resolves its callback immediately. This matters because an
app can legitimately call `init()` twice — e.g. the template's `RootGate` (`components/RootGate.tsx`) loads config to
decide whether to show a landing page, then the `PreloaderGate`/`AppPreloaderGate`
mounted by `<App/>` loads it again (PERFORMANCE_PLAN.md §1.4). Without this, the second
`init()` would re-fetch `/configurations`/`/locales` from scratch.

`LocaleService.init()` additionally only fetches the **active** language (`?lang=`) —
not every configured language upfront (PERFORMANCE_PLAN.md §1.3). The active language is
`i18n.getLang()` (a persisted choice or server-seeded default) or, on a first-ever visit,
the browser's language. Switching language later (`SwitchLanguage`) calls
`localeService.ensureLangLoaded(lang)` before `i18n.setLang(lang)` — a no-op if that
language's payload was already loaded (at boot or by a previous switch), otherwise it
fetches it on demand. Module-local locales (`src/modules_shared/**/locales/locales.*.json`,
bundled at build time via `import.meta.glob`) are unaffected — they're already all in the
bundle regardless of the active language, this only scopes the *backend-served*
`common`/`custom` categories.

### Locales d'un module : le chemin de chargement

Deux sources, fusionnées dans `i18n` par `LocaleService.init()` :

1. **Embarquées** : `locales/locales.<lang>.json` de chaque module lié (dont `react/common/locales/`, clés `common.richtext.editor.*`,
   etc.), collectées au build par `import.meta.glob('/src/modules_shared/**/locales/locales.*.json', { eager: true })` et fusionnées par
   `mergeModuleLocales` (`services/moduleLocales.ts`, ordre des chemins, le dernier gagne sur une clé commune). Elles sont ajoutées **avant** tout
   appel réseau.
2. **Servies par le back** (`GET /locales?lang=`) : `common.<lang>.json`, `custom.<lang>.json` et les `locales/` des modules **Nest** liés.
   Leur contenu s'ajoute aux clés embarquées et gagne sur une clé identique (c'est ainsi qu'une app personnalise un libellé).

**Mode `localesLocation: 'local'`** : plus aucune requête vers `/locales` ; `LocaleService` lit les fichiers statiques
`/locales/<catégorie>.<langue>.json` (dossier `public/locales/` du front) pour chaque langue de `localesLanguages` et chaque catégorie de
`localesCategories` (défaut `common,custom`), fusionnés par langue (la dernière catégorie gagne sur une clé commune). Tous les fichiers listés
doivent exister : un fichier manquant fait échouer le lot (les libellés embarqués restent servis). `getLocales('custom')` ne lit que cette catégorie.
Conséquences : les clés d'un module front (dont `react/common`) sont disponibles dans toutes les apps, que `localesLocation` soit `remote` ou
`local`, et même si la requête échoue ; **il ne faut jamais** les recopier dans les `common.*.json` partagés (hors dépôt). Le `/locales` du back
ne les contient pas, par construction : pour vérifier une clé de module front, regarder le bundle, pas la réponse du back. Tests :
`services/LocaleService.spec.ts`, `services/LocaleService.local.spec.ts` (mode local), `services/moduleLocales.spec.ts`.

---

## `ProwlService` (navigateur) — clé fournie par l'appelant (2026-10-18)

`prowlService.notify(event, description, { apiKey, application? })` : la clé n'est plus lue dans `VITE_PROWL_API_KEY`
(toute variable `VITE_*` est inlinée dans le bundle public, donc lisible par tout visiteur). L'appelant fournit la clé —
typiquement la clé Prowl personnelle de l'utilisateur connecté (`prowlid` de son profil). Les notifications de l'application
elle-même passent par le back (`nest/common` `ProwlService`, clé dans `back/.env`). Aucun consommateur front recensé à cette date.

**`VITE_TECH_TOKEN` — retiré le 2026-10-18** : `ConfigurationService.registerRemoteApiTokens()` (qui enregistrait cette
valeur comme Bearer des modules distants) est **supprimé** ; TradeKong, dernier utilisateur, lit désormais ses modules
distants via le relais de son back (`getReadApiUrl`, ci-dessous). `HttpService.registerApiToken` reste, `@deprecated`
(des `configApis.ts` inutilisés l'appellent encore). Le garde de build (`vx-env-guard`) fait désormais **échouer** le
build si une telle valeur atteint le bundle.

## Modules distants — `isRemoteModule()` et `isAvailable()` (2026-09-23)

`configurationService.isRemoteModule(moduleId)` : vrai quand `getApiUrl(moduleId)` pointe vers une API distante (valeur absolue de `api_url_<moduleId>`), pas vers le backend de l'app. Sert à passer un module en lecture seule quand ses écritures et son admin vivent dans l'app qui l'exécute (ex. `wallet-intelligence` servi par ChainTradingDataAPI).

`configurationService.getReadApiUrl(moduleId)` (2026-10-18) : base des **lectures** du navigateur. Module local ⇒ `getApiUrl(moduleId)` ; module distant ⇒ `<VITE_API_URL>/relay` (`REMOTE_READ_RELAY_PATH`), le relais du back de l'app, qui reprend les chemins locaux du module (`/relay/trading-platforms`, `/relay/market-intelligence/pulse`…) et appelle l'API distante côté serveur avec sa propre clé (`REMOTE_API_KEY`) : aucun identifiant distant dans le bundle. Écritures et admin d'un module distant : non relayés (écrans masqués par `isAvailable()`).

`AdminPage` / `AdminDashboard` : un fichier `Admin*.tsx` ou `Dashboard*.tsx` peut, en plus de son `default`, exporter `isAvailable(): boolean` — évalué au rendu ; `false` masque l'onglet. Ex. `market-intelligence/components/ui/AdminConfig.tsx` : `export const isAvailable = () => !configurationService.isRemoteModule('market-intelligence')`. Sans export, l'onglet est toujours affiché (comportement inchangé pour les autres apps).

`AdminDashboard` (2026-10-20) : un onglet par module ; un module qui a plusieurs `Dashboard*.tsx` ouvre un menu déroulant, une entrée par fichier (libellé tiré du nom de fichier sans `Dashboard`, comme `AdminPage` / `UserAdminPage`). Seul le dashboard sélectionné est monté : chacun ne charge ses données qu'à son ouverture. Découper un dashboard lourd en plusieurs fichiers suffit donc à séparer ses chargements.

## Session applicative — `core/session/` (`appSession`)

`appSession` (instance de `Session`) garde des valeurs par clé (`set`/`get`/`has`/`force`), les
recopie dans `localStorage` (`session:<clé>`) et émet un événement par clé (`addEventListener(clé, cb)`,
écouté par `useSessionKeys`).

- `set(clé, valeur, { force? })` **n'émet pas** quand la valeur se sérialise exactement comme la
  dernière écrite par `set()` pour cette clé (même profil ré-appliqué après un rafraîchissement, même
  configuration…) : chaque abonné re-rendait/relançait pour rien. La comparaison porte sur le JSON
  capturé au `set()` précédent, donc un objet modifié en place puis re-`set()` notifie toujours. Une
  valeur que JSON ne décrit pas (instance de classe, `Map`, `Set`…) notifie toujours ; la première
  écriture d'une clé aussi (y compris quand la valeur venait de `localStorage`).
- Pour forcer la notification : `set(clé, valeur, { force: true })` ou `force(clé)`.
- `adminTokenAuth`/`registerSessionAuth` émettent directement (`dispatchEvent`), non concernés.

## Authentification de session — `sessionAuth`, `AdminTokenGate`, `AppPlugin`

Dépendances : aucune vers `user` (module privé). Les composants admin de `common` passent par un port.

- `auth/sessionAuth.ts` : port `SessionAuthPort` (`mode: 'users' | 'anonymous' | 'local-trust'`, `isAuth`, `isAdmin`, `get`, `clear`, `setLocale`),
  façade `sessionAuth`, `registerSessionAuth(port)` (le dernier gagne, émet la clé `'user'` d'`appSession`) et `isUserManagementEnabled()`.
  Port par défaut : `adminTokenAuth` (mode `anonymous`). `detectLocalTrust()` interroge une fois le back (sans effet si un autre port est enregistré).
- `auth/adminTokenAuth.ts` : sans module `user`, l'admin se déverrouille avec `ADMIN_TOKEN` (env back). `login(token)` valide la clé via
  `GET <api 'common'>/admin-session`, la garde dans `sessionStorage['vx_admin_token']` (mémoire si indisponible) et la pose en
  `Authorization: Bearer`. Un 401 ultérieur passe par `setGlobalUnauthorizedHandler` → `clear()`.
  `detectLocalTrust()` (une seule requête `admin-session` sans clé, ignorée si une clé est stockée) : si le back répond `mode: 'local-trust'` (`LOCAL_TRUST=true`, voir `nest/common/README.md`), le port passe en mode `local-trust` : `isAuth()`/`isAdmin()` vrais, aucune clé, rien à déconnecter.
- `components/ui/admin/AdminTokenGate.tsx` : enveloppe `AdminPage`, `AdminDashboard`, `AdminThemes`. Admin ⇒ contenu ; mode `anonymous` ⇒
  formulaire « Admin key » (affiché après la détection du mode local de confiance, sans clignotement ; en mode `local-trust` le contenu s'affiche directement) ; mode `users` non admin ⇒ comportement historique (`<Unauthorized />`, ou la prop `unauthorized`).
  Hors mode `users`, une session d'interface locale perdue (`localUiSessionState() === 'lost'`, voir ci-dessous) remplace tout par un message « rouvrez l'application ».
  Clés i18n : `common.admin.tokenGate.{title,label,submit,invalid,logout,localUiLost}`.
- `plugins/` : contrat des plugins d'app, détaillé dans « Plugins du front » plus bas.
- Le module `user` appelle `registerSessionAuth` à l'import de `UserService` : les apps existantes n'ont rien à changer.

## Session d'interface locale — `core/http/localUiSession.ts`

Côté page de la session exigée par une app de bureau en confiance locale (back : `nest/common/README.md`, « Session d'interface locale »).
Module chargé par `HttpService` (donc avant toute requête), **inerte** sans code d'amorçage ni session : aucune requête, aucun en-tête, aucune attente.

- **Amorçage** : si l'adresse porte `#vx-local-ui=<code>` (la coquille de bureau ouvre la fenêtre ainsi), le code est **retiré de l'adresse aussitôt**
  (`history.replaceState`, les autres paramètres du fragment restent), puis échangé (`POST <api>/local-ui/session`, 3 essais sur erreur réseau, aucun
  après un refus). Toute requête axios et tout flux `HttpService` attendent la fin de l'échange (`whenLocalUiSessionReady()`).
- **Envoi** : `X-Local-Session: <jeton>` sur les requêtes de **même origine** seulement : intercepteur axios installé par le module (`HttpService` et
  les appels axios directs des modules), `HttpService.streamGet`/`streamFetch`, et `localUiSessionHeaders(url)` pour un `fetch` écrit à la main.
  Jamais vers une autre origine (API distante, autre port de boucle locale) ; si l'API de l'app elle-même est sur une autre origine
  (`VITE_API_URL` absolu), le code n'est pas envoyé du tout et la session est perdue (un build de bureau a une base relative).
- **Conservation** : en mémoire et dans `sessionStorage['vx.localUi.session']` (par origine et par onglet, donc par port, survit au rechargement
  de l'onglet ; jamais `localStorage`, jamais de cookie). **Jamais transmis à un autre document** (pas de `BroadcastChannel`, pas de
  `postMessage`) : toute page de la même origine pourrait le demander ou en imposer un. Une seule fenêtre (celle du bureau) ; un autre onglet
  n'a pas de session. Réserve (étape E4) : un moteur Chromium (WebView2 sous Windows, Chrome en développement) peut écrire `sessionStorage`
  dans le profil pour restaurer la session ; le jeton y vit au plus jusqu'à sa rotation suivante (+ 60 s), lisible seulement par le même compte.
- **Rotation** : renouvelé toutes les `renewAfterMs` données par le back (10 min) et dès le retour au premier plan s'il est en retard, une seule
  rotation à la fois ; `401` (expiré, plafond de 7 jours) ou `409` (le jeton a déjà été renouvelé, par quelqu'un d'autre) ⇒ session perdue.
- **État** : `localUiSessionState()` (`unused` | `active` | `lost`), `onLocalUiSessionChange(listener)`. `AdminTokenGate` affiche
  `common.admin.tokenGate.localUiLost` quand elle est perdue (rouvrir l'application).
- Tests : `core/http/localUiSession.spec.ts` (inerte sans code, retrait immédiat du fragment, échange, même origine seulement, refus sans
  nouvel essai, erreur réseau rejouée, rechargement, rotation et refus de rotation, une rotation à la fois et `409`, intercepteur axios qui attend
  l'échange, aucun échange avec un autre document).

## Plugins du front — `plugins/`

Un module lié expose `export const plugin` depuis `<module>/plugin.tsx` ; `front/src/plugins.ts` (gabarit) les collecte
(`collectPlugins(modules, pluginOptions)`) et les enregistre (`registerAppPlugins`, pour les composants de `common` qui les lisent).

```ts
interface AppPlugin {
  id: string;
  order?: number;                              // croissant ; défaut 100 ; égalité = ordre de shared-modules.json
  preload?: { key: string; service: unknown; mode?: 'blocking' | 'background' }[];
  Provider?: ComponentType<{ children }>;
  providerPlacement?: 'outer' | 'inner';       // défaut 'outer'
  HeaderActions?: ComponentType<{ isAuth: boolean; isAdmin: boolean }>;
  routes?: PluginRoute[];                      // layout 'page' par défaut
  adminRoutes?: PluginRoute[];                 // layout 'admin' par défaut
  navMenu?: MenuSection[];                     // barre latérale, tous les visiteurs
  adminMenu?: MenuSection[];                   // barre latérale, pages 'admin', administrateurs
}
type PluginRoute = { path: string; guard?: RouteGuard; layout?: 'page' | 'fullscreen' | 'admin' }
  & ({ element: ReactElement } | { lazy: () => Promise<{ default: ComponentType }> });   // exactement l'un des deux
interface MenuSection { id: string; labelId: string; items: { id; labelId; to; icon; visible?(ctx: MenuContext): boolean }[] }
interface MenuContext { isAdmin: boolean; isAuth: boolean; hasFeature(id: string): boolean }
```

Rétrocompatible : un plugin `{ id, order, preload: [{ key, service }], Provider, HeaderActions, routes, adminRoutes, adminMenu }` (le
plugin `user` d'avant) fonctionne tel quel.

- **Fabrique et options** : `plugin` peut être `(options) => AppPlugin` (`AppPluginFactory`). `collectPlugins` l'appelle avec
  `pluginOptions[<id>]`, l'identifiant étant `factory.pluginId` ou, à défaut, le dossier du module (`./modules_shared/<id>/plugin.tsx`).
  L'app fournit `front/src/config/pluginOptions.ts` (`export const pluginOptions: PluginOptions = {}`, vide par défaut, même principe que
  `back/src/config/pluginOptions.ts`). La fabrique valide avec `requirePluginOptions(id, options, ['clé'])` (`PluginOptionsError` :
  « Plugin "<id>" needs options ... (missing: ... ) »). Ex. prévu : `{ user: { walletMode: 'lazy' } }`.
- **Préchargement** (`core/preload/preloadPlan.ts`) : `buildPreloadPlan(coreServices, plugins)` fusionne les services du cœur
  (`coreServices` de `config/coreServices.ts` du gabarit : l'app en retire un, par exemple `crypt`, en supprimant sa ligne) et les `preload` des
  plugins (première déclaration d'une clé gagnante) en `{ blocking, background }`. `PreloaderGate` reçoit `services={blocking}` et
  `background={background}` : un service `background` démarre juste après `ConfigurationService` (ou tout de suite sans configuration),
  n'entre pas dans `ready()` ni dans le libellé de chargement, et une erreur de démarrage est journalisée sans toucher les autres.
  `ready()` exige toujours au moins un service bloquant (la configuration, en pratique).
- **Providers** : `withPluginProviders(tree, plugins, placement)`. `outer` (défaut) : autour du thème, du routeur et du préchargeur ;
  `inner` : à l'intérieur (configuration chargée, routeur et thème disponibles), autour de `PageLayout`.
- **Routes** (`resolveRoutes`) : `resolveRoutes({ appRoutes, plugins, overrides, strict })` renvoie `{ path, element, layout, source }[]` :
  routes de l'app, puis `routes` et `adminRoutes` des plugins dans l'ordre. `lazy` devient un élément `React.lazy` (à rendre dans un
  `Suspense`, ce que fait `Router.tsx`), `guard` enveloppe l'élément. Un chemin déclaré deux fois lève `RouteConfigError` si `strict` (dev),
  sinon `console.error` et la première route gagne. `overrides` (`front/src/config/pluginRoutes.ts`, `PluginRouteOverrides`) : par chemin,
  `false` supprime une route de plugin, un objet remplace ses champs (`element`/`lazy`, `guard`, `layout`) ; les routes de l'app ne
  s'écrasent pas par ce biais. `layoutForPath(routes, pathname)` (`routeLayout.ts`) donne la mise en page de la page courante.
  Mises en page : `page` (en-tête, barre latérale, pied), `admin` (idem, la barre latérale ajoute `adminMenu`), `fullscreen` (la page seule).
- **Gardes** (`guards.tsx`) : `RequireAdmin` (via `AdminTokenGate` : clé admin en mode anonyme), `RequireAuth` (tout principal authentifié),
  `RequireFeature(id)` (fabrique de garde). Point d'extension : `registerFeatureChecker(fn)` (`featureAccess.ts`), que le plugin `user` appellera ;
  sans vérificateur (pas de `user`), `RequireFeature` et `hasFeature` laissent tout passer (`isFeatureGatingActive()` = faux).
- **Preuve d'identité récente** (`plugins/recentProof.ts`) : `withRecentProof(call)` lance un appel que le serveur peut refuser sans preuve et le rejoue avec elle ; point d'extension `registerRecentProof(fn)`, rempli par le plugin `user`. `ModuleConfigService.updateModuleConfig` l'utilise ; `isProofCancelled(err)` : la personne a renoncé, rien à signaler.
- **Menus** (`menus.ts`, `useMenuContext.ts`) : `resolveMenu(sections, ctx, { adminOnly? })` garde les entrées dont `visible(ctx)` n'est pas faux
  et retire les sections vides ; `mergeMenuSections(...listes)` fusionne les sections de même `id` (l'app d'abord). `useMenuContext()` donne
  `ctx` et se met à jour avec la session. `AppSidebar` (gabarit) lit `config/navigation.ts` (`appNavMenu`, `appAdminMenu`) puis les plugins ;
  sans entrée visible, pas de barre latérale. Sous le breakpoint `sm` (téléphone), la barre reste un rail de 64 px (fermée au départ) et
  la déplier ouvre un tiroir par-dessus la page (classe `mobile-drawer`, fermé au clic sur un lien) au lieu d'écraser le contenu
  (`useCompactSidebar`, `PageLayout`). `AppSidebar`, `PageLayout`, `Header` et `Title` sont des fichiers de l'app copiés à la création
  du projet : une app existante reporte ce correctif à la main.
- **En-tête** : `<PluginHeaderActions placement="end" />` rend les `HeaderActions` de tous les plugins, avec `{ isAuth, isAdmin }`, dans
  n'importe quel en-tête (celui du gabarit, la barre supérieure d'une app). Celui du gabarit masque le titre sous `sm` et fait défiler
  les actions à l'horizontale (le compte et les actions des plugins, dont la cloche de l'inbox, sont visibles au départ).
- Tests : `AppPlugin.spec.ts`, `resolveRoutes.spec.ts`, `menus.spec.ts`, `featureAccess.spec.ts`, `core/preload/preloadPlan.spec.ts`,
  `core/preload/Preloader.spec.ts`. Clés i18n ajoutées : `common.nav.sidebar.{collapse,expand}`.

## Module Configuration Schema

Le système de configuration de module permet d'afficher dans l'interface d'administration les variables de configuration exposées par chaque module backend.

### Services

| Service | Description |
| --- | --- |
| `ModuleConfigService` | Récupère et met à jour les configurations de modules via l'API |

### Types

Les types sont définis dans `types/ModuleConfigSchema.ts` :

```typescript
type ConfigFieldType = 'string' | 'number' | 'boolean' | 'select' | 'multiselect' | 'json' | 'secret';

type ConfigFieldSchema = {
  key: string;           // Clé de configuration
  label: string;         // Label affiché
  description?: string;  // Description / aide
  type: ConfigFieldType; // Type de champ
  defaultValue?: any;    // Valeur par défaut
  options?: ConfigFieldOption[];  // Pour type 'select'/'multiselect'
  dynamicOptionsKey?: string;     // Pour type 'select'/'multiselect' — voir RouteRegistry ci-dessous
  validation?: ConfigFieldValidation;
  group?: string;        // Groupe pour organiser les champs
  hidden?: boolean;      // Masque le champ dans l'UI générique
  visibleWhen?: { field: string; in: string[] };  // Visibilité conditionnelle — voir ci-dessous
  revealable?: boolean;  // type 'secret' : l'admin peut relire la valeur (bouton 👁). Absent = écriture seule
};

type ModuleConfigSchema = {
  moduleId: string;      // ID unique du module
  moduleName: string;    // Nom affiché
  description?: string;  // Description du module
  icon?: string;         // Icône
  fields: ConfigFieldSchema[];
};

type ModuleConfigWithValues = ModuleConfigSchema & {
  currentValues: Record<string, any>;
};
```

### Composant ConfigurationSettings

Le composant `ConfigurationSettings` affiche :
- Un bloc "Global Configuration" avec toutes les variables de configuration globales
- Un bloc par module enregistré côté backend avec ses variables de configuration

#### Props

```typescript
type ConfigurationSettingsProps = {
  showGlobalConfig?: boolean;   // Afficher la config globale (default: true)
  showModuleConfigs?: boolean;  // Afficher les configs de modules (default: true)
  title?: string;               // Titre de la card
  subtitle?: string;            // Sous-titre
};
```

#### Utilisation

```tsx
import { ConfigurationSettings } from '@/modules_shared/common/components/ui/ConfigurationSettings';

// Afficher tout (global + modules)
<ConfigurationSettings />

// Afficher uniquement les modules
<ConfigurationSettings showGlobalConfig={false} />

// Afficher uniquement la config globale
<ConfigurationSettings showModuleConfigs={false} />

// Personnaliser le titre
<ConfigurationSettings
  title="Application Settings"
  subtitle="Manage all configurations"
/>
```

### API utilisée

| Méthode | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/v1/admin/module-configs` | Récupère tous les modules avec valeurs |
| GET | `/api/v1/admin/module-configs/:moduleId/secret/:key` | Déchiffre et renvoie la valeur d'un champ `secret` déclaré `revealable: true` (`getSecretValue`) |
| PUT | `/api/v1/admin/module-configs/:moduleId` | Met à jour les valeurs d'un module |

### Types de champs supportés

| Type | Description | Rendu |
| --- | --- | --- |
| `string` | Texte simple | TextField |
| `number` | Nombre avec validation min/max | TextField type="number" |
| `boolean` | Booléen | Checkbox |
| `select` | Choix unique | Select dropdown |
| `multiselect` | Choix multiples | (à implémenter) |
| `json` | Objet JSON | TextField multiline |
| `secret` | Mot de passe / clé API | TextField type="password" |

### Révéler et copier un champ `secret` (`copyableKeys`)

`ModuleConfigForm` accepte une prop `copyableKeys?: string[]` listant des clés de champs pour lesquelles afficher un bouton copier-coller.
- Champs non-`secret` : le bouton copie directement la valeur affichée.
- Champs `secret` : un secret est **en écriture seule par défaut** (on le remplace ou on l'efface, il n'est jamais renvoyé, même à l'admin) ; le bouton "Révéler" (👁) n'apparaît que si le champ du schéma déclare `revealable: true` **et** figure dans `copyableKeys`. Il appelle `moduleConfigService.getSecretValue(moduleId, key)` (`GET /api/v1/admin/module-configs/:moduleId/secret/:key`, admin only) pour déchiffrer la valeur à la demande — jamais renvoyée par les endpoints `getModuleConfig`/`getAllWithValues`. Une fois révélée, la valeur s'affiche en clair (lecture seule) et devient copiable ; "Masquer" (🙈) l'efface de l'état du composant. La valeur révélée est aussi effacée automatiquement après un save ou un refetch.

```tsx
<ModuleConfigForm moduleId="tokenCreator" groups={['signals']} copyableKeys={['token_solbixApiKey', 'token_pumpFunAuthToken']} />
```

### Groupes de champs

Les champs peuvent être organisés en groupes via la propriété `group`. Les groupes disponibles avec leurs labels :

- `general` → "General"
- `polling` → "Polling"
- `streaming` → "Streaming"
- `reliability` → "Reliability"
- `sources` → "Sources"
- `filtering` → "Filtering"
- `performance` → "Performance"

Pour ajouter un nouveau groupe, modifier `groupLabels` dans `ConfigurationSettings.tsx`.

Le module `common` en expose quatre de plus, tous rendus par `AdminCommunicationChannels.tsx` (`groups={['email', 'brand', 'social', 'storage']}` — un groupe non listé dans ce prop reste invisible dans TOUTE page admin, même si son schéma est bien enregistré côté back : c'est l'oubli qui a initialement laissé `storage` invisible) :

- `email` → prestataire d'envoi, identifiants, débit, quota et coût, secret des webhooks
- `brand` → identité du site : URL, nom, logo, couleur d'accent, mention légale, adresse postale
- `social` → URL des réseaux sociaux (une clé vide n'affiche rien)
- `storage` → provider de stockage des images inline (`local`/`r2`) et identifiants du bucket Cloudflare R2 — voir README `common` back, section « Stockage R2 »

`common_brand_siteUrl` est la seule URL absolue connue du backend : tout ce qu'il génère pour l'extérieur (e-mails, permaliens, liens de suivi) en dépend. `VITE_APP_URL` existe côté front mais n'est jamais lu et ne joue aucun rôle ici.

### Visibilité conditionnelle (`visibleWhen`)

Un champ peut déclarer `visibleWhen: { field: '<clé d'un autre champ>', in: ['valeur', ...] }`. `ModuleConfigForm` ne le rend que si la valeur courante du champ pilote figure dans `in` (comparaison en chaîne), en lisant d'abord l'état vivant du formulaire — le formulaire se réorganise donc immédiatement quand on change le champ pilote, sans sauvegarde. Un groupe dont tous les champs sont masqués n'affiche plus sa section. Les valeurs des champs masqués restent stockées, elles ne sont simplement ni affichées ni éditables.

Exemple (`emailConfigSchema` du module `common`) : `common_email_provider` (`none` / `brevo` / `mailjet` / `smtp`) pilote l'affichage — tant que `none` est sélectionné, aucun champ d'identifiants n'est visible ; sinon seuls ceux du provider choisi le sont.

```typescript
{
  key: 'common_email_mailjetSecretKey',
  type: 'secret',
  group: 'email',
  visibleWhen: { field: 'common_email_provider', in: ['mailjet'] },
}
```

### Options dynamiques (`dynamicOptionsKey`) — `RouteRegistry`

Un champ `select`/`multiselect` peut déclarer `dynamicOptionsKey: 'appRoutes'` (voir `types/ModuleConfigSchema.ts`) au lieu (ou en plus) d'un `options` statique. `ModuleConfigForm` résout alors les choix supplémentaires via `RouteRegistry` (`services/RouteRegistry.ts`), un registre en mémoire, vide par défaut, que chaque app remplit à son démarrage :

```typescript
import { routeRegistry } from '@/modules_shared/common/services/RouteRegistry';

routeRegistry.register('appRoutes', [
  { value: '/pricing', label: 'Pricing' },
  { value: '/pricing#plans', label: 'Pricing — Plans section' },
]);
```

Cela permet à un module partagé (ex: `cms`) d'exposer un champ de config "route de destination" sans connaître le `Router.tsx` de l'app consommatrice — le champ ne perd que sa liste d'options (`options` statique reste utilisable en repli) si l'app ne fait pas l'enregistrement.

---

## Système de thèmes visuels

Le module `common/theme/` fournit un système de thèmes à trois couches : **visuel** (couleurs, fonts, images), **shell** (structure de l'app) et **interaction** (navigation et actions).

### Activation

Le système est activé par défaut. Pour le désactiver (masque le sélecteur utilisateur, force le thème par défaut) :
- Backend : positionner `common_themes_enabled = false` dans `ConfigurationEntity`
- L'attribut `data-color-scheme` (`dark` | `light`) gère le mode sombre — distinct de `data-theme` qui gère le thème visuel.

### Architecture

Deux sources de thèmes, découvertes automatiquement par `discoverThemes()` (`import.meta.glob`, appelé à l'évaluation de `VisualThemeService`, qui pose aussi `data-theme` avant le premier rendu) — plus aucun fichier d'enregistrement à écrire :

| Source | Dossier | Contenu |
|---|---|---|
| Partagée (publique, `vx-public`) | `common/themes/<id>/index.ts` | `default` et les thèmes génériques réutilisables par toutes les apps |
| **Privée** (propre à l'app, jamais publiée) | `front/src/themes/<id>/index.ts` | le thème de la marque de l'app (`papanglabs`, `tradekong`, `agenthub`…) |

Les partagés sont enregistrés d'abord, puis les privés : un thème privé de même `id` remplace le partagé. Un module exporte sa définition en `default` (un export nommé reste toléré). Un thème privé marqué `appDefault: true` est le thème de l'app (utilisé quand rien n'est mémorisé) et masque le `default` partagé dans le sélecteur.

```
common/theme/                      # Infrastructure partagée
  types.ts                        # ThemeDefinition, ShellType, InteractionMode, ThemeImageKey
  themes.ts                       # ThemeRegistry (register, getDefault, getSelectable, resolveImage)
  discoverThemes.ts               # Scan des deux sources + enregistrement
  tokens.css                      # Contrat de jetons = valeurs du thème `default` (:where(:root[data-theme='default']), jamais prioritaires)
  themeImages.ts                  # Registry d'images : clés → URL avec fallback
  VisualThemeService.ts           # Service singleton : applique data-theme, charge les fichiers d'un thème, persiste en localStorage, mène l'essai d'un thème
  themeTransition.ts              # Fondu entre deux thèmes (View Transitions), absent si le navigateur ne sait pas ou si la personne limite les animations
  VisualThemeContext.tsx          # VisualThemeProvider
  useVisualThemeContext.ts        # React context + useVisualThemeContext()
  ThemeSlot.tsx                   # Région qu'un thème peut disposer à sa façon (voir « Emplacements »)
  ThemeShell.tsx                  # Dispatcher shell (standard → StandardShell, terminal → TerminalShell)
  hooks/
    useVisualTheme.ts             # { activeTheme, availableThemes, setTheme, isEnabled }
    useThemeImage.ts              # useThemeImage(key) → URL résolue (thème → app → défaut)
    useThemeTrial.ts              # useThemeTrial() → { theme, previous } pendant un essai, sinon null
  commands/
    CommandRegistry.ts            # Parse et dispatch les commandes texte (/route, action)
    CommandHistory.ts             # Historique ↑↓ persisté en localStorage
  shells/
    StandardShell.tsx             # Pass-through (layout géré par l'app)
    TerminalShell.tsx             # Shell terminal plein écran avec prompt CLI
  components/
    ThemeAction.tsx               # Action sémantique (bouton en standard, hint commande en CLI)
    ThemeNav.tsx                  # Navigation sémantique (sidebar en standard, barre hints en CLI)
    UserAdminThemes.tsx           # Sélecteur de thème utilisateur (retourne null si désactivé)
    ThemeGallery.tsx              # Galerie : une vignette par thème (`preview`), à poser dans la page de réglages de l'app
    ThemeThumbnail.tsx            # La vignette seule (SVG peint avec les couleurs du thème, qui n'a pas besoin d'être chargé)
    ThemeTrialBar.tsx             # Barre « à l'essai » : garder, ou revenir au thème précédent
common/themes/default/            # Thème partagé par défaut (il charge le contrat de jetons `theme/tokens.css`)
common/styles/                    # Feuilles partagées : app_shell.css, shared_ui.css, theme_default.css (voir « Feuilles partagées »)
front/src/themes/<id>/            # Thèmes privés de l'app
```

### Jetons des modules

Un composant partagé ne contient aucune couleur en dur : il lit le contrat de jetons (`theme/tokens.css`, valeurs du thème `default`) ou les jetons de son module, `<module>/styles/tokens.css` (`--<module>-<composant>-<rôle>`, valeurs par défaut en `:where(:root)`, donc surchargeables par n'importe quel thème sans toucher au composant). Pour `common` : `styles/tokens.css` (préfixe `--common-`). Les couleurs qui doivent être des valeurs résolues (canvas, librairies de graphiques, `alpha()` MUI, attributs SVG) ou qui sont des données (séries, avatars, couleurs choisies par l'utilisateur) restent en JS.

Groupes de jetons de `common/styles/tokens.css` ajoutés pour les feuilles partagées et quelques composants :
- `--common-sharedui-alert-*` (bordure/fond des `.alert--error|success|info`), `--common-sharedui-primary-btn-fg`, `--common-sharedui-solid-btn-fg` : alertes et boutons de `shared_ui.css`.
- `--common-sharedui-run-*` et `--common-sharedui-status-*` : historique d'exécution (`.run-history-item.level-*`) et pastilles de statut (`.status-*`).
- `--common-sharedui-backdrop-bg`, `--common-sharedui-loading-overlay-bg`, `--common-sharedui-loading-card-*`, `--common-sharedui-loading-cancel-*` : fond de modale, overlay de chargement, carte et bouton d'annulation.
- `--common-appshell-*` (paires `-light` / `-dark`, la feuille garde sa séparation `[data-color-scheme='dark']`) : barre latérale, `hero-chip`, titre de bloc d'accueil, pastille de navigation et tiroir mobile de `app_shell.css`.
- `--common-videoposter-badge-fg`, `--common-videoposter-caption-fg` : texte du badge et de la légende de `VideoPoster`.

Resté en JS avec `theme-colors-ignore` : les couleurs de repli de `ThemeModeProvider` (palette MUI, utilisées seulement si la variable CSS est absente), les séries par défaut de `TrendChart` (données) et les valeurs par défaut des `<input type="color">` de `RichTextEditor` (qui n'accepte que `#rrggbb`).

### Garde-fou : `npm run theme:check`

La règle « aucune couleur en dur » est vérifiée par `template/scripts/check-theme-colors.mjs` (`npm run theme:check` dans `front/`, `theme:audit` pour lister sans échouer). Il parcourt `front/src` (`.ts`, `.tsx`, `.css`, `.scss` ; les modules partagés de `modules_shared` sont ceux de la librairie, pas parcourus) et signale tout `#hex`, `rgb()`, `rgba()`, `hsl()`, `hsla()` hors :
- les fichiers de jetons (`tokens.css`), le dossier du thème de l'app (`front/src/themes/`), les specs/tests et les commentaires ;
- `rgba(var(--x-rgb), .3)` n'est pas un littéral ; en revanche le **repli** d'un `var(--jeton, #fff)` en est un (le supprimer quand le jeton est toujours défini, sinon en faire un jeton) — `--allow-fallbacks` le tolère le temps d'une migration ;
- une ligne portant `theme-colors-ignore: <raison>` (ou suivant une telle ligne) et un fichier portant `theme-colors-ignore-file: <raison>` dans ses premières lignes : couleurs de **données** (séries, avatars, couleur choisie par l'utilisateur, couleur de marque d'un tiers, palette ANSI d'un terminal) ;
- les chemins listés dans `.themecolorsrc.json` (`{ "ignore": ["^front/src/modules/jeu/engine/"] }`, regex relatives à la racine) : moteurs canvas/pixel-art dont les couleurs sont du dessin et non du chrome d'UI.

Une app existante qui a déjà des littéraux enregistre l'état courant avec `node .libs/apptemplate/scripts/check-theme-colors.mjs --update-baseline` (`.themecolors-baseline.json`, `{ fichier: nombre }`) : `--check` n'échoue alors que sur un fichier qui **dépasse** son nombre, on rembourse ensuite fichier par fichier en relançant `--update-baseline`. `--libs` (ou `"scanLibs": true` dans `.themecolorsrc.json`) vérifie aussi les modules partagés liés (leurs dossiers réels sous `.libs/`) : à activer dans un projet qui édite les librairies. Tests : `scripts/check-theme-colors.test.mjs`.

Pour une couleur dont une API JS a besoin déjà résolue (canvas, graphiques, xterm), lire le jeton à l'exécution (`getComputedStyle(document.documentElement).getPropertyValue('--jeton')`) et relire au changement de thème ou de mode, plutôt que d'écrire le littéral.

### Feuilles partagées et feuilles d'app

Aucune app ne garde de copie de `theme_default.css` : le contenu se répartit selon son propriétaire.

| Feuille | Contenu | Chargée par |
|---|---|---|
| `common/styles/shared_ui.css` | Briques d'UI des modules partagés (boutons, formulaires, onglets, tableaux, cartes, alertes, modales) | les pages d'admin de `common` (`AdminPage`, `UserAdminPage`, `AdminDashboard`, `ModuleConfigForm`) et les modules qui s'en servent |
| `common/styles/app_shell.css` | Habillage d'app du template (fond de page, header, sidebar, tiroir, hero) | le bundle ci-dessous |
| `common/styles/theme_default.css` | `@import` de `app_shell.css` puis `shared_ui.css` | `PageLayout` / `LandingPage` du template (une app qui a son propre header n'importe que `shared_ui.css`) |
| `<module>/styles/<module>.css` | Styles propres à un module (`roadmap`, `trading`, `usertradingplatform`) | les composants du module, via un `import` JS |
| `front/src/themes/<id>/colors.css`, `app.css` | Jetons de couleur de l'app et ses surcharges des feuilles ci-dessus | `front/src/themes/<id>/styles.ts` (voir ci-dessous) |

Règles :
- Un module ne dépend jamais d'un fichier de l'app (`@/styles/...`) : il importe sa feuille ou celle de `common` par chemin relatif.
- **Ne jamais utiliser `@import` CSS entre ces fichiers** : un `@import` recopie le contenu au lieu de le dédoublonner, la feuille se retrouverait deux fois et la copie tardive écraserait les surcharges de l'app. L'ordre de cascade se règle par l'ordre des `import` JS.
- Une app avec un thème privé ajoute `front/src/themes/<id>/styles.ts`, importé une fois (par `PageLayout`, là où l'ancien `theme_default.css` l'était) : `import './colors.css'; import '@/modules_shared/common/styles/theme_default.css'` (ou `shared_ui.css` seul), puis les feuilles des modules liés, puis `import './app.css'` (ses surcharges, qui doivent rester après les feuilles partagées).
- Le thème `default` n'a pas de fichier de couleurs propre à l'app : une app peut garder sa palette dans un `:root` à elle, qui prime sur `theme/tokens.css` (spécificité 0).

### Créer un thème

**1. Créer le dossier** `front/src/themes/mon-theme/` (thème privé de l'app) ou `common/themes/mon-theme/` (thème partagé, via `vx-public`)

**2. Écrire le CSS** `theme.css` — surcharger uniquement les jetons du contrat (`tokens.css`). Sélecteur `:root[data-theme='mon-theme']` (spécificité supérieure à un `:root` d'app) :
```css
@import url('…');  /* polices si besoin */

:root[data-theme='mon-theme'] {
  --color-bg: #…;
  --color-primary: #…;
  --font-primary: '…', sans-serif;
  /* etc. */
}

/* Mode sombre spécifique au thème (si applicable) */
:root[data-theme='mon-theme'][data-color-scheme='dark'] {
  --color-bg: #…;
}

/* Styles de composants / pseudo-éléments / animations */
[data-theme='mon-theme'] body::after { … }
```

**3. Écrire le descriptor** `index.ts` (export `default`) — c'est tout, il est découvert tout seul :
```typescript
import type { ThemeDefinition } from '@/modules_shared/common/theme/types'
import './theme.css'   // ← import side-effect pour que Vite bundle le CSS

const monTheme: ThemeDefinition = {
  id: 'mon-theme',
  name: 'Mon thème',       // texte, ou clé i18n `common.…`
  description: '…',
  shell: 'standard',       // 'standard' | 'terminal' | 'amstrad'
  interaction: 'standard', // 'standard' | 'cli' | 'basic'
  appDefault: true,        // thème de l'app (un seul) ; omis pour un thème optionnel
  fonts: [{ family: 'Ma Police', url: 'https://…' }],
  images: { logoMain: '/images/logo-mon-app.svg' },  // optionnel
  slots: { … },            // optionnel : régions disposées par le thème, voir « Emplacements »
  commands: {              // seulement pour cli/basic
    '/mapage': { route: '/ma-page', description: 'Aller à ma page' },
  },
  builtIn: true,
}

export default monTheme
```

**Champs facultatifs de la définition** (une app qui n'en pose aucun ne change pas) :

| Champ | Effet |
|---|---|
| `load` | Tout ce qu'il faut au thème avant d'être montré (`() => Promise.all([import('./sheets'), import('./slots/MonCadre')])`). Un thème qui n'est pas choisi ne coûte alors que sa définition ; ses feuilles ne sont donc **pas** importées par `index.ts`. Le thème s'applique quand tout est là ; si le chargement échoue, le thème en place reste. L'app attend `visualThemeService.whenReady()` avant son premier rendu. |
| `mui` | Couche MUI du thème : `(base) => createTheme(base, …)`. L'app l'appelle là où elle construit son thème MUI (`themeRegistry.get(id)?.mui`). |
| `chromeColor` | Couleur de la barre du navigateur (`<meta name="theme-color">`) en sombre et en clair ; sans elle, celle de `index.html` revient. |
| `preview` | Vignette de `ThemeGallery` : six couleurs par mode et une esquisse en blocs, dans un cadre de 160 × 100. |

**4. Ajouter les clés i18n** dans `<module>/locales/locales.{en,fr}.json` du module (voir « Locales d'un module » ci-dessous) — jamais dans les `common.*.json` partagés.

### Galerie et essai d'un thème

`ThemeGallery` montre une vignette par thème ; un clic appelle `visualThemeService.tryTheme(id)` : le thème est porté par toute l'app **sans être enregistré**, un rechargement ramène le précédent. `ThemeTrialBar`, montée une fois hors du shell (un changement de thème le remonte), propose de le garder ou de revenir : `endTrial(true | false)`, puis `onEnd(gardé, thème)` pour l'app qui enregistre le choix sur le compte.

```tsx
<ThemeGallery themes={availableThemes} activeId={activeTheme.id} scheme={mode} loadingId={enCours} onChoose={essayer} labelOf={nom} descriptionOf={phrase} ariaLabel="…" />
<ThemeTrialBar labelOf={nom} onEnd={(garde, theme) => garde && enregistrer(theme.id)} />
```

- `setTheme` et `tryTheme` rendent une promesse : tenue quand la page porte le thème, rejetée quand ses fichiers n'ont pas pu être chargés (rien n'a changé). Le dernier thème demandé gagne, même si un autre finit de charger après lui.
- Place de la barre : `--vx-theme-trial-bottom` (au-dessus d'une barre de l'app au pied de l'écran) et `--vx-theme-trial-layer`.
- Le fond et le texte de la page suivent le thème sans rechargement : `ThemeModeProvider` pose les jetons `--color-bg` et `--color-text` eux-mêmes, pas leur valeur du moment.

### Emplacements : un thème qui dispose l'app autrement

Des jetons et des feuilles changent l'aspect ; pour **réorganiser** (autre navigation, autre page d'accueil…), une app ouvre des *emplacements*. Un thème y met son propre composant ; tous les autres gardent la version standard, sans élément ajouté dans le DOM.

**1. L'app déclare ses emplacements**, avec ce que chacun reçoit, par fusion de déclarations (aucune liste dans `common`) :
```typescript
declare module '@/modules_shared/common/theme/types' {
  interface ThemeSlotMap {
    'monapp.cadre': { isMobile: boolean; children: ReactNode }
  }
}
```

**2. L'app pose l'emplacement** là où la région s'affiche, avec sa version standard (le balisage existant, déplacé tel quel) :
```tsx
<ThemeSlot name="monapp.cadre" standard={CadreStandard} slotProps={{ isMobile, children }} />
```

**3. Le thème fournit la sienne**, chargée à la demande (`lazy`) :
```typescript
slots: { 'monapp.cadre': lazy(() => import('./slots/MonCadre')) }
```

Règles :
- Les données, les droits et les actions restent **au-dessus** de l'emplacement et arrivent en props : les deux versions montrent les mêmes faits.
- Un thème ne casse jamais l'app : si sa version plante, `ThemeSlot` affiche la version standard et écrit l'erreur en console. `onOutcome('theme' | 'failed')` permet à l'app d'en garder une trace.
- `loading` est ce qui s'affiche pendant le chargement du composant (rien par défaut).
- Sans `VisualThemeProvider` (tests, page hors de l'app) : version standard.

### Intégration dans l'app

```tsx
// App.tsx (ou équivalent)
import { VisualThemeProvider } from '@/modules_shared/common/theme/VisualThemeContext'
import { ThemeShell } from '@/modules_shared/common/theme/ThemeShell'

function App() {
  return (
    <ThemeModeProvider>
      <VisualThemeProvider>
        <BrowserRouter>
          <ThemeShell appName="MonApp">
            <RouterOutlet />
          </ThemeShell>
        </BrowserRouter>
      </VisualThemeProvider>
    </ThemeModeProvider>
  )
}
```

VisualThemeProvider doit être à l'intérieur de `PreloaderGate` (après le chargement de `configurationService`).

### Palette MUI pilotée par CSS (`ThemeModeProvider`)

`ThemeModeProvider` (mode clair/sombre lu par `useThemeMode()`, `components/ui/theme/ThemeModeContext.ts`) construit le thème MUI à partir de variables CSS lues (valeurs résolues) sur `document.documentElement`, recalculées à chaque changement de mode :

| Palette MUI | Variable CSS | Si absente |
|---|---|---|
| `primary.main` | `--accent-strong` | `#1fcb7d` |
| `secondary.main` | `--color-primary-strong` | `#24d996` / `#0f794d` |
| `background.default` / `.paper` | `--color-bg` / `--color-surface` | `#111418`/`#f2f3f5` · `#181c22`/`#ffffff` |
| `error.main` / `success.main` / `warning.main` | `--color-danger` / `--color-success` / `--color-warning` | défaut MUI |
| `text.primary` / `text.secondary` | `--color-text` / `--color-text-muted` | défaut MUI |
| `divider` | `--color-border` | défaut MUI |

Ces variables doivent être déclarées dans une feuille chargée au démarrage (pas seulement dans un CSS importé paresseusement par une page) et se résoudre en couleur simple (hex/rgb/rgba) — MUI ne sait pas analyser `color-mix()`.

### Anti-FOUC

Chaque app doit ajouter dans son `index.html` (avant `<script type="module">`) :
```html
<script>
  (function () {
    var t = localStorage.getItem('vx_visual_theme');
    if (t) document.documentElement.setAttribute('data-theme', t); // sinon `VisualThemeService` pose le thème de l'app
    document.documentElement.setAttribute('data-color-scheme', 'dark');
  })();
</script>
```

### Images thémées

```tsx
import { useThemeImage } from '@/modules_shared/common/theme/hooks/useThemeImage'

function Header() {
  const logo = useThemeImage('logoMain')
  return <img src={logo} alt="Logo" />
}
```

Les fichiers restent dans `public/images/` (ou un dossier de marque propre à l'app, comme `public/brand/` pour la mascotte d'AgentHub), toujours référencés depuis le thème (`images` du `ThemeDefinition`) et jamais en dur dans un composant. Une app sur le thème `default` sans thème privé enregistre ses images par défaut au démarrage :
```typescript
import { themeRegistry } from '@/modules_shared/common/theme/themes'
themeRegistry.setDefaultImages({ logoMain: '/images/mon-logo.svg' })
```

Pour afficher **le logo de l'app**, préférer `<AppLogo />` (`components/ui/logo/AppLogo.tsx`) à un `<img src={useThemeImage('logoMain')}>` : il montre `logoMain`, sinon le favicon que la page déclare dans `index.html`, sinon rien, jamais une image cassée. Le `Loader` (démarrage, attente d'une route) l'utilise.

### Actions et navigation sémantiques

```tsx
import { ThemeAction } from '@/modules_shared/common/theme/components/ThemeAction'
import { ThemeNav } from '@/modules_shared/common/theme/components/ThemeNav'

// Bouton en mode standard, hint "/launch" en mode CLI
<ThemeAction
  label="Lancer le bot"
  onAction={handleLaunch}
  command="/launch"
  variant="primary"
/>

// Sidebar en standard, barre de hints en CLI
<ThemeNav
  items={navItems}
  renderStandard={(items) => <MySidebar items={items} />}
/>
```

### CSS — règle de migration

Toutes les surcharges dark/light utilisent désormais `[data-color-scheme='dark']` (et non plus `[data-theme='dark']`). L'attribut `data-theme` est réservé au thème visuel sélectionné.

### Config flag

| Clé | Type | Défaut | Description |
|-----|------|--------|-------------|
| `common_themes_enabled` | boolean | `true` | Active/désactive le sélecteur de thème utilisateur |

---

## Composants

| Nom | Description |
| --- | --- |
| `RichTextEditor` (`components/ui/richtext/RichTextEditor.tsx`) | Éditeur WYSIWYG basé sur TipTap (`@tiptap/react` + `starter-kit` + `extension-image` + `extension-text-align` + `extension-text-style` + `extension-color`, toutes en `^3.27.3` dans `package.base.json` de l'app-template), déplacé depuis le module `cms` pour être réutilisable par n'importe quel module `reactcommon` (ex. `user/AdminCommunications.tsx` pour l'en-tête/pied de page e-mail d'un motif, `user/AdminTiers.tsx` pour la description d'un palier). Props : `value: string`, `onChange: (html: string) => void`, `onUploadImage?: (file: File) => Promise<string>` (upload réel d'une image insérée — appelant fourni, plus de couplage `articleId`/`cmsService` en dur ; en son absence, repli en base64 inline), `minHeight?: number` (défaut `260`), `imagesInline?: boolean` (défaut `false` — voir plus bas). Toolbar (dans l'ordre) : gras/italique/souligné/barré/listes/citation, **alignement gauche/centre/droite**, **couleur de texte** (`<input type="color">` caché derrière l'icône + bouton de réinitialisation), lien, insertion d'image par bouton ou glisser-déposer sur la zone d'édition (`preventDefault` pour éviter la navigation plein-page du navigateur), vidéo, YouTube, puis **le sélecteur de style de bloc** (Titre 1 à 4, Corps de texte) tout à la fin — chaque option de ce menu est rendue avec sa propre taille/graisse (`blockTypeStyle`) au lieu d'un texte uniforme, pour prévisualiser réellement le style choisi. **Police (2026-11-27)** : sélecteur `fontFamily` juste avant celui de style de bloc, avec « Par défaut » + les familles de l'app — prop `fonts?: { label, value }[]`, défauts `Inter` et `IBM Plex Mono` (les deux familles du site). Appliqué via un petit attribut `fontFamily` ajouté au mark `textStyle` par une `Extension` locale (pas de dépendance `@tiptap/extension-font-family` supplémentaire), donc conservé dans le HTML enregistré (`style="font-family: …"`) et relu à l'édition.

**Images — lien, alignement, `imagesInline`.** L'image (`LinkableImage`, extension locale de `@tiptap/extension-image`) porte un attribut `href` : le mark `Link` ne peut pas s'appliquer à un node atome, donc l'image sélectionnée reçoit un lien via le même bouton « Lien » du toolbar, et `renderHTML` enveloppe alors le `<img>` dans un `<a href>`, ce qui la rend cliquable dans l'e-mail reçu (jamais dans l'éditeur lui-même sur un clic simple — voir plus bas). Par défaut (`imagesInline: false`, comportement des articles CMS/description de palier), l'image reste un bloc à elle seule sur sa propre ligne ; les boutons d'alignement du toolbar centrent alors cette ligne (via `TextAlign`, sur le paragraphe englobant) exactement comme pour du texte — `updateAttributes`/`setTextAlign` remontent au paragraphe ancêtre même quand la sélection courante est une `NodeSelection` sur l'image, pas une sélection de texte. Avec `imagesInline: true` (activé sur les 4 zones en-tête/pied de page de motif d'`AdminCommunications.tsx`), l'image devient un node **inline** au même titre qu'un mot de texte : plusieurs images peuvent alors cohabiter sur une même ligne (ex. une rangée d'icônes réseaux sociaux), un espace tapé au clavier entre deux les sépare, et centrer la ligne centre le groupe entier — c'est ce que produit désormais `EmailLayoutService.renderSocialRow()` (back, module `common`) : un unique `<p style="text-align:center">` d'`<a href><img></a>` inline séparés par `&nbsp;`, plutôt qu'un `<table>` de cellules (qui n'a pas d'équivalent dans le schéma TipTap ici — aucune extension table chargée — et se faisait donc silencieusement disperser/écraser au premier chargement dans la zone d'édition).

**Image responsive à l'export.** `LinkableImage.renderHTML()` fusionne désormais `style: 'max-width:100%;height:auto;'` en tout premier (priorité la plus basse — `mergeAttributes` fusionne `style` propriété par propriété, jamais en écrasant toute la chaîne, donc un futur style explicite par image gagnerait) avant `this.options.HTMLAttributes`/`HTMLAttributes` : `insertImageFile()`/`setImage({ src, alt })` ne fixe autrement aucune taille, donc une image insérée s'exportait (`getHTML()`) à sa taille naturelle en pixels, sans aucune contrainte — la règle CSS locale `'& img': { maxWidth: '100%', height: 'auto' }` (`editorSx`) ne s'applique qu'au canevas de CE composant, jamais au HTML exporté, donnant l'illusion trompeuse que l'image était déjà responsive. Concrètement, une bannière d'en-tête de motif de communication (`AdminCommunications.tsx`) forçait tout le tableau e-mail à s'élargir au-delà de 600px sur un viewport étroit (aperçu mobile de l'admin, client mail mobile réel). Le HTML déjà enregistré avant ce correctif reste sans cette propriété tant qu'il n'est pas réédité dans cet éditeur — un filet de sécurité côté rendu existe côté back (`EmailLayoutService.ensureResponsiveImages()`, voir README du module `common` back) et corrige rétroactivement.

**Clic sur un lien dans l'éditeur.** `StarterKit` embarque `@tiptap/extension-link` avec `openOnClick: true` par défaut — un plugin ProseMirror qui intercepte le clic sur n'importe quel `<a>` de l'éditeur (y compris celui de `LinkableImage`, sans rapport avec le mark `Link`) et appelle `window.open()` directement, tout en empêchant la sélection par défaut du node cliqué. Désactivé (`StarterKit.configure({ link: { openOnClick: false } })`) : `handleEditorClick` gère alors lui-même le clic sur un lien (texte ou image) — bloqué sur un clic simple (juste édition/sélection normale), laissé au comportement natif du navigateur (nouvel onglet) sur Ctrl/Cmd+clic.

Un échec d'`onUploadImage` affiche une alerte sous la toolbar au lieu d'insérer silencieusement rien. Clés i18n : `common.richtext.editor.*` (`locales/locales.{en,fr}.json` de ce module — première fois que le module front `common` a ses propres fichiers de locale). |
| `TranslateIconButton` (`components/ui/TranslateIconButton.tsx`) + `hooks/useLlmTranslateAvailable.ts` | Bouton icône baguette magique (`AutoFixHighIcon`) + tooltip « Traduire », à placer en `startAdornment` (gauche) d'un `TextField` cible dans n'importe quel module (partagé ou non) qui édite un champ multi-locales, à côté du champ FR source. Props : `{sourceText, targetLocale, sourceLocale?, onTranslated, disabled?}`. Invisible si `useLlmTranslateAvailable()` (probe `GET …/llm-client-accesses/default-model`, mise en cache par session) est `false` ou si `sourceText` est vide. Vit ici plutôt que dans `llm-client` : parle au backend `llm-client` **uniquement par URL** (`POST …/llm-client/translate`), sans importer aucun type de ce module — `common` est lié par toutes les apps, `llm-client` ne l'est pas forcément (un import direct depuis `llm-client` cassait le build de toute app qui ne le lie pas). Clés i18n `llm_translate`/`llm_translateError` servies par `nestcommon/llm-client/locales`. |
| `KpiGrid` / `KpiTile` (`components/ui/charts/KpiGrid.tsx`, exports nommés + défaut `KpiGrid`) + `utils/deltaFormat.ts` | Grille responsive de tuiles KPI, purement présentationnelle (aucune donnée récupérée). `KpiGrid` : `tiles: KpiTileData[]`. `KpiTileData` / props de `KpiTile` : `label: React.ReactNode`, `value: string`, `deltaPct?: number \| null` (vert si > 0, rouge si < 0, grisé si nul ; `null` affiche « — » ; `undefined` masque la variation), `deltaLabel?: string`. `utils/deltaFormat.ts` exporte `formatDelta(value)` (`+1.2%`) et `deltaColor(value)` (chemin de palette MUI). Déplacé depuis le module privé `commerce`. |
| `TrendChart` (`components/ui/charts/TrendChart.tsx`, export nommé + défaut) | Courbe d'évolution dans le temps (`chart.js` + `react-chartjs-2`, déjà dans `package.base.json`). Props : `labels: string[]`, `series: TrendChartSeries[]` (`{ label: string; data: number[]; color?: string }`, palette par défaut de 4 couleurs), `height?: number` (défaut `280`). Légende affichée seulement s'il y a plus d'une série ; axe Y à partir de 0. Déplacé depuis le module privé `commerce`. |
| `CookieConsentBanner` (`components/ui/CookieConsentBanner.tsx`) + `CookieConsentSettingsModal` (`components/ui/CookieConsentSettingsModal.tsx`) + `utils/cookieConsent.ts` (2026-09-14) | Bandeau de consentement cookies, monté une fois depuis `PageLayout.tsx` app-level. Non bloquant (bandeau bas de page, pas d'overlay) — n'apparaît que si `getCookieConsent()` renvoie `null` (cookie `vx_cookie_consent` absent/expiré). Trois actions à poids visuel égal (couleur accent jaune du thème, `var(--accent-strong)`, plus de vert) : « Tout accepter », « Continuer sans accepter » (refus réellement enregistré, pas un simple report), « Personnaliser » → ouvre `CookieConsentSettingsModal` (cookies nécessaires verrouillés actifs, mesure d'audience décochée par défaut, bouton « Enregistrer »). **Le bandeau n'est pas fermable** (aucun bouton X, décision 2026-11-24) : il reste affiché tant qu'aucun choix explicite n'est enregistré (tout accepter, refuser, ou enregistrer depuis la modale). La modale, elle, se ferme (X/Escape/backdrop) sans rien enregistrer et rend la main au bandeau ; à l'ouverture elle reflète le choix déjà enregistré (interrupteur d'audience = valeur actuelle, éteint sans choix), pour que « Gérer mes cookies » permette réellement de retirer un consentement. Prop optionnelle `policyHref` (route de la politique cookies de l'app) : ajoute un lien « En savoir plus » (`common.cookieConsent.banner.policy`) après le texte, `Link` du routeur quand le bandeau est dans un `<Router>`, ancre simple sinon (page servie hors routeur) ; sans la prop, rien ne change. Le bandeau se masque aussi dès qu'un choix est enregistré ailleurs (écoute de `COOKIE_CONSENT_CHANGED_EVENT`, ex. lien « Gérer mes cookies » d'un pied de page). `setCookieConsent()` écrit le cookie client (`Max-Age` 6 mois — fenêtre de validité CNIL) et journalise l'action côté backend en fire-and-forget (`POST /api/v1/cookie-consent`, voir README `common` back). `hasConsent('audienceMeasurement')` est le point de contrôle prêt à l'emploi pour un futur script d'analytics (aucun câblé à ce jour) — voir README backend pour la contrainte des 13 mois qui s'appliquera alors aux cookies de CE script. |
| `AppLogo` (`components/ui/logo/AppLogo.tsx`) + `appLogoSources.ts` (2026-12-16) | Le logo de l'app, sans jamais d'image cassée : `logoMain` du thème (ou `src`), sinon les favicons déclarés par la page (`<link rel="icon">`, `apple-touch-icon` ; SVG d'abord, puis le plus grand), sinon rien (`null`). Une source en échec est écartée pour toute la page, donc un second logo (le `Loader` d'une route après celui du démarrage) passe directement à la suivante. Props : `src?`, `alt?` (défaut `''`), `className?`, `style?`, `sx?`. Utilisé par `Loader` (`components/ui/loader/Loader.tsx`, dont `logoSrc` reste un remplacement de `logoMain`). Ordre et filtrage testés (`appLogoSources.spec.ts`). |
| `confirm()` + `ConfirmHost` (`components/ui/confirm/`) | Dialogue de confirmation par promesse : `if (await confirm({ titleId, messageId?, params?, confirmLabelId?, cancelLabelId?, danger? })) …`. Monter `<ConfirmHost />` une seule fois dans la coquille de l'app. Échap, clic hors du dialogue et « Annuler » répondent `false`. File d'attente séquentielle (`createConfirmQueue`, testée) : deux appels simultanés s'affichent l'un après l'autre. Focus piégé dans le dialogue puis rendu à l'élément d'origine (MUI) ; focus initial sur « Confirmer », ou sur « Annuler » avec `danger` (bouton rouge). Clés `common.ui.confirm.*`. |
| `InfoTip`, `LabelWithTip`, `HelpBody` + type `Help` (`components/ui/help/`) | Info-bulle d'aide « ? » (16 px, ne prend pas de place au contrôle décrit). S'ouvre au survol, au focus clavier et au toucher/clic, se ferme avec Échap. `Help` = `{ titleId?, title?, bodyId?, body?: ReactNode, tipId?, tip? }` : chaque texte est une clé i18n (prioritaire) ou une chaîne déjà traduite (données venant d'un serveur). `<InfoTip {...help} side? />`, `<LabelWithTip help={help}>Libellé</LabelWithTip>`, `<HelpBody {...help} />` (contenu seul, réutilisable dans un `Tooltip`). Clés `common.ui.infoTip.*`, `common.ui.help.tip`. |
| `Kbd`, `TipIconButton` (`components/ui/kbd/`, `components/ui/iconbutton/`) | `<Kbd>Ctrl+K</Kbd>` : raccourci clavier. `TipIconButton` = `IconButton` MUI + nom accessible + info-bulle : `labelId` (clé i18n, nom et texte de l'infobulle), `kbd?`, `hintId?` (explication longue, l'infobulle passe en mode riche), `tone?: 'ghost' \| 'default' \| 'danger'`, `active?` (`aria-pressed`), `tipSide?`, plus toutes les props d'`IconButton`. Fonctionne désactivé (l'infobulle reste). Aucun `IconButton` n'était exporté par `common` : pas de conflit de nom (celui de MUI reste utilisable tel quel). |
| `ProgressBar`, `IndeterminateBar` (`components/ui/progress/`) | `<ProgressBar done total rate? etaSeconds? />` (octets) : « 12 Mo / 340 Mo · 4 % », débit, temps restant (estimé depuis `rate` si `etaSeconds` absent) ; total inconnu = « Préparation… ». `<IndeterminateBar message? detail? sinceEpochSeconds? />` : sans pourcentage, avec temps écoulé rafraîchi chaque seconde. Formatage localisé par `Intl` (langue de `i18n.getLang()`), puissances de 1024 : `formatBytes`, `formatRate`, `formatDuration`, `formatClock`, `computePercent`, `estimateRemaining` (`progressFormat.ts`, testés). Clés `common.ui.progress.*`. |
| `FileDropzone`, `useWindowDrop` (`components/ui/filedrop/`) | `<FileDropzone accept? multiple? maxSizeBytes? onFiles onRejected? disabled? />` : zone de dépôt et sélecteur (clic, Entrée, Espace). `useWindowDrop({ accept?, multiple?, maxSizeBytes?, enabled?, onFiles, onRejected? })` : dépôt sur toute la fenêtre, renvoie `{ dragging }` pour afficher une surcouche ; ne réagit qu'aux glissements de fichiers. `accept` suit l'attribut HTML (`image/*,.pdf,audio/wav`). Le filtrage (`filterFiles`, testé) sépare acceptés et rejetés avec la raison (`type`, `size`, `count` — hors `multiple`, seul le premier fichier acceptable est gardé). Aucun envoi réseau : brancher `onFiles` sur `httpService.upload`. Clés `common.ui.dropzone.*`. |
| `SchemaParamsForm`, `SchemaParamsPopover` (`components/ui/schemaform/`) | Formulaire de réglages généré depuis un schéma générique `ParamsSchema` (liste de `ParamField`, voir `schemaTypes.ts`). Champs : `int`/`float` (`default`, `min?`, `max?`, `step?` ; curseur si `min` et `max` sont donnés, sinon champ numérique), `bool`, `select` (`options`), `text` (`placeholder?`). Communs : `key`, `labelId`/`label`, `help?` (`InfoTip`), `advanced?` (section repliable), `showWhen?: { key, equals }`. Contrôlé : `values` (clé absente = défaut), `onChange(patch)` reçoit la valeur déjà normalisée (bornée, arrondie ; `coerceValue`). `titleId?` affiche un titre et le bouton « Valeurs par défaut » ; `children` s'insère après les contrôles de base. `SchemaParamsPopover` ajoute le bouton déclencheur (`triggerLabelId`, `icon?`, `width?`) avec un point quand une valeur diffère du défaut. Logique pure testée dans `schemaControls.ts`. Clés `common.ui.schemaForm.*`. |
| `Waveform`, `WaveformPending`, `AudioPlayer`, `useSharedAudioPlayer`, `useMicRecorder`, `Lightbox`, `VideoPoster` (`components/ui/media/`, import par `index.ts`) | Composants médias génériques (aucun modèle ni API métier : données et rappels en props). **`Waveform`** `{ peaks, progress?, onSeek?, floor?, active?, keyboardStep?, height? }` : barres 0..1 ; avec `onSeek`, clic/glisser et clavier (flèches, PageUp/Down, Début/Fin) ; sans `onSeek`, lecture seule. **`WaveformPending`** `{ fraction?, active?, bars?, height? }` : barres animées (désactivées par `prefers-reduced-motion`). **`AudioPlayer`** `{ id, url, peaks?, duration?, autoPlay?, compact?, rates?, footer?, onAutoPlayBlocked? }` : lecture/pause, onde, horloge, menu de vitesse. **`useSharedAudioPlayer(id, url)`** : un seul `<audio>` par onglet (`getSharedAudioPlayer()`), donc lancer un son arrête l'autre ; renvoie `{ current, playing, time, duration, rate, blocked, toggle, play(startAt?), pause, seek(fraction), setRate, stop }` ; `play` ne met jamais en pause (lecture automatique), `blocked` passe à vrai si le navigateur refuse. Logique dans `createSharedPlayerStore(element)` (élément injectable, testé). **`useMicRecorder({ onDone, fileName?, toWav? })`** : renvoie `{ state, seconds, level (0..1), start, stop, cancel, reset }` ; `state` ∈ `idle, requesting, recording, processing, denied, no-device, error, unsupported` (refus de permission = état, pas exception) ; `onDone({ blob, wav, seconds })`, `wav` = WAV mono 16 bits (`null` si le décodage échoue) ; pistes et `AudioContext` libérés à l'arrêt, à l'annulation et au démontage. Utilitaires purs testés : `computePeaks(samples, bins)`, `downmixToMono(channels)`, `encodeWavMono(samples, rate)` (`ArrayBuffer`), `rmsLevel`, `classifyMicError` ; navigateur : `toMonoWavFile(blob, name)`, `readAudioPeaks(blob, bins)`. **`Lightbox`** `{ items: LightboxItem[], index, onIndexChange, onClose, actions?, sidePanel?, sidePanelOpen?, thumbnails? }` (`LightboxItem` = `{ id, type: 'image' \| 'video', url, thumbUrl?, alt?, caption? }`) : plein écran, ←/→ (sans bouclage, ignorés dans un champ de saisie), Échap, compteur, clic sur une image pour zoomer, vidéo en lecture automatique ; `actions` (nœud ou `(item, index) => nœud`) ajoute des boutons à la barre, `sidePanel(item, index)` un panneau de détails avec bouton d'affichage ; l'appelant gère suppression et liste (index contrôlé, `clampIndex` après retrait). **`VideoPoster`** `{ src, poster, width?, height?, durationSeconds?, caption?, alt?, onOpen, overlay? }` : vignette au ratio réel, aperçu muet en boucle au survol ou au focus, repli sur l'image si la vidéo échoue, pastille de durée. Clés `common.ui.media.*` (dont `mic.*` pour les messages d'état du micro, affichés par l'appelant). Tests : `*.spec.ts` du dossier (pics, WAV octet par octet, downmix, file du lecteur, navigation). |

| `DonateButton` (`components/ui/DonateButton.tsx`) + `DonationDialog`/`AmountPicker`/`CryptoPayPanel`/`StripePanel`/`PaypalPanel` (`components/ui/donation/`) + `services/donationApi.ts` + `hooks/useDonationConfig.ts` + `AdminDonations` (`components/ui/AdminDonations.tsx`, découvert automatiquement par `AdminPage`) | Widget de don autonome, sans `plugin.tsx` ni emplacement imposé : `<DonateButton />` s'intègre où l'app le souhaite (footer, en-tête, page dédiée) et ouvre `DonationDialog`. Non-custodial — aucune confirmation/suivi de paiement, voir README `common` back, section « Dons ». `DonationDialog` affiche `AmountPicker` (presets + montant libre, `parseAmountInput` testé) puis un onglet par méthode activée et configurée (`useDonationConfig` → `GET …/donations/config`) : `CryptoPayPanel` (Bitcoin/EVM/Solana — adresse + QR `qrcode.react` + bouton copier, montant via `GET …/donations/quote`), `StripePanel` (`POST …/donations/stripe/checkout-session`, ouvre l'URL Stripe Checkout dans un nouvel onglet), `PaypalPanel` (lien `paypal.me/<user>/<montant>USD`, aucun appel backend). `AdminDonations` lit/écrit les clés `donations_*` via `moduleConfigService.getModuleConfig('common')`/`updateModuleConfig('common', …)` (champs `hidden: true` du schéma générique, donc invisibles dans le formulaire générique). Clés i18n `common.donations.*`. |

## Internationalisation — `I18nLabel` / `i18n.get()`

**Aucun libellé de repli n'est possible : c'est délibéré.** Une traduction manquante doit
apparaître à l'écran sous forme de clé brute (`user.admin.tiers.title`) pour être détectée
et corrigée, jamais être masquée par un texte codé en dur (règle `CLAUDE.md` §5).

```tsx
<I18nLabel id="user.admin.tiers.title" />
<I18nLabel id="commerce.product.period.every" params={[count]} />   // substitue {0}, {1}, …
i18n.get('user.account.subscription.renewalText', [date]);
```

### API

| Signature | Notes |
|---|---|
| `<I18nLabel id params? nolf? />` | `params` alimente les jokers `{0}`, `{1}`, … de la traduction |
| `i18n.get(key, params?)` | retourne `key` telle quelle si la clé est absente |
| `i18n.getForLang(key, lang)` | lecture dans une langue précise, sans substitution |

### Nom du site dans les libellés

Les clés `common.banner.devNotice.*`, `common.disclaimer.footer` et `common.auth.signup` contiennent
le joker `{0}` = nom du site. Côté front, le nom du site est la clé de locale `custom.app.name`
(`back/src/locales/custom.<lang>.json`, rempli avec `{{SITE_NAME}}` à la création du projet) :

```tsx
<I18nLabel id="common.disclaimer.footer" params={[i18n.get('custom.app.name')]} />
```

Côté back (e-mails…), le nom provient de `BrandService.getSiteName()` (clé de config `common_brand_siteName`),
transmis en paramètre de `LocaleService.translate(key, lang, [siteName])`.

### Rupture d'API (2026-08-30)

Le prop `defaultLabel` de `<I18nLabel>` et le 2ᵉ argument `defaultLabel` de `i18n.get()`
**ont été supprimés**. Ils masquaient silencieusement les clés absentes.

Migration d'un projet consommateur, **dans cet ordre** :

1. `node .libs/apptemplate/scripts/check-i18n.mjs` depuis `front/` — recense les clés
   référencées mais absentes. Les combler AVANT de retirer les replis, sinon l'interface
   affichera des clés brutes.
2. Retirer les `defaultLabel={…}` des `<I18nLabel>` et les valeurs de repli des appels
   `i18n.get(key, 'texte')` / `i18n.get(key) ?? 'texte'`.
3. Réécrire `i18n.get(key, undefined, params)` en `i18n.get(key, params)`.
4. Cas particulier : si un `defaultLabel` variait selon une condition alors que `id` était
   fixe, la distinction est portée par le libellé de repli et serait perdue — rendre `id`
   ternaire avec deux clés distinctes, définies dans les locales du module concerné.

Les locales d'un module vivent dans `<module>/locales/locales.{en,fr}.json` et sont livrées
avec lui : un module doit être autosuffisant, sans dépendre des clés d'un module voisin.

## Fuseau horaire de l'app (`core/appTimeZone.ts`)

Pour une app où la personne choisit son fuseau. Sans appel à `installAppTimeZone()`, rien ne change : tout reste à l'heure de l'appareil.

- `installAppTimeZone()` (une fois, avant le premier rendu) puis `setAppTimeZone(fuseau | null)` : `Date#toLocale…String` et `Intl.DateTimeFormat` prennent ce
  fuseau par défaut, dans l'app comme dans les modules partagés ; un `timeZone` donné par l'appelant l'emporte.
- `zonedParts`, `zonedDate`, `dayKeyOf`, `sameZonedDay`, `zoneOffsetMinutes`, `toDateTimeInput`, `fromDateTimeInput` : à utiliser à la place des champs locaux de
  `Date` (`getHours`, `new Date(y, m, d)`), qui restent ceux de l'appareil.
- `deviceTimeZone()` : le fuseau de l'appareil, quel que soit le choix. `onAppTimeZone(écouteur)` : prévenu à chaque changement.
