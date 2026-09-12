import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { disposeTemplates, loadTemplate, readTemplateManifest } from "@/core/manifest"
import type { TemplateManifest } from "@/types"

const sources = vi.hoisted(() => ({ map: new Map<string, string>() }))

vi.mock("@/core/resolver", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/resolver")>()
  return {
    ...actual,
    resolveTemplateSource: vi.fn(async (id: string) => {
      const sourcePath = sources.map.get(id)
      if (!sourcePath) throw new Error(`no source registered for "${id}"`)
      return { sourcePath, tmpDir: null }
    }),
    DEFAULT_STACK_ROOT: actual.DEFAULT_STACK_ROOT
  }
})

const validManifest = (): TemplateManifest => ({
  label: "Test Template",
  features: [
    { value: "tailwind", label: "Tailwind CSS", default: true },
    { value: "pinia", label: "Pinia" }
  ],
  demoPagesFeature: "demo-pages",
  featureOrder: [{ after: ["tailwind"], before: ["pinia"] }]
})

let tmpDir: string

const writeSource = (manifest: unknown, id: string): string => {
  const source = path.join(tmpDir, id)
  fs.mkdirSync(source, { recursive: true })
  if (manifest !== null) {
    fs.writeFileSync(path.join(source, "stack.json"), JSON.stringify(manifest, null, 2))
  }
  sources.map.set(id, source)
  return source
}

describe("core/manifest", () => {
  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stack-manifest-"))
    const { resolveTemplateSource } = await import("@/core/resolver")
    vi.mocked(resolveTemplateSource).mockClear()
  })

  afterEach(() => {
    disposeTemplates()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe("readTemplateManifest", () => {
    it("should resolve defaults", () => {
      const source = writeSource(validManifest(), "t")
      const t = readTemplateManifest(source, "t")
      expect(t).toMatchObject({
        id: "t",
        label: "Test Template",
        contentRoot: "src",
        contentRoots: ["src"],
        marker: "@webstack"
      })
    })

    it("should reject a source without a manifest", () => {
      const source = writeSource(null, "empty")
      expect(() => readTemplateManifest(source, "empty")).toThrow(/Missing stack\.json/)
    })

    it("should reject invalid JSON", () => {
      const source = path.join(tmpDir, "broken")
      fs.mkdirSync(source, { recursive: true })
      fs.writeFileSync(path.join(source, "stack.json"), "{ nope")
      expect(() => readTemplateManifest(source, "broken")).toThrow(/Failed to parse/)
    })

    it("should collect all validation errors", () => {
      const source = writeSource(
        {
          features: [
            { value: "a", label: "A" },
            { value: "a", label: "dup" }
          ],
          featureOrder: [{ after: ["ghost"], before: [] }],
          demoPagesFeature: { flat: "" }
        },
        "invalid"
      )
      try {
        readTemplateManifest(source, "invalid")
        expect.unreachable()
      } catch (err) {
        const message = String(err)
        expect(message).toContain("label")
        expect(message).toContain("duplicate feature: a")
        expect(message).toContain("featureOrder references unknown feature")
        expect(message).toContain("demoPagesFeature.flat")
      }
    })

    it("should reject contentRoots missing the main contentRoot", () => {
      const source = writeSource(
        { ...validManifest(), contentRoot: "app", contentRoots: ["src"] },
        "roots"
      )
      expect(() => readTemplateManifest(source, "roots")).toThrow(/contentRoots" must include/)
    })
  })

  describe("loadTemplate", () => {
    it("should cache resolved templates per id", async () => {
      writeSource(validManifest(), "cached")
      const first = await loadTemplate("cached")
      const second = await loadTemplate("cached")
      expect(first.template.id).toBe("cached")
      expect(second).toBe(first)
    })

    it("should re-resolve after dispose", async () => {
      writeSource(validManifest(), "disposed")
      const { resolveTemplateSource } = await import("@/core/resolver")
      await loadTemplate("disposed")
      disposeTemplates()
      await loadTemplate("disposed")
      expect(resolveTemplateSource).toHaveBeenCalledTimes(2)
    })
  })
})
