#!/usr/bin/env node
/**
 * Batch-generate template variants under `.stack-gen/` for local DX.
 *
 * Variants are derived from each template's `stack.json` manifest, so new
 * templates and features need no changes here.
 */
import { execSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildVariantsForTemplate } from "../src/config/fixtures.ts"
import { listTemplateIds, REGISTRY } from "../src/config/registry.ts"
import { generateProject } from "../src/core/generator.ts"
import { disposeTemplates, loadTemplate } from "../src/core/manifest.ts"
import { linkNodeModules } from "./lib/link-node-modules.mjs"
import { mergePackageJsonFiles } from "./lib/merge-package-json.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STACK_ROOT = path.resolve(__dirname, "..")
const OUT_ROOT = path.join(STACK_ROOT, ".stack-gen")

const parseArgs = (argv) => {
  const flags = new Set()
  const opts = {}
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue
    const [key, value] = arg.slice(2).split("=")
    if (value === undefined) flags.add(key)
    else opts[key] = value
  }
  return { flags, opts }
}

const printStackHelp = () => {
  console.log(`
  @davidaganov/stack
  ==================

  USAGE
    npx @davidaganov/stack       # CLI (remote)
    stack                        # CLI (local link)

  GENERATION (.stack-gen/)
    npm run gen:all              # all registry templates × all variants
    npm run gen -- --template <id>
    --install                    # wipe that template's _deps/, merge pkg, npm install once
    --help                       # variant flags & paths for this preset

    npm run gen:all -- --install
    npm run gen -- --template astro-clean-template --full --empty
    npm run gen -- --template vue-pwa-template --config-i18n --install

  MAINTENANCE
    src/config/registry.json     # template registry (id, label, repoUrl)
    <template repo>/stack.json   # template manifest (features, architectures, …)
    GUIDLINE.md                  # maintenance guide
`)
}

const printHelpTemplate = (templateId, template) => {
  const entry = REGISTRY[templateId]
  const mods = template.features.map((f) => `  • ${f.value} — ${f.label}`).join("\n")
  const variants = buildVariantsForTemplate(template)

  const variantLines = variants
    .map(
      (v) =>
        `  --${v.id}\n      folder: ${v.id}/ — ${v.buildMode} (${v.optionalFeatures.join(", ") || "no optional features"})`
    )
    .join("\n")

  console.log(`
npm run gen -- --template ${templateId} — fixtures for ${templateId}

Title: ${entry?.label ?? template.label}

Optional modules (for prompts / full preset):
${mods}

Output:
  ${OUT_ROOT}/${templateId}/<variant>/

Shared deps for THIS template only:
  ${OUT_ROOT}/${templateId}/_deps/

Flags:
  --install              Recreate ${templateId}/_deps and npm install (other templates under .stack-gen/ unchanged).

Variants (default: generate all listed below):
${variantLines}

Examples:
  npm run gen -- --template ${templateId}
  npm run gen -- --template ${templateId} --full --empty
  npm run gen -- --template ${templateId} --install
`)
}

const printHelpBrief = () => {
  printStackHelp()
  console.log(`
Fixture generator — writes under ${OUT_ROOT}/

  npm run gen:all [-- VARIANT FLAGS…]
  npm run gen -- --template <template-id> [-- VARIANT FLAGS…]

Other:
  npm run gen -- --list    template ids

Always pass script-only flags after double hyphen, e.g.:
  npm run gen:all -- --install
`)
}

const wipeVariantDirs = (templateRoot, variantIds, reinstallDeps) => {
  const depsDir = path.join(templateRoot, "_deps")
  if (reinstallDeps && fs.existsSync(depsDir)) {
    fs.rmSync(depsDir, { recursive: true, force: true })
  }

  for (const id of variantIds) {
    const p = path.join(templateRoot, id)
    if (fs.existsSync(p)) {
      fs.rmSync(p, { recursive: true, force: true })
    }
  }
}

const ensureSharedDeps = (templateRoot, variantDirs, reinstallDeps) => {
  const depsDir = path.join(templateRoot, "_deps")
  const pkgPaths = variantDirs
    .map((d) => path.join(d, "package.json"))
    .filter((p) => fs.existsSync(p))

  if (pkgPaths.length === 0) return

  const merged = mergePackageJsonFiles(pkgPaths)
  fs.mkdirSync(depsDir, { recursive: true })
  fs.writeFileSync(
    path.join(depsDir, "package.json"),
    JSON.stringify(merged, null, 2) + "\n",
    "utf-8"
  )

  const nm = path.join(depsDir, "node_modules")
  if (reinstallDeps || !fs.existsSync(nm)) {
    console.log(`npm install (shared) → ${depsDir}`)
    execSync("npm install", { cwd: depsDir, stdio: "inherit", shell: true })
  }

  for (const dir of variantDirs) {
    linkNodeModules(dir, depsDir)
  }
}

const runTemplateBatch = async ({ templateId, variants, installShared }) => {
  const templateRoot = path.join(OUT_ROOT, templateId)
  const variantIds = variants.map((v) => v.id)

  wipeVariantDirs(templateRoot, variantIds, installShared)

  await loadTemplate(templateId, { stackRoot: STACK_ROOT })
  const variantDirs = []

  for (const v of variants) {
    const targetDir = path.join(templateRoot, v.id)
    console.log(`generate ${templateId}/${v.id} (${v.buildMode})`)

    await generateProject({
      stackRoot: STACK_ROOT,
      templateName: templateId,
      projectName: `${templateId}-${v.id}`,
      targetDir,
      buildMode: v.buildMode,
      architecture: v.architecture,
      optionalFeatures: v.optionalFeatures,
      install: false,
      quiet: true
    })

    variantDirs.push(targetDir)
  }

  ensureSharedDeps(templateRoot, variantDirs, installShared)
}

const main = async () => {
  const { flags, opts } = parseArgs(process.argv.slice(2))

  if (flags.has("stack-help")) {
    printStackHelp()
    process.exit(0)
  }

  if (flags.has("help") || flags.has("h")) {
    const tid = opts.template ?? opts.t
    if (tid) {
      if (!REGISTRY[tid]) {
        console.error(`Unknown template: ${tid}`)
        process.exit(1)
      }
      const { template } = await loadTemplate(tid, { stackRoot: STACK_ROOT })
      printHelpTemplate(tid, template)
      process.exit(0)
    }
    printHelpBrief()
    process.exit(0)
  }

  if (flags.has("list")) {
    console.log("Templates:", listTemplateIds().join(", "))
    for (const templateId of listTemplateIds()) {
      const { template } = await loadTemplate(templateId, { stackRoot: STACK_ROOT })
      console.log(
        `${templateId}: ${buildVariantsForTemplate(template)
          .map((v) => v.id)
          .join(", ")}`
      )
    }
    process.exit(0)
  }

  const installShared = flags.has("install")
  const templateId = opts.template ?? opts.t

  let templates = []
  if (flags.has("all")) {
    templates = listTemplateIds()
  } else if (templateId) {
    if (!REGISTRY[templateId]) {
      console.error(`Unknown template: ${templateId}`)
      process.exit(1)
    }
    templates = [templateId]
  } else {
    printHelpBrief()
    process.exit(2)
  }

  fs.mkdirSync(OUT_ROOT, { recursive: true })

  try {
    for (const id of templates) {
      const { template } = await loadTemplate(id, { stackRoot: STACK_ROOT })
      const requested = buildVariantsForTemplate(template).filter((v) => flags.has(v.id))
      const variants =
        flags.size === 0 || [...flags].every((f) => ["all", "install"].includes(f))
          ? buildVariantsForTemplate(template)
          : requested

      if (variants.length === 0) {
        console.warn(`No variants match flags for ${id}; skipping.`)
        continue
      }

      await runTemplateBatch({ templateId: id, variants, installShared })
    }
  } finally {
    disposeTemplates()
  }

  console.log(`\nDone. Output: ${OUT_ROOT}`)
}

main().catch((err) => {
  console.error(err)
  disposeTemplates()
  process.exit(1)
})
