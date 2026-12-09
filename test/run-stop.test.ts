import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  CtrfReporter,
  exitCodeFor,
  judge,
  QuotaExhaustedError,
  regex,
  runSuite,
  suite,
  type CaseBuilder,
  type CtrfTest,
  type Reporter,
  type SandboxSpec,
  type TrialResult,
  type Workspace,
} from "@fluce/proctor"
import { FakeAgentAdapter, FakeSandbox } from "@fluce/proctor/testing"
import { main } from "../src/cli/main.ts"
import { ctrfErrors } from "#test/ctrf-schema.ts"
import { fakeJudge, verdict } from "#test/graders.ts"
import { tempDir } from "#test/helpers.ts"

const resetsAt = new Date("2026-12-09T11:50:00.000Z")
const exhausted = () => new QuotaExhaustedError({ window: "five_hour", resetsAt }, "You've hit your limit")
const QUOTA_EXHAUSTED = "quota exhausted, resets at 2026-12-09T11:50:00.000Z"

const twoCases = suite("stop")
  .variant("v", (v) => v.prompt((c) => c.id))
  .case("first", (c) => c.expect(regex("any", /./)))
  .case("second", (c) => c.expect(regex("any", /./)))
  .toDefinition()

const oneJudgedCase = suite("judged")
  .variant("v", (v) => v.prompt("p"))
  .case("c", (c) => c.expect(judge().model("m").criterion("a", "A")))
  .toDefinition()

const outcome = (t: TrialResult) => [`${t.caseId} #${t.trial}`, t.status, t.message]

/** A sandbox whose workspaces carry their trial's label in `env.TRIAL`, so that a fake agent can tell trials apart. */
class LabelledSandbox extends FakeSandbox {
  override async create(spec: SandboxSpec): Promise<Workspace> {
    return { ...(await super.create(spec)), env: { TRIAL: spec.label } }
  }
}

describe("runSuite stops starting trials", () => {
  it("at the agent's first quota error, in the middle of a case: the trial in flight finishes, the others are skipped, exit code 3", async () => {
    // The second trial ends only once the first one, which hits the quota, has ended: it is in flight when the run stops.
    let firstEnded = () => {}
    const quotaHit = new Promise<void>((resolve) => (firstEnded = resolve))
    const agent = new FakeAgentAdapter({
      reply: async (_input, workspace) => {
        if (workspace.env.TRIAL === "first [v] #1") throw exhausted()
        await quotaHit
        return "ok"
      },
    })
    const reporter: Reporter = {
      onTrialEnd: (t) => {
        if (t.trial === 1) firstEnded()
      },
    }

    const run = await runSuite(twoCases, { agent, sandbox: new LabelledSandbox(), repeat: 3, concurrency: 2, reporters: [reporter] })

    expect(run.trials.map(outcome)).toEqual([
      ["first #1", "other", expect.stringContaining("agent run failed: the agent's quota is exhausted")],
      ["first #2", "passed", undefined],
      ["first #3", "skipped", QUOTA_EXHAUSTED],
      ["second #1", "skipped", QUOTA_EXHAUSTED],
      ["second #2", "skipped", QUOTA_EXHAUSTED],
      ["second #3", "skipped", QUOTA_EXHAUSTED],
    ])
    expect(agent.calls).toHaveLength(2)
    expect(run.stopped).toEqual({ cause: "quota", reason: QUOTA_EXHAUSTED })
    expect(exitCodeFor(run)).toBe(3)
  })

  it("when the judge's quota is exhausted, like the agent's", async () => {
    const runtime = fakeJudge(verdict(5, { a: true }))
    runtime.agent.run = () => Promise.reject(exhausted())

    const run = await runSuite(oneJudgedCase, { agent: new FakeAgentAdapter(), sandbox: new FakeSandbox(), judge: runtime, repeat: 2 })

    expect(run.trials.map(outcome)).toEqual([
      ["c #1", "other", expect.stringContaining("grader judge failed: judge attempt 1 failed: the agent's quota is exhausted")],
      ["c #2", "skipped", QUOTA_EXHAUSTED],
    ])
    expect(exitCodeFor(run)).toBe(3)
  })

  it("once a usage window reaches --quota-stop, exit code 3", async () => {
    const agent = new FakeAgentAdapter({
      reply: () => ({
        finalText: "ok",
        quota: {
          windows: [
            { window: "seven_day", utilization: 0.31 },
            { window: "five_hour", utilization: 0.92, resetsAt },
          ],
        },
      }),
    })

    const run = await runSuite(twoCases, { agent, sandbox: new FakeSandbox(), cases: ["first"], repeat: 2, quotaStop: 0.9 })

    const reason = "quota of window five_hour at 92%, past the 90% stop, resets at 2026-12-09T11:50:00.000Z"
    expect(run.trials.map(outcome)).toEqual([
      ["first #1", "passed", undefined],
      ["first #2", "skipped", reason],
    ])
    expect(exitCodeFor(run)).toBe(3)
  })

  it("never on --quota-stop when the agent reports no utilization", async () => {
    const run = await runSuite(twoCases, { agent: new FakeAgentAdapter(), sandbox: new FakeSandbox(), quotaStop: 0.01 })

    expect(run.trials.map((t) => t.status)).toEqual(["passed", "passed"])
    expect(run).not.toHaveProperty("stopped")
  })

  it("never when the last trial reaches the budget: nothing is skipped, the run is complete", async () => {
    const agent = new FakeAgentAdapter({ reply: () => ({ finalText: "ok", costUsd: 0.5 }) })

    const run = await runSuite(twoCases, { agent, sandbox: new FakeSandbox(), cases: ["first"], repeat: 2, maxRunCostUsd: 1 })

    expect(run.trials.map((t) => t.status)).toEqual(["passed", "passed"])
    expect(run).not.toHaveProperty("stopped")
    expect(exitCodeFor(run)).toBe(0)
  })

  it("once the agent and the judge together have spent --max-run-cost, exit code 4", async () => {
    // Each trial costs $0.30 of agent and $0.01 of judge: $0.62 after two trials, past the $0.61 budget only with the judge.
    const agent = new FakeAgentAdapter({ reply: () => ({ finalText: "ok", costUsd: 0.3 }) })

    const run = await runSuite(oneJudgedCase, {
      agent,
      sandbox: new FakeSandbox(),
      judge: fakeJudge(verdict(5, { a: true })),
      repeat: 3,
      maxRunCostUsd: 0.61,
    })

    const reason = "run budget of $0.61 reached: $0.62 spent"
    expect(run.trials.map(outcome)).toEqual([
      ["c #1", "passed", undefined],
      ["c #2", "passed", undefined],
      ["c #3", "skipped", reason],
    ])
    expect(run.stopped).toEqual({ cause: "budget", reason })
    expect(run.trials[2]?.skipCause).toBe("budget")
    expect(exitCodeFor(run)).toBe(4)
  })
})

describe("a run stopped on the quota at case 6 of 10", () => {
  // Two variants per case, one trial each: the with-plugin trial of c06 hits the quota.
  const caseIds = Array.from({ length: 10 }, (_, i) => `c${String(i + 1).padStart(2, "0")}`)
  const tenCases = caseIds
    .reduce(
      (builder, id) => builder.case(id, (c: CaseBuilder) => c.expect(regex("answers", /./))),
      suite("ten")
        .variant("baseline", (v) => v.prompt((c) => c.id))
        .variant("with-plugin", (v) => v.prompt((c) => `plugin ${c.id}`)),
    )
    .toDefinition()
  const agent = new FakeAgentAdapter({
    reply: ({ prompt }) => {
      if (prompt === "plugin c06") throw exhausted()
      return prompt
    },
  })

  async function stoppedRun() {
    const outDir = await tempDir()
    await runSuite(tenCases, { agent, sandbox: new FakeSandbox(), reporters: [new CtrfReporter({ outDir, toolVersion: "0.0.0" })] })
    const [name = "missing"] = await readdir(join(outDir, "ten"))
    const file = join(outDir, "ten", name)
    return { file, report: JSON.parse(await readFile(file, "utf8")) }
  }

  it("writes a valid CTRF: cases 1 to 5 complete, 6 partial, 7 to 10 not run, the stop and the trial that hit the quota", async () => {
    const { report } = await stoppedRun()

    expect(ctrfErrors(report)).toEqual([])
    expect(report.results.extra.cases.map((c: { caseId: string; status: string }) => `${c.caseId} ${c.status}`)).toEqual([
      ...caseIds.slice(0, 5).map((id) => `${id} complete`),
      "c06 partial",
      ...caseIds.slice(6).map((id) => `${id} not-run`),
    ])
    expect(report.results.extra.stopped).toEqual({ cause: "quota", reason: QUOTA_EXHAUSTED })
    const testOf = (name: string): CtrfTest => report.results.tests.find((t: CtrfTest) => t.name === name)
    expect(testOf("c06 [with-plugin] #1").extra).toMatchObject({
      quotaExhausted: { window: "five_hour", resetsAt: resetsAt.toISOString() },
    })
    expect(testOf("c07 [baseline] #1")).toMatchObject({ status: "skipped", message: QUOTA_EXHAUSTED, extra: { skipCause: "quota" } })
  })

  it("compares the variants on cases 1 to 5 only, and lists 6 to 10 apart with why the run stopped", async () => {
    const { file, report } = await stoppedRun()
    const compared = caseIds.slice(0, 5)

    expect(report.results.extra.ablation.map((a: { caseId: string }) => a.caseId)).toEqual(compared)
    expect([...new Set(report.results.extra.aggregates.groups.map((g: { caseId: string }) => g.caseId))]).toEqual(compared)
    const summary = join(await tempDir(), "summary.md")
    expect(await main(["report", file, "--output", summary], { stdout: { write: () => true }, stderr: { write: () => true } })).toBe(0)
    expect(await readFile(summary, "utf8")).toContain(
      [
        "## Cases not compared",
        "",
        `The run stopped (quota): ${QUOTA_EXHAUSTED}.`,
        "",
        "| Case | Status | Verdicts | Reason |",
        "|---|---|---|---|",
        "| c06 | partial | 1/2 | agent run failed: the agent's quota is exhausted (window five_hour, resets at 2026-12-09T11:50:00.000Z): You've hit your limit. Wait for the reset, or run with another credential. |",
        ...caseIds.slice(6).map((id) => `| ${id} | not run | 0/2 | ${QUOTA_EXHAUSTED} |`),
      ].join("\n"),
    )
  })
})
