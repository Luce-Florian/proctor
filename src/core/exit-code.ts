import type { RunResult, RunStop } from "../ports/run.ts"

/** Process exit codes, CI-friendly: 0 ok, 1 evaluation failed, 2 infrastructure error, 3 and 4 run stopped. */
export const ExitCode = {
  /** Every trial passed or was skipped. */
  Ok: 0,
  /** At least one evaluation failed. */
  EvalFailed: 1,
  /** At least one infrastructure error (trial `other` or suite error), or an interrupted run; wins over evaluation failures. */
  InfraError: 2,
  /** The run stopped on the agent's quota (exhausted, or past the stop ratio): wait for the reset; wins over 1 and 2. */
  QuotaExhausted: 3,
  /** The run stopped on its budget: waiting does not help; wins over 1 and 2. */
  BudgetReached: 4,
} as const

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode]

/** The exit code of a run stopped before the end of its matrix, by cause. */
const STOP_EXIT_CODES: Record<RunStop["cause"], ExitCode> = {
  quota: ExitCode.QuotaExhausted,
  budget: ExitCode.BudgetReached,
  interrupted: ExitCode.InfraError,
}

/**
 * Derives the process exit code from a run.
 *
 * @example
 * process.exitCode = exitCodeFor(run)
 */
export function exitCodeFor(run: {
  readonly trials: readonly Pick<RunResult["trials"][number], "status">[]
  readonly suiteErrors?: readonly string[]
  readonly stopped?: Pick<RunStop, "cause">
}): ExitCode {
  // An incomplete run says why first: the caller decides whether to wait for the reset or to raise the budget.
  if (run.stopped) return STOP_EXIT_CODES[run.stopped.cause]
  if ((run.suiteErrors?.length ?? 0) > 0 || run.trials.some((t) => t.status === "other")) return ExitCode.InfraError
  if (run.trials.some((t) => t.status === "failed")) return ExitCode.EvalFailed
  return ExitCode.Ok
}
