#!/usr/bin/env node
// slop-render-gate.mjs
// Multi-viewport Playwright/Puppeteer + axe + keyboard render gate for ui-slop-guard.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  SKILL_DIR,
  loadRegistry,
  findProjectRoot,
  loadProjectConfig,
  findWaiver,
  normalizeTarget,
  makeFinding,
  sortFindings,
  formatReport,
  summarize,
  isEntryPoint,
} from "./slop-source-scan.mjs";

const TOOL_NAME = "slop-render-gate";
const TOOL_VERSION = 1;
const INSTALL_CMD = "npm i -D playwright @axe-core/playwright && npx playwright install chromium";
const DEFAULT_VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];
const VALID_MODES = new Set(["persuade", "operate", "read"]);
const VALID_FAIL_ON = new Set(["floor", "reflex"]);
const SETTLE_MS = 600;
const DEFAULT_CAP_PER_ID = 8;
const DIV_ONCLICK_CAP = 10;
const KEYBOARD_WALK_LIMIT = 15;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// Mapped axe rules tagged `best-practice` rather than wcag2* in axe-core.
const AXE_EXTRA_RULES = ["heading-order", "empty-heading", "image-redundant-alt"];
const AXE_RULE_MAP = {
  "color-contrast": "low-contrast",
  "heading-order": "skipped-heading",
  "empty-heading": "skipped-heading",
  label: "unlabeled-control-and-generic-alt",
  "select-name": "unlabeled-control-and-generic-alt",
  "button-name": "unlabeled-control-and-generic-alt",
  "link-name": "unlabeled-control-and-generic-alt",
  "image-alt": "unlabeled-control-and-generic-alt",
  "input-image-alt": "unlabeled-control-and-generic-alt",
  "html-has-lang": "unlabeled-control-and-generic-alt",
  "html-lang-valid": "unlabeled-control-and-generic-alt",
  "aria-input-field-name": "unlabeled-control-and-generic-alt",
  "svg-img-alt": "unlabeled-control-and-generic-alt",
  "role-img-alt": "unlabeled-control-and-generic-alt",
  "image-redundant-alt": "unlabeled-control-and-generic-alt",
  "nested-interactive": "div-onclick-control",
  "aria-command-name": "div-onclick-control",
  "scrollable-region-focusable": "missing-or-fading-focus",
};
const AXE_BACKED_IDS = [...new Set(Object.values(AXE_RULE_MAP))];

const USAGE = `Usage:
  node slop-render-gate.mjs --url <http(s)-url | path-to-html-file>
    [--mode persuade|operate|read]
    [--json]
    [--screens <dir> | --no-screens]
    [--viewports 375x812,1440x900]
    [--fail-on floor|reflex]
    [--timeout <ms>]
    [--max <n>]
    [--root <dir>]
    [--target <path>]   project-relative source path this URL renders;
                        applies that target's waivers from .slop/log.json
    [--chrome <path>]

Exit codes:
  0  pass
  1  Floor finding (or Reflex finding with --fail-on reflex)
  2  usage error
  3  browser tooling unavailable`;

// ---------------------------------------------------------------------------
// CLI parsing & boundary validation
// ---------------------------------------------------------------------------

function parseViewports(spec) {
  const parts = spec.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error("empty --viewports list");
  return parts.map((p) => {
    const m = /^(\d+)x(\d+)$/i.exec(p);
    if (!m) throw new Error(`invalid viewport "${p}" (expected WxH, e.g. 375x812)`);
    const width = Number(m[1]);
    const height = Number(m[2]);
    if (width < 200 || height < 200 || width > 7680 || height > 4320) {
      throw new Error(`viewport out of range: "${p}"`);
    }
    return { width, height };
  });
}

function normalizeTargetUrl(raw) {
  if (/^(https?|file):\/\//i.test(raw)) {
    try {
      return new URL(raw).href;
    } catch {
      throw new Error(`invalid URL: ${raw}`);
    }
  }
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved)) throw new Error(`HTML file not found: ${resolved}`);
  if (!fs.statSync(resolved).isFile()) throw new Error(`target path is not a file: ${resolved}`);
  return pathToFileURL(resolved).href;
}

export function parseArgs(argv) {
  const opts = {
    url: null,
    mode: null,
    json: false,
    screensDir: null,
    noScreens: false,
    viewports: DEFAULT_VIEWPORTS,
    failOn: "floor",
    timeout: 15000,
    max: 60,
    root: null,
    target: null,
    chrome: null,
    help: false,
  };

  const nextVal = (i, flag) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) {
      throw new Error(`missing value for ${flag}`);
    }
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--url") {
      opts.url = nextVal(i++, arg);
    } else if (arg === "--mode") {
      const v = nextVal(i++, arg).toLowerCase();
      if (!VALID_MODES.has(v)) throw new Error(`invalid --mode "${v}" (expected persuade|operate|read)`);
      opts.mode = v;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--screens") {
      opts.screensDir = nextVal(i++, arg);
    } else if (arg === "--no-screens") {
      opts.noScreens = true;
    } else if (arg === "--viewports") {
      opts.viewports = parseViewports(nextVal(i++, arg));
    } else if (arg === "--fail-on") {
      const v = nextVal(i++, arg).toLowerCase();
      if (!VALID_FAIL_ON.has(v)) throw new Error(`invalid --fail-on "${v}" (expected floor|reflex)`);
      opts.failOn = v;
    } else if (arg === "--timeout") {
      const n = Number(nextVal(i++, arg));
      if (!Number.isFinite(n) || n < 500) throw new Error(`invalid --timeout (expected number >= 500)`);
      opts.timeout = Math.floor(n);
    } else if (arg === "--max") {
      const n = Number(nextVal(i++, arg));
      if (!Number.isFinite(n) || n < 1) throw new Error(`invalid --max (expected integer >= 1)`);
      opts.max = Math.floor(n);
    } else if (arg === "--root") {
      opts.root = nextVal(i++, arg);
    } else if (arg === "--target") {
      opts.target = nextVal(i++, arg);
    } else if (arg === "--chrome") {
      opts.chrome = nextVal(i++, arg);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  if (opts.help) return opts;
  if (!opts.url) throw new Error("missing required flag: --url");
  if (opts.screensDir && opts.noScreens) throw new Error("cannot combine --screens and --no-screens");
  opts.url = normalizeTargetUrl(opts.url);
  return opts;
}

// ---------------------------------------------------------------------------
// Module resolution & thin driver / axe adapters
// ---------------------------------------------------------------------------

function resolveModulePath(specifier) {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const nodePathDirs = (process.env.NODE_PATH || "")
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean);

  // 1. Resolve from <cwd>/package.json first.
  const bases = [
    { file: path.join(process.cwd(), "package.json"), paths: null },
    // 2. Resolve from the script directory.
    { file: path.join(scriptDir, "package.json"), paths: null },
    // 3. Honor NODE_PATH directories explicitly.
    ...nodePathDirs.map((dir) => ({ file: path.join(dir, "package.json"), paths: [dir] })),
  ];

  for (const base of bases) {
    try {
      const req = createRequire(base.file);
      return base.paths ? req.resolve(specifier, { paths: base.paths }) : req.resolve(specifier);
    } catch {
      // Try next resolution base.
    }
  }
  return null;
}

async function importResolved(specifier) {
  const resolved = resolveModulePath(specifier);
  if (!resolved) return null;
  const mod = await import(pathToFileURL(resolved).href);
  return { mod, resolved };
}

async function createPlaywrightDriver(pwModule) {
  const pw = pwModule.chromium ? pwModule : pwModule.default;
  if (!pw?.chromium) throw new Error("resolved playwright module lacks chromium export");
  const browser = await pw.chromium.launch({ headless: true });

  return {
    name: "playwright",
    async openPage({ width, height, reducedMotion }) {
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: reducedMotion ? "reduce" : "no-preference",
      });
      const page = await context.newPage();
      return {
        rawPage: page,
        onPageError(cb) {
          page.on("pageerror", (err) => cb(err?.message || String(err)));
        },
        onConsoleError(cb) {
          page.on("console", (msg) => {
            if (msg.type() === "error") cb(msg.text());
          });
        },
        async goto(url, timeout) {
          await page.goto(url, { waitUntil: "load", timeout });
          await page.waitForLoadState("networkidle", { timeout: Math.min(timeout, 4000) }).catch(() => {});
        },
        async wait(ms) {
          await page.waitForTimeout(ms);
        },
        async evaluate(fn, arg) {
          return page.evaluate(fn, arg);
        },
        async screenshot(filePath) {
          await page.screenshot({ path: filePath, fullPage: true });
        },
        async pressKey(key) {
          await page.keyboard.press(key);
        },
        async close() {
          await context.close();
        },
      };
    },
    async close() {
      await browser.close();
    },
  };
}

async function createPuppeteerDriver(pptrModule, chromePath) {
  const pptr = pptrModule.launch ? pptrModule : pptrModule.default;
  if (!pptr?.launch) throw new Error("resolved puppeteer-core module lacks launch export");
  const executablePath = chromePath || process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (!executablePath) {
    throw new Error("puppeteer-core found, but no browser executable set (--chrome, CHROME_PATH, or PUPPETEER_EXECUTABLE_PATH)");
  }
  const browser = await pptr.launch({ headless: true, executablePath });

  return {
    name: "puppeteer-core",
    async openPage({ width, height, reducedMotion }) {
      const context = browser.createBrowserContext ? await browser.createBrowserContext() : null;
      const page = context ? await context.newPage() : await browser.newPage();
      await page.setViewport({ width, height });
      await page.emulateMediaFeatures([
        { name: "prefers-reduced-motion", value: reducedMotion ? "reduce" : "no-preference" },
      ]);
      return {
        rawPage: page,
        onPageError(cb) {
          page.on("pageerror", (err) => cb(err?.message || String(err)));
        },
        onConsoleError(cb) {
          page.on("console", (msg) => {
            if (msg.type() === "error") cb(msg.text());
          });
        },
        async goto(url, timeout) {
          await page.goto(url, { waitUntil: "load", timeout });
          if (typeof page.waitForNetworkIdle === "function") {
            await page.waitForNetworkIdle({ idleTime: 400, timeout: Math.min(timeout, 4000) }).catch(() => {});
          }
        },
        async wait(ms) {
          await new Promise((r) => setTimeout(r, ms));
        },
        async evaluate(fn, arg) {
          return page.evaluate(fn, arg);
        },
        async screenshot(filePath) {
          await page.screenshot({ path: filePath, fullPage: true });
        },
        async pressKey(key) {
          await page.keyboard.press(key);
        },
        async close() {
          if (context) await context.close();
          else await page.close();
        },
      };
    },
    async close() {
      await browser.close();
    },
  };
}

async function loadBrowserDriver(chromePath) {
  const errors = [];
  const pw = await importResolved("playwright");
  if (pw) {
    try {
      return { driver: await createPlaywrightDriver(pw.mod), errors };
    } catch (err) {
      errors.push(`playwright launch failed: ${err.message}`);
    }
  }
  const pptr = await importResolved("puppeteer-core");
  if (pptr) {
    try {
      return { driver: await createPuppeteerDriver(pptr.mod, chromePath), errors };
    } catch (err) {
      errors.push(`puppeteer-core launch failed: ${err.message}`);
    }
  }
  return { driver: null, errors };
}

async function runAxeAudit(pageHandle, driverName) {
  const mergeViolations = (a, b) => {
    const byId = new Map();
    for (const v of [...(a ?? []), ...(b ?? [])]) {
      if (!byId.has(v.id)) byId.set(v.id, v);
    }
    return [...byId.values()];
  };

  if (driverName === "playwright") {
    const axePw = await importResolved("@axe-core/playwright");
    if (axePw) {
      const AxeBuilder = axePw.mod.AxeBuilder ?? axePw.mod.default?.AxeBuilder ?? axePw.mod.default;
      if (AxeBuilder) {
        const wcagRes = await new AxeBuilder({ page: pageHandle.rawPage }).withTags(AXE_TAGS).analyze();
        const extraRes = await new AxeBuilder({ page: pageHandle.rawPage }).withRules(AXE_EXTRA_RULES).analyze();
        return { available: true, violations: mergeViolations(wcagRes.violations, extraRes.violations) };
      }
    }
  }
  if (driverName === "puppeteer-core") {
    const axePptr = await importResolved("@axe-core/puppeteer");
    if (axePptr) {
      const AxePuppeteer = axePptr.mod.AxePuppeteer ?? axePptr.mod.default?.AxePuppeteer ?? axePptr.mod.default;
      if (AxePuppeteer) {
        const wcagRes = await new AxePuppeteer(pageHandle.rawPage).withTags(AXE_TAGS).analyze();
        const extraRes = await new AxePuppeteer(pageHandle.rawPage).withRules(AXE_EXTRA_RULES).analyze();
        return { available: true, violations: mergeViolations(wcagRes.violations, extraRes.violations) };
      }
    }
  }
  // Driver-agnostic fallback: inject axe-core's axe.source directly into the page.
  const axeCore = await importResolved("axe-core");
  if (axeCore) {
    const source = axeCore.mod.source ?? axeCore.mod.default?.source;
    if (typeof source === "string" && source.length > 0) {
      const violations = await pageHandle.evaluate(
        async ({ src, tags, extraRules }) => {
          if (!window.axe) {
            const script = document.createElement("script");
            script.textContent = src;
            document.head.appendChild(script);
          }
          const wcagRes = await window.axe.run(document, {
            runOnly: { type: "tag", values: tags },
          });
          const extraRes = await window.axe.run(document, {
            runOnly: { type: "rule", values: extraRules },
          });
          return [...(wcagRes.violations || []), ...(extraRes.violations || [])];
        },
        { src: source, tags: AXE_TAGS, extraRules: AXE_EXTRA_RULES },
      );
      return { available: true, violations: mergeViolations(violations, []) };
    }
  }
  return { available: false, violations: [] };
}

// ---------------------------------------------------------------------------
// Browser-side measurement evaluators (executed via page.evaluate)
// ---------------------------------------------------------------------------

/**
 * Run all at-rest DOM and computed geometry checks BEFORE any scrolling.
 * Returns an array of raw findings: { id, subcheck?, selector, isPageLevel?, evidence }.
 */
function evaluateAtRestChecks({ width, height, mode }) {
  const results = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META", "BR", "WBR"]);

  const parseAlpha = (color) => {
    if (!color || color === "transparent") return 0;
    const m = /rgba?\(\s*[\d.]+\s*[, ]\s*[\d.]+\s*[, ]\s*[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i.exec(color);
    if (!m) return 1;
    if (m[1] === undefined) return 1;
    return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
  };

  const cssPath = (el) => {
    if (!el || el.nodeType !== 1) return "document";
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 4) {
      const tag = cur.tagName.toLowerCase();
      if (tag === "body") {
        if (parts.length === 0) parts.unshift("body");
        break;
      }
      if (cur.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(cur.id)) {
        parts.unshift(`${tag}#${cur.id}`);
        break;
      }
      const clsList = typeof cur.className === "string"
        ? cur.className
            .trim()
            .split(/\s+/)
            .filter((c) => /^[A-Za-z_][A-Za-z0-9_-]{0,28}$/.test(c))
            .slice(0, 2)
        : [];
      let seg = clsList.length ? `${tag}.${clsList.join(".")}` : tag;
      if (!clsList.length && cur.parentElement) {
        const sameTag = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur.tagName);
        if (sameTag.length > 1) {
          seg += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(seg);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(" > ");
  };

  const isSrOnly = (el) => {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const cls = typeof cur.className === "string" ? cur.className : "";
      if (/\b(sr-only|visually-hidden|screen-reader-text)\b/i.test(cls)) return true;
      const cs = getComputedStyle(cur);
      if (cs.clip === "rect(0px, 0px, 0px, 0px)" || cs.clipPath === "inset(50%)" || cs.clipPath === "inset(100%)") {
        return true;
      }
      const r = cur.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1 && (cs.overflow === "hidden" || cs.overflow === "clip")) return true;
      cur = cur.parentElement;
    }
    return false;
  };

  const isRendered = (el) => {
    if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return false;
    if (el.closest("[hidden], [inert], template")) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const isVisible = (el) => {
    if (!isRendered(el)) return false;
    if (isSrOnly(el)) return false;
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const cs = getComputedStyle(cur);
      if (parseFloat(cs.opacity) === 0 || cs.visibility === "hidden" || cs.display === "none") return false;
      cur = cur.parentElement;
    }
    return true;
  };

  const isInHorizontalScroller = (el) => {
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const ox = getComputedStyle(cur).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
      cur = cur.parentElement;
    }
    return false;
  };

  const isClippedWithinViewport = (el) => {
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const ox = getComputedStyle(cur).overflowX;
      if (ox === "hidden" || ox === "clip") {
        const cr = cur.getBoundingClientRect();
        if (cr.right <= vw + 1) return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  const hasOwnText = (el) => {
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.nodeValue && node.nodeValue.trim().length > 0) return true;
    }
    return false;
  };

  const trimmedTextRects = (el, stopSelector = null) => {
    const rects = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue || "";
      const start = raw.search(/\S/);
      if (start === -1) continue;
      let end = raw.length;
      while (end > start && /\s/.test(raw[end - 1])) end--;
      const parent = node.parentElement;
      if (!parent || !isVisible(parent)) continue;
      if (stopSelector && parent !== el) {
        const closestMatch = parent.closest(stopSelector);
        if (closestMatch && closestMatch !== el && el.contains(closestMatch)) continue;
      }
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      for (const r of range.getClientRects()) {
        if (r.width > 0.5 && r.height > 0.5) rects.push(r);
      }
    }
    return rects;
  };

  const unionRect = (rects) => {
    if (!rects.length) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const r of rects) {
      if (r.left < left) left = r.left;
      if (r.top < top) top = r.top;
      if (r.right > right) right = r.right;
      if (r.bottom > bottom) bottom = r.bottom;
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };

  const countVisualLines = (rects, fontSize) => {
    const tol = Math.max(4, fontSize * 0.4);
    const tops = [];
    for (const r of rects) {
      if (!tops.some((t) => Math.abs(t - r.top) < tol)) tops.push(r.top);
    }
    return tops.length;
  };

  const effectiveBg = (el) => {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const bg = getComputedStyle(cur).backgroundColor;
      if (parseAlpha(bg) > 0.05) return bg;
      cur = cur.parentElement;
    }
    return getComputedStyle(document.documentElement).backgroundColor || "rgb(255, 255, 255)";
  };

  const allBodyEls = Array.from(document.querySelectorAll("body *"));

  // 1. text-overflow (all widths, outermost offender only)
  {
    const offenders = new Set();
    for (const el of allBodyEls) {
      if (!isVisible(el)) continue;
      if (isInHorizontalScroller(el) || isClippedWithinViewport(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1) offenders.add(el);
    }
    for (const el of offenders) {
      let ancestorOffending = false;
      let cur = el.parentElement;
      while (cur) {
        if (offenders.has(cur)) {
          ancestorOffending = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (ancestorOffending) continue;
      const r = el.getBoundingClientRect();
      results.push({
        id: "text-overflow",
        selector: cssPath(el),
        evidence: `right=${Math.round(r.right)}px exceeds viewport ${vw}px (+${Math.round(r.right - vw)}px)`,
      });
    }
  }

  // 2. content-hidden-at-rest (before scrolling, topmost transparent ancestor only)
  {
    const SKIP_HIDDEN_CTX =
      '[hidden], [aria-hidden="true"], [inert], [role="tooltip"], [role="menu"], [role="listbox"], [role="dialog"], dialog:not([open])';
    const transparent = new Set();
    for (const el of allBodyEls) {
      if (SKIP_TAGS.has(el.tagName)) continue;
      if (el.closest(SKIP_HIDDEN_CTX)) continue;
      if (isSrOnly(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") continue;
      if (cs.opacity !== "0" && parseFloat(cs.opacity) !== 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      transparent.add(el);
    }
    for (const el of transparent) {
      let hasParent = false;
      let cur = el.parentElement;
      while (cur) {
        if (transparent.has(cur)) {
          hasParent = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (hasParent) continue;
      const sample = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
      results.push({
        id: "content-hidden-at-rest",
        selector: cssPath(el),
        evidence: `opacity: 0 at rest with non-empty text "${sample}"`,
      });
    }
  }

  // 3. body-text-viewport-edge (at 375)
  if (width === 375) {
    const sel = "p, li, h1, h2, h3, h4, h5, h6, blockquote";
    for (const el of document.querySelectorAll(sel)) {
      if (!isVisible(el) || isInHorizontalScroller(el)) continue;
      const rects = trimmedTextRects(el, sel);
      const box = unionRect(rects);
      if (!box) continue;
      const leftGutter = box.left;
      const rightGutter = vw - box.right;
      if (leftGutter < 15.5 || rightGutter < 15.5) {
        results.push({
          id: "body-text-viewport-edge",
          selector: cssPath(el),
          evidence: `text gutter left=${Math.round(leftGutter)}px right=${Math.round(rightGutter)}px (< 16px at 375px)`,
        });
      }
    }
  }

  // 4. cramped-padding (all widths)
  {
    const crampedBoxes = new Set();
    for (const el of allBodyEls) {
      if (el.tagName === "SVG" || el.closest("svg")) continue;
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 100 || r.height <= 30) continue;
      const cs = getComputedStyle(el);
      const parentBg = effectiveBg(el.parentElement);
      const hasFill =
        (parseAlpha(cs.backgroundColor) > 0.05 && cs.backgroundColor !== parentBg) ||
        cs.backgroundImage !== "none";
      const bTop = cs.borderTopStyle !== "none" && parseAlpha(cs.borderTopColor) > 0 ? parseFloat(cs.borderTopWidth) : 0;
      const bRight = cs.borderRightStyle !== "none" && parseAlpha(cs.borderRightColor) > 0 ? parseFloat(cs.borderRightWidth) : 0;
      const bBottom = cs.borderBottomStyle !== "none" && parseAlpha(cs.borderBottomColor) > 0 ? parseFloat(cs.borderBottomWidth) : 0;
      const bLeft = cs.borderLeftStyle !== "none" && parseAlpha(cs.borderLeftColor) > 0 ? parseFloat(cs.borderLeftWidth) : 0;
      const hasBorder = bTop > 0 || bRight > 0 || bBottom > 0 || bLeft > 0;
      if (!hasFill && !hasBorder) continue;

      const rects = trimmedTextRects(el);
      const textBox = unionRect(rects);
      if (!textBox) continue;

      const fontSize = parseFloat(cs.fontSize) || 16;
      const minInline = Math.max(8, 0.5 * fontSize) - 0.5;
      const minBlock = Math.max(4, 0.3 * fontSize) - 0.5;

      const innerLeft = r.left + bLeft;
      const innerRight = r.right - bRight;
      const innerTop = r.top + bTop;
      const innerBottom = r.bottom - bBottom;

      const gaps = [];
      if (hasFill || bLeft > 0) {
        const g = textBox.left - innerLeft;
        if (g >= -2 && g < minInline) gaps.push(`left=${g.toFixed(1)}px`);
      }
      if (hasFill || bRight > 0) {
        const g = innerRight - textBox.right;
        if (g >= -2 && g < minInline) gaps.push(`right=${g.toFixed(1)}px`);
      }
      if (hasFill || bTop > 0) {
        const g = textBox.top - innerTop;
        if (g >= -2 && g < minBlock) gaps.push(`top=${g.toFixed(1)}px`);
      }
      if (hasFill || bBottom > 0) {
        const g = innerBottom - textBox.bottom;
        if (g >= -2 && g < minBlock) gaps.push(`bottom=${g.toFixed(1)}px`);
      }

      if (gaps.length > 0) {
        crampedBoxes.add({ el, gaps, minInline: Math.max(8, 0.5 * fontSize), minBlock: Math.max(4, 0.3 * fontSize) });
      }
    }
    const crampedElSet = new Set([...crampedBoxes].map((x) => x.el));
    for (const item of crampedBoxes) {
      // Keep innermost cramped container so parent wrappers do not echo a cramped child card.
      let hasCrampedChild = false;
      for (const other of crampedElSet) {
        if (other !== item.el && item.el.contains(other)) {
          hasCrampedChild = true;
          break;
        }
      }
      if (hasCrampedChild) continue;
      results.push({
        id: "cramped-padding",
        selector: cssPath(item.el),
        evidence: `text close to box edge (${item.gaps.join(", ")}; min inline ${item.minInline.toFixed(1)}px, block ${item.minBlock.toFixed(1)}px)`,
      });
    }
  }

  // 5. heading-rhythm (h2-h4 where gapAbove <= gapBelow within the section)
  {
    for (const h of document.querySelectorAll("h2, h3, h4")) {
      if (!isVisible(h)) continue;
      const parent = h.parentElement;
      if (!parent) continue;
      const hRect = h.getBoundingClientRect();
      const siblings = Array.from(parent.children).filter((c) => isVisible(c));
      const idx = siblings.indexOf(h);
      if (idx <= 0 || idx === siblings.length - 1) continue;

      const overlapsHorizontally = (r) => Math.min(r.right, hRect.right) > Math.max(r.left, hRect.left);
      let prev = null;
      for (let i = idx - 1; i >= 0; i--) {
        const r = siblings[i].getBoundingClientRect();
        if (overlapsHorizontally(r) && r.bottom <= hRect.top + 2) {
          prev = r;
          break;
        }
      }
      if (!prev) continue;

      let next = null;
      for (let i = idx + 1; i < siblings.length; i++) {
        const r = siblings[i].getBoundingClientRect();
        if (overlapsHorizontally(r) && r.top >= hRect.bottom - 2) {
          next = r;
          break;
        }
      }
      if (!next) continue;

      const gapAbove = hRect.top - prev.bottom;
      const gapBelow = next.top - hRect.bottom;
      if (gapAbove >= -1 && gapBelow >= -1 && gapAbove <= gapBelow + 0.5) {
        results.push({
          id: "heading-rhythm",
          selector: cssPath(h),
          evidence: `gapAbove=${Math.round(gapAbove)}px <= gapBelow=${Math.round(gapBelow)}px`,
        });
      }
    }
  }

  // 6. oversized-h1 (at 1280x800)
  if (width === 1280 && height === 800) {
    const h1 = Array.from(document.querySelectorAll("h1")).find((el) => isVisible(el));
    if (h1) {
      const isAfterH1 = (el) => Boolean(h1.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      const lede = Array.from(document.querySelectorAll("p")).find(
        (el) => isAfterH1(el) && isVisible(el) && !el.closest("footer"),
      );
      const cta = Array.from(document.querySelectorAll("a, button")).find(
        (el) => isAfterH1(el) && isVisible(el) && !el.closest("footer, nav"),
      );
      for (const [label, el] of [
        ["hero h1", h1],
        ["lede", lede],
        ["primary CTA", cta],
      ]) {
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom > 800) {
          results.push({
            id: "oversized-h1",
            subcheck: label,
            selector: cssPath(el),
            evidence: `${label} bottom=${Math.round(r.bottom)}px extends below 800px fold at 1280x800`,
          });
        }
      }
    }
  }

  // 7a. uncapped-ultrawide-and-centered-stack: ultrawide gutter at 1920x1080.
  // One page-level finding: the content extent (min left, max right) across text blocks.
  if (width === 1920) {
    let minLeft = { value: Infinity, el: null };
    let maxRight = { value: -Infinity, el: null };
    for (const el of document.querySelectorAll("p, h1, h2, h3, li, button")) {
      if (!isVisible(el)) continue;
      if (el.closest("header, nav, footer")) continue;
      let fixedOrSticky = false;
      let cur = el;
      while (cur && cur !== document.documentElement) {
        const pos = getComputedStyle(cur).position;
        if (pos === "fixed" || pos === "sticky") {
          fixedOrSticky = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (fixedOrSticky) continue;
      if (!(el.textContent || "").trim()) continue;

      const box = el.tagName === "BUTTON" ? el.getBoundingClientRect() : unionRect(trimmedTextRects(el));
      if (!box) continue;
      if (box.left < minLeft.value) minLeft = { value: box.left, el };
      if (box.right > maxRight.value) maxRight = { value: box.right, el };
    }
    const leftGutter = minLeft.value;
    const rightGutter = vw - maxRight.value;
    if (minLeft.el && (leftGutter < 120 || rightGutter < 120)) {
      const worst = leftGutter <= rightGutter ? minLeft.el : maxRight.el;
      results.push({
        id: "uncapped-ultrawide-and-centered-stack",
        subcheck: "ultrawide",
        selector: cssPath(worst),
        evidence: `content gutters left=${Math.round(leftGutter)}px right=${Math.round(rightGutter)}px at 1920px (< 120px); widest offender ${cssPath(worst)}`,
      });
    }
  }

  // 7b. uncapped-ultrawide-and-centered-stack: centered hero stack at 1440
  if (width === 1440) {
    const h1 = Array.from(document.querySelectorAll("h1")).find(
      (el) => isVisible(el) && el.getBoundingClientRect().top < vh,
    );
    if (h1) {
      let hero = h1.closest("section, article, [class*='hero' i]") || h1.parentElement;
      // Unwrap single-child centering container inside the hero to inspect direct visual items.
      let stackRoot = hero;
      while (stackRoot && stackRoot !== h1) {
        const visKids = Array.from(stackRoot.children).filter(
          (c) => isVisible(c) && !c.matches("nav, header, footer") && c.getBoundingClientRect().top < vh,
        );
        if (visKids.length === 1 && visKids[0] !== h1 && visKids[0].contains(h1)) {
          stackRoot = visKids[0];
        } else {
          break;
        }
      }

      const pageCenter = vw / 2;
      const centeredLabels = [];
      const kids = Array.from(stackRoot ? stackRoot.children : []).filter(
        (c) => isVisible(c) && !c.matches("nav, footer") && c.getBoundingClientRect().top < vh,
      );

      for (const item of kids) {
        const cs = getComputedStyle(item);
        const boxRect = item.getBoundingClientRect();
        let visualRect = boxRect;
        let label = item.tagName.toLowerCase();

        const isLogo = item.matches("img, svg") || Boolean(item.querySelector("img, svg") && !(item.textContent || "").trim());
        const ctas = Array.from(item.matches("a, button") ? [item] : item.querySelectorAll("a, button")).filter(isVisible);
        if (item === h1 || item.contains(h1)) {
          label = "h1";
          const tr = unionRect(trimmedTextRects(h1));
          if (tr) visualRect = tr;
        } else if (isLogo) {
          label = "logo";
        } else if (ctas.length > 0 && item.tagName !== "P") {
          label = "cta";
          const ur = unionRect(ctas.map((c) => c.getBoundingClientRect()));
          if (ur) visualRect = ur;
        } else if (item.tagName === "P") {
          label = "lede";
          const tr = unionRect(trimmedTextRects(item));
          if (tr) visualRect = tr;
        } else {
          label = "badge";
          const tr = unionRect(trimmedTextRects(item));
          if (tr) visualRect = tr;
        }

        const itemCenter = (visualRect.left + visualRect.right) / 2;
        const nearAxis = Math.abs(itemCenter - pageCenter) <= 12;
        const textCentered = cs.textAlign === "center" || getComputedStyle(item === h1 ? h1 : item).textAlign === "center";
        const narrowCentered = nearAxis && visualRect.width < vw * 0.9;
        // Guard against full-width left-aligned prose inside a centered max-width wrapper.
        const fullWidthLeftProse =
          !textCentered &&
          (label === "h1" || label === "lede") &&
          Math.abs(boxRect.width - (stackRoot?.getBoundingClientRect().width || 0)) < 4;

        if ((textCentered && nearAxis) || (narrowCentered && !fullWidthLeftProse)) {
          centeredLabels.push(label);
        }
      }

      if (centeredLabels.length > 2) {
        results.push({
          id: "uncapped-ultrawide-and-centered-stack",
          subcheck: "centered-stack",
          selector: cssPath(hero || h1),
          evidence: `centered hero stack: ${centeredLabels.length} first-viewport elements centered on page axis (${centeredLabels.join(", ")})`,
        });
      }
    }
  }

  // 8. viewport-word-wall (only with --mode persuade at 1440)
  if (mode === "persuade" && width === 1440) {
    const nodeWords = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || !isVisible(parent)) continue;
      const words = (node.nodeValue || "").trim().split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      nodeWords.push({ top: r.top, words: words.length });
    }
    const maxY = Math.max(document.documentElement.scrollHeight, 900);
    for (let y = 0; y < maxY; y += 450) {
      let count = 0;
      for (const item of nodeWords) {
        if (item.top >= y && item.top < y + 900) count += item.words;
      }
      if (count > 80) {
        results.push({
          id: "viewport-word-wall",
          subcheck: `window-${y}`,
          selector: `body`,
          isPageLevel: true,
          evidence: `${count} visible words in 900px window y=${y}..${y + 900}px (> 80 in persuade mode)`,
        });
      }
    }

    const firstCta = Array.from(document.querySelectorAll("a, button")).find(
      (el) => isVisible(el) && !el.closest("header, nav, footer") && el.getBoundingClientRect().top < vh,
    );
    if (firstCta) {
      const ctaTop = firstCta.getBoundingClientRect().top;
      const blocks = [];
      for (const el of allBodyEls) {
        if (el.tagName === "H1" || el.closest("header, nav, footer, h1")) continue;
        if (!isVisible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.top >= vh || r.bottom > ctaTop + 4) continue;
        if (!hasOwnText(el)) continue;
        // Roll up inline formatting tags to their nearest block container.
        let blk = el;
        while (blk.parentElement && blk.parentElement !== document.body && getComputedStyle(blk).display.startsWith("inline")) {
          blk = blk.parentElement;
        }
        if (blk.tagName === "H1" || blk.closest("header, nav, footer")) continue;
        const words = (blk.textContent || "").trim().split(/\s+/).filter(Boolean).length;
        if (words >= 3 && !blocks.includes(blk)) blocks.push(blk);
      }
      // Deduplicate nested blocks (keep leaf blocks).
      const leafBlocks = blocks.filter((b) => !blocks.some((other) => other !== b && b.contains(other)));
      if (leafBlocks.length > 2) {
        results.push({
          id: "viewport-word-wall",
          subcheck: "blocks-above-cta",
          selector: cssPath(firstCta),
          evidence: `${leafBlocks.length} text blocks (>= 3 words, excluding h1) above first CTA in first viewport (> 2)`,
        });
      }
    }
  }

  // 9. line-length (p/li with >= 3 lines and avg chars/line > 75 at 1440 and 1280)
  if (width === 1440 || width === 1280) {
    for (const el of document.querySelectorAll("p, li")) {
      if (!isVisible(el)) continue;
      const rects = trimmedTextRects(el, "p, li");
      if (!rects.length) continue;
      const fontSize = parseFloat(getComputedStyle(el).fontSize) || 16;
      const lines = countVisualLines(rects, fontSize);
      if (lines < 3) continue;
      // Count normalized text excluding nested p/li children.
      let chars = 0;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || !isVisible(parent)) continue;
        const closestPLi = parent.closest("p, li");
        if (closestPLi && closestPLi !== el && el.contains(closestPLi)) continue;
        const txt = (node.nodeValue || "").replace(/\s+/g, " ");
        chars += txt.length;
      }
      const trimmedLen = Math.max(0, chars);
      const avg = trimmedLen / lines;
      if (avg > 75) {
        results.push({
          id: "line-length",
          selector: cssPath(el),
          evidence: `~${Math.round(avg)} chars/line across ${lines} lines (${trimmedLen} chars; > 75)`,
        });
      }
    }
  }

  // 10. tight-leading (multi-line p/li/blockquote with lineHeight / fontSize < 1.3)
  {
    for (const el of document.querySelectorAll("p, li, blockquote")) {
      if (!isVisible(el)) continue;
      const rects = trimmedTextRects(el, "p, li, blockquote");
      if (!rects.length) continue;
      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize) || 16;
      const lines = countVisualLines(rects, fontSize);
      if (lines < 2) continue;
      const ratio = cs.lineHeight === "normal" ? 1.2 : parseFloat(cs.lineHeight) / fontSize;
      if (Number.isFinite(ratio) && ratio < 1.299) {
        results.push({
          id: "tight-leading",
          selector: cssPath(el),
          evidence: `line-height ratio ${ratio.toFixed(2)} (${cs.lineHeight} / ${cs.fontSize}) over ${lines} lines (< 1.3)`,
        });
      }
    }
  }

  // 11. tiny-text & undersized-ui-text (visible own-text under 12px)
  {
    const UI_TEXT_CTX = "nav, button, label, a, footer, select, input, summary";
    for (const el of allBodyEls) {
      if (el.tagName === "SVG" || el.closest("svg")) continue;
      if (!hasOwnText(el)) continue;
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize);
      if (!Number.isFinite(fontSize) || fontSize <= 0 || fontSize >= 11.99) continue;
      const isUi = Boolean(el.closest(UI_TEXT_CTX));
      const sample = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
      results.push({
        id: isUi ? "undersized-ui-text" : "tiny-text",
        selector: cssPath(el),
        evidence: `font-size ${cs.fontSize} (< 12px) on "${sample}"`,
      });
    }
  }

  // 12. text-occlusion (scroll 0, up to 300 visible text elements, 4 inset corners + center)
  {
    let checked = 0;
    const isOpaqueOccluder = (topEl, targetEl) => {
      let cur = topEl;
      while (cur && cur !== document.documentElement && !cur.contains(targetEl)) {
        const tag = cur.tagName;
        if (tag === "IMG" || tag === "VIDEO" || tag === "SVG" || tag === "CANVAS" || tag === "IFRAME") {
          return cur;
        }
        const cs = getComputedStyle(cur);
        if (parseAlpha(cs.backgroundColor) > 0.05 || cs.backgroundImage !== "none") {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    };

    for (const el of allBodyEls) {
      if (checked >= 300) break;
      if (el.tagName === "SVG" || el.closest("svg")) continue;
      if (!hasOwnText(el) || !isVisible(el)) continue;
      const textBox = unionRect(trimmedTextRects(el));
      if (!textBox) continue;
      const l = Math.max(0, textBox.left);
      const t = Math.max(0, textBox.top);
      const r = Math.min(vw, textBox.right);
      const b = Math.min(vh, textBox.bottom);
      if (r - l < 2 || b - t < 2) continue;

      checked++;
      const dx = Math.min(4, Math.max(1, (r - l) * 0.15));
      const dy = Math.min(4, Math.max(1, (b - t) * 0.15));
      const pts = [
        [l + dx, t + dy],
        [r - dx, t + dy],
        [l + dx, b - dy],
        [r - dx, b - dy],
        [(l + r) / 2, (t + b) / 2],
      ];

      let occludedPts = 0;
      let occluder = null;
      for (const [x, y] of pts) {
        if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
        const hits = document.elementsFromPoint(x, y);
        const top = hits[0];
        if (!top) continue;
        if (top === el || el.contains(top) || top.contains(el)) continue;
        // Confirm target text actually lies underneath this probe point.
        if (!hits.some((h) => h === el || el.contains(h))) continue;
        const opaque = isOpaqueOccluder(top, el);
        if (opaque) {
          occludedPts++;
          if (!occluder) occluder = opaque;
        }
      }
      if (occludedPts > 0 && occluder) {
        results.push({
          id: "text-occlusion",
          selector: cssPath(el),
          evidence: `occluded at ${occludedPts}/5 probe points by opaque ${cssPath(occluder)}`,
        });
      }
    }
  }

  // 13. svg-and-synthetic-raster-slop (missing viewBox + overlapping <text>)
  {
    for (const svg of document.querySelectorAll("svg")) {
      if (!isVisible(svg)) continue;
      const r = svg.getBoundingClientRect();
      if (!svg.getAttribute("viewBox")?.trim()) {
        results.push({
          id: "svg-and-synthetic-raster-slop",
          subcheck: "missing-viewbox",
          selector: cssPath(svg),
          evidence: `inline <svg> missing viewBox attribute (${Math.round(r.width)}x${Math.round(r.height)})`,
        });
      }
      const texts = Array.from(svg.querySelectorAll("text"))
        .filter((t) => (t.textContent || "").trim().length > 0 && isVisible(t))
        .map((t) => ({ el: t, rect: t.getBoundingClientRect(), label: (t.textContent || "").trim().slice(0, 30) }))
        .filter((item) => item.rect.width > 0 && item.rect.height > 0);

      let reportedOverlap = false;
      for (let i = 0; i < texts.length && !reportedOverlap; i++) {
        for (let j = i + 1; j < texts.length; j++) {
          const a = texts[i];
          const b = texts[j];
          const ox = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const oy = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (ox > 1 && oy > 1) {
            results.push({
              id: "svg-and-synthetic-raster-slop",
              subcheck: "svg-text-overlap",
              selector: cssPath(svg),
              evidence: `overlapping <svg> <text> "${a.label}" and "${b.label}" intersect by ${Math.round(ox)}x${Math.round(oy)}px`,
            });
            reportedOverlap = true;
            break;
          }
        }
      }
    }
  }

  // 14. flat-type-hierarchy (at 1440)
  if (width === 1440) {
    const median = (nums) => {
      const s = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    };
    const bodyPs = Array.from(document.querySelectorAll("p")).filter(
      (p) => isVisible(p) && !p.closest("header, nav, footer") && (p.textContent || "").trim().length > 0,
    );
    let headings = Array.from(document.querySelectorAll("h2")).filter(
      (h) => isVisible(h) && !h.closest("header, nav, footer") && (h.textContent || "").trim().length > 0,
    );
    let hTag = "h2";
    if (!headings.length) {
      headings = Array.from(document.querySelectorAll("h3")).filter(
        (h) => isVisible(h) && !h.closest("header, nav, footer") && (h.textContent || "").trim().length > 0,
      );
      hTag = "h3";
    }
    if (bodyPs.length && headings.length) {
      const pSizes = bodyPs.map((p) => parseFloat(getComputedStyle(p).fontSize));
      const pWeights = bodyPs.map((p) => parseInt(getComputedStyle(p).fontWeight, 10) || 400);
      const hSizes = headings.map((h) => parseFloat(getComputedStyle(h).fontSize));
      const hWeights = headings.map((h) => parseInt(getComputedStyle(h).fontWeight, 10) || 400);
      const medP = median(pSizes);
      const medH = median(hSizes);
      const medPW = median(pWeights);
      const medHW = median(hWeights);
      if (Math.abs(medHW - medPW) < 100 && medH < medP * 1.2) {
        results.push({
          id: "flat-type-hierarchy",
          selector: hTag,
          isPageLevel: true,
          evidence: `median ${hTag} ${medH.toFixed(1)}px (weight ${medHW}) < 1.2x median body p ${medP.toFixed(1)}px (weight ${medPW})`,
        });
      }
    }
  }

  // 15. edge-flush-cards (at 375 and 1440)
  if (width === 375 || width === 1440) {
    for (const el of allBodyEls) {
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.overflowX !== "auto" && cs.overflowX !== "scroll") continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const kids = Array.from(el.children).filter((c) => isRendered(c));
      if (!kids.length) continue;

      const sRect = el.getBoundingClientRect();
      const innerLeft = sRect.left + (parseFloat(cs.borderLeftWidth) || 0);
      const innerRight = sRect.right - (parseFloat(cs.borderRightWidth) || 0);
      const prevScroll = el.scrollLeft;

      el.scrollLeft = 0;
      const firstGap = kids[0].getBoundingClientRect().left - innerLeft;

      el.scrollLeft = el.scrollWidth - el.clientWidth;
      const lastGap = innerRight - kids[kids.length - 1].getBoundingClientRect().right;
      el.scrollLeft = prevScroll;

      if (firstGap < 1 || lastGap < 1) {
        results.push({
          id: "edge-flush-cards",
          selector: cssPath(el),
          evidence: `scroller child flush to edge (firstLeftGap=${firstGap.toFixed(1)}px, lastRightGap=${lastGap.toFixed(1)}px; < 1px)`,
        });
      }
    }
  }

  // 16. first-viewport-column-overflow (at 1440)
  if (width === 1440) {
    const h1 = Array.from(document.querySelectorAll("h1")).find((el) => isVisible(el));
    const section = h1 ? h1.closest("section, article, [class*='hero' i]") || h1.parentElement : null;
    if (section) {
      const candidates = [section, ...Array.from(section.querySelectorAll("div, section, article"))];
      for (const container of candidates) {
        if (!isVisible(container)) continue;
        const kids = Array.from(container.children).filter((c) => isVisible(c));
        if (kids.length < 2) continue;
        let flagged = false;
        for (let i = 0; i < kids.length && !flagged; i++) {
          const ra = kids[i].getBoundingClientRect();
          for (let j = i + 1; j < kids.length; j++) {
            const rb = kids[j].getBoundingClientRect();
            const sideBySide = ra.right <= rb.left + 4 || rb.right <= ra.left + 4;
            const verticalOverlap = Math.min(ra.bottom, rb.bottom) > Math.max(ra.top, rb.top);
            if (!sideBySide || !verticalOverlap) continue;
            const diff = Math.abs(ra.bottom - rb.bottom);
            if (diff > 300) {
              results.push({
                id: "first-viewport-column-overflow",
                selector: cssPath(container),
                evidence: `side-by-side hero columns differ in bottom by ${Math.round(diff)}px (${Math.round(ra.bottom)}px vs ${Math.round(rb.bottom)}px; > 300px)`,
              });
              flagged = true;
              break;
            }
          }
        }
        if (flagged) break;
      }
    }
  }

  // 17. div-onclick-control (cursor: pointer on non-interactive tags without role/tabindex; outermost only, cap 10)
  {
    const NATIVE_INTERACTIVE = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "LABEL", "OPTION"]);
    const INTERACTIVE_ANCESTOR = "a, button, label, summary, select, [role], [tabindex]";
    const matched = new Set();
    for (const el of allBodyEls) {
      if (NATIVE_INTERACTIVE.has(el.tagName)) continue;
      if (el.hasAttribute("role") || el.hasAttribute("tabindex")) continue;
      if (el.closest(INTERACTIVE_ANCESTOR)) continue;
      if (!isVisible(el)) continue;
      if (getComputedStyle(el).cursor !== "pointer") continue;
      matched.add(el);
    }
    let count = 0;
    for (const el of matched) {
      if (count >= 10) break;
      let ancestorMatched = false;
      let cur = el.parentElement;
      while (cur) {
        if (matched.has(cur)) {
          ancestorMatched = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (ancestorMatched) continue;
      results.push({
        id: "div-onclick-control",
        selector: cssPath(el),
        evidence: `<${el.tagName.toLowerCase()}> has cursor: pointer without native interactive tag, role, or tabindex`,
      });
      count++;
    }
  }

  // 18. dead-interactive-control (all widths)
  {
    for (const a of document.querySelectorAll("a")) {
      if (!isVisible(a)) continue;
      const hasHref = a.hasAttribute("href");
      const raw = (a.getAttribute("href") || "").trim();
      const label = (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
      if (hasHref) {
        if (raw === "#" || raw === "" || /^javascript:/i.test(raw)) {
          results.push({
            id: "dead-interactive-control",
            selector: cssPath(a),
            evidence: `<a href="${raw}"> "${label}" is a dead interactive link`,
          });
        }
      } else {
        const focusable = a.hasAttribute("tabindex") && a.tabIndex >= 0;
        const pointer = getComputedStyle(a).cursor === "pointer";
        if (focusable || pointer) {
          results.push({
            id: "dead-interactive-control",
            selector: cssPath(a),
            evidence: `<a> without href "${label}" is ${focusable ? "focusable" : "cursor: pointer"}`,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Scroll through the page to trigger lazy loading, then check broken images and restore scroll 0.
 */
async function evaluateBrokenImages(pageHandle) {
  await pageHandle.evaluate(async () => {
    const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
    const maxY = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    const maxSteps = 25;
    let steps = 0;
    for (let y = 0; y < maxY && steps < maxSteps; y += step, steps++) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 70));
    }
    window.scrollTo(0, maxY);
    await new Promise((r) => setTimeout(r, 350));
    window.scrollTo(0, 0);
  });
  await pageHandle.wait(150);

  return pageHandle.evaluate(() => {
    const out = [];
    const cssPath = (el) => {
      const parts = [];
      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 4) {
        const tag = cur.tagName.toLowerCase();
        if (tag === "body") break;
        if (cur.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(cur.id)) {
          parts.unshift(`${tag}#${cur.id}`);
          break;
        }
        const clsList = typeof cur.className === "string"
          ? cur.className.trim().split(/\s+/).filter((c) => /^[A-Za-z_][A-Za-z0-9_-]{0,28}$/.test(c)).slice(0, 2)
          : [];
        parts.unshift(clsList.length ? `${tag}.${clsList.join(".")}` : tag);
        cur = cur.parentElement;
        depth++;
      }
      return parts.join(" > ") || "img";
    };

    for (const img of document.querySelectorAll("img")) {
      if (img.closest("[hidden], template")) continue;
      const cs = getComputedStyle(img);
      if (cs.display === "none") continue;
      if (!img.complete || img.naturalWidth === 0) {
        out.push({
          id: "broken-image",
          selector: cssPath(img),
          evidence: `src="${img.getAttribute("src") || "(missing)"}" complete=${img.complete} naturalWidth=${img.naturalWidth}`,
        });
      }
    }
    return out;
  });
}

/**
 * In a reducedMotion:'reduce' context, flag any running infinite animation.
 */
function evaluateReducedMotion() {
  const out = [];
  const cssPath = (el) => {
    if (!el || el.nodeType !== 1) return "document";
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 4) {
      const tag = cur.tagName.toLowerCase();
      if (tag === "body") break;
      if (cur.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(cur.id)) {
        parts.unshift(`${tag}#${cur.id}`);
        break;
      }
      const clsList = typeof cur.className === "string"
        ? cur.className.trim().split(/\s+/).filter((c) => /^[A-Za-z_][A-Za-z0-9_-]{0,28}$/.test(c)).slice(0, 2)
        : [];
      parts.unshift(clsList.length ? `${tag}.${clsList.join(".")}` : tag);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(" > ") || "document";
  };

  for (const anim of document.getAnimations()) {
    if (anim.playState !== "running") continue;
    const timing = anim.effect?.getComputedTiming?.();
    if (!timing || timing.iterations !== Infinity) continue;
    const target = anim.effect?.target;
    if (target && target.nodeType === 1) {
      const cs = getComputedStyle(target);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
    }
    const name = anim.animationName || anim.id || "web-animation";
    out.push({
      id: "unconditional-motion",
      selector: cssPath(target),
      evidence: `animation "${name}" running with iterations=Infinity under prefers-reduced-motion: reduce`,
    });
  }
  return out;
}

/**
 * Tab across the first 15 focusable controls at 1280x800 and inspect focus visibility,
 * fading focus transitions, and occlusion by sticky/fixed elements.
 */
async function runKeyboardWalk(pageHandle) {
  // Snapshot rest (blurred) styles before tabbing so we never have to call blur() mid-walk.
  await pageHandle.evaluate(() => {
    window.scrollTo(0, 0);
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    const snap = (el) => {
      const cs = getComputedStyle(el);
      return {
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        outlineColor: cs.outlineColor,
        boxShadow: cs.boxShadow,
        borderTop: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
        borderRight: `${cs.borderRightWidth} ${cs.borderRightStyle} ${cs.borderRightColor}`,
        borderBottom: `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`,
        borderLeft: `${cs.borderLeftWidth} ${cs.borderLeftStyle} ${cs.borderLeftColor}`,
        backgroundColor: cs.backgroundColor,
      };
    };
    const restMap = new WeakMap();
    for (const el of document.querySelectorAll("a, button, input, select, textarea, summary, details, area, iframe, [tabindex], [contenteditable]")) {
      restMap.set(el, snap(el));
    }
    window.__slopRestStyles = restMap;
    window.__slopSeenFocused = new WeakSet();
  });

  const findings = [];
  for (let step = 0; step < KEYBOARD_WALK_LIMIT; step++) {
    await pageHandle.pressKey("Tab");
    const probe = await pageHandle.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return { done: true };
      if (window.__slopSeenFocused?.has(el)) return { done: true };
      window.__slopSeenFocused?.add(el);

      const parseAlpha = (color) => {
        if (!color || color === "transparent") return 0;
        const m = /rgba?\(\s*[\d.]+\s*[, ]\s*[\d.]+\s*[, ]\s*[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i.exec(color);
        if (!m || m[1] === undefined) return 1;
        return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
      };

      const cssPath = (node) => {
        const parts = [];
        let cur = node;
        let depth = 0;
        while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 4) {
          const tag = cur.tagName.toLowerCase();
          if (tag === "body") break;
          if (cur.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(cur.id)) {
            parts.unshift(`${tag}#${cur.id}`);
            break;
          }
          const clsList = typeof cur.className === "string"
            ? cur.className.trim().split(/\s+/).filter((c) => /^[A-Za-z_][A-Za-z0-9_-]{0,28}$/.test(c)).slice(0, 2)
            : [];
          let seg = clsList.length ? `${tag}.${clsList.join(".")}` : tag;
          if (!clsList.length && cur.parentElement) {
            const sameTag = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur.tagName);
            if (sameTag.length > 1) seg += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
          }
          parts.unshift(seg);
          cur = cur.parentElement;
          depth++;
        }
        return parts.join(" > ") || node.tagName.toLowerCase();
      };

      const cs = getComputedStyle(el);
      const rest = window.__slopRestStyles?.get(el);
      const selector = cssPath(el);
      const stepFindings = [];

      // 1. Visible focus indicator check
      const hasOutline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 && parseAlpha(cs.outlineColor) > 0;
      const curBorder = [
        `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
        `${cs.borderRightWidth} ${cs.borderRightStyle} ${cs.borderRightColor}`,
        `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`,
        `${cs.borderLeftWidth} ${cs.borderLeftStyle} ${cs.borderLeftColor}`,
      ];
      const boxShadowDiff = rest ? cs.boxShadow !== rest.boxShadow && cs.boxShadow !== "none" : cs.boxShadow !== "none";
      const borderDiff = rest
        ? curBorder[0] !== rest.borderTop ||
          curBorder[1] !== rest.borderRight ||
          curBorder[2] !== rest.borderBottom ||
          curBorder[3] !== rest.borderLeft
        : false;
      const bgDiff = rest ? cs.backgroundColor !== rest.backgroundColor : false;

      if (!hasOutline && !boxShadowDiff && !borderDiff && !bgDiff) {
        stepFindings.push({
          id: "missing-or-fading-focus",
          subcheck: "missing-focus",
          selector,
          evidence: `focused element has no visible indicator (outline: ${cs.outlineStyle} ${cs.outlineWidth}, no box-shadow/border/background diff)`,
        });
      }

      // 2. Fading focus ring check (transition on outline / box-shadow / all with duration > 0)
      const props = (cs.transitionProperty || "").split(",").map((s) => s.trim().toLowerCase());
      const durs = (cs.transitionDuration || "0s").split(",").map((s) => s.trim());
      const parseDurationSec = (d) => (d.endsWith("ms") ? parseFloat(d) / 1000 : parseFloat(d) || 0);
      const FADING_PROPS = new Set(["all", "outline", "outline-color", "outline-width", "outline-offset", "box-shadow"]);
      for (let i = 0; i < props.length; i++) {
        const durRaw = durs[i % durs.length] || "0s";
        if (FADING_PROPS.has(props[i]) && parseDurationSec(durRaw) > 0) {
          stepFindings.push({
            id: "missing-or-fading-focus",
            subcheck: "fading-focus",
            selector,
            evidence: `fading focus ring: transition on "${props[i]}" (${durRaw})`,
          });
          break;
        }
      }

      // 3. Entirely obscured by a sticky/fixed element (all 4 corners + center hit it)
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dx = Math.min(4, Math.max(1, r.width * 0.15));
        const dy = Math.min(4, Math.max(1, r.height * 0.15));
        const pts = [
          [r.left + dx, r.top + dy],
          [r.right - dx, r.top + dy],
          [r.left + dx, r.bottom - dy],
          [r.right - dx, r.bottom - dy],
          [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
        ];
        const findStickyOrFixed = (node) => {
          let cur = node;
          while (cur && cur !== document.documentElement && !cur.contains(el)) {
            const pos = getComputedStyle(cur).position;
            if (pos === "sticky" || pos === "fixed") return cur;
            cur = cur.parentElement;
          }
          return null;
        };

        let inViewportPts = 0;
        let stickyHitPts = 0;
        let stickyEl = null;
        for (const [x, y] of pts) {
          if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
          inViewportPts++;
          const top = document.elementsFromPoint(x, y)[0];
          if (!top || top === el || el.contains(top) || top.contains(el)) continue;
          const cover = findStickyOrFixed(top);
          if (cover) {
            stickyHitPts++;
            if (!stickyEl) stickyEl = cover;
          }
        }
        if (inViewportPts === 5 && stickyHitPts === 5 && stickyEl) {
          stepFindings.push({
            id: "untrapped-or-obscured-focus",
            selector,
            evidence: `focused element completely covered by ${cssPath(stickyEl)} (position: ${getComputedStyle(stickyEl).position})`,
          });
        }
      }

      return { done: false, stepFindings };
    });

    if (probe.done) break;
    findings.push(...probe.stepFindings);
  }
  return findings;
}

// ---------------------------------------------------------------------------
// Pure finding aggregation, deduplication, and waiver filtering
// ---------------------------------------------------------------------------

export function capAndDedupeFindings(rawFindings, registry, targetUrl) {
  // 1. Cap per (id, viewport)
  const counts = new Map();
  const capped = [];
  for (const rf of rawFindings) {
    const cap = rf.id === "div-onclick-control" ? DIV_ONCLICK_CAP : DEFAULT_CAP_PER_ID;
    const key = `${rf.id}\0${rf.viewport}`;
    const n = counts.get(key) ?? 0;
    if (n >= cap) continue;
    counts.set(key, n + 1);
    capped.push(rf);
  }

  // 2. Dedupe identical (id, subcheck, selector) across viewports, keeping narrowest viewport
  const groups = new Map();
  for (const rf of capped) {
    const key = `${rf.id}\0${rf.subcheck || ""}\0${rf.selector}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(rf);
  }

  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.width - b.width || a.height - b.height);
    const primary = list[0];
    const otherVps = [...new Set(list.slice(1).map((x) => x.viewport))].filter((v) => v !== primary.viewport);
    const location = primary.isPageLevel ? targetUrl : `${primary.selector} @${primary.viewport}`;
    const evidence = otherVps.length > 0 ? `${primary.evidence} (also at ${otherVps.join(", ")})` : primary.evidence;

    if (primary.customFinding) {
      out.push({
        id: primary.id,
        tier: primary.customFinding.tier,
        priority: primary.customFinding.priority,
        fix: primary.customFinding.fix,
        check: "render check",
        location,
        evidence,
        viewport: primary.viewport,
      });
    } else {
      out.push(
        makeFinding(registry, primary.id, {
          check: "render check",
          location,
          evidence,
          viewport: primary.viewport,
        }),
      );
    }
  }
  return sortFindings(out);
}

function applyWaivers(findings, config, target) {
  const kept = [];
  const waivedMap = new Map();
  for (const f of findings) {
    const waiver = findWaiver(config, f, target);
    if (waiver) {
      const key = `${f.id}|${waiver.source}`;
      const cur = waivedMap.get(key) ?? { id: f.id, count: 0, reason: waiver.reason, source: waiver.source };
      cur.count++;
      waivedMap.set(key, cur);
    } else {
      kept.push(f);
    }
  }
  return { findings: kept, waived: [...waivedMap.values()] };
}

function mapAxeViolations(violations, viewport) {
  const raw = [];
  const vpLabel = `${viewport.width}x${viewport.height}`;
  for (const v of violations) {
    const mappedId = AXE_RULE_MAP[v.id];
    const id = mappedId || `axe:${v.id}`;
    const nodes = v.nodes?.length ? v.nodes : [{ target: ["document"], failureSummary: v.help }];
    for (const node of nodes) {
      const selector = Array.isArray(node.target) ? node.target.join(" ") : String(node.target || "document");
      const summary = (node.failureSummary || v.help || v.description || "").replace(/\s+/g, " ").trim();
      raw.push({
        id,
        subcheck: `axe-${v.id}`,
        selector,
        viewport: vpLabel,
        width: viewport.width,
        height: viewport.height,
        evidence: `${v.id}: ${summary}`,
        customFinding: mappedId ? null : { tier: "Floor", priority: 2, fix: v.help || v.description || `Fix axe rule ${v.id}` },
      });
    }
  }
  return raw;
}

// ---------------------------------------------------------------------------
// Main orchestrator
// ---------------------------------------------------------------------------

export async function runRenderGate(opts, { skillDir = SKILL_DIR } = {}) {
  const registry = loadRegistry(skillDir);
  const projectRoot = opts.root ? path.resolve(opts.root) : findProjectRoot(process.cwd());
  const config = loadProjectConfig(projectRoot, registry);
  const vpLabels = opts.viewports.map((v) => `${v.width}x${v.height}`);
  const screensDir = opts.noScreens ? null : path.resolve(opts.screensDir || path.join(projectRoot, ".slop", "screens"));

  for (const rej of config.rejected) {
    process.stderr.write(`warning: rejected waiver for ${rej.id} (${rej.source}): ${rej.why}\n`);
  }

  const { driver, errors: driverErrors } = await loadBrowserDriver(opts.chrome);
  if (!driver) {
    const unverified = [...registry.values()].filter((e) => e.checks.includes("Render")).map((e) => e.id);
    return {
      exitCode: 3,
      driverErrors,
      report: {
        tool: TOOL_NAME,
        version: TOOL_VERSION,
        url: opts.url,
        mode: opts.mode,
        status: "unverified",
        viewports: vpLabels,
        findings: [],
        waived: [],
        unverified,
        screenshots: [],
        summary: { Floor: 0, Reflex: 0, Judgment: 0 },
      },
    };
  }

  const rawFindings = [];
  const screenshots = [];
  const unverified = [];
  let axeRan = false;

  // Prefer 1280x800 for axe and keyboard walk; fall back to first viewport if 1280x800 was omitted.
  const axeViewport =
    opts.viewports.find((v) => v.width === 1280 && v.height === 800) ||
    opts.viewports.find((v) => v.width === 1280) ||
    opts.viewports[0];

  try {
    for (const vp of opts.viewports) {
      const vpLabel = `${vp.width}x${vp.height}`;
      const pageHandle = await driver.openPage({ width: vp.width, height: vp.height, reducedMotion: false });
      try {
        pageHandle.onPageError((msg) => {
          rawFindings.push({
            id: "script-error",
            subcheck: `pageerror:${msg.slice(0, 80)}`,
            selector: opts.url,
            isPageLevel: true,
            viewport: vpLabel,
            width: vp.width,
            height: vp.height,
            evidence: `pageerror: ${msg}`,
          });
        });
        pageHandle.onConsoleError((msg) => {
          rawFindings.push({
            id: "script-error",
            subcheck: `console:${msg.slice(0, 80)}`,
            selector: opts.url,
            isPageLevel: true,
            viewport: vpLabel,
            width: vp.width,
            height: vp.height,
            evidence: `console.error: ${msg}`,
          });
        });

        await pageHandle.goto(opts.url, opts.timeout);
        await pageHandle.wait(SETTLE_MS);

        // At-rest DOM geometry checks before scrolling.
        const atRest = await pageHandle.evaluate(evaluateAtRestChecks, {
          width: vp.width,
          height: vp.height,
          mode: opts.mode,
        });
        for (const item of atRest) {
          rawFindings.push({ ...item, viewport: vpLabel, width: vp.width, height: vp.height });
        }

        // Axe + keyboard walk once on the 1280x800 viewport (or fallback viewport).
        if (!axeRan && vp === axeViewport) {
          axeRan = true;
          const axeRes = await runAxeAudit(pageHandle, driver.name);
          if (axeRes.available) {
            rawFindings.push(...mapAxeViolations(axeRes.violations, vp));
          } else {
            for (const id of AXE_BACKED_IDS) {
              if (registry.has(id) && !unverified.includes(id)) unverified.push(id);
            }
          }

          const kbFindings = await runKeyboardWalk(pageHandle);
          for (const item of kbFindings) {
            rawFindings.push({ ...item, viewport: vpLabel, width: vp.width, height: vp.height });
          }
        }

        // Full scroll pass to trigger lazy loading, check broken images, then restore scroll 0.
        const brokenImgs = await evaluateBrokenImages(pageHandle);
        for (const item of brokenImgs) {
          rawFindings.push({ ...item, viewport: vpLabel, width: vp.width, height: vp.height });
        }

        // Save full-page screenshots at 375 and 1440 widths.
        if (screensDir && (vp.width === 375 || vp.width === 1440)) {
          fs.mkdirSync(screensDir, { recursive: true });
          const shotPath = path.join(screensDir, `${vp.width}x${vp.height}.png`);
          await pageHandle.screenshot(shotPath);
          screenshots.push(shotPath);
        }
      } finally {
        await pageHandle.close();
      }
    }

    // Reduced-motion pass at 1280x800.
    const rmVp = { width: 1280, height: 800 };
    const rmPage = await driver.openPage({ width: rmVp.width, height: rmVp.height, reducedMotion: true });
    try {
      await rmPage.goto(opts.url, opts.timeout);
      await rmPage.wait(SETTLE_MS);
      const rmFindings = await rmPage.evaluate(evaluateReducedMotion);
      for (const item of rmFindings) {
        rawFindings.push({ ...item, viewport: "1280x800", width: 1280, height: 800 });
      }
    } finally {
      await rmPage.close();
    }
  } finally {
    await driver.close();
  }

  const deduped = capAndDedupeFindings(rawFindings, registry, opts.url);
  const target = opts.target ? normalizeTarget(path.relative(projectRoot, path.resolve(opts.target)).split(path.sep).join("/")) : null;
  const { findings, waived } = applyWaivers(deduped, config, target);
  const summary = summarize(findings);
  const failed = summary.Floor > 0 || (opts.failOn === "reflex" && summary.Reflex > 0);

  return {
    exitCode: failed ? 1 : 0,
    driverErrors: [],
    report: {
      tool: TOOL_NAME,
      version: TOOL_VERSION,
      url: opts.url,
      mode: opts.mode,
      status: failed ? "fail" : "pass",
      viewports: vpLabels,
      findings,
      waived,
      unverified,
      screenshots,
      summary,
    },
  };
}

function printTextOutput(result, max) {
  const { exitCode, driverErrors, report } = result;
  if (exitCode === 3) {
    const lines = [
      `WARNING: browser tooling unavailable (${report.unverified.length} Render checks unverified).`,
      ...(driverErrors.length ? [`Details: ${driverErrors.join("; ")}`] : []),
      `Unverified: ${report.unverified.join(", ")}`,
      `Install: ${INSTALL_CMD}`,
    ];
    process.stdout.write(`${lines.join("\n")}\n`);
    return;
  }

  const body = formatReport(report.findings, { max });
  if (body) process.stdout.write(`${body}\n\n`);
  if (report.waived.length > 0) {
    const total = report.waived.reduce((acc, w) => acc + w.count, 0);
    process.stdout.write(`Waived: ${total} (${report.waived.map((w) => `${w.id}×${w.count}`).join(", ")})\n`);
  }
  if (report.unverified.length > 0) {
    process.stdout.write(`Unverified (axe unavailable): ${report.unverified.join(", ")}\n`);
  }
  if (report.screenshots.length > 0) {
    process.stdout.write(`Screenshots: ${report.screenshots.join(", ")}\n`);
  }
  const s = report.summary;
  process.stdout.write(
    `${report.status.toUpperCase()} (${report.url}, mode=${report.mode ?? "unset"}, viewports=${report.viewports.length}): Floor=${s.Floor} Reflex=${s.Reflex} Judgment=${s.Judgment}\n`,
  );
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`error: ${err.message}\n\n${USAGE}\n`);
    process.exit(2);
  }
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    process.exit(0);
  }

  let result;
  try {
    result = await runRenderGate(opts);
  } catch (err) {
    process.stderr.write(`error: ${err.message}\n`);
    process.exit(2);
  }

  if (opts.json) {
    if (result.exitCode === 3) {
      process.stderr.write(`Browser tooling unavailable. Install: ${INSTALL_CMD}\n`);
    }
    process.stdout.write(`${JSON.stringify(result.report, null, 2)}\n`);
  } else {
    printTextOutput(result, opts.max);
  }
  process.exit(result.exitCode);
}

if (isEntryPoint(import.meta.url)) {
  main();
}
