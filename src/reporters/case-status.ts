import type { SkipCause } from "../ports/run.ts"
import type { CtrfReport, CtrfRunExtra } from "./ctrf-types.ts"

/**
 * Where a case stands at the end of a run, or when its report is written.
 * - `complete`: every planned trial has a verdict, `passed` or `failed`: the only cases the reports compare.
 * - `partial`: some trials have none, `other` or `skipped`; one `other` is enough, even when no trial has a verdict.
 * - `not-run`: no trial started, every one is `skipped` because the run stopped or never reached it.
 * - `skipped`: the case is `.skip()`: left out by its author, neither a loss of the run nor compared.
 */
export const CASE_STATUSES = ["complete", "partial", "not-run", "skipped"] as const
export type CaseStatus = (typeof CASE_STATUSES)[number]

/** A case of a run and its status. */
export interface CaseOutcome {
  readonly caseId: string
  readonly status: CaseStatus
  /** Planned trials of the case. */
  readonly trials: number
  /** Of those, the trials with a verdict, `passed` or `failed`. */
  readonly verdicts: number
  /** Why the first trial without a verdict has none, e.g. the stop of the run; absent for a complete case. */
  readonly reason?: string
}

/** What {@link caseOutcomes} reads of a trial: a `TrialResult`, or a CTRF test (whose status may also be `pending`). */
export interface TrialOutcome {
  readonly caseId: string
  readonly status: string
  readonly message?: string | undefined
  readonly skipCause?: SkipCause | undefined
}

/**
 * The status of each case, in the order the trials name them.
 *
 * @example
 * caseOutcomes(run.trials) // [{ caseId: "a", status: "complete", trials: 2, verdicts: 2 }, { caseId: "b", status: "not-run", ... }]
 */
export function caseOutcomes(trials: readonly TrialOutcome[]): CaseOutcome[] {
  const byCase = new Map<string, TrialOutcome[]>()
  for (const trial of trials) {
    const ofCase = byCase.get(trial.caseId)
    if (ofCase) ofCase.push(trial)
    else byCase.set(trial.caseId, [trial])
  }
  return [...byCase].map(([caseId, ofCase]) => {
    const verdicts = ofCase.filter(hasVerdict).length
    const reason = ofCase.find((trial) => !hasVerdict(trial))?.message
    return { caseId, status: statusOf(ofCase, verdicts), trials: ofCase.length, verdicts, ...(reason !== undefined && { reason }) }
  })
}

/**
 * Whether a trial has a verdict, `passed` or `failed`: what the aggregates average over, and what makes a case complete.
 *
 * @example
 * hasVerdict({ status: "other" }) // false
 */
export const hasVerdict = (trial: { readonly status: string }): boolean => trial.status === "passed" || trial.status === "failed"

function statusOf(trials: readonly TrialOutcome[], verdicts: number): CaseStatus {
  if (verdicts === trials.length) return "complete"
  if (!trials.every((trial) => trial.status === "skipped")) return "partial"
  // A CTRF written before skipCause existed only skipped the trials of a .skip() case.
  return trials.every((trial) => (trial.skipCause ?? "case-skipped") === "case-skipped") ? "skipped" : "not-run"
}

/**
 * How the reports name a case status.
 *
 * @example
 * caseStatusLabel("not-run") // "not run"
 */
export const caseStatusLabel = (status: CaseStatus): string => status.replace("-", " ")

/**
 * How many cases have each status, the statuses no case has left out.
 *
 * @example
 * caseCounts(cases) // "5 complete, 1 partial, 4 not run"
 */
export function caseCounts(cases: readonly CaseOutcome[]): string {
  return CASE_STATUSES.flatMap((status) => {
    const count = cases.filter((c) => c.status === status).length
    return count > 0 ? [`${count} ${caseStatusLabel(status)}`] : []
  }).join(", ")
}

/**
 * The cases the reports do not compare: every one that is not complete.
 *
 * @example
 * notCompared(cases).map((c) => c.caseId) // ["c06", "c07"]
 */
export const notCompared = (cases: readonly CaseOutcome[]): CaseOutcome[] => cases.filter((c) => c.status !== "complete")

/**
 * What `toCtrf` writes in `results.extra` besides the aggregates, as the reports read it back.
 *
 * @example
 * runExtraOf(report).stopped // { cause: "quota", reason: "quota exhausted, …" }
 */
export const runExtraOf = (report: CtrfReport): CtrfRunExtra => report.results.extra ?? {}

/**
 * Why a run left trials without a verdict, as its report says it: why it stopped, or that it did not end (killed).
 *
 * @example
 * runEndNote(report) // "The run stopped (quota): quota exhausted, resets at 2026-12-09T11:50:00.000Z"
 */
export function runEndNote(report: CtrfReport): string | undefined {
  const { stopped } = runExtraOf(report)
  if (stopped) return `The run stopped (${stopped.cause}): ${stopped.reason}`
  const notRun = report.results.tests.filter((test) => test.extra?.skipCause === "not-run").length
  return notRun > 0 ? `The run did not end: ${notRun} trial(s) not run` : undefined
}
