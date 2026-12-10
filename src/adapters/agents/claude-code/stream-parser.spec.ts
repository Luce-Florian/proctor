import { describe, expect, it } from "vitest"
import { StreamCollector } from "./stream-parser.ts"
import { collect } from "#test/adapters.ts"

describe("stream parser", () => {
  it("turns a recorded run into an AgentRunResult: text, turns, cost, tokens, resolved model", async () => {
    const result = (await collect("say-ok")).finish({ durationMs: 1234 })

    expect(result).toMatchObject({
      finalText: "ok",
      durationMs: 1234,
      turns: 1,
      costUsd: 0.0247298,
      model: "claude-sonnet-5",
      toolCalls: [],
      usage: { inputTokens: 2, outputTokens: 4, cacheReadTokens: 19109, cacheCreationTokens: 5216 },
    })
  })

  it("pairs tool calls with their results, errors included", async () => {
    const result = (await collect("tool-calls")).finish({ durationMs: 1 })

    expect(result.turns).toBe(3)
    expect(result.toolCalls).toEqual([
      {
        name: "Bash",
        input: { command: "echo hello-from-bash", description: "Echo test string" },
        output: "hello-from-bash",
        isError: false,
      },
      { name: "Read", input: { file_path: "./note.txt" }, output: expect.stringMatching(/^File does not exist/), isError: true },
    ])
  })

  it.each(["usage-limit-api-error", "usage-limit-local-command"])(
    "reads the window a run that ended on a usage limit hit (%s)",
    async (name) => {
      const collector = await collect(name)

      expect(collector.usageLimit).toEqual({ window: "five_hour", resetsAt: new Date("2026-12-09T11:50:00.000Z") })
    },
  )

  it.each(["rejected-then-answered", "say-ok", "not-logged-in"])(
    "sees no usage limit at the end of a run that answered or failed otherwise (%s)",
    async (name) => {
      const collector = await collect(name)

      expect(collector.usageLimit).toBeUndefined()
    },
  )

  it("flags a run whose quota refused a request before it answered", async () => {
    const result = (await collect("rejected-then-answered")).finish({ durationMs: 1 })

    expect(result).toMatchObject({
      finalText: "ok",
      quota: { rejected: { window: "five_hour", resetsAt: new Date("2026-12-09T11:50:00.000Z") } },
    })
  })

  it("reads the last utilization of every window the stream reported, allowed or not", () => {
    const collector = new StreamCollector()
    collector.add(
      '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1796817000,"rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.5,"resetsAt":1796817000},"seven_day":{"utilization":0.48,"resetsAt":1797292800}}}}',
    )
    collector.add(
      '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","resetsAt":1797292800,"rateLimitType":"seven_day","utilization":0.85,"unifiedWindows":{"five_hour":{"utilization":0.62,"resetsAt":1796817000},"seven_day":{"utilization":0.85,"resetsAt":1797292800}}}}',
    )
    collector.add('{"type":"result","subtype":"success","is_error":false,"num_turns":1,"result":"ok"}')

    expect(collector.finish({ durationMs: 1 }).quota).toEqual({
      windows: [
        { window: "five_hour", utilization: 0.62, resetsAt: new Date("2026-12-09T11:50:00.000Z") },
        { window: "seven_day", utilization: 0.85, resetsAt: new Date("2026-12-15T00:00:00.000Z") },
      ],
    })
  })

  it("reports no quota when the stream carried no rate limit event", async () => {
    const result = (await collect("say-ok")).finish({ durationMs: 1 })

    expect(result).not.toHaveProperty("quota")
  })

  it("leaves out a reset time that is not a number of seconds rather than reading an invalid date", () => {
    const collector = new StreamCollector()
    collector.add('{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":"soon","rateLimitType":"five_hour"}}')
    collector.add('{"type":"result","subtype":"success","is_error":false,"num_turns":0,"result":"You\'ve hit your limit"}')

    expect(collector.usageLimit).toEqual({ window: "five_hour" })
  })

  it("ignores lines that are not JSON and throws when the result never came", () => {
    const collector = new StreamCollector()
    expect(collector.add("warning: something")).toBeUndefined()
    expect(() => collector.finish({ durationMs: 0 })).toThrow("the agent stream ended without a result event")
  })
})
