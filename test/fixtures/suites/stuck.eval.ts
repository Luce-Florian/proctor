import { setTimeout as sleep } from "node:timers/promises"
import { regex, suite } from "@fluce/proctor"

// The second case waits a minute before its agent runs: a test kills the run while it waits.
export default suite("stuck")
  .variant("baseline", (v) =>
    v.prompt("Say hello").beforeEach(async ({ caseId }) => {
      if (caseId === "waits") await sleep(60_000)
    }),
  )
  .case("ends", (c) => c.expect(regex("says-hello", /hello/i)))
  .case("waits", (c) => c.expect(regex("says-hello", /hello/i)))
