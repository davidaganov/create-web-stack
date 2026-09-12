import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { generateProject } from "@/core/generator"
import { disposeTemplates } from "@/core/manifest"
import type { TemplateManifest } from "@/types"

let tmpDir: string
let sourcePath: string

const write = (rel: string, content: string): void => {
  const file = path.join(sourcePath, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

const manifest: TemplateManifest = {
  label: "Generator Fixture",
  features: [
    { value: "pinia", label: "Pinia", default: true },
    { value: "tests", label: "Tests" }
  ],
  demoPagesFeature: "demo-pages",
  featureOrder: [{ after: ["pinia"], before: ["tests"] }]
}

describe("core/generator", () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stack-generator-"))
    // the resolver picks up a sibling of stackRoot, so place the fake template there
    fs.mkdirSync(path.join(tmpDir, "stack"), { recursive: true })
    sourcePath = path.join(tmpDir, "vue-fake-template")

    write("stack.json", JSON.stringify(manifest))
    write("template-empty/package.json", JSON.stringify({ name: "template", version: "1.0.0" }))
    write("template-empty/src/main.ts", "// @webstack:import\n// @webstack:use\n")
    write(
      "features/demo-pages/patch.json",
      JSON.stringify({
        overwrite: ["src/main.ts"],
        packageJson: { dependencies: ["vue-router"] }
      })
    )
    write("features/demo-pages/src/main.ts", "// demo\n// @webstack:use\n")
    write(
      "features/pinia/patch.json",
      JSON.stringify({
        patches: [
          {
            file: "src/main.ts",
            action: "insert-before-marker",
            marker: "// @webstack:use",
            lines: ["app.use(pinia)"]
          }
        ],
        packageJson: { dependencies: ["pinia"] }
      })
    )
  })

  afterEach(() => {
    disposeTemplates()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it("should generate a full project from a template source", async () => {
    const result = await generateProject({
      stackRoot: path.join(tmpDir, "stack"),
      templateName: "vue-fake-template",
      projectName: "my-project",
      targetDir: path.join(tmpDir, "out", "full"),
      buildMode: "recommended",
      optionalFeatures: ["tests", "pinia"],
      quiet: true
    })

    expect(result.selectedFeatures).toEqual(["pinia", "tests", "demo-pages"])

    const target = path.join(tmpDir, "out", "full")
    const main = fs.readFileSync(path.join(target, "src/main.ts"), "utf-8")
    expect(main).toContain("// demo")
    expect(main).toContain("app.use(pinia)")
    expect(main).not.toContain("@webstack")

    const pkg = JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf-8"))
    expect(pkg.name).toBe("my-project")
    expect(pkg.version).toBe("0.0.1")
    expect(pkg.dependencies).toMatchObject({ "vue-router": "latest", pinia: "latest" })
  })

  it("should copy only the empty baseline in empty mode", async () => {
    await generateProject({
      stackRoot: path.join(tmpDir, "stack"),
      templateName: "vue-fake-template",
      projectName: "bare",
      targetDir: path.join(tmpDir, "out", "empty"),
      buildMode: "empty",
      quiet: true
    })

    const target = path.join(tmpDir, "out", "empty")
    const main = fs.readFileSync(path.join(target, "src/main.ts"), "utf-8")
    expect(main).toContain("@webstack:use")
  })

  it("should pick architecture-specific empty baseline", async () => {
    write("template-empty-base/shared.ts", "export const shared = true\n")
    write("template-empty-flat/nuxt.config.ts", "export default {}\n")
    write("template-empty-layered/layers/base/app/tsconfig.json", "{}\n")

    write(
      "stack.json",
      JSON.stringify({
        ...manifest,
        contentRoot: "app",
        contentRoots: ["app", "layers"],
        architectures: [
          { value: "flat", label: "Flat", contentRoots: ["app"] },
          { value: "layered", label: "Layered", contentRoots: ["app", "layers"] }
        ],
        demoPagesFeature: { flat: "demo-pages", layered: "demo-pages" }
      })
    )
    disposeTemplates()

    const targetDir = path.join(tmpDir, "out", "layered")
    await generateProject({
      stackRoot: path.join(tmpDir, "stack"),
      templateName: "vue-fake-template",
      projectName: "layered",
      targetDir,
      buildMode: "empty",
      architecture: "layered",
      quiet: true
    })

    expect(fs.existsSync(path.join(targetDir, "layers/base/app/tsconfig.json"))).toBe(true)
    expect(fs.existsSync(path.join(targetDir, "shared.ts"))).toBe(true)
    expect(fs.existsSync(path.join(targetDir, "nuxt.config.ts"))).toBe(false)
  })
})
