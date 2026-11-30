# Module conversation (front)

> Contre-partie front de `nest/conversation` (`back/.libs/vx-public/nest/conversation/README.md`) : lire ce README avant de toucher au module ou de recréer
> une interface de conversation dans une app. Plan : `docs/conversation/integration-coeur-conversation.md` du projet AgentHub (phase P6, version 2), lots C1, C3a, C4b, C5a et CX0.
> Licence MIT. **Dernière vérification contre les sources : 2026-11-30.**

## Rôle

Le côté navigateur de l'hôte du cœur de conversation partagé (`vx-conversation-core`). Le squelette (C1) ne livrait aucune interface ; **C3a livre les questions** : la modale `ConversationQuestionModal`, la liste des
questions ouvertes, le déroulé de la preuve récente (`answerWithStepUp`) et l'appel des routes `tickets` du back. **Aucun cœur WASM n'est chargé** : la question est mise en mots par le serveur (même contrat que
`InteractionQuestionModal` de `interaction`, dont elle reprend le comportement), donc DP-6 reste tenue sans rien à charger. Le kit React compilé (`core/kits/react`) n'est pas vendu ici : il arrivera avec la messagerie (C8),
quand une page rendra des plans du cœur ; il sera chargé à la demande par `conversationCoreLoader`. **C4b livre la liaison Telegram** : `ConversationTelegramLinks` (les robots que la personne peut utiliser, ses comptes liés, le code à usage unique) sur les routes `channels` du back. **C5a livre les notifications** (`notify/`) : les préférences de la personne (heures calmes, fuseau, canaux), son Web Push (abonner ce navigateur) et sa boîte de notices, sur les routes `notify` du back, et les gestionnaires du service worker (`installConversationPushHandlers`). Les autres composants de réglage viennent avec les lots qui en ont besoin. **CX0 livre ce que les apps qui quittent `interaction` en prennent** (`host/`, `admin/`) : l'hôte `ConversationHost` (toast / notification native / modale de question, sur les flux `conversation.notices` et `conversation.tickets`), l'invite `ConversationBrowserPrompt`, la pastille `ConversationInboxBadge`, la page de la personne, le panneau des canaux des administrateurs (onglet auto-découvert `components/ui/AdminChannels.tsx`), le choix d'affichage dans les préférences, et un plugin à options (tout éteint par défaut) ; la table « Migration interaction → conversation » dit symbole par symbole ce qui remplace quoi.

Parité web / Quest : la modale, la liste et les trois composants de notifications sont **génériques** et prennent une `surface` (`web` par défaut, `quest`) : même route, même déroulé step-up, mêmes libellés ; l'emplacement dans Quest (`ApprovalDialog`, dialogue d'un poste)
est celui de l'app (AgentHub : lot C3b, `front/src/modules/agenthub/README.md` « Parité web / Quest »).

## Structure

| Fichier | Rôle |
| --- | --- |
| `plugin.tsx` | `export const plugin = createConversationPlugin` (fabrique, `pluginId` `conversation`, `ConversationPluginOptions`). **Sans option : aucun** fournisseur, action d'en-tête, route, menu ni préchargement (lier le module rend seulement `react/conversation` importable). CX0, chaque partie derrière son option (toutes `false` par défaut ; une option du mauvais type, ou un chemin qui n'est pas un chemin d'app, lève au démarrage) : `host` (monte `<ConversationHost />`, fournisseur `inner`), `headerBadge` (`ConversationInboxBadge` dans l'en-tête, pour une personne connectée, mène à `path`), `routes` (la page de la personne à `path`, garde `RequireAuth`, chargée à la demande), `path` (défaut `/conversation`), `adminChannels` (l'onglet « Channels » de l'admin). |
| `pluginState.ts` | Ce que le plugin a allumé, lu par les parties montées hors de lui (`conversationPluginState.adminChannels` : l'onglet d'admin auto-découvert ne s'affiche que si l'app l'a demandé). |
| `host/` | CX0. `pure/inappDisplay.ts` (`decideInappDisplay` : natif seulement pour l'affichage `browser` et la permission `granted` ; `displayNotice` : tout échec du natif retombe sur le toast ; `noticeTag` ; `shouldPromptForPermission`), `pure/hostRules.ts` (`createConversationHostRules` : les décisions de l'hôte, dépendances injectées), `pure/showNotice.ts` (`showConversationNotice` : toast cliquable vers un chemin de l'app seulement, `critical` en erreur), `pure/webPushSession.ts` (l'abonnement Web Push suit la personne connectée), `pure/badge.ts`, `browser/browserNotifications.ts` (permission vivante, « ne plus proposer » en `localStorage` sous `try/catch` : `vx.conversation.browserPromptDismissed`, notification native par le service worker sinon `new Notification`, `disableThisBrowserPush`), `components/{ConversationHost, ConversationBrowserPrompt, ConversationInboxBadge, ConversationPage}`, `styles/{tokens,host}.css`, `index.ts`. |
| `admin/` | CX0. `services/adminApi.ts` (`conversationAdminApi.{channels, setAdminDisabled}`), `types/adminTypes.ts`, `components/ConversationChannelsAdminPanel.tsx` (tableau triable `useSortableTable` / `TableSortLabel` : personne, canal, état, mise à jour ; « Couper » / « Rétablir »). |
| `components/ui/AdminChannels.tsx` | Onglet « Channels » du module dans la page d'admin (auto-découvert, `isAvailable` = l'option `adminChannels`). |
| `loadConversationCore.ts` | `createLazyLoader(importer)` : n'importe rien avant le premier `load()`, une seule fois pour tous les appelants, un échec n'est pas gardé (nouvel essai au prochain appel) et devient une `ConversationCoreUnavailableError` à code (`CORE_NOT_VENDORED`, `CORE_LOAD_FAILED`) sans la cause. `conversationCoreLoader` : le chargeur du cœur navigateur ; son importeur dit « non vendu » tant que `core/` n'existe pas. |
| `index.ts` | Surface publique. |
| `styles/tokens.css` | Les 45 jetons `--vcc-*` du kit React (le seul fichier de couleurs du kit) **mappés** sur le contrat commun `react/common/theme/tokens.css` (`--color-*`) : aucune couleur littérale ; la règle `:root` l'emporte sur les défauts `:where(:root)` du kit et suit le thème et le mode sombre de l'app. Le tableau de l'habillage `scene` (Quest) est remappé par l'app sur ses jetons de jeu. |
| `locales/locales.{en,fr}.json` | Un seul jeu de libellés pour tout le module : questions, canaux, notifications, un libellé par code d'erreur du chargeur (`conversation.error.<code>`). |
| `types/conversationTypes.ts` | `ConversationTicketDto`, `ConversationTicketHandle`, `ConversationText`, les codes d'erreur (`CONVERSATION_ERROR_CODES`, et `CONVERSATION_CHANNEL_ERROR_CODES` des routes `channels`) et `ConversationApiError` ; C4b : `ConversationChannelDto`, `ConversationChannelBotDto`, `ConversationChannelLinkDto`, `ConversationLinkCodeDto`. |
| `services/conversationApi.ts` | `conversationApi.{tickets, ticket, answer, channels, telegramLinkCode, unlinkTelegram}` et `toApiError`. |
| `pure/` | `text.ts` (texte du cœur, compte à rebours), `stepUp.ts` (`answerWithStepUp`, `stepUpRequestOf`), `ticketView.ts` (`viewOf` : ce que la modale montre, décidé du billet et de l'horloge), `channelsView.ts` (C4b : le canal Telegram de la personne, ses liaisons avec leur robot, le lien `t.me` bâti seulement d'un nom de robot et d'un code de forme attendue, « code encore utile », libellé d'erreur). |
| `hooks/` | `stepUpRegistry.ts` (`registerConversationStepUp`, `conversationStepUpHandler`, `useHasConversationStepUp`), `useConversationTicket.ts` (`useConversationTicket`, `useConversationOpenTickets`, flux `conversation.tickets` par `useLiveResource` : sondage seulement quand le flux est indisponible). |
| `components/` | `ConversationQuestionModal` (portail : `{ handle, onClose, surface? }`), `ConversationQuestionView` (la modale sans portail ni hook), `ConversationQuestionList` / `ConversationQuestionListView` (les questions ouvertes, chacune ouvre la modale), `ConversationTelegramLinks` / `ConversationTelegramLinksView` (C4b : liaisons Telegram), `ConversationText` (`CqText`, `CqLabel`). |
| `styles/conversation.css` | Les classes `cq-*` (couleurs : jetons de `tokens.css` seulement). |
| `notify/` | C5a, les notifications : `types/notifyTypes.ts` (DTO, codes d'erreur `NOTIFY_ERROR_CODES`), `services/notifyApi.ts` (`conversationNotifyApi.{prefs, updatePrefs, webpush, subscribe, unsubscribe, notices, readNotice}`, `toNotifyError`), `pure/notifyView.ts` (libellés, état d'un canal, formulaire des préférences → patch, lien d'une notice : un chemin de l'app seulement, jamais `//` une fois normalisé), `pure/pushSubscription.ts` (prise en charge du navigateur, état de l'abonnement, clé VAPID publique → octets), `pure/pushHandlers.ts` (`installConversationPushHandlers`, `pushPayloadOf`, `clickTargetOf`), `hooks/{useConversationNotifyPrefs, useWebPushSubscription, useConversationNotices}.ts` (flux `conversation.notices` par `useLiveResource`), `components/{ConversationNotifyPrefs, ConversationWebPush, ConversationNotices}` (+ `…View` purs), `styles/{tokens,notify}.css`, `index.ts` (ré-exporté par le `index.ts` du module). Les libellés sont dans `locales/` du module. |
| `core/` | **Absent.** Le lot qui apporte le kit React vend la partie navigateur de l'archive : `node ../../nest/conversation/scripts/vendor-core.mjs --from <archive.tgz> --dest ../../react/conversation/core --only facade/esm,web,types,kits/react,kits/messages,schema` (même script, mêmes vérifications que le back ; `--check --dest …` en CI), puis remplace l'importeur par `() => import('./core/facade/esm')`. Les règles génériques du gabarit (`theme:check` saute un dossier à `SHA256SUMS`, l'outil d'en-têtes aussi) s'appliquent sans changement. |

## Services

Tous les appels passent par `configurationService.getApiUrl('conversation')` + le chemin ; une erreur HTTP devient `{ code, status, details }` (`toApiError`, `UNKNOWN` pour un code inconnu).

| Méthode | Endpoint | Description |
| --- | --- | --- |
| GET | `/conversation/me/tickets?open=1` (`conversationApi.tickets`) | Les questions ouvertes de la personne. |
| GET | `/conversation/me/tickets/:handle` (`conversationApi.ticket(handle)`) | Une question par sa **poignée** (`404` si ce n'est pas la sienne, si elle est inconnue ou si l'identifiant n'est pas une poignée). |
| POST | `/conversation/me/tickets/:handle/answer` (`conversationApi.answer(handle, actionId, stepUpProof?, surface?)`) | Répondre ; `STEP_UP_REQUIRED { methods, purpose }` quand une preuve récente est nécessaire. |
| GET | `/conversation/me/channels` (`conversationApi.channels`) | Les canaux de la personne : les robots qu'elle peut utiliser (celui de l'opérateur, le sien) et ses comptes liés (libellé, robot, date ; jamais l'identifiant du compte). |
| POST | `/conversation/me/channels/telegram/link-code` (`conversationApi.telegramLinkCode(instance?)`) | Un code à usage unique pour ce robot (sans `instance` : celui de l'opérateur, sinon le sien), montré une fois, avec son échéance et le `@nom` du robot. `CHANNEL_UNAVAILABLE`, `NOT_FOUND`. |
| DELETE | `/conversation/me/channels/telegram/links/:linkId` (`conversationApi.unlinkTelegram(linkId)`) | Délie un compte de la personne (celui d'un autre, inconnu : `NOT_FOUND`). |
| GET | `/conversation/me/prefs` (`conversationNotifyApi.prefs`) | Préférences et canaux de la personne. |
| PUT | `/conversation/me/prefs` (`conversationNotifyApi.updatePrefs(patch)`) | Enregistre les champs donnés (heures calmes, fuseau, contournement, interrupteurs de canal). |
| GET | `/conversation/me/webpush` (`conversationNotifyApi.webpush`) | Disponible ?, clé publique VAPID, nombre de navigateurs. |
| POST | `/conversation/me/webpush` (`conversationNotifyApi.subscribe(body)`) | Abonne ce navigateur. |
| POST | `/conversation/me/webpush/unsubscribe` (`conversationNotifyApi.unsubscribe(endpoint)`, corps `{ endpoint }`) | Désabonne ce navigateur (le point d'accès n'est jamais dans l'URL). |
| GET | `/conversation/me/notices` (`conversationNotifyApi.notices({ unread?, limit? })`) | La boîte, avec le compte de non lues. |
| GET | `/conversation/me/inbox` (`conversationNotifyApi.inbox()`) | CX0 : les questions ouvertes et les notices non lues, avec leur nombre (pastille, hôte). |
| GET | `/conversation/me/notices/:id` (`conversationNotifyApi.notice(id)`) | CX0 : une notice de la personne (`NOT_FOUND` pour celle d'un autre). |
| POST | `/conversation/me/notices/read` (`conversationNotifyApi.readNotices(ids \| 'all')`) | CX0 : lit plusieurs notices (`{ ids }`, 100 au plus) ou toutes (`{ all: true }`). |
| GET | `/admin/conversation/channels` (`conversationAdminApi.channels({ userId?, channel? })`) | CX0, administrateur actif : les interrupteurs de canal des personnes (métadonnées). |
| PATCH | `/admin/conversation/users/:userId/channels/:channel` (`conversationAdminApi.setAdminDisabled(userId, channel, disabled)`) | CX0 : coupe ou rétablit le canal d'une personne (son interrupteur à elle n'est pas touché). Un compte qui n'est plus actif (une ligne restée d'une personne désactivée) : `INVALID_INPUT`, rien n'est écrit ; le panneau affiche l'erreur (`conversation.notify.error.INVALID_INPUT`). |
| POST | `/conversation/me/notices/:id/read` (`conversationNotifyApi.readNotice(id)`) | Lit (acquitte) une notice. |

## Composants

| Composant | Rôle |
| --- | --- |
| `ConversationQuestionModal` | La question en modale : résumé, champs, actions (une action que ce canal ne peut pas répondre est désactivée avec les canaux qui le peuvent), compte à rebours (urgent sous une minute), indication « preuve récente » ; pendant l'envoi : chargement, fermeture bloquée, fond flouté (`aria-busy`) ; une question close ailleurs montre son issue ; une question `freshProof` sans interface de step-up enregistrée est désactivée. Props : `handle` (la poignée de la question), `onClose`, `surface?`. |
| `ConversationQuestionList` | Les questions ouvertes de la personne, en direct ; chaque ligne ouvre la modale. |
| `ConversationTelegramLinks` | Le Telegram de la personne (routes `channels`) : ses robots (de l'opérateur, le sien) avec « Lier un compte », ses comptes liés (libellé, robot, date, « Délier »), et le code à usage unique une fois demandé (lien `t.me` quand le nom du robot est connu, commande `/start <code>`, compte à rebours, « code utilisé » dès qu'un compte de plus est lié : relu toutes les 3 s tant qu'un code est montré). Props : `surface?` (`web` par défaut, `quest`), `linkDisabled?` (l'app a éteint son canal), `onCopy?` (copier la commande), `renderQr?(href)` (le QR de l'app), `onChange?` (une liaison est apparue ou partie : l'app relit son propre état). |
| `ConversationTelegramLinksView` | Le même sans hook (pur : props `channel`, `loading`, `code`, `now`, `busy`, `error`, callbacks). |
| `ConversationNotifyPrefs` / `ConversationNotifyPrefsView` | C5a : les préférences de la personne (heures calmes, fuseau, contournement `critical`, un interrupteur par canal que l'app sert, avec la raison quand il ne peut pas être allumé ou qu'un administrateur l'a éteint ; les approbations et alertes de sécurité ne sont jamais muettes). Props : `surface?` (`web` par défaut, `quest`) ; CX0 `displayChoice?` (le choix d'affichage dans l'app, toast ou notification du navigateur : seulement là où l'app monte `ConversationHost`, qui l'applique ; éteint par défaut). |
| `ConversationWebPush` / `ConversationWebPushView` | C5a : abonner ou désabonner CE navigateur (permission, `pushManager.subscribe` avec la clé publique du serveur) ; indisponible, non pris en charge et refusé sont des états dits. Props : `surface?`. |
| `ConversationNotices` / `ConversationNoticesView` | C5a : la boîte de la personne, la plus récente d'abord, non lues marquées, un clic acquitte ; en direct (`conversation.notices`). Props : `surface?`. |
| `ConversationHost` | CX0 (successeur d'`InteractionHost`), à monter une fois (ou option `host` du plugin) ; rien sans personne connectée (`sessionAuth.mode === 'users'`). Suit `conversation.notices` : une notice créée est lue (`GET /me/notices/:id`) et montrée en toast, ou en notification native quand la personne a choisi `browser` et que le navigateur le permet (repli silencieux sur le toast) ; l'entrée de boîte d'une question (`conversation.question`) n'est jamais montrée ainsi. Suit `conversation.tickets` : une question ouverte ouvre `ConversationQuestionModal` si l'onglet est visible et qu'aucune modale n'est ouverte. À la reprise du flux, relit les questions et propose une question manquée (jamais une que la personne a fermée) ; au montage, les questions déjà là ne sont pas reproposées ; `?conversation=inbox` (lien d'un canal externe) ouvre la première question ouverte. Quand la personne connectée change (déconnexion, autre compte), l'abonnement Web Push de ce navigateur est retiré. |
| `ConversationBrowserPrompt` / `ConversationBrowserPromptView` | CX0 (successeur de `BrowserNotificationPrompt`) : « Activer les notifications du navigateur », seulement si la personne a choisi l'affichage `browser`, que le navigateur peut encore demander (`default`) et qu'elle ne l'a pas écartée ; la permission n'est demandée que depuis le clic. À placer par l'app. |
| `ConversationInboxBadge` | CX0 (successeur d'`InteractionInboxBadge`) : questions ouvertes + notices non lues (`99+`), en direct ; props `onOpen?`. |
| `ConversationChannelsAdminPanel` | CX0 (successeur d'`InteractionChannelsAdminPanel`) : les canaux des personnes, triables, avec l'arrêt d'administrateur. |
| page `host/components/ConversationPage` | CX0 (option `routes`) : l'invite, les questions ouvertes, la boîte, le Web Push de ce navigateur, les préférences. |
| `ConversationQuestionView`, `ConversationQuestionListView` | Les mêmes sans portail ni hook (testables, et pour une app qui habille la question dans son propre cadre : dialogue de Quest). |

Les trois composants de notifications ont les mêmes corps sur le web et dans Quest (`surface="quest"` change le cadre, pas le contenu). **Service worker** : dans le `sw.ts` de l'app, `installConversationPushHandlers(self)` (le `push` montre `{ title, body, tag, url }` avec son `tag` ; le clic n'ouvre qu'un chemin de l'app ou une URL de son origine, jamais un chemin qui commence par `//` une fois normalisé). Le module n'enregistre aucun service worker.

**Pour un module qui ouvre la modale de façon facultative** (`react/mcp-access` de vx-private, comme il le fait de `InteractionQuestionModal`) : le fichier `components/ConversationQuestionModal.tsx` exporte `ConversationQuestionModal` (props
`{ handle, onClose }` : **pas** le `{ ticketId, onClose }` d'`InteractionQuestionModal`, un id de billet seul ne nomme rien, voir ci-dessous) et le fichier `services/conversationApi.ts` exporte `conversationApi.ticket(handle)` (la lecture d'un billet). Chemins par glob : `/src/modules_shared/conversation/components/ConversationQuestionModal.tsx` et
`/src/modules_shared/conversation/services/conversationApi.ts`.

**Step-up.** L'interface de preuve (signature, TOTP) est celle de l'app : `registerConversationStepUp(handler)` avec `handler({ handle, purpose, methods }) → Promise<proofId | null>` (même contrat que
`registerInteractionStepUp`). Le module `user` (vx-private) l'enregistre auprès de `interaction` par glob (`stepUpRegistration.ts`) : il doit faire de même ici, ou l'app l'appelle elle-même. `answerWithStepUp` (envoi sans preuve, puis
`STEP_UP_REQUIRED`, puis la preuve) sert aussi les surfaces de l'app qui répondent par leurs propres composants.

**Identifiant d'une question : la poignée.** Un id de billet n'est unique que par conversation : le serveur nomme une question par une **poignée** opaque (`ConversationTicketDto.id`, `ConversationTicketHandle`,
`<base64url(conversationId)>.<base64url(ticketId)>`). Le front ne la construit ni ne l'analyse : il la prend dans le DTO et la rend telle quelle (chemin des appels, `useConversationTicket(handle)`, props de la modale,
`onOpen(handle)` de la liste, `handle` du gestionnaire de step-up, `id` des évènements `ticket.closed` du flux `conversation.tickets`). L'id nu d'un billet de l'app est un `404`. La finalité du step-up (`stepUpPurpose`) est celle que le serveur
dit pour cette question : l'interface de preuve la passe au port sans la reconstruire.

## Types principaux

`ConversationTicketDto`, `ConversationTicketHandle`, `ConversationText`, `ConversationApiError`, `ConversationErrorCode`, `ConversationStepUpHandler`, `TicketView`, `LazyLoader<T>` (`load()`, `isLoaded()`), `ConversationCoreUnavailableError` (`code`), `ConversationChannelDto`, `ConversationLinkCodeDto`, `IssuedTelegramCode`, `LinkRow` ; C5a : `ConversationNotifyPrefsDto`, `ConversationNotifyChannelDto`, `ConversationWebPushDto`, `ConversationNoticeDto`, `ConversationNoticeListDto`, `NotifyPrefsPatch`, `NotifyApiError`, `NotifyErrorCode`, `PushPayload`.

## Jetons de couleur

`styles/tokens.css` : les `--vcc-*` du kit (ci-dessus) et, pour la modale et la liste, `--conversation-modal-{bg,fg,border}`, `--conversation-action-{primary,danger,neutral}-{bg,fg}`, `--conversation-countdown-fg`,
`--conversation-countdown-urgent-fg`, `--conversation-muted-fg`, `--conversation-error-fg`, `--conversation-list-item-bg`, et pour la liaison Telegram `--conversation-channels-code-{bg,border}`, `--conversation-channels-quest-{bg,fg,border}` (défauts sur `common/theme/tokens.css` dans `:where(:root)` ; le fond est `--common-sharedui-backdrop-bg`). Notifications (`notify/styles/tokens.css`) : `--conversation-notify-{quest-bg,quest-fg,quest-border,field-bg,field-fg,field-border,switch-on,switch-off,notice-bg,notice-border,notice-unread-bg,notice-security-accent,notice-approval-accent,notice-info-accent,notice-critical-accent}` (mêmes défauts sur `common/theme/tokens.css`). Hôte, pastille et panneau d'admin (CX0, `host/styles/tokens.css`) : `--conversation-host-prompt-{bg,fg,border,action-bg,action-fg}`, `--conversation-host-badge-{bg,fg}`, `--conversation-host-admin-{row-border,off-fg,on-fg,muted-fg}`.
Aucune couleur littérale dans un composant ni dans `conversation.css` (`npm run theme:check`).

## Libellés

`locales/locales.{en,fr}.json` : `conversation.ticket.modal.*`, `conversation.ticket.outcome.<statut>`, `conversation.ticket.list.*`, `conversation.ticket.error.<code>` (un par code de `CONVERSATION_ERROR_CODES` et `UNKNOWN`), `conversation.channels.*` et `conversation.channels.error.<code>` (un par code de `CONVERSATION_CHANNEL_ERROR_CODES` et `UNKNOWN`),
`conversation.notify.*` (préférences, canaux, Web Push, boîte, `conversation.notify.error.<code>` : un par code de `NOTIFY_ERROR_CODES` et `UNKNOWN` ; CX0 `conversation.notify.prefs.display.*`), `conversation.host.*` et `conversation.admin.*` (CX0), et `conversation.error.<code>` pour le chargeur du cœur. Les mots de l'entrée de boîte d'une question (`conversation_questionPendingTitle` / `Body`) sont dans les locales du **back** du module (servies au front par `GET /locales`). Le flux `conversation.notices` est un nom de flux, pas un libellé.

## Dépendances

Module `common` (`AppPlugin`, contrat de jetons `common/theme/tokens.css`, `HttpService`, `useLiveResource`, `i18n`). Aucune dépendance npm (le kit React, quand il sera vendu, est compilé : pairs `react` déjà au socle).

## Tests

`npx vitest run src/modules_shared/conversation` depuis le front d'une app qui lie le module (Vitest du gabarit) : `plugin.spec.ts` (le plugin ne contribue rien ; le chargeur n'importe rien avant `load()`, une fois, nouvel essai après échec, aucune cause dans l'erreur), `locales/locales.spec.ts`,
`questions.spec.ts` (textes, compte à rebours, déroulé step-up, `viewOf`, appels HTTP, libellés), `components/ConversationQuestionView.spec.tsx` (la vue en balisage statique : états ouvert, urgent, envoi, step-up, action ailleurs, issue, erreur, échappement), `channels.spec.ts` (C4b : modèle des liaisons, lien `t.me` refusé pour une forme inattendue, appels des routes `channels`, libellés d'erreur) et `components/ConversationTelegramLinksView.spec.tsx` (indisponible, robots et liaisons sans identifiant de compte, code avec lien / sans lien / urgent / utilisé / échu, boutons désactivés, Quest).
`notify/notify.spec.ts` (C5a : libellés, état des canaux, formulaire → patch, lien d'une notice, abonnement, gestionnaires du service worker, appels des routes `notify`, erreurs), `notify/components/notifyViews.spec.tsx` (les trois vues en balisage statique), `notify/styles/notifyTheme.spec.ts` (aucune couleur littérale, jetons définis) et `locales/notifyLocales.spec.ts` (libellés `conversation.notify.*` : mêmes variables en fr et en, un libellé par code, canal et état).
`host/host.spec.ts` (CX0 : affichage dans l'app et ses replis, décisions de l'hôte, abonnement qui suit la personne, notice en toast, pastille, appels des routes de la boîte et d'admin) ; `plugin.spec.ts` (options du plugin).
La partie portail et hooks de la modale n'a pas de test DOM (pas de jsdom dans le gabarit) : sa logique est dans `pure/` et dans la vue.

## Migration `interaction` → `conversation` (front, lots CA1 à CA6)

| `interaction` | `conversation` | Note |
| --- | --- | --- |
| plugin `interaction` (`host`, `headerBadge`, `routes`, `path`, `adminPath` : **allumés** par défaut) | plugin `conversation` (`host`, `headerBadge`, `routes`, `path`, `adminChannels` : **éteints** par défaut) | Les poser dans `config/pluginOptions.ts` de l'app (`conversation: { host: true, headerBadge: true, routes: true, adminChannels: true }`) ; l'admin est un onglet de la page d'admin, plus une page `/admin/interaction`. L'interrupteur `interaction_allowUsers` n'a pas d'équivalent (la page est celle de toute personne connectée). |
| `InteractionHost`, `?interaction=inbox` | `ConversationHost`, `?conversation=inbox` | — |
| `BrowserNotificationPrompt` | `ConversationBrowserPrompt` | — |
| `InteractionInboxBadge`, `InteractionInboxPanel` | `ConversationInboxBadge`, `ConversationQuestionList` + `ConversationNotices` | — |
| `InteractionPrefsPanel` | `ConversationNotifyPrefs` | Routage par catégorie : route seulement (`PUT /me/prefs` `routing`), pas encore d'interface. |
| `InteractionChannelsPanel`, `registerInteractionChannelCard`, `InteractionChannelCardProps`, `InteractionChannelDto` | `ConversationWebPush`, `ConversationTelegramLinks` ; — | Pas de registre générique de cartes de canal : une carte d'app est un composant de l'app (TradeKong, CA6). |
| `InteractionChannelsAdminPanel` | `ConversationChannelsAdminPanel` (onglet `AdminChannels`) | — |
| `InteractionQuestionModal({ ticketId })` | `ConversationQuestionModal({ handle })` | — |
| `registerInteractionStepUp`, `answerWithStepUp` | `registerConversationStepUp`, `answerWithStepUp` | — |
| `installInteractionPushHandlers(scope)` (`sw/interactionPush`) | `installConversationPushHandlers(scope)` (`notify/pure/pushHandlers`) | Import par chemin direct dans le `sw.ts`. |
| `interactionApi`, `InteractionApiError` | `conversationApi`, `conversationNotifyApi`, `conversationAdminApi` ; `ConversationApiError`, `NotifyApiError` | — |
| `IxLabel` (`components/IxText`, chemin profond) | `CqLabel` (`components/ConversationText`) | Même contrat (`{ id, params? }`). |
| `decideInappDisplay`, `displayNotice`, `notificationTag`, `shouldPromptForPermission`, `useWebPushSessionGuard` | `decideInappDisplay`, `displayNotice`, `noticeTag`, `shouldPromptForPermission`, `createWebPushSessionTracker` | — |
