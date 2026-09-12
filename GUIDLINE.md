## WebStack template maintenance guide (for humans + AI)

This document explains **how templates are structured**, **how the generator works**, **how to update/create templates and features**, and the **common pitfalls**.
Goal: give an AI this file + a task, and it should make correct changes without breaking generation.

---

## Overview: repositories and responsibilities

- **`stack/`**: the `@davidaganov/stack` CLI. It contains **zero template-specific logic**: no template names, no feature names, no framework paths. Only the engine, the template registry, and `.stack-gen/` fixtures.
- **Each template is a separate repository** (in local development it lives next to `stack/` as a sibling folder):
  - `vue-pwa-template`
  - `vue-modern-template`
  - `vue-lynx-template`
  - `astro-clean-template`
  - `nuxt-modern-template`

Local DX: if `../vue-lynx-template` (etc.) exists next to `stack/`, the generator uses it as the source instead of cloning `repoUrl` from the registry.

**Rule of thumb:** anything a template needs is declared in the template repo itself. You should never need to release a new version of `stack` to update a template or add a feature to it.

---

## 1) Where templates are described

### `stack/src/config/registry.json` (the only stack-side file)

One entry per template — just enough for the wizard to offer it and to find the source:

```json
{
  "my-template": {
    "label": "My Template",
    "docsUrl": "https://…",
    "repoUrl": "https://github.com/davidaganov/my-template"
  }
}
```

### `<template repo>/stack.json` (the manifest — source of truth)

Everything the generator needs to build a project from this template:

```json
{
  "label": "My Template",
  "contentRoot": "src",
  "features": [
    { "value": "tailwind", "label": "Tailwind CSS", "default": true },
    { "value": "i18n", "label": "i18n (vue-i18n + polyglot-keeper)" }
  ],
  "demoPagesFeature": "demo-pages",
  "featureOrder": [{ "after": ["tailwind"], "before": ["i18n"] }]
}
```

Fields:

- **`contentRoot`**: main source directory of generated projects (default `"src"`; Nuxt uses `"app"`).
- **`contentRoots`**: all top-level source directories features may provide (default `[contentRoot]`; Nuxt: `["app", "layers"]`).
- **`marker`**: marker namespace used by the engine's copy/patch/cleanup machinery (default `"@webstack"`).
- **`features`**: user-selectable optional features (`default: true` marks the recommended preset; if none is marked, "recommended" enables all).
- **`demoPagesFeature`**: the baseline feature applied in `recommended`/`custom` modes. Either a single id or a per-architecture map (`{ "flat": "demo-pages-flat", "layered": "demo-pages-layered" }`). `demo-pages` is always an alias for this id when resolving `requires`.
- **`featureOrder`**: ordering rules `{ after: [...], before: [...] }` for the copy/overwrite/patch phases.
- **`autoFeatures`**: features added automatically when `when` conditions match (`mode`, `allOf`).
- **`aliases`**: extra feature id aliases for `requires` resolution.
- **`architectures`**: selectable project architectures (see §6).

The manifest is validated when loaded: unknown features referenced by `featureOrder`/`autoFeatures`/`aliases`, duplicate ids, or a `contentRoots` that misses `contentRoot` are hard errors.

---

## 2) Template repo layout (repo root = generator source)

- **`template-empty/`** (or `template-empty-flat/` / `template-empty-layered/` + optional `template-empty-base/` for multi-architecture templates)
  - Minimal runnable project. No optional dependencies/imports/files that require a selected feature.
- **`features/<feature>/`**
  - `patch.json` — the feature contract (optional if the feature only carries files).
  - Source files at their project-relative paths.

### `patch.json` contract

```json
{
  "description": "optional human note",
  "requires": ["demo-pages"],
  "copyContentRoot": false,
  "copy": ["src/assets/styles/main.css"],
  "overwrite": ["src/App.vue"],
  "remove": ["src/legacy.ts"],
  "patches": [
    {
      "file": "src/main.ts",
      "action": "insert-before-marker",
      "marker": "// @webstack:import",
      "lines": ["import router from \"@/router\""]
    }
  ],
  "packageJson": {
    "dependencies": ["vue-router"],
    "devDependencies": ["vitest"],
    "scripts": { "test": "vitest run" }
  }
}
```

- **`requires`**: features applied earlier (resolved topologically; may use aliases like `demo-pages`).
- **`copy`**: files/directories copied into the project (create or overwrite).
- **`copyContentRoot: true`**: copy the feature's entire `contentRoots` trees (`src/`, or `app/` + `layers/`).
- **`overwrite`**: replace files that **already exist** in the generated project (from `template-empty` or other features). Overwrites never create new files, so a restyling feature is inert when the file it restyles is absent. They run after **all** copy phases, so an overriding feature always wins regardless of feature order.
- **`remove`**: files/directories to delete.
- **`patches`**: marker-based edits — `replace-marker`, `insert-before-marker`, `insert-after-marker`. Marker matching is whitespace/newline tolerant between an HTML comment and its trailing text. Patches are skipped (with a warning) when the file or marker is missing; add `"optional": true` to silence the warning.
- **`packageJson`**: dependencies added as `"latest"` (or pinned by the template) and scripts merged into the generated project.

---

## 3) Generation pipeline

1. Load `stack.json` from the resolved template source (sibling repo or shallow clone of `repoUrl`).
2. Copy `template-empty[-<architecture>][ + template-empty-base]` into the target project.
3. Compute the feature list (selection + `requires` + `featureOrder`).
4. **Copy phase** (per feature, in order): `copyContentRoot` trees and `copy` paths.
5. **Overwrite phase** (per feature, in order): `overwrite` paths onto existing files.
6. **Patch phase** (per feature, in order): marker operations, `remove`.
7. **package.json phase**: merge deps/scripts.
8. **Cleanup phase**: strip `@webstack` markers, normalize blank lines.

Because overwrites happen before any patches, marker patches from *any* feature always survive — a file restyled by `tailwind` can still be patched by `i18n` afterwards. This is why `replace-entire` patches (which used to run late and silently clobber earlier patches) were replaced by the overwrite phase.

---

## 4) Golden rules for layers

### 4.1 `template-empty` (zero layer)

- Must run without any optional modules.
- No imports of `@/i18n`, `@/stores`, Tailwind CSS, etc.
- Files that features will restyle or patch (e.g. `App.vue`, `main.ts`) must carry `@webstack` markers.

### 4.2 `demo-pages` (works without features)

- No dependencies on optional packages.
- Ship the **final markup** for the default look, with `@webstack` slot markers where optional features inject content. Features should never need to re-describe whole demo files.
- If a feature changes the look significantly (e.g. Tailwind classes), it owns an `overwrite` copy of the file — **with all markers preserved** so later features can still patch it.

### 4.3 `features/*`

- Dependencies go into `packageJson`, never into committed lockfiles.
- Patches against files that may not exist → `"optional": true`.
- Cross-feature file dependencies → `requires`.

---

## 5) Tests: one standard

Tests must live **only** under `src/__tests__/...` (or `app/__tests__/` for Nuxt). No colocated test files next to components. Use **`*.spec.ts`** everywhere.

The `tests` feature owns the entire `__tests__/` tree (via `copyContentRoot` or `copy`). Do not put specs in `demo-pages`, `i18n`, or other features.

Narrow `include` in `vitest.config.ts`: `["src/__tests__/**/*.spec.ts"]`.

---

## 6) Architectures (optional)

A template may declare several architectures; the wizard asks for one when more than a single architecture is declared:

```json
"architectures": [
  { "value": "flat", "label": "Flat — single app/ directory", "contentRoots": ["app"] },
  {
    "value": "layered",
    "label": "Layered — app/ + layers/base + layers/ui",
    "contentRoots": ["app", "layers"],
    "contentRootAllowlist": ["app/composables/", "app/utils/", "app/stores/"]
  }
]
```

- **`contentRoots`**: which top-level directories this architecture includes. Files belonging to an excluded directory (e.g. `layers/` in the flat architecture) are never copied or patched.
- **`contentRootAllowlist`**: when present, only these prefixes under the main `contentRoot` are copied (the layered Nuxt architecture re-exports only composables/utils/stores from `app/`).
- Per-architecture feature variants are chosen by naming: `demoPagesFeature: { "flat": "…", "layered": "…" }`, or per-feature directories suffixed `-flat` / `-layered` selected through aliases.

---

## 7) How to safely change an existing template (checklist)

1. Pick the layer: `template-empty` / demo-pages / `features/<feature>`.
2. Ensure `template-empty` still runs.
3. Verify `requires` and `featureOrder` (a restyling feature must keep markers in its `overwrite` files).
4. Generate fixtures: `npm run gen -- --template <id>` inside `stack/`.
5. Smoke test: `empty`, `full`, `config-none`, `config-all`, and the per-feature variants.
6. Run `stack` tests: `npm test` (includes manifest/patch validation for every registry template).

---

## 8) How to add a new template (step-by-step)

1. Create a template repo with the generator source at root: `template-empty/`, `features/demo-pages/`, `features/<feature>/`, and a **`stack.json`** manifest.
2. Add one entry to `stack/src/config/registry.json` (label, docsUrl, repoUrl).
3. End-to-end check: `npx @davidaganov/stack` → wizard → `npm run dev`.
4. Fixtures: `npm run gen -- --template <id>` — variants (including `config-<feature>` per feature) are derived from the manifest automatically.

No stack release is required for template changes; a stack release is only needed when the registry or the engine changes.

---

## 9) `.stack-gen/` fixtures (why and how)

`scripts/generate-fixtures.mjs` generates combinations under `.stack-gen/<template-id>/<variant-id>/`:

- `empty` — baseline only;
- `full` — recommended preset;
- `config-all` / `config-none`;
- `config-<feature>` for every declared feature (multi-architecture templates get `-flat`/`-layered` suffixed variants).

This is the quick way to catch missing markers, wrong feature ordering, files accidentally committed into the wrong feature, and dependency incompatibilities.

Commands (pass variant flags after `--`):

```bash
npm run gen:all
npm run gen:all -- --install          # merge package.json + npm install into _deps/
npm run gen -- --template astro-clean-template
npm run gen -- --template vue-pwa-template --full --empty
npm run gen -- --list
```

Windows pitfall: if generation fails with `EBUSY`, a process is holding the folder (dev server, indexer, antivirus). Stop the process and regenerate.
