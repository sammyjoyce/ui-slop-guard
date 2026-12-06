#!/usr/bin/env node
/**
 * slop-log.mjs: project memory for ui-slop-guard (.slop/log.json).
 *
 * Usage:
 *   node slop-log.mjs suggest [--surface persuade|operate|read] [--count 3] [--json] [--root DIR]
 *   node slop-log.mjs record --macro <id> --mode <persuade|operate|read>
 *                            [--fidelity mockup|prototype] [--target <path>]
 *                            [--waive <pattern-id:reason>]... [--json] [--root DIR]
 *
 * suggest  prints macrostructures that do not appear in the last 3 log entries, never-used
 *          and least-recently-used first. The order varies per project so two projects
 *          with empty logs do not get the same first pick.
 * record   appends one build entry. It refuses (exit 1, nothing written) when the
 *          macrostructure repeats one of the last 3 entries, or when its catalog row does
 *          not list the --mode surface, unless the entry waives macrostructure-monoculture
 *          with a reason. Floor gates cannot be waived (exit 2). --target is the file or
 *          folder the build produced; the scanners scope this entry's waivers to it, and the
 *          newest entry per target stays in force, so builds on other routes keep theirs.
 *          A Reflex gate waived in 3 consecutive entries is reported as house style to
 *          formalize in DESIGN.md.
 *
 * Exit codes: 0 ok, 1 monoculture gate failed, 2 usage or data error.
 *
 * The macrostructure catalog is parsed from ../references/macrostructures-and-modes.md and
 * pattern tiers from ../references/*.md, so this script and the docs cannot disagree.
 */

import fs from "node:fs";
import path from "node:path";
import { SKILL_DIR, loadRegistry, findProjectRoot, makeFinding, formatFinding, isEntryPoint, isWaivable, normalizeTarget } from "./slop-source-scan.mjs";

const RECENT_WINDOW = 3;
const HOUSE_STYLE_RUN = 3;
const SURFACES = ["persuade", "operate", "read"];
const FIDELITIES = ["mockup", "prototype"];
const CATALOG_ROW_RE = /^\|\s*`([a-z0-9-]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/;

/** Parse the macrostructure table: [{ id, name, surfaces: ["persuade", ...], shape }]. */
export function loadMacrostructures(skillDir = SKILL_DIR) {
  const file = path.join(skillDir, "references", "macrostructures-and-modes.md");
  const rows = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = CATALOG_ROW_RE.exec(line);
    if (!m) continue;
    const surfaces = m[3].split(",").map((s) => s.trim().toLowerCase());
    if (!surfaces.every((s) => SURFACES.includes(s))) throw new Error(`bad surfaces for ${m[1]} in ${file}: ${m[3]}`);
    rows.push({ id: m[1], name: m[2], surfaces, shape: m[4] });
  }
  if (rows.length === 0) throw new Error(`no macrostructure rows found in ${file}`);
  return rows;
}

function logPath(root) {
  return path.join(root, ".slop", "log.json");
}

function readLog(root) {
  const file = logPath(root);
  if (!fs.existsSync(file)) return { version: 1, entries: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`cannot parse ${file}: ${err.message}`);
  }
  if (!data || !Array.isArray(data.entries)) throw new Error(`${file} has no "entries" array`);
  return { version: data.version ?? 1, entries: data.entries };
}

/** Write via a temp file and rename, so an interrupted run never leaves half a log. */
function writeLog(root, log) {
  const file = logPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(log, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

/** FNV-1a, for a stable per-project tie-break order. */
function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function suggest({ root, surface = null, count = 3, skillDir = SKILL_DIR }) {
  const catalog = loadMacrostructures(skillDir);
  const { entries } = readLog(root);
  const recent = entries.slice(-RECENT_WINDOW).map((e) => e.macro);
  const lastUsed = new Map();
  entries.forEach((e, i) => lastUsed.set(e.macro, i));
  const salt = `${root}|${entries.length}`;
  const rank = (m) => [
    surface && !m.surfaces.includes(surface) ? 1 : 0,
    lastUsed.has(m.id) ? 1 : 0,
    lastUsed.get(m.id) ?? -1,
    hash(`${salt}|${m.id}`),
  ];
  const candidates = catalog
    .filter((m) => !recent.includes(m.id))
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
      return 0;
    })
    .slice(0, count)
    .map((m) => ({
      ...m,
      fitsSurface: surface ? m.surfaces.includes(surface) : null,
      lastUsed: lastUsed.has(m.id) ? entries[lastUsed.get(m.id)].at : null,
    }));
  return { recent, entries: entries.length, surface, suggestions: candidates };
}

function parseWaiver(spec, registry) {
  const cut = spec.indexOf(":");
  const id = (cut < 0 ? spec : spec.slice(0, cut)).trim();
  const reason = cut < 0 ? "" : spec.slice(cut + 1).trim();
  const entry = registry.get(id);
  if (!entry) throw new Error(`--waive ${id}: unknown pattern id`);
  if (!isWaivable(entry)) throw new Error(`--waive ${id}: Floor gates are never waivable; fix the finding instead`);
  if (!reason) throw new Error(`--waive ${id}: a waiver needs a reason, as in --waive ${id}:"Brand guide v3 uses it"`);
  return { id, reason };
}

/** Project-relative POSIX path of an existing file or folder inside `root`, or null. */
function resolveTarget(root, target) {
  if (!target) return null;
  const abs = path.resolve(target);
  const rel = path.relative(root, abs);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`--target ${target}: must be inside the project root ${root}`);
  if (!fs.existsSync(abs)) throw new Error(`--target ${target}: no such file or folder (give the source path the build produced, such as app/pricing)`);
  return normalizeTarget(rel.split(path.sep).join("/"));
}

export function record({ root, macro, surface, fidelity = null, target = null, waive = [], skillDir = SKILL_DIR, now = new Date() }) {
  const catalog = loadMacrostructures(skillDir);
  const registry = loadRegistry(skillDir);
  const macroEntry = catalog.find((m) => m.id === macro);
  if (!macroEntry) throw new Error(`--macro ${macro}: not in the catalog (${catalog.map((m) => m.id).join(", ")})`);
  if (!SURFACES.includes(surface)) throw new Error(`--mode must be one of ${SURFACES.join(", ")}`);
  if (fidelity && !FIDELITIES.includes(fidelity)) throw new Error(`--fidelity must be one of ${FIDELITIES.join(", ")}`);
  const waivers = waive.map((w) => parseWaiver(w, registry));
  const scope = resolveTarget(root, target);

  const log = readLog(root);
  const recent = log.entries.slice(-RECENT_WINDOW).map((e) => e.macro);
  const problems = [];
  if (recent.includes(macro)) problems.push(`"${macro}" repeats one of the last ${RECENT_WINDOW} builds (${recent.join(", ")})`);
  if (!macroEntry.surfaces.includes(surface)) {
    const hero = surface === "operate" ? ". A persuade-first fold on an operate screen also fails dashboard-hero-banner (Floor) in the source scan" : "";
    problems.push(`"${macro}" is listed for ${macroEntry.surfaces.join(", ")}, not ${surface}${hero}`);
  }
  if (problems.length && !waivers.some((w) => w.id === "macrostructure-monoculture")) {
    const location = path.relative(process.cwd(), logPath(root)) || logPath(root);
    const findings = problems.map((evidence) => makeFinding(registry, "macrostructure-monoculture", { check: "source check", location, evidence }));
    return { recorded: false, findings };
  }

  // House style: a waiver present in this entry and the previous HOUSE_STYLE_RUN - 1 entries.
  const previous = log.entries.slice(-(HOUSE_STYLE_RUN - 1));
  const houseStyle = waivers
    .filter((w) => previous.length === HOUSE_STYLE_RUN - 1 && previous.every((e) => (e.waivers ?? []).some((x) => x.id === w.id)))
    .map((w) => w.id);

  const entry = { at: now.toISOString(), macro, surface, fidelity, target: scope, waivers, houseStyle };
  log.entries.push(entry);
  writeLog(root, { version: 1, entries: log.entries });
  return { recorded: true, entry, file: logPath(root) };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const USAGE = `usage: node slop-log.mjs suggest [--surface persuade|operate|read] [--count 3] [--json] [--root DIR]
       node slop-log.mjs record --macro <id> --mode <persuade|operate|read>
                                [--fidelity mockup|prototype] [--target <path>]
                                [--waive <pattern-id:reason>]... [--json] [--root DIR]`;

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = { command, json: false, root: null, surface: null, count: 3, macro: null, mode: null, fidelity: null, target: null, waive: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const next = () => {
      if (i + 1 >= rest.length) throw new Error(`${a} needs a value`);
      return rest[++i];
    };
    if (a === "--json") args.json = true;
    else if (a === "--root") args.root = next();
    else if (a === "--surface") args.surface = next();
    else if (a === "--count") args.count = Number(next());
    else if (a === "--macro") args.macro = next();
    else if (a === "--mode") args.mode = next();
    else if (a === "--fidelity") args.fidelity = next();
    else if (a === "--target") args.target = next();
    else if (a === "--waive") args.waive.push(next());
    else throw new Error(`unknown argument ${a}`);
  }
  if (args.surface && !SURFACES.includes(args.surface)) throw new Error(`--surface must be one of ${SURFACES.join(", ")}`);
  if (!Number.isInteger(args.count) || args.count < 1) throw new Error("--count must be a positive integer");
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
  if (!args.command || args.command === "--help" || args.command === "-h") {
    console.log(USAGE);
    return args.command ? 0 : 2;
  }
  try {
    const root = args.root ? path.resolve(args.root) : findProjectRoot(process.cwd());
    if (args.command === "suggest") {
      const r = suggest({ root, surface: args.surface, count: args.count });
      if (args.json) {
        console.log(JSON.stringify({ tool: "slop-log", command: "suggest", root, ...r }, null, 2));
        return 0;
      }
      const out = [`slop-log suggest: ${r.suggestions.length} macrostructures outside the last ${RECENT_WINDOW} builds (log has ${r.entries} entries${r.recent.length ? `; recent: ${r.recent.join(", ")}` : ""})`];
      r.suggestions.forEach((m, i) => {
        const fit = r.surface ? (m.fitsSurface ? ` · fits ${r.surface}` : ` · outside ${r.surface}`) : "";
        out.push(`${i + 1}. ${m.id} (${m.name}) · surfaces: ${m.surfaces.join(", ")}${fit} · ${m.lastUsed ? `last used ${m.lastUsed}` : "never used"}`);
        out.push(`   ${m.shape}`);
      });
      out.push(`After the build: node ${path.join(SKILL_DIR, "scripts", "slop-log.mjs")} record --macro <id> --mode <surface>`);
      console.log(out.join("\n"));
      return 0;
    }
    if (args.command === "record") {
      if (!args.macro || !args.mode) throw new Error("record needs --macro and --mode");
      const r = record({ root, macro: args.macro, surface: args.mode, fidelity: args.fidelity, target: args.target, waive: args.waive });
      if (args.json) console.log(JSON.stringify({ tool: "slop-log", command: "record", root, ...r }, null, 2));
      else if (!r.recorded) console.log(`${r.findings.map(formatFinding).join("\n")}\nNot recorded. Pick another macrostructure (slop-log.mjs suggest --surface ${args.mode}), or add --waive macrostructure-monoculture:"<reason>".`);
      else {
        const e = r.entry;
        const out = [`recorded ${e.macro} (${e.surface}${e.fidelity ? `, ${e.fidelity}` : ""})${e.target ? ` for ${e.target}` : ""} in ${path.relative(process.cwd(), r.file) || r.file}`];
        for (const w of e.waivers) out.push(`waived ${w.id}: ${w.reason}`);
        for (const id of e.houseStyle) {
          const reason = e.waivers.find((w) => w.id === id).reason;
          out.push(`house style: ${id} waived in ${HOUSE_STYLE_RUN} consecutive builds. Add to DESIGN.md: slop-allow: ${id} ${reason}`);
        }
        console.log(out.join("\n"));
      }
      return r.recorded ? 0 : 1;
    }
    throw new Error(`unknown command ${args.command}`);
  } catch (err) {
    console.error(`slop-log: ${err.message}`);
    return 2;
  }
}

if (isEntryPoint(import.meta.url)) process.exitCode = main();
