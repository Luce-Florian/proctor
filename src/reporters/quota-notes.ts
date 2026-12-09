import type { CtrfTest } from "./ctrf-types.ts"
import { extraOf } from "./aggregates.ts"

/**
 * What the reports say of a trial whose quota refused a request during a run that still answered.
 *
 * @example
 * quotaRejected("five_hour") // "the agent's quota refused a request during the run (window five_hour): its answer may be degraded"
 */
export const quotaRejected = (window: string | undefined): string =>
  `the agent's quota refused a request during the run${window === undefined ? "" : ` (window ${window})`}: its answer may be degraded`

/**
 * The trials of a CTRF document whose quota refused a request, by name, with the note the reports show.
 *
 * @example
 * quotaRejectedNotes(report.results.tests) // [{ trial: "review [baseline] #1", note: "the agent's quota refused a request …" }]
 */
export function quotaRejectedNotes(tests: readonly CtrfTest[]): { readonly trial: string; readonly note: string }[] {
  return tests.flatMap((test) => {
    const quota = extraOf(test).quotaRejected
    return quota ? [{ trial: test.name, note: quotaRejected(quota.window) }] : []
  })
}
