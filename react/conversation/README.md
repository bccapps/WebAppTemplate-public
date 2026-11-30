# Module conversation (front)

> Contre-partie front de `nest/conversation` (`back/.libs/vx-public/nest/conversation/README.md`) : lire ce README avant de toucher au module ou de recréer
> une interface de conversation dans une app. Plan : `docs/conversation/integration-coeur-conversation.md` du projet AgentHub (phase P6, version 2), lots C1 et C3a.
> Licence MIT. **Dernière vérification contre les sources : 2026-11-30.**

## Rôle

Le côté navigateur de l'hôte du cœur de conversation partagé (`vx-conversation-core`). Le squelette (C1) ne livrait aucune interface ; **C3a livre les questions** : la modale `ConversationQuestionModal`, la liste des
questions ouvertes, le déroulé de la preuve récente (`answerWithStepUp`) et l'appel des routes `tickets` du back. **Aucun cœur WASM n'est chargé** : la question est mise en mots par le serveur (même contrat que
`InteractionQuestionModal` de `interaction`, dont elle reprend le comportement), donc DP-6 reste tenue sans rien à charger. Le kit React compilé (`core/kits/react`) n'est pas vendu ici : il arrivera avec la messagerie (C8),
quand une page rendra des plans du cœur ; il sera chargé à la demande par `conversationCoreLoader`. Les composants de réglage (canal, liaison par code, Web Push, préférences) viennent avec les lots qui en ont besoin.

Parité web / Quest : la modale et la liste sont **génériques** et prennent une `surface` (`web` par défaut, `quest`) : même route, même déroulé step-up, mêmes libellés ; l'emplacement dans Quest (`ApprovalDialog`, dialogue d'un poste)
est celui de l'app (AgentHub : lot C3b, `front/src/modules/agenthub/README.md` « Parité web / Quest »).

## Structure

| Fichier | Rôle |
| --- | --- |
| `plugin.tsx` | `export const plugin: AppPlugin = { id: 'conversation' }` : **aucun** fournisseur, action d'en-tête, route, menu ni préchargement. Lier le module rend seulement `react/conversation` importable. |
| `loadConversationCore.ts` | `createLazyLoader(importer)` : n'importe rien avant le premier `load()`, une seule fois pour tous les appelants, un échec n'est pas gardé (nouvel essai au prochain appel) et devient une `ConversationCoreUnavailableError` à code (`CORE_NOT_VENDORED`, `CORE_LOAD_FAILED`) sans la cause. `conversationCoreLoader` : le chargeur du cœur navigateur ; son importeur dit « non vendu » tant que `core/` n'existe pas. |
| `index.ts` | Surface publique. |
| `styles/tokens.css` | Les 45 jetons `--vcc-*` du kit React (le seul fichier de couleurs du kit) **mappés** sur le contrat commun `react/common/theme/tokens.css` (`--color-*`) : aucune couleur littérale ; la règle `:root` l'emporte sur les défauts `:where(:root)` du kit et suit le thème et le mode sombre de l'app. Le tableau de l'habillage `scene` (Quest) est remappé par l'app sur ses jetons de jeu. |
| `locales/locales.{en,fr}.json` | Un libellé par code d'erreur du chargeur (`conversation.error.<code>`). |
| `types/conversationTypes.ts` | `ConversationTicketDto`, `ConversationTicketHandle`, `ConversationText`, les codes d'erreur (`CONVERSATION_ERROR_CODES`) et `ConversationApiError`. |
| `services/conversationApi.ts` | `conversationApi.{tickets, ticket, answer}` et `toApiError`. |
| `pure/` | `text.ts` (texte du cœur, compte à rebours), `stepUp.ts` (`answerWithStepUp`, `stepUpRequestOf`), `ticketView.ts` (`viewOf` : ce que la modale montre, décidé du billet et de l'horloge). |
| `hooks/` | `stepUpRegistry.ts` (`registerConversationStepUp`, `conversationStepUpHandler`, `useHasConversationStepUp`), `useConversationTicket.ts` (`useConversationTicket`, `useConversationOpenTickets`, flux `conversation.tickets` par `useLiveResource` : sondage seulement quand le flux est indisponible). |
| `components/` | `ConversationQuestionModal` (portail : `{ handle, onClose, surface? }`), `ConversationQuestionView` (la modale sans portail ni hook), `ConversationQuestionList` / `ConversationQuestionListView` (les questions ouvertes, chacune ouvre la modale), `ConversationText` (`CqText`, `CqLabel`). |
| `styles/conversation.css` | Les classes `cq-*` (couleurs : jetons de `tokens.css` seulement). |
| `core/` | **Absent.** Le lot qui apporte le kit React vend la partie navigateur de l'archive : `node ../../nest/conversation/scripts/vendor-core.mjs --from <archive.tgz> --dest ../../react/conversation/core --only facade/esm,web,types,kits/react,kits/messages,schema` (même script, mêmes vérifications que le back ; `--check --dest …` en CI), puis remplace l'importeur par `() => import('./core/facade/esm')`. Les règles génériques du gabarit (`theme:check` saute un dossier à `SHA256SUMS`, l'outil d'en-têtes aussi) s'appliquent sans changement. |

## Services

Tous les appels passent par `configurationService.getApiUrl('conversation')` + le chemin ; une erreur HTTP devient `{ code, status, details }` (`toApiError`, `UNKNOWN` pour un code inconnu).

| Méthode | Endpoint | Description |
| --- | --- | --- |
| GET | `/conversation/me/tickets?open=1` (`conversationApi.tickets`) | Les questions ouvertes de la personne. |
| GET | `/conversation/me/tickets/:handle` (`conversationApi.ticket(handle)`) | Une question par sa **poignée** (`404` si ce n'est pas la sienne, si elle est inconnue ou si l'identifiant n'est pas une poignée). |
| POST | `/conversation/me/tickets/:handle/answer` (`conversationApi.answer(handle, actionId, stepUpProof?, surface?)`) | Répondre ; `STEP_UP_REQUIRED { methods, purpose }` quand une preuve récente est nécessaire. |

## Composants

| Composant | Rôle |
| --- | --- |
| `ConversationQuestionModal` | La question en modale : résumé, champs, actions (une action que ce canal ne peut pas répondre est désactivée avec les canaux qui le peuvent), compte à rebours (urgent sous une minute), indication « preuve récente » ; pendant l'envoi : chargement, fermeture bloquée, fond flouté (`aria-busy`) ; une question close ailleurs montre son issue ; une question `freshProof` sans interface de step-up enregistrée est désactivée. Props : `handle` (la poignée de la question), `onClose`, `surface?`. |
| `ConversationQuestionList` | Les questions ouvertes de la personne, en direct ; chaque ligne ouvre la modale. |
| `ConversationQuestionView`, `ConversationQuestionListView` | Les mêmes sans portail ni hook (testables, et pour une app qui habille la question dans son propre cadre : dialogue de Quest). |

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

`ConversationTicketDto`, `ConversationTicketHandle`, `ConversationText`, `ConversationApiError`, `ConversationErrorCode`, `ConversationStepUpHandler`, `TicketView`, `LazyLoader<T>` (`load()`, `isLoaded()`), `ConversationCoreUnavailableError` (`code`).

## Jetons de couleur

`styles/tokens.css` : les `--vcc-*` du kit (ci-dessus) et, pour la modale et la liste, `--conversation-modal-{bg,fg,border}`, `--conversation-action-{primary,danger,neutral}-{bg,fg}`, `--conversation-countdown-fg`,
`--conversation-countdown-urgent-fg`, `--conversation-muted-fg`, `--conversation-error-fg`, `--conversation-list-item-bg` (défauts sur `common/theme/tokens.css` dans `:where(:root)` ; le fond est `--common-sharedui-backdrop-bg`).
Aucune couleur littérale dans un composant ni dans `conversation.css` (`npm run theme:check`).

## Libellés

`locales/locales.{en,fr}.json` : `conversation.ticket.modal.*`, `conversation.ticket.outcome.<statut>`, `conversation.ticket.list.*`, `conversation.ticket.error.<code>` (un par code de `CONVERSATION_ERROR_CODES` et `UNKNOWN`),
et `conversation.error.<code>` pour le chargeur du cœur.

## Dépendances

Module `common` (`AppPlugin`, contrat de jetons `common/theme/tokens.css`, `HttpService`, `useLiveResource`, `i18n`). Aucune dépendance npm (le kit React, quand il sera vendu, est compilé : pairs `react` déjà au socle).

## Tests

`npx vitest run src/modules_shared/conversation` depuis le front d'une app qui lie le module (Vitest du gabarit) : `plugin.spec.ts` (le plugin ne contribue rien ; le chargeur n'importe rien avant `load()`, une fois, nouvel essai après échec, aucune cause dans l'erreur), `locales/locales.spec.ts`,
`questions.spec.ts` (textes, compte à rebours, déroulé step-up, `viewOf`, appels HTTP, libellés), `components/ConversationQuestionView.spec.tsx` (la vue en balisage statique : états ouvert, urgent, envoi, step-up, action ailleurs, issue, erreur, échappement).
La partie portail et hooks de la modale n'a pas de test DOM (pas de jsdom dans le gabarit) : sa logique est dans `pure/` et dans la vue.
