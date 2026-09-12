import { isCancel, multiselect, select, spinner, text } from "@clack/prompts"
import { red } from "kolorist"
import { getRecommendedFeatureIds, resolveArchitecture } from "@/core/features"
import { loadTemplate } from "@/core/manifest"
import { REGISTRY } from "@/config/registry"
import { getDetectedPackageManager } from "@/utils/package"
import type { ProjectAnswers } from "@/types"

const cancel = (): never => {
  console.log(red("Operation cancelled."))
  process.exit(0)
}

const requiredPrompt = async <T>(promise: Promise<T | symbol>): Promise<T> => {
  const result = await promise
  return !isCancel(result) ? result : cancel()
}

export const runPrompts = async (stackRoot: string): Promise<ProjectAnswers> => {
  const templateName = await requiredPrompt<string>(
    select({
      message: "Select a template:",
      options: Object.entries(REGISTRY).map(([value, entry]) => ({
        value,
        label: entry.label
      }))
    })
  )

  const s = spinner()
  s.start("Fetching template details…")
  const { template } = await loadTemplate(templateName, { stackRoot })
  s.stop(template.label)

  const defaultProjectName = templateName
  const projectName = await requiredPrompt<string>(
    text({
      message: "Project name:",
      placeholder: defaultProjectName,
      initialValue: defaultProjectName,
      validate(value) {
        if (!value) return "Project name is required"
        if (/[^a-z0-9._-]/i.test(value)) return "Invalid characters"
      }
    })
  )

  const arch = resolveArchitecture(template)

  let architecture: string | undefined

  if (template.architectures?.length) {
    architecture = await requiredPrompt<string>(
      select({
        message: "Architecture:",
        options: template.architectures.map((a) => ({ value: a.value, label: a.label })),
        initialValue: arch.value
      })
    )
  }

  const buildMode = await requiredPrompt<ProjectAnswers["buildMode"]>(
    select({
      message: "Project mode:",
      options: [
        { value: "recommended", label: "recommended — full build with demo pages" },
        { value: "custom", label: "custom — select features manually" },
        { value: "empty", label: "empty — bare minimum (no features)" }
      ]
    })
  )

  let features: string[] = []

  if (buildMode === "recommended") {
    features = getRecommendedFeatureIds(template)
  } else if (buildMode === "custom") {
    const initialValues = template.features.filter((f) => f.default === true).map((f) => f.value)
    const selected = await requiredPrompt<string[]>(
      multiselect({
        message: "Select features (space to toggle, enter to confirm):",
        options: template.features.map((f) => ({ value: f.value, label: f.label })),
        initialValues,
        required: false
      })
    )
    features = selected
  }

  const install = await requiredPrompt<boolean>(
    select({
      message: "Install dependencies?",
      options: [
        { value: true, label: "yes" },
        { value: false, label: "no" }
      ],
      initialValue: true
    })
  )

  let packageManager: ProjectAnswers["packageManager"]
  if (install) {
    packageManager = await requiredPrompt<ProjectAnswers["packageManager"]>(
      select({
        message: "Select package manager:",
        options: [
          { value: "npm", label: "npm" },
          { value: "pnpm", label: "pnpm" },
          { value: "yarn", label: "yarn" },
          { value: "bun", label: "bun" }
        ],
        initialValue: getDetectedPackageManager()
      })
    )
  }

  return {
    templateName,
    projectName,
    buildMode,
    architecture,
    features,
    install,
    packageManager
  }
}
