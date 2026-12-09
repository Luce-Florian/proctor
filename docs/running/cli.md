# CLI

```sh
npx proctor run examples/hello.eval.ts --agent fake
npx proctor run path/to/review.eval.ts --agent claude-code --case <case-id> --repeat 3 -j 3 --report markdown,html
npx proctor report results/<suite>/<runId>.ctrf.json --format html
npx proctor list path/to/review.eval.ts
```

## `proctor run <file | theme>`

Runs a `*.eval.ts`, or a theme in the [legacy bash bench format](../legacy/loader.md) (a directory with `cases/` and `variants/`). Writes `<out>/<suite>/<runId>.ctrf.json` and, next to it, the `--report` files.

| Option | Effect |
|---|---|
| `--repeat <n>` | trials per case × variant (default 1) |
| `-j, --concurrency <n>` | trials of one case in parallel (default 1); cases run one after another, the next one starts once every trial of the current one has ended; the report keeps the matrix order |
| `--quota-stop <ratio>` | starts no trial once a usage window of the agent's credential reaches this share, e.g. `0.9`; ignored when the agent reports no utilization (`fake`) |
| `--max-run-cost <usd>` | starts no trial once the agent and the judge have spent this many US dollars over the run; a trial that ends on an agent error counts no cost, since the agent reports none |
| `--case <id>` / `--variant <name>` | filters the matrix; repeatable or comma-separated (`--case a,b`), before or after `<file>` |
| `--agent <id>` | `claude-code` or `fake` |
| `--sandbox <id>` | `srt` by default (isolation `full`); `local-temp` on request (isolation `degraded`, with a warning); `fake` by default with `--agent fake`, which checks a real sandbox when one is given ([sandboxes](../sandboxes.md#checking-the-sandbox-without-a-model)) |
| `--auth <profile>` | forces the auth profile; default: the first credential found in the environment (only `oauth` is validated) |
| `--plugin-root <dir>` | directory searched for a bare name in `.plugins("sdlc")`; repeatable, the first one that contains `<dir>/sdlc` wins |
| `--out <dir>` | results directory (default `results`); `stream-json` transcripts go to `<out>/transcripts/` |
| `--judge-agent <id>` | the agent that judges, whatever `--agent` is: `claude-code` by default, `fake` with `--agent fake`; its own adapter and its own sandbox |
| `--judge-model <id>` | default model of the judge; a `judge().model(...)` in the suite wins |
| `--baseline <variant>` | reference variant of the ablation (default `baseline`) |
| `--report <formats>` | files derived from the CTRF: `markdown` (default), `html`; repeatable or comma-separated |

## `proctor report <ctrf.json>`

```sh
proctor report <ctrf.json> [--format html] [-o <file>] [--baseline <variant>]
```

- Regenerates a report from a CTRF. Default output: `<runId>.summary.md`, or `<runId>.report.html`, next to the CTRF.
- `--baseline` recomputes the ablation against another variant.
- A CTRF whose displayed fields have the wrong type is rejected.

## `proctor list <file>`

Lists variants and cases without running anything, and the MCP stubs of each variant, e.g. `with-pgsql  mcp stubs: pgsql (2 tools)`.

## Stopping before the end

The run stops starting trials at the first of these: the quota of the agent or of the judge is exhausted, a usage window reaches `--quota-stop`, or the run spends `--max-run-cost`.

- The trials in flight finish; the others are `skipped`, with the reason, e.g. `quota exhausted, resets at 2026-12-09T11:50:00.000Z`.
- Cases run one after another, so a stopped run leaves at most one partial case; the reports compare the complete cases only (see [Case status](./reports.md#case-status)).
- A run killed outright (`kill -9`, crash) still leaves its CTRF on disk: the trials that ended, the others `skipped`, `not run`; `proctor report` reads it.
- Before the first trial, the console prints what the planned trials should cost, from the last CTRF of the suite run by the same agent: `Estimated cost: $12.40 for 24 trials, from the last run of the suite (results/review/<runId>.ctrf.json)`.
- The console prints the utilization of the agent's usage windows at its first reading and at the end of the run, then why the run stopped.

## Interruption

| Signal | Effect |
|---|---|
| 1st `Ctrl-C` (or `SIGTERM`) | running trials stop (`other`), cleanups and `afterAll` run, the trials not started are `skipped`, the partial report is written (exit code 2) |
| 2nd `Ctrl-C` | the agents' process groups are killed, exit `130` |

## Exit codes

| Exit code | When |
|---|---|
| `0` | everything is `passed` or `skipped` |
| `1` | at least one `failed` (eval failure) |
| `2` | at least one `other` (infra, timeout), a failed `afterAll`, an interrupted run, or a usage error; takes precedence over `1` |
| `3` | the run stopped on the agent's quota, exhausted or past `--quota-stop`: wait for the reset; takes precedence over `1` and `2` |
| `4` | the run stopped on `--max-run-cost`; takes precedence over `1` and `2` |
