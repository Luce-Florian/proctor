import { utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { estimateRunCost } from "./estimate.ts"
import { tempDir } from "#test/helpers.ts"

/** A trial as a CTRF document of `proctor run` records it: its case, its variant and what the agent and the judge cost. */
interface PricedTrial {
  readonly caseId: string
  readonly variant: string
  readonly costUsd?: number
  readonly judgeCostUsd?: number
}

/** A run of the suite as its CTRF file records it: the agent that ran, when the file was last written, its trials. */
interface RecordedRun {
  readonly runId: string
  readonly agent: string
  readonly modified: Date
  readonly trials: readonly PricedTrial[]
}

/** Writes the CTRF file of `run` in the suite's results directory, and returns its path. */
async function writeRun(dir: string, { runId, agent, modified, trials }: RecordedRun): Promise<string> {
  const tests = trials.map(({ caseId, variant, costUsd, judgeCostUsd }) => ({
    name: `${caseId} [${variant}] #1`,
    status: "passed",
    duration: 1,
    suite: ["suite", caseId, variant],
    extra: { costUsd, judgeCostUsd },
  }))
  const summary = { tests: tests.length, passed: tests.length, failed: 0, skipped: 0, pending: 0, other: 0, start: 0, stop: 1 }
  const environment = { extra: { agent: { id: agent, version: "1.0.0" } } }
  const results = { tool: { name: "proctor" }, summary, tests, environment }
  const file = join(dir, `${runId}.ctrf.json`)
  await writeFile(file, JSON.stringify({ reportFormat: "CTRF", specVersion: "1.0.0", results }))
  await utimes(file, modified, modified)
  return file
}

describe("estimateRunCost", () => {
  it("prices each planned trial at the mean cost, agent and judge, of its case × variant in the last run of the suite", async () => {
    const dir = await tempDir()
    await writeRun(dir, {
      runId: "older",
      agent: "claude-code",
      modified: new Date("2026-12-01"),
      trials: [{ caseId: "a", variant: "baseline", costUsd: 100 }],
    })
    const last = await writeRun(dir, {
      runId: "last",
      agent: "claude-code",
      modified: new Date("2026-12-08"),
      trials: [
        { caseId: "a", variant: "baseline", costUsd: 1, judgeCostUsd: 0.5 },
        { caseId: "a", variant: "baseline", costUsd: 2, judgeCostUsd: 0.5 },
        { caseId: "b", variant: "baseline", costUsd: 4 },
      ],
    })
    const planned = [
      { caseId: "a", variant: "baseline" },
      { caseId: "a", variant: "baseline" },
      { caseId: "b", variant: "baseline" },
    ]

    expect(await estimateRunCost(dir, planned, "claude-code")).toEqual({ costUsd: 2 + 2 + 4, from: last })
  })

  it("prices a case × variant the last run did not price at the mean cost of its priced trials", async () => {
    const dir = await tempDir()
    const last = await writeRun(dir, {
      runId: "last",
      agent: "claude-code",
      modified: new Date("2026-12-08"),
      trials: [
        { caseId: "a", variant: "baseline", costUsd: 1 },
        { caseId: "b", variant: "baseline", costUsd: 3 },
        { caseId: "c", variant: "baseline" },
      ],
    })

    expect(await estimateRunCost(dir, [{ caseId: "c", variant: "with-plugin" }], "claude-code")).toEqual({ costUsd: 2, from: last })
  })

  it("prices from the last run of the same agent, past a later dry run of another agent and an unreadable file", async () => {
    const dir = await tempDir()
    const real = await writeRun(dir, {
      runId: "real",
      agent: "claude-code",
      modified: new Date("2026-12-01"),
      trials: [{ caseId: "a", variant: "baseline", costUsd: 1.5 }],
    })
    await writeRun(dir, {
      runId: "dry",
      agent: "fake",
      modified: new Date("2026-12-08"),
      trials: [{ caseId: "a", variant: "baseline", costUsd: 0 }],
    })
    await writeFile(join(dir, "broken.ctrf.json"), "{ not json")

    expect(await estimateRunCost(dir, [{ caseId: "a", variant: "baseline" }], "claude-code")).toEqual({ costUsd: 1.5, from: real })
  })

  it("passes over a run that priced no trial, e.g. killed before its first trial ended", async () => {
    const dir = await tempDir()
    const priced = await writeRun(dir, {
      runId: "priced",
      agent: "claude-code",
      modified: new Date("2026-12-07"),
      trials: [{ caseId: "a", variant: "baseline", costUsd: 1.5 }],
    })
    await writeRun(dir, {
      runId: "killed",
      agent: "claude-code",
      modified: new Date("2026-12-08"),
      trials: [{ caseId: "a", variant: "baseline" }],
    })

    expect(await estimateRunCost(dir, [{ caseId: "a", variant: "baseline" }], "claude-code")).toEqual({ costUsd: 1.5, from: priced })
  })

  it("has no estimate for a suite never run, or whose runs priced no trial", async () => {
    const dir = await tempDir()
    expect(await estimateRunCost(join(dir, "never-run"), [{ caseId: "a", variant: "baseline" }], "claude-code")).toBeUndefined()

    await writeRun(dir, {
      runId: "last",
      agent: "claude-code",
      modified: new Date("2026-12-08"),
      trials: [{ caseId: "a", variant: "baseline" }],
    })
    expect(await estimateRunCost(dir, [{ caseId: "a", variant: "baseline" }], "claude-code")).toBeUndefined()
  })
})
