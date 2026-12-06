---
name: ui-slop-guard
description: Prevents, detects, and fixes AI-generated frontend UI slop and WCAG 2.2 AA failures with a 103-pattern catalog sorted into Floor, Reflex, and Judgment tiers. Use when building new frontend UI, redesigning or restyling existing pages or dashboards, creating HTML, React, Vue, Svelte, or Astro prototypes, or auditing a UI codebase for AI slop, template tells, or accessibility failures. Provides a design-plan workflow with token, macrostructure, and self-critique gates, a zero-dependency source scanner, a Playwright and axe multi-viewport render and keyboard gate, a project log that rotates page macrostructures and records waivers, a closed Tailwind v4 theme, and an Oxlint plugin. Covers Potemkin controls and fake states, synthetic social proof, copy tells, cliché aesthetic bundles, viewport and grid CSS bugs, and reduced motion.
---

# UI slop guard

UI slop is the set of default patterns that generated interfaces fall into. Some make a page look like a template. Others break reading, layout, or accessibility. This skill plans against them before markup exists, gates them with scripts after, and reports what remains in one fixed format.

A match is a reason to look closer, not a verdict. Judge each finding against the page, its task, and any choice the project made on purpose. One gradient is rarely the problem. A gradient headline, a glowing halo, a badge above the hero, and a grid of identical cards together make a page read as generated.

`<skill-dir>` below is the folder that holds this file.

## Pick the invocation mode

| Mode | Use when | Steps |
| --- | --- | --- |
| `build` | Creating a new page, screen, component set, or prototype | 1 to 5 |
| `redesign` | Restyling or restructuring existing UI | 1 to 5, plus the wiring snapshot in step 3 |
| `audit` | Reviewing existing UI without being asked to change it | 1, then 4 without edits, then the report in step 5 |

## Tiers and check types

Every pattern carries one tier, one or more check types, and a fix priority (1 to 4).

- **Floor.** Breaks use or access. The scripts reject Floor waivers. Reach zero Floor findings before you report done. A Floor pattern whose Tier line names a Reflex variant reports that narrower case at Reflex tier.
- **Reflex.** A generated default. Fix it, or waive it with a written reason in `DESIGN.md` (`slop-allow: <id> <reason>`) or in the build log (`--waive <id>:<reason>`).
- **Judgment.** A craft call in context. The scanner lists candidates as judgment calls; you or the reviewer decide.
- **Check types.** Source (visible in code), Render (needs a browser), Judgment (needs a design decision).

Thresholds are starting values. Adjust them for the typeface, the content, and the screen, and write the adjustment into the Design Plan.

## Reference map

Load each file at the step that names it. Each one stands alone.

| File | Read at | Holds |
| --- | --- | --- |
| [references/macrostructures-and-modes.md](references/macrostructures-and-modes.md) | Step 2 | Surface and fidelity modes, 12 macrostructures with wireframes, `.slop/` file schemas, 6 structural patterns |
| [references/visual-and-type-gates.md](references/visual-and-type-gates.md) | Step 2 | Design system, color and contrast, visual details, typography, iconography, imagery, 6 cliché bundles (48 patterns) |
| [references/layout-css-and-motion-gates.md](references/layout-css-and-motion-gates.md) | Step 3 | Viewport math, layout and space, modern CSS and SVG, motion (24 patterns) |
| [references/a11y-interactivity-and-copy-gates.md](references/a11y-interactivity-and-copy-gates.md) | Step 3 | WCAG 2.2 semantics, Potemkin controls and states, copy, proof, scaffold residue (25 patterns) |

To look up one finding's entry: `grep -n '(`<id>`)' <skill-dir>/references/*.md`.

## Scripts

Run these; only their stdout enters your context. All need Node 18 or later.

| Command | Does | Exit codes |
| --- | --- | --- |
| `node <skill-dir>/scripts/slop-source-scan.mjs <dir> [--strict-tokens] [--mode persuade\|operate\|read] [--json]` | Static scan of HTML, CSS, SCSS, JSX, TSX, Vue, Svelte, Astro | 0 pass, 1 Floor finding, 2 error |
| `node <skill-dir>/scripts/slop-render-gate.mjs --url <url-or-file> [--mode persuade] [--target <path>] [--json]` | 5 viewports, axe WCAG 2.2, geometry, reduced motion, 15-step Tab walk, screenshots in `.slop/screens/` | 0 pass, 1 Floor finding, 2 error, 3 browser tools missing |
| `node <skill-dir>/scripts/slop-log.mjs suggest [--surface <mode>]` | 3 macrostructures outside the last 3 builds | 0 ok, 2 error |
| `node <skill-dir>/scripts/slop-log.mjs record --macro <id> --mode <surface> [--target <path>] [--fidelity mockup\|prototype] [--waive <id>:<reason>]` | Appends the build to `.slop/log.json` | 0 ok, 1 macrostructure repeat or surface mismatch, 2 error |
| `node <skill-dir>/scripts/slop-source-scan.mjs --self-check` | Proves references and detectors agree | 0 ok, 1 drift |

Exit 3 from the render gate means Playwright is missing. Install it in the project (`npm i -D playwright @axe-core/playwright && npx playwright install chromium`) when you may, or list the printed unverified Render checks in your report. `--fail-on reflex` makes Reflex findings fail too, for CI.

## Step 1. Pre-flight and mode pinning

1. Read the project's design system first: `DESIGN.md` or a similar doc, token files, the Tailwind config or `@theme`, CSS custom properties, and two or three existing components. Record every style the project documents as deliberate. Those are respected, not flagged.
2. Run `node <skill-dir>/scripts/slop-log.mjs suggest --surface <mode>` and keep its 3 candidates.
3. Pin the **surface mode**: `Persuade` (marketing, landing), `Operate` (dashboards, apps), or `Read` (docs, editorial). Pin the **fidelity mode**: `Mockup` (static visual) or `Prototype` (working state).
4. If real metrics, customer quotes, logos, or product screenshots are missing, ask the user once. With no answer, plan the page without testimonials, logo strips, metric rows, or activity feeds. Invented proof is the Floor gate `synthetic-social-proof`.

## Step 2. Pass 1: Design Plan

Read `references/macrostructures-and-modes.md` and `references/visual-and-type-gates.md`. Then output this plan before writing any markup:

```text
DESIGN PLAN
Subject and audience:
Surface mode / fidelity mode:
Primary job of this screen (one sentence):
Proof on hand: <list, or "none: proof sections omitted">
Tokens (4 to 6, OKLCH or hex): canvas, surface, ink, muted, accent[, danger]
  Contrast: ink/canvas x:1, muted/canvas x:1, accent/canvas x:1 (>= 4.5:1 body, >= 3:1 UI and large text)
  Neutral chroma >= 0.005; accent fill <= 5% of the viewport
Type: <display family> + <body family> (<= 3 families), with the reason; scale roles
Macrostructure: <id from suggest>, and why it fits the job
Wireframe (ASCII; 375px and 1440px if they differ):
Alignment: <= 2 centered hero elements; container cap 1360 to 1520px; column edges
Signature moment (exactly one):
Omitted on purpose:
```

**Self-critique gate.** Before any component code, attack the plan:

1. Check it against all 6 cliché bundles (2022 Dark Neon, Editorial Cream House Style, Sticker / Ghost-Card, Dark-Acid, Zero-Radius Broadsheet, Sterile Avoidance). Name each bundle the plan touches.
2. For each axis (palette, type, macrostructure, signature), ask: "Would a different client's prompt have produced this exact plan?" Revise every axis where the answer is yes, and show the revised line.
3. A revision replaces a default with a choice grounded in the subject. Swapping one default for another (Inter for Geist, purple for cream, glass for hard shadows) fails this gate.

## Step 3. Pass 2: Constrained implementation

1. Read `references/layout-css-and-motion-gates.md` and `references/a11y-interactivity-and-copy-gates.md`.
2. When bootstrapping a Tailwind v4 or React/TS project, apply or adapt `<skill-dir>/assets/tailwind-v4-closed-theme.css`. Copy `<skill-dir>/assets/oxlint.slop-guard.json` and `oxlint-plugin-slop-guard.mjs` into one folder, such as `tools/oxlint/`, and add `"extends": ["./tools/oxlint/oxlint.slop-guard.json"]` to the root `.oxlintrc.json`. Run it through the npm `oxlint` package, which runs JS plugins. Replace the theme's Pass 1 values with the plan's tokens. Keep Tailwind's `--spacing` base intact: overwriting `--spacing` or `--spacing-4` in `@theme` hijacks every `p-4` and `gap-4`. Named spacing steps go in `:root` as `--space-*`, used as `p-(--space-4)`.
3. Build with the fidelity mode in force. In Mockup mode, unbuilt controls are absent or plain text. In Prototype mode, every control changes state, routes somewhere, or shows a system-boundary message.
4. In `redesign` mode, snapshot the wiring before the first edit, then compare after the last one. The pattern covers React, Vue, Svelte, and plain HTML handlers:

```sh
mkdir -p .slop
WIRING='href=|onClick|onSubmit|onclick=|onsubmit=|@click|@submit|on:click|on:submit|action=|<button|<form|<input|<select|<textarea|<h[1-6]'
rg --no-filename --no-line-number -o "$WIRING" <ui-dirs> | sort | uniq -c > .slop/wiring-before.txt
# ...edits...
rg --no-filename --no-line-number -o "$WIRING" <ui-dirs> | sort | uniq -c > .slop/wiring-after.txt
diff -u .slop/wiring-before.txt .slop/wiring-after.txt
```

An empty diff means every link, handler, button, field, and heading survived. Each lower count must trace to a removal the user asked for.

## Step 4. Pass 3: Gate loop

1. Run `node <skill-dir>/scripts/slop-source-scan.mjs <ui-dir> --mode <surface>`. Add `--strict-tokens` when the project documents its tokens.
2. If a dev server or HTML file exists, run `node <skill-dir>/scripts/slop-render-gate.mjs --url <url-or-file> --mode <surface>`.
3. Fix findings in this order. Within a priority, fix Floor before Reflex.
   1. **Broken and Floor gates:** `script-error`, `dead-interactive-control`, `potemkin-form-submit`, `broken-image`, `text-overflow`, `clipped-overflow-container`, `text-occlusion`, `synthetic-social-proof`, and every other priority-1 finding.
   2. **Hard to read or inaccessible:** `div-onclick-control`, `missing-or-fading-focus`, `unlabeled-control-and-generic-alt`, `low-contrast`, `gray-on-color`, `tiny-text`, `undersized-ui-text`, `skipped-heading`, `line-length`, `tight-leading`, `cramped-padding`, `body-text-viewport-edge`, `unconditional-motion`.
   3. **Weak structure:** macrostructure, design-system token leaks, `heading-rhythm`, `oversized-h1`, `uncapped-ultrawide-and-centered-stack`, `nested-cards`, `monotonous-spacing`, `viewport-word-wall`.
   4. **Template tells:** cliché palettes, glows, more than 2 blur layers, kickers, eyebrow pills, emoji and sparkles, buzzwords, em dashes.
4. Rerun the scanner after each batch, and the render gate after layout changes. Stop when Floor is zero and every Reflex finding is fixed or waived with a reason.

Fix rules:

- Fix the shared source. When a color, glow, or radius comes from a token, utility, or shared component, change it there.
- Fix the code a lint or gate names. Never disable a `slop-guard` or `jsx-a11y` rule inline. The bundled config ignores `eslint-disable` comments, but Oxlint has no switch to forbid `oxlint-disable`. The source scanner ignores both kinds of comment and still reports what it detects beneath them. A Reflex pattern waived in DESIGN.md or the log turns off as `"slop-guard/<id>": "off"` in a root `.oxlintrc.json` `overrides` entry, with `files` set to `**/*.{jsx,tsx}` or to the waiver's target path.
- Replace a default with a subject-grounded choice, never with another default.
- When `DESIGN.md` documents a Reflex pattern, or the brand depends on it, keep it, add `slop-allow: <id> <reason>`, and report it as intentional so later reviews skip it.
- When Node is unavailable, search with each entry's **Spot it** signals and run the render measurements by hand at 375px and 1440px.

## Step 5. Pass 4: Fresh-context critique, Chanel's Rule, and build stamp

1. **Chanel's Rule.** Inspect the finished screen and remove one unnecessary decorative element: a border, pill, shadow, animation, or redundant label.
2. **Fresh-context review.** If the host supports subagents, spawn a reviewer that has not seen your reasoning. Give it the 375px and 1440px screenshots from `.slop/screens/`, the Design Plan, and this brief: "Read `<skill-dir>/references/macrostructures-and-modes.md`, `<skill-dir>/references/visual-and-type-gates.md`, `<skill-dir>/references/layout-css-and-motion-gates.md`, and `<skill-dir>/references/a11y-interactivity-and-copy-gates.md`. Judge the Judgment-tier patterns, the structural and copy patterns, and cliché-bundle membership in these screenshots. Report each finding in the format below." Fix or answer each finding it returns.
3. **Build stamp.** Run `node <skill-dir>/scripts/slop-log.mjs record --macro <id> --mode <surface> --target <built-path> --fidelity <fidelity>` with one `--waive <id>:<reason>` per kept Reflex finding. The waivers then apply to files under `<built-path>`, and builds on other paths keep their own. If it reports a repeat or a surface mismatch, pick another macrostructure or waive `macrostructure-monoculture` with the user's request quoted. If it reports house style, add the printed `slop-allow` line to `DESIGN.md`.
4. **Report.** List every remaining, fixed, waived, or unverified finding in this exact format:

```text
[pattern-id] path/to/file.tsx:line (source check | render check | judgment call)
Evidence: <exact code or DOM measurement>
Fix: <what was changed or needs to change>
```

Example:

```text
[side-tab] src/components/FeatureCard.tsx:14 (source check)
Evidence: border-left: 4px solid var(--accent) on a feature card with no status.
Fix: removed the border. The heading now carries the card's emphasis.
```

End the report with the scanner and render-gate summary lines, the waivers with their reasons, and any Render checks left unverified.
