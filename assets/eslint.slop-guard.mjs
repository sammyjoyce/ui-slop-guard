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
// A string inside a helper call belongs to the helper scope only, so className={cn("x")}
// reports once.
const CLASS_ATTR = "JSXAttribute[name.name=/^(className|class)$/]";
const CLASS_HELPER = "CallExpression[callee.name=/^(cn|clsx|cva|cx|twMerge|tv)$/]";

/** Class-string selectors for `regex`. `scopeFilter` narrows both scopes, such as :not(:has(...)). */
function classSelectors(regex, scopeFilter = "") {
  return [
    `${CLASS_ATTR}${scopeFilter} Literal[value=${regex}]:not(${CLASS_HELPER} Literal)`,
    `${CLASS_ATTR}${scopeFilter} TemplateElement[value.raw=${regex}]:not(${CLASS_HELPER} TemplateElement)`,
    `${CLASS_HELPER}${scopeFilter} Literal[value=${regex}]`,
    `${CLASS_HELPER}${scopeFilter} TemplateElement[value.raw=${regex}]`,
  ];
}

function classRule(regex, message, scopeFilter = "") {
  return classSelectors(regex, scopeFilter).map((selector) => ({ selector, message }));
}

// User-facing copy: JSX text and the props that render as text. URLs and asset paths stay out.
const TEXT_PROPS = "JSXAttribute[name.name=/^(alt|title|placeholder|label|description|aria-label)$/]";

function copyRule(regex, message) {
  return [
    { selector: `JSXText[value=${regex}]`, message },
    { selector: `${TEXT_PROPS} Literal[value=${regex}]`, message },
    { selector: `${TEXT_PROPS} TemplateElement[value.raw=${regex}]`, message },
  ];
}

// A focus indicator: an outline or ring utility under focus-visible:, focus:, or focus-within:.
// outline-offset, ring-offset, and the none/hidden/0 values draw nothing on their own.
const FOCUS_RING = "/focus(-visible|-within)?:(outline|ring)(?!-(none|hidden|0|offset)\\b)/";
const HAS_NO_FOCUS_RING = `:not(:has(Literal[value=${FOCUS_RING}])):not(:has(TemplateElement[value.raw=${FOCUS_RING}]))`;

// href values that go nowhere: empty, "#", or a javascript: URL.
const DEAD_HREF = "/^(#?|\\s*javascript:[\\s\\S]*)$/i";
const HREF_EXPR = "JSXAttribute[name.name='href'] > JSXExpressionContainer";
const DEAD_LINK_MESSAGE = "[dead-interactive-control] Floor. Link to a real route, or in Mockup mode render plain text instead of a link.";

const restricted = [
  // Controls and states
  { selector: `JSXAttribute[name.name='href'] > Literal[value=${DEAD_HREF}]`, message: DEAD_LINK_MESSAGE },
  { selector: `${HREF_EXPR} > Literal[value=${DEAD_HREF}]`, message: DEAD_LINK_MESSAGE },
  { selector: `${HREF_EXPR} > TemplateLiteral[expressions.length=0][quasis.0.value.cooked=${DEAD_HREF}]`, message: DEAD_LINK_MESSAGE },
  { selector: `${HREF_EXPR} > TemplateLiteral[quasis.0.value.cooked=/^\\s*javascript:/i]`, message: DEAD_LINK_MESSAGE },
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
  ...classRule("/\\b(from|via|to)-(purple|violet|indigo|fuchsia|pink|cyan)-\\d/", "[ai-color-palette] Reflex. Build the palette from the product's own OKLCH tokens (bg-accent, text-ink)."),
  // X or Y offset of 4px or more, then a 0 blur or no blur before the color.
  ...classRule(
    "/shadow-\\[(-?([4-9]|[1-9]\\d+)(\\.\\d+)?px_-?[\\d.]+(px)?|-?[\\d.]+(px)?_-?([4-9]|[1-9]\\d+)(\\.\\d+)?px)_(0(px)?[_\\]]|[#a-z])/",
    "[hard-offset-shadow] Reflex. Use shadow-raised, a 1px border, or a surface step.",
  ),
  ...classRule("/\\btracking-tighter\\b/", "[extreme-negative-tracking] Reflex. Use tracking-tight (-0.015em) or tracking-normal."),
  ...classRule("/\\btext-\\[([0-9]|1[01])px\\]/", "[tiny-text] Floor. Use text-xs (13px) or larger from the type scale."),

  // Focus, motion, and viewport
  // The ring may sit in the same string, a sibling cn() argument, or another part of the attribute.
  ...classRule(
    "/\\boutline-(none|hidden|0)\\b/",
    "[missing-or-fading-focus] Floor. Keep a visible ring: focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:transition-none.",
    HAS_NO_FOCUS_RING,
  ),
  ...classRule("/\\btransition-all\\b/", "[indiscriminate-hover-and-transition-all] Floor. Use transition-colors, or transition-[transform,opacity]."),
  ...classRule("/\\banimate-(ping|pulse|bounce)\\b/", "[pulsing-dot] Reflex. Use a static status dot with a text label; animate only real activity, behind motion-safe:."),
  // Variant prefixes (md:, lg:) and the ! modifier count; max-w-screen-xl does not.
  ...classRule("/(^|[\\s:!])((min|max)-)?[hw]-screen(?![\\w-])/", "[legacy-viewport-and-safe-area] Floor. Use min-h-dvh or min-h-svh, and w-full instead of w-screen."),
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
    "/\\b(supercharge|world-class|enterprise-grade|next-generation|cutting-edge|game-changing|best-in-class|state-of-the-art|seamless|unlock|reshape|empower|frictionless)/i",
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
