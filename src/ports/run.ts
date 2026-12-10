import type { AgentRunResult, QuotaLimit } from "./agent.ts"
import type { GradeResult } from "./grader.ts"
import type { IsolationLevel } from "./sandbox.ts"

/**
 * CTRF statuses used by the harness.
 * - `passed`: every grader passed.
 * - `failed`: a grader returned `passed: false`, or reported a principal criterion not met.
 * - `other`: infrastructure error or timeout, never mistaken for an evaluation failure.
 * - `skipped`: not run, {@link TrialResult.skipCause} says why.
 */
export const TRIAL_STATUSES = ["passed", "failed", "other", "skipped"] as const
export type TrialStatus = (typeof TRIAL_STATUSES)[number]

/** Outcome of one trial (case × variant × repetition). */
export interface TrialResult {
  readonly suite: string
  readonly caseId: string
  readonly variant: string
  /** 1-based repetition index. */
  readonly trial: number
  readonly status: TrialStatus
  readonly message?: string
  readonly trace?: string
  /** Epoch milliseconds. */
  readonly start: number
  /** Epoch milliseconds. */
  readonly stop: number
  readonly grades: readonly GradeResult[]
  readonly agentResult?: AgentRunResult
  /** Raw transcript of the run, kept even when the run failed and there is no `agentResult`. */
  readonly transcriptPath?: string
  /** Set when the agent or the judge hit the usage limit of its credential during the trial: the run stops after it. */
  readonly quotaExhausted?: QuotaLimit
  /** Why a `skipped` trial did not run; `message` says it in words. */
  readonly skipCause?: SkipCause
}

/** Why a run stopped before the end of its matrix, see {@link RunStop}. */
export const STOP_CAUSES = ["quota", "budget", "interrupted"] as const

/**
 * Why a trial did not run.
 * - `case-skipped`: its case is `.skip()`.
 * - `quota`, `budget`, `interrupted`: the run stopped before it, see {@link RunStop}.
 * - `not-run`: the run never reached it, e.g. it was killed; only a report written before the end of the run says so.
 */
export const SKIP_CAUSES = ["case-skipped", ...STOP_CAUSES, "not-run"] as const
export type SkipCause = (typeof SKIP_CAUSES)[number]

/** One cell of the matrix as reporters know it, before it runs. */
export interface PlannedTrial {
  readonly caseId: string
  readonly variant: string
  /** 1-based repetition index. */
  readonly trial: number
}

/** Host facts collected by the caller (CLI), written as-is in the report. */
export interface HostEnvironment {
  readonly commit?: string
  readonly branch?: string
  readonly osPlatform?: string
  readonly osRelease?: string
}

/** An agent as the report names it. */
export interface AgentInfo {
  readonly id: string
  readonly version: string
  readonly details?: Readonly<Record<string, string>>
}

export interface SandboxInfo {
  readonly id: string
  readonly isolation: IsolationLevel
}

export interface RunEnvironment {
  readonly agent: AgentInfo
  readonly sandbox: SandboxInfo
  /** The judge of the run, independent of the agent under test; absent when the run has none. */
  readonly judge?: AgentInfo & { readonly sandbox: SandboxInfo; readonly model?: string }
  readonly host: HostEnvironment
}

/** Known at run start. */
export interface RunInfo {
  readonly runId: string
  readonly suite: string
  /** Epoch milliseconds. */
  readonly start: number
  /** The trials the run plans, in matrix order. */
  readonly planned: readonly PlannedTrial[]
  readonly environment: RunEnvironment
}

/**
 * Why a run stopped starting trials before the end of its matrix; the trials it did not start are `skipped`.
 * - `quota`: the credential's quota is exhausted, or a usage window reached the stop ratio: waiting for the reset helps.
 * - `budget`: the run spent its budget: waiting does not help.
 * - `interrupted`: the run was interrupted (Ctrl-C, `SIGTERM`).
 */
export interface RunStop {
  readonly cause: (typeof STOP_CAUSES)[number]
  /** Said of every trial not started, e.g. `quota exhausted, resets at 2026-12-09T11:50:00.000Z`. */
  readonly reason: string
}

/** A finished run; `trials` are in matrix order (case, then variant, then repetition). */
export interface RunResult extends RunInfo {
  /** Epoch milliseconds. */
  readonly stop: number
  readonly trials: readonly TrialResult[]
  /** Suite-level infrastructure errors that no trial carries, e.g. a failing `afterAll` or reporter. */
  readonly suiteErrors: readonly string[]
  /** Set when the run stopped before the end of its matrix. */
  readonly stopped?: RunStop
}
