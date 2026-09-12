export type BuildMode = "recommended" | "custom" | "empty"
export type PackageManager = "npm" | "pnpm" | "yarn" | "bun"

export interface Feature {
  value: string
  label: string
  default?: boolean
}

export interface FeatureOrderRule {
  after: string[]
  before: string[]
}

export interface AutoFeatureRule {
  feature: string
  when: {
    mode?: BuildMode
    allOf?: string[]
  }
}

/**
 * Architecture-specific copy rules.
 *
 * - `contentRoots`: which top-level source directories this architecture includes
 *   (subset of the template's `contentRoots`).
 * - `contentRootAllowlist`: when present, files under the main `contentRoot` are
 *   only copied when they match one of these prefixes.
 */
export interface ArchitectureConfig {
  value: string
  label: string
  contentRoots?: string[]
  contentRootAllowlist?: string[]
}

/**
 * Manifest (`stack.json`) living in the root of each template repository.
 * Everything the generator needs to know about a template is declared here —
 * the stack package contains zero template-specific logic.
 */
export interface TemplateManifest {
  label: string
  /** Main source directory of generated projects. Default: "src". */
  contentRoot?: string
  /** All top-level source directories features may provide. Default: [contentRoot]. */
  contentRoots?: string[]
  /** Namespace of copy/patch markers. Default: "@webstack". */
  marker?: string
  /** User-selectable optional features. */
  features: Feature[]
  /**
   * Baseline feature applied in "recommended" and "custom" modes.
   * Either a single id or a per-architecture map of ids.
   */
  demoPagesFeature?: string | Record<string, string>
  /** Ordering rules for copy/patch phases. */
  featureOrder?: FeatureOrderRule[]
  /** Features added automatically when their `when` conditions match. */
  autoFeatures?: AutoFeatureRule[]
  /** Feature id aliases (e.g. shared patch contracts across templates). */
  aliases?: Record<string, string>
  /** Selectable project architectures. */
  architectures?: ArchitectureConfig[]
}

/** Manifest resolved against defaults, ready to be consumed by the engine. */
export interface Template extends TemplateManifest {
  id: string
  contentRoot: string
  contentRoots: string[]
  marker: string
}

/** Architecture resolved against the template manifest. */
export interface ResolvedArchitecture {
  value: string
  contentRoots: string[]
  contentRootAllowlist?: string[]
}

export interface ProjectAnswers {
  templateName: string
  projectName: string
  buildMode: BuildMode
  architecture?: string
  features: string[]
  install: boolean
  packageManager?: PackageManager
}

export interface GenerateOptions {
  stackRoot?: string
  templateName: string
  projectName: string
  targetDir: string
  buildMode: BuildMode
  architecture?: string
  optionalFeatures?: string[]
  install?: boolean
  packageManager?: PackageManager
  quiet?: boolean
}

export interface ResolvedSource {
  sourcePath: string
  tmpDir: string | null
}

export type PatchAction = "replace-marker" | "insert-before-marker" | "insert-after-marker"

export interface PatchOperation {
  file: string
  action: PatchAction
  marker: string
  content?: string
  lines?: string[]
  optional?: boolean
}

export interface FeaturePatch {
  name?: string
  description?: string
  requires?: string[]
  copyContentRoot?: boolean
  copy?: string[]
  /**
   * Files that replace same-named files already present in the generated
   * project (from `template-empty` or other features). Missing targets are
   * skipped — overwrites never create new files.
   */
  overwrite?: string[]
  remove?: string[]
  patches?: PatchOperation[]
  packageJson?: {
    dependencies?: string[]
    devDependencies?: string[]
    scripts?: Record<string, string>
  }
}

export type FeatureAliases = Record<string, string>
