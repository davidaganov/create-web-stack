import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  applyFeatures,
  cleanupMarkers,
  clearFeaturePatchCache,
  resolveFeatures,
  shouldCopyFeaturePath
} from "@/core/feature-engine"
import { resolveArchitecture } from "@/core/features"
import { readTemplateManifest } from "@/core/manifest"
import type { Template } from "@/types"

let tmpDir: string

const write = (rel: string, content: string): void => {
  const file = path.join(tmpDir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

const read = (rel: string): string => fs.readFileSync(path.join(tmpDir, rel), "utf-8")

const syntheticManifest = (): object => ({
  label: "Synthetic",
  features: [
    { value: "tailwind", label: "Tailwind", default: true },
    { value: "pinia", label: "Pinia" }
  ],
  demoPagesFeature: "demo-pages"
})

/**
 * Fake template source:
 *   template-empty/           — src/main.ts with markers
 *   features/demo-pages/      — baseline with overwrite + patches
 *   features/tailwind/        — overwrite + marker patch + requires
 *   features/pinia/           — marker patch + packageJson
 */
const writeSyntheticSource = (): string => {
  write("source/stack.json", JSON.stringify(syntheticManifest()))
  write("source/template-empty/src/main.ts", "// @webstack:import\n// @webstack:use\n")
  write(
    "source/features/demo-pages/patch.json",
    JSON.stringify({
      copy: ["src/router.ts"],
      overwrite: ["src/main.ts"],
      packageJson: { dependencies: ["vue-router"] }
    })
  )
  write("source/features/demo-pages/src/router.ts", "export const router = {}\n")
  write("source/features/demo-pages/src/main.ts", "// base main\n// @webstack:use\n")
  write(
    "source/features/tailwind/patch.json",
    JSON.stringify({
      requires: ["demo-pages"],
      overwrite: ["src/main.ts"],
      patches: [
        {
          file: "src/main.ts",
          action: "insert-before-marker",
          marker: "// @webstack:use",
          lines: ['import "tailwind"']
        }
      ],
      packageJson: { devDependencies: ["tailwindcss"] }
    })
  )
  write("source/features/tailwind/src/main.ts", "// tailwind main\n// @webstack:use\n")
  write(
    "source/features/pinia/patch.json",
    JSON.stringify({
      patches: [
        {
          file: "src/main.ts",
          action: "insert-before-marker",
          marker: "// @webstack:use",
          lines: ["app.use(pinia)"]
        }
      ],
      packageJson: { dependencies: ["pinia"], scripts: { test: "vitest" } }
    })
  )
  return path.join(tmpDir, "source")
}

const syntheticTemplate = (): Template => readTemplateManifest(writeSyntheticSource(), "synthetic")

const applyAll = (selected: string[], template = syntheticTemplate()): string[] =>
  applyFeatures(
    selected,
    template,
    path.join(tmpDir, "source", "features"),
    path.join(tmpDir, "target"),
    resolveArchitecture(template)
  )

describe("core/feature-engine", () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stack-engine-"))
    clearFeaturePatchCache()
    writeSyntheticSource()
    // simulate the project baseline that template-empty would have provided
    write("target/src/main.ts", "// empty\n// @webstack:use\n")
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe("resolveFeatures", () => {
    it("should resolve requires in topological order", () => {
      const order = resolveFeatures(["tailwind", "pinia"], path.join(tmpDir, "source", "features"))
      expect(order).toEqual(["demo-pages", "tailwind", "pinia"])
    })

    it("should throw on circular dependencies", () => {
      write("source2/features/a/patch.json", JSON.stringify({ requires: ["b"] }))
      write("source2/features/b/patch.json", JSON.stringify({ requires: ["a"] }))
      expect(() => resolveFeatures(["a"], path.join(tmpDir, "source2", "features"))).toThrow(
        /Circular dependency/
      )
    })
  })

  describe("shouldCopyFeaturePath", () => {
    const nuxtLike = (
      overrides: Partial<Template>
    ): { template: Template; arch: ReturnType<typeof resolveArchitecture> } => {
      const template: Template = {
        id: "nuxt-like",
        label: "Nuxt",
        contentRoot: "app",
        contentRoots: ["app", "layers"],
        marker: "@webstack",
        features: [],
        ...overrides
      }
      return { template, arch: resolveArchitecture(template, "flat") }
    }

    it("should skip layer paths when the architecture excludes them", () => {
      const { template, arch } = nuxtLike({
        architectures: [
          { value: "flat", label: "Flat", contentRoots: ["app"] },
          { value: "layered", label: "Layered", contentRoots: ["app", "layers"] }
        ]
      })
      expect(shouldCopyFeaturePath("layers/base/app/pages/index.vue", template, arch)).toBe(false)
      expect(shouldCopyFeaturePath("app/pages/index.vue", template, arch)).toBe(true)
    })

    it("should restrict contentRoot paths by allowlist when present", () => {
      const { template } = nuxtLike({
        architectures: [
          {
            value: "layered",
            label: "Layered",
            contentRoots: ["app", "layers"],
            contentRootAllowlist: ["app/composables/"]
          }
        ]
      })
      const arch = resolveArchitecture(template, "layered")
      expect(shouldCopyFeaturePath("app/composables/useX.ts", template, arch)).toBe(true)
      expect(shouldCopyFeaturePath("app/components/Home.vue", template, arch)).toBe(false)
      expect(shouldCopyFeaturePath("layers/ui/app/Home.vue", template, arch)).toBe(true)
    })

    it("should copy everything outside content roots", () => {
      const { template, arch } = nuxtLike({})
      expect(shouldCopyFeaturePath("nuxt.config.ts", template, arch)).toBe(true)
    })
  })

  describe("applyFeatures", () => {
    it("should run copy → overwrite → patch pipeline in order", () => {
      write("target/package.json", JSON.stringify({ dependencies: {}, devDependencies: {} }))
      const features = applyAll(["tailwind", "pinia"])

      expect(features).toEqual(["demo-pages", "tailwind", "pinia"])
      // overwrite phase: tailwind wins over demo-pages regardless of patch phase
      expect(read("target/src/main.ts")).toContain("// tailwind main")
      // marker patches applied afterwards
      expect(read("target/src/main.ts")).toContain('import "tailwind"')
      expect(read("target/src/main.ts")).toContain("app.use(pinia)")
      // markers cleaned up
      expect(read("target/src/main.ts")).not.toContain("@webstack")
      // copy phase
      expect(read("target/src/router.ts")).toContain("export const router")
      // package.json merge
      const pkg = JSON.parse(read("target/package.json"))
      expect(pkg.dependencies).toMatchObject({ "vue-router": "latest", pinia: "latest" })
      expect(pkg.devDependencies).toMatchObject({ tailwindcss: "latest" })
      expect(pkg.scripts.test).toBe("vitest")
    })

    it("should keep baseline content without the overriding feature", () => {
      applyAll(["demo-pages", "pinia"])
      expect(read("target/src/main.ts")).toContain("// base main")
      expect(read("target/src/main.ts")).toContain("app.use(pinia)")
    })

    it("should never create new files via overwrite", () => {
      fs.rmSync(path.join(tmpDir, "target", "src", "main.ts"))
      applyAll(["tailwind", "pinia"])
      expect(fs.existsSync(path.join(tmpDir, "target", "src", "main.ts"))).toBe(false)
    })

    it("should support contentRoot copying", () => {
      write(
        "source3/stack.json",
        JSON.stringify({
          label: "Roots",
          features: [{ value: "tests", label: "Tests" }],
          contentRoot: "src"
        })
      )
      write("source3/features/tests/patch.json", JSON.stringify({ copyContentRoot: true }))
      write("source3/features/tests/src/__tests__/a.spec.ts", 'it("a")\n')

      const template = readTemplateManifest(path.join(tmpDir, "source3"), "roots")
      applyFeatures(
        ["tests"],
        template,
        path.join(tmpDir, "source3", "features"),
        path.join(tmpDir, "target3"),
        resolveArchitecture(template)
      )
      expect(read("target3/src/__tests__/a.spec.ts")).toContain('it("a")')
    })
  })

  describe("cleanupMarkers", () => {
    it("should remove all marker comment styles and normalize blank lines", () => {
      write(
        "target/x.vue",
        "/* @webstack:c */ // @webstack:l <!-- @webstack:h -->\nKeep\n\n\n\nEnd"
      )
      cleanupMarkers(path.join(tmpDir, "target"), "@webstack")
      const content = read("target/x.vue")
      expect(content).not.toContain("@webstack")
      expect(content).toBe(" \nKeep\n\nEnd\n")
    })
  })
})
