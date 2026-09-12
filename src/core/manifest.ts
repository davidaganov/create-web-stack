import fs from "node:fs"
import path from "node:path"
import { resolveTemplateSource } from "@/core/resolver"
import type { AutoFeatureRule, Feature, Template, TemplateManifest } from "@/types"

export const MANIFEST_FILE = "stack.json"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const validateFeatures = (features: unknown, errors: string[]): void => {
  if (!Array.isArray(features) || features.length === 0) {
    errors.push('"features" must be a non-empty array')
    return
  }
  const seen = new Set<string>()
  for (const feature of features) {
    if (!isRecord(feature) || typeof feature.value !== "string" || !feature.value) {
      errors.push(`invalid feature entry: ${JSON.stringify(feature)}`)
      continue
    }
    if (typeof feature.label !== "string" || !feature.label) {
      errors.push(`feature "${feature.value}" is missing a label`)
    }
    if (seen.has(feature.value)) errors.push(`duplicate feature: ${feature.value}`)
    seen.add(feature.value)
  }
}

const validateDemoPagesFeature = (demoPages: unknown, errors: string[]): void => {
  if (demoPages === undefined) return
  if (typeof demoPages === "string") {
    if (!demoPages) errors.push('"demoPagesFeature" must not be empty')
    return
  }
  if (!isRecord(demoPages)) {
    errors.push('"demoPagesFeature" must be a string or an object keyed by architecture')
    return
  }
  for (const [arch, id] of Object.entries(demoPages)) {
    if (typeof id !== "string" || !id) {
      errors.push(`"demoPagesFeature.${arch}" must be a non-empty string`)
    }
  }
}

const validateArchitectures = (architectures: unknown, errors: string[]): void => {
  if (architectures === undefined) return
  if (!Array.isArray(architectures) || architectures.length === 0) {
    errors.push('"architectures" must be a non-empty array when present')
    return
  }
  const seen = new Set<string>()
  for (const arch of architectures) {
    if (!isRecord(arch) || typeof arch.value !== "string" || !arch.value) {
      errors.push(`invalid architecture entry: ${JSON.stringify(arch)}`)
      continue
    }
    if (typeof arch.label !== "string" || !arch.label) {
      errors.push(`architecture "${arch.value}" is missing a label`)
    }
    if (seen.has(arch.value)) errors.push(`duplicate architecture: ${arch.value}`)
    seen.add(arch.value)
  }
}

const validateFeatureReferences = (
  template: TemplateManifest,
  featureIds: Set<string>,
  errors: string[]
): void => {
  const known = (id: string): boolean => featureIds.has(id)

  for (const rule of template.featureOrder ?? []) {
    for (const id of [...rule.after, ...rule.before]) {
      if (!known(id)) errors.push(`featureOrder references unknown feature: "${id}"`)
    }
  }

  for (const rule of (template.autoFeatures ?? []) as AutoFeatureRule[]) {
    if (!known(rule.feature)) {
      errors.push(`autoFeatures references unknown feature: "${rule.feature}"`)
    }
    for (const id of rule.when.allOf ?? []) {
      if (!known(id)) errors.push(`autoFeatures condition references unknown feature: "${id}"`)
    }
  }

  for (const [from, to] of Object.entries(template.aliases ?? {})) {
    if (!known(to)) errors.push(`alias "${from}" points to unknown feature: "${to}"`)
  }
}

/**
 * Parse and validate a template manifest. Throws with all collected errors at once.
 */
export const readTemplateManifest = (sourcePath: string, templateId: string): Template => {
  const manifestPath = path.join(sourcePath, MANIFEST_FILE)
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing ${MANIFEST_FILE} in template source: ${sourcePath}`)
  }

  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(manifestPath, "utf-8"))
  } catch (err) {
    throw new Error(`Failed to parse ${MANIFEST_FILE} of "${templateId}": ${String(err)}`, {
      cause: err
    })
  }

  if (!isRecord(raw)) throw new Error(`${MANIFEST_FILE} of "${templateId}" must contain an object`)

  const manifest = raw as unknown as TemplateManifest
  const errors: string[] = []

  if (typeof manifest.label !== "string" || !manifest.label) {
    errors.push('"label" is required')
  }
  validateFeatures(manifest.features, errors)
  validateDemoPagesFeature(manifest.demoPagesFeature, errors)
  validateArchitectures(manifest.architectures, errors)

  const contentRoot = manifest.contentRoot ?? "src"
  const contentRoots = manifest.contentRoots ?? [contentRoot]
  if (!contentRoots.includes(contentRoot)) {
    errors.push(`"contentRoots" must include the main contentRoot "${contentRoot}"`)
  }

  const declared = new Set<string>(
    (manifest.features ?? []).map((f: Feature) => f.value).filter(Boolean) as string[]
  )
  const demoPages = manifest.demoPagesFeature
  if (typeof demoPages === "string") declared.add(demoPages)
  if (isRecord(demoPages)) {
    for (const id of Object.values(demoPages)) {
      if (typeof id === "string") declared.add(id)
    }
  }
  validateFeatureReferences(manifest, declared, errors)

  if (errors.length > 0) {
    throw new Error(`Invalid ${MANIFEST_FILE} of "${templateId}":\n- ${errors.join("\n- ")}`)
  }

  return {
    ...manifest,
    id: templateId,
    contentRoot,
    contentRoots,
    marker: manifest.marker ?? "@webstack"
  }
}

interface LoadedTemplate {
  template: Template
  sourcePath: string
  tmpDir: string | null
}

const cache = new Map<string, LoadedTemplate>()

/**
 * Load a template manifest, resolving (and caching) the template source.
 * Cached entries are reused across generations within the same process.
 */
export const loadTemplate = async (
  templateId: string,
  options: { stackRoot?: string; repoUrl?: string } = {}
): Promise<LoadedTemplate> => {
  const cached = cache.get(templateId)
  if (cached) return cached

  const resolved = await resolveTemplateSource(templateId, options)
  const entry: LoadedTemplate = {
    template: readTemplateManifest(resolved.sourcePath, templateId),
    sourcePath: resolved.sourcePath,
    tmpDir: resolved.tmpDir
  }
  cache.set(templateId, entry)
  return entry
}

/** Evict cached templates, cleaning up temporary clones. */
export const disposeTemplates = (): void => {
  for (const entry of cache.values()) {
    if (entry.tmpDir && fs.existsSync(entry.tmpDir)) {
      fs.rmSync(entry.tmpDir, { recursive: true, force: true })
    }
  }
  cache.clear()
}
