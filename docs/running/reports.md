# Reports and ablation

A run writes a single CTRF, then derives every report from it. `proctor report` regenerates them from an archived CTRF.

```mermaid
flowchart LR
    R["runSuite<br/>run events"] --> C["ConsoleReporter<br/>PASS / FAIL lines"]
    R --> W["CtrfReporter<br/>start, each trial, end"] --> J[("runId.ctrf.json")]
    J --> A["aggregatesOf<br/>recomputed from tests[]"]
    P["proctor report<br/>archived CTRF, --baseline"] --> A
    A --> M["runId.summary.md"]
    A --> H["runId.report.html"]
```

| Where | Content |
|---|---|
| `results.extra.cases[]` | the status of each case: see [Case status](#case-status) |
| `results.extra.aggregates.groups[]` | per case × variant of the complete cases: see [Aggregates](#aggregates) |
| `results.extra.ablation[]` | per complete case, Δ (variant − `--baseline`) of criteria (in share points), score, cost, pass rate |
| `<runId>.summary.md` | trials, cases by status, aggregates, judge line, ablation, cases not compared |
| `<runId>.report.html` (`--report html`, or `proctor report <ctrf> --format html`) | standalone page: summary and status bar, variants and ablation card and criteria × trials map (principal, decoy) of each complete case, cases not compared, trials, raw CTRF tab; light and dark; the only request: Google Fonts, optional |

- A CTRF that predates the aggregates works, and an edited `results.extra` is never displayed as is.
- `proctor report` also reads the CTRF of a run that did not end: killed, or still running.
- The fields of the CTRF are listed in the [CTRF reference](./ctrf.md).

## Case status

| Status | Rule | In the reports |
|---|---|---|
| `complete` | every planned trial has a verdict (`passed`, `failed`) | compared: aggregates, ablation |
| `partial` | some trials have no verdict: `other` or `skipped`; one `other` is enough | listed under "Cases not compared" |
| `not-run` | no trial started: every one `skipped`, the run stopped or never reached it | listed under "Cases not compared" |
| `skipped` | the case is `.skip()` | listed under "Cases not compared": left out by its author, not a loss of the run |

- The console prints the count per status and the cases not compared; the summary and the HTML page also say why the run left trials without a verdict: `The run stopped (quota): …`, or `The run did not end: 8 trial(s) not run`.
- A run stopped on its quota at case 6 of 10 compares cases 1 to 5; case 6 is `partial`, cases 7 to 10 `not-run`. Run them again with `--case`.

## Aggregates

One group per case × variant of the complete cases. Graded trials are the `passed` and `failed` ones.

| Aggregate | Over which trials | Value per trial |
|---|---|---|
| trials by status | all | — |
| criteria | graded, with a criterion | **share met**: met / criteria graded in that trial, so a closed gate takes no point away |
| decoys | graded, with a decoy | decoys met / decoys |
| principal met | graded, with a principal | every principal met; a count, "—" when no trial has one |
| score | graded, with a score (its `n`) | mean of the grader scores, in `[0, 1]` |
| cost, duration | graded | cost of the evaluated agent only; trial duration |
| judge calls, judge cost (run total) | every trial of the run, complete case or not | sum, retries included |

- Criteria, decoys, score, cost and duration are a mean ± sample standard deviation (n − 1); criteria and decoys show as %.
- A perfect `non` (3 criteria) and a perfect `oui` (4) both count as 100% criteria: see the [legacy loader](../legacy/loader.md).

## Rejudge

Judge an archived run again without rerunning the agent (`claude-code` transcripts). The archived baseline only counts the judge's criteria (`grader: "judge"`):

```sh
CLAUDE_CODE_OAUTH_TOKEN=… npm run rejudge -- results/<suite>/<runId>.ctrf.json path/to/suite.eval.ts --times 3 [--test "baseline] #1"]
```

`scripts/rejudge.ts` is a manual campaign tool, run from a clone of this repo.
