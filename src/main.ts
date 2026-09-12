import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { note, outro, spinner } from "@clack/prompts"
import { bold, cyan, dim, green, yellow } from "kolorist"
import { generateProject } from "@/core/generator"
import { disposeTemplates } from "@/core/manifest"
import { getRegistryEntry } from "@/config/registry"
import { getDetectedPackageManager } from "@/utils/package"
import type { ProjectAnswers } from "@/types"
import { runPrompts } from "@/prompts"

const getDirname = () => {
  try {
    return path.dirname(fileURLToPath(import.meta.url))
  } catch {
    return process.cwd()
  }
}

const stackRoot = path.resolve(getDirname(), "..")

/**
 * Main execution flow
 */
export const main = async (): Promise<void> => {
  const ART = ["█▀▀ ▀█▀ ▄▀█ █▀▀ █▄▀", "▄▄█  █  █▀█ █▄▄ █ █"]

  const banner = [
    "",
    ...ART.map((line) => cyan(bold(line))),
    "",
    dim("  Building your next web project"),
    ""
  ].join("\n")

  console.log(banner)

  const cwd = process.cwd()
  const answers: ProjectAnswers = await runPrompts(stackRoot)

  const targetDir = path.join(cwd, answers.projectName)
  if (fs.existsSync(targetDir)) {
    outro(yellow(`Directory "${answers.projectName}" already exists.`))
    process.exit(1)
  }

  const s = spinner()
  s.start(`Generating project in ${cyan(answers.projectName)}...`)

  let installFailed: boolean
  try {
    const result = await generateProject({
      stackRoot,
      templateName: answers.templateName,
      projectName: answers.projectName,
      targetDir,
      buildMode: answers.buildMode,
      architecture: answers.architecture,
      optionalFeatures: answers.features,
      install: answers.install,
      packageManager: answers.packageManager,
      quiet: true
    })
    installFailed = result.installFailed ?? false
  } catch (err) {
    s.stop(yellow("Generation failed"))
    disposeTemplates()
    throw err
  }

  const pm = answers.packageManager || getDetectedPackageManager()

  if (installFailed) {
    s.stop(
      yellow(
        `${pm} is not installed.\n   Project generated, but dependencies must be installed manually.`
      )
    )
  } else {
    s.stop(green("Project finalized"))
  }

  const needInstall = !answers.install || installFailed
  const nextSteps = `cd ${answers.projectName}${needInstall ? `\n${pm} install` : ""}\n${pm} run dev`
  note(nextSteps, "Next steps")

  const docsLines = [
    getRegistryEntry(answers.templateName).docsUrl
      ? `Guide: ${getRegistryEntry(answers.templateName).docsUrl}`
      : undefined,
    "Stack: https://aganov.dev/en/docs/about/projects/stack"
  ].filter((line): line is string => Boolean(line))
  note(docsLines.join("\n"), "Documentation")

  outro(green(bold("Success! Ready for coding.")))

  disposeTemplates()
  process.exit(0)
}

if (process.env.NODE_ENV !== "test") {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
