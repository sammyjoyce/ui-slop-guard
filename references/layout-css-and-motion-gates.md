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

### Section numbers without a sequence (`numbered-section-labels`)

Tier: Reflex · Check: Source · Priority: 3

A number promises that order matters. When the sections could be shuffled, it sends people looking for a step they missed.

- **Spot it.** Two or more labels such as "04" and "05" next to section headings, usually small and in monospace.
- **Replace with.** The titles without numbers.
- **Keep it when** the order carries meaning, as in the steps of a tutorial.

### Card row with no end padding (`edge-flush-cards`)

Tier: Reflex · Check: Render · Priority: 3

The first card sticks to the side and the last one stops dead, so the row looks cut off by accident.

- **Spot it.** A horizontal scroller that, once scrolled to an end, leaves less than 1px between the outermost card and the scroller's inner edge.
- **Replace with.** Equal `padding-inline` on the scroller, and the same value in `scroll-padding-inline` so that snapping respects it.

### Element on top of text (`text-occlusion`)

Tier: Floor · Check: Render · Priority: 1

Somebody needed that sentence, and a header or a badge sits on it.

- **Spot it.** An opaque header, badge, image, or positioned element in front of readable text. With the page at scroll 0, the render gate asks `elementsFromPoint` near the corners and at the center of a text box.
- **Replace with.** Room reserved for whatever floats, such as `padding-top: var(--header-height)` under a fixed header, or another place for it.

### Lopsided two-column hero (`first-viewport-column-overflow`)

Tier: Reflex · Check: Render · Priority: 3

The short column ends, and beside the long one a blank field opens up, as if something had failed to load.

- **Spot it.** At desktop width, one hero column ends far lower than its neighbor, by more than 300px at 1440px.
- **Replace with.** Similar amounts of content side by side. Whatever is too long for the hero starts the next section at full width.

### Title detached from its text (`heading-rhythm`)

Tier: Reflex · Check: Render · Priority: 3

Distance decides what belongs together. With as much space under it as over it, a title reads like the end of the last section.

- **Spot it.** The gap over a heading is no larger than the gap under it.
- **Replace with.** More space before than after, such as `margin-block: var(--space-8) var(--space-3)`. Measure the result, because margins can collapse.

### Giant number as the opener (`hero-metric-layout`)

Tier: Judgment · Check: Judgment · Priority: 3

A figure without a source or a comparison only asks to be believed.

- **Spot it.** A display-size figure with a tiny caption, such as "4.2B events", and a row of smaller figures next to it.
- **Replace with.** One figure with its source and whatever makes it mean something: a period, a population, or a comparison. Without those, the page opens with what the product does.
- **Keep it when** the figure explains the product.

### Every feature in the same card (`identical-card-grids`)

Tier: Judgment · Check: Judgment · Priority: 3

The grid gives a side note as much room as the main reason to buy.

- **Spot it.** Three or more cards of one build: an icon, a heading, and a short line of text.
- **Replace with.** Features grouped by the decision they help with. A main point gets more room, and alternatives go into a table.

### One gap for everything (`monotonous-spacing`)

Tier: Reflex · Check: Source · Priority: 3

When a label is as far from its field as one form is from the next, people have to read to find out where a form ends.

- **Spot it.** A single gap or margin step, such as 24px, both inside groups and between them. The scanner reports a file with 8 or more spacing utilities when one step makes up more than 70% of them.
- **Replace with.** At least three steps with separate jobs: `--space-2` within a group, `--space-4` between related groups, and `--space-12` between sections.

### Box inside a box (`nested-cards`)

Tier: Reflex · Check: Source · Priority: 3

Two frames raise the question which of them is the object. On a phone, the inner one also has less width to work with.

- **Spot it.** An element with a border, shadow, or radius that contains another one with a border, shadow, or radius.
- **Replace with.** One frame per object. An invoice card, for example, keeps its outline, and its fields sit inside it as a plain definition list.

### Text column too wide (`line-length`)

Tier: Floor · Check: Render · Priority: 2

The longer the line, the longer the way back, and the easier it is to read the same line twice.

- **Spot it.** Running text with more than about 75 characters per line, mostly because no `max-width` is set. The render gate reports paragraphs and list items of three or more lines that average more than 75.
- **Replace with.** `max-width: 70ch` on the text itself, so that tables and images can stay wide. `ch` is the width of a zero, so count the characters in the real typeface at several screen widths. The target is 65 to 75.

### Content wider than its box (`text-overflow`)

Tier: Floor · Check: Render · Priority: 1

One long URL or a fixed-width table is enough to make a whole page slide sideways on a phone.

- **Spot it.** Text that leaves its box, an element wider than the viewport, or a page that scrolls sideways at phone width. The render gate reports visible elements whose right edge passes `innerWidth + 1` at 5 widths.
- **Replace with.** `overflow-wrap: break-word` on prose, `min-width: 0` on flex and grid children, and a scroll container of its own for a wide table. `overflow-wrap: anywhere` also lowers the element's min-content width, so use it for long URLs, hashes, and code.

### Menu cut off by its parent (`clipped-overflow-container`)

Tier: Floor · Check: Render · Priority: 1

The menu opens, and half of its options can't be seen or clicked.

- **Spot it.** A tooltip, popover, or open menu whose edge stops at the border of an ancestor with `overflow: hidden`.
- **Replace with.** No clipping where it isn't needed. Otherwise the popover API, which uses the browser's top layer, or a portal to `body`. `showModal()` is only for dialogs that really are modal.

### Content that needs a script to show up (`content-hidden-at-rest`)

Tier: Floor · Check: Render · Priority: 1

When the script fails or its trigger never fires, the visitor gets a blank section.

- **Spot it.** Text at `opacity: 0` or moved off screen after load, waiting for a scroll-reveal script.
- **Replace with.** Text that is visible at rest. The animation brings the hidden state in its first keyframe, starts when the element comes into view, and runs only inside `@media (prefers-reduced-motion: no-preference)`.

### Label too close to its border (`cramped-padding`)

Tier: Floor · Check: Render · Priority: 2

A label that nearly touches its frame looks as if the box were too small for it.

- **Spot it.** Buttons or cards with very little padding, such as 3px above and below a button's label. The render gate looks at filled or bordered boxes larger than 100x30 and reports text nearer to the edge than `max(8px, 0.5em)` inline or `max(4px, 0.3em)` block.
- **Replace with.** A step of the spacing scale, such as `px-4 py-2` or `var(--space-3)`. Buttons usually take about twice as much at the sides as above and below.

### No gutter on phones (`body-text-viewport-edge`)

Tier: Floor · Check: Render · Priority: 2

The text starts right at the glass, where a curved screen or a case can hide the first letters.

- **Spot it.** At 375px, running text less than 16px away from the left or right edge of the viewport.
- **Replace with.** `padding-inline: clamp(16px, 4vw, 48px)` on the content container, and no negative margin further down that cancels it. Narrower phones need the check too.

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

### Status dot that never rests (`pulsing-dot`)

Tier: Reflex · Check: Source · Priority: 4

Movement at the edge of vision is hard to ignore, and here it interrupts the reader again and again to say that all is well.

- **Spot it.** `animate-ping`, `animate-pulse`, or an endless keyframe animation on a small status dot.
- **Replace with.** A dot that stays still, with its meaning written beside it. It moves only for activity that people need to notice, such as a sync in progress.

### Fake text caret (`blinking-cursor`)

Tier: Reflex · Check: Render · Priority: 4

A caret means "type here". People click on it, and nothing happens.

- **Spot it.** A blinking `|` or `▍` after text that nobody can edit, often at the end of a typewriter effect. The scanner also reports `@keyframes blink` and `animate-blink`.
- **Replace with.** The finished sentence, shown at once, without a caret.
- **Keep it when** people can enter text at that point.

### Logo row on a conveyor belt (`marquee`)

Tier: Reflex · Check: Source · Priority: 4

A slow reader loses the name halfway through, and a fast one waits for the next.

- **Spot it.** A row of logos or text moved by an infinite `translateX` animation.
- **Replace with.** All of them at once, in a row that wraps, or a row that visitors scroll themselves. If it advances on its own, give it a visible pause button and let visitors move through the items.

### Overshoot on everyday motion (`bounce-easing`)

Tier: Reflex · Check: Source · Priority: 4

A wobble draws attention to the panel instead of the work behind it, and it does so at every close.

- **Spot it.** A `cubic-bezier()` with a y value below 0 or above 1, such as `cubic-bezier(0.34, 1.56, 0.64, 1)`, or a preset named after bounce, back, or elastic (`easeOutBack`, `elastic.out`).
- **Replace with.** A curve that slows into its end position, such as `cubic-bezier(0.2, 0, 0, 1)`, for about 200ms. Playful motion stays where it suits the product or the gesture.
