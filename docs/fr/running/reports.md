# Rapports et ablation

Une exécution écrit un seul CTRF, puis en dérive chaque rapport. `proctor report` les régénère à partir d'un CTRF archivé.

```mermaid
flowchart LR
    R["runSuite<br/>événements de l'exécution"] --> C["ConsoleReporter<br/>lignes PASS / FAIL"]
    R --> W["CtrfReporter<br/>début, chaque essai, fin"] --> J[("runId.ctrf.json")]
    J --> A["aggregatesOf<br/>recalculés depuis tests[]"]
    P["proctor report<br/>CTRF archivé, --baseline"] --> A
    A --> M["runId.summary.md"]
    A --> H["runId.report.html"]
```

| Où | Contenu |
|---|---|
| `results.extra.cases[]` | le statut de chaque cas : voir [Statut d'un cas](#statut-d-un-cas) |
| `results.extra.aggregates.groups[]` | par cas × variante des cas complets : voir [Agrégats](#agregats) |
| `results.extra.ablation[]` | par cas complet, Δ (variante − `--baseline`) des critères (en points de part), du score, du coût, du taux de réussite |
| `<runId>.summary.md` | essais, cas par statut, agrégats, ligne du juge, ablation, cas non comparés |
| `<runId>.report.html` (`--report html`, ou `proctor report <ctrf> --format html`) | page autonome : résumé et barre de statut, variantes, carte d'ablation et carte critères × essais (principal, leurre) de chaque cas complet, cas non comparés, essais, onglet CTRF brut ; clair et sombre ; seule requête : Google Fonts, optionnelle |

- Un CTRF antérieur aux agrégats fonctionne, et un `results.extra` modifié n'est jamais affiché tel quel.
- `proctor report` lit aussi le CTRF d'une exécution qui n'a pas fini : tuée, ou encore en cours.
- Les champs du CTRF sont listés dans la [Référence CTRF](./ctrf.md).

## Statut d'un cas

| Statut | Règle | Dans les rapports |
|---|---|---|
| `complete` | chaque essai prévu a un verdict (`passed`, `failed`) | comparé : agrégats, ablation |
| `partial` | certains essais n'ont pas de verdict : `other` ou `skipped` ; un seul `other` suffit | listé sous « Cases not compared » |
| `not-run` | aucun essai n'a démarré : tous `skipped`, l'exécution s'est arrêtée ou ne les a jamais atteints | listé sous « Cases not compared » |
| `skipped` | le cas est `.skip()` | listé sous « Cases not compared » : écarté par son auteur, pas une perte de l'exécution |

- La console affiche le nombre de cas par statut et les cas non comparés ; le résumé et la page HTML disent aussi pourquoi l'exécution a laissé des essais sans verdict : `The run stopped (quota): …`, ou `The run did not end: 8 trial(s) not run`.
- Une exécution arrêtée sur son quota au cas 6 sur 10 compare les cas 1 à 5 ; le cas 6 est `partial`, les cas 7 à 10 `not-run`. Relancez-les avec `--case`.

## Agrégats

Un groupe par cas × variante des cas complets. Les essais évalués sont les `passed` et les `failed`.

| Agrégat | Sur quels essais | Valeur par essai |
|---|---|---|
| essais par statut | tous | — |
| critères | évalués, avec un critère | **part atteinte** : atteints / critères évalués dans cet essai, donc une garde fermée n'enlève aucun point |
| leurres | évalués, avec un leurre | leurres atteints / leurres |
| principal atteint | évalués, avec un principal | tous les principaux atteints ; un compte, « — » quand aucun essai n'en a |
| score | évalués, avec un score (son `n`) | moyenne des scores des évaluateurs, dans `[0, 1]` |
| coût, durée | évalués | coût de l'agent évalué seul ; durée de l'essai |
| appels du juge, coût du juge (total de l'exécution) | chaque essai de l'exécution, cas complet ou non | somme, relances comprises |

- Critères, leurres, score, coût et durée sont une moyenne ± écart type d'échantillon (n − 1) ; critères et leurres s'affichent en %.
- Un `non` parfait (3 critères) et un `oui` parfait (4) comptent tous deux 100 % de critères : voir le [loader historique](../legacy/loader.md).

## Rejuger

Rejugez une exécution archivée sans relancer l'agent (transcripts `claude-code`). La baseline archivée ne compte que les critères du juge (`grader: "judge"`) :

```sh
CLAUDE_CODE_OAUTH_TOKEN=… npm run rejudge -- results/<suite>/<runId>.ctrf.json path/to/suite.eval.ts --times 3 [--test "baseline] #1"]
```

`scripts/rejudge.ts` est un outil de campagne manuel, lancé depuis un clone de ce dépôt.
