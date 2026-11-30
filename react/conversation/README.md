# Module conversation (front)

> Contre-partie front de `nest/conversation` (`back/.libs/vx-public/nest/conversation/README.md`) : lire ce README avant de toucher au module ou de recréer
> une interface de conversation dans une app. Plan : `docs/conversation/integration-coeur-conversation.md` du projet AgentHub (phase P6, version 2), lot C1.
> Licence MIT. **Dernière vérification contre les sources : 2026-11-30.**

## Rôle

Le côté navigateur de l'hôte du cœur de conversation partagé (`vx-conversation-core`). **Ce lot (C1) n'en livre que le squelette** : aucune interface, aucun cœur WASM
(décision DP-6 : le WASM est chargé **à la demande**, par un import dynamique, jamais au démarrage). Les lots suivants y ajoutent, chacun derrière une option : le cœur
et le kit React vendus (`core/`), `answerWithStepUp`, `ConversationQuestionModal`, les composants de réglage (canal, liaison par code, Web Push, préférences).

Parité web / Quest : rien de visible dans ce lot, donc aucun écart à combler ; le kit React a deux habillages (`web`, `scene` pour Quest) que les lots d'interface brancheront.

## Structure

| Fichier | Rôle |
| --- | --- |
| `plugin.tsx` | `export const plugin: AppPlugin = { id: 'conversation' }` : **aucun** fournisseur, action d'en-tête, route, menu ni préchargement. Lier le module rend seulement `react/conversation` importable. |
| `loadConversationCore.ts` | `createLazyLoader(importer)` : n'importe rien avant le premier `load()`, une seule fois pour tous les appelants, un échec n'est pas gardé (nouvel essai au prochain appel) et devient une `ConversationCoreUnavailableError` à code (`CORE_NOT_VENDORED`, `CORE_LOAD_FAILED`) sans la cause. `conversationCoreLoader` : le chargeur du cœur navigateur ; son importeur dit « non vendu » tant que `core/` n'existe pas. |
| `index.ts` | Surface publique. |
| `styles/tokens.css` | Les 45 jetons `--vcc-*` du kit React (le seul fichier de couleurs du kit) **mappés** sur le contrat commun `react/common/theme/tokens.css` (`--color-*`) : aucune couleur littérale ; la règle `:root` l'emporte sur les défauts `:where(:root)` du kit et suit le thème et le mode sombre de l'app. Le tableau de l'habillage `scene` (Quest) est remappé par l'app sur ses jetons de jeu. |
| `locales/locales.{en,fr}.json` | Un libellé par code d'erreur du chargeur (`conversation.error.<code>`). |
| `core/` | **Absent dans ce lot.** Le lot qui apporte le kit React vend la partie navigateur de l'archive : `node ../../nest/conversation/scripts/vendor-core.mjs --from <archive.tgz> --dest ../../react/conversation/core --only facade/esm,web,types,kits/react,kits/messages,schema` (même script, mêmes vérifications que le back ; `--check --dest …` en CI), puis remplace l'importeur par `() => import('./core/facade/esm')`. Les règles génériques du gabarit (`theme:check` saute un dossier à `SHA256SUMS`, l'outil d'en-têtes aussi) s'appliquent sans changement. |

## Services

Aucun appel HTTP dans ce lot (`conversationApi` arrive avec la famille de routes `/me/tickets` du lot C3, par `configurationService.getApiUrl('conversation')`).

| Méthode | Endpoint | Description |
| --- | --- | --- |
| — | **aucun** | Pas de service HTTP dans ce lot. |

## Composants

Aucun dans ce lot.

## Types principaux

`LazyLoader<T>` (`load()`, `isLoaded()`), `ConversationCoreUnavailableError` (`code`).

## Dépendances

Module `common` (`AppPlugin`, contrat de jetons `common/theme/tokens.css`). Aucune dépendance npm (le kit React, quand il sera vendu, est compilé : pairs `react` déjà au socle).

## Tests

`npx vitest run src/modules_shared/conversation` depuis le front d'une app qui lie le module (Vitest du gabarit) : `plugin.spec.ts` (le plugin ne contribue rien ; le chargeur n'importe rien avant `load()`, une fois, nouvel essai après échec, aucune cause dans l'erreur), `locales/locales.spec.ts`.
