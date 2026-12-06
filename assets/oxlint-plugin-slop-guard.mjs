/**
 * ui-slop-guard: Oxlint JS plugin for UI code.
 *
 * Usage: copy this file and oxlint.slop-guard.json into one folder, such as tools/oxlint/, and
 * extend it from the root .oxlintrc.json:
 *
 *   { "extends": ["./tools/oxlint/oxlint.slop-guard.json"] }
 *
 * The config runs these rules and jsx-a11y on .jsx and .tsx files, reports unused disable
 * directives, and ignores eslint-disable comments. JS plugins run through the npm `oxlint`
 * package (tested with 1.96). In a legacy codebase that depends on eslint-disable comments,
 * delete `respectEslintDisableDirectives` from the config.
 *
 * Each rule is named after its ui-slop-guard pattern id, so `slop-guard(gradient-text)` in the
 * lint output names the catalog entry. Each message gives the tier and the replacement to write.
 * A Reflex pattern waived in DESIGN.md or .slop/log.json turns off in a root `overrides` entry:
 * `{ "files": ["**\/*.{jsx,tsx}"], "rules": { "slop-guard/<id>": "off" } }`, with `files` narrowed
 * to the waiver's target path when it has one. This file has no imports, so it runs from any folder.
 */

const CLASS_ATTRS = new Set(["className", "class"]);
const CLASS_HELPERS = new Set(["cn", "clsx", "cva", "cx", "twMerge", "tv"]);
// Props that render as text. URLs and asset paths stay out of the copy rules.
const TEXT_PROPS = new Set(["alt", "title", "placeholder", "label", "description", "aria-label"]);

// A focus indicator: an outline or ring utility under focus-visible:, focus:, or focus-within:.
// outline-offset, ring-offset, and the none/hidden/0 values draw nothing on their own.
const FOCUS_RING = /focus(-visible|-within)?:(outline|ring)(?!-(none|hidden|0|offset|transparent)\b)/;
// href values that go nowhere: empty, "#", or a javascript: URL.
const DEAD_HREF = /^(#?|\s*javascript:[\s\S]*)$/i;

const attrName = (node) => (node.name.type === "JSXIdentifier" ? node.name.name : null);
const keyName = (node) => (node.key.type === "Identifier" ? node.key.name : null);

function isClassScope(node) {
  if (node.type === "JSXAttribute") return CLASS_ATTRS.has(attrName(node));
  return node.type === "CallExpression" && node.callee.type === "Identifier" && CLASS_HELPERS.has(node.callee.name);
}

/** The outermost className attribute or class-helper call around `node`, or null. */
function classScopeOf(node) {
  let scope = null;
  for (let p = node.parent; p; p = p.parent) if (isClassScope(p)) scope = p;
  return scope;
}

function insideTextProp(node) {
  for (let p = node.parent; p; p = p.parent) if (p.type === "JSXAttribute" && TEXT_PROPS.has(attrName(p))) return true;
  return false;
}

/** Visitors that call `check(node, text)` for every string literal and template chunk. */
function strings(check) {
  return {
    Literal(node) {
      if (typeof node.value === "string") check(node, node.value);
    },
    TemplateElement(node) {
      check(node, node.value.raw);
    },
  };
}

/**
 * Tailwind class strings in className and class helpers. With `unless`, a match is dropped when any
 * string in the same class scope matches `unless`. Comments are not strings, so they never count.
 */
const classes = (re, unless) => (report) => {
  const hits = [];
  const exempt = new Set();
  return {
    ...strings((node, text) => {
      const scope = classScopeOf(node);
      if (!scope) return;
      if (unless?.test(text)) exempt.add(scope);
      if (re.test(text)) hits.push([node, scope]);
    }),
    "Program:exit"() {
      for (const [node, scope] of hits) if (!exempt.has(scope)) report(node);
    },
  };
};

/** User-facing copy: JSX text and text props. */
const copy = (re) => (report) => ({
  JSXText(node) {
    if (re.test(node.value)) report(node);
  },
  ...strings((node, text) => {
    if (re.test(text) && insideTextProp(node)) report(node);
  }),
});

const anyString = (re) => (report) => strings((node, text) => re.test(text) && report(node));

/** Inline style values such as style={{ minHeight: "100vh" }}. */
const styleValue = (keys, re, fix) => (report) => ({
  Property(node) {
    if (keys.has(keyName(node)) && node.value.type === "Literal" && typeof node.value.value === "string" && re.test(node.value.value)) report(node.value, fix);
  },
});

function isDeadHref(value) {
  if (!value) return false;
  if (value.type === "Literal") return typeof value.value === "string" && DEAD_HREF.test(value.value);
  if (value.type !== "JSXExpressionContainer") return false;
  const expr = value.expression;
  if (expr.type === "Literal") return typeof expr.value === "string" && DEAD_HREF.test(expr.value);
  if (expr.type !== "TemplateLiteral") return false;
  const head = expr.quasis[0].value.cooked ?? "";
  return (expr.expressions.length === 0 && DEAD_HREF.test(head)) || /^\s*javascript:/i.test(head);
}

const CLICK_ONLY_TAGS = new Set(["div", "span", "li", "p", "section", "article", "td", "tr"]);
const SPARKLE_ICONS = new Set(["Sparkle", "Sparkles", "Rocket", "Zap", "Bot", "Wand2", "WandSparkles"]);
const VIEWPORT_KEYS = new Set(["height", "minHeight", "maxHeight", "width"]);
const TRANSITION_KEYS = new Set(["transition"]);

/** id: { tier, fix, visit(report) }. `report(node, fix?)` overrides the fix for one case. */
const PATTERNS = {
  // Controls and states
  "dead-interactive-control": {
    tier: "Floor",
    fix: "Link to a real route, or in Mockup mode render plain text instead of a link.",
    visit: (report) => ({
      JSXAttribute(node) {
        if (attrName(node) === "href" && isDeadHref(node.value)) report(node.value);
      },
    }),
  },
  "div-onclick-control": {
    tier: "Floor",
    fix: 'Use <button type="button"> for actions or <a href="/route"> for navigation.',
    visit: (report) => ({
      JSXAttribute(node) {
        const el = node.parent;
        if (attrName(node) === "onClick" && el.name.type === "JSXIdentifier" && CLICK_ONLY_TAGS.has(el.name.name)) report(node);
      },
    }),
  },
  "svg-and-synthetic-raster-slop": {
    tier: "Floor",
    fix: 'Add an explicit viewBox, such as viewBox="0 0 24 24".',
    visit: (report) => ({
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "svg") return;
        if (!node.attributes.some((a) => a.type === "JSXSpreadAttribute" || attrName(a) === "viewBox")) report(node);
      },
    }),
  },

  // Color, type, and decoration
  "gradient-text": {
    tier: "Reflex",
    fix: "Use one solid color token; get emphasis from size or weight.",
    visit: classes(/\bbg-clip-text\b/),
  },
  "ai-color-palette": {
    tier: "Reflex",
    fix: "Build the palette from the product's own OKLCH tokens (bg-accent, text-ink).",
    visit: classes(/\b(from|via|to)-(purple|violet|indigo|fuchsia|pink|cyan)-\d/),
  },
  "hard-offset-shadow": {
    tier: "Reflex",
    fix: "Use shadow-raised, a 1px border, or a surface step.",
    // X or Y offset of 4px or more, then a 0 blur or no blur before the color.
    visit: classes(/shadow-\[(-?([4-9]|[1-9]\d+)(\.\d+)?px_-?[\d.]+(px)?|-?[\d.]+(px)?_-?([4-9]|[1-9]\d+)(\.\d+)?px)_(0(px)?[_\]]|[#a-z])/),
  },
  "extreme-negative-tracking": {
    tier: "Reflex",
    fix: "Use tracking-tight (-0.015em) or tracking-normal.",
    visit: classes(/\btracking-tighter\b/),
  },
  "tiny-text": {
    tier: "Floor",
    fix: "Use text-xs (13px) or larger from the type scale.",
    visit: classes(/\btext-\[([0-9]|1[01])px\]/),
  },

  // Focus, motion, and viewport
  "missing-or-fading-focus": {
    tier: "Floor",
    fix: "Keep a visible ring: focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:transition-none.",
    // The ring may sit in the same string, a sibling cn() argument, or another part of the attribute.
    visit: classes(/\boutline-(none|hidden|0)\b/, FOCUS_RING),
  },
  "indiscriminate-hover-and-transition-all": {
    tier: "Floor",
    fix: "Use transition-colors, or transition-[transform,opacity].",
    visit: (report) => ({
      ...classes(/\btransition-all\b/)(report),
      ...styleValue(TRANSITION_KEYS, /^all\b/, "Transition explicit properties: transform, opacity, color, background-color.")(report),
    }),
  },
  "pulsing-dot": {
    tier: "Reflex",
    fix: "Use a static status dot with a text label; animate only real activity, behind motion-safe:.",
    visit: classes(/\banimate-(ping|pulse|bounce)\b/),
  },
  "legacy-viewport-and-safe-area": {
    tier: "Floor",
    fix: "Use min-h-dvh or min-h-svh, and w-full instead of w-screen.",
    // Variant prefixes (md:, lg:) and the ! modifier count; max-w-screen-xl does not.
    visit: (report) => ({
      ...classes(/(^|[\s:!])((min|max)-)?[hw]-screen(?![\w-])/)(report),
      ...styleValue(VIEWPORT_KEYS, /\b100v[hw]\b/, "Use 100dvh or 100svh for height and 100% for width.")(report),
    }),
  },
  "bounce-easing": {
    tier: "Reflex",
    fix: "Use an ease-out curve without overshoot, such as cubic-bezier(0.2, 0, 0, 1), near 200ms.",
    visit: anyString(/cubic-bezier\([^)]*(-0?\.\d|1\.\d*[1-9])/),
  },

  // Imagery and iconography
  "broken-image": {
    tier: "Floor",
    fix: "Use the real asset with a checked path, or a layout without the image.",
    visit: anyString(/placehold\.co|placeholder\.com|picsum\.photos|dummyimage\.com/),
  },
  "emoji-and-sparkle-iconography": {
    tier: "Reflex",
    fix: "Use a domain-specific glyph from one icon family, or no icon.",
    visit: (report) => ({
      ImportDeclaration(node) {
        if (!node.source.value.startsWith("lucide-")) return;
        for (const s of node.specifiers) if (s.type === "ImportSpecifier" && SPARKLE_ICONS.has(s.imported.name)) report(s);
      },
      JSXText(node) {
        if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(node.value)) report(node, "Replace emoji icons and bullets with one icon family, or plain text.");
      },
    }),
  },

  // Copy and proof
  "synthetic-social-proof": {
    tier: "Floor",
    fix: "Use real, sourced proof (data-source or <cite>), or omit the testimonial.",
    visit: copy(/\b(Sarah Chen|Mike Tanaka|John Doe|Jane Doe|Acme Corp|SmartFlow)\b/),
  },
  "marketing-buzzword": {
    tier: "Reflex",
    fix: "Say what people can do with the product and what gets better, with a number where one exists.",
    visit: copy(/\b(supercharge|world-class|enterprise-grade|next-generation|cutting-edge|game-changing|best-in-class|state-of-the-art|seamless|unlock|reshape|empower|frictionless)/i),
  },
  "implementation-jargon-and-stock-cta": {
    tier: "Reflex",
    fix: 'Use a verb + object CTA such as "Save changes" or "Create workspace".',
    visit: (report) => ({
      JSXText(node) {
        if (/^\s*(Submit|Learn More)\s*$/.test(node.value)) report(node);
      },
    }),
  },
};

export default {
  meta: { name: "slop-guard" },
  rules: Object.fromEntries(
    Object.entries(PATTERNS).map(([id, { tier, fix, visit }]) => [
      id,
      {
        meta: { type: "problem", docs: { description: `${tier}. ${fix}` } },
        create(context) {
          return visit((node, message = fix) => context.report({ node, message: `${tier}. ${message}` }));
        },
      },
    ]),
  ),
};
