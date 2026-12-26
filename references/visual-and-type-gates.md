# Visual and type gates

Read this file in Pass 1, while you choose tokens and type. It covers the design system, color and contrast, visual details, typography, iconography, imagery, and the 6 cliché bundles. Every entry gives its tier, its check type, and its fix priority.

Contents: design system, color and contrast, visual details, typography, iconography and chrome, imagery, cliché bundles.

Thresholds are starting values. Adjust them for the typeface, the content, and the screen, and write the adjustment into the Design Plan.

## Design system

Run these checks when the project documents its fonts, colors, type sizes, radii, or spacing (`DESIGN.md`, a Tailwind `@theme`, token files, or CSS custom properties), or when the scanner runs with `--strict-tokens`. Compare every value in code against the documented set. Spacing tokens are the `design-system-spacing` sub-check of `scaffolding-and-token-residue`.

### Undocumented typeface (`design-system-font`)

Tier: Reflex · Check: Source · Priority: 3

The project has already written down its typefaces. An extra family weakens that system and may cost another download.

- **Spot it.** A `font-family`, a font import, or a font utility class whose family appears in neither the project's docs nor its tokens. Under `--strict-tokens`, the scanner reports `font-[…]` classes. Compare imports and declarations yourself.
- **Replace with.** The token for that role, such as `var(--font-body)` or `font-display`. When the new family is meant to stay, document its role in the same commit.

### Hardcoded color (`design-system-color`)

Tier: Reflex · Check: Source · Priority: 3

A literal doesn't follow when its token changes, so a new palette or a dark theme leaves it behind.

- **Spot it.** Hex, `rgb()`, `hsl()`, or `oklch()` values outside the palette, and arbitrary utilities such as `bg-[#5b21b6]`. Under `--strict-tokens`, the scanner flags common CSS color literals and arbitrary color utilities, even when their values match a token.
- **Replace with.** The token with the matching role (`bg-accent`, `var(--color-ink)`). When no role fits, name a new one where the rest of the palette is defined.

### Stray corner radius (`design-system-radius`)

Tier: Reflex · Check: Source · Priority: 3

Shared corners are a quick sign that two components belong together. A radius from outside the scale breaks that sign.

- **Spot it.** A `border-radius` that isn't on the documented scale. With steps of 6px and 12px, that would be 20px. Under `--strict-tokens`, the scanner flags direct `px` and `rem` radii and classes such as `rounded-[20px]`, even when the value matches a step.
- **Replace with.** The step that components of the same size use (`rounded-md`, `var(--radius-md)`). A shape the scale really lacks becomes a named step.

### Type size off the scale (`design-system-font-size`)

Tier: Reflex · Check: Source · Priority: 3

Each extra size makes it harder to tell which level a text belongs to.

- **Spot it.** A `font-size` missing from the documented scale, such as 17px where the steps are 13px, 16px, and 21px. Under `--strict-tokens`, the scanner flags direct sizes in `px`, `rem`, or `em` and classes such as `text-[17px]`.
- **Replace with.** The role the text plays (`text-base`, `var(--text-lg)`). When the design needs another level, add it to the scale under a name.

## Color and contrast

### Contrast under the WCAG minimum (`low-contrast`)

Tier: Floor · Check: Source + Render · Priority: 2

People with low vision, an old screen, or sunlight on the phone lose this text first.

- **Spot it.** Text under 4.5:1, or under 3:1 when it is large (from 18pt, which is 24px, or from 14pt bold, about 18.7px). Also outlines, states, and focus indicators under 3:1 where people need them to recognize a control (WCAG 2.2 SC 1.4.3 and 1.4.11). The scanner applies 4.5:1 to color pairs it can parse within one CSS rule, so check the rendered colors too. It also reports `text-{gray,slate,zinc,neutral,stone}-{200,300,400}` on light pages and `-{600,700,800,900}` on dark ones. The render gate runs axe `color-contrast`.
- **Replace with.** Token pairs the Design Plan has already measured: `--color-ink` and `--color-muted` reach 4.5:1 on every surface they are used on, and accent and border tokens reach 3:1 for large text and for the parts of a control that must be seen.

### Gray text on a strong fill (`gray-on-color`)

Tier: Floor · Check: Source · Priority: 2

Next to a strong hue, gray looks dirty, and the ratio is often too low as well.

- **Spot it.** A gray text color such as `#6b7280` or `text-gray-500` on a saturated fill, for example `bg-emerald-600 text-gray-400` in one class list.
- **Replace with.** On a dark or strong fill, near-white with a trace of its hue, such as `oklch(0.97 0.02 <hue>)`. On a pale fill, a very dark tone. Measure the pair as rendered.

### Glow blob behind a dark hero (`radial-halo`)

Tier: Reflex · Check: Source · Priority: 4

The glow adds drama and no information.

- **Spot it.** On a dark page, a `radial-gradient()` or a big blurred circle (`absolute rounded-full blur-3xl`) used as a pool of light behind the hero. The scanner can't tell a glow from another radial gradient, so look at the page.
- **Replace with.** The plain surface token. Size, position, and contrast of the real content lead the eye.
- **Keep it when** the light has a job in the design, such as a lamp in a product photo.

### Pale color cloud on a light page (`radial-spotlight-glow`)

Tier: Reflex · Check: Source · Priority: 4

Take it away, and the section usually reads the same.

- **Spot it.** On a light page, a weak `radial-gradient()` or a blurred shape under a section or a card.
- **Replace with.** The section without the glow. When it then looks unfinished, let the layout do the work: a stronger title, more room, or a surface step.

### Default gradient hues (`ai-color-palette`)

Tier: Reflex · Check: Source · Priority: 4

Models return to these hues whatever the product is, so the palette tells visitors nothing about it.

- **Spot it.** Gradient stops in purple, violet, indigo, fuchsia, pink, or cyan from Tailwind (`from-purple-500 to-pink-500`), a `linear-gradient()` with at least one stop between OKLCH hue 265 and 315 and chroma above 0.1, or a bright cyan accent (`text-cyan-400`) on a near-black page. A plain blue, such as hue 250, is outside this range.
- **Replace with.** One accent whose hue comes from the subject: its material, its place, or its trade. Write it as an OKLCH token and tint the neutrals toward it.

### Neon edges on a dark theme (`dark-glow`)

Tier: Reflex · Check: Source · Priority: 4

When every edge shines, no edge marks anything, and a real alert drowns among them.

- **Spot it.** Colored blooms from `box-shadow` or `text-shadow` on the borders, buttons, or text of a dark page: `0 0 24px <color>`, `shadow-cyan-500/50`, `shadow-[0_0_30px_…]`.
- **Replace with.** A 1px border token or one surface step for edges, with brightness saved for the value, the alert, or the button that needs it. The dark theme itself can stay.

### Gradient-filled text (`gradient-text`)

Tier: Reflex · Check: Source · Priority: 4

Each part of the line can have a different contrast with the background, and the weakest part is easy to miss in a review.

- **Spot it.** `background-clip: text` together with a transparent text color, or the classes `bg-clip-text text-transparent`.
- **Replace with.** The text token for that surface. The heading style supplies the emphasis.

### Unexplained off-white paper (`cream-palette`)

Tier: Reflex · Check: Source · Priority: 4

Warm paper hints at craft and history. Under a product with neither, it is a theme that would fit anybody.

- **Spot it.** A warm off-white as the page background, such as `#faf7f2`, `#f5f0e8`, or `#f4f1ea`, with no reason for it in the brief or the brand. The scanner reports these literals on backgrounds and surface tokens.
- **Replace with.** A canvas with a faint tint of the product's own hue, and ink, accent, and borders picked to work on it.
- **Keep it when** the warmth is part of the product's identity. Record the reason.

## Visual details

### Graph paper behind the content (`codex-grid-background`)

Tier: Reflex · Check: Source · Priority: 4

The lines run straight through the text area and line up with nothing in the layout.

- **Spot it.** Thin `linear-gradient` lines in `background-image` with a fixed `background-size`, or a tiled grid SVG, under a hero or a section.
- **Replace with.** The surface token without the pattern.
- **Keep it when** people work on the grid itself, as in a drawing editor, a floor plan, or a chart.

### Solid block shadow (`hard-offset-shadow`)

Tier: Reflex · Check: Source · Priority: 4

The sticker look has become a costume. On a bank form or a booking page it says nothing about the product.

- **Spot it.** A `box-shadow` with zero or no blur and an X or Y offset of 4px or more, such as `4px 4px 0 #000`, `shadow-[4px_4px_0_#000]`, the vertical `shadow-[0_4px_0_#000]`, or `shadow-[2px_6px_0_#000]`.
- **Replace with.** The elevation used elsewhere in the system: `--shadow-raised`, a 1px border, or a surface step.
- **Keep it when** the sticker treatment is a brand decision. Document it in `DESIGN.md` as `slop-allow: hard-offset-shadow <reason>`.

### Loud ring around a rounded card (`border-accent-on-rounded`)

Tier: Reflex · Check: Source · Priority: 4

A strong colored line bends around each corner and closes into a ring. Several such cards in a row look like a set of targets.

- **Spot it.** Rounded corners together with a colored border of 2px or more, such as `rounded-xl border-2 border-violet-500`.
- **Replace with.** `border border-line` at 1px, or no border and a surface one step away from the page.

### Blur with nothing to separate (`glassmorphism`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Blur can set a floating control apart from a moving scene behind it, at a rendering cost. On a surface that sits still over a plain background, only the cost is left.

- **Spot it.** More than 2 `backdrop-filter: blur()` or `backdrop-blur-*` elements on a route or in a file, or any blur on a translucent card, panel, or button that doesn't float. The scanner counts the declarations per file.
- **Replace with.** Opaque surface tokens. At most 2 blur layers per route, each on a layer that floats over scrolling content.
- **Keep it when** the background changes beneath the layer, as with a sticky header.

### Accent stripe down one side (`side-tab`)

Tier: Reflex · Check: Source · Priority: 4

Readers know this stripe from callouts and error boxes. On a pricing card or a testimonial they look for a message that isn't there.

- **Spot it.** A `border-left` or `border-inline-start` of 3px or more in an accent color on a card or a list item, such as `border-l-4`.
- **Replace with.** No stripe. Surface, spacing, and title already show where the card begins.
- **Keep it when** the stripe marks a status or a warning, as on a failed job or an overdue invoice, and the text says so too.

### Hairline plus floating shadow (`gpt-thin-border-wide-shadow`)

Tier: Reflex · Check: Source · Priority: 4

The hairline is crisp and the shadow is soft. Next to each other, both lose, and the edge turns smudgy.

- **Spot it.** A light 1px border and a `box-shadow` with about 16px of blur or more on the same element, such as `border shadow-xl`.
- **Replace with.** Either the border or the shadow token, not both. Take each away in turn and keep the one that still sets the card apart on this background.

### Striped gradient fill (`repeating-stripes-gradient`)

Tier: Reflex · Check: Source · Priority: 4

Fine bands can shimmer while the page scrolls, and they compete with any text on top.

- **Spot it.** A `repeating-linear-gradient()`, `repeating-radial-gradient()`, or `repeating-conic-gradient()` as a background.
- **Replace with.** The surface token. A texture is fine when the design system names it and says what it is for.

### Corners too round for the box (`over-round`)

Tier: Judgment · Check: Judgment · Priority: 4

On a small card, a large curve uses up the corners where text and buttons would sit, and the card turns into a capsule.

- **Spot it.** A radius out of proportion to its card, such as 40px on a card 160px wide, so that the curve crowds or clips the content. The scanner lists pixel radii of 32px or more for review, except pill values such as 999px.
- **Replace with.** A corner radius of about 4 to 12px for most cards, larger only on large ones, with enough padding to keep the content clear of the curve.

### SVG drawing that looks like a draft (`sketchy-svg`)

Tier: Judgment · Check: Judgment · Priority: 4

It reads as a placeholder that somebody forgot to replace.

- **Spot it.** An inline SVG figure, animal, or scene with awkward proportions, uneven strokes, or missing detail, often a handful of hand-written paths and basic shapes.
- **Replace with.** A finished illustration, a photograph, or a view of the product. With none of them at hand, the layout does without a picture.

## Typography

### Eyebrow line over a section title (`kicker-above-heading`)

Tier: Reflex · Check: Source · Priority: 4

Read the page without it. When nothing is missing, it was decoration.

- **Spot it.** A short, small line right before an `h1`, `h2`, or `h3`, often uppercase, letter-spaced, or in the accent color, such as "Pricing" over "Plans and pricing".
- **Replace with.** No label. When the title can't stand alone, write one that can, such as "Plans for nonprofits".

### Announcement pill over the hero title (`hero-eyebrow-chip`)

Tier: Reflex · Check: Source · Priority: 4

The announcement gets a prominent spot before the offer, even when it has little to do with the visitor's decision.

- **Spot it.** A pill or badge with a few words, such as "Now in beta" or "v2 is here", right before the hero `h1`.
- **Replace with.** No pill. Where a release changes the offer, the title or the action says so, such as "Join the private beta". Other news belongs in the changelog.

### Control labels under 12px (`undersized-ui-text`)

Tier: Floor · Check: Source + Render · Priority: 2

Menus, buttons, and form labels are read at a glance, often on a phone in one hand.

- **Spot it.** Navigation items, buttons, form labels, or footer links set below 12px.
- **Replace with.** 14px or more for anything people operate, checked in the real typeface. The 12px limit is this skill's own. WCAG sets no minimum font size.

### Reading text under 12px (`tiny-text`)

Tier: Floor · Check: Source + Render · Priority: 2

Very small notes get skipped, along with the price or the condition that was put there.

- **Spot it.** Body copy or supporting text below about 12px, often in captions, legal notes, and table footers.
- **Replace with.** A type scale built on 16px. Notes and captions sit a step or two below the base, never under 12px. Consider a larger base for a face with a small x-height, and judge it on a real phone and a large screen.

### Line height too small for paragraphs (`tight-leading`)

Tier: Floor · Check: Source + Render · Priority: 2

A long paragraph turns into a gray block, and readers slip into the wrong row.

- **Spot it.** Body text of several lines with a `line-height` far below 1.5, such as 1.2 or `leading-tight`. The render gate reports ratios under 1.3 and counts `normal` as 1.2.
- **Replace with.** `line-height: 1.5` for running text. Wide columns and faces with a large x-height take a little more, short captions a little less.

### Paragraph with a lonely last word (`straggler`)

Tier: Reflex · Check: Source · Priority: 3

In a narrow card, one word can add a whole line of height.

- **Spot it.** Paragraph styles that don't set `text-wrap: pretty`, and on the rendered page a final line with one word in it. The scanner only reports a project that uses `pretty` nowhere, so check the page as well.
- **Replace with.** `text-wrap: pretty` (`text-pretty`) in the base paragraph style. Where the word still stands alone, make the column a little wider or narrower.

### Title that wraps badly (`unbalanced-heading`)

Tier: Reflex · Check: Source · Priority: 3

A title is the largest type around, so a lonely word on its second line is hard to overlook.

- **Spot it.** Heading styles that don't set `text-wrap: balance`, and on the rendered page a last line far shorter than the others. The scanner only reports a project that uses `balance` nowhere.
- **Replace with.** `text-wrap: balance` (`text-balance`) in the base heading style, then a look at narrow widths.

### Type levels too close together (`flat-type-hierarchy`)

Tier: Reflex · Check: Source + Render · Priority: 3

People skim by jumping from title to title. Here nothing stands out to jump to.

- **Spot it.** Headings within a few pixels of the body size at about the same weight. The render gate compares typical sizes: it reports `h2`, or `h3` on a page without `h2`, under 1.2 times the paragraph size when the weights differ by less than 100.
- **Replace with.** A larger step of the fluid type scale for each heading level. Where the size has to stay, a bolder weight or more room above does the same job.

### Icon in a tinted square on top of a card (`icon-tile-stack`)

Tier: Reflex · Check: Source · Priority: 3

The tile outweighs the words below it, although the icon rarely says more than they do.

- **Spot it.** A rounded, tinted box of about 40px to 48px with an icon in it, placed straight above a card's heading.
- **Replace with.** The title by itself, or a small icon on the same line when it helps people find the card again.

### Big italic serif title (`italic-serif-display`)

Tier: Reflex · Check: Source · Priority: 3

It borrows the voice of a magazine, whether or not the product speaks like one.

- **Spot it.** A serif heading at display size with `font-style: italic`, on the full line or on a single word.
- **Replace with.** The upright display style from the Design Plan, the same from the first word to the last.

### Hero title that crowds out the offer (`oversized-h1`)

Tier: Reflex · Check: Source + Render · Priority: 3

On a laptop, the visitor sees a slogan and has to scroll to learn what is for sale and where to click.

- **Spot it.** A hero `h1` of more than eight words at display size, or a hero whose title, lede, or main action falls below the first screen. The render gate reports each of the three that ends below y = 800 at 1280x800.
- **Replace with.** Fewer words first, then a smaller step of the display scale, until title, lede, and action share one laptop screen.

### Letters set too tight (`extreme-negative-tracking`)

Tier: Reflex · Check: Source · Priority: 3

Below a certain point, pairs such as `rn` and `cl` can be mistaken for other letters, and small sizes make it worse.

- **Spot it.** `letter-spacing` of about `-0.03em` or tighter, or `tracking-tighter`, above all on headings that scale down on phones.
- **Replace with.** `-0.02em` to `0` for display text, checked at the smallest size the heading reaches.

### Typeface nobody chose (`overused-font`)

Tier: Reflex · Check: Source · Priority: 3

A typeface that came with the starter template is not a decision. Visitors know it from many other sites, and it tells them nothing here.

- **Spot it.** Inter or Geist as the main typeface with no reason from the brand, or display headings in Space Grotesk, Roboto, Poppins, Open Sans, or Lato. The scanner reads `font-family` declarations, Google Fonts URLs, `next/font` imports, and `@fontsource` packages.
- **Replace with.** A family picked for this subject and this amount of reading, with a one-line reason in the Design Plan.
- **Keep it when** it is the brand's own typeface and fits the job, even when the brand is new. Note it in the Design Plan.

### Levels that blur together (`single-font`)

Tier: Judgment · Check: Judgment · Priority: 3

Blur a screenshot. When titles, labels, and paragraphs turn into the same gray shapes, the page has no levels.

- **Spot it.** One family for headings, body, and labels, on a page where the levels can't be told apart at a glance. One family alone is no finding.
- **Replace with.** Larger steps in the type scale, and more room before each title. A second typeface is rarely what was missing.

### Paragraphs in capitals (`all-caps-body`)

Tier: Reflex · Check: Source · Priority: 3

A long passage in capitals can sound like shouting.

- **Spot it.** `text-transform: uppercase` or the `uppercase` class on a paragraph, or on any text that runs over several lines.
- **Replace with.** The paragraph's normal capitalization. Short headings and labels are a separate question, see `monospace-and-tracked-caps-costume`.

### Flush edges on running text (`justified-text`)

Tier: Reflex · Check: Source · Priority: 3

In a narrow column few words share a line, so the spaces stretch, and white rivers run down the paragraph.

- **Spot it.** `text-align: justify` or the `text-justify` class on body text.
- **Replace with.** `text-align: start`. A layout that must have both edges flush also needs the right `lang`, `hyphens: auto`, and a check between the breakpoints as well as at them.

### Spaced-out paragraphs (`wide-tracking`)

Tier: Reflex · Check: Source · Priority: 3

Compare the paragraph with a copy at normal spacing. Look for earlier line breaks and letters that no longer read as a word.

- **Spot it.** Positive `letter-spacing`, or `tracking-wide` and wider classes, on paragraphs.
- **Replace with.** `tracking-normal` on prose. For short labels, see `monospace-and-tracked-caps-costume`.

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

### Picture made of primitives (`shape-assembled-illustration`)

Tier: Reflex · Check: Source · Priority: 4

Circles and rounded blocks could stand for any company, so visitors learn nothing about this one.

- **Spot it.** An SVG scene with 8 or more circles, rectangles, or other primitives and 2 or fewer paths, or the same thing built from positioned elements.
- **Replace with.** A picture only this product could show: its screen, its workshop, its goods, or a drawing made for it.

### Polygon cut-out on a photo (`organic-clip-path`)

Tier: Reflex · Check: Source · Priority: 4

The corners of the polygon stay visible, and at another aspect ratio they can cut into the subject.

- **Spot it.** An image with a `clip-path: polygon()` of 8 or more points, or with a blob-shaped mask.
- **Replace with.** A rectangular crop. A cut-out that the design really needs comes from an image editor, exported with transparency.

### Photo lost behind its own tint (`buried-raster`)

Tier: Reflex · Check: Source · Priority: 4

The visitor downloads a photo and sees a flat dark box.

- **Spot it.** A layer with an opacity of about 0.8 or more on top of an image, such as `absolute inset-0 bg-black/90`.
- **Replace with.** A tint at 0.4 opacity or less, or a gradient that darkens only the part behind the text, with the text's contrast measured afterwards. A photo that adds nothing goes.

### Missing or temporary image source (`broken-image`)

Tier: Floor · Check: Source + Render · Priority: 1

The page may show a broken icon, a gray placeholder, or a perfectly loaded photo that has nothing to do with the product.

- **Spot it.** An `<img>` with neither `src` nor `srcset`, with `src=""` or `src="#"`, or pointing at a placeholder service (`placehold.co`, `placeholder.com`, `picsum.photos`, `dummyimage.com`). The render gate scrolls through the page, then reports images where `!img.complete || img.naturalWidth === 0`.
- **Replace with.** The real file, seen on the rendered page after scrolling. No file yet means no `<img>`, and a layout that doesn't wait for one.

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
