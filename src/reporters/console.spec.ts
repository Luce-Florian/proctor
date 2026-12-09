import { describe, expect, it } from "vitest"
import type { QuotaReading } from "../ports/agent.ts"
import type { RunResult, TrialResult } from "../ports/run.ts"
import { ConsoleReporter } from "./console.ts"

const resetsAt = new Date("2026-12-09T11:50:00.000Z")

/** A passed trial of case `c`, ended at `stop`, whose agent reported `quota`. */
function trial(number: number, stop: number, quota?: QuotaReading): TrialResult {
  const agentResult = { finalText: "ok", durationMs: 1, turns: 1, toolCalls: [], ...(quota && { quota }) }
  return { suite: "s", caseId: "c", variant: "v", trial: number, status: "passed", start: 0, stop, grades: [], agentResult }
}

function run(trials: readonly TrialResult[], stopped?: RunResult["stopped"]): RunResult {
  const environment = { agent: { id: "fake", version: "0" }, sandbox: { id: "fake", isolation: "none" as const }, host: {} }
  return {
    runId: "r",
    suite: "s",
    start: 0,
    stop: 10,
    planned: trials.map(({ caseId, variant, trial }) => ({ caseId, variant, trial })),
    environment,
    trials,
    suiteErrors: [],
    ...(stopped && { stopped }),
  }
}

describe("ConsoleReporter", () => {
  it("prints the first quota reading of the run, then the last one and why the run stopped", () => {
    const lines: string[] = []
    const reporter = new ConsoleReporter({ write: (chunk: string) => lines.push(...chunk.split("\n").filter(Boolean)) })
    const first = trial(1, 1, { windows: [{ window: "five_hour", utilization: 0.5, resetsAt }] })
    const last = trial(2, 2, {
      windows: [
        { window: "five_hour", utilization: 0.92, resetsAt },
        { window: "seven_day", utilization: 0.31 },
      ],
    })

    reporter.onTrialEnd(first)
    reporter.onTrialEnd(last)
    reporter.onRunEnd(run([first, last], { cause: "quota", reason: "quota of window five_hour at 92%, past the 90% stop" }))

    expect(lines).toEqual([
      "PASS  c [v] #1 (1ms)",
      "Quota: five_hour 50% (resets at 2026-12-09T11:50:00.000Z)",
      "PASS  c [v] #2 (2ms)",
      "2 trials: 2 passed, 0 failed, 0 other, 0 skipped",
      "Cases: 1 complete",
      "Quota at the end: five_hour 92% (resets at 2026-12-09T11:50:00.000Z), seven_day 31%",
      "Run stopped: quota of window five_hour at 92%, past the 90% stop",
    ])
  })

  it("prints no quota line when the agent reports no utilization", () => {
    const lines: string[] = []
    const reporter = new ConsoleReporter({ write: (chunk: string) => lines.push(chunk) })

    reporter.onTrialEnd(trial(1, 1))
    reporter.onRunEnd(run([trial(1, 1)]))

    expect(lines.join("")).not.toContain("Quota")
  })
})
