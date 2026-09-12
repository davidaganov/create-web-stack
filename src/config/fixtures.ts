import { getRecommendedFeatureIds } from "@/core/features"
import type { BuildMode, Template } from "@/types"

export interface FixtureVariant {
  id: string
  buildMode: BuildMode
  optionalFeatures: string[]
  architecture: string
}

/**
 * Fixture variants are derived from the template manifest itself:
 * every declared feature automatically gets a `config-<feature>` variant,
 * so adding a feature to a template needs no generator changes.
 */
export const buildVariantsForTemplate = (template: Template): FixtureVariant[] => {
  const architectures = template.architectures ?? []
  const multiArch = architectures.length > 1
  const archValues = multiArch
    ? architectures.map((a) => a.value)
    : [architectures[0]?.value ?? "default"]

  const variantId = (baseId: string, archValue: string): string => {
    if (!multiArch) return baseId
    return baseId.startsWith("config-")
      ? `config-${archValue}-${baseId.slice("config-".length)}`
      : `${baseId}-${archValue}`
  }

  const baseVariants: Array<Omit<FixtureVariant, "id" | "architecture">> = [
    { buildMode: "empty", optionalFeatures: [] },
    { buildMode: "recommended", optionalFeatures: getRecommendedFeatureIds(template) },
    {
      buildMode: "custom",
      optionalFeatures: template.features.map((f) => f.value)
    },
    { buildMode: "custom", optionalFeatures: [] }
  ]
  const baseIds = ["empty", "full", "config-all", "config-none"]

  const featureVariants = template.features.map((f) => ({
    buildMode: "custom" as BuildMode,
    optionalFeatures: [f.value]
  }))
  const featureIds = template.features.map((f) => `config-${f.value}`)

  return archValues.flatMap((archValue) => {
    const defs = [...baseVariants, ...featureVariants]
    const ids = [...baseIds, ...featureIds]
    return defs.map((def, i) => ({
      id: variantId(ids[i], archValue),
      architecture: archValue,
      ...def
    }))
  })
}
