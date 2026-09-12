import * as prompts from "@clack/prompts"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { loadTemplate } from "@/core/manifest"
import type { Template } from "@/types"
import { runPrompts } from "@/prompts"

vi.mock("@clack/prompts", () => ({
  isCancel: vi.fn(() => false),
  select: vi.fn(),
  text: vi.fn(),
  multiselect: vi.fn(),
  note: vi.fn(),
  outro: vi.fn(),
  spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() }))
}))

vi.mock("@/core/manifest", () => ({
  loadTemplate: vi.fn()
}))

const fakeTemplate: Template = {
  id: "fake-template",
  label: "Fake",
  contentRoot: "src",
  contentRoots: ["src"],
  marker: "@webstack",
  features: [
    { value: "f1", label: "F1", default: true },
    { value: "f2", label: "F2" }
  ]
}

describe("prompts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadTemplate).mockResolvedValue({
      template: fakeTemplate,
      sourcePath: "/source",
      tmpDir: null
    })
  })

  it("should collect all answers correctly including custom features", async () => {
    vi.mocked(prompts.select)
      .mockResolvedValueOnce("fake-template") // template
      .mockResolvedValueOnce("custom") // mode
      .mockResolvedValueOnce(true) // install
      .mockResolvedValueOnce("npm") // package manager

    vi.mocked(prompts.text).mockResolvedValueOnce("my-project")
    vi.mocked(prompts.multiselect).mockResolvedValueOnce(["f1"])

    const answers = await runPrompts("/stack")

    expect(answers.features).toEqual(["f1"])
    expect(answers.projectName).toBe("my-project")
    expect(answers.packageManager).toBe("npm")
    expect(loadTemplate).toHaveBeenCalledWith("fake-template", { stackRoot: "/stack" })
  })

  it("should prompt for architecture when the template declares several", async () => {
    vi.mocked(loadTemplate).mockResolvedValue({
      template: {
        ...fakeTemplate,
        architectures: [
          { value: "flat", label: "Flat" },
          { value: "layered", label: "Layered" }
        ]
      },
      sourcePath: "/source",
      tmpDir: null
    })
    vi.mocked(prompts.select)
      .mockResolvedValueOnce("fake-template") // template
      .mockResolvedValueOnce("layered") // architecture
      .mockResolvedValueOnce("recommended") // mode
      .mockResolvedValueOnce(false) // install

    vi.mocked(prompts.text).mockResolvedValueOnce("p")

    const answers = await runPrompts("/stack")
    expect(answers.architecture).toBe("layered")
    expect(answers.features).toEqual(["f1"]) // defaults of the recommended mode
  })

  it("should validate project name", async () => {
    vi.mocked(prompts.select).mockResolvedValue("fake-template")

    let validator: any
    vi.mocked(prompts.text).mockImplementation((options: any) => {
      validator = options.validate
      return Promise.resolve("valid-name")
    })

    await runPrompts("/stack")

    expect(validator("")).toBe("Project name is required")
    expect(validator("invalid name!")).toBe("Invalid characters")
    expect(validator("valid-name")).toBeUndefined()
  })

  it("should handle cancellation", async () => {
    vi.mocked(prompts.select).mockResolvedValueOnce(Symbol("cancel"))
    vi.mocked(prompts.isCancel).mockReturnValue(true)

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit")
    })

    await expect(runPrompts("/stack")).rejects.toThrow("exit")
    expect(exitSpy).toHaveBeenCalledWith(0)
  })
})
