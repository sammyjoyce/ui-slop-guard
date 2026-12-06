# Visual and type gates

Read this file in Pass 1, while you choose tokens and type. It covers the design system, color and contrast, visual details, typography, iconography, imagery, and the 6 cliché bundles. Every entry gives its tier, its check type, and its fix priority.

Contents: design system, color and contrast, visual details, typography, iconography and chrome, imagery, cliché bundles.

Thresholds are starting values. Adjust them for the typeface, the content, and the screen, and write the adjustment into the Design Plan.

## Design system

Run these checks when the project documents its fonts, colors, type sizes, radii, or spacing (`DESIGN.md`, a Tailwind `@theme`, token files, or CSS custom properties), or when the scanner runs with `--strict-tokens`. Compare every value in code against the documented set. Spacing tokens are the `design-system-spacing` sub-check of `scaffolding-and-token-residue`.

### Font outside the design system (`design-system-font`)

Tier: Reflex · Check: Source · Priority: 3

A family outside the documented set splits the type system.

- **Spot it.** A `font-family` value, font import, or font utility class that matches no documented family.
- **Replace with.** An approved font token such as `var(--font-body)` or `font-display`. If the new font is deliberate, add it to the design system first.

### Color outside the design system (`design-system-color`)

Tier: Reflex · Check: Source · Priority: 3

A raw color literal bypasses the palette and drifts from it over time.

- **Spot it.** A hex, `rgb()`, `hsl()`, or `oklch()` literal, or an arbitrary utility such as `bg-[#5b21b6]`, that matches no palette token. With `--strict-tokens`, the scanner flags arbitrary color utilities.
- **Replace with.** The nearest palette token (`bg-accent`, `var(--color-ink)`), or a new named token added to the design system.

### Radius outside the design system (`design-system-radius`)

Tier: Reflex · Check: Source · Priority: 3

Off-scale radii make sibling components look unrelated.

- **Spot it.** A `border-radius` value off the documented scale, such as 28px on a scale of 4px and 8px, or `rounded-[28px]` under `--strict-tokens`.
- **Replace with.** An existing radius token (`rounded-md`, `var(--radius-md)`), or a new step added to the scale.

### Font size outside the design system (`design-system-font-size`)

Tier: Reflex · Check: Source · Priority: 3

Off-scale sizes blur the type hierarchy.

- **Spot it.** A `font-size` value off the documented type scale, such as 19px on a scale of 14px, 16px, and 24px, or `text-[19px]` under `--strict-tokens`.
- **Replace with.** An existing type role (`text-base`, `var(--text-lg)`), or a new step added to the scale.

## Color and contrast

### Low-contrast text (`low-contrast`)

Tier: Floor · Check: Source + Render · Priority: 2

Text that blends into its background is hard to read.

- **Spot it.** Text with a contrast ratio below 4.5:1, or below 3:1 for large text (24px, or 18.66px bold) and for UI component boundaries and focus indicators (WCAG 2.2 SC 1.4.3 and 1.4.11). Light gray on white is the common case. The scanner computes ratios where a CSS rule sets both `color` and `background` literals, and flags `text-{gray,slate,zinc,neutral,stone}-{300,400}` on light pages and `-{600,700,800}` on dark pages. The render gate runs axe `color-contrast`.
- **Replace with.** Token pairs verified in the Design Plan: `--color-ink` and `--color-muted` at 4.5:1 or more on every surface they sit on, and accent and border tokens at 3:1 or more for UI and large text.

### Gray text on colored background (`gray-on-color`)

Tier: Floor · Check: Source · Priority: 2

Neutral gray text looks washed out on a colored surface.

- **Spot it.** A neutral gray text color, such as `#6b7280` or `text-gray-500`, on a saturated background, such as `bg-blue-600 text-gray-500` in one class list.
- **Replace with.** A darker tint of the background hue or a light text color, such as `oklch(0.97 0.02 <hue>)` on the accent. Check the contrast against the real background.

### Radial-gradient background halo (`radial-halo`)

Tier: Reflex · Check: Source · Priority: 4

A bright halo on a dark page is a common generated background effect.

- **Spot it.** A `radial-gradient()` glow or a large blurred blob (`absolute rounded-full blur-3xl`) behind a hero on a dark background.
- **Replace with.** A flat surface token, with emphasis carried by the content itself. Keep a glow only when it has a role in the design, such as a light source in a product photo.

### Soft spotlight behind content (`radial-spotlight-glow`)

Tier: Reflex · Check: Source · Priority: 4

A faint glow behind a section adds emphasis without saying what matters.

- **Spot it.** A faint `radial-gradient()` or blurred shape behind a section or a card on a light page.
- **Replace with.** Attention guided by spacing, contrast, or a clear heading.

### AI color palette (`ai-color-palette`)

Tier: Reflex · Check: Source · Priority: 4

Purple gradients and bright cyan on dark backgrounds are common generated defaults.

- **Spot it.** Gradients with purple, violet, indigo, fuchsia, pink, or cyan Tailwind stops (`from-purple-500 to-pink-500`), a `linear-gradient` with a stop at OKLCH hue 265 to 315 and chroma above 0.1 (indigo through purple), or bright cyan accents (`text-cyan-400`) on a near-black background. A blue such as OKLCH hue 250 sits outside the range.
- **Replace with.** A palette built around the identity of the product and how people use it: custom OKLCH tokens with a hue chosen from the subject, tinted neutrals, and one accent.

### Dark mode with glowing accents (`dark-glow`)

Tier: Reflex · Check: Source · Priority: 4

Glowing borders and accents turn a dark interface into a wall of neon.

- **Spot it.** Colored `box-shadow` or `text-shadow` glows (`0 0 24px <color>`, `shadow-cyan-500/50`, `shadow-[0_0_30px_…]`) on borders, buttons, and text on a dark background.
- **Replace with.** The dark theme kept if it suits the product, with glows replaced by a 1px border token or a surface step so that useful information stands out.

### Gradient text (`gradient-text`)

Tier: Reflex · Check: Source · Priority: 4

A gradient makes the color shift across a heading or a number, usually for decoration.

- **Spot it.** `background-clip: text` with a transparent text color, or the classes `bg-clip-text text-transparent`.
- **Replace with.** One solid color token. Get emphasis from size or weight.

### Cream or beige palette (`cream-palette`)

Tier: Reflex · Check: Source · Priority: 4

Cream and beige often replace a considered palette by reflex.

- **Spot it.** A warm off-white page background, such as `#faf7f2`, `#f5f0e8`, or `#f4f1ea`, with no brand reason. The scanner flags warm off-white literals used as backgrounds or surface tokens.
- **Replace with.** A palette chosen for the product, with every color chosen with the same care, including a neutral tinted toward the product's own hue.
- **Keep it when** cream belongs to the identity of the product.

## Visual details

### Decorative grid-line background (`codex-grid-background`)

Tier: Reflex · Check: Source · Priority: 4

Grid lines behind content add noise and help no one use the page.

- **Spot it.** A `background-image` built from thin `linear-gradient` lines with a fixed `background-size`, or a grid SVG pattern, behind a hero or a section.
- **Replace with.** A plain surface token.
- **Keep it when** the grid does a job, as on a canvas, a map, or a measuring tool.

### Hard offset shadow (`hard-offset-shadow`)

Tier: Reflex · Check: Source · Priority: 4

An unblurred shadow pushed 4px or more is the neobrutalist default that many generators reach for.

- **Spot it.** A `box-shadow` with zero or no blur and an X or Y offset of 4px or more, such as `4px 4px 0 #000`, `shadow-[4px_4px_0_#000]`, the vertical `shadow-[0_4px_0_#000]`, or `shadow-[2px_6px_0_#000]`.
- **Replace with.** A soft shadow token (`--shadow-raised`), a 1px border, or a surface step.
- **Keep it when** the hard-shadow style is a documented choice. Record it in the design system so that later reviews skip it.

### Border accent on rounded element (`border-accent-on-rounded`)

Tier: Reflex · Check: Source · Priority: 4

A thick colored border makes the outline of a rounded card compete with its content.

- **Spot it.** A rounded element with a colored border of 2px or more, such as `rounded-xl border-2 border-violet-500`.
- **Replace with.** A lighter 1px border token (`border border-line`), or a background step that defines the card.

### Glassmorphism everywhere (`glassmorphism`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Blur effects, glass cards, and glow borders appear as decoration instead of solving a layering problem.

- **Spot it.** More than 2 `backdrop-filter: blur()` or `backdrop-blur-*` elements per route or per file, or any blur with a translucent background on static cards, panels, or buttons. The scanner counts blur declarations per file.
- **Replace with.** Opaque surface tokens. Spend at most 1 to 2 blur layers per route, each on a layer that floats over scrolling content.
- **Keep it when** a layer sits over moving content, such as a sticky header over a scrolling page.

### Side-tab accent border (`side-tab`)

Tier: Reflex · Check: Source · Priority: 4

A thick colored stripe on one side makes an ordinary card look like an alert.

- **Spot it.** A `border-left` or `border-inline-start` of 3px or more in an accent color on a card or a list item (`border-l-4`).
- **Replace with.** A card defined by its surface and heading, with the stripe removed.
- **Keep it when** the element reports a status or a warning.

### Hairline border with wide shadow (`gpt-thin-border-wide-shadow`)

Tier: Reflex · Check: Source · Priority: 4

A thin border and a broad shadow both define the same edge.

- **Spot it.** One element with a light 1px border and a `box-shadow` blur of about 16px or more (`border shadow-xl`).
- **Replace with.** One edge treatment: the border or the shadow token.

### Repeating-gradient stripes (`repeating-stripes-gradient`)

Tier: Reflex · Check: Source · Priority: 4

Repeating stripes fill empty space with visual noise.

- **Spot it.** A `repeating-linear-gradient()` or `repeating-radial-gradient()` background.
- **Replace with.** A plain surface, or a texture that belongs to the design.

### Extreme border radius on cards (`over-round`)

Tier: Judgment · Check: Judgment · Priority: 4

A large corner radius squeezes the content and makes every card look alike.

- **Spot it.** A radius that is large for the size of the card, such as 44px on a small card, with content crowded by the curve. The scanner reports radii of 32px or more for review.
- **Replace with.** A radius scaled to the card (about 4 to 12px for most cards), with its content given room.

### Rough SVG illustrations (`sketchy-svg`)

Tier: Judgment · Check: Judgment · Priority: 4

A crude hand-coded mascot or scene makes a finished page look unfinished.

- **Spot it.** An inline SVG drawing built from a few hand-written paths and primitive shapes.
- **Replace with.** A well-made illustration or photo, or a layout that works without the drawing.

## Typography

### Label above a heading (`kicker-above-heading`)

Tier: Reflex · Check: Source · Priority: 4

A small label above a heading adds a line to read and often repeats the heading.

- **Spot it.** Short, small text directly before an `h1`, `h2`, or `h3`, often uppercase, letter-spaced, or in an accent color. For example, "Features" above "What you get".
- **Replace with.** The heading alone. Move any useful words from the label into the heading.

### Badge above the main headline (`hero-eyebrow-chip`)

Tier: Reflex · Check: Source · Priority: 4

A small pill above the headline can look clickable and competes with the message.

- **Spot it.** A rounded, bordered pill with short text such as "New" or "Introducing" directly above the hero `h1`.
- **Replace with.** The headline alone, with the pill's information moved into the headline or the supporting text.

### Tiny interface text (`undersized-ui-text`)

Tier: Floor · Check: Source + Render · Priority: 2

Navigation, links, and controls are hard to use when their text is too small.

- **Spot it.** Navigation items, buttons, form labels, or footer links set below 12px.
- **Replace with.** A type role of 14px or more for controls (12px is the floor), so people can read the text without zooming.

### Tiny body text (`tiny-text`)

Tier: Floor · Check: Source + Render · Priority: 2

Small body text makes reading a chore.

- **Spot it.** Body or secondary text below about 12px. Fine print at 9px is the common case.
- **Replace with.** Body text around 16px, checked in the real typeface on a phone and on a desktop, and secondary text that stays readable too.

### Tight line height (`tight-leading`)

Tier: Floor · Check: Source + Render · Priority: 2

Closely packed lines make paragraphs hard to follow.

- **Spot it.** Multi-line body text with a `line-height` well under 1.5, such as 1.2 or `leading-tight`. The render gate flags ratios under 1.3.
- **Replace with.** Body line height around 1.5, then adjusted for the typeface and the line length.

### One word alone on the last line (`straggler`)

Tier: Reflex · Check: Source · Priority: 3

A paragraph that ends on one word leaves a gap in the column.

- **Spot it.** Paragraph styles without `text-wrap: pretty`. On the rendered page, a last line that holds one word.
- **Replace with.** `text-wrap: pretty` on paragraphs (`text-pretty`), or an adjusted measure.

### Heading with a stub last line (`unbalanced-heading`)

Tier: Reflex · Check: Source · Priority: 3

A multi-line heading with a short last line looks unfinished.

- **Spot it.** Heading styles without `text-wrap: balance`. On the rendered page, a last line much shorter than the lines above it.
- **Replace with.** `text-wrap: balance` on headings (`text-balance`).

### Flat type hierarchy (`flat-type-hierarchy`)

Tier: Reflex · Check: Source + Render · Priority: 3

Headings and body text look too similar, so the page is hard to scan.

- **Spot it.** Heading sizes within a few pixels of the body size, at the same weight. The render gate flags an h2 under 1.2 times the body size at the same weight.
- **Replace with.** Headings that differ from body text in size, weight, or spacing, taken from a fluid type scale.

### Icon tile stacked above heading (`icon-tile-stack`)

Tier: Reflex · Check: Source · Priority: 3

An icon in a rounded square above a heading is a common generated feature-card pattern.

- **Spot it.** A tinted, rounded box about 40px to 48px square that holds an icon, placed directly above a card heading.
- **Replace with.** The icon inline beside the heading, or the heading alone.

### Italic serif display headline (`italic-serif-display`)

Tier: Reflex · Check: Source · Priority: 3

An oversized italic serif headline is a stock shortcut to an editorial look.

- **Spot it.** A display-size heading in a serif face with `font-style: italic`, on the whole line or on one emphasized word.
- **Replace with.** A type style chosen for the character of the product, set upright and consistent across the heading.

### Oversized hero headline (`oversized-h1`)

Tier: Reflex · Check: Source + Render · Priority: 3

A long headline at display size can fill the first screen by itself.

- **Spot it.** A hero `h1` of more than about eight words at display size that pushes the supporting text and the main action below the first screen. The render gate checks that the h1, lede, and primary CTA all end above y = 800 at 1280x800.
- **Replace with.** A shorter headline or a smaller display size, so the first screen explains the offer and shows the next step.

### Crushed letter spacing (`extreme-negative-tracking`)

Tier: Reflex · Check: Source · Priority: 3

Letters pushed too close together are hard to tell apart.

- **Spot it.** `letter-spacing` tighter than about `-0.03em`, or `tracking-tighter`, especially on text that shrinks on small screens.
- **Replace with.** Tracking between `-0.02em` and `0` on display text, loose enough that each character is clear at every screen size.

### Overused font (`overused-font`)

Tier: Reflex · Check: Source · Priority: 3

Familiar default typefaces make unrelated products look alike.

- **Spot it.** Inter or Geist as the main typeface with no brand reason, or display headings defaulting to Space Grotesk, Roboto, Poppins, Open Sans, or Lato. The scanner checks `font-family` declarations, Google Fonts URLs, `next/font` imports, and `@fontsource` packages.
- **Replace with.** Typography chosen for the character of the product and its reading needs, named in the Design Plan with the reason.
- **Keep it when** the font is an established brand font that fits.

### Single font for everything (`single-font`)

Tier: Judgment · Check: Judgment · Priority: 3

One font family can work across a whole page. It becomes a problem when everything looks flat.

- **Spot it.** One family for headings, body text, and labels, on a page with no clear hierarchy.
- **Replace with.** Varied size, weight, and spacing first. A second family only if that does not help.

### All-caps body text (`all-caps-body`)

Tier: Reflex · Check: Source · Priority: 3

Long passages in capitals are tiring to read, because readers recognize words by their shape.

- **Spot it.** `text-transform: uppercase` or the `uppercase` class on paragraphs or other multi-line text.
- **Replace with.** Sentence case for body text. Uppercase stays on short labels and headings.

### Justified text (`justified-text`)

Tier: Reflex · Check: Source · Priority: 3

Justified paragraphs leave uneven gaps between words, and the gaps are worst in narrow columns.

- **Spot it.** `text-align: justify` or the `text-justify` class on body text.
- **Replace with.** `text-align: start` on body text. If you keep justification, add `hyphens: auto` and check the spacing at each screen size.

### Wide letter spacing on body text (`wide-tracking`)

Tier: Reflex · Check: Source · Priority: 3

Wide letter spacing breaks up the character groups that readers rely on.

- **Spot it.** Positive `letter-spacing`, or `tracking-wide` and wider classes, on paragraphs.
- **Replace with.** Body text near the font's default spacing (`tracking-normal`). Wider spacing stays on short labels.

### Monospace and tracked-caps costume (`monospace-and-tracked-caps-costume`)

Tier: Floor · Check: Source · Priority: 2

Monospace labels and tiny tracked capitals dress a page as technical while making it harder to read.

- **Spot it.** Monospace type on non-code, non-numeric labels, captions, or table headers (`font-mono` on `th`, `label`, headings, buttons); text at 15px or smaller set `uppercase` or `small-caps` or tracked past `0.03em` (`text-xs uppercase tracking-widest`); or wrapping uppercase display headings with `line-height` under 1.0.
- **Replace with.** Labels in the normal-case body font one step smaller with no extra tracking, monospace limited to code, IDs, and tabular numbers (`tabular-nums` works in proportional fonts), and `line-height: 1.02` to `1.08` on wrapping uppercase display headings.

### Single-word headline accent (`single-word-headline-accent`)

Tier: Floor (Reflex variant: a bare `em` around a title in Read mode) · Check: Source · Priority: 4

Coloring or italicizing one word of a headline is the most common generated headline tell, and a pile of font families compounds it.

- **Spot it.** One word or phrase inside an `h1` to `h3` wrapped in `em`, `mark`, `strong`, `i`, `b`, or `u`, or in a `span` or `code` styled with color, italic, weight, underline, or highlight; more than 3 font families loaded in the project; or display headings in Space Grotesk, Roboto, Poppins, Open Sans, or Lato alongside Inter or Geist. In Read mode (`--mode read`), a bare `<em>` reports at Reflex tier, so a docs or editorial site can waive it for the titles of works.
- **Replace with.** Headings set in one consistent style, with hierarchy from a line break or a subtitle at a smaller scale, at most 3 font families, and display typography chosen for the domain.
- **Keep it when** the wrapper is `sr-only` text, a `br`, or a bare `<code>` that names an API, command, or file. None of these adds a visual accent.

## Iconography and chrome

### Emoji and sparkle iconography (`emoji-and-sparkle-iconography`)

Tier: Reflex · Check: Source · Priority: 4

Emoji bullets and sparkle icons are the generated stand-in for real iconography.

- **Spot it.** Raw Unicode emoji (`🚀`, `✨`, `🛡️`, `⚡`, `🔥`, `💡`) used as icons, nav items, or bullets; generic AI Lucide icons (`Sparkles`, `Rocket`, `Zap`, `Bot`, `Wand2`) on feature cards; or more than one icon library in one project (`lucide-react` with `react-icons`).
- **Replace with.** One icon family with glyphs specific to the domain, or no icon when the heading is clear.

### Fake window chrome (`fake-window-chrome`)

Tier: Reflex · Check: Source · Priority: 4

Traffic-light dots and fake terminals costume a page instead of showing the product.

- **Spot it.** Red, yellow, and green dots (`bg-red-500`, `bg-yellow-500`, `bg-green-500` on `rounded-full` siblings, or `#ff5f57`, `#febc2e`, `#28c840`) on cards or mockups, or a monospace terminal costume for a product that is not a CLI.
- **Replace with.** Plain product UI surfaces, or real CLI screenshots when the product is a CLI.

### Pill soup and all-primary buttons (`pill-soup-and-all-primary-buttons`)

Tier: Floor · Check: Source + Render · Priority: 3

When every tag is a pill and every button is primary, nothing on the card tells the user what to do next.

- **Spot it.** 7 or more `rounded-full` pills on one card; `Save`, `Cancel`, `Export`, and `Delete` styled as identical filled primary buttons side by side (3 or more adjacent buttons with the same classes or with no `variant`); or always-visible destructive buttons on every table row.
- **Replace with.** Routine metadata as plain text, one primary button per action group, secondary actions as outline or ghost buttons, and destructive actions behind a confirmation or inside a row menu.

## Imagery

### Placeholder-style illustrations (`shape-assembled-illustration`)

Tier: Reflex · Check: Source · Priority: 4

A scene built from generic circles and blocks looks like placeholder art.

- **Spot it.** An illustration assembled from plain circles, rectangles, and blobs in SVG (8 or more primitives and 2 or fewer paths) or in positioned elements.
- **Replace with.** Imagery that says something specific about the product, such as a real screenshot or a commissioned illustration.

### Jagged image masks (`organic-clip-path`)

Tier: Reflex · Check: Source · Priority: 4

A jagged mask tries to imitate a torn or organic edge.

- **Spot it.** A `clip-path: polygon()` with many points (8 or more), or a blob-shaped mask, on an image.
- **Replace with.** A prepared cut-out asset for that effect, or a clean crop.

### Images hidden under overlays (`buried-raster`)

Tier: Reflex · Check: Source · Priority: 4

A nearly opaque overlay hides the image under it.

- **Spot it.** An overlay above an image with an opacity of about 0.8 or more (`absolute inset-0 bg-black/90`). A 94% wash is a typical case.
- **Replace with.** An overlay light enough that the image contributes (about 0.4 or less, or a gradient only behind the text), or a layout without an image that serves no purpose.

### Broken or placeholder image (`broken-image`)

Tier: Floor · Check: Source + Render · Priority: 1

An image with a missing, empty, or placeholder source leaves the page unfinished.

- **Spot it.** An `<img>` with no `src`, with `src=""` or `src="#"`, or with a placeholder service URL (`placehold.co`, `placeholder.com`, `picsum.photos`, `dummyimage.com`). The render gate flags images where `!img.complete || img.naturalWidth === 0` after a scroll pass.
- **Replace with.** The intended asset with a checked path, or a layout without the image.

## Cliché bundles

### Post-purple cliché bundles (`post-purple-cliche-bundles`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Six bundles of patterns recur. When several patterns from one bundle appear on one page, the page reads as generated, and swapping one bundle for another trades one tell for the next.

- **Spot it.** Two or more signals from one bundle in the table below on one page or project. The scanner reports each bundle with the signals it saw. Sterile Avoidance and Dark-Acid can fire on one strong signal.
- **Replace with.** Custom OKLCH tokens with tinted neutrals (chroma 0.005 or more), accent fill at 5% of the viewport or less (8% hard render ceiling unless the Design Plan declares an atmospheric posture), and one subject-grounded visual signature. Spend boldness once.
- **Keep it when** `DESIGN.md` documents the bundle's elements as the brand.

| Bundle | Signals |
| --- | --- |
| 2022 Dark Neon | Purple, indigo, pink, or cyan gradients, glass panels, radial glow. Related: `ai-color-palette`, `glassmorphism`, `dark-glow`, `radial-halo`, `gradient-text`. |
| Editorial Cream House Style | Cream paper around `#F4F1EA`, a high-contrast serif display face, a terracotta accent around `#D97757`. Related: `cream-palette`, `italic-serif-display`, `kicker-above-heading`, `numbered-section-labels`. |
| Sticker / Ghost-Card | Hard `4px 4px 0 #000` shadows with bold borders and sticker badges, or a 1px border with a blur shadow of 16px or more. Related: `hard-offset-shadow`, `border-accent-on-rounded`, `hero-eyebrow-chip`, `gpt-thin-border-wide-shadow`. |
| Dark-Acid | A tinted near-black (`#0B0B0B`, `#111`) background with a single acid-green (`#c6ff00`, `#ccff00`, `lime-400`) or vermilion accent, often with monospace labels. |
| Zero-Radius Broadsheet | 1px hairline rules, `0px` radius everywhere, and dense newspaper columns that the brief never asked for. |
| Sterile Avoidance | Pure `#fff` and `#000` zero-chroma neutrals, stock Tailwind swatches (`indigo-500`, `slate-900`) as the brand, an accent covering more than 8% of the viewport, or every tell stripped until a lifeless gray-on-white page remains. |
