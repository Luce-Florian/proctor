import { randomUUID } from "node:crypto"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

/**
 * Writes `text` to `path`, creating parent directories, and returns `path`.
 *
 * @example
 * await writeTextFile("results/hello/<runId>.summary.md", markdown)
 */
export async function writeTextFile(path: string, text: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text)
  return path
}

/**
 * Like {@link writeTextFile}, but a reader, or a process killed while writing, never sees a truncated file: `text` goes
 * to a temporary file next to `path`, which then replaces `path` in one rename.
 *
 * @example
 * await writeTextFileAtomically("results/hello/<runId>.ctrf.json", json)
 */
export async function writeTextFileAtomically(path: string, text: string): Promise<string> {
  const temporary = `${path}.${randomUUID()}.tmp`
  await writeTextFile(temporary, text)
  try {
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
  return path
}
