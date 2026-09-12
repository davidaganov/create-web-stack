import type {
  AutoFeatureRule,
  BuildMode,
  FeatureAliases,
  FeatureOrderRule,
  ResolvedArchitecture,
  Template
} from "@/types"

/**
 * Architecture declared by the manifest, resolved against defaults.
 * When the template declares no architectures, a single implicit one is used.
 */
export const resolveArchitecture = (
  template: Template,
  architecture?: string
): ResolvedArchitecture => {
  const declared = template.architectures ?? []

  if (declared.length === 0) {
    return { value: "default", contentRoots: template.contentRoots }
  }

  const arch = declared.find((a) => a.value === architecture) ?? declared[0]
  return {
    value: arch.value,
    contentRoots: arch.contentRoots ?? template.contentRoots,
    contentRootAllowlist: arch.contentRootAllowlist
  }
}

export const getDemoPagesFeatureId = (template: Template, architecture?: string): string | null => {
  const config = template.demoPagesFeature
  if (!config) return null
  if (typeof config === "string") return config
  return config[architecture ?? ""] ?? null
}

/**
 * Aliases used when resolving `requires` chains and user selections.
 * `demo-pages` always resolves to the template's baseline demo feature id.
 */
export const resolveFeatureAliases = (
  template: Template,
  architecture?: string
): FeatureAliases => {
  const demoPagesId = getDemoPagesFeatureId(template, architecture)
  return {
    ...(template.aliases ?? {}),
    ...(demoPagesId ? { "demo-pages": demoPagesId } : {})
  }
}

export const getRecommendedFeatureIds = (template: Template): string[] => {
  const defaults = template.features.filter((f) => f.default === true).map((f) => f.value)
  if (defaults.length > 0) return defaults
  return template.features.map((f) => f.value)
}

const applyOrderRules = (features: string[], rules?: FeatureOrderRule[]): string[] => {
  if (!rules?.length) return features

  let ordered = [...features]
  for (const rule of rules) {
    const afterSet = new Set(rule.after)
    const beforeSet = new Set(rule.before)
    const afterItems = ordered.filter((f) => afterSet.has(f))
    const beforeItems = ordered.filter((f) => beforeSet.has(f))
    const middle = ordered.filter((f) => !afterSet.has(f) && !beforeSet.has(f))
    ordered = [...middle, ...afterItems, ...beforeItems]
  }
  return ordered
}

export const orderFeatures = (template: Template, features: string[]): string[] =>
  applyOrderRules(features, template.featureOrder)

const resolveAutoFeatures = (
  template: Template,
  buildMode: BuildMode,
  optionalFeatures: string[]
): string[] => {
  const resolved: string[] = []

  for (const rule of (template.autoFeatures ?? []) as AutoFeatureRule[]) {
    const { when, feature } = rule
    let matches = true

    if (when.mode !== undefined && when.mode !== buildMode) matches = false

    if (when.allOf?.length) {
      matches = matches && when.allOf.every((f) => optionalFeatures.includes(f))
    }

    if (matches && !resolved.includes(feature)) resolved.push(feature)
  }

  return resolved
}

export const computeSelectedFeatures = (
  template: Template,
  buildMode: BuildMode,
  optionalFeatures: string[],
  architecture?: string
): string[] => {
  if (buildMode === "empty") return []

  const demoPagesId = getDemoPagesFeatureId(template, architecture)
  const selected = [
    ...orderFeatures(template, optionalFeatures),
    ...(demoPagesId ? [demoPagesId] : []),
    ...resolveAutoFeatures(template, buildMode, optionalFeatures)
  ]

  return [...new Set(selected)]
}
