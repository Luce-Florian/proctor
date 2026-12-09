import { link, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { writeTextFileAtomically } from "./files.ts"
import { tempDir } from "#test/helpers.ts"

describe("writeTextFileAtomically", () => {
  it("replaces the file in one rename: the previous file is never rewritten in place, so never seen truncated", async () => {
    const dir = await tempDir()
    const path = join(dir, "run.ctrf.json")
    await writeFile(path, "previous")
    // A second name on the previous file: a write in place would truncate it, a rename leaves it whole.
    await link(path, join(dir, "reader-view"))

    await writeTextFileAtomically(path, "next")

    expect(await readFile(path, "utf8")).toBe("next")
    expect(await readFile(join(dir, "reader-view"), "utf8")).toBe("previous")
  })

  it("creates the parent directories and leaves no temporary file", async () => {
    const dir = await tempDir()

    await writeTextFileAtomically(join(dir, "suite", "run.ctrf.json"), "{}")

    expect(await readdir(join(dir, "suite"))).toEqual(["run.ctrf.json"])
  })
})
