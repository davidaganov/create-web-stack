import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resolveTemplateSource } from "@/core/resolver"

vi.mock("node:child_process", () => ({
  exec: vi.fn().mockResolvedValue({ stdout: "" })
}))

vi.mock("node:util", () => ({
  promisify: (fn: unknown) => fn as (cmd: string) => Promise<unknown>
}))

describe("core/resolver", () => {
  let tmpDir: string
  let stackRoot: string

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stack-resolver-"))
    stackRoot = path.join(tmpDir, "stack")
    fs.mkdirSync(stackRoot, { recursive: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it("should use a local sibling if it exists", async () => {
    fs.mkdirSync(path.join(tmpDir, "my-template"))
    const res = await resolveTemplateSource("my-template", { stackRoot })
    expect(res.sourcePath).toBe(path.join(tmpDir, "my-template"))
    expect(res.tmpDir).toBeNull()
  })

  it("should clone from the registry repoUrl when the sibling is missing", async () => {
    const { exec } = await import("node:child_process")
    const res = await resolveTemplateSource("vue-pwa-template", { stackRoot })
    expect(res.tmpDir).toBe(res.sourcePath)
    expect(res.sourcePath).toContain("webstack-")
    expect(vi.mocked(exec)).toHaveBeenCalledWith(
      expect.stringContaining("git clone --depth 1 https://github.com/davidaganov/vue-pwa-template")
    )
    fs.rmSync(res.tmpDir!, { recursive: true, force: true })
  })

  it("should fail for a template missing from the registry", async () => {
    await expect(resolveTemplateSource("unregistered-template", { stackRoot })).rejects.toThrow(
      /Unknown template/
    )
  })
})
