# Macrostructures and modes

Read this file in Pass 1, before the Design Plan. It defines the surface and fidelity modes, the 12 page macrostructures, the project memory files, and 6 structural patterns.

Contents: surface modes, fidelity modes, macrostructure catalog, wireframes, project memory files, structural patterns.

## Surface modes

Pin one surface mode per screen before you plan. The mode decides which gates apply and how dense the page may be.

| Mode | Use for | First viewport holds | Word budget | Hero |
| --- | --- | --- | --- | --- |
| Persuade | Marketing, landing, launch, pricing pages | Headline, one-sentence lede, actions, and the product or proof | 80 words or fewer per 900px window at 1440px | Headline + 1-sentence lede + actions, nothing else |
| Operate | Authenticated apps, dashboards, admin, internal tools | Task controls, filters, status, and the primary data surface | Set by the data, labels stay short | None. The page header is one line |
| Read | Docs, articles, changelogs, editorial | Title, summary or table of contents, first paragraph | Body measure 65 to 75 characters | Title and standfirst only |

`viewport-word-wall` is a Floor gate in Persuade mode. `dashboard-hero-banner` and `dashboard-of-nothing` apply in Operate mode. `line-length` and `heading-rhythm` carry the most weight in Read mode.

## Fidelity modes

Pin one fidelity mode and state it in the Design Plan.

- **Mockup.** A static visual. Render only controls that look inert on purpose: omit unbuilt search boxes, filters, and forms rather than drawing dead ones. Links point at real routes or are plain text.
- **Prototype.** Working state. Every visible control changes state, routes somewhere real, or shows an explicit system-boundary message, such as "Sending is disabled in this prototype. The form posts to `data-endpoint` once the API exists." Forms either persist (local storage, IndexedDB, or an API) or carry `data-endpoint=""` with that boundary message.

## Macrostructure catalog

`slop-log.mjs` parses this table. Keep one row per macrostructure, with the ID in backticks and surfaces separated by commas.

| ID | Name | Surfaces | Shape |
| --- | --- | --- | --- |
| `split-diptych` | Split Diptych | Persuade, Operate | Two unequal columns: claim and action on one side, the real product state or artifact on the other. Proof sections follow only when real proof exists. |
| `editorial-index` | Editorial Index | Persuade, Read | The page is a table of contents: dated or categorized entries with one-line abstracts that link to depth. |
| `live-product-workspace` | Live Product Workspace | Persuade, Operate | The first viewport is the working product (editor, canvas, table) loaded with a realistic sample. Copy sits in a slim rail. |
| `ledger-comparison-table` | Ledger / Comparison Table | Persuade, Operate, Read | One dense table carries the argument. Rows are options, plans, or records. Columns are the decision criteria. |
| `asymmetric-showcase` | Asymmetric Showcase | Persuade | One dominant artifact (screenshot, photo, object) at 60 to 70 percent width, with compact secondary notes beside or below it. |
| `long-scroll-narrative` | Long-Scroll Narrative | Persuade, Read | One column in sequence: problem, mechanism, evidence, action. Each step earns the next. Card grids are absent. |
| `stat-backed-dossier` | Stat-Backed Dossier | Persuade, Read | A brief built from sourced figures. Each claim sits beside its number, source, and date. |
| `poster-fold` | Poster Fold | Persuade | One full first viewport with a single typographic or image statement and one action. Everything else is a short appendix. |
| `catalogue` | Catalogue | Persuade, Operate, Read | A browsable grid or list of real items (products, templates, records) with filters. Items carry their own images and specs. |
| `manifesto` | Manifesto | Persuade, Read | A prose-led argument in a readable measure, with pull quotes from real sources and one closing action. |
| `guided-workflow` | Guided Workflow | Operate, Persuade | A stepper that walks the user through a real task with progress, validation, and a visible result. |
| `dense-operational-console` | Dense Operational Console | Operate | Filters, a status bar, and a data grid or list-detail split fill the first viewport. Chrome stays minimal. |

## Wireframes

Use these as starting skeletons for the ASCII wireframe in the Design Plan. Adapt the proportions to the content.

```text
split-diptych              editorial-index            live-product-workspace
+-----------+-----------+  +----------------------+  +----+-----------------+
| H1        |  product  |  | Title  · filter tabs |  |rail|  working editor |
| lede      |  state /  |  | 2026-11 entry  ----> |  |copy|  with sample    |
| [action]  |  artifact |  | 2026-10 entry  ----> |  |    |  data loaded    |
+-----------+-----------+  | 2026-09 entry  ----> |  +----+-----------------+
| proof (only if real)  |  +----------------------+  | short how-to strip   |

ledger-comparison-table    asymmetric-showcase        long-scroll-narrative
+----------------------+   +--------------+-------+   +------+
| H1 + one-line lede   |   |              | note  |   | H1   |
+------+-----+-----+---+   |  dominant    | note  |   | para |
| crit | A   | B   | C |   |  artifact    +-------+   | fig  |
| crit | ✓   | 3d  | — |   |              | [cta] |   | para |
+------+-----+-----+---+   +--------------+-------+   | cta  |

stat-backed-dossier        poster-fold                catalogue
+----------------------+   +----------------------+   +------+---------------+
| claim  | 41% (src,d) |   |                      |   |filter| item item item|
| claim  | 2.3x (src)  |   |   ONE STATEMENT      |   |facets| item item item|
| claim  | 18 min (src)|   |   [one action]       |   |      | item item item|
+----------------------+   +----------------------+   +------+---------------+

manifesto                  guided-workflow            dense-operational-console
+------+                   +----------------------+   +----------------------+
| H1   |                   | 1 Source > 2 Map > 3 |   | filters · status bar |
| para |                   | +------------------+ |   +--------+-------------+
| "q"  |                   | | current step form| |   | list   | detail pane |
| para |                   | +------------------+ |   | rows   | fields/logs |
| cta  |                   | [back]      [next]   |   +--------+-------------+
```

## Project memory files

`slop-log.mjs` and the scanners read these files from the project root (the nearest folder that holds `.git`, `package.json`, `.slop/`, or `DESIGN.md`).

`.slop/log.json` records one entry per build:

```json
{
  "version": 1,
  "entries": [
    {
      "at": "2026-12-06T10:42:00.000Z",
      "macro": "split-diptych",
      "surface": "persuade",
      "fidelity": "prototype",
      "target": "src/app/page.tsx",
      "waivers": [{ "id": "hard-offset-shadow", "reason": "Brand guide v3 uses 4px ink offsets on stickers" }],
      "houseStyle": []
    }
  ]
}
```

- `macro` is a catalog ID. `slop-log.mjs record` rejects unknown IDs. It fails when `macro` repeats one of the last 3 entries, or when the catalog row does not list `surface`, unless the entry waives `macrostructure-monoculture` with a reason.
- `target` is the project-relative file or folder the build produced (`record --target app/pricing`). The scanners honor the newest entry for each target. An entry's waivers apply to files inside its target, and an entry without a target applies project-wide. A later build on `app/settings` leaves the `app/pricing` waivers in force. Pass `slop-render-gate.mjs --target app/pricing` to apply them to a render run.
- `waivers` hold Reflex or Judgment IDs, or a Floor ID whose Tier line names a Reflex variant. Other Floor IDs are rejected, and a finding at Floor tier is never waived.
- `houseStyle` lists IDs waived in 3 consecutive entries. Move each one into `DESIGN.md` as a documented choice.

`.slop/ignore.json` holds standing configuration:

```json
{
  "allow": { "cream-palette": "Paper texture is the brand, see DESIGN.md#color" },
  "ignorePaths": ["fixtures/**", "src/legacy/**"],
  "strictTokens": true
}
```

`DESIGN.md` documents intentional styles in one line each, which the scanners read:

```text
slop-allow: hard-offset-shadow Sticker shadows are the brand signature (brand guide v3, p.12)
```

`.slop/screens/` holds the 375px and 1440px screenshots from `slop-render-gate.mjs` for the fresh-context reviewer.

## Structural patterns

### Macrostructure monoculture (`macrostructure-monoculture`)

Tier: Reflex · Check: Judgment + Source · Priority: 3

Every landing page built from the same nine-section template reads as generated, and repeating the last build's shape makes a project's pages interchangeable.

- **Spot it.** Five or more template sections in one page: hero, logo bar, 3-card features, 3-step how it works, 3-tier pricing with the middle tier highlighted, testimonials, FAQ, banner CTA, footer. The scanner counts section signals per file (`How it works`, `Pricing`, `Most popular`, `Testimonials`, `FAQ`, `Trusted by`, `Ready to get started`). `slop-log.mjs record` flags a macrostructure that repeats one of the last 3 entries in `.slop/log.json`, or whose catalog row does not list the build's surface mode.
- **Replace with.** One of the 12 named macrostructures from `slop-log.mjs suggest`, picked for the surface mode, with every section that lacks real data omitted.
- **Keep it when** the user asks for that template by name. Log the waiver with the request quoted.

### Bento grid reflex (`bento-grid-reflex`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

A mosaic of rounded tiles gives leftover icons and one-line claims the same visual weight as the product.

- **Spot it.** A grid that mixes `col-span-2` and `row-span-2` (or spanning `grid-area` values) across 4 or more rounded tiles that hold icons, small widgets, or one-line claims of equal importance.
- **Replace with.** A ranked list, a structured table, or an asymmetric layout with one primary item and compact secondary items, ordered by importance.
- **Keep it when** the tiles show genuinely multi-dimensional artifacts with distinct aspect ratios, such as screenshots, video, and charts.

### Dashboard hero banner (`dashboard-hero-banner`)

Tier: Floor · Check: Source + Judgment · Priority: 3

A marketing banner inside an app pushes the work the user came to do below the fold.

- **Spot it.** In Operate mode (authenticated app or internal dashboard): a marketing hero, a promotional banner with a big CTA, or a welcome header (`Welcome back`, `Good morning`) at `text-3xl` or larger, or on a gradient, above the first table, filter, or form. The scanner checks files under `dashboard`, `admin`, `console`, `settings`, or `app` paths.
- **Replace with.** Task controls, filters, status, and the primary data surface above the fold. Put the greeting, if any, as one line of body text in the page header.

### Dashboard of nothing (`dashboard-of-nothing`)

Tier: Judgment · Check: Judgment · Priority: 3

KPI cards and charts that answer no question look like a dashboard and help no one decide anything.

- **Spot it.** A context-free row of 4 KPI cards, charts titled `Overview`, `Performance`, `Analytics`, or `Activity` that answer no operational question, and a stock `Name | Status | Date | Actions` table. The scanner reports generic chart titles as judgment calls.
- **Replace with.** A chart title that states the exact question it answers, such as "Failed jobs per hour, last 24h". Table columns chosen around the decision the user makes from the table, with the deciding column first.

### Viewport word wall (`viewport-word-wall`)

Tier: Floor · Check: Render + Source · Priority: 3

Turning every minor thought into its own section makes a landing page a wall of headings that nobody reads.

- **Spot it.** In Persuade mode: every minor point turned into its own kicker + heading + subhead + bullets section; more than 80 words visible in any 900px vertical slice at 1440px width; or more than 2 text blocks before the hero actions. `slop-render-gate.mjs --mode persuade` measures both thresholds.
- **Replace with.** A Persuade hero capped at headline + one-sentence lede + actions, landing-page copy held to 80 words or fewer per 900px window, and simple points written as plain prose inside one section.

### Uncapped ultrawide and centered stack (`uncapped-ultrawide-and-centered-stack`)

Tier: Floor · Check: Render + Source · Priority: 3

A page that centers every element on one axis, or stretches to the full width of a 1920px screen, loses its reading edge and its grid.

- **Spot it.** Every hero element (logo, badge, h1, lede, CTAs) centered on one vertical axis, or no outer container `max-width`, so at 1920x1080 content gutters fall under 120px or grids gain extra columns. The scanner flags a `text-center` hero wrapper whose CTA row is also `justify-center`. The render gate measures centered elements at 1440 and gutters at 1920.
- **Replace with.** At most two centered hero elements, with the rest aligned to a column edge, and outer containers capped at 1360px to 1520px (`max-inline-size: 1440px; margin-inline: auto`) with column counts that stay stable at 1920px.
