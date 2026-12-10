# CLI

```sh
npx proctor run examples/hello.eval.ts --agent fake
npx proctor run path/to/review.eval.ts --agent claude-code --case <case-id> --repeat 3 -j 3 --report markdown,html
npx proctor report results/<suite>/<runId>.ctrf.json --format html
npx proctor list path/to/review.eval.ts
```

## `proctor run <file | theme>`

Exécute un `*.eval.ts`, ou un thème au [format du banc bash historique](../legacy/loader.md) (un répertoire avec `cases/` et `variants/`). Écrit `<out>/<suite>/<runId>.ctrf.json` et, à côté, les fichiers de `--report`.

| Option | Effet |
|---|---|
| `--repeat <n>` | essais par cas × variante (1 par défaut) |
| `-j, --concurrency <n>` | essais d'un même cas en parallèle (1 par défaut) ; les cas s'exécutent l'un après l'autre, le suivant démarre quand tous les essais du cas en cours sont finis ; le rapport garde l'ordre de la matrice |
| `--quota-stop <ratio>` | ne démarre plus aucun essai dès qu'une fenêtre d'usage de l'identifiant de l'agent atteint cette part, par exemple `0.9` ; ignoré quand l'agent ne rend pas d'utilisation (`fake`) |
| `--max-run-cost <usd>` | ne démarre plus aucun essai dès que l'agent et le juge ont dépensé ce nombre de dollars US sur l'exécution ; un essai qui finit sur une erreur de l'agent ne compte aucun coût, l'agent n'en rend pas |
| `--case <id>` / `--variant <name>` | filtre la matrice ; répétable ou séparé par des virgules (`--case a,b`), avant ou après `<file>` |
| `--agent <id>` | `claude-code` ou `fake` |
| `--sandbox <id>` | `srt` par défaut (isolation `full`) ; `local-temp` sur demande (isolation `degraded`, avec un avertissement) ; `fake` par défaut avec `--agent fake`, qui vérifie une vraie sandbox quand on en donne une ([sandboxes](../sandboxes.md#verifier-la-sandbox-sans-modele)) |
| `--auth <profile>` | force le profil d'authentification ; par défaut : le premier identifiant trouvé dans l'environnement (seul `oauth` est validé) |
| `--plugin-root <dir>` | répertoire où chercher un nom nu de `.plugins("sdlc")` ; répétable, le premier qui contient `<dir>/sdlc` l'emporte |
| `--out <dir>` | répertoire des résultats (`results` par défaut) ; les transcripts `stream-json` vont dans `<out>/transcripts/` |
| `--judge-agent <id>` | l'agent qui juge, quel que soit `--agent` : `claude-code` par défaut, `fake` avec `--agent fake` ; son propre adaptateur et sa propre sandbox |
| `--judge-model <id>` | modèle par défaut du juge ; un `judge().model(...)` dans la suite l'emporte |
| `--baseline <variant>` | variante de référence de l'ablation (`baseline` par défaut) |
| `--report <formats>` | fichiers dérivés du CTRF : `markdown` (par défaut), `html` ; répétable ou séparé par des virgules |

## `proctor report <ctrf.json>`

```sh
proctor report <ctrf.json> [--format html] [-o <file>] [--baseline <variant>]
```

- Régénère un rapport à partir d'un CTRF. Sortie par défaut : `<runId>.summary.md`, ou `<runId>.report.html`, à côté du CTRF.
- `--baseline` recalcule l'ablation par rapport à une autre variante.
- Un CTRF dont les champs affichés ont le mauvais type est refusé.

## `proctor list <file>`

Liste les variantes et les cas sans rien exécuter, et les stubs MCP de chaque variante, par exemple `with-pgsql  mcp stubs: pgsql (2 tools)`.

## S'arrêter avant la fin

L'exécution ne démarre plus d'essai au premier de ces événements : le quota de l'agent ou du juge est épuisé, une fenêtre d'usage atteint `--quota-stop`, ou l'exécution dépense `--max-run-cost`.

- Les essais en cours finissent ; les autres sont `skipped`, avec la raison, par exemple `quota exhausted, resets at 2026-12-09T11:50:00.000Z`.
- Les cas s'exécutent l'un après l'autre : une exécution arrêtée laisse au plus un cas partiel ; les rapports ne comparent que les cas complets (voir [Statut d'un cas](./reports.md#statut-d-un-cas)).
- Une exécution tuée net (`kill -9`, crash) laisse tout de même son CTRF sur le disque : les essais qui ont fini, les autres `skipped`, `not run` ; `proctor report` le lit.
- Avant le premier essai, la console affiche ce que devraient coûter les essais prévus, d'après le dernier CTRF de la suite exécutée par le même agent : `Estimated cost: $12.40 for 24 trials, from the last run of the suite (results/review/<runId>.ctrf.json)`.
- La console affiche l'utilisation des fenêtres d'usage de l'agent à sa première lecture et à la fin de l'exécution, puis la raison de l'arrêt.

## Interruption

| Signal | Effet |
|---|---|
| 1er `Ctrl-C` (ou `SIGTERM`) | les essais en cours s'arrêtent (`other`), les nettoyages et `afterAll` s'exécutent, les essais non démarrés sont `skipped`, le rapport partiel est écrit (code de sortie 2) |
| 2e `Ctrl-C` | les groupes de processus des agents sont tués, sortie `130` |

## Codes de sortie

| Code de sortie | Quand |
|---|---|
| `0` | tout est `passed` ou `skipped` |
| `1` | au moins un `failed` (échec de l'eval) |
| `2` | au moins un `other` (infra, timeout), un `afterAll` en échec, une exécution interrompue, ou une erreur d'usage ; prime sur `1` |
| `3` | l'exécution s'est arrêtée sur le quota de l'agent, épuisé ou au-delà de `--quota-stop` : attendre la réinitialisation ; prime sur `1` et `2` |
| `4` | l'exécution s'est arrêtée sur `--max-run-cost` ; prime sur `1` et `2` |
