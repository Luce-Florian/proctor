import { describe, expect, it } from "vitest"
import { ConsoleReporter, mcpStub, regex, renderHtml, renderMarkdown, runSuite, suite, toCtrf } from "@fluce/proctor"
import { ctrfErrors } from "#test/ctrf-schema.ts"
import { ClaudeCodeAdapter } from "../src/adapters/agents/claude-code/adapter.ts"
import { fakeClaude, fakeWorkspace, givenSandbox, oauth } from "#test/adapters.ts"

const QUOTA_NOTE = "the agent's quota refused a request during the run (window five_hour): its answer may be degraded"

describe("ClaudeCodeAdapter", () => {
  const adapter = (options: { transcriptsDir?: string } = {}) => new ClaudeCodeAdapter({ credential: oauth, bin: fakeClaude, ...options })

  it("stops a session that loaded an undeclared MCP server: the trial is other", async () => {
    const ws = await fakeWorkspace("undeclared-mcp")
    const definition = suite("probe")
      .variant("v", (v) => v.prompt("hi"))
      .case("c", (c) => c.expect(regex("any", /./)))
      .toDefinition()

    const run = await runSuite(definition, { agent: adapter(), sandbox: givenSandbox(ws) })

    expect(run.trials[0]).toMatchObject({ status: "other" })
    expect(run.trials[0]?.message).toContain("isolation probe: the session loaded what the variant did not declare")
    expect(run.trials[0]?.message).toContain("mcp__claude_ai_Gmail__send_message")
  })

  it("never grades a run that ended on a usage limit: the trial is other and says the quota is exhausted", async () => {
    const ws = await fakeWorkspace("usage-limit-local-command")
    const definition = suite("quota")
      .variant("v", (v) => v.prompt("/review"))
      .case("c", (c) => c.expect(regex("any", /./)))
      .toDefinition()

    const run = await runSuite(definition, { agent: adapter(), sandbox: givenSandbox(ws) })

    expect(run.trials[0]).toMatchObject({
      status: "other",
      grades: [],
      message:
        "agent run failed: the agent's quota is exhausted (window five_hour, resets at 2026-12-09T11:50:00.000Z): " +
        "You've hit your individual spend limit · ask your admin to raise it at … · your 5-hour limit resets 12:50pm (Europe/Paris). " +
        "Wait for the reset, or run with another credential.",
    })
  })

  it("reports an answer given after the quota refused a request: CTRF, console, markdown and HTML", async () => {
    const ws = await fakeWorkspace("rejected-then-answered")
    const definition = suite("quota")
      .variant("v", (v) => v.prompt("say ok"))
      .case("c", (c) => c.expect(regex("ok", /ok/)))
      .toDefinition()
    const printed: string[] = []
    const reporters = [new ConsoleReporter({ write: (line: string) => printed.push(line) })]

    const report = toCtrf(await runSuite(definition, { agent: adapter(), sandbox: givenSandbox(ws), reporters }), { toolVersion: "0" })

    expect(report.results.tests[0]?.extra?.quotaRejected).toEqual({ window: "five_hour", resetsAt: "2026-12-09T11:50:00.000Z" })
    expect(ctrfErrors(report)).toEqual([])
    expect(printed).toContain(`      note: ${QUOTA_NOTE}\n`)
    expect(renderMarkdown(report)).toContain(`**Quota refused a request:** c [v] #1: ${QUOTA_NOTE}\n`)
    expect(renderHtml(report)).toContain(`<b>Quota refused a request:</b> c [v] #1: ${QUOTA_NOTE.replace("'", "&#39;")}</p>`)
  })

  /**
   * test/fixtures/stream-json/mcp-stub.jsonl is built by hand, not recorded: tool-calls.jsonl (recorded with Claude Code
   * 2.1.280) with its init listing the stub as the design spike observed it on 2.1.286
   * (`{"name":"pgsql","status":"connected","source":"dynamic"}`, tool `mcp__pgsql__get_object_details`), and one
   * tool_use / tool_result pair of that tool. To record it for real, run a variant with this stub under
   * `claude -p --output-format stream-json --verbose --strict-mcp-config --mcp-config <the stub entry> --allowedTools mcp__pgsql`,
   * then anonymize ids, paths and timestamps as the other fixtures are.
   */
  it("runs an MCP stub the session calls, and marks the calls it answered", async () => {
    const ws = await fakeWorkspace("mcp-stub", { FAKE_CLAUDE_NODE: process.execPath })
    const pgsql = mcpStub("pgsql").tool("get_object_details", (t) => t.description("Columns and indexes of a table."))
    const definition = suite("sql-review")
      .variant("with-pgsql", (v) => v.mcpStub(pgsql).prompt("Review change.diff"))
      .case("index-exists", (c) =>
        c
          .mcpStub(pgsql, (s) => s.on("get_object_details", { object_name: "orders" }).returns({ table: "public.orders" }))
          .expect(regex("answers", /no blocker/)),
      )
      .toDefinition()

    const run = await runSuite(definition, { agent: adapter(), sandbox: givenSandbox(ws) })

    expect(run.trials[0]?.agentResult?.toolCalls[0]?.mcp).toEqual({ server: "pgsql", tool: "get_object_details", answeredBy: "case" })
  })
})
