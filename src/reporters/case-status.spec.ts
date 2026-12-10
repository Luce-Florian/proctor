import { describe, expect, it } from "vitest"
import { caseOutcomes, type TrialOutcome } from "./case-status.ts"

const QUOTA = "quota exhausted, resets at 2026-12-09T11:50:00.000Z"

describe("caseOutcomes", () => {
  it("says complete when every trial of the case has a verdict", () => {
    const trials: TrialOutcome[] = [
      { caseId: "a", status: "passed" },
      { caseId: "a", status: "failed" },
    ]

    expect(caseOutcomes(trials)).toEqual([{ caseId: "a", status: "complete", trials: 2, verdicts: 2 }])
  })

  it("says partial when some trials have a verdict and the run stopped before the others", () => {
    const trials: TrialOutcome[] = [
      { caseId: "a", status: "passed" },
      { caseId: "a", status: "skipped", message: QUOTA, skipCause: "quota" },
    ]

    expect(caseOutcomes(trials)).toEqual([{ caseId: "a", status: "partial", trials: 2, verdicts: 1, reason: QUOTA }])
  })

  it("says partial for a single trial other, even when no trial has a verdict", () => {
    const trials: TrialOutcome[] = [
      { caseId: "a", status: "other", message: "agent run failed: crash" },
      { caseId: "a", status: "skipped", message: QUOTA, skipCause: "quota" },
    ]

    expect(caseOutcomes(trials)).toMatchObject([{ status: "partial", verdicts: 0, reason: "agent run failed: crash" }])
  })

  it.each(["quota", "budget", "interrupted", "not-run"] as const)("says not run when every trial is skipped for %s", (skipCause) => {
    const trials: TrialOutcome[] = [
      { caseId: "a", status: "skipped", message: "why", skipCause },
      { caseId: "a", status: "skipped", message: "why", skipCause },
    ]

    expect(caseOutcomes(trials)).toEqual([{ caseId: "a", status: "not-run", trials: 2, verdicts: 0, reason: "why" }])
  })

  it("says skipped for a case its author skipped, with the reason of the author", () => {
    const trials: TrialOutcome[] = [{ caseId: "a", status: "skipped", message: "not ready", skipCause: "case-skipped" }]

    expect(caseOutcomes(trials)).toEqual([{ caseId: "a", status: "skipped", trials: 1, verdicts: 0, reason: "not ready" }])
  })

  it("says skipped for a skipped trial without a cause, as a CTRF written before causes existed skips only .skip() cases", () => {
    const trials: TrialOutcome[] = [{ caseId: "a", status: "skipped", message: "not ready" }]

    expect(caseOutcomes(trials)).toMatchObject([{ status: "skipped" }])
  })

  it("keeps the order in which the trials name the cases", () => {
    const trials: TrialOutcome[] = [
      { caseId: "b", status: "passed" },
      { caseId: "a", status: "passed" },
      { caseId: "b", status: "passed" },
    ]

    expect(caseOutcomes(trials).map((c) => [c.caseId, c.trials])).toEqual([
      ["b", 2],
      ["a", 1],
    ])
  })
})
