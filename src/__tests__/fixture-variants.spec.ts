import { describe, expect, it } from "vitest"
import { buildVariantsForTemplate } from "@/config/fixtures"
import type { Template } from "@/types"

const template = (overrides: Partial<Template> = {}): Template => ({
  id: "t",
  label: "T",
  contentRoot: "src",
  contentRoots: ["src"],
  marker: "@webstack",
  features: [
    { value: "tailwind", label: "Tailwind", default: true },
    { value: "pinia", label: "Pinia" },
    { value: "i18n", label: "i18n" }
  ],
  ...overrides
})

describe("config/fixtures", () => {
  it("should derive base and per-feature variants for a single-architecture template", () => {
    const variants = buildVariantsForTemplate(template())
    expect(variants.map((v) => v.id)).toEqual([
      "empty",
      "full",
      "config-all",
      "config-none",
      "config-tailwind",
      "config-pinia",
      "config-i18n"
    ])
    expect(variants.find((v) => v.id === "full")?.optionalFeatures).toEqual(["tailwind"])
    expect(variants.find((v) => v.id === "config-all")?.optionalFeatures).toEqual([
      "tailwind",
      "pinia",
      "i18n"
    ])
    expect(variants.find((v) => v.id === "config-pinia")?.optionalFeatures).toEqual(["pinia"])
  })

  it("should expand variants per architecture for multi-architecture templates", () => {
    const variants = buildVariantsForTemplate(
      template({
        architectures: [
          { value: "flat", label: "Flat" },
          { value: "layered", label: "Layered" }
        ]
      })
    )
    expect(variants.map((v) => v.id)).toEqual([
      "empty-flat",
      "full-flat",
      "config-flat-all",
      "config-flat-none",
      "config-flat-tailwind",
      "config-flat-pinia",
      "config-flat-i18n",
      "empty-layered",
      "full-layered",
      "config-layered-all",
      "config-layered-none",
      "config-layered-tailwind",
      "config-layered-pinia",
      "config-layered-i18n"
    ])
    expect(variants.every((v) => v.architecture === "flat" || v.architecture === "layered")).toBe(
      true
    )
  })

  it("should use all features as recommended when none are marked default", () => {
    const variants = buildVariantsForTemplate(
      template({
        features: [
          { value: "a", label: "A" },
          { value: "b", label: "B" }
        ]
      })
    )
    expect(variants.find((v) => v.id === "full")?.optionalFeatures).toEqual(["a", "b"])
  })
})
