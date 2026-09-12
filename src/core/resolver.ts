import { exec } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { getRegistryEntry } from "@/config/registry"
import type { ResolvedSource } from "@/types"

const execAsync = promisify(exec)
const getDirname = () => {
  try {
    return path.dirname(fileURLToPath(import.meta.url))
  } catch {
    return process.cwd()
  }
}

export const DEFAULT_STACK_ROOT = path.resolve(getDirname(), "../..")

/**
 * Resolve template source: sibling repo (dev) or shallow git clone of `repoUrl`.
 */
export const resolveTemplateSource = async (
  templateId: string,
  options: { stackRoot?: string; repoUrl?: string; tmpDirParent?: string } = {}
): Promise<ResolvedSource> => {
  const stackRoot = options.stackRoot ?? DEFAULT_STACK_ROOT
  const sibling = path.join(stackRoot, "..", templateId)

  if (fs.existsSync(sibling)) {
    return { sourcePath: sibling, tmpDir: null }
  }

  const repoUrl = options.repoUrl ?? getRegistryEntry(templateId).repoUrl
  if (!repoUrl) {
    throw new Error(
      `Template source not found at ${sibling} and no repoUrl is configured for "${templateId}"`
    )
  }

  const tmpBase = options.tmpDirParent ?? os.tmpdir()
  const tmpDir = fs.mkdtempSync(path.join(tmpBase, "webstack-"))
  await execAsync(`git clone --depth 1 ${repoUrl}.git ${tmpDir}`)
  return { sourcePath: tmpDir, tmpDir }
}
