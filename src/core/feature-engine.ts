import fs from "node:fs"
import path from "node:path"
import { orderFeatures } from "@/core/features"
import { copyDirSync } from "@/utils/file"
import type {
  FeatureAliases,
  FeaturePatch,
  PatchOperation,
  ResolvedArchitecture,
  Template
} from "@/types"

export interface FeatureContext {
  featuresDir: string
  targetDir: string
  template: Template
  arch: ResolvedArchitecture
  aliases: FeatureAliases
}

const resolveFeatureName = (feature: string, aliases: FeatureAliases): string =>
  aliases[feature] ?? feature

const patchCache = new Map<string, FeaturePatch>()

const readFeaturePatch = (featuresDir: string, feature: string): FeaturePatch => {
  const patchPath = path.join(featuresDir, feature, "patch.json")
  const cached = patchCache.get(patchPath)
  if (cached) return cached

  if (!fs.existsSync(patchPath)) {
    const empty: FeaturePatch = {}
    patchCache.set(patchPath, empty)
    return empty
  }

  const patch: FeaturePatch = JSON.parse(fs.readFileSync(patchPath, "utf-8"))
  patchCache.set(patchPath, patch)
  return patch
}

export const clearFeaturePatchCache = (): void => {
  patchCache.clear()
}

export const resolveFeatures = (
  selectedFeatures: string[],
  featuresDir: string,
  aliases: FeatureAliases = {}
): string[] => {
  const order: string[] = []
  const visited = new Set<string>()
  const temp = new Set<string>()

  const visit = (feature: string) => {
    const resolved = resolveFeatureName(feature, aliases)
    if (temp.has(resolved)) throw new Error(`Circular dependency in features: ${resolved}`)
    if (visited.has(resolved)) return

    temp.add(resolved)
    const patch = readFeaturePatch(featuresDir, resolved)
    for (const dep of patch.requires || []) {
      visit(dep)
    }

    temp.delete(resolved)
    visited.add(resolved)
    order.push(resolved)
  }

  for (const f of selectedFeatures) {
    visit(f)
  }

  return order
}

const matchesPath = (p: string, prefix: string): boolean => {
  const normalized = prefix.replace(/\/$/, "")
  return p === normalized || p.startsWith(`${normalized}/`)
}

/**
 * Whether a project-relative path is part of the given architecture:
 * paths inside a content root not included in the architecture are skipped,
 * and paths under the main content root may be restricted by an allowlist.
 */
export const shouldCopyFeaturePath = (
  relativePath: string,
  template: Template,
  arch: ResolvedArchitecture
): boolean => {
  const p = relativePath.replace(/\\/g, "/")

  for (const root of template.contentRoots) {
    if (p === root || p.startsWith(`${root}/`)) {
      if (!arch.contentRoots.includes(root)) return false
      if (root === template.contentRoot && arch.contentRootAllowlist) {
        return arch.contentRootAllowlist.some((prefix) => matchesPath(p, prefix))
      }
      return true
    }
  }

  return true
}

const copyPath = (src: string, dest: string): void => {
  if (!fs.existsSync(src)) return
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const stat = fs.statSync(src)
  if (stat.isDirectory()) {
    copyDirSync(src, dest)
  } else {
    fs.copyFileSync(src, dest)
  }
}

const copyContentRoots = (featurePath: string, ctx: FeatureContext): void => {
  for (const root of ctx.arch.contentRoots) {
    const src = path.join(featurePath, root)
    if (!fs.existsSync(src)) continue

    const restricted = root === ctx.template.contentRoot && ctx.arch.contentRootAllowlist

    if (!restricted) {
      copyDirSync(src, path.join(ctx.targetDir, root))
      continue
    }

    for (const entry of fs.readdirSync(src)) {
      if (!shouldCopyFeaturePath(`${root}/${entry}`, ctx.template, ctx.arch)) continue
      copyPath(path.join(src, entry), path.join(ctx.targetDir, root, entry))
    }
  }
}

const copyListedPaths = (featurePath: string, paths: string[], ctx: FeatureContext): void => {
  for (const rel of paths) {
    if (!shouldCopyFeaturePath(rel, ctx.template, ctx.arch)) continue
    copyPath(path.join(featurePath, rel), path.join(ctx.targetDir, rel))
  }
}

export const copyFeatureFiles = (feature: string, ctx: FeatureContext): void => {
  const featurePath = path.join(ctx.featuresDir, feature)
  const patch = readFeaturePatch(ctx.featuresDir, feature)

  if (patch.copyContentRoot === true) {
    copyContentRoots(featurePath, ctx)
  }

  copyListedPaths(featurePath, patch.copy || [], ctx)
}

/**
 * The overwrite phase replaces files that already exist in the generated
 * project (from `template-empty` or other features). It never creates new
 * files — a feature that owns a file conditionally produced by another
 * feature is not applied when that feature is absent.
 */
const overwriteFeatureFiles = (feature: string, ctx: FeatureContext): void => {
  const featurePath = path.join(ctx.featuresDir, feature)
  const patch = readFeaturePatch(ctx.featuresDir, feature)

  for (const rel of patch.overwrite || []) {
    if (!shouldCopyFeaturePath(rel, ctx.template, ctx.arch)) continue
    const dest = path.join(ctx.targetDir, rel)
    if (!fs.existsSync(dest)) continue
    copyPath(path.join(featurePath, rel), dest)
  }
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const buildMarkerRegex = (marker: string): RegExp => {
  const normalized = marker.replace(/\r\n/g, "\n")

  if (normalized.includes("-->")) {
    const commentEnd = normalized.indexOf("-->") + 3
    const comment = normalized.slice(0, commentEnd)
    const trailing = normalized.slice(commentEnd)
    const commentPattern = escapeRegex(comment)
    if (!trailing.trim()) {
      return new RegExp(commentPattern, "g")
    }
    const trailingPattern = escapeRegex(trailing.trim()).replace(/\s+/g, "\\s+")
    return new RegExp(`${commentPattern}\\s*${trailingPattern}`, "g")
  }

  return new RegExp(escapeRegex(normalized).replace(/\\n/g, "\\n\\s*"), "g")
}

const markerMatches = (content: string, marker: string): boolean =>
  buildMarkerRegex(marker).test(content)

const applyMarkerPatch = (content: string, patch: PatchOperation): string => {
  const regex = buildMarkerRegex(patch.marker)
  const replacement = patch.content || (patch.lines ? patch.lines.join("\n") : "")

  if (patch.action === "replace-marker") {
    return content.replace(regex, replacement)
  }
  if (patch.action === "insert-before-marker") {
    return content.replace(regex, (match) => `${replacement}\n${match}`)
  }
  return content.replace(regex, (match) => `${match}\n${replacement}`)
}

export const applyFeaturePatches = (feature: string, ctx: FeatureContext): void => {
  const patch = readFeaturePatch(ctx.featuresDir, feature)

  for (const file of patch.remove || []) {
    const filePath = path.join(ctx.targetDir, file)
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { recursive: true, force: true })
    }
  }

  for (const op of patch.patches || []) {
    const filePath = path.join(ctx.targetDir, op.file)
    const expected = shouldCopyFeaturePath(op.file, ctx.template, ctx.arch)

    if (!fs.existsSync(filePath)) {
      if (!op.optional && expected) {
        console.warn(`  Skip patch: ${op.file} not found`)
      }
      continue
    }

    let content = fs.readFileSync(filePath, "utf-8")
    content = content.replace(/\r\n/g, "\n")

    if (!markerMatches(content, op.marker)) {
      if (!op.optional && expected) {
        console.warn(`  Marker not found in ${op.file}: "${op.marker}"`)
      }
      continue
    }

    content = applyMarkerPatch(content, op)
    fs.writeFileSync(filePath, content, "utf-8")
  }
}

export const applyPackageJsonChanges = (
  features: string[],
  featuresDir: string,
  targetDir: string
): void => {
  const pkgPath = path.join(targetDir, "package.json")
  if (!fs.existsSync(pkgPath)) return
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"))

  for (const feature of features) {
    const patch = readFeaturePatch(featuresDir, feature)
    const pj = patch.packageJson || {}

    for (const dep of pj.dependencies || []) {
      if (!pkg.dependencies) pkg.dependencies = {}
      if (!pkg.dependencies[dep]) pkg.dependencies[dep] = "latest"
    }

    for (const dep of pj.devDependencies || []) {
      if (!pkg.devDependencies) pkg.devDependencies = {}
      if (!pkg.devDependencies[dep]) pkg.devDependencies[dep] = "latest"
    }

    for (const [name, script] of Object.entries(pj.scripts || {})) {
      if (!pkg.scripts) pkg.scripts = {}
      if (!pkg.scripts[name]) pkg.scripts[name] = script
    }
  }

  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf-8")
}

export const cleanupMarkers = (targetDir: string, marker = "@webstack"): void => {
  const token = escapeRegex(marker)
  const markerRegex = new RegExp(`//\\s*${token}:[^\\n]*`, "g")
  const htmlMarkerRegex = new RegExp(`<!--\\s*${token}:[^\\n]*-->`, "g")
  const cssMarkerRegex = new RegExp(`/\\*\\s*${token}:[^*]*\\*/`, "g")

  const processFile = (filePath: string) => {
    if (!fs.existsSync(filePath)) return
    const stat = fs.statSync(filePath)

    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(filePath)) {
        processFile(path.join(filePath, entry))
      }
      return
    }

    const ext = path.extname(filePath)
    if (![".ts", ".js", ".vue", ".json", ".html", ".css", ".astro"].includes(ext)) return

    let content = fs.readFileSync(filePath, "utf-8")
    content = content.replace(/\r\n/g, "\n")
    content = content.replace(markerRegex, "")
    content = content.replace(htmlMarkerRegex, "")
    content = content.replace(cssMarkerRegex, "")
    content = content.replace(/\n{3,}/g, "\n\n")
    content = content.trimEnd() + "\n"

    fs.writeFileSync(filePath, content, "utf-8")
  }

  processFile(targetDir)
}

/**
 * Full feature pipeline:
 *   copy (per feature, in order) → overwrite (per feature, in order) →
 *   patches (per feature, in order) → package.json → marker cleanup.
 *
 * The `overwrite` phase runs after every feature has copied its content, so an
 * overriding feature always wins regardless of feature order — the same
 * semantics the old inline `replace-entire` patches had, but with real files.
 */
export const applyFeatures = (
  selectedFeatures: string[],
  template: Template,
  featuresDir: string,
  targetDir: string,
  arch: ResolvedArchitecture,
  aliases: FeatureAliases = {}
): string[] => {
  clearFeaturePatchCache()

  const ctx: FeatureContext = { featuresDir, targetDir, template, arch, aliases }
  const features = orderFeatures(template, resolveFeatures(selectedFeatures, featuresDir, aliases))

  for (const feature of features) {
    copyFeatureFiles(feature, ctx)
  }
  for (const feature of features) {
    overwriteFeatureFiles(feature, ctx)
  }
  for (const feature of features) {
    applyFeaturePatches(feature, ctx)
  }

  applyPackageJsonChanges(features, featuresDir, targetDir)
  cleanupMarkers(targetDir, template.marker)

  return features
}
