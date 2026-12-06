# Layout, CSS, and motion gates

Read this file in Pass 2, before you write markup and styles. It covers layout and space, viewport math, modern CSS mechanics, SVG geometry, and motion. The reduced-motion gate `unconditional-motion` lives with the accessibility gates, which you read in the same pass.

Contents: viewport math, layout and space, modern CSS and SVG, motion.

## Viewport math

Use these defaults unless the Design Plan states others.

- **Containers.** Cap the outer layout container at 1360px to 1520px: `max-inline-size: 1440px; margin-inline: auto; padding-inline: clamp(16px, 4vw, 48px)`. At 1920px, content gutters stay at 120px or more and column counts stay stable.
- **Measure.** Body text at 65 to 75 characters: `max-inline-size: 70ch`.
- **Viewport height.** Full-height sections use `min-block-size: 100dvh` (or `100svh` when the mobile toolbar must never cover content), never a bare `100vh`.
- **Width.** Full-bleed elements use `inline-size: 100%`. `html, body { overflow-x: clip; }` keeps stray overflow from scrolling the page sideways without breaking `position: sticky`.
- **Safe areas.** Fixed mobile chrome pads with `env(safe-area-inset-bottom)` and friends, and the page sets `viewport-fit=cover` only when it does so.
- **Sticky stack.** Store header heights in custom properties (`--banner-height`, `--header-height`). Secondary sticky bars use `top: var(--banner-height)`. `html { scroll-padding-top: var(--banner-height); }` keeps focused and anchored elements visible.
- **Z-index.** A token scale (`--z-base: 0; --z-sticky: 20; --z-overlay: 40; --z-modal: 50; --z-toast: 60`), referenced by name.
- **Fluid type.** Display sizes use `clamp()`, such as `clamp(2.25rem, 1.6rem + 2.8vw, 3.75rem)`, so headings shrink without breakpoints.

## Layout and space

### Tiny numbered section labels (`numbered-section-labels`)

Tier: Reflex · Check: Source · Priority: 3

Small numbers beside headings add clutter when there is no sequence to follow.

- **Spot it.** Labels such as "01", "02", and "03" beside section headings, often small and monospaced.
- **Replace with.** Section headings that stand alone, with the numbers removed.
- **Keep it when** the sections are steps or follow an order that matters.

### Cards flush against the scroller edge (`edge-flush-cards`)

Tier: Reflex · Check: Render · Priority: 3

Cards in a horizontal scroller touch its edge with no space around them.

- **Spot it.** In a horizontal scroller, the edge of the first or last card meets the edge of the scroller.
- **Replace with.** The same space at both ends with `padding-inline` and `scroll-padding-inline`.

### Text covered by another element (`text-occlusion`)

Tier: Floor · Check: Render · Priority: 1

An opaque layer covers readable text.

- **Spot it.** A sticky header, badge, image, or positioned element whose box overlaps a text box. The render gate tests text corners with `elementsFromPoint` at scroll 0.
- **Replace with.** The layer moved, or the text given clear space, such as `padding-top: var(--header-height)` under a fixed header.

### Unbalanced opening columns (`first-viewport-column-overflow`)

Tier: Reflex · Check: Render · Priority: 3

One opening column runs far below the other and leaves a large gap.

- **Spot it.** In a two-column hero at desktop width, one column ends far below the other (more than 300px at 1440px).
- **Replace with.** Rebalanced content, or the longer part moved below both columns.

### Heading closer to the previous section (`heading-rhythm`)

Tier: Reflex · Check: Render · Priority: 3

A heading sits closer to the block above it than to its own content.

- **Spot it.** The space above a heading is equal to or smaller than the space below it.
- **Replace with.** More space above the heading than below it, such as `margin-block: var(--space-8) var(--space-3)`.

### Hero metric layout (`hero-metric-layout`)

Tier: Judgment · Check: Judgment · Priority: 3

A huge number with a small label and a row of supporting stats is a stock landing-page template.

- **Spot it.** A display-size figure such as "10M+" with a small caption, next to smaller stats such as "99.9% uptime".
- **Replace with.** One sourced metric with the context that makes it mean something, or no metrics.
- **Keep it when** a metric helps explain the product.

### Identical card grids (`identical-card-grids`)

Tier: Judgment · Check: Judgment · Priority: 3

A grid of matching icon, heading, and text cards gives every point the same weight.

- **Spot it.** Three or more cards with the same shape and structure, each with an icon, a heading, and a short line of text.
- **Replace with.** Related ideas grouped, with a layout that varies when the content needs different treatment: a ranked list, a table, or one primary item with compact secondary items.

### Monotonous spacing (`monotonous-spacing`)

Tier: Reflex · Check: Source · Priority: 3

Equal gaps everywhere hide which items belong together.

- **Spot it.** One gap or margin value, such as 24px, used inside groups and between groups alike. The scanner flags files where one spacing step covers more than 70% of 8 or more spacing utilities.
- **Replace with.** A spacing scale with at least three roles: tight inside groups (`--space-2`), medium between related groups (`--space-4`), and wide between sections (`--space-12`).

### Nested cards (`nested-cards`)

Tier: Reflex · Check: Source · Priority: 3

Cards inside cards add visual noise and depth that the content does not need.

- **Spot it.** An element with a border, shadow, or radius inside another element with a border, shadow, or radius.
- **Replace with.** A flat hierarchy where spacing, type, and dividers (`divide-y`, `border-t`) separate content.

### Line length too long (`line-length`)

Tier: Floor · Check: Render · Priority: 2

Long lines make it hard to find the start of the next line.

- **Spot it.** Lines of body text longer than about 75 characters, often in a container with no `max-width`.
- **Replace with.** A measure of 65 to 75 characters, such as `max-width: 70ch`, then adjusted for the font, the content, and the screen.

### Content overflowing its container (`text-overflow`)

Tier: Floor · Check: Render · Priority: 1

Content spills outside its container or makes the page scroll sideways.

- **Spot it.** Text that runs past its box, an element wider than the viewport, or a page that scrolls sideways at phone width. The render gate checks every element against `innerWidth + 1` at 5 widths.
- **Replace with.** Wrapping text with `overflow-wrap: break-word`, flex and grid children that shrink with `min-width: 0`, and a scrolling region when the content needs one. Reserve `overflow-wrap: anywhere` for long URLs, hashes, and code strings, because it also lowers the element's min-content width.

### Clipped menus and popovers (`clipped-overflow-container`)

Tier: Floor · Check: Render · Priority: 1

A container cuts off a menu, tooltip, or popover that needs to extend past it.

- **Spot it.** An open menu or tooltip cut off at the edge of an ancestor with `overflow: hidden`.
- **Replace with.** Allowed overflow, or the layer rendered outside the clipping container, for example with a portal or the popover API.

### Content stuck waiting to appear (`content-hidden-at-rest`)

Tier: Floor · Check: Render · Priority: 1

Content stays hidden when its entrance animation does not run.

- **Spot it.** Text that stays at `opacity: 0` or off screen after load, waiting for a scroll-reveal script.
- **Replace with.** Content visible by default, with the animation layered on top inside `@media (prefers-reduced-motion: no-preference)`, so the page works when the animation fails.

### Cramped padding (`cramped-padding`)

Tier: Floor · Check: Render · Priority: 2

Text pressed against the edge of a button or card feels cramped.

- **Spot it.** Buttons or cards with only a few pixels of padding, such as 2px of vertical padding on a button. The render gate flags text in filled or bordered boxes larger than 100x30 that sits closer than `max(8px, 0.5em)` inline or `max(4px, 0.3em)` block to the edge.
- **Replace with.** Padding from the spacing scale (`px-4 py-2` or `var(--space-3)`) until the content separates from its container.

### Body text touching the page edge (`body-text-viewport-edge`)

Tier: Floor · Check: Render · Priority: 2

Paragraphs need space at the sides of the screen.

- **Spot it.** At phone width, body text that starts or ends at the edge of the viewport (a gutter under 16px at 375px).
- **Replace with.** Horizontal padding on the content container, checked to remain at narrow widths, such as `padding-inline: clamp(16px, 4vw, 48px)`.

## Modern CSS and SVG

### Indiscriminate hover and transition-all (`indiscriminate-hover-and-transition-all`)

Tier: Floor · Check: Source · Priority: 3

Animating every property makes layout jank, and hover effects on static cards suggest clicks that do nothing.

- **Spot it.** `transition: all` or `transition-all`; transitions or keyframes on layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`); hover lift or scale (`hover:-translate-y-1`, `hover:scale-105`) on static cards with no link or handler; or an inner `<img>` scaled on hover (`group-hover:scale-110`).
- **Replace with.** Explicit compositor-safe properties (`transition-property: transform, opacity, color, background-color, border-color`, or `transition-colors`), with hover states only on elements that respond to a click.

### Legacy viewport and safe area (`legacy-viewport-and-safe-area`)

Tier: Floor · Check: Source + Render · Priority: 1

`100vh` and `100vw` overflow on phones, where browser toolbars and scrollbars change the viewport.

- **Spot it.** Heroes sized in `100vh` (`h-screen`, `min-h-screen`) without a `dvh` or `svh` override; `width: 100vw` (`w-screen`); `overflow-x: hidden` instead of `clip` on `html, body`; or fixed bottom bars that ignore `env(safe-area-inset-*)`.
- **Replace with.** `min-h-dvh` or `min-h-svh`, `width: 100%`, `overflow-x: clip` on `html, body`, and `padding-bottom: max(var(--space-3), env(safe-area-inset-bottom))` on fixed mobile chrome.

### Bare 1fr and sticky collision (`bare-1fr-and-sticky-collision`)

Tier: Floor · Check: Source + Render · Priority: 1

Grid tracks that cannot shrink, headings that cannot wrap, and colliding sticky bars break layouts at the edges.

- **Spot it.** Image-bearing grid tracks in bare `1fr` (`grid-template-columns: 1fr 1fr`, `grid-cols-[1fr_1fr]`) instead of `minmax(0, 1fr)`; display headings without `overflow-wrap: break-word; min-width: 0`; two `position: sticky; top: 0` bars in one file; `position: absolute; top: 0` hidden radio inputs that make tabs jump the scroll; or arbitrary `z-index: 99999` values and `!important` stacks.
- **Replace with.** `minmax(0, 1fr)` tracks (Tailwind `grid-cols-2` already uses it), headings with `overflow-wrap: break-word; min-width: 0`, a `--z-*` token scale, `top: var(--banner-height)` on secondary sticky bars, and in-flow zero-size radios or `focus({ preventScroll: true })`.

### Physical direction lock (`physical-direction-lock`)

Tier: Reflex · Check: Source · Priority: 3

Physical left and right properties break layouts in right-to-left languages.

- **Spot it.** Hardcoded physical properties and utilities: `margin-left`, `padding-right`, `text-align: left`, `left: 0`, `ml-*`, `pr-*`, `left-*`, `text-left`, `rounded-l-*`, `border-r`. The scanner reports one count per file.
- **Replace with.** CSS logical properties: `margin-inline-start`, `padding-inline-end`, `text-align: start`, `inset-inline-start`, and the utilities `ms-*`, `pe-*`, `start-*`, `text-start`, `rounded-s-*`, `border-e`.
- **Keep it when** the direction is physical by meaning, such as a map control pinned to the screen's left edge.

### SVG and synthetic raster slop (`svg-and-synthetic-raster-slop`)

Tier: Floor · Check: Source + Render · Priority: 1

An SVG without a viewBox cannot scale, overlapping labels are unreadable, and synthetic renders signal fake product imagery.

- **Spot it.** Inline `<svg>` canvases without `viewBox`, or with `<text>` bounding boxes that overlap; or AI-generated rasters with a waxy plastic sheen, garbled text inside the image, melted geometry, or illustration styles that clash across sections.
- **Replace with.** An explicit `viewBox` on every SVG, text boxes with zero overlap (checked by the render gate), and real product screenshots or cohesive licensed photography in place of synthetic renders.

## Motion

Every motion entry below also falls under `unconditional-motion`: decorative motion runs only inside `@media (prefers-reduced-motion: no-preference)` (`motion-safe:`), and auto-moving content pauses on hover and focus.

### Pulsing status dot (`pulsing-dot`)

Tier: Reflex · Check: Source · Priority: 4

A pulsing dot draws attention even when nothing changes.

- **Spot it.** The `animate-ping` or `animate-pulse` class, or an infinite keyframe animation, on a small status dot.
- **Replace with.** A static status dot with a text label. Motion stays for activity that matters, such as a sync in progress.

### Decorative blinking cursor (`blinking-cursor`)

Tier: Reflex · Check: Render · Priority: 4

A blinking cursor makes ordinary text look editable or like a terminal.

- **Spot it.** A blinking caret, such as `|` or `▍`, after static text, often at the end of a typewriter effect. The scanner also flags `@keyframes blink` and `animate-blink` classes.
- **Replace with.** Static copy with the full text visible at once.
- **Keep it when** people can type in that place.

### Auto-scrolling marquee (`marquee`)

Tier: Reflex · Check: Source · Priority: 4

Auto-scrolling text or logos make people read at the pace of the page.

- **Spot it.** An infinite `translateX` keyframe animation on a row of logos or text.
- **Replace with.** A static row, or a scrollable row with visible controls that let people pause and browse.

### Bounce or elastic easing (`bounce-easing`)

Tier: Reflex · Check: Source · Priority: 4

A dialog that bounces or overshoots makes a routine action feel fussy.

- **Spot it.** A `cubic-bezier()` with a y value below 0 or above 1, such as `cubic-bezier(0.34, 1.56, 0.64, 1)`, or a bounce or elastic easing preset (`easeOutBack`, `elastic.out`).
- **Replace with.** An ease-out curve with no overshoot, such as `cubic-bezier(0.2, 0, 0, 1)`, with the transition near 200ms. Playful motion stays for moments that suit the product.
