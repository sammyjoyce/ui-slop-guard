# Accessibility, interactivity, and copy gates

Read this file in Pass 2, before you write markup and copy. It covers WCAG 2.2 AA semantics and operability, Potemkin controls and fake app states, copy and social proof, and scaffold residue.

Contents: semantics and operability, controls and states, copy, proof and provenance, scaffold residue.

## Copy stance

Write every string from the end user's task. Name the thing they act on and what changes for them. Proof is real or absent: during pre-flight, ask once for real metrics, customer quotes, logos, and screenshots. If the user has none, the page has no testimonials, logo strip, metric row, or activity feed. A real metric carries its source in the markup: a `data-source` attribute or a `<cite>`. The scanner then accepts it.

## Semantics and operability

### Div with click handler (`div-onclick-control`)

Tier: Floor · Check: Source + Render · Priority: 2

A clickable `div` cannot be reached with Tab or activated with Enter or Space, and screen readers do not announce it as a control.

- **Spot it.** `<div onClick>`, `<span onClick>`, or `<li onClick>` (also `@click`, `on:click`, `onclick`) used as a control without native `<button>` or `<a>` semantics. The render gate flags elements with `cursor: pointer` that are not native controls and have no `role` or `tabindex`.
- **Replace with.** A native `<button type="button">` for actions or `<a href="/route">` for navigation, styled as needed.

### Missing or fading focus (`missing-or-fading-focus`)

Tier: Floor · Check: Source + Render · Priority: 2

Keyboard users lose their place when focus has no visible indicator, or when the indicator fades in late.

- **Spot it.** `outline-none` or `focus:outline-none` without a `:focus-visible` indicator of 3:1 contrast or more; a focus ring that fades in through a transition (`transition` or `transition-all` with `focus-visible:ring-*`); or a tooltip whose keyboard focus delay matches the 800 to 1000ms hover delay. The render gate tabs through 15 controls and checks each indicator.
- **Replace with.** An instant `:focus-visible` ring at 3:1 contrast or more (`outline: 2px solid var(--color-focus); outline-offset: 2px; transition: none`, or `focus-visible:outline-2 focus-visible:transition-none`), and tooltips that open on keyboard focus with a 0ms delay.

### Unlabeled control and generic alt (`unlabeled-control-and-generic-alt`)

Tier: Floor · Check: Source + Render · Priority: 2

A placeholder is not a label, an icon button without a name is silent, and "image" tells a screen reader user nothing.

- **Spot it.** `<input>`, `<select>`, or `<textarea>` that relies on `placeholder` without a `<label>` or `aria-label`; icon-only buttons or links with no accessible name; a missing `<html lang="...">`; or generic `alt` text (`"image"`, `"hero image"`, `"screenshot"`, `"photo"`).
- **Replace with.** A programmatic `<label for>` on every form control, `aria-label` or `sr-only` text on icon buttons, `<html lang="en">` (or the page language), and `alt` text that says what the image shows, or `alt=""` for decorative images.

### Untrapped or obscured focus (`untrapped-or-obscured-focus`)

Tier: Floor · Check: Render · Priority: 2

A custom modal that leaks focus, or a sticky bar that hides the focused element, strands keyboard users (WCAG 2.4.11 Focus Not Obscured).

- **Spot it.** A custom modal or drawer that does not trap Tab, close on Escape, or return focus to its trigger; or a focused element entirely covered by a sticky header or banner. The scanner flags `role="dialog"` on a `div` with no known focus-trap primitive, except on a nonmodal popover. The render gate checks each focused element for cover.
- **Replace with.** For modals, native `<dialog>` with `showModal()` or a tested primitive (Radix, React Aria, Headless UI). The Popover API doesn't trap focus, so it is for nonmodal content. Also `html { scroll-padding-top: var(--banner-height); }`.

### Unconditional motion (`unconditional-motion`)

Tier: Floor · Check: Source + Render · Priority: 2

Motion that ignores the reduced-motion setting can make people sick, and WCAG 2.2.2 requires a way to pause, stop, or hide nonessential motion that starts by itself, lasts more than five seconds, and runs beside other content.

- **Spot it.** `@keyframes`, `animate-*` classes, scroll reveals, or auto-rotating carousels with no `@media (prefers-reduced-motion: reduce)` handling in the file or a global reset in the project, and auto-moving content with no visible pause control. The render gate looks for infinite animations that still run under `reducedMotion: 'reduce'`.
- **Replace with.** Decorative motion gated behind `@media (prefers-reduced-motion: no-preference)` or the `motion-safe:` variant, a global reduced-motion reset (see `assets/tailwind-v4-closed-theme.css`), and a visible pause control for anything that moves by itself.

### Color-only error state (`color-only-error-state`)

Tier: Floor · Check: Source + Render · Priority: 2

An error shown only as a red border is invisible to color-blind users and silent to screen readers.

- **Spot it.** Form errors shown only through red borders or red text, with no icon, no text explanation, and no `aria-describedby` or `aria-errormessage` binding. The scanner flags inputs with error-colored classes and no description binding.
- **Replace with.** An icon plus specific recovery copy ("Enter a date after today") in an element whose `id` the input references with `aria-describedby`, and `aria-invalid="true"` on the input.

### Gap in the heading levels (`skipped-heading`)

Tier: Floor · Check: Source + Render · Priority: 2

People who move through a page by heading level may take a jump from `h2` to `h4` for a section they missed.

- **Spot it.** A heading that is two or more levels deeper than the one before it, for example an `h4` right after an `h2`. The render gate runs axe `heading-order`.
- **Replace with.** The level that the nesting calls for. When it looks too big there, change its style and keep its number.

## Controls and states

### Errors in the browser console (`script-error`)

Tier: Floor · Check: Render · Priority: 1

An exception stops the code that was running. Whatever it would have set up next, such as a menu or a form, may never work.

- **Spot it.** Uncaught exceptions and `console.error` messages, from the first load to the end of the check.
- **Replace with.** A fix where the stack trace points, not an error that is caught and ignored. Then reload and use the control that was affected, before any visual work.

### Dead interactive control (`dead-interactive-control`)

Tier: Floor · Check: Source + Render · Priority: 1

Links and buttons that go nowhere tell the user the page works when it does not.

- **Spot it.** `<a href="#">`, `<a href="">`, `javascript:void(0)`, a `<button>` with no `type="submit"` and no handler, search or filter inputs wired to nothing, social links to a bare domain (`https://twitter.com`), or `disabled` buttons with no visible reason.
- **Replace with.** The fidelity mode made explicit. In Mockup mode, omit unbuilt controls or render them as plain text. In Prototype mode, wire working state or routes, or show an explicit system-boundary message beside the control.

### Potemkin form submit (`potemkin-form-submit`)

Tier: Floor · Check: Source + Judgment · Priority: 1

A form that shows "Sent!" without sending anything lies to the user.

- **Spot it.** A submit handler that calls `preventDefault()` and then shows `"Sent!"`, `"Subscribed!"`, `"Thanks"`, or `"Reserved!"` (or sets a success flag) with no request, persistence, or state change behind it.
- **Replace with.** Real persistence (a `fetch` to the API, local storage, or IndexedDB), or `data-endpoint=""` on the form plus an honest boundary state such as "This prototype does not send messages yet."

### Redundant celebratory toast (`redundant-celebratory-toast`)

Tier: Reflex · Check: Judgment + Source · Priority: 4

A toast that repeats what the control already shows adds noise and steals focus.

- **Spot it.** A toast (`"Saved!"`, `"Toggled!"`, `"Updated!"`) fired for an inline change the user already sees on the control itself.
- **Replace with.** A silent inline state change on the control. Toasts stay for background async completions, effects in another view, and errors.

### Decorative state theater (`decorative-state-theater`)

Tier: Floor · Check: Source + Judgment · Priority: 1

Generic spinners, empty states, and apologies tell the user nothing about what happened or what to do.

- **Spot it.** Bare spinners with no label, `"No data available"` empty states with no cause or next action, `"Oops!"` or `"Something went wrong"` errors, or generic skeletons unrelated to the real content layout.
- **Replace with.** Loading states that name what is loading ("Loading invoices"), empty states that distinguish first run from filtered-empty and give the one action that fills them ("Import your first CSV", "Clear filters"), and error states that name what failed and how to fix it in plain, unapologetic language.

### Bolted-on AI chat (`bolted-on-ai-chat`)

Tier: Reflex · Check: Source + Judgment · Priority: 3

A floating chat bubble stands in for product design and hides what the product can do.

- **Spot it.** A floating bottom-right sparkle or bot button (`fixed bottom-* right-*` with `Sparkles`, `Bot`, or `MessageCircle`) that opens a blank `"Ask me anything..."` drawer as a substitute for product UX.
- **Replace with.** Domain-specific inline actions, structured filters, or contextual workflows built into the work surface.

## Copy

### One label repeated in a block (`repeated-container-text`)

Tier: Reflex · Check: Source · Priority: 4

Each slot on a card should answer a different question. Here the second and the third repeat the first answer.

- **Spot it.** One short string three or more times in the same card, such as "Draft" as the badge, the status line, and the button text. The scanner counts matches that stand close together in the source, so check that they belong to one card.
- **Replace with.** One place for the word. The button names its action ("Continue editing"), and the status line says since when, or goes.

### Too many em dashes (`em-dash-overuse`)

Tier: Reflex · Check: Source · Priority: 4

The dash lets a sentence run on without deciding how its parts relate. In bulk it marks a text as generated.

- **Spot it.** Two or more em dashes in one sentence, or a text in which most sentences have one. For example, `The export — CSV or PDF — runs nightly`.
- **Replace with.** A decision about the relation. Two thoughts become two sentences, an aside goes between commas or parentheses, and an explanation follows a colon.

### Claims without content (`marketing-buzzword`)

Tier: Reflex · Check: Source · Priority: 4

Put a competitor's name in, and the sentence still works. It says nothing about this product.

- **Spot it.** "Seamless", "frictionless", "unleash", "unlock", "empower", "revolutionize", "reshape", "best-in-class", "cutting-edge", "state-of-the-art", "game-changing", "blazing fast", and similar claims anywhere in the copy. The scanner's list is longer.
- **Replace with.** The result a customer gets, with a number where one exists, such as "Close the month in 2 days instead of 6".

### "Not X. Y." slogans (`aphoristic-cadence`)

Tier: Reflex · Check: Source · Priority: 4

The first half denies something nobody claimed, only to make the second half sound bigger.

- **Spot it.** "Not X. Y." pairs such as "Not another inbox. Just answers.", or "It's not X, it's Y", above all when a page repeats them. The scanner can flag a single pair, even on a page that never repeats the pattern.
- **Replace with.** What the product does, such as "Assigns overdue invoices to the account owner". A comparison earns its place where readers really confuse the two things.

### "Theater" as an insult (`theater-slop-phrase`)

Tier: Reflex · Check: Source · Priority: 4

The word passes a verdict and leaves out the evidence.

- **Spot it.** Phrases such as "security theater" or "productivity theater", or "performative" as a put-down.
- **Replace with.** What was done, what it failed to change, and how you can tell.

### Implementation jargon and stock CTA (`implementation-jargon-and-stock-cta`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Schema names and stock button pairs make users translate the interface.

- **Spot it.** Schema-level labels (`"Webhook config"` where users think `"Notifications"`); generic `"Submit"` buttons or the `"Get Started"` + `"Learn More"` pair; trailing `->` or `→` arrows on every button and link; or mismatched verbs across a flow (a `"Publish"` button followed by a `"Saved"` toast).
- **Replace with.** Specific verb + object CTAs (`"Save changes"`, `"Create workspace"`, `"Book a 20-minute demo"`) with the same action name used through the whole flow.

### Faux profundity and punctuation chrome (`faux-profundity-and-punctuation-chrome`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Slogan fragments and decorative punctuation sound deep and say nothing.

- **Spot it.** Choppy 3 to 6 word slogan fragments (`"Built differently."`), rhetorical hero questions (`"What if software understood you?"`), faux-insight lines (`"A quieter shift is underway"`), `WORD — fragment` labels, `A · B · C` middle-dot meta strings, and the secondary AI verbs `unlock`, `seamless`, `friction`, `clarity`, `quietly`, `silently`, `reshape`, `momentum`, and `empower`.
- **Replace with.** Complete, plain declarative sentences that explain a concrete user outcome ("Invoices match bank lines automatically, so month-end review takes one afternoon").

### Cross-section fact echo (`cross-section-fact-echo`)

Tier: Reflex · Check: Source + Judgment · Priority: 4

Repeating one fact everywhere pads the page and hides that there is little else to say.

- **Spot it.** The same fact, price, or metric printed in 4 or more sections; a section's final sentence restating its heading; a hero promise that the body never fulfills; or 3 sibling blurbs of mechanically equal length.
- **Replace with.** Each fact stated once, where it does real work, and copy lengths that follow the actual weight of the information.

## Proof and provenance

### Synthetic social proof (`synthetic-social-proof`)

Tier: Floor · Check: Source + Judgment · Priority: 1

Invented customers, metrics, and logos are fabrication, and users and regulators treat them that way.

- **Spot it.** Unsourced metrics (`"10,000+ teams"`, `"99.9% uptime"`, `"Trusted by 500+ companies"`), fake 5-logo press bars, fabricated activity feeds (`"Sarah Chen updated a document, 2m ago"`), and stock persona testimonials (`Sarah Chen`, `Mike Tanaka`, `Acme Corp`, `John Doe`, `Jane Doe`, `Nexus Inc`, `SmartFlow`).
- **Replace with.** Real proof gathered once during pre-flight, each metric marked with `data-source` or a `<cite>`. With no real proof, the page has no testimonials, logo strips, or activity feeds.

### Prompt context leakage (`prompt-context-leakage`)

Tier: Floor · Check: Source + Judgment · Priority: 1

Developer instructions echoed into the UI read as nonsense to users and expose how the page was made.

- **Spot it.** Build constraints echoed into badges, loaders, or disclaimers (`"AI-Powered · Zero Hallucination"`, `"Your files never leave your browser"` because client-side JS was requested, `"Fully responsive"`, `"Built with React"`), or `"Real services, no mocks"` in comments.
- **Replace with.** Copy written strictly from the end user's task, with architecture constraints kept in the code and the docs.

### Filler table and input data (`filler-table-and-input-data`)

Tier: Floor · Check: Source · Priority: 1

Filler values in inputs and tables pass for real records and get shipped.

- **Spot it.** Inputs or table cells filled with `John Doe`, `john@example.com`, `"Let's build something"`, or fake phone numbers (`555-0100`, `123-456-7890`) as values or fixture records, presented as live data.
- **Replace with.** Empty inputs with clear format hints in the label or description, and prototype fixtures that are realistic for the domain and consistent with each other (matching names, emails, and dates across views).

## Scaffold residue

### Scaffolding and token residue (`scaffolding-and-token-residue`)

Tier: Floor · Check: Source · Priority: 1

Builder leftovers and placeholder text tell users the page was never finished.

- **Spot it.** The `design-system-spacing` sub-check: raw `padding`, `margin`, or `gap` values, or arbitrary `p-[13px]`, that bypass `--space-*` tokens (runs with `--strict-tokens` or `"strictTokens": true` in `.slop/ignore.json`). Also: `/vite.svg` or `react.svg` favicons, `lovable-tagger` or `gptengineer.js`, `*.lovable.app`, `*.bolt.host`, or `*.v0.dev` metadata, `"Built with ❤️"` footers, `[Company Name]` or `[insert date]` legal placeholders, `lorem ipsum`, dead CSS from deleted sections, and narrative prompt-echo comments (`// As requested`, `// Real services, no mocks`).
- **Replace with.** `--space-*` tokens (`p-(--space-3)` or `padding: var(--space-3)`), the product's own favicon and metadata, real legal copy or a visible TODO the user approved, and code with scaffold scripts, placeholder brackets, dead CSS, and prompt-echo comments removed before completion.
