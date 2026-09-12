export { copyTemplateEmpty, generateProject } from "@/core/generator"

export {
  disposeTemplates,
  loadTemplate,
  MANIFEST_FILE,
  readTemplateManifest
} from "@/core/manifest"

export {
  computeSelectedFeatures,
  getDemoPagesFeatureId,
  getRecommendedFeatureIds,
  orderFeatures,
  resolveArchitecture,
  resolveFeatureAliases
} from "@/core/features"

export { applyFeatures } from "@/core/feature-engine"

export { DEFAULT_STACK_ROOT, resolveTemplateSource } from "@/core/resolver"

export { getRegistryEntry, listTemplateIds, REGISTRY } from "@/config/registry"
export type { RegistryEntry } from "@/config/registry"

export type {
  ArchitectureConfig,
  AutoFeatureRule,
  BuildMode,
  Feature,
  FeatureAliases,
  FeatureOrderRule,
  FeaturePatch,
  GenerateOptions,
  PackageManager,
  PatchAction,
  PatchOperation,
  ProjectAnswers,
  ResolvedArchitecture,
  ResolvedSource,
  Template,
  TemplateManifest
} from "@/types"
