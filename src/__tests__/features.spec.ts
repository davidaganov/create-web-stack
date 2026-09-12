import { describe, expect, it } from "vitest"
import {
  computeSelectedFeatures,
  getDemoPagesFeatureId,
  getRecommendedFeatureIds,
  orderFeatures,
  resolveArchitecture,
  resolveFeatureAliases
} from "@/core/features"
import type { Template } from "@/types"

const template = (overrides: Partial<Template> = {}): Template => ({
  id: "test-template",
  label: "Test",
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

describe("core/features", () => {
  describe("resolveArchitecture", () => {
    it("should return an implicit architecture when none declared", () => {
      const arch = resolveArchitecture(template())
      expect(arch).toEqual({ value: "default", contentRoots: ["src"] })
    })

    it("should default to the first declared architecture", () => {
      const t = template({
        architectures: [
          { value: "flat", label: "Flat", contentRoots: ["app"] },
          { value: "layered", label: "Layered", contentRoots: ["app", "layers"] }
        ]
      })
      expect(resolveArchitecture(t).value).toBe("flat")
      expect(resolveArchitecture(t, "layered").contentRoots).toEqual(["app", "layers"])
    })
  })

  describe("getDemoPagesFeatureId", () => {
    it("should support plain and per-architecture ids", () => {
      expect(getDemoPagesFeatureId(template({ demoPagesFeature: "demo-pages" }))).toBe("demo-pages")
      expect(
        getDemoPagesFeatureId(
          template({ demoPagesFeature: { flat: "demo-flat", layered: "demo-layered" } }),
          "layered"
        )
      ).toBe("demo-layered")
      expect(getDemoPagesFeatureId(template())).toBeNull()
    })
  })

  describe("resolveFeatureAliases", () => {
    it("should alias demo-pages to the architecture-specific baseline feature", () => {
      const t = template({
        demoPagesFeature: { flat: "demo-flat", layered: "demo-layered" },
        aliases: { router: "routing" }
      })
      expect(resolveFeatureAliases(t, "layered")).toEqual({
        router: "routing",
        "demo-pages": "demo-layered"
      })
    })
  })

  describe("getRecommendedFeatureIds", () => {
    it("should use defaults when present, otherwise all features", () => {
      expect(getRecommendedFeatureIds(template())).toEqual(["tailwind"])
      expect(
        getRecommendedFeatureIds(
          template({
            features: [
              { value: "a", label: "A" },
              { value: "b", label: "B" }
            ]
          })
        )
      ).toEqual(["a", "b"])
    })
  })

  describe("orderFeatures", () => {
    it("should apply after/before rules", () => {
      const t = template({
        featureOrder: [{ after: ["tailwind"], before: ["i18n", "pinia"] }]
      })
      expect(orderFeatures(t, ["i18n", "tailwind", "pinia"])).toEqual(["tailwind", "i18n", "pinia"])
    })

    it("should keep order without rules", () => {
      expect(orderFeatures(template(), ["b", "a"])).toEqual(["b", "a"])
    })
  })

  describe("computeSelectedFeatures", () => {
    it("should return nothing in empty mode", () => {
      expect(computeSelectedFeatures(template(), "empty", ["pinia"])).toEqual([])
    })

    it("should append demo pages and keep order rules", () => {
      const t = template({
        demoPagesFeature: "demo-pages",
        featureOrder: [{ after: ["tailwind"], before: ["i18n", "pinia"] }]
      })
      expect(computeSelectedFeatures(t, "custom", ["i18n", "tailwind", "pinia"])).toEqual([
        "tailwind",
        "i18n",
        "pinia",
        "demo-pages"
      ])
    })

    it("should pick per-architecture demo pages and deduplicate", () => {
      const t = template({ demoPagesFeature: { flat: "demo-flat", layered: "demo-layered" } })
      expect(computeSelectedFeatures(t, "recommended", [], "layered")).toEqual(["demo-layered"])
    })

    it("should resolve auto features", () => {
      const t = template({
        autoFeatures: [{ feature: "pinia", when: { allOf: ["i18n"] } }]
      })
      expect(computeSelectedFeatures(t, "custom", ["i18n"])).toEqual(["i18n", "pinia"])
      expect(computeSelectedFeatures(t, "custom", ["tailwind"])).toEqual(["tailwind"])
    })
  })
})
