#!/usr/bin/env node
/**
 * slop-source-scan.mjs: zero-dependency static scanner for the ui-slop-guard skill.
 *
 * Usage:
 *   node slop-source-scan.mjs [target=.] [--json] [--strict-tokens] [--mode persuade|operate|read]
 *                             [--fail-on floor|reflex] [--max N] [--root DIR]
 *   node slop-source-scan.mjs --self-check [--guide path/to/ui-slop-guide.md]
 *
 * Exit codes: 0 pass; 1 a Floor finding (or a Reflex finding with --fail-on reflex),
 * or a failed self-check; 2 usage, config, or registry error.
 *
 * Pattern metadata (tier, check type, priority, fix) is parsed from ../references/*.md,
 * so the docs the agent reads and the gate it runs share one source of truth.
 * This module also exports the registry, config, and report helpers that
 * slop-render-gate.mjs and slop-log.mjs import.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const HEADING_RE = /^### (.+?) \(`([a-z0-9]+(?:-[a-z0-9]+)*)`\)\s*$/;
const META_RE = /^Tier: (Floor|Reflex|Judgment)(?: \(Reflex variant: ([^)]+)\))? · Check: ((?:Source|Render|Judgment)(?: \+ (?:Source|Render|Judgment))*) · Priority: ([1-4])$/;

/**
 * Parse references/*.md into the pattern registry.
 * Map<id, { id, title, tier, reflexVariant, checks, priority, spot, fix, keep, file }>
 * `reflexVariant` names the narrower case of a Floor pattern that reports at Reflex tier.
 */
export function loadRegistry(skillDir = SKILL_DIR) {
  const refDir = path.join(skillDir, "references");
  const registry = new Map();
  const errors = [];
  for (const name of fs.readdirSync(refDir).filter((f) => f.endsWith(".md")).sort()) {
    const lines = fs.readFileSync(path.join(refDir, name), "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      const h = HEADING_RE.exec(lines[i]);
      if (!h) continue;
      const [, title, id] = h;
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === "") j++;
      const meta = META_RE.exec(lines[j] ?? "");
      if (!meta) {
        errors.push(`${name}:${j + 1} ${id}: expected "Tier: … · Check: … · Priority: …"`);
        continue;
      }
      let end = j + 1;
      while (end < lines.length && !/^#{2,3} /.test(lines[end])) end++;
      const body = lines.slice(j + 1, end);
      const field = (label) => {
        const line = body.find((l) => l.startsWith(`- **${label}`));
        return line ? line.replace(/^- \*\*[^*]+\*\*\s*/, "").trim() : "";
      };
      if (meta[2] && meta[1] !== "Floor") errors.push(`${name}:${j + 1} ${id}: only a Floor pattern can name a Reflex variant`);
      const entry = {
        id,
        title,
        tier: meta[1],
        reflexVariant: meta[2] ?? null,
        checks: meta[3].split(" + "),
        priority: Number(meta[4]),
        spot: field("Spot it."),
        fix: field("Replace with."),
        keep: field("Keep it when"),
        file: `references/${name}`,
        line: i + 1,
      };
      if (registry.has(id)) errors.push(`${name}:${i + 1} duplicate id ${id}`);
      registry.set(id, entry);
    }
  }
  if (errors.length) throw new Error(`registry parse failed:\n${errors.join("\n")}`);
  if (registry.size === 0) throw new Error(`registry parse failed: no patterns found in ${refDir}`);
  return registry;
}

/** Walk up from `start` to the nearest dir holding .git, package.json, .slop, or DESIGN.md. */
export function findProjectRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  if (fs.existsSync(dir) && fs.statSync(dir).isFile()) dir = path.dirname(dir);
  for (let cur = dir; ; cur = path.dirname(cur)) {
    if ([".git", "package.json", ".slop", "DESIGN.md"].some((m) => fs.existsSync(path.join(cur, m)))) return cur;
    if (path.dirname(cur) === cur) return dir;
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw new Error(`cannot parse ${file}: ${err.message}`);
  }
}

export function globToRegExp(glob) {
  const src = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/?/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${src}${glob.endsWith("/") ? ".*" : "(?:/.*)?"}$`);
}

/** A pattern id can be waived when it is Reflex or Judgment, or Floor with a Reflex variant. */
export function isWaivable(entry) {
  return entry.tier !== "Floor" || Boolean(entry.reflexVariant);
}

/** Normalize a stored log `target` to a project-relative POSIX path, or null for project-wide. */
export function normalizeTarget(target) {
  if (!target) return null;
  const t = String(target).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  return t === "" || t === "." ? null : t;
}

/**
 * Collect waivers. DESIGN.md (`slop-allow: <id> <reason>`) and .slop/ignore.json (`allow`)
 * apply project-wide. In .slop/log.json, the newest entry for each `target` contributes its
 * waivers: an entry without a target applies project-wide, and an entry with a target applies
 * only to files inside that path. A build on one route therefore keeps another route's waivers.
 * Unknown ids and pure Floor ids are rejected; `findWaiver` never waives a Floor-tier finding.
 * Returns { waivers: [{ id, reason, source, scope }], rejected, ignorePaths, strictTokens }.
 */
export function loadProjectConfig(root, registry) {
  const waivers = [];
  const rejected = [];
  const offer = (id, reason, source, scope = null) => {
    const entry = registry.get(id);
    if (!entry) return rejected.push({ id, source, why: "unknown pattern id" });
    if (!isWaivable(entry)) return rejected.push({ id, source, why: "Floor gates are never waivable" });
    if (!reason || !reason.trim()) return rejected.push({ id, source, why: "waiver needs a written reason" });
    waivers.push({ id, reason: reason.trim(), source, scope });
  };

  const designPath = path.join(root, "DESIGN.md");
  if (fs.existsSync(designPath)) {
    for (const m of fs.readFileSync(designPath, "utf8").matchAll(/slop-allow:\s*([a-z0-9-]+)\s+([^\n]*?)\s*(?:-->)?\s*$/gm)) {
      offer(m[1], m[2], "DESIGN.md");
    }
  }
  const ignore = readJson(path.join(root, ".slop", "ignore.json"), {});
  for (const [id, reason] of Object.entries(ignore.allow ?? {})) offer(id, reason, ".slop/ignore.json");
  const log = readJson(path.join(root, ".slop", "log.json"), { entries: [] });
  const newestByTarget = new Map();
  for (const e of log.entries ?? []) newestByTarget.set(normalizeTarget(e.target), e);
  for (const [scope, e] of newestByTarget) {
    for (const w of e.waivers ?? []) offer(w.id, w.reason, scope ? `.slop/log.json (${scope})` : ".slop/log.json", scope);
  }

  return {
    waivers,
    rejected,
    ignorePaths: (ignore.ignorePaths ?? []).map(globToRegExp),
    strictTokens: Boolean(ignore.strictTokens),
  };
}

/**
 * The waiver that covers `finding` at project-relative `relPath`, or null. Floor-tier findings
 * are never waived. A scoped waiver needs a `relPath` inside its scope.
 */
export function findWaiver(config, finding, relPath = null) {
  if (finding.tier === "Floor") return null;
  const inScope = (scope) => scope === null || (relPath !== null && (relPath === scope || relPath.startsWith(`${scope}/`)));
  return config.waivers.find((w) => w.id === finding.id && inScope(w.scope)) ?? null;
}

const PRIORITY_LABEL = {
  1: "Broken and Floor gates",
  2: "Hard to read or inaccessible",
  3: "Weak structure",
  4: "Template tells",
};
const TIER_ORDER = { Floor: 0, Reflex: 1, Judgment: 2 };

/**
 * Build a finding from a registry entry. `check` is the report label:
 * "source check", "render check", or "judgment call".
 */
export function makeFinding(registry, id, fields) {
  const entry = registry.get(id);
  if (!entry) throw new Error(`detector emitted unknown pattern id: ${id}`);
  return { id, tier: entry.tier, priority: entry.priority, fix: entry.fix, ...fields };
}

export function sortFindings(findings) {
  return findings.sort(
    (a, b) =>
      a.priority - b.priority ||
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      String(a.location).localeCompare(String(b.location)) ||
      (a.line ?? 0) - (b.line ?? 0),
  );
}

/** One finding in the guide's report format. */
export function formatFinding(f) {
  const where = f.line ? `${f.location}:${f.line}` : f.location;
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  return `[${f.id}] ${where} (${f.check})\nEvidence: ${clip(f.evidence.replace(/\s+/g, " ").trim(), 220)}\nFix: ${clip(f.fix, 260)}`;
}

/** Text report grouped by priority, then tier. Returns the string. */
export function formatReport(findings, { max = 60 } = {}) {
  const out = [];
  let shown = 0;
  let group = "";
  for (const f of sortFindings(findings)) {
    if (shown >= max) break;
    const g = `-- P${f.priority} ${PRIORITY_LABEL[f.priority]} · ${f.tier} --`;
    if (g !== group) {
      out.push("", g);
      group = g;
    }
    out.push(formatFinding(f));
    shown++;
  }
  if (findings.length > shown) {
    const rest = {};
    for (const f of sortFindings(findings).slice(shown)) rest[f.id] = (rest[f.id] ?? 0) + 1;
    out.push("", `… ${findings.length - shown} more (use --json or --max): ${Object.entries(rest).map(([k, v]) => `${k}×${v}`).join(", ")}`);
  }
  return out.join("\n").trim();
}

export function summarize(findings) {
  const s = { Floor: 0, Reflex: 0, Judgment: 0 };
  for (const f of findings) s[f.tier]++;
  return s;
}

/** True when this module is the process entry point (symlink-safe). */
export function isEntryPoint(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1])).href === pathToFileURL(fs.realpathSync(fileURLToPath(metaUrl))).href;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// File model
// ---------------------------------------------------------------------------

const UI_EXTS = new Set([".html", ".htm", ".css", ".scss", ".less", ".jsx", ".tsx", ".vue", ".svelte", ".astro"]);
const MARKUP_EXTS = new Set([".html", ".htm", ".jsx", ".tsx", ".vue", ".svelte", ".astro"]);
const STYLE_EXTS = new Set([".css", ".scss", ".less"]);
// Scaffold residue also hides in these non-UI files.
const SCAFFOLD_FILE_RE = /^(?:package\.json|vite\.config\.[cm]?[jt]s|site\.webmanifest|manifest\.json)$/;
const IGNORED_DIRS = new Set([
  "node_modules", ".next", "dist", "build", ".git", ".slop", "out", "coverage",
  ".svelte-kit", ".astro", ".turbo", ".vercel", ".nuxt", ".output", ".cache",
]);
const MAX_BYTES = 1_500_000;
// Tests, stories, and mocks hold fixture data on purpose; they never ship as UI.
const NON_SHIPPING_RE = /(?:^|\/)(?:__tests__|__mocks__|__fixtures__|e2e)\/|\.(?:test|spec|stories|story)\.[cm]?[jt]sx?$/;
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

const blank = (s) => s.replace(/[^\n]/g, " ");
const clip = (s, n = 140) => {
  const t = String(s).replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Replace comments with spaces so offsets and line numbers stay valid. */
function maskComments(text, ext) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (MARKUP_EXTS.has(ext)) out = out.replace(/<!--[\s\S]*?-->/g, blank);
  if (![".css", ".html", ".htm", ".json"].includes(ext)) {
    out = out.replace(/(^|[\s;{}])(\/\/[^\n]*)/g, (m, pre, c) => pre + blank(c));
  }
  return out;
}

/** Index of the brace that closes the one at `open`, skipping quoted strings. */
function matchBrace(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return text.length;
}

/** All string-literal contents inside a JS expression, joined by spaces. */
function stringsIn(src) {
  return [...src.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*?)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, " ")).join(" ");
}

const CLASS_ATTR_RE = /(?:^|\s)(?::class|v-bind:class|class:list|className|class)\s*=\s*/g;

/** Class string of a tag: plain attributes, JSX expressions (cn/clsx), Vue and Astro bindings. */
function classOf(attrs) {
  const parts = [];
  for (const m of attrs.matchAll(CLASS_ATTR_RE)) {
    const start = m.index + m[0].length;
    const ch = attrs[start];
    if (ch === '"' || ch === "'") {
      const close = attrs.indexOf(ch, start + 1);
      if (close < 0) continue;
      const v = attrs.slice(start + 1, close);
      parts.push(/["'`]/.test(v) ? stringsIn(v) : v);
    } else if (ch === "{") {
      parts.push(stringsIn(attrs.slice(start + 1, matchBrace(attrs, start))));
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Tolerant tag scanner for HTML, JSX, Vue, Svelte, and Astro. Returns opening tags with
 * attributes, class string, and ancestor names. JSX braces and quotes are tracked so
 * `onClick={() => a > b}` does not end the tag early.
 */
function parseTags(text) {
  const opens = [];
  const stack = [];
  // Index of every `>` that ends a real opening or closing tag; text nodes must start at one.
  opens.boundaries = new Set();
  const re = /<(\/?)([A-Za-z][\w.:-]*)/g;
  let m;
  while ((m = re.exec(text))) {
    const [tok, slash, name] = m;
    if (slash) {
      const gt = text.indexOf(">", m.index);
      if (gt >= 0 && /^\s*$/.test(text.slice(m.index + tok.length, gt))) opens.boundaries.add(gt);
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    let i = m.index + tok.length;
    if (!/[\s>/]/.test(text[i] ?? "")) continue;
    let depth = 0;
    let quote = null;
    let end = -1;
    for (; i < text.length && i - m.index < 6000; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth <= 0) {
        end = i;
        break;
      }
    }
    if (end < 0) continue;
    const attrs = text.slice(m.index + tok.length, end);
    const tag = {
      name,
      attrs,
      index: m.index,
      end: end + 1,
      selfClosing: attrs.trimEnd().endsWith("/") || VOID_TAGS.has(name),
      ancestors: stack.map((s) => s.name),
      ancestorTags: stack.slice(),
      cls: classOf(attrs),
    };
    opens.push(tag);
    opens.boundaries.add(end);
    if (!tag.selfClosing) stack.push(tag);
  }
  return opens;
}

/** Split `md:hover:bg-[url(a:b)]` into variants and base, ignoring colons inside brackets. */
function splitVariant(tok) {
  let depth = 0;
  let cut = -1;
  for (let i = 0; i < tok.length; i++) {
    const c = tok[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === ":" && depth === 0) cut = i;
  }
  return cut < 0 ? { variants: "", base: tok } : { variants: tok.slice(0, cut), base: tok.slice(cut + 1) };
}
const tokensOf = (cls) => (cls ? cls.split(" ").filter(Boolean) : []);
const baseOf = (tok) => splitVariant(tok).base.replace(/^!|!$/g, "");
/** True when any token's base utility (variants stripped) matches. */
const hasTok = (cls, re) => tokensOf(cls).some((t) => re.test(baseOf(t)));
/** True when a token with no variant prefix matches. */
const hasPlainTok = (cls, re) => tokensOf(cls).some((t) => !splitVariant(t).variants && re.test(baseOf(t)));
const tagEvidence = (tag) => clip(`<${tag.name}${tag.attrs}>`, 160);
/** Attributes with quoted values and JSX expressions emptied, so `cn(disabled && "x")` is not an attribute. */
function topAttrs(attrs) {
  let out = attrs.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""');
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/\{[^{}]*\}/g, "{}");
  }
  return out;
}
/**
 * The value of one attribute without its quotes and braces: "" when it has none, undefined when the tag lacks the attribute.
 * Knows HTML, JSX, Vue's `:name` and `v-bind:name`, and Svelte's `{name}`.
 */
function attrValue(attrs, name) {
  const braces = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`;
  const attr = new RegExp(String.raw`(${braces})|([^\s=/>"'{}]+)(?:\s*=\s*("[^"]*"|'[^']*'|${braces}|[^\s"'{}>]+))?`, "g");
  for (const [, shorthand, key, value = ""] of attrs.matchAll(attr)) {
    if (shorthand?.slice(1, -1).trim() === name) return name;
    if (key?.toLowerCase().replace(/^(?:v-bind)?:/, "") !== name) continue;
    let out = value;
    for (let prev = null; prev !== out; ) {
      prev = out;
      out = out.replace(/^(["'`])(.*)\1$/s, "$2").replace(/^\{(.*)\}$/s, "$1").trim();
    }
    return out;
  }
  return undefined;
}
const stripTags = (s) => s.replace(/<[^>]*>/g, " ").replace(/\{[^{}]*\}/g, " ").replace(/\s+/g, " ").trim();

const UTILITY_WORDS = new Set(
  "flex grid block inline hidden relative absolute fixed sticky static container uppercase lowercase capitalize italic truncate underline rounded border shadow transition contents table group peer antialiased".split(" "),
);

/** Heuristic: does a string literal read as user-facing prose rather than classes or code? */
function isProse(s) {
  const t = s.trim();
  if (t.length < 4 || /[{};=<>\\]|=>|\$\{|^(?:https?:|mailto:|tel:|\/|\.{1,2}\/|#|@)/.test(t)) return false;
  const tokens = t.split(/\s+/);
  if (tokens.length < 2) return false;
  let classish = 0;
  let wordish = 0;
  for (const tok of tokens) {
    if (/[:[\]/]/.test(tok) && !/^[\p{L}'’]+[:/]?$/u.test(tok)) classish++;
    else if (/^-?[a-z0-9]+(?:-[a-z0-9.]+)+$/.test(tok)) classish++;
    else if (UTILITY_WORDS.has(tok)) classish++;
    else if (/^[\p{L}\p{N}'’"“”.,!?;:()&%$#+—–·…-]+$/u.test(tok)) wordish++;
  }
  return wordish >= 2 && classish / tokens.length < 0.34;
}

class SourceFile {
  constructor(abs, rel, raw) {
    this.abs = abs;
    this.rel = rel;
    this.raw = raw;
    this.ext = path.extname(abs).toLowerCase();
    this.base = path.basename(abs);
    this.isMarkup = MARKUP_EXTS.has(this.ext);
    this.isStyle = STYLE_EXTS.has(this.ext);
    this.isUi = UI_EXTS.has(this.ext);
    this.masked = maskComments(raw, this.ext);
    this.cache = new Map();
  }

  lazy(key, fn) {
    if (!this.cache.has(key)) this.cache.set(key, fn());
    return this.cache.get(key);
  }

  /** matchAll over comment-masked text. `re` must be global. */
  find(re) {
    return this.masked.matchAll(re);
  }

  has(re) {
    re.lastIndex = 0;
    return re.test(this.masked);
  }

  lineOf(index) {
    const starts = this.lazy("lines", () => {
      const a = [0];
      for (let i = 0; i < this.raw.length; i++) if (this.raw.charCodeAt(i) === 10) a.push(i + 1);
      return a;
    });
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  /** The trimmed source line containing `index`, for single-line evidence. */
  lineTextAt(index) {
    const start = this.raw.lastIndexOf("\n", index - 1) + 1;
    const end = this.raw.indexOf("\n", index);
    return this.raw.slice(start, end < 0 ? undefined : end).trim();
  }

  get tags() {
    return this.lazy("tags", () => (this.isMarkup ? parseTags(this.masked) : []));
  }

  /** Name of the tag attribute whose value contains `index` (e.g. "placeholder"), or null. */
  attrAt(index) {
    const tags = this.tags;
    let lo = 0;
    let hi = tags.length - 1;
    let hit = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tags[mid].index <= index) {
        hit = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    for (let k = hit; k >= 0 && k > hit - 8; k--) {
      const tag = tags[k];
      if (index >= tag.end) continue;
      const before = tag.attrs.slice(0, index - tag.index - tag.name.length - 1);
      const names = [...before.matchAll(/(?:^|\s)([\w:@.-]+)\s*=\s*/g)];
      return names.length ? names[names.length - 1][1] : null;
    }
    return null;
  }

  /** CSS rule blocks from stylesheets and <style> elements: { selector, body, index, bodyIndex }. */
  get blocks() {
    return this.lazy("blocks", () => {
      const regions = this.isStyle
        ? [{ text: this.masked, offset: 0 }]
        : this.isMarkup
          ? [...this.masked.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/g)].map((m) => ({ text: m[2], offset: m.index + m[1].length }))
          : [];
      const out = [];
      for (const r of regions) {
        for (const m of r.text.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
          const lead = m[1].length - m[1].trimStart().length;
          out.push({ selector: m[1].trim(), body: m[2], index: r.offset + m.index + lead, bodyIndex: r.offset + m.index + m[1].length + 1 });
        }
      }
      return out;
    });
  }

  /** CSS declarations: { block, prop, value, index }. */
  get decls() {
    return this.lazy("decls", () => {
      const out = [];
      for (const block of this.blocks) {
        let off = 0;
        for (const part of block.body.split(";")) {
          const c = part.indexOf(":");
          if (c > 0) {
            const lead = part.length - part.trimStart().length;
            out.push({ block, prop: part.slice(0, c).trim().toLowerCase(), value: part.slice(c + 1).trim(), index: block.bodyIndex + off + lead });
          }
          off += part.length + 1;
        }
      }
      return out;
    });
  }

  /** @keyframes rules: { name, body, index }. */
  get keyframes() {
    return this.lazy("keyframes", () =>
      [...this.masked.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)].map((m) => {
        const open = m.index + m[0].length - 1;
        return { name: m[1], body: this.masked.slice(open + 1, matchBrace(this.masked, open)), index: m.index };
      }),
    );
  }

  /** User-facing copy: markup text nodes plus prose-like string literals. { text, index, kind }. */
  get copy() {
    return this.lazy("copy", () => {
      if (!this.isMarkup) return [];
      const out = [];
      const ranges = [];
      const markup = [".jsx", ".tsx"].includes(this.ext)
        ? this.masked
        : this.masked.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, blank);
      const boundaries = this.tags.boundaries ?? new Set();
      for (const m of markup.matchAll(/>([^<>{}]*\p{L}[^<>{}]*)</gu)) {
        // Only text between real tags: skips TypeScript generics such as `Promise<void>`.
        if (!boundaries.has(m.index) || !/[A-Za-z/!]/.test(markup[m.index + m[0].length] ?? "")) continue;
        if (/[;=]|=>|\)\s*:|\b(?:const|return|import|export)\b/.test(m[1])) continue;
        const lead = m[1].length - m[1].trimStart().length;
        const start = m.index + 1 + lead;
        out.push({ text: m[1].trim(), index: start, kind: "text" });
        ranges.push([m.index, m.index + m[0].length]);
      }
      for (const m of this.masked.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n]){3,400}?)\1/g)) {
        if (ranges.some(([a, b]) => m.index > a && m.index < b)) continue;
        if (isProse(m[2])) out.push({ text: m[2], index: m.index + 1, kind: "string" });
      }
      return out;
    });
  }

  /** Page-level dark background heuristic (variant-prefixed utilities do not count). */
  get isDark() {
    return this.lazy("dark", () =>
      /(?<![\w:-])bg-(?:black|(?:zinc|slate|neutral|gray|stone)-9[05]0)(?![\w/-])|background(?:-color)?\s*:\s*(?:#(?:0[0-9a-f]|1[0-9a-f])(?:[0-9a-f]{4})?\b|#000\b|black\b)|--(?:color-)?(?:bg|background|canvas|surface)[\w-]*\s*:\s*#[01][0-9a-f]{2}(?:[0-9a-f]{3})?\b/i.test(this.masked),
    );
  }
}

/** Text between a tag and its first matching close tag. */
function innerOf(f, tag, limit = 2000) {
  if (tag.selfClosing) return "";
  const close = f.masked.indexOf(`</${tag.name}`, tag.end);
  return close < 0 ? "" : f.masked.slice(tag.end, Math.min(close, tag.end + limit));
}

// ---------------------------------------------------------------------------
// Color math
// ---------------------------------------------------------------------------

function parseColor(s) {
  const str = String(s).trim().toLowerCase();
  if (str === "white") return { r: 255, g: 255, b: 255 };
  if (str === "black") return { r: 0, g: 0, b: 0 };
  let m = /^#([0-9a-f]{3,8})\b/.exec(str);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(str);
  if (m) {
    const ch = (v) => (v.endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v));
    return { r: ch(m[1]), g: ch(m[2]), b: ch(m[3]) };
  }
  return null;
}
const firstColorIn = (value) => {
  const m = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/i.exec(value);
  return m ? parseColor(m[0]) : null;
};
function luminance({ r, g, b }) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function toHsl({ r, g, b }) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? ((G - B) / d + (G < B ? 6 : 0)) * 60 : max === G ? ((B - R) / d + 2) * 60 : ((R - G) / d + 4) * 60;
  return { h, s, l };
}
const isGrayish = (c) => toHsl(c).s < 0.15;
/** sRGB (0 to 255) to OKLCH { L, C, H }, the color space the references and theme use. */
function toOklch({ r, g, b }) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(a, bb), H: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}
/** Any hex, rgb(), or oklch() string to OKLCH, or null. */
function colorToOklch(s) {
  const m = /^oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)/i.exec(s.trim());
  if (m) {
    const pct = (v, full) => (v.endsWith("%") ? (parseFloat(v) / 100) * full : parseFloat(v));
    return { L: pct(m[1], 1), C: pct(m[2], 0.4), H: parseFloat(m[3]) };
  }
  const c = parseColor(s);
  return c ? toOklch(c) : null;
}
/** Warm off-white: light, red >= green >= blue, with a visible warm cast. */
const isWarmOffWhite = ({ r, g, b }) => r >= 0xf0 && r >= g && g >= b && r - b >= 6 && r - b <= 40 && g - b >= 3;

// ---------------------------------------------------------------------------
// Detectors. Each declares the ids it may emit; `emit` rejects any other id,
// and --self-check proves every declared id exists in the registry.
// ---------------------------------------------------------------------------

const TW_GRAY = "(?:gray|slate|zinc|neutral|stone)";
const TW_SAT = "(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)";
const EMOJI_RE = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)/gu;
const OVERUSED_FONT_RE = /^(?:Inter|Geist|Space Grotesk|Roboto|Poppins|Open Sans|Lato)(?!\s*(?:Mono|Slab|Flex|Condensed|Serif))\b/i;
const GENERIC_FONT_RE = /^(?:inherit|initial|unset|revert|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|sans-serif|serif|monospace|cursive|fantasy|emoji|math|-apple-system|BlinkMacSystemFont|Segoe UI|Helvetica(?: Neue)?|Arial|Apple Color Emoji|Segoe UI Emoji|Noto Color Emoji)$/i;
const FOCUSABLE_TAG_RE = /^(?:button|a|input|select|textarea|summary|Link|NavLink|Button|Input|Select|Textarea)$/;
const HANDLER_RE = /(?:^|\s)(?:onClick|onclick|@click|v-on:click|on:click|\(click\))\s*=/;
const SOURCED_RE = /data-source\s*=|<cite\b|\bcite\s*=/;

const D = (ids, run) => ({ ids: [].concat(ids), run });

/** Font families declared or imported in one file: [{ name, index }]. */
function fontFamilies(f) {
  return f.lazy("fonts", () => {
    const out = [];
    const first = (v) => v.split(",")[0].trim().replace(/^["']|["']$/g, "");
    for (const m of f.find(/(?:font-family|--font-[\w-]+)\s*:\s*([^;}{\n]+)/g)) {
      const name = first(m[1]);
      if (name && !GENERIC_FONT_RE.test(name) && !/^var\(|^theme\(|^\$/.test(name)) out.push({ name, index: m.index });
    }
    for (const m of f.find(/fontFamily\s*:\s*["'`]([^"'`]+)/g)) {
      const name = first(m[1]);
      if (name && !GENERIC_FONT_RE.test(name) && !/^var\(/.test(name)) out.push({ name, index: m.index });
    }
    for (const m of f.find(/fonts\.googleapis\.com\/css2?\?([^"'\s)]+)/g)) {
      for (const fm of m[1].matchAll(/family=([^&:;]+)/g)) out.push({ name: decodeURIComponent(fm[1].replace(/\+/g, " ")), index: m.index });
    }
    for (const m of f.find(/import\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/g)) {
      for (const n of m[1].split(",")) {
        const name = n.trim().split(/\s+as\s+/)[0];
        if (name) out.push({ name: name.replace(/_/g, " "), index: m.index });
      }
    }
    for (const m of f.find(/@fontsource(?:-variable)?\/([\w-]+)/g)) out.push({ name: m[1].replace(/-/g, " "), index: m.index });
    for (const m of f.find(/from\s*["']geist\/font\/(sans|mono)["']/g)) out.push({ name: m[1] === "mono" ? "Geist Mono" : "Geist", index: m.index });
    for (const tag of f.tags) {
      for (const t of tokensOf(tag.cls)) {
        const fm = /^font-\[['"]?([^'"\],]+)/.exec(baseOf(t));
        if (fm) out.push({ name: fm[1].replace(/_/g, " "), index: tag.index });
      }
    }
    return out;
  });
}

/** Shadow lists split on top-level commas: "0 0 4px red, 1px 1px 0 #000". */
const splitShadows = (v) => v.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
const shadowLengths = (s) => [...s.matchAll(/(-?\d*\.?\d+)(px|rem|em)?(?=\s|$)/g)].map((m) => parseFloat(m[1]) * (m[2] === "rem" || m[2] === "em" ? 16 : 1));

const FILE_DETECTORS = [
  // ---- Design system (only with --strict-tokens) ----
  D(["design-system-color", "design-system-radius", "design-system-font-size", "design-system-font", "scaffolding-and-token-residue"], (f, emit, ctx) => {
    if (!ctx.strictTokens) return;
    for (const tag of f.tags) {
      for (const t of tokensOf(tag.cls)) {
        const b = baseOf(t);
        if (/^(?:bg|text|border|fill|stroke|ring|outline|from|via|to|shadow|decoration|accent|caret|divide|placeholder)-\[(?:#|rgb|hsl|oklch|color:)/.test(b)) emit("design-system-color", tag.index, t);
        else if (/^rounded(?:-[a-z]{1,2})?-\[(?!var\()/.test(b)) emit("design-system-radius", tag.index, t);
        else if (/^text-\[\d/.test(b)) emit("design-system-font-size", tag.index, t);
        else if (/^font-\[/.test(b)) emit("design-system-font", tag.index, t);
        else if (/^-?(?:p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end)-\[(?!var\()/.test(b)) {
          emit("scaffolding-and-token-residue", tag.index, `${t} (design-system-spacing: use a --space-* token)`);
        }
      }
    }
    for (const d of f.decls) {
      if (d.prop.startsWith("--") || /var\(/.test(d.value)) continue;
      if (/^(?:color|background(?:-color)?|border(?:-[a-z]+)?-color|fill|stroke|outline-color)$/.test(d.prop) && /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i.test(d.value)) emit("design-system-color", d.index, `${d.prop}: ${d.value}`);
      else if (d.prop === "border-radius" && /[1-9]\d*(?:\.\d+)?(?:px|rem)/.test(d.value)) emit("design-system-radius", d.index, `${d.prop}: ${d.value}`);
      else if (d.prop === "font-size" && /\d(?:px|rem|em)/.test(d.value)) emit("design-system-font-size", d.index, `${d.prop}: ${d.value}`);
      else if (/^(?:padding|margin|gap|row-gap|column-gap|inset)(?:-[a-z-]+)?$/.test(d.prop) && /(?:^|\s)-?\d*\.?[1-9]\d*(?:px|rem|em)\b/.test(d.value)) {
        emit("scaffolding-and-token-residue", d.index, `${d.prop}: ${d.value} (design-system-spacing: use a --space-* token)`);
      }
    }
  }),

  // ---- Color and contrast ----
  D(["low-contrast", "gray-on-color"], (f, emit) => {
    for (const tag of f.tags) {
      const ownBg = tokensOf(tag.cls).find((t) => !splitVariant(t).variants && /^bg-/.test(t));
      const darkBg = ownBg ? /^bg-(?:black|[a-z]+-(?:8|9)\d0)\b/.test(ownBg) : f.isDark;
      const lightGray = new RegExp(`^text-${TW_GRAY}-(?:200|300|400)$`);
      const darkGray = new RegExp(`^text-${TW_GRAY}-(?:600|700|800|900)$`);
      const textTok = tokensOf(tag.cls).find((t) => !splitVariant(t).variants && (darkBg ? darkGray : lightGray).test(t));
      if (textTok && !(ownBg && new RegExp(`^bg-${TW_SAT}-`).test(ownBg))) emit("low-contrast", tag.index, `${textTok} on a ${darkBg ? "dark" : "light"} background: ${tagEvidence(tag)}`);
      if (hasPlainTok(tag.cls, new RegExp(`^bg-${TW_SAT}-[5-9]00$`)) && hasPlainTok(tag.cls, new RegExp(`^text-${TW_GRAY}-[3-7]00$`))) emit("gray-on-color", tag.index, tagEvidence(tag));
    }
    for (const block of f.blocks) {
      const get = (re) => f.decls.find((d) => d.block === block && re.test(d.prop));
      const fg = get(/^color$/);
      const bg = get(/^background(?:-color)?$/);
      if (!fg || !bg) continue;
      const a = firstColorIn(fg.value);
      const b = firstColorIn(bg.value);
      if (!a || !b) continue;
      const ratio = contrastRatio(a, b);
      if (ratio < 4.5) emit("low-contrast", fg.index, `${block.selector}: color ${fg.value} on ${bg.value} = ${ratio.toFixed(2)}:1`);
      const hb = toHsl(b);
      if (isGrayish(a) && hb.s > 0.45 && hb.l > 0.2 && hb.l < 0.7) emit("gray-on-color", fg.index, `${block.selector}: gray ${fg.value} on ${bg.value}`);
    }
  }),
  D(["radial-halo", "radial-spotlight-glow"], (f, emit) => {
    const id = f.isDark ? "radial-halo" : "radial-spotlight-glow";
    for (const m of f.find(/radial-gradient\(/g)) emit(id, m.index, `${m[0]} on a ${f.isDark ? "dark" : "light"} page`);
    for (const tag of f.tags) {
      if (hasTok(tag.cls, /^absolute$/) && hasTok(tag.cls, /^rounded-full$/) && hasTok(tag.cls, /^blur-(?:2xl|3xl|\[\d{2,}px\])$/)) emit(id, tag.index, `blurred blob ${tagEvidence(tag)}`);
    }
  }),
  D("ai-color-palette", (f, emit) => {
    const violet = /^(?:from|via|to)-(?:purple|violet|indigo|fuchsia|pink|cyan)-\d{2,3}(?:\/\d+)?$/;
    for (const tag of f.tags) {
      if (hasTok(tag.cls, violet) && hasTok(tag.cls, /^(?:bg-gradient-to-|bg-linear-|bg-radial|bg-conic|from-)/)) emit("ai-color-palette", tag.index, tagEvidence(tag));
      else if (f.isDark && hasPlainTok(tag.cls, /^text-cyan-(?:300|400)$/)) emit("ai-color-palette", tag.index, `cyan accent on near-black: ${tagEvidence(tag)}`);
    }
    // OKLCH hue 265 to 315 is indigo through purple. The closed theme's default accent sits at 250.
    for (const m of f.find(/linear-gradient\(((?:[^()]|\([^()]*\))*)\)/g)) {
      const stops = [...m[1].matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\([^)]*\)|oklch\([^)]*\)/gi)].map((c) => colorToOklch(c[0])).filter(Boolean);
      if (stops.length >= 2 && stops.some(({ C, H }) => C > 0.1 && H >= 265 && H <= 315)) emit("ai-color-palette", m.index, clip(m[0]));
    }
  }),
  D("dark-glow", (f, emit) => {
    for (const m of f.find(/(?:box-shadow|text-shadow|boxShadow|textShadow)\s*:\s*["'`]?([^;"'`}]+)/g)) {
      for (const s of splitShadows(m[1])) {
        const [x, y, blur] = shadowLengths(s);
        if (x !== 0 || y !== 0 || !(blur >= 8)) continue;
        const color = firstColorIn(s);
        const glowVar = /var\(--[\w-]*(?:glow|neon|accent|primary|brand)/.test(s);
        if (glowVar || (color && !isGrayish(color))) emit("dark-glow", m.index, clip(m[0]));
      }
    }
    for (const tag of f.tags) {
      const t = tokensOf(tag.cls).find((x) => new RegExp(`^(?:shadow|drop-shadow)-(?:${TW_SAT.slice(3, -1)})-\\d{3}(?:/\\d+)?$|^(?:shadow|drop-shadow)-\\[0_0_\\d+px_`).test(baseOf(x)));
      if (t) emit("dark-glow", tag.index, `${t} ${tagEvidence(tag)}`);
    }
  }),
  D("gradient-text", (f, emit) => {
    for (const m of f.find(/background-clip\s*:\s*text|\bbg-clip-text\b|(?:WebkitB|b)ackgroundClip\s*:\s*["']text/g)) emit("gradient-text", m.index, m[0]);
  }),
  D("cream-palette", (f, emit) => {
    const re = /(?:background(?:-color)?\s*:\s*|bg-\[|--(?:color-)?(?:bg|background|paper|surface|canvas|cream|base|page)[\w-]*\s*:\s*)(#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|oklch\([^)]*\))/gi;
    for (const m of f.find(re)) {
      const v = m[1];
      if (v.startsWith("#")) {
        const c = parseColor(v);
        if (c && isWarmOffWhite(c)) emit("cream-palette", m.index, m[0]);
      } else {
        const [L, C, H] = v.replace(/oklch\(|\)/g, "").split(/[\s/]+/).map(parseFloat);
        const l = L > 1 ? L / 100 : L;
        if (l >= 0.93 && C >= 0.008 && C <= 0.05 && H >= 55 && H <= 105) emit("cream-palette", m.index, m[0]);
      }
    }
  }),

  // ---- Visual details ----
  D("codex-grid-background", (f, emit) => {
    const line = String.raw`linear-gradient\((?:[^()]|\([^()]*\))*?(?<![\d.])1px\b(?:[^()]|\([^()]*\))*\)`;
    if (f.has(/background-size|bg-\[size:|backgroundSize/)) {
      for (const m of f.find(new RegExp(`${line}\\s*,\\s*${line}`, "g"))) emit("codex-grid-background", m.index, clip(m[0]));
    }
    for (const m of f.find(/<pattern\b[^>]*\bid=["'][^"']*grid/gi)) emit("codex-grid-background", m.index, clip(m[0]));
  }),
  D("hard-offset-shadow", (f, emit) => {
    for (const m of f.find(/(?:box-shadow|boxShadow)\s*:\s*["'`]?([^;"'`}]+)/g)) {
      for (const s of splitShadows(m[1])) {
        if (/\binset\b/.test(s)) continue;
        const [x, y, blur] = shadowLengths(s);
        if (blur === 0 && Math.max(Math.abs(x), Math.abs(y)) >= 4) emit("hard-offset-shadow", m.index, clip(m[0]));
      }
    }
    // shadow-[X_Y_0_color] or shadow-[X_Y_color] (no blur); either offset may carry the 4px.
    for (const m of f.find(/shadow-\[(-?[\d.]+)(?:px)?_(-?[\d.]+)(?:px)?_(?:0(?:px)?(?=[_\]])|(?=[#a-z]))/g)) {
      if (Math.max(Math.abs(parseFloat(m[1])), Math.abs(parseFloat(m[2]))) >= 4) emit("hard-offset-shadow", m.index, m[0]);
    }
  }),
  D("border-accent-on-rounded", (f, emit) => {
    for (const tag of f.tags) {
      if (
        hasTok(tag.cls, /^rounded-(?:md|lg|xl|2xl|3xl|full|\[)/) &&
        hasTok(tag.cls, /^border-(?:2|4|8|\[[2-9]px\])$/) &&
        hasTok(tag.cls, new RegExp(`^border-(?:${TW_SAT.slice(3, -1)})-\\d{3}$|^border-\\[#|^border-(?:primary|accent|brand)$`))
      ) emit("border-accent-on-rounded", tag.index, tagEvidence(tag));
    }
    for (const block of f.blocks) {
      const radius = /border-radius\s*:\s*(\d+)px/.exec(block.body);
      const border = /border(?:-width)?\s*:\s*([2-9]|\d{2,})px\s+solid\s+([^;]+)/.exec(block.body);
      if (radius && +radius[1] >= 6 && border) {
        const c = firstColorIn(border[2]);
        if (c && !isGrayish(c)) emit("border-accent-on-rounded", block.index, `${block.selector} { ${clip(block.body, 100)} }`);
      }
    }
  }),
  D("glassmorphism", (f, emit) => {
    const hits = [...f.find(/backdrop-filter\s*:\s*(?!none)[^;]*blur|(?<![\w-])backdrop-blur(?:-(?!none)[\w[\]().-]+)?(?![\w-])|backdropFilter\s*:\s*["'`][^"'`]*blur/g)];
    if (hits.length > 2) emit("glassmorphism", hits[2].index, `${hits.length} backdrop blur layers in one file (cap: 2 per route)`);
  }),
  D("side-tab", (f, emit) => {
    for (const m of f.find(/border-(?:left|inline-start)(?:-width)?\s*:\s*(\d+(?:\.\d+)?)px([^;}"']*)/g)) {
      const c = firstColorIn(m[2]);
      if (+m[1] >= 3 && !(c && isGrayish(c))) emit("side-tab", m.index, clip(m[0]));
    }
    for (const tag of f.tags) {
      const t = tokensOf(tag.cls).find((x) => /^border-[ls]-(?:4|8|\[(?:[3-9]|\d{2})px\])$/.test(baseOf(x)));
      if (t) emit("side-tab", tag.index, `${t} ${tagEvidence(tag)}`);
    }
  }),
  D("gpt-thin-border-wide-shadow", (f, emit) => {
    for (const tag of f.tags) {
      if (hasTok(tag.cls, /^border(?:-\[1px\])?$/) && hasTok(tag.cls, /^shadow-(?:xl|2xl)$|^shadow-\[[^\]]*_(?:1[6-9]|[2-9]\d|\d{3})px/)) emit("gpt-thin-border-wide-shadow", tag.index, tagEvidence(tag));
    }
    for (const block of f.blocks) {
      if (!/border(?:-width)?\s*:\s*1px/.test(block.body)) continue;
      const sh = /box-shadow\s*:\s*([^;]+)/.exec(block.body);
      if (sh && splitShadows(sh[1]).some((s) => (shadowLengths(s)[2] ?? 0) >= 16)) emit("gpt-thin-border-wide-shadow", block.index, `${block.selector} { ${clip(block.body, 100)} }`);
    }
  }),
  D("repeating-stripes-gradient", (f, emit) => {
    for (const m of f.find(/repeating-(?:linear|radial|conic)-gradient\(/g)) emit("repeating-stripes-gradient", m.index, m[0]);
  }),
  D("over-round", (f, emit) => {
    for (const m of f.find(/border-radius\s*:\s*(\d+)px|rounded-\[(\d+)px\]/g)) {
      const v = +(m[1] ?? m[2]);
      if (v >= 32 && v < 999) emit("over-round", m.index, m[0]);
    }
  }),

  // ---- Typography ----
  D(["kicker-above-heading", "hero-eyebrow-chip"], (f, emit) => {
    if (!f.isMarkup) return;
    const attrs = String.raw`((?:[^>"'{}]|"[^"]*"|'[^']*'|\{[^{}]*\})*)`;
    const kicker = new RegExp(String.raw`<(p|span|div|small|strong)\b${attrs}>([^<]{1,48})<\/\1>\s*<h([1-3])\b`, "g");
    for (const m of f.find(kicker)) {
      const cls = classOf(m[2]);
      const words = m[3].trim().split(/\s+/).length;
      if (words > 5) continue;
      if (hasTok(cls, /^rounded-full$/) && m[4] === "1") emit("hero-eyebrow-chip", m.index, clip(m[0]));
      else if (hasTok(cls, /^(?:uppercase|tracking-(?:wide|wider|widest|\[.+\]))$/) || /\b(?:eyebrow|kicker|overline|pretitle|label)\b/.test(cls)) emit("kicker-above-heading", m.index, clip(m[0]));
    }
    const chip = new RegExp(String.raw`<(span|div|a|p|Badge)\b${attrs}>([\s\S]{1,200}?)<\/\1>\s*(?:<\/div>\s*)?<h1\b`, "g");
    for (const m of f.find(chip)) {
      const cls = classOf(m[2]);
      const words = stripTags(m[3]).split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
      if ((hasTok(cls, /^rounded-full$/) || m[1] === "Badge") && words >= 1 && words <= 6) emit("hero-eyebrow-chip", m.index, clip(m[0]));
    }
  }),
  D(["undersized-ui-text", "tiny-text"], (f, emit) => {
    const uiSel = /\b(?:nav|button|btn|label|footer|menu|tab|link|a|input|select|badge|chip|legend|summary)\b/i;
    for (const d of f.decls) {
      if (d.prop !== "font-size") continue;
      const m = /^(\d*\.?\d+)(px|rem|em)\b/.exec(d.value);
      if (!m) continue;
      const px = parseFloat(m[1]) * (m[2] === "px" ? 1 : 16);
      if (px < 12) emit(uiSel.test(d.block.selector) ? "undersized-ui-text" : "tiny-text", d.index, `${d.block.selector} { font-size: ${d.value} }`);
    }
    for (const tag of f.tags) {
      for (const t of tokensOf(tag.cls)) {
        const m = /^text-\[(\d*\.?\d+)(px|rem)\]$/.exec(baseOf(t));
        if (!m) continue;
        const px = parseFloat(m[1]) * (m[2] === "px" ? 1 : 16);
        if (px >= 12) continue;
        const ui = FOCUSABLE_TAG_RE.test(tag.name) || /^(?:label|nav|li|option|footer|small)$/.test(tag.name) || tag.ancestors.some((a) => /^(?:nav|footer|button|label)$/.test(a));
        emit(ui ? "undersized-ui-text" : "tiny-text", tag.index, `${t} ${tagEvidence(tag)}`);
      }
    }
    for (const m of f.find(/fontSize\s*:\s*(?:(\d+(?:\.\d+)?)(?=\s*[,}])|["'](\d+(?:\.\d+)?)px["'])/g)) {
      if (+(m[1] ?? m[2]) < 12) emit("tiny-text", m.index, m[0]);
    }
  }),
  D("tight-leading", (f, emit) => {
    const bodySel = /(?:^|[\s,>+~])(?:p|body|li|article|blockquote|dd|main|\.prose)(?=$|[\s,.:#[>+~])/;
    for (const d of f.decls) {
      if (d.prop !== "line-height" || !bodySel.test(d.block.selector)) continue;
      const m = /^(\d*\.?\d+)(%)?\s*(?:!important)?$/.exec(d.value);
      if (m && parseFloat(m[1]) / (m[2] ? 100 : 1) < 1.3) emit("tight-leading", d.index, `${d.block.selector} { line-height: ${d.value} }`);
    }
    for (const tag of f.tags) {
      if (!/^(?:p|li|blockquote|dd|article)$/.test(tag.name)) continue;
      const t = tokensOf(tag.cls).find((x) => /^leading-(?:none|tight|\[(?:0?\.\d+|1(?:\.[0-2]\d*)?)\])$/.test(baseOf(x)));
      if (t) emit("tight-leading", tag.index, `${t} on <${tag.name}>`);
    }
  }),
  D("flat-type-hierarchy", (f, emit) => {
    const size = (selRe) => {
      const d = f.decls.find((x) => x.prop === "font-size" && selRe.test(x.block.selector));
      const m = d && /^(\d*\.?\d+)(px|rem)$/.exec(d.value);
      return m ? { px: parseFloat(m[1]) * (m[2] === "px" ? 1 : 16), d } : null;
    };
    const h2 = size(/(?:^|,)\s*h2\s*(?:,|$)/);
    const body = size(/(?:^|,)\s*(?:p|body)\s*(?:,|$)/);
    if (h2 && body && h2.px < body.px * 1.2) emit("flat-type-hierarchy", h2.d.index, `h2 ${h2.px}px vs body ${body.px}px`);
  }),
  D("icon-tile-stack", (f, emit) => {
    for (const tag of f.tags) {
      if (!(hasTok(tag.cls, /^(?:size|h|w)-(?:10|11|12)$/) && hasTok(tag.cls, /^rounded(?:-(?:md|lg|xl|2xl|full))?$/) && hasTok(tag.cls, /^bg-/) && hasTok(tag.cls, /^(?:justify-center|place-items-center)$/))) continue;
      if (/^[\s\S]{0,500}?<(?:h[2-4]|CardTitle)\b/.test(f.masked.slice(tag.end, tag.end + 500))) emit("icon-tile-stack", tag.index, tagEvidence(tag));
    }
  }),
  D("italic-serif-display", (f, emit) => {
    const serifHint = /font-serif|\bserif\b|Instrument Serif|Fraunces|Playfair|DM Serif|Cormorant|Newsreader|EB Garamond|Libre Caslon|Lora\b/;
    for (const tag of f.tags) {
      if (!/^h[12]$/.test(tag.name)) continue;
      if (hasTok(tag.cls, /^italic$/)) emit("italic-serif-display", tag.index, tagEvidence(tag));
      else if (/<(?:em|i)\b/.test(innerOf(f, tag, 600)) && serifHint.test(f.masked)) emit("italic-serif-display", tag.index, `<${tag.name}> with an italic <em>/<i> in a serif display face`);
    }
    for (const d of f.decls) {
      if (d.prop === "font-style" && /italic/.test(d.value) && /\bh[12]\b|display|hero|headline|title/.test(d.block.selector)) emit("italic-serif-display", d.index, `${d.block.selector} { font-style: italic }`);
    }
  }),
  D("oversized-h1", (f, emit) => {
    for (const tag of f.tags) {
      if (tag.name !== "h1") continue;
      const words = stripTags(innerOf(f, tag, 800)).split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
      if (words > 8 && hasTok(tag.cls, /^text-(?:5xl|6xl|7xl|8xl|9xl|\[(?:[4-9]\d|1\d\d)px\]|\[(?:[3-9](?:\.\d+)?)rem\]|\[clamp)/)) emit("oversized-h1", tag.index, `${words}-word h1 at display size: ${tagEvidence(tag)}`);
    }
  }),
  D("extreme-negative-tracking", (f, emit) => {
    for (const m of f.find(/letter-spacing\s*:\s*-0?\.(?:0[3-9]|[1-9])\d*(?:em|rem)\b|letterSpacing\s*:\s*["']-0?\.(?:0[3-9]|[1-9])\d*em|\btracking-tighter\b|tracking-\[-0?\.(?:0[3-9]|[1-9])\d*em\]/g)) emit("extreme-negative-tracking", m.index, m[0]);
  }),
  D("overused-font", (f, emit) => {
    const seen = new Set();
    for (const fam of fontFamilies(f)) {
      const m = OVERUSED_FONT_RE.exec(fam.name);
      if (m && !seen.has(m[0].toLowerCase())) {
        seen.add(m[0].toLowerCase());
        emit("overused-font", fam.index, `${fam.name} as a declared or imported family`);
      }
    }
  }),
  D(["all-caps-body", "wide-tracking"], (f, emit) => {
    for (const tag of f.tags) {
      if (tag.name !== "p") continue;
      if (hasTok(tag.cls, /^uppercase$/)) emit("all-caps-body", tag.index, tagEvidence(tag));
      const t = tokensOf(tag.cls).find((x) => /^tracking-(?:wide|wider|widest|\[0?\.\d+em\])$/.test(baseOf(x)));
      if (t) emit("wide-tracking", tag.index, `${t} on <p>`);
    }
    for (const d of f.decls) {
      if (!/(?:^|[\s,>])p(?=$|[\s,.:#[>])/.test(d.block.selector)) continue;
      if (d.prop === "text-transform" && /uppercase/.test(d.value)) emit("all-caps-body", d.index, `${d.block.selector} { text-transform: uppercase }`);
      if (d.prop === "letter-spacing" && /^0?\.\d*[1-9]|^[1-9]/.test(d.value)) emit("wide-tracking", d.index, `${d.block.selector} { letter-spacing: ${d.value} }`);
    }
  }),
  D("justified-text", (f, emit) => {
    for (const m of f.find(/text-align\s*:\s*justify|\btext-justify\b|textAlign\s*:\s*["']justify/g)) emit("justified-text", m.index, m[0]);
  }),
  D("monospace-and-tracked-caps-costume", (f, emit) => {
    for (const tag of f.tags) {
      if (hasTok(tag.cls, /^font-mono$/) && /^(?:th|label|h[1-6]|button|small|caption|figcaption|legend|dt|nav|Button|Label)$/.test(tag.name) && !hasTok(tag.cls, /^tabular-nums$/)) {
        emit("monospace-and-tracked-caps-costume", tag.index, `font-mono on <${tag.name}>`);
        continue;
      }
      const caps = hasTok(tag.cls, /^(?:uppercase|small-caps)$/);
      if (caps && hasTok(tag.cls, /^text-(?:xs|sm|\[(?:[0-9]|1[0-5])px\]|\[0?\.[5-9]\d*rem\])$/) && hasTok(tag.cls, /^tracking-(?:wide|wider|widest|\[0?\.(?:0[4-9]|[1-9])\d*em\])$/)) {
        emit("monospace-and-tracked-caps-costume", tag.index, `small tracked caps: ${tagEvidence(tag)}`);
      } else if (caps && /^h[1-3]$/.test(tag.name) && hasTok(tag.cls, /^leading-\[0?\.\d+\]$/)) {
        emit("monospace-and-tracked-caps-costume", tag.index, `uppercase display heading with line-height under 1: ${tagEvidence(tag)}`);
      }
    }
    for (const block of f.blocks) {
      const b = block.body;
      const size = /font-size\s*:\s*(\d*\.?\d+)(px|rem)/.exec(b);
      const px = size ? parseFloat(size[1]) * (size[2] === "px" ? 1 : 16) : null;
      const track = /letter-spacing\s*:\s*(\d*\.?\d+)em/.exec(b);
      if (/text-transform\s*:\s*uppercase/.test(b) && px !== null && px <= 15 && track && parseFloat(track[1]) > 0.03) emit("monospace-and-tracked-caps-costume", block.index, `${block.selector} { ${clip(b, 100)} }`);
      if (/(?:^|[\s,])(?:th|label|caption|legend)\b/.test(block.selector) && /font-family\s*:[^;]*(?:mono|Courier|Consolas|Menlo)/i.test(b)) emit("monospace-and-tracked-caps-costume", block.index, `${block.selector} set in monospace`);
    }
  }),
  D("single-word-headline-accent", (f, emit, ctx) => {
    for (const tag of f.tags) {
      if (!/^h[1-3]$/.test(tag.name)) continue;
      const inner = innerOf(f, tag, 800);
      for (const m of inner.matchAll(/<(span|code|em|mark|strong|i|b|u)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
        if (/sr-only|visually-hidden/.test(m[2])) continue;
        const decorated = /(?:text-|italic|font-|underline|decoration|bg-|gradient|from-|style=|accent|highlight|brand|color)/.test(m[2]);
        // A bare <code> names an API or command; span and code count only when styled.
        const accent = decorated || (m[1] !== "span" && m[1] !== "code");
        const rest = stripTags(inner.replace(m[0], " "));
        if (accent && /\p{L}/u.test(rest) && /\p{L}/u.test(stripTags(m[3]))) {
          // Reflex variant: a bare <em> around a title in Read mode.
          const titleEm = ctx.mode === "read" && m[1] === "em" && !decorated;
          emit("single-word-headline-accent", tag.index, `<${tag.name}> accents "${clip(stripTags(m[3]), 40)}" with <${m[1]}${clip(m[2], 60)}>`, titleEm ? "Reflex" : undefined);
          break;
        }
      }
    }
  }),

  // ---- Iconography and chrome ----
  D("emoji-and-sparkle-iconography", (f, emit) => {
    if (f.isMarkup) for (const m of f.find(EMOJI_RE)) emit("emoji-and-sparkle-iconography", m.index, `emoji ${m[0]} in UI source`);
    for (const m of f.find(/import\s*\{([^}]*)\}\s*from\s*["'](?:lucide-react|lucide-vue-next|lucide-svelte|lucide-preact|lucide-solid|@lucide\/[\w-]+)["']/g)) {
      const ai = m[1].split(",").map((s) => s.trim().split(/\s+as\s+/)[0]).filter((n) => /^(?:Sparkles?|Rocket|Zap|Bot|Wand2|WandSparkles|BrainCircuit|Stars)(?:Icon)?$/.test(n));
      if (ai.length) emit("emoji-and-sparkle-iconography", m.index, `generic AI icons imported: ${ai.join(", ")}`);
    }
  }),
  D("fake-window-chrome", (f, emit) => {
    for (const m of f.find(/#(?:ff5f57|ff5f56|febc2e|ffbd2e|28c840|27c93f|28ca42)\b/gi)) {
      emit("fake-window-chrome", m.index, `traffic-light color ${m[0]}`);
      break;
    }
    for (const m of f.find(/bg-(?:red|rose)-[3-5]00[\s\S]{0,300}?bg-(?:yellow|amber)-[3-5]00[\s\S]{0,300}?bg-(?:green|emerald)-[3-5]00/g)) emit("fake-window-chrome", m.index, "red, yellow, green dots in sequence");
  }),
  D("pill-soup-and-all-primary-buttons", (f, emit) => {
    const pills = f.tags.filter((t) => hasTok(t.cls, /^rounded-full$/) && hasTok(t.cls, /^(?:px-(?:1|1\.5|2|2\.5|3)|py-0\.5|py-px)$/) && hasTok(t.cls, /^text-(?:xs|\[1[01]px\])$/));
    for (let i = 0; i + 6 < pills.length; i++) {
      if (pills[i + 6].index - pills[i].index < 1500) {
        emit("pill-soup-and-all-primary-buttons", pills[i].index, `${7}+ pills within one block`);
        break;
      }
    }
    const buttons = f.tags.filter((t) => t.name === "button" || t.name === "Button");
    for (let i = 0; i + 2 < buttons.length; i++) {
      const run = buttons.slice(i, i + 3);
      if (!run.every((b, k) => k === 0 || b.index - run[k - 1].end < 250)) continue;
      const allDefault = run.every((b) => b.name === "Button" && !/\bvariant\s*=/.test(b.attrs));
      const identical = run.every((b) => b.name === "button" && b.cls && b.cls === run[0].cls && hasTok(b.cls, /^bg-/));
      if (allDefault || identical) {
        emit("pill-soup-and-all-primary-buttons", run[0].index, `3 adjacent buttons with identical primary styling: ${tagEvidence(run[0])}`);
        i += 2;
      }
    }
  }),

  // ---- Imagery ----
  D("shape-assembled-illustration", (f, emit) => {
    for (const tag of f.tags) {
      if (tag.name !== "svg") continue;
      const inner = innerOf(f, tag, 20000);
      const prims = (inner.match(/<(?:circle|rect|ellipse|polygon)\b/g) ?? []).length;
      const paths = (inner.match(/<path\b/g) ?? []).length;
      if (prims >= 8 && paths <= 2) emit("shape-assembled-illustration", tag.index, `svg built from ${prims} primitives and ${paths} paths`);
    }
  }),
  D("organic-clip-path", (f, emit) => {
    for (const m of f.find(/(?:clip-path\s*:\s*|clipPath\s*:\s*["']|\[clip-path:)polygon\(([^)]*)\)/g)) {
      const points = m[1].split(",").length;
      if (points >= 8) emit("organic-clip-path", m.index, `polygon with ${points} points`);
    }
    for (const m of f.find(/clip-path\s*:\s*path\(|mask(?:-image)?\s*:\s*url\([^)]*blob/g)) emit("organic-clip-path", m.index, clip(m[0]));
  }),
  D("buried-raster", (f, emit) => {
    for (const tag of f.tags) {
      if (!(hasTok(tag.cls, /^absolute$/) && hasTok(tag.cls, /^inset-0$/))) continue;
      const heavy = hasTok(tag.cls, /^bg-[\w-]+\/(?:8\d|9\d|100)$/) || (hasTok(tag.cls, /^bg-/) && hasTok(tag.cls, /^opacity-(?:80|90|95)$/));
      if (heavy && /<(?:img|Image|picture|video)\b|bg-\[url/.test(f.masked.slice(Math.max(0, tag.index - 800), tag.index + 400))) emit("buried-raster", tag.index, tagEvidence(tag));
    }
    for (const block of f.blocks) {
      if (/overlay|::?before|::?after/.test(block.selector) && /background(?:-color)?\s*:\s*rgba?\([^)]*[,/]\s*0?\.(?:[89]\d*)\s*\)/.test(block.body)) emit("buried-raster", block.index, `${block.selector} { ${clip(block.body, 100)} }`);
    }
  }),
  D("broken-image", (f, emit) => {
    // `Image` is also a lucide icon; treat it as a raster only when it carries image props or comes from an image module.
    const imageModule = f.has(/from\s*["'](?:next\/(?:legacy\/)?image|astro:assets|@unpic\/[\w-]+|expo-image|react-native)["']/);
    for (const tag of f.tags) {
      if (tag.name !== "img" && tag.name !== "Image") continue;
      if (/\{\s*\.\.\./.test(tag.attrs)) continue;
      if (tag.name === "Image" && !imageModule && !/(?:^|\s)(?:alt|width|fill|src)\s*=/.test(tag.attrs)) continue;
      if (!/(?:^|\s)(?::src|v-bind:src|src|srcSet|srcset|source)\s*=/.test(tag.attrs)) emit("broken-image", tag.index, `image without src: ${tagEvidence(tag)}`);
      else if (/(?:^|\s)src\s*=\s*(?:\{\s*)?["']#?["']/.test(tag.attrs)) emit("broken-image", tag.index, `empty src: ${tagEvidence(tag)}`);
    }
    for (const m of f.find(/(?:placehold\.co|placeholder\.com|via\.placeholder|picsum\.photos|dummyimage\.com|placekitten\.com|loremflickr\.com|fakeimg\.pl|source\.unsplash\.com\/random)[^"'\s)]*/g)) emit("broken-image", m.index, `placeholder image service: ${m[0]}`);
  }),

  // ---- Layout and space ----
  D("numbered-section-labels", (f, emit) => {
    const hits = [...f.find(/>\s*(?:\/\s*)?0[1-9]\s*(?:[.\/—–·-]\s*)?</g)];
    if (hits.length >= 2) emit("numbered-section-labels", hits[0].index, `${hits.length} "0N" section labels`);
  }),
  D("monotonous-spacing", (f, emit) => {
    const values = [];
    for (const tag of f.tags) for (const t of tokensOf(tag.cls)) {
      const m = /^(?:gap|gap-[xy]|space-[xy]|p[xytb]?|m[ytb]?)-(\d+(?:\.\d+)?)$/.exec(baseOf(t));
      if (m) values.push(m[1]);
    }
    if (values.length < 8) return;
    const counts = {};
    for (const v of values) counts[v] = (counts[v] ?? 0) + 1;
    const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (n / values.length > 0.7) emit("monotonous-spacing", f.tags[0].index, `spacing step ${top} used in ${n} of ${values.length} spacing utilities`);
  }),
  D("nested-cards", (f, emit) => {
    const isCard = (t) => /^(?:Card|[A-Z]\w*Card)$/.test(t.name) || (hasTok(t.cls, /^rounded-(?:md|lg|xl|2xl|3xl)$/) && hasTok(t.cls, /^(?:border|shadow(?:-(?:sm|md|lg|xl|2xl))?)$/)) || /(?:^|\s)card(?:\s|$)/.test(t.cls);
    const reported = new Set();
    for (const tag of f.tags) {
      if (!isCard(tag)) continue;
      const outer = tag.ancestorTags.find(isCard);
      if (outer && !reported.has(outer)) {
        reported.add(outer);
        emit("nested-cards", tag.index, `card <${tag.name}> inside card <${outer.name}> (line ${f.lineOf(outer.index)})`);
      }
    }
  }),

  // ---- Modern CSS and SVG ----
  D("indiscriminate-hover-and-transition-all", (f, emit) => {
    const id = "indiscriminate-hover-and-transition-all";
    for (const m of f.find(/transition(?:-property)?\s*:\s*all\b|\btransition-all\b|transition\s*:\s*["'`]all\b/g)) emit(id, m.index, m[0]);
    for (const m of f.find(/transition(?:-property)?\s*:\s*([^;}"'`]+)|transition-\[([^\]]+)\]/g)) {
      const v = m[1] ?? m[2];
      if (/(?:^|[\s,_])(?:width|height|top|left|right|bottom|margin(?:-\w+)?|padding(?:-\w+)?|max-height|max-width)(?=$|[\s,_])/.test(v)) emit(id, m.index, `layout property in transition: ${clip(m[0], 80)}`);
    }
    for (const kf of f.keyframes) {
      if (/(?:^|[\s{;])(?:width|height|top|left|margin(?:-\w+)?|padding(?:-\w+)?)\s*:/.test(kf.body)) emit(id, kf.index, `@keyframes ${kf.name} animates a layout property`);
    }
    for (const tag of f.tags) {
      const lift = tokensOf(tag.cls).find((t) => /(?:^|:)hover:(?:-?translate-y|scale)-/.test(t));
      if (!lift) continue;
      if (/^(?:img|Image)$/.test(tag.name)) {
        emit(id, tag.index, `${lift} scales an image inside its frame`);
        continue;
      }
      const interactive = FOCUSABLE_TAG_RE.test(tag.name) || HANDLER_RE.test(tag.attrs) || /(?:^|\s)(?:href|to|role|tabIndex|tabindex)\s*=/.test(tag.attrs) || tag.ancestors.some((a) => /^(?:a|Link|NavLink|button|label)$/.test(a));
      if (!interactive) emit(id, tag.index, `${lift} on a static <${tag.name}>`);
    }
    for (const m of f.find(/:hover\s+img[^{]*\{[^}]*scale/g)) emit(id, m.index, clip(m[0]));
  }),
  D("legacy-viewport-and-safe-area", (f, emit) => {
    const id = "legacy-viewport-and-safe-area";
    for (const m of f.find(/\b100v[hw]\b/g)) {
      const around = f.masked.slice(Math.max(0, m.index - 160), m.index + 160);
      if (m[0] === "100vh" && /\d+[dsl]vh/.test(around)) continue;
      emit(id, m.index, `${m[0]}: ${clip(f.lineTextAt(m.index), 90)}`);
    }
    for (const tag of f.tags) {
      const t = tokensOf(tag.cls).find((x) => /^(?:(?:min-|max-)?h-screen|w-screen)$/.test(baseOf(x)));
      if (t && !(t.endsWith("h-screen") && hasTok(tag.cls, /^(?:min-|max-)?h-[dsl]vh$/))) emit(id, tag.index, `${t} on <${tag.name}>`);
      if (hasPlainTok(tag.cls, /^fixed$/) && hasPlainTok(tag.cls, /^bottom-0$/) && !hasTok(tag.cls, /^(?:inset-0|top-0)$/) && !f.has(/safe-area-inset|pb-safe|env\(safe/)) emit(id, tag.index, `fixed bottom bar without env(safe-area-inset-bottom): ${tagEvidence(tag)}`);
    }
    for (const d of f.decls) {
      if (d.prop === "overflow-x" && d.value === "hidden" && /(?:^|,)\s*(?:html|body)\b/.test(d.block.selector)) emit(id, d.index, `${d.block.selector} { overflow-x: hidden } (use clip)`);
    }
  }),
  D("bare-1fr-and-sticky-collision", (f, emit) => {
    const id = "bare-1fr-and-sticky-collision";
    if (f.has(/<(?:img|Image|picture|video|pre|table)\b|background-image|bg-\[url/)) {
      for (const m of f.find(/(?:grid-template-columns|gridTemplateColumns)\s*:\s*["'`]?([^;"'`}]+)|grid-cols-\[([^\]]+)\]/g)) {
        const v = (m[1] ?? m[2]).replace(/minmax\([^)]*\)/g, "");
        if (/(?:^|[\s_,(])1fr\b/.test(v)) emit(id, m.index, `bare 1fr track: ${clip(m[0], 80)}`);
      }
    }
    const stickies = [
      ...f.tags.filter((t) => hasTok(t.cls, /^sticky$/) && hasTok(t.cls, /^top-0$/)).map((t) => t.index),
      ...f.blocks.filter((b) => /position\s*:\s*sticky/.test(b.body) && /(?:^|[\s;])top\s*:\s*0(?:px)?\s*(?:;|$)/.test(b.body)).map((b) => b.index),
    ].sort((a, b) => a - b);
    if (stickies.length >= 2) emit(id, stickies[1], `${stickies.length} sticky bars at top: 0 in one file`);
    for (const tag of f.tags) {
      if (/^(?:input|Input)$/.test(tag.name) && /type\s*=\s*["']radio/.test(tag.attrs) && hasTok(tag.cls, /^absolute$/) && hasTok(tag.cls, /^(?:top-0|inset-0)$/)) emit(id, tag.index, `absolutely positioned radio: ${tagEvidence(tag)}`);
    }
    for (const m of f.find(/z-index\s*:\s*(\d{4,})|zIndex\s*:\s*(\d{4,})|\bz-\[(\d{4,})\]/g)) emit(id, m.index, `arbitrary z-index ${m[0]}`);
    const important = [...f.find(/!important/g)].filter((m) => !/animation|transition|scroll-behavior/.test(f.masked.slice(f.masked.lastIndexOf("\n", m.index), m.index)));
    if (important.length >= 6) emit(id, important[5].index, `${important.length} !important declarations`);
  }),
  D("physical-direction-lock", (f, emit) => {
    const hits = [];
    for (const d of f.decls) {
      if (/^(?:margin|padding|border)-(?:left|right)(?:-\w+)?$|^(?:left|right)$/.test(d.prop) || (/^(?:text-align|float|clear)$/.test(d.prop) && /^(?:left|right)\b/.test(d.value))) hits.push({ index: d.index, ev: `${d.prop}: ${d.value}` });
    }
    for (const tag of f.tags) {
      for (const t of tokensOf(tag.cls)) {
        if (/^-?(?:m[lr]|p[lr]|left|right|scroll-[mp][lr]|rounded-(?:[lr]|[tb][lr])|border-[lr])(?:-|$)|^(?:text|float|clear)-(?:left|right)$/.test(baseOf(t))) hits.push({ index: tag.index, ev: t });
      }
    }
    if (hits.length) emit("physical-direction-lock", hits[0].index, `${hits.length} physical-direction properties, first: ${hits[0].ev}`);
  }),
  D("svg-and-synthetic-raster-slop", (f, emit) => {
    for (const tag of f.tags) {
      if (tag.name === "svg" && !/\bviewbox\s*=/i.test(tag.attrs) && !/\{\s*\.\.\./.test(tag.attrs)) emit("svg-and-synthetic-raster-slop", tag.index, `<svg> without viewBox: ${tagEvidence(tag)}`);
      if (/^(?:img|Image)$/.test(tag.name) && /src\s*=\s*\{?["'][^"']*(?:dall-?e|midjourney|stable-?diffusion|sdxl|ai-generated|generated-image|gpt-image)/i.test(tag.attrs)) emit("svg-and-synthetic-raster-slop", tag.index, `synthetic raster: ${tagEvidence(tag)}`);
    }
  }),

  // ---- Motion ----
  D("pulsing-dot", (f, emit) => {
    for (const tag of f.tags) {
      if (hasTok(tag.cls, /^animate-ping$/)) emit("pulsing-dot", tag.index, `animate-ping ${tagEvidence(tag)}`);
      else if (hasTok(tag.cls, /^animate-pulse$/) && hasTok(tag.cls, /^rounded-full$/) && hasTok(tag.cls, /^(?:h|w|size)-(?:1|1\.5|2|2\.5|3)$/)) emit("pulsing-dot", tag.index, `animate-pulse dot ${tagEvidence(tag)}`);
    }
    for (const block of f.blocks) {
      if (/dot|pulse|ping|status|live|indicator|beacon/i.test(block.selector) && /animation[^;]*\binfinite\b|animation-iteration-count\s*:\s*infinite/.test(block.body)) emit("pulsing-dot", block.index, `${block.selector} runs an infinite animation`);
    }
  }),
  D("blinking-cursor", (f, emit) => {
    for (const m of f.find(/@keyframes\s+(?:blink|caret|cursor)[\w-]*|\banimate-(?:blink|caret|cursor)[\w-]*|\bcaret-blink\b/g)) emit("blinking-cursor", m.index, m[0]);
  }),
  D("marquee", (f, emit) => {
    for (const kf of f.keyframes) {
      if (/shimmer|skeleton|loading|wave|progress|indeterminate|spin|pulse/i.test(kf.name)) continue;
      if (/translate(?:X|3d)\(\s*-/.test(kf.body) && f.has(new RegExp(`\\b${kf.name}\\b[^;\\n]*\\binfinite\\b|\\binfinite\\b[^;\\n]*\\b${kf.name}\\b`))) emit("marquee", kf.index, `@keyframes ${kf.name} slides content on an infinite loop`);
    }
    for (const m of f.find(/\banimate-(?:marquee|scroll|infinite-scroll|ticker|loop-scroll|slide-left)[\w-]*|<marquee\b/g)) emit("marquee", m.index, m[0]);
  }),
  D("bounce-easing", (f, emit) => {
    for (const m of f.find(/cubic-bezier\(([^)]*)\)/g)) {
      const n = m[1].split(/[\s,_]+/).filter(Boolean).map(Number);
      if (n.length === 4 && (n[1] < 0 || n[1] > 1 || n[3] < 0 || n[3] > 1)) emit("bounce-easing", m.index, m[0]);
    }
    for (const m of f.find(/\b(?:ease(?:In|Out|InOut)(?:Back|Elastic|Bounce)|(?:back|elastic|bounce)\.(?:in|out|inOut))\b|\bease-(?:bounce|elastic|spring|back)\b/g)) emit("bounce-easing", m.index, m[0]);
  }),

  // ---- Semantics and operability ----
  D("div-onclick-control", (f, emit) => {
    for (const tag of f.tags) {
      if (!/^(?:div|span|li|td|tr|p|section|article|img|i|svg|h[1-6])$/.test(tag.name) || !HANDLER_RE.test(tag.attrs)) continue;
      // A spread (`{...triggerProps}`) can supply role, tabIndex, and key handlers.
      if (/\{\s*\.\.\./.test(tag.attrs)) continue;
      const a11y = /\brole\s*=/.test(tag.attrs) && /\btab[iI]ndex\s*=/.test(tag.attrs) && /\b(?:onKey(?:Down|Up|Press)|@keydown|@keyup|on:keydown|onkeydown)\s*=/.test(tag.attrs);
      if (!a11y) emit("div-onclick-control", tag.index, tagEvidence(tag));
    }
  }),
  D("missing-or-fading-focus", (f, emit, ctx) => {
    const id = "missing-or-fading-focus";
    for (const tag of f.tags) {
      const focusable = FOCUSABLE_TAG_RE.test(tag.name) || HANDLER_RE.test(tag.attrs) || /\btab[iI]ndex\s*=|\brole\s*=\s*["'](?:button|tab|link|menuitem|option|switch|checkbox)/.test(tag.attrs);
      if (!focusable) continue;
      const noOutline = tokensOf(tag.cls).find((t) => /^outline-(?:none|hidden|0)$/.test(baseOf(t)));
      // Offsets and none/0/hidden/transparent values draw nothing, so they are not an indicator.
      const ring = /(?:^|\s)(?:[\w-]+:)*focus(?:-visible|-within)?:(?:[\w-]+:)*(?:ring|outline|border|shadow|bg|underline|decoration)(?!-(?:none|hidden|0|offset|transparent)\b)/.test(tag.cls);
      if (noOutline && !ring) emit(id, tag.index, `${noOutline} with no focus-visible indicator: ${tagEvidence(tag)}`);
      const fading = tokensOf(tag.cls).find((t) => /^transition(?:-all|-shadow)?$/.test(t));
      if (fading && /focus(?:-visible)?:(?:[\w-]+:)*(?:ring|outline|shadow)/.test(tag.cls) && !/focus(?:-visible)?:transition-none/.test(tag.cls)) emit(id, tag.index, `focus ring fades in through "${fading}": ${tagEvidence(tag)}`);
    }
    for (const d of f.decls) {
      const sel = d.block.selector;
      if (d.prop === "outline" && /^(?:none|0)\b/.test(d.value) && (/:focus(?!-visible)/.test(sel) || (/(?:^|[\s,])(?:button|input|select|textarea|a|\*)(?=$|[\s,:.[])/.test(sel) && !ctx.facts.hasFocusVisible))) emit(id, d.index, `${sel} { outline: ${d.value} }`);
      if (d.prop.startsWith("transition") && !/^none\b/.test(d.value) && /:focus/.test(sel)) emit(id, d.index, `${sel} fades focus with ${d.prop}: ${d.value}`);
    }
  }),
  D("unlabeled-control-and-generic-alt", (f, emit) => {
    const id = "unlabeled-control-and-generic-alt";
    for (const tag of f.tags) {
      // `Select` (capitalized) is usually a Radix/shadcn root whose label sits on SelectTrigger.
      if (/^(?:input|select|textarea|Input|Textarea)$/.test(tag.name)) {
        if (/type\s*=\s*["'](?:hidden|submit|button|reset|image)["']/.test(tag.attrs) || /aria-label(?:ledby)?\s*=|\btitle\s*=|\{\s*\.\.\./.test(tag.attrs)) continue;
        const idm = /(?:^|\s)id\s*=\s*\{?["']([^"']+)["']/.exec(tag.attrs);
        const labeledById = idm && new RegExp(`(?:htmlFor|for)\\s*=\\s*\\{?["']${idm[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`).test(f.masked);
        if (!labeledById && !tag.ancestors.some((a) => /^(?:label|Label|FormItem|FormControl|Field)$/.test(a))) {
          const ph = /placeholder\s*=\s*\{?["']([^"']*)/.exec(tag.attrs);
          emit(id, tag.index, `<${tag.name}> without a label${ph ? ` (placeholder "${ph[1]}" is not a label)` : ""}`);
        }
      } else if (/^(?:button|a|Button|Link)$/.test(tag.name) && !tag.selfClosing && !/aria-label(?:ledby)?\s*=|\btitle\s*=|\{\s*\.\.\./.test(tag.attrs)) {
        const inner = innerOf(f, tag, 1500);
        if (!/<svg\b|<[A-Z]\w*(?:Icon)?\b[^>]*\/>|<i\b/.test(inner)) continue;
        const text = inner.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[A-Z][^>]*\/>/g, " ").replace(/<[^>]*>/g, " ");
        if (!/[\p{L}\p{N}]|\{/u.test(text) && !/sr-only|visually-hidden/.test(inner)) emit(id, tag.index, `icon-only <${tag.name}> with no accessible name`);
      }
    }
    for (const m of f.find(/<html\b(?![^>]*\blang\s*=)[^>]*>/g)) emit(id, m.index, `${m[0]} without lang`);
    for (const m of f.find(/\balt\s*=\s*\{?["'](?:image|img|photo|picture|pic|hero(?: image)?|screenshot|banner|graphic|placeholder|logo|icon|(?:image|picture|photo) of [^"']*)["']/gi)) emit(id, m.index, `generic alt text: ${m[0]}`);
  }),
  D("untrapped-or-obscured-focus", (f, emit) => {
    if (f.has(/<dialog\b|showModal|focus-trap|FocusTrap|FocusScope|@radix-ui|react-aria|@headlessui|@ark-ui|\binert\b/)) return;
    for (const tag of f.tags) {
      if (!/^(?:div|section|aside)$/.test(tag.name)) continue;
      const modal = (attrValue(tag.attrs, "aria-modal") ?? "false") !== "false";
      const dialog = /^(?:dialog|alertdialog)$/.test(attrValue(tag.attrs, "role") ?? "");
      // A popover doesn't trap focus, and needs to only when it claims to be modal.
      if (modal || (dialog && attrValue(tag.attrs, "popover") === undefined)) emit("untrapped-or-obscured-focus", tag.index, `hand-rolled dialog with no focus trap: ${tagEvidence(tag)}`);
    }
  }),
  D("unconditional-motion", (f, emit, ctx) => {
    const id = "unconditional-motion";
    const covered = ctx.facts.globalReducedMotion || f.has(/prefers-reduced-motion/);
    if (!covered) {
      const kf = f.keyframes[0];
      if (kf) emit(id, kf.index, `@keyframes ${kf.name} with no prefers-reduced-motion handling`);
      for (const tag of f.tags) {
        const t = tokensOf(tag.cls).find((x) => /^animate-(?!none$|spin$)/.test(baseOf(x)) && !/motion-(?:safe|reduce)/.test(splitVariant(x).variants));
        if (t) {
          emit(id, tag.index, `${t} runs regardless of prefers-reduced-motion`);
          break;
        }
      }
    }
    if (!ctx.facts.hasMotionConfig && !f.has(/useReducedMotion|MotionConfig/)) {
      for (const m of f.find(/<motion\.\w+\b[^>]*\b(?:animate|whileInView|initial)\s*=/g)) {
        emit(id, m.index, "framer-motion animation with no useReducedMotion or MotionConfig reducedMotion");
        break;
      }
    }
    if (f.has(/setInterval\(/) && f.has(/carousel|slide|slider|rotat|next\(/i) && !f.has(/prefers-reduced-motion|matchMedia|useReducedMotion|pause/i)) {
      const m = /setInterval\(/.exec(f.masked);
      emit(id, m.index, "auto-rotating content with no reduced-motion check or pause control");
    }
  }),
  D("color-only-error-state", (f, emit) => {
    for (const tag of f.tags) {
      if (/^(?:input|select|textarea|Input|Select|Textarea)$/.test(tag.name) && hasTok(tag.cls, /^(?:border|ring|outline)-(?:red|rose|destructive|danger|error)(?:-\d{3})?$/) && !/aria-(?:describedby|errormessage)\s*=|\{\s*\.\.\./.test(tag.attrs)) {
        emit("color-only-error-state", tag.index, `error color with no aria-describedby: ${tagEvidence(tag)}`);
      }
    }
  }),
  D("skipped-heading", (f, emit) => {
    let prev = 0;
    for (const tag of f.tags) {
      const m = /^h([1-6])$/.exec(tag.name);
      if (!m) continue;
      const level = +m[1];
      if (prev && level > prev + 1) emit("skipped-heading", tag.index, `<h${level}> follows <h${prev}>`);
      prev = level;
    }
  }),

  // ---- Controls and states ----
  D("dead-interactive-control", (f, emit) => {
    const id = "dead-interactive-control";
    // href="", "#", or javascript:, quoted, in braces, or as a template literal.
    for (const m of f.find(/\bhref\s*=\s*(?:\{\s*)?(["'`])(?:#?|\s*javascript:(?:(?!\1).)*)\1|javascript:\s*void\(0\)/gi)) emit(id, m.index, m[0]);
    for (const m of f.find(/\bhref\s*=\s*\{?["']https?:\/\/(?:www\.)?(?:twitter|x|facebook|linkedin|instagram|github|youtube|tiktok|dribbble|discord)\.(?:com|gg)\/?["']/g)) emit(id, m.index, `social link to a bare domain: ${m[0]}`);
    const hasForm = f.has(/<form\b|<Form\b|onSubmit|@submit|on:submit/);
    // Plain HTML pages often wire buttons from a script by id or selector; that wiring is invisible here.
    const scriptWired = f.has(/addEventListener\(|\.onclick\s*=|\$\(|\bhx-[a-z]+=|x-data|x-on:/);
    for (const tag of f.tags) {
      if (tag.name !== "button") continue;
      if (/\{\s*\.\.\.|popover[tT]arget|commandfor|\bcommand\s*=|\bform\s*=|formAction|asChild|x-on:|hx-[a-z]+\s*=|data-action/.test(tag.attrs)) continue;
      if (tag.ancestors.some((a) => /Trigger$|^Slot$|^Close$|Close$/.test(a))) continue;
      const type = /\btype\s*=\s*\{?["'](\w+)["']/.exec(tag.attrs)?.[1];
      const handled = HANDLER_RE.test(tag.attrs);
      if (!handled && !scriptWired && (type === "button" || (!type && !hasForm))) emit(id, tag.index, `button with no handler${type ? ` (type="${type}")` : " and no form"}: ${tagEvidence(tag)}`);
      if ((/(?:^|\s)disabled(?=\s|$|\/)/.test(topAttrs(tag.attrs)) || /(?:^|\s)disabled\s*=\s*\{\s*true\s*\}/.test(tag.attrs)) && !/title\s*=|aria-describedby\s*=/.test(tag.attrs)) emit(id, tag.index, `disabled button with no visible reason: ${tagEvidence(tag)}`);
    }
    for (const tag of f.tags) {
      if (!/^(?:input|Input)$/.test(tag.name)) continue;
      const search = /type\s*=\s*["']search["']|placeholder\s*=\s*\{?["'][^"']*(?:search|filter)/i.test(tag.attrs);
      if (search && !hasForm && !/on(?:Change|Input|KeyDown|KeyUp)\s*=|v-model|bind:value|@input|on:input|x-model|\bname\s*=|\{\s*\.\.\./.test(tag.attrs)) emit(id, tag.index, `search or filter input wired to nothing: ${tagEvidence(tag)}`);
    }
  }),
  D("potemkin-form-submit", (f, emit) => {
    const pd = /preventDefault\(\)/.exec(f.masked);
    if (!pd) return;
    const success = /set(?:Sent|Submitted|Success|Subscribed|Done|Reserved|IsSent|IsSubmitted)\(\s*true|setStatus\(\s*["'](?:success|sent|done|submitted)|["'>`]\s*(?:Sent|Subscribed|Reserved|Thanks|Thank you|Message sent|You're on the list|You’re on the list)[!.]?\s*["'<`]|alert\(\s*["'`](?:Thanks|Thank you|Sent|Subscribed)/;
    const real = /fetch\(|axios|\.post\(|\.put\(|\bmutate|useMutation|useActionState|\baction\s*=|supabase|firebase|firestore|graphql|trpc|sendBeacon|localStorage\.setItem|sessionStorage\.setItem|indexedDB|\bidb\b|XMLHttpRequest|["']use server["']|formAction|data-endpoint|\bapi\.|\$\.ajax|ky\.|ofetch|\$fetch/;
    if (f.has(success) && !f.has(real)) emit("potemkin-form-submit", pd.index, "submit handler calls preventDefault() and shows success with no request or persistence");
  }),
  D("redundant-celebratory-toast", (f, emit) => {
    for (const m of f.find(/\btoast(?:\.\w+)?\(\s*["'`]((?:Saved|Toggled|Updated|Enabled|Disabled|Changed|Done|Success|Settings saved|Changes saved|Preferences? saved|Setting updated)[^"'`]{0,30})["'`]/g)) {
      if (/!|Toggled/.test(m[1])) emit("redundant-celebratory-toast", m.index, m[0]);
    }
  }),
  D("decorative-state-theater", (f, emit) => {
    for (const seg of f.copy) {
      const m = /\b(?:No data(?: available| found)?|Nothing (?:here|to see)(?: yet)?|Oops\b|Whoops\b|Uh[- ]oh\b|Something went wrong)/i.exec(seg.text);
      if (m) emit("decorative-state-theater", seg.index, `"${clip(seg.text, 80)}"`);
    }
  }),
  D("bolted-on-ai-chat", (f, emit) => {
    for (const seg of f.copy) {
      if (/Ask (?:me|AI|our AI|the AI) anything|How can I help(?: you)?(?: today)?\?/i.test(seg.text)) emit("bolted-on-ai-chat", seg.index, `"${clip(seg.text, 80)}"`);
    }
    if (f.has(/\b(?:Sparkles?|Bot|MessageCircle|MessageSquare|ChatBubble)\b/)) {
      for (const tag of f.tags) {
        if (hasPlainTok(tag.cls, /^fixed$/) && hasTok(tag.cls, /^bottom-\d/) && hasTok(tag.cls, /^right-\d/)) {
          emit("bolted-on-ai-chat", tag.index, `floating chat launcher: ${tagEvidence(tag)}`);
          break;
        }
      }
    }
  }),

  // ---- Copy ----
  D("repeated-container-text", (f, emit) => {
    const nodes = f.copy.filter((s) => s.kind === "text" && s.text.length >= 2 && s.text.length <= 24);
    const done = new Set();
    for (let i = 0; i < nodes.length; i++) {
      const same = nodes.filter((n, j) => j >= i && n.text === nodes[i].text && n.index - nodes[i].index < 500);
      const ctxBefore = f.masked.slice(Math.max(0, nodes[i].index - 40), nodes[i].index);
      if (same.length >= 3 && !done.has(nodes[i].text) && !/<(?:td|th|li|option)\b[^>]*>\s*$/.test(ctxBefore)) {
        done.add(nodes[i].text);
        emit("repeated-container-text", nodes[i].index, `"${nodes[i].text}" appears ${same.length} times within one block`);
      }
    }
  }),
  D("em-dash-overuse", (f, emit) => {
    let dashed = 0;
    let sentences = 0;
    let first = null;
    for (const seg of f.copy) {
      for (const s of seg.text.split(/(?<=[.!?])\s+/)) {
        if (s.split(/\s+/).length < 4) continue;
        sentences++;
        const n = (s.match(/—/g) ?? []).length;
        if (n) {
          dashed++;
          first ??= seg.index;
        }
        if (n >= 2) emit("em-dash-overuse", seg.index, `${n} em dashes in one sentence: "${clip(s, 90)}"`);
      }
    }
    if (sentences >= 6 && dashed / sentences > 0.5) emit("em-dash-overuse", first, `em dashes in ${dashed} of ${sentences} sentences`);
  }),
  D("marketing-buzzword", (f, emit) => {
    const re = /\b(?:supercharg\w*|world[- ]class|enterprise[- ]grade|next[- ]gen(?:eration)?|cutting[- ]edge|game[- ]chang\w*|best[- ]in[- ]class|state[- ]of[- ]the[- ]art|revolutioni[sz]\w*|revolutionary|unleash\w*|turbocharg\w*|blazing(?:ly)?[- ]fast|10x your|take [\w ]{1,20} to the next level|all[- ]in[- ]one platform|seamless\w*|unlock\w*|reshap\w*|empower\w*|frictionless\w*)\b/i;
    for (const seg of f.copy) {
      const m = re.exec(seg.text);
      if (m) emit("marketing-buzzword", seg.index, `"${m[0]}" in "${clip(seg.text, 80)}"`);
    }
  }),
  D("aphoristic-cadence", (f, emit) => {
    const notXY = /(?:^|[.!?]\s+)Not (?:just |only )?(?:an? |the )?[\w'-]+(?: [\w'-]+){0,3}\.\s+(?:(?:Just|Only) )?(?:An? |The )?[A-Z][\w'-]*(?: [\w'-]+){0,3}\./;
    const notIts = /\bit['’]?s not (?:just )?[^,.;]{1,40}[,;—-]\s*it['’]?s\b|\bisn['’]t (?:just )?[^.]{1,40}\.\s+It['’]s\b/i;
    for (const seg of f.copy) {
      const m = notXY.exec(seg.text) ?? notIts.exec(seg.text);
      if (m) emit("aphoristic-cadence", seg.index, `"${clip(m[0].trim(), 80)}"`);
    }
  }),
  D("theater-slop-phrase", (f, emit) => {
    const re = /\b(?!(?:home|movie|dinner|imax|community|outdoor|opera|musical|lecture|operating)\b)[a-z]+ theat(?:er|re)\b|\bperformative\b/i;
    for (const seg of f.copy) {
      const m = re.exec(seg.text);
      if (m) emit("theater-slop-phrase", seg.index, `"${m[0]}"`);
    }
  }),
  D("implementation-jargon-and-stock-cta", (f, emit) => {
    const id = "implementation-jargon-and-stock-cta";
    for (const m of f.find(/Get Started[\s\S]{0,600}?Learn More|Learn More[\s\S]{0,600}?Get Started/gi)) emit(id, m.index, `stock CTA pair: "${clip(m[0].replace(/<[^>]*>/g, " "), 60)}"`);
    for (const seg of f.copy) if (seg.kind === "text" && /^Submit$/i.test(seg.text)) emit(id, seg.index, 'generic "Submit" button text');
    for (const m of f.find(/\bvalue\s*=\s*["']Submit["']/g)) emit(id, m.index, m[0]);
    const arrows = [...f.find(/(?:→|&rarr;|&#8594;|-&gt;|\s->)\s*<\/|<ArrowRight\w*\b[^>]*\/>\s*<\/(?:button|a|Button|Link)>/g)];
    if (arrows.length >= 2) emit(id, arrows[0].index, `${arrows.length} buttons or links end in a decorative arrow`);
  }),
  D("faux-profundity-and-punctuation-chrome", (f, emit) => {
    const id = "faux-profundity-and-punctuation-chrome";
    const verbs = /\b(?:unlock(?:s|ed|ing)?|seamless(?:ly)?|frictionless|friction|clarity|quietly|silently|reshap(?:e|es|ed|ing)|momentum|empower(?:s|ed|ing|ment)?)\b/i;
    const insight = /\b(?:quiet(?:er)? (?:shift|revolution)|is (?:already )?underway|the future of [\w ]{2,30} is here|here['’]s the thing|imagine a world|welcome to the future)\b/i;
    for (const seg of f.copy) {
      // Single-word menu actions ("Unlock") are literal; the tell lives in sentences.
      const m = (seg.text.split(/\s+/).length >= 4 ? verbs.exec(seg.text) : null) ?? insight.exec(seg.text);
      if (m) emit(id, seg.index, `"${m[0]}" in "${clip(seg.text, 80)}"`);
      if (/\b[A-Z]{2,}(?:\s[A-Z]{2,})*\s+[—–]\s+\S/.test(seg.text)) emit(id, seg.index, `WORD — fragment label: "${clip(seg.text, 60)}"`);
      if ((seg.text.match(/\s·\s/g) ?? []).length >= 2) emit(id, seg.index, `middle-dot meta string: "${clip(seg.text, 60)}"`);
    }
    for (const tag of f.tags) {
      if (!/^h[12]$/.test(tag.name)) continue;
      const inner = innerOf(f, tag, 600);
      const text = stripTags(inner);
      const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
      const short = (s) => s.split(/\s+/).length <= 4;
      // A question that interpolates the user's name is a greeting, not a rhetorical hook.
      if (tag.name === "h1" && /\?$/.test(text) && text.split(/\s+/).length >= 3 && !/\{/.test(inner)) emit(id, tag.index, `rhetorical headline question: "${clip(text, 70)}"`);
      else if (/[^.]\.$/.test(text) && sentences.every(short) && (sentences.length >= 2 || text.split(/\s+/).length <= 3)) emit(id, tag.index, `slogan fragment headline: "${clip(text, 70)}"`);
    }
  }),
  D("cross-section-fact-echo", (f, emit) => {
    // Tables repeat values by design; echo is about prose sections restating one fact.
    if (f.has(/<(?:table|td|Table|TableCell|DataGrid)\b/)) return;
    const counts = new Map();
    for (const seg of f.copy.filter((s) => s.kind === "text")) {
      for (const m of seg.text.matchAll(/\$\s?\d[\d,.]*(?:\s?\/\s?mo(?:nth)?)?|\b\d[\d,.]*\s?(?:%|\+|x\b|[kKM]\+?)/g)) {
        const key = m[0].replace(/\s+/g, "");
        const list = counts.get(key) ?? [];
        list.push(seg.index);
        counts.set(key, list);
      }
    }
    for (const [fact, idx] of counts) if (idx.length >= 4) emit("cross-section-fact-echo", idx[3], `"${fact}" printed ${idx.length} times`);
  }),

  // ---- Proof and provenance ----
  D("synthetic-social-proof", (f, emit) => {
    const id = "synthetic-social-proof";
    const persona = /\b(?:Sarah Chen|Mike Tanaka|Alex Rivera|Priya Patel|Marcus Chen|Emily Zhang|John Doe|Jane Doe|Acme(?:\s?(?:Corp(?:oration)?|Inc|Co|Industries))?|SmartFlow|Nexus\s?(?:Inc|Corp|Labs|AI|Systems)|Globex|Initech|TechCorp)\b/;
    const metric = /\b\d{1,3}(?:[,.]\d{3})*(?:\.\d+)?\s?[kKmMbB]?\+\s+(?:happy\s+|active\s+)?(?:teams|users|customers|companies|developers|businesses|creators|brands|organizations|startups|engineers|marketers)\b|\b99\.9+\s?%\s*(?:uptime|availability|SLA)\b|\bTrusted by\b(?:\s+(?:over|more than))?\s+\d/i;
    const feed = /\b(?:updated|commented on|edited|shared|joined|created|uploaded)\b[^<"'\n]{0,60}\b\d{1,2}\s?(?:m|min|mins|h|hr|hrs|minutes|hours)\s+ago\b/i;
    for (const seg of f.copy) {
      const lineStart = f.masked.lastIndexOf("\n", seg.index) + 1;
      const lineEnd = f.masked.indexOf("\n", seg.index);
      const line = f.masked.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
      if (SOURCED_RE.test(line)) continue;
      // Format hints and input values belong to filler-table-and-input-data, not social proof.
      if (/^(?:placeholder|aria-placeholder)$/.test(f.attrAt(seg.index) ?? "")) continue;
      if (/(?:value|defaultValue|placeholder)\s*=\s*\{?\s*["'`]?$|<td\b[^>]*>\s*$/.test(f.masked.slice(Math.max(0, seg.index - 40), seg.index))) continue;
      const m = persona.exec(seg.text) ?? metric.exec(seg.text) ?? feed.exec(seg.text);
      if (m) emit(id, seg.index, `"${m[0]}" in "${clip(seg.text, 70)}" (unsourced)`);
    }
  }),
  D("prompt-context-leakage", (f, emit) => {
    const re = /\b(?:Zero[- ]Hallucinations?|AI[- ]Powered|never leaves? your (?:browser|device|machine|computer)|100% client[- ]side|no servers? (?:required|needed)|Real services|no mocks|Fully responsive|Mobile[- ]first design|Built with (?:React|Next\.js|Tailwind|Vite|Svelte|Vue|shadcn)|Production[- ]ready|Pixel[- ]perfect|WCAG(?: 2\.\d)?(?: AA)? compliant|Accessible by default)\b/i;
    for (const seg of f.copy) {
      const m = re.exec(seg.text);
      if (m) emit("prompt-context-leakage", seg.index, `"${m[0]}" in "${clip(seg.text, 70)}"`);
    }
  }),
  D("filler-table-and-input-data", (f, emit) => {
    const fake = String.raw`(?:John Doe|Jane Doe|[\w.+-]+@example\.(?:com|org|net)|john\.doe@[\w.]+|jane\.doe@[\w.]+|\(?555\)?[-.\s]?\d{3}[-.\s]?\d{4}|123-456-7890|Let['’]s build something[^"']*)`;
    const res = [
      new RegExp(String.raw`\b(?:value|defaultValue)\s*=\s*\{?\s*["']${fake}["']`, "g"),
      new RegExp(String.raw`<td\b[^>]*>\s*${fake}\s*<`, "g"),
      new RegExp(String.raw`\b(?:name|email|phone|author|user|customer|fullName|contact)\s*:\s*["']${fake}["']`, "g"),
    ];
    for (const re of res) for (const m of f.find(re)) emit("filler-table-and-input-data", m.index, clip(m[0], 90));
  }),
  D("scaffolding-and-token-residue", (f, emit) => {
    const id = "scaffolding-and-token-residue";
    // Raw text, so builder artifacts inside comments and package.json still count.
    for (const m of f.raw.matchAll(/\/vite\.svg|\/src\/assets\/react\.svg|lovable-tagger|componentTagger\(|gptengineer\.js|cdn\.gpteng\.co|[\w-]+\.lovable\.app|[\w-]+\.bolt\.host|\bbolt\.new\b|[\w-]+\.v0\.dev|\bv0\.app\b|(?:Built|Made) with (?:❤️|❤|♥|love)|<title>\s*(?:Vite \+ React(?: \+ TS)?|Vite App|React App|Create Next App|My v0 Project|Lovable App)\s*<\/title>|Lovable Generated Project/gi)) emit(id, m.index, `scaffold residue: ${m[0]}`);
    for (const m of f.raw.matchAll(/(?:\/\/|\/\*+|<!--|\{\/\*)\s*(?:As (?:requested|specified|instructed)|Per (?:the|your) (?:request|instructions|requirements|spec|brief|prompt)|Real services,? no mocks|No mocks|Following the (?:spec|brief|prompt|instructions)|The user (?:wants|asked|requested)|Production[- ]ready (?:component|implementation)|This (?:component|section|page) (?:is|was) (?:designed|built|crafted) to)[^\n]*/gi)) emit(id, m.index, `prompt-echo comment: ${clip(m[0], 80)}`);
    for (const seg of f.copy) {
      const m = /\[(?:Company Name|Your Company(?: Name)?|Your Name|Your Email|Product Name|Brand Name|[Ii]nsert [^\]]{2,40}|City, State|Phone Number|Effective Date|Last Updated)\]|\blorem ipsum\b/i.exec(seg.text);
      if (m) emit(id, seg.index, `placeholder text: ${m[0]}`);
    }
  }),

  // ---- Macrostructure and modes ----
  D("macrostructure-monoculture", (f, emit) => {
    if (!f.isMarkup) return;
    const signals = [/how it works/i, /\bpricing\b/i, /most popular/i, /testimonials?\b|what (?:our )?(?:customers|users|people) (?:are )?say/i, /\bFAQs?\b|frequently asked/i, /trusted by|loved by|used by (?:teams|companies)/i, /ready to (?:get started|start|begin)|get started (?:today|for free|now)/i, /\bfeatures\b/i];
    const text = f.copy.map((s) => s.text).join(" \n ");
    const hit = signals.filter((re) => re.test(text)).length;
    if (hit >= 5) emit("macrostructure-monoculture", f.tags[0]?.index ?? 0, `${hit} of 8 template-section signals in one page`);
  }),
  D("bento-grid-reflex", (f, emit) => {
    const all = f.tags.map((t) => t.cls).join(" ");
    const rounded = f.tags.filter((t) => hasTok(t.cls, /^rounded-(?:xl|2xl|3xl)$/)).length;
    if (/(?:^|\s|:)row-span-2\b/.test(all) && /(?:^|\s|:)col-span-2\b/.test(all) && rounded >= 4) {
      const first = f.tags.find((t) => hasTok(t.cls, /^row-span-2$/));
      emit("bento-grid-reflex", first.index, `mixed col-span-2/row-span-2 mosaic across ${rounded} rounded tiles`);
    }
  }),
  D("dashboard-hero-banner", (f, emit, ctx) => {
    const operate = ctx.mode === "operate" || /(?:^|\/)(?:dashboard|admin|console|portal|workspace|settings|\(app\)|\(dashboard\))(?:\/|$)/i.test(f.rel);
    if (!operate) return;
    for (const tag of f.tags) {
      if (!/^h[12]$/.test(tag.name)) continue;
      const text = stripTags(innerOf(f, tag, 400));
      const big = hasTok(tag.cls, /^text-(?:3xl|4xl|5xl|6xl|7xl)$/) || /bg-gradient|bg-linear/.test(f.masked.slice(Math.max(0, tag.index - 400), tag.index));
      if (big && /\b(?:Welcome back|Good (?:morning|afternoon|evening)|Welcome to)\b/i.test(text)) emit("dashboard-hero-banner", tag.index, `oversized welcome header in an Operate view: "${clip(text, 60)}"`);
    }
    for (const tag of f.tags) if (tag.name === "Hero" || /(?:^|\s)hero(?:\s|$)/.test(tag.cls)) emit("dashboard-hero-banner", tag.index, `marketing hero in an Operate view: ${tagEvidence(tag)}`);
  }),
  D("dashboard-of-nothing", (f, emit) => {
    for (const tag of f.tags) {
      if (!/^(?:h[2-4]|CardTitle)$/.test(tag.name)) continue;
      const text = stripTags(innerOf(f, tag, 200));
      if (/^(?:Overview|Performance|Analytics|Activity|Statistics|Stats|Insights|Metrics)$/i.test(text)) emit("dashboard-of-nothing", tag.index, `generic chart or panel title "${text}"`);
    }
  }),
  D("viewport-word-wall", (f, emit, ctx) => {
    if (ctx.mode !== "persuade") return;
    const sections = f.tags.filter((t) => t.name === "section");
    if (sections.length >= 8) emit("viewport-word-wall", sections[0].index, `${sections.length} sections in one landing page; merge minor points into prose`);
  }),
  D("uncapped-ultrawide-and-centered-stack", (f, emit) => {
    for (const tag of f.tags) {
      if (tag.name !== "h1") continue;
      const wrapper = [...tag.ancestorTags].reverse().slice(0, 3).find((a) => hasTok(a.cls, /^text-center$/));
      if (wrapper && /justify-center/.test(f.masked.slice(tag.end, tag.end + 1200))) emit("uncapped-ultrawide-and-centered-stack", tag.index, "hero h1, lede, and CTA row all centered on one axis");
    }
  }),
];

// Project-level detectors see every file and every per-file hit.
const PROJECT_DETECTORS = [
  D(["straggler", "unbalanced-heading"], (files, emitAt) => {
    const any = (re) => files.some((f) => f.has(re));
    const firstWith = (re) => files.find((f) => f.has(re));
    const para = firstWith(/<p\b|(?:^|[\s,}])p\s*\{/);
    if (para && !any(/text-wrap\s*:\s*pretty|\btext-pretty\b|textWrap\s*:\s*["']pretty/)) emitAt("straggler", para, para.masked.search(/<p\b|(?:^|[\s,}])p\s*\{/), "no text-wrap: pretty anywhere in the project");
    const head = firstWith(/<h[1-3]\b|(?:^|[\s,}])h[1-3]\s*[{,]/);
    if (head && !any(/text-wrap\s*:\s*balance|\btext-balance\b|textWrap\s*:\s*["']balance/)) emitAt("unbalanced-heading", head, head.masked.search(/<h[1-3]\b|(?:^|[\s,}])h[1-3]\s*[{,]/), "no text-wrap: balance anywhere in the project");
  }),
  D("single-word-headline-accent", (files, emitAt) => {
    const fams = new Map();
    for (const f of files) for (const fam of fontFamilies(f)) {
      const key = fam.name.toLowerCase();
      if (!fams.has(key)) fams.set(key, { f, fam });
    }
    if (fams.size > 3) {
      const [, { f, fam }] = [...fams][3];
      emitAt("single-word-headline-accent", f, fam.index, `${fams.size} font families loaded: ${[...fams.values()].map((v) => v.fam.name).join(", ")} (cap: 3)`);
    }
  }),
  D("emoji-and-sparkle-iconography", (files, emitAt) => {
    const LIBS = [["lucide", /lucide-|@lucide\//], ["heroicons", /@heroicons\//], ["react-icons", /react-icons/], ["tabler", /@tabler\/icons/], ["phosphor", /@phosphor-icons\/|phosphor-react/], ["radix-icons", /@radix-ui\/react-icons/], ["fontawesome", /@fortawesome\//], ["mui-icons", /@mui\/icons-material/], ["iconoir", /iconoir-react/], ["iconify", /@iconify\//], ["feather", /react-feather/], ["octicons", /@primer\/octicons/]];
    const seen = new Map();
    for (const f of files) {
      for (const m of f.find(/from\s*["']([^"']+)["']/g)) {
        const lib = LIBS.find(([, re]) => re.test(m[1]));
        if (lib && !seen.has(lib[0])) seen.set(lib[0], { f, index: m.index });
      }
    }
    if (seen.size >= 2) {
      const [, second] = [...seen][1];
      emitAt("emoji-and-sparkle-iconography", second.f, second.index, `${seen.size} icon libraries in one project: ${[...seen.keys()].join(", ")}`);
    }
  }),
  D("untrapped-or-obscured-focus", (files, emitAt) => {
    const stickyRe = /(?:^|[\s"'`])(?:sticky|fixed) top-0\b|(?:^|[\s"'`])top-0 (?:sticky|fixed)\b|position\s*:\s*(?:sticky|fixed)\s*;[^}]*\btop\s*:\s*0/;
    const sticky = files.find((f) => f.has(stickyRe));
    if (sticky && !files.some((f) => f.has(/scroll-padding(?:-top|-block-start)?\s*:|\bscroll-pt-|scroll-margin-top|\bscroll-mt-/))) {
      emitAt("untrapped-or-obscured-focus", sticky, sticky.masked.search(stickyRe), "sticky or fixed header with no scroll-padding-top anywhere (WCAG 2.4.11)");
    }
  }),
  D("uncapped-ultrawide-and-centered-stack", (files, emitAt) => {
    const markup = files.filter((f) => f.isMarkup);
    if (!markup.length) return;
    const capped = files.some((f) => f.has(/\bmax-w-(?:screen-\w+|\[\d|[4-7]xl|prose)|\bcontainer\b|max-width\s*:|max-inline-size\s*:|maxWidth\s*:/));
    if (!capped) emitAt("uncapped-ultrawide-and-centered-stack", markup[0], 0, "no outer container max-width anywhere; cap layout at 1360px to 1520px");
  }),
  D("macrostructure-monoculture", (files, emitAt) => {
    const SECTIONS = [/^Hero/, /^(?:Logo(?:Cloud|Bar|s|Strip)|TrustedBy|Clients)/, /^Features?/, /^HowItWorks/, /^Pricing/, /^Testimonials?/, /^FAQ/i, /^(?:CTA|CallToAction|FinalCta)/i];
    const names = files.map((f) => path.basename(f.rel).replace(/\.[^.]+$/, ""));
    const hits = SECTIONS.filter((re) => names.some((n) => re.test(n)));
    if (hits.length >= 6) {
      const f = files[names.findIndex((n) => SECTIONS[0].test(n))] ?? files[0];
      emitAt("macrostructure-monoculture", f, 0, `${hits.length} of 8 template section components (Hero, LogoCloud, Features, HowItWorks, Pricing, Testimonials, FAQ, CTA)`);
    }
  }),
  D("post-purple-cliche-bundles", (files, emitAt, ctx, hits) => {
    const ids = new Map();
    for (const h of hits) if (!ids.has(h.id)) ids.set(h.id, h);
    const scan = (re) => {
      for (const f of files) {
        const m = re.exec(f.masked);
        re.lastIndex = 0;
        if (m) return { f, index: m.index, ev: m[0] };
      }
      return null;
    };
    const fromIds = (list) => list.filter((id) => ids.has(id)).map((id) => ({ f: ids.get(id).file, index: ids.get(id).index, ev: id }));
    const bundles = [
      ["2022 Dark Neon", fromIds(["ai-color-palette", "glassmorphism", "dark-glow", "radial-halo", "gradient-text"]), 2],
      ["Editorial Cream House Style", [...fromIds(["cream-palette", "italic-serif-display", "kicker-above-heading", "numbered-section-labels"]), scan(/#(?:d97757|c96442|cc785c|da7756)\b/i)].filter(Boolean), 2],
      ["Sticker / Ghost-Card", fromIds(["hard-offset-shadow", "border-accent-on-rounded", "hero-eyebrow-chip", "gpt-thin-border-wide-shadow"]), 2],
      ["Dark-Acid", (() => {
        const ink = scan(/#(?:0b0b0b|0a0a0a|0c0c0c|101010|111111|111)\b|bg-(?:neutral|zinc)-950\b/i);
        const acid = scan(/#(?:c6ff00|ccff00|d4ff00|bfff00|b4ff00|a3e635|39ff14|ff3b1f|ff4500|e34234)\b|(?:text|bg)-lime-(?:300|400)\b/i);
        return ink && acid ? [ink, acid] : [];
      })(), 2],
      ["Zero-Radius Broadsheet", (() => {
        const count = (re) => files.reduce((n, f) => n + (f.masked.match(re) ?? []).length, 0);
        const flat = count(/\brounded-none\b|border-radius\s*:\s*0(?:px)?\s*[;}]/g) >= 5;
        const rules = count(/\bdivide-y\b|\bborder-[tb]\b/g) >= 5;
        const cols = scan(/\bcolumns-[2-4]\b|column-count\s*:\s*[2-4]|\bgrid-cols-(?:[5-9]|1[0-2])\b/);
        return flat && rules && cols ? [cols] : [];
      })(), 1],
      ["Sterile Avoidance", [
        scan(/--(?:color-)?(?:background|bg|foreground|fg|text|surface|canvas|ink)[\w-]*\s*:\s*(?:#fff(?:fff)?|#000(?:000)?|white|black)\s*[;}]/i),
        files.reduce((n, f) => n + (f.masked.match(/\bbg-indigo-(?:500|600)\b/g) ?? []).length, 0) >= 3 ? scan(/\bbg-indigo-(?:500|600)\b/) : null,
      ].filter(Boolean), 1],
    ];
    for (const [name, signals, need] of bundles) {
      if (signals.length >= need) emitAt("post-purple-cliche-bundles", signals[0].f, signals[0].index, `${name} bundle: ${signals.map((s) => clip(s.ev, 30)).join(", ")}`);
    }
  }),
];

// ---------------------------------------------------------------------------
// Scan orchestration
// ---------------------------------------------------------------------------

function collectFiles(target, root, ignorePaths) {
  const out = [];
  const visit = (abs, isTarget) => {
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) return;
    const rel = path.relative(root, abs).split(path.sep).join("/");
    if (rel && (ignorePaths.some((re) => re.test(rel)) || NON_SHIPPING_RE.test(rel))) return;
    if (st.isDirectory()) {
      if (!isTarget && IGNORED_DIRS.has(path.basename(abs))) return;
      for (const name of fs.readdirSync(abs)) visit(path.join(abs, name), false);
      return;
    }
    const base = path.basename(abs);
    const ext = path.extname(abs).toLowerCase();
    if (((UI_EXTS.has(ext) && !base.endsWith(".min.css")) || SCAFFOLD_FILE_RE.test(base)) && st.size <= MAX_BYTES) out.push(abs);
  };
  visit(target, true);
  return out.sort();
}

/** Run every detector over `target`. Returns { files, findings, waived, rejected }. */
export function scanProject(target, { root, registry, strictTokens = false, mode = null } = {}) {
  const config = loadProjectConfig(root, registry);
  const files = collectFiles(target, root, config.ignorePaths).map((abs) => new SourceFile(abs, path.relative(root, abs).split(path.sep).join("/"), fs.readFileSync(abs, "utf8")));
  const facts = {
    globalReducedMotion: files.some((f) => f.has(/prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{[\s\S]{0,400}?(?:animation|transition)/)),
    hasFocusVisible: files.some((f) => f.has(/focus-visible/)),
    hasMotionConfig: files.some((f) => f.has(/<MotionConfig\b[^>]*reducedMotion/)),
  };
  const ctx = { strictTokens: strictTokens || config.strictTokens, mode, facts };
  const hits = [];
  const seen = new Set();
  // `tier` overrides the registry tier only for a Floor pattern's declared Reflex variant.
  const push = (allowed, id, f, index, evidence, tier) => {
    if (!allowed.includes(id)) throw new Error(`detector for [${allowed.join(", ")}] emitted undeclared id ${id}`);
    const entry = registry.get(id);
    if (tier && tier !== entry.tier && !(tier === "Reflex" && entry.reflexVariant)) throw new Error(`detector emitted ${id} at tier ${tier}, which its reference does not declare`);
    const line = f.lineOf(index);
    const key = `${id}|${f.rel}|${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ id, tier: tier ?? entry.tier, file: f, index, line, evidence });
  };
  for (const f of files) {
    for (const d of FILE_DETECTORS) d.run(f, (id, index, evidence, tier) => push(d.ids, id, f, index, evidence, tier), ctx);
  }
  for (const d of PROJECT_DETECTORS) d.run(files, (id, f, index, evidence) => push(d.ids, id, f, Math.max(0, index), evidence), ctx, hits);

  const findings = [];
  const waived = new Map();
  for (const h of hits) {
    const waiver = findWaiver(config, h, h.file.rel);
    if (waiver) {
      const key = `${h.id}|${waiver.source}`;
      const w = waived.get(key) ?? { id: h.id, count: 0, reason: waiver.reason, source: waiver.source };
      w.count++;
      waived.set(key, w);
      continue;
    }
    findings.push(makeFinding(registry, h.id, { tier: h.tier, check: h.tier === "Judgment" ? "judgment call" : "source check", location: h.file.rel, line: h.line, evidence: h.evidence }));
  }
  return { files: files.length, findings: sortFindings(findings), waived: [...waived.values()], rejected: config.rejected, strictTokens: ctx.strictTokens };
}

// ---------------------------------------------------------------------------
// Self-check: references and detectors agree
// ---------------------------------------------------------------------------

function selfCheck(guidePath) {
  const problems = [];
  const registry = loadRegistry();
  const perFile = {};
  for (const e of registry.values()) {
    perFile[e.file] = (perFile[e.file] ?? 0) + 1;
    if (!e.spot) problems.push(`${e.id}: missing "Spot it."`);
    if (!e.fix) problems.push(`${e.id}: missing "Replace with."`);
    // The report prints this text alone after "Fix:", so "Nothing, when ..." reads as if there were nothing to do.
    if (/^(nothing|none)\b/i.test(e.fix)) problems.push(`${e.id}: "Replace with." starts with "${e.fix.split(/\W/)[0]}"`);
  }
  const detected = new Set([...FILE_DETECTORS, ...PROJECT_DETECTORS].flatMap((d) => d.ids));
  for (const id of detected) if (!registry.has(id)) problems.push(`detector id ${id} is not in references/`);
  const lines = [`registry: ${registry.size} patterns`];
  for (const [file, n] of Object.entries(perFile)) lines.push(`  ${file}: ${n}`);
  const tiers = summarize([...registry.values()]);
  lines.push(`tiers: Floor ${tiers.Floor} · Reflex ${tiers.Reflex} · Judgment ${tiers.Judgment}`);
  if (guidePath) {
    const guideIds = [...fs.readFileSync(guidePath, "utf8").matchAll(/^### .+ \(`([a-z0-9-]+)`\)\s*$/gm)].map((m) => m[1]);
    const missing = guideIds.filter((id) => !registry.has(id));
    lines.push(`guide: ${guideIds.length} original ids, ${guideIds.length - missing.length} present${missing.length ? `, missing: ${missing.join(", ")}` : ""}`);
    const added = [...registry.keys()].filter((id) => !guideIds.includes(id));
    lines.push(`added: ${added.length} new ids`);
    for (const id of missing) problems.push(`guide id ${id} missing from references/`);
  }
  const sourceIds = [...registry.values()].filter((e) => e.checks.includes("Source")).map((e) => e.id);
  const uncovered = sourceIds.filter((id) => !detected.has(id));
  lines.push(`detectors: ${detected.size} ids covered; Source-check ids left to manual review: ${uncovered.length ? uncovered.join(", ") : "none"}`);
  lines.push(problems.length ? `self-check FAILED:\n  ${problems.join("\n  ")}` : "self-check ok");
  console.log(lines.join("\n"));
  return problems.length ? 1 : 0;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const USAGE = `usage: node slop-source-scan.mjs [target=.] [--json] [--strict-tokens] [--mode persuade|operate|read]
                              [--fail-on floor|reflex] [--max N] [--root DIR]
       node slop-source-scan.mjs --self-check [--guide path/to/ui-slop-guide.md]`;

function parseArgs(argv) {
  const args = { target: ".", json: false, strictTokens: false, mode: null, failOn: "floor", max: 60, root: null, selfCheck: false, guide: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--json") args.json = true;
    else if (a === "--strict-tokens") args.strictTokens = true;
    else if (a === "--self-check") args.selfCheck = true;
    else if (a === "--guide") args.guide = next();
    else if (a === "--mode") args.mode = next();
    else if (a === "--fail-on") args.failOn = next();
    else if (a === "--max") args.max = Number(next());
    else if (a === "--root") args.root = next();
    else if (a === "-h" || a === "--help") args.help = true;
    else if (a.startsWith("-")) throw new Error(`unknown flag ${a}`);
    else args.target = a;
  }
  if (args.mode && !["persuade", "operate", "read"].includes(args.mode)) throw new Error(`--mode must be persuade, operate, or read`);
  if (!["floor", "reflex"].includes(args.failOn)) throw new Error(`--fail-on must be floor or reflex`);
  if (!Number.isFinite(args.max) || args.max < 0) throw new Error(`--max must be a number`);
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  try {
    if (args.selfCheck) return selfCheck(args.guide);
    const target = path.resolve(args.target);
    if (!fs.existsSync(target)) throw new Error(`target not found: ${args.target}`);
    const root = args.root ? path.resolve(args.root) : findProjectRoot(target);
    const registry = loadRegistry();
    const result = scanProject(target, { root, registry, strictTokens: args.strictTokens, mode: args.mode });
    const summary = summarize(result.findings);
    const failing = summary.Floor + (args.failOn === "reflex" ? summary.Reflex : 0);
    const status = failing ? "fail" : "pass";
    if (args.json) {
      console.log(JSON.stringify({ tool: "slop-source-scan", version: 1, root, target: path.relative(root, target) || ".", mode: args.mode, strictTokens: result.strictTokens, status, files: result.files, summary, findings: result.findings, waived: result.waived, rejectedWaivers: result.rejected }, null, 2));
    } else {
      const out = [`slop-source-scan: ${result.files} files, ${result.findings.length} findings (Floor ${summary.Floor} · Reflex ${summary.Reflex} · Judgment ${summary.Judgment})${result.strictTokens ? ", strict tokens" : ""}`];
      for (const r of result.rejected) out.push(`warning: waiver for ${r.id} from ${r.source} rejected: ${r.why}`);
      if (result.waived.length) out.push(`waived: ${result.waived.map((w) => `${w.id}×${w.count} (${w.source})`).join(", ")}`);
      if (result.findings.length) out.push(formatReport(result.findings, { max: args.max }));
      out.push("", status === "fail" ? `FAIL: ${failing} blocking finding(s). Fix in priority order, then rerun.` : "PASS: no blocking findings.");
      console.log(out.join("\n"));
    }
    return failing ? 1 : 0;
  } catch (err) {
    console.error(`slop-source-scan: ${err.message}`);
    return 2;
  }
}

if (isEntryPoint(import.meta.url)) process.exitCode = main();
