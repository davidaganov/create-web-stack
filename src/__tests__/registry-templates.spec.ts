import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTemplate } from "@/core/manifest"
import { listTemplateIds } from "@/config/registry"
import type { FeaturePatch } from "@/types"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STACK_ROOT = path.resolve(__dirname, "../..")

const ACTIONS = ["replace-marker", "insert-before-marker", "insert-after-marker"]

const templateSourcePath = (templateId: string): string | null => {
  const sibling = path.join(STACK_ROOT, "..", templateId)
  return fs.existsSync(sibling) ? sibling : null
}

const collectFiles = (dir: string): string[] => {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(full))
    else out.push(entry.name)
  }
  return out
}

const readPatch = (featureDir: string): FeaturePatch => {
  const patchPath = path.join(featureDir, "patch.json")
  return fs.existsSync(patchPath) ? JSON.parse(fs.readFileSync(patchPath, "utf-8")) : {}
}

describe("registry templates", () => {
  for (const templateId of listTemplateIds()) {
    const sourcePath = templateSourcePath(templateId)

    describe.skipIf(sourcePath === null)(templateId, () => {
      it("should have a valid stack.json manifest", async () => {
        const { template } = await loadTemplate(templateId, { stackRoot: STACK_ROOT })
        expect(template.label).toBeTruthy()
        expect(template.features.length).toBeGreaterThan(0)
      })

      it("should declare an empty baseline", async () => {
        const { template } = await loadTemplate(templateId, { stackRoot: STACK_ROOT })
        const architectures = template.architectures?.map((a) => a.value) ?? [null]
        for (const arch of architectures) {
          const specific = arch
            ? path.join(sourcePath!, `template-empty-${arch}`)
            : path.join(sourcePath!, "template-empty")
          expect(fs.existsSync(specific)).toBe(true)
        }
      })

      it("should have a source directory for every declared feature", async () => {
        const { template } = await loadTemplate(templateId, { stackRoot: STACK_ROOT })
        const featuresDir = path.join(sourcePath!, "features")

        const declared = new Set(template.features.map((f) => f.value))
        const demoPages = template.demoPagesFeature
        if (typeof demoPages === "string") declared.add(demoPages)
        if (demoPages && typeof demoPages === "object") {
          for (const id of Object.values(demoPages)) declared.add(id)
        }

        for (const featureId of declared) {
          expect(fs.existsSync(path.join(featuresDir, featureId)), featureId).toBe(true)
        }
      })

      it("should have consistent feature patches", async () => {
        const { template } = await loadTemplate(templateId, { stackRoot: STACK_ROOT })
        const featuresDir = path.join(sourcePath!, "features")
        const featureIds = fs
          .readdirSync(featuresDir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name)

        const demoPages = template.demoPagesFeature
        const demoPagesIds =
          typeof demoPages === "string" ? [demoPages] : demoPages ? Object.values(demoPages) : []
        // `requires` may reference aliases (e.g. "demo-pages"), not only real dirs
        const requireable = new Set([
          ...featureIds,
          ...demoPagesIds,
          "demo-pages",
          ...Object.keys(template.aliases ?? {})
        ])

        for (const featureId of featureIds) {
          const featureDir = path.join(featuresDir, featureId)
          const patch = readPatch(featureDir)

          for (const dep of patch.requires ?? []) {
            expect(requireable, `${featureId} requires missing feature "${dep}"`).toContain(dep)
          }

          for (const rel of [...(patch.copy ?? []), ...(patch.overwrite ?? [])]) {
            expect(
              fs.existsSync(path.join(featureDir, rel)),
              `${featureId} lists missing path "${rel}"`
            ).toBe(true)
          }

          for (const op of patch.patches ?? []) {
            expect(ACTIONS, `${featureId}: unknown action "${op.action}"`).toContain(op.action)
            expect(op.marker, `${featureId}: patch without marker`).toBeTruthy()
          }
        }

        // every selectable feature must be wired into the build
        for (const feature of template.features) {
          expect(
            featureIds,
            `manifest feature "${feature.value}" has no features/ directory`
          ).toContain(feature.value)
        }
      })

      it("should keep non-empty feature directories", async () => {
        const featuresDir = path.join(sourcePath!, "features")
        for (const featureId of fs.readdirSync(featuresDir)) {
          const featureDir = path.join(featuresDir, featureId)
          if (!fs.statSync(featureDir).isDirectory()) continue
          const files = collectFiles(featureDir)
          expect(files, `${featureId} must contain patch.json or feature files`).not.toHaveLength(0)
        }
      })
    })
  }
})
