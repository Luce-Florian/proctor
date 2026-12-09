import { describe, expect, it } from "vitest"
import type { TrialResult } from "../ports/run.ts"
import { exitCodeFor } from "./exit-code.ts"

describe("exitCodeFor", () => {
  const trial = (status: TrialResult["status"]) => ({ status })

  it.each([
    ["everything passes", ["passed", "skipped"], 0],
    ["one trial failed", ["passed", "failed"], 1],
    ["one infra error", ["passed", "other"], 2],
    ["infra error wins over failure", ["failed", "other"], 2],
    ["nothing ran", [], 0],
  ] as const)("returns the right code when %s", (_, statuses, expected) => {
    expect(exitCodeFor({ trials: statuses.map(trial) })).toBe(expected)
  })

  it.each([
    ["quota", 3],
    ["budget", 4],
    ["interrupted", 2],
  ] as const)("returns the code of a run stopped on its %s, whatever its trials", (cause, expected) => {
    expect(exitCodeFor({ trials: (["failed", "skipped"] as const).map(trial), stopped: { cause } })).toBe(expected)
  })
})
