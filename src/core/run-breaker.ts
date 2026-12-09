import type { QuotaLimit } from "../ports/agent.ts"
import { mergeJudgeUsage } from "../ports/grader.ts"
import type { RunStop, TrialResult } from "../ports/run.ts"

/** What stops a run before the end of its matrix, besides an exhausted quota, which always does. */
export interface StopLimits {
  /** Share of a usage window, from 0 to 1, at which no trial starts any more (`--quota-stop`). */
  readonly quotaStop?: number | undefined
  /** US dollars the agent and the judge may spend over the run (`--max-run-cost`). */
  readonly maxRunCostUsd?: number | undefined
}

/**
 * Decides when a run stops starting trials, from the trials that ended: the quota of the agent or of the judge is
 * exhausted, a usage window the agent reported reached `quotaStop`, or the agent and the judge spent `maxRunCostUsd`.
 * The first reason found holds.
 *
 * @example
 * const breaker = new RunBreaker({ maxRunCostUsd: 20 })
 * breaker.record(trial)
 * if (breaker.stop) skip(plan, breaker.stop.reason)
 */
export class RunBreaker {
  readonly #limits: StopLimits
  #spentUsd = 0
  #stop: RunStop | undefined

  constructor(limits: StopLimits) {
    this.#limits = limits
  }

  /** Why the run stops, once a trial tripped it. */
  get stop(): RunStop | undefined {
    return this.#stop
  }

  /** Takes an ended trial into account: its quota error, the utilization its agent reported, what it cost. */
  record(trial: TrialResult): void {
    this.#spentUsd += costOf(trial)
    this.#stop ??= this.#quotaStop(trial) ?? this.#budgetStop()
  }

  #quotaStop(trial: TrialResult): RunStop | undefined {
    if (trial.quotaExhausted) return { cause: "quota", reason: `quota exhausted, ${resetOf(trial.quotaExhausted)}` }
    const { quotaStop } = this.#limits
    if (quotaStop === undefined) return undefined
    const full = trial.agentResult?.quota?.windows.find((w) => w.utilization >= quotaStop)
    return (
      full && {
        cause: "quota",
        reason: `quota of window ${full.window} at ${percent(full.utilization)}, past the ${percent(quotaStop)} stop, ${resetOf(full)}`,
      }
    )
  }

  #budgetStop(): RunStop | undefined {
    const { maxRunCostUsd } = this.#limits
    if (maxRunCostUsd === undefined || this.#spentUsd < maxRunCostUsd) return undefined
    return { cause: "budget", reason: `run budget of ${usd(maxRunCostUsd)} reached: ${usd(this.#spentUsd)} spent` }
  }
}

/** What the agent and the judge cost over a trial, as far as they report it. */
const costOf = (trial: TrialResult): number =>
  (trial.agentResult?.costUsd ?? 0) + (mergeJudgeUsage(trial.grades.flatMap((g) => g.judgeUsage ?? []))?.costUsd ?? 0)

const resetOf = ({ resetsAt }: QuotaLimit): string => (resetsAt ? `resets at ${resetsAt.toISOString()}` : "reset time unknown")

const percent = (ratio: number): string => `${Math.round(ratio * 100)}%`

const usd = (amount: number): string => `$${amount.toFixed(2)}`
