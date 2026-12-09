import { countByStatus, trialLabel } from "../core/trial-summary.ts"
import type { Reporter } from "../ports/reporter.ts"
import { TRIAL_STATUSES, type RunInfo, type RunResult, type TrialResult, type TrialStatus } from "../ports/run.ts"
import { caseCounts, caseOutcomes, caseStatusLabel, notCompared } from "./case-status.ts"
import { stubCallCounts, unanticipatedCalls } from "./mcp-stub-calls.ts"
import { quotaRejected } from "./quota-notes.ts"

const TAG: Record<TrialStatus, string> = { passed: "PASS ", failed: "FAIL ", other: "OTHER", skipped: "SKIP " }

/** Minimal writable stream, e.g. `process.stdout`. */
export interface Output {
  write(chunk: string): unknown
}

/**
 * Prints one line per trial as it ends, then a one-line summary.
 *
 * @example
 * reporters: [new ConsoleReporter(process.stdout)]
 */
export class ConsoleReporter implements Reporter {
  readonly #out: Output
  /** The last quota reading of a trial that ended, formatted. */
  #lastQuota: string | undefined

  constructor(out: Output) {
    this.#out = out
  }

  /** @example "Running hello: 3 trials (agent fake 0.0.0, sandbox fake, isolation none)" */
  onRunStart(run: RunInfo): void {
    const { agent, sandbox } = run.environment
    const env = `agent ${agent.id} ${agent.version}, sandbox ${sandbox.id}, isolation ${sandbox.isolation}`
    this.#out.write(`Running ${run.suite}: ${run.planned.length} trials (${env})\n`)
  }

  /** @example "PASS  greets-world [baseline] #1 (12ms)" */
  onTrialEnd(trial: TrialResult): void {
    const message = trial.message ? ` — ${trial.message}` : ""
    this.#out.write(`${TAG[trial.status]} ${trialLabel(trial)} (${trial.stop - trial.start}ms)${message}\n`)
    const fallbacks = stubCallCounts(trial.agentResult?.toolCalls ?? [])?.fallbacks ?? 0
    if (fallbacks > 0) this.#out.write(`      note: ${unanticipatedCalls(fallbacks)}\n`)
    const quota = trial.agentResult?.quota?.rejected
    if (quota) this.#out.write(`      note: ${quotaRejected(quota.window)}\n`)
    // The agent reports its quota only as it runs: its first reading is the closest to the start of the run.
    const reading = utilization(trial)
    if (reading && !this.#lastQuota) this.#out.write(`Quota: ${reading}\n`)
    this.#lastQuota = reading ?? this.#lastQuota
  }

  /**
   * @example "3 trials: 2 passed, 1 failed, 0 other, 0 skipped", the cases by status and those not compared, then the
   * last quota reading and why the run stopped
   */
  onRunEnd(run: RunResult): void {
    const counts = countByStatus(run.trials)
    const errors = run.suiteErrors.map((e) => `\nSuite error: ${e}`).join("")
    this.#out.write(`${run.trials.length} trials: ${TRIAL_STATUSES.map((s) => `${counts[s]} ${s}`).join(", ")}${errors}\n`)
    const cases = caseOutcomes(run.trials)
    this.#out.write(`Cases: ${caseCounts(cases)}\n`)
    const apart = notCompared(cases).map((c) => `${c.caseId} (${caseStatusLabel(c.status)})`)
    if (apart.length > 0) this.#out.write(`Not compared: ${apart.join(", ")}\n`)
    if (this.#lastQuota) this.#out.write(`Quota at the end: ${this.#lastQuota}\n`)
    if (run.stopped) this.#out.write(`Run stopped: ${run.stopped.reason}\n`)
  }
}

/** `five_hour 62% (resets at 2026-12-09T11:50:00.000Z), seven_day 85%`: the usage windows the trial's agent reported. */
function utilization(trial: TrialResult): string | undefined {
  const windows = trial.agentResult?.quota?.windows ?? []
  if (windows.length === 0) return undefined
  return windows
    .map(
      ({ window, utilization: used, resetsAt }) =>
        `${window} ${Math.round(used * 100)}%${resetsAt ? ` (resets at ${resetsAt.toISOString()})` : ""}`,
    )
    .join(", ")
}
