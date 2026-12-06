/**
 * ui-slop-guard: flat ESLint config for JSX/TSX UI code.
 *
 * Usage, in eslint.config.mjs, after your parser config (typescript-eslint for .tsx):
 *
 *   import slopGuard from "./eslint.slop-guard.mjs";
 *   export default [...yourConfigs, ...slopGuard];
 *
 * Requires: eslint >= 9 and eslint-plugin-jsx-a11y.
 *
 * Every no-restricted-syntax message names the ui-slop-guard pattern id, its tier,
 * and the replacement to write, so an agent reading the lint output knows what to
 * emit instead. Inline `eslint-disable` comments are turned off for UI files:
 * fix the finding, or waive a Reflex pattern in DESIGN.md (`slop-allow: <id> <reason>`)
 * and narrow this config there. Delete `noInlineConfig` only in a legacy codebase
 * that already depends on inline disables.
 */

import jsxA11y from "eslint-plugin-jsx-a11y";

const UI_FILES = ["**/*.{jsx,tsx}"];

// Class strings live in className attributes and in class helpers such as cn() and cva().
const CLASS_SCOPES = [
  "JSXAttribute[name.name=/^(className|class)$/]",
  "CallExpression[callee.name=/^(cn|clsx|cva|cx|twMerge|tv)$/]",
];

/** One restricted-syntax entry per class scope and string node type. */
function classRule(regex, message) {
  return CLASS_SCOPES.flatMap((scope) => [
    { selector: `${scope} Literal[value=${regex}]`, message },
    { selector: `${scope} TemplateElement[value.raw=${regex}]`, message },
  ]);
}

/** Same check on JSX text and string literals (user-facing copy). */
function copyRule(regex, message) {
  return [
    { selector: `JSXText[value=${regex}]`, message },
    { selector: `JSXAttribute Literal[value=${regex}]`, message },
  ];
}

const restricted = [
  // Controls and states
  {
    selector: "JSXAttribute[name.name='href'][value.value=/^(#|javascript:.*)?$/]",
    message: "[dead-interactive-control] Floor. Link to a real route, or in Mockup mode render plain text instead of a link.",
  },
  {
    selector: "JSXAttribute[name.name='href'] > JSXExpressionContainer > Literal[value=/^#?$/]",
    message: "[dead-interactive-control] Floor. Link to a real route, or in Mockup mode render plain text instead of a link.",
  },
  {
    selector: "JSXOpeningElement[name.name=/^(div|span|li|p|section|article|td|tr)$/] > JSXAttribute[name.name='onClick']",
    message: '[div-onclick-control] Floor. Use <button type="button"> for actions or <a href="/route"> for navigation.',
  },
  {
    selector: "JSXOpeningElement[name.name='svg']:not(:has(JSXAttribute[name.name='viewBox'])):not(:has(JSXSpreadAttribute))",
    message: '[svg-and-synthetic-raster-slop] Floor. Add an explicit viewBox, e.g. viewBox="0 0 24 24".',
  },

  // Color, type, and decoration
  ...classRule("/\\bbg-clip-text\\b/", "[gradient-text] Reflex. Use one solid color token; get emphasis from size or weight."),
  ...classRule("/\\b(from|via|to)-(purple|violet|indigo|fuchsia)-\\d/", "[ai-color-palette] Reflex. Build the palette from the product's own OKLCH tokens (bg-accent, text-ink)."),
  ...classRule("/shadow-\\[-?([4-9]|\\d\\d)px_-?\\d+px_0/", "[hard-offset-shadow] Reflex. Use shadow-raised, a 1px border, or a surface step."),
  ...classRule("/\\btracking-tighter\\b/", "[extreme-negative-tracking] Reflex. Use tracking-tight (-0.015em) or tracking-normal."),
  ...classRule("/\\btext-\\[([0-9]|1[01])px\\]/", "[tiny-text] Floor. Use text-xs (13px) or larger from the type scale."),

  // Focus, motion, and viewport
  ...classRule(
    "/^(?!.*focus-visible:).*\\boutline-(none|hidden)\\b/",
    "[missing-or-fading-focus] Floor. Keep a visible ring: focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:transition-none.",
  ),
  ...classRule("/\\btransition-all\\b/", "[indiscriminate-hover-and-transition-all] Floor. Use transition-colors, or transition-[transform,opacity]."),
  ...classRule("/\\banimate-(ping|pulse|bounce)\\b/", "[pulsing-dot] Reflex. Use a static status dot with a text label; animate only real activity, behind motion-safe:."),
  ...classRule("/(^|\\s)((min|max)-)?h-screen\\b|\\bw-screen\\b/", "[legacy-viewport-and-safe-area] Floor. Use min-h-dvh or min-h-svh, and w-full instead of w-screen."),
  {
    selector: "Property[key.name=/^(height|minHeight|maxHeight|width)$/] > Literal[value=/\\b100v[hw]\\b/]",
    message: "[legacy-viewport-and-safe-area] Floor. Use 100dvh or 100svh for height and 100% for width.",
  },
  {
    selector: "Property[key.name='transition'] > Literal[value=/^all\\b/]",
    message: "[indiscriminate-hover-and-transition-all] Floor. Transition explicit properties: transform, opacity, color, background-color.",
  },
  {
    selector: "Literal[value=/cubic-bezier\\([^)]*(-0?\\.\\d|1\\.\\d*[1-9])/]",
    message: "[bounce-easing] Reflex. Use an ease-out curve without overshoot, e.g. cubic-bezier(0.2, 0, 0, 1), near 200ms.",
  },

  // Imagery and iconography
  {
    selector: "Literal[value=/placehold\\.co|placeholder\\.com|picsum\\.photos|dummyimage\\.com/]",
    message: "[broken-image] Floor. Use the real asset with a checked path, or a layout without the image.",
  },
  {
    selector: "ImportDeclaration[source.value=/^lucide-/] > ImportSpecifier[imported.name=/^(Sparkles?|Rocket|Zap|Bot|Wand2|WandSparkles)$/]",
    message: "[emoji-and-sparkle-iconography] Reflex. Use a domain-specific glyph from one icon family, or no icon.",
  },
  {
    selector: "JSXText[value=/[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/u]",
    message: "[emoji-and-sparkle-iconography] Reflex. Replace emoji icons and bullets with one icon family, or plain text.",
  },

  // Copy and proof
  ...copyRule(
    "/\\b(Sarah Chen|Mike Tanaka|John Doe|Jane Doe|Acme Corp|SmartFlow)\\b/",
    "[synthetic-social-proof] Floor. Use real, sourced proof (data-source or <cite>), or omit the testimonial.",
  ),
  ...copyRule(
    "/\\b(supercharge|world-class|enterprise-grade|next-generation|cutting-edge|game-changing|best-in-class|state-of-the-art)/i",
    "[marketing-buzzword] Reflex. Say what people can do with the product and what gets better, with a number where one exists.",
  ),
  {
    selector: "JSXText[value=/^\\s*(Submit|Learn More)\\s*$/]",
    message: '[implementation-jargon-and-stock-cta] Reflex. Use a verb + object CTA such as "Save changes" or "Create workspace".',
  },
];

export default [
  {
    files: UI_FILES,
    ...jsxA11y.flatConfigs.strict,
  },
  {
    files: UI_FILES,
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    rules: {
      "jsx-a11y/control-has-associated-label": "error",
      "jsx-a11y/no-autofocus": "error",
      "no-restricted-syntax": ["error", ...restricted],
    },
  },
];
