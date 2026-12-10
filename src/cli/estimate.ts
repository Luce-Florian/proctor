import { readdir, stat as fileStat } from "node:fs/promises"
import { join } from "node:path"
import { extraOf, groupOf, stat } from "../reporters/aggregates.ts"
import { readCtrf } from "../reporters/ctrf.ts"
import type { CtrfReport, CtrfTest } from "../reporters/ctrf-types.ts"
import type { PlannedTrial } from "../ports/run.ts"

/** A trial to price: the case and the variant it runs. */
type PricedTrial = Pick<PlannedTrial, "caseId" | "variant">

/** What the planned trials should cost, and the CTRF file the estimate comes from. */
export interface CostEstimate {
  readonly costUsd: number
  readonly from: string
}

/**
 * Estimates what the planned trials will cost from the last CTRF file, in `dir`, of a run of the same agent: each trial at
 * the mean cost, agent and judge, of its case × variant in that run, or at the mean of all its priced trials when that
 * pair was not priced. A run that priced no trial, e.g. killed before its first trial ended, is passed over, like a CTRF
 * file that cannot be read: the estimate is only indicative. `undefined` when no run of the agent priced a trial.
 *
 * @example
 * await estimateRunCost("results/review", [{ caseId: "a", variant: "baseline" }], "claude-code") // { costUsd: 1.8, from: "results/review/<runId>.ctrf.json" }
 */
export async function estimateRunCost(dir: string, planned: readonly PricedTrial[], agentId: string): Promise<CostEstimate | undefined> {
  for (const from of await ctrfFilesNewestFirst(dir)) {
    const report = await readCtrf(from).catch(() => undefined)
    // A run of another agent, e.g. a dry run with --agent fake, says nothing of what this one costs.
    if (report === undefined || agentIdOf(report) !== agentId) continue
    const costUsd = price(report.results.tests, planned)
    if (costUsd !== undefined) return { costUsd, from }
  }
  return undefined
}

/** What `planned` costs at the prices of `tests`; `undefined` when no test was priced. */
function price(tests: readonly CtrfTest[], planned: readonly PricedTrial[]): number | undefined {
  const costsByPair = new Map<string, number[]>()
  for (const test of tests) {
    const cost = costOf(test)
    if (cost === undefined) continue
    const { caseId, variant } = groupOf(test)
    costsByPair.set(pairOf(caseId, variant), [...(costsByPair.get(pairOf(caseId, variant)) ?? []), cost])
  }
  const overall = stat([...costsByPair.values()].flat())?.mean
  if (overall === undefined) return undefined
  const meanOf = (trial: PricedTrial) => stat(costsByPair.get(pairOf(trial.caseId, trial.variant)) ?? [])?.mean ?? overall
  return planned.reduce((total, trial) => total + meanOf(trial), 0)
}

/** The CTRF files of `dir`, last modified first; none when the directory does not exist. */
async function ctrfFilesNewestFirst(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [])
  const files = names.filter((name) => name.endsWith(".ctrf.json")).map((name) => join(dir, name))
  const modified = await Promise.all(files.map(async (file) => ({ file, at: (await fileStat(file)).mtimeMs })))
  return modified.sort((a, b) => b.at - a.at).map(({ file }) => file)
}

/** The agent a CTRF document names in `environment.extra.agent.id`. */
function agentIdOf(report: CtrfReport): unknown {
  const agent = report.results.environment?.extra?.agent
  return typeof agent === "object" && agent !== null && "id" in agent ? agent.id : undefined
}

/** What the agent and the judge cost over a trial; `undefined` when the agent reported no cost. */
function costOf(test: CtrfTest): number | undefined {
  const { costUsd, judgeCostUsd = 0 } = extraOf(test)
  return costUsd === undefined ? undefined : costUsd + judgeCostUsd
}

const pairOf = (caseId: string, variant: string): string => JSON.stringify([caseId, variant])
