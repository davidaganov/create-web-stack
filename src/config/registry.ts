import registryJson from "./registry.json"

export interface RegistryEntry {
  label: string
  docsUrl?: string
  repoUrl?: string
}

/**
 * Template registry: what templates exist and where to find them.
 * Everything else about a template (features, architectures, ordering) is
 * declared in its own repository, in `stack.json`.
 */
export const REGISTRY: Record<string, RegistryEntry> = registryJson as unknown as Record<
  string,
  RegistryEntry
>

export const listTemplateIds = (): string[] => Object.keys(REGISTRY)

export const getRegistryEntry = (templateId: string): RegistryEntry => {
  const entry = REGISTRY[templateId]
  if (!entry) throw new Error(`Unknown template: ${templateId}`)
  return entry
}
