# Référence CTRF

Chaque exécution écrit un document [CTRF](https://ctrf.io) : `<out>/<suite>/<runId>.ctrf.json`. Il est écrit au démarrage de l'exécution, réécrit à la fin de chaque essai, puis une dernière fois à la fin : une exécution tuée à n'importe quel moment (`kill -9`, crash) laisse un CTRF valide.

```text
<out>/<suite>/<runId>.ctrf.json
├── reportFormat "CTRF", specVersion "1.0.0", reportId, runId, timestamp, generatedBy
└── results
    ├── tool          {name "proctor", version}
    ├── summary       {tests, passed, failed, other, skipped, pending, suites, start, stop, duration}
    ├── environment   {reportName, commit, branchName, osPlatform, osRelease}
    │   └── extra     {agent {id, version, details}, sandbox {id}, isolation, judge?}
    ├── tests[]       un par essai, dans l'ordre de la matrice
    │   ├── name "case [variant] #n", testId, executionId, suite [suite, case, variant]
    │   ├── status, duration, start, stop, message?, trace?, labels {case, variant, trial}
    │   └── extra     {criteria[], score, costUsd, model, pluginSha, tokens, turns,
    │                  agentDurationMs, transcript, judgeCalls, judgeCostUsd, judgeTokens,
    │                  judgeModel, judgeTranscripts, judgeTruncated,
    │                  quotaRejected?, quotaExhausted?, skipCause?, mcpStubCalls?, mcpStubFallbacks?}
    └── extra         {aggregates {baseline, groups[], judge}, ablation[], cases[], suiteErrors?, stopped?}
```

| Décision | Choix | Pourquoi |
|---|---|---|
| Schéma de référence | [`ctrf.schema.json`@`66e823c`](https://github.com/ctrf-io/ctrf/blob/66e823ca2c9e1f54bf8b387adda0b7e0c7610538/schema/ctrf.schema.json), vendoré tel quel dans `test/fixtures/ctrf/` | chaque test valide les rapports produits avec ajv, sans réseau |
| `specVersion` | `"1.0.0"` | chaîne SemVer exigée par le schéma, la valeur des exemples officiels |
| `tests[].suite` | tableau `[suite, case, variant]` | le schéma le définit comme la hiérarchie, du sommet au parent direct, `minItems: 1` |
| `tests[].name` | `case [variant] #n` | lisible dans les outils CTRF |
| `testId` / `executionId` | `suite/case/variant` / `…#n` | id stable du test logique, id unique de l'essai |
| `tests[].labels` | `case`, `variant`, `trial` | filtrables dans les outils CTRF |
| `tests[].extra` | `criteria[id, met, why, principal, decoy, grader]`, `score`, `costUsd`, `model` (résolu par l'agent), `pluginSha`, `tokens` (cache compris), `turns`, `agentDurationMs`, `transcript` | les critères sont identifiés par `id`, jamais par index |
| Un seul document par exécution | `CtrfReporter` écrit le CTRF au démarrage, à la fin de chaque essai et à la fin, chaque fois dans un fichier temporaire renommé sur le CTRF ; à la fin, il le passe à ses sinks (`<runId>.summary.md`) | un lecteur ou un kill ne voit jamais un fichier tronqué ; le markdown provient exactement du JSON écrit ; deux exécutions ne s'écrasent jamais |
| Un essai prévu qui n'a pas fini | `skipped`, `message: "not run"`, `extra.skipCause: "not-run"` | le CTRF d'une exécution tuée liste chaque essai prévu |
| `results.extra.cases[]` | `{caseId, status, trials, verdicts, reason?}`, `status` : `complete`, `partial`, `not-run`, `skipped` (voir [Rapports](./reports.md#statut-d-un-cas)) | les rapports ne comparent que les cas complets |
| `results.extra.aggregates` | par cas × variante des cas complets : essais par statut, critères, leurres, principal, score, coût (moyenne ± écart type), durée, appels et coût du juge ; `judge` : total de l'exécution | calculé à partir des seuls `tests`, donc aussi sur un CTRF archivé |
| `results.extra.ablation` | par cas complet et variante ≠ `--baseline` : Δ critères, Δ score, Δ coût, Δ taux de réussite | l'écart par rapport à la baseline de `claude plugin eval` |
| `tests[].extra.judge*` | `judgeCalls` (relances comprises), `judgeCostUsd`, `judgeTokens`, `judgeModel`, `judgeTranscripts`, `judgeTruncated` (`{diffBytes, answerBytes}` omis du prompt) | le coût du juge n'est jamais mêlé au `costUsd` de l'agent |
| `tests[].extra.quotaRejected` | `{window, resetsAt}` (ISO 8601) : le quota de l'agent a refusé une requête pendant une exécution qui a tout de même répondu ; la console et les rapports markdown et HTML ajoutent une note sous l'essai | la réponse est peut-être dégradée, par exemple un sous-agent refusé |
| `tests[].extra.quotaExhausted` | `{window, resetsAt}` (ISO 8601) : la limite d'usage atteinte par l'agent ou le juge pendant cet essai, qui a arrêté l'exécution | l'essai qui a arrêté l'exécution |
| `tests[].extra.skipCause` | pourquoi un essai `skipped` n'a pas tourné : `case-skipped` (`.skip()`), `quota`, `budget`, `interrupted` (l'exécution s'est arrêtée avant lui), `not-run` (l'exécution ne l'a jamais atteint) | `message` le dit en mots, `skipCause` permet à un outil de filtrer |
| `tests[].extra.mcpStub*` | `mcpStubCalls` (appels auxquels les stubs MCP ont répondu), `mcpStubFallbacks` (parmi eux, ceux auxquels un repli a répondu) ; absents quand aucun stub n'a répondu à un appel | des comptes seulement : un rapport ne contient jamais l'entrée ni la réponse d'un outil ; le résumé, le rapport HTML et la console signalent chaque essai avec un repli |
| `environment.extra.judge` | `{ id, version, details, sandbox, model? }` | le rapport dit qui a jugé |
| `results.extra.suiteErrors` | présent seulement si `afterAll` a échoué | une erreur de suite sans essai pour la porter |
| `results.extra.stopped` | `{cause, reason}`, `cause` : `quota`, `budget`, `interrupted` ; présent seulement si l'exécution s'est arrêtée avant la fin de sa matrice | pourquoi les essais non démarrés sont `skipped` ; absent du CTRF d'une exécution tuée, dont les essais disent `not run` |
| `results.environment` | `reportName`, `commit`, `branchName` (omis sur un HEAD détaché), `osPlatform`, `osRelease`, `extra.{agent: {id, version, details}, sandbox, isolation}` | le schéma interdit les champs libres hors de `extra` ; `details` porte le profil d'authentification |
| `environment.extra.isolation` | `none` (fake), `degraded`, `full` ; repris dans l'en-tête du résumé | un rapport dit toujours à quel point l'exécution était isolée |
