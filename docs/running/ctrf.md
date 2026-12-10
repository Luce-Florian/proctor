# CTRF reference

Every run writes one [CTRF](https://ctrf.io) document: `<out>/<suite>/<runId>.ctrf.json`. It is written when the run starts, rewritten as each trial ends, then a last time at the end: a run killed at any point (`kill -9`, crash) leaves a valid CTRF.

```text
<out>/<suite>/<runId>.ctrf.json
├── reportFormat "CTRF", specVersion "1.0.0", reportId, runId, timestamp, generatedBy
└── results
    ├── tool          {name "proctor", version}
    ├── summary       {tests, passed, failed, other, skipped, pending, suites, start, stop, duration}
    ├── environment   {reportName, commit, branchName, osPlatform, osRelease}
    │   └── extra     {agent {id, version, details}, sandbox {id}, isolation, judge?}
    ├── tests[]       one per trial, in matrix order
    │   ├── name "case [variant] #n", testId, executionId, suite [suite, case, variant]
    │   ├── status, duration, start, stop, message?, trace?, labels {case, variant, trial}
    │   └── extra     {criteria[], score, costUsd, model, pluginSha, tokens, turns,
    │                  agentDurationMs, transcript, judgeCalls, judgeCostUsd, judgeTokens,
    │                  judgeModel, judgeTranscripts, judgeTruncated,
    │                  quotaRejected?, quotaExhausted?, skipCause?, mcpStubCalls?, mcpStubFallbacks?}
    └── extra         {aggregates {baseline, groups[], judge}, ablation[], cases[], suiteErrors?, stopped?}
```

| Decision | Choice | Why |
|---|---|---|
| Reference schema | [`ctrf.schema.json`@`66e823c`](https://github.com/ctrf-io/ctrf/blob/66e823ca2c9e1f54bf8b387adda0b7e0c7610538/schema/ctrf.schema.json), vendored as is in `test/fixtures/ctrf/` | every test validates the produced reports with ajv, without network |
| `specVersion` | `"1.0.0"` | SemVer string required by the schema, the value of the official examples |
| `tests[].suite` | array `[suite, case, variant]` | the schema defines it as the hierarchy, from the top to the direct parent, `minItems: 1` |
| `tests[].name` | `case [variant] #n` | readable in CTRF tools |
| `testId` / `executionId` | `suite/case/variant` / `…#n` | stable id of the logical test, unique id of the trial |
| `tests[].labels` | `case`, `variant`, `trial` | filterable in CTRF tools |
| `tests[].extra` | `criteria[id, met, why, principal, decoy, grader]`, `score`, `costUsd`, `model` (resolved by the agent), `pluginSha`, `tokens` (including cache), `turns`, `agentDurationMs`, `transcript` | criteria are identified by `id`, never by index |
| A single document per run | `CtrfReporter` writes the CTRF at the start, at each trial end and at the end, each time to a temporary file renamed over the CTRF; at the end, it passes it to its sinks (`<runId>.summary.md`) | a reader or a kill never sees a truncated file; the markdown comes exactly from the written JSON; two runs never overwrite each other |
| A planned trial that did not end | `skipped`, `message: "not run"`, `extra.skipCause: "not-run"` | the CTRF of a killed run lists every planned trial |
| `results.extra.cases[]` | `{caseId, status, trials, verdicts, reason?}`, `status`: `complete`, `partial`, `not-run`, `skipped` (see [Reports](./reports.md#case-status)) | the reports compare the complete cases only |
| `results.extra.aggregates` | per case × variant of the complete cases: trials by status, criteria, decoys, principal, score, cost (mean ± standard deviation), duration, judge calls and cost; `judge`: run total | computed from the `tests` alone, so also on an archived CTRF |
| `results.extra.ablation` | per complete case and variant ≠ `--baseline`: Δ criteria, Δ score, Δ cost, Δ pass rate | the delta vs baseline of `claude plugin eval` |
| `tests[].extra.judge*` | `judgeCalls` (retries included), `judgeCostUsd`, `judgeTokens`, `judgeModel`, `judgeTranscripts`, `judgeTruncated` (`{diffBytes, answerBytes}` omitted from the prompt) | the judge's cost is never mixed with the agent's `costUsd` |
| `tests[].extra.quotaRejected` | `{window, resetsAt}` (ISO 8601): the agent's quota refused a request during a run that still answered; the console, markdown and HTML reports add a note under the trial | the answer may be degraded, e.g. a refused sub-agent |
| `tests[].extra.quotaExhausted` | `{window, resetsAt}` (ISO 8601): the usage limit the agent or the judge hit during this trial, which stopped the run | the trial that stopped the run |
| `tests[].extra.skipCause` | why a `skipped` trial did not run: `case-skipped` (`.skip()`), `quota`, `budget`, `interrupted` (the run stopped before it), `not-run` (the run never reached it) | `message` says it in words, `skipCause` lets a tool filter |
| `tests[].extra.mcpStub*` | `mcpStubCalls` (calls the MCP stubs answered), `mcpStubFallbacks` (of those, answered by a fallback); absent when no stub answered a call | counts only: a report never holds a tool input or answer; the summary, the HTML report and the console note each trial with a fallback |
| `environment.extra.judge` | `{ id, version, details, sandbox, model? }` | the report says who judged |
| `results.extra.suiteErrors` | present only if `afterAll` failed | a suite error with no trial to carry it |
| `results.extra.stopped` | `{cause, reason}`, `cause`: `quota`, `budget`, `interrupted`; present only if the run stopped before the end of its matrix | why the trials not started are `skipped`; absent from the CTRF of a killed run, whose trials say `not run` |
| `results.environment` | `reportName`, `commit`, `branchName` (omitted on a detached HEAD), `osPlatform`, `osRelease`, `extra.{agent: {id, version, details}, sandbox, isolation}` | the schema forbids free fields outside `extra`; `details` carries the auth profile |
| `environment.extra.isolation` | `none` (fake), `degraded`, `full`; repeated in the summary header | a report always says how isolated the run was |
