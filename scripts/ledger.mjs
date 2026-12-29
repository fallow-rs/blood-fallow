#!/usr/bin/env node
/**
 * Measures, checks, and updates the blood-fallow quality ledger.
 *
 *   measure  run the Blood compiler oracle and blood-fallow on the pinned corpus
 *   sample   write seeded samples of held-out findings for review
 *   record   add the verdicts of the reviewers to the ledger
 *   compare  fail when a measurement has other findings than the ledger
 *   summary  write benchmarks/ledger-summary.md from benchmarks/ledger.json
 *   check    fail when the ledger is invalid, precision is below the floor, transitions reverse,
 *            or summary is stale
 *   retire   move a corpus project one-way from held_out to tuning
 *
 * See docs/ledger.md.
 */

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  SCHEMA_VERSION,
  aggregateDeadCode,
  compareOracle,
  countByRule,
  extraEntries,
  findingDifferences,
  ledgerErrors as coreErrors,
  ledgerTransitionErrors,
  memorySample,
  mergeOracleRoots,
  performanceErrors,
  renderSummary as renderCore,
  retireProject,
} from "./ledger/core.mjs";
import {
  SAMPLED_RULES,
  buildRow,
  floorErrors,
  heldOutCounts,
  precisionErrors,
  precisionLines,
  reviewIdErrors,
  reviewIds,
  seededSample,
} from "./ledger/precision.mjs";

const ledgerErrors = (ledger) => [
  ...coreErrors(ledger),
  ...precisionErrors(ledger.rule_precision ?? [], ledger.corpus ?? {}),
  ...reviewIdErrors(ledger.rules_inventory, ledger.corpus ?? {}),
];
const renderSummary = (ledger) =>
  renderCore(
    ledger,
    precisionLines(
      ledger.rule_precision,
      heldOutCounts(ledger.rules_inventory, ledger.corpus),
      ledger.corpus,
    ),
  );

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LEDGER_PATH = join(REPO_ROOT, "benchmarks/ledger.json");
const SUMMARY_PATH = join(REPO_ROOT, "benchmarks/ledger-summary.md");
const DEFAULT_CORPUS_DIR = join(homedir(), "Library/Caches/blood-fallow-corpus");
const DEFAULT_BIN = join(REPO_ROOT, "blood-fallow");
const MAX_BUFFER = 256 * 1024 * 1024;

const MANAGED_MARKER = ".git/blood-fallow-corpus-managed";

class LedgerError extends Error {
  constructor(message) {
    super(message);
    this.name = "LedgerError";
  }
}

const fail = (message) => {
  throw new LedgerError(message);
};

const readJson = (path) => {
  if (!existsSync(path)) fail(`${path} does not exist`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    return fail(`${path} is not valid JSON: ${err.message}`);
  }
};

const writeJson = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const runCmd = (cmd, args, options = {}) => {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    ...options,
  });
  if (res.error) fail(`cannot run ${cmd}: ${res.error.message}`);
  return res;
};

const git = (dir, args) => runCmd("git", ["-C", dir, ...args]);

const gitOrFail = (dir, args) => {
  const res = git(dir, args);
  if (res.status !== 0) {
    fail(`git ${args.join(" ")} in ${dir} failed:\n${res.stderr.trim()}`);
  }
  return res.stdout.trim();
};

const assertManagedCheckout = (dir, url) => {
  const top = git(dir, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(dir)) {
    fail(`${dir} exists but is not its own git checkout`);
  }
  if (!existsSync(join(dir, MANAGED_MARKER))) {
    fail(
      `${dir} is not a ledger-managed checkout (missing ${MANAGED_MARKER}); pass a dedicated --corpus-dir so local work is never reset`,
    );
  }
  const origin = git(dir, ["remote", "get-url", "origin"]).stdout.trim();
  if (origin !== url) {
    fail(`${dir} has origin ${origin || "(none)"}, expected ${url}`);
  }
};

const ensureCheckout = (dir, project) => {
  const url = `https://github.com/${project.repo}.git`;
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    gitOrFail(dir, ["init", "-q"]);
    gitOrFail(dir, ["remote", "add", "origin", url]);
    writeFileSync(join(dir, MANAGED_MARKER), "managed by blood-fallow scripts/ledger.mjs\n");
  }
  assertManagedCheckout(dir, url);
  const head = git(dir, ["rev-parse", "--verify", "-q", "HEAD"]);
  if (head.status !== 0 || head.stdout.trim() !== project.commit) {
    gitOrFail(dir, ["fetch", "-q", "--depth", "1", "origin", project.commit]);
    gitOrFail(dir, ["checkout", "-q", "--force", "--detach", project.commit]);
  }
  gitOrFail(dir, ["reset", "--hard", "-q", project.commit]);
  gitOrFail(dir, ["clean", "-fdq"]);
};

const bloodEnv = (cacheDir) => ({
  ...process.env,
  PATH: `${join(homedir(), ".blood/bin")}:${process.env.PATH ?? ""}`,
  BLOOD_CACHE_DIR: cacheDir,
  BLOOD_TOOLCHAIN: "local",
});

/** Runs the oracle, then `prepared()` while the checkout still has its refreshed lock file. */
const runCompilerOracle = (dir, project, cacheDir, prepared) => {
  const env = bloodEnv(cacheDir);
  try {
    if (project.refresh_lock) {
      const lock = runCmd("blood", ["pkg", "lock"], { cwd: dir, env, timeout: 60000 });
      if (lock.status !== 0) {
        fail(
          `${project.repo}: blood pkg lock failed: ${(lock.stderr || lock.stdout).trim().slice(0, 200)}`,
        );
      }
    }
    runCmd("blood", ["pkg", "fetch"], { cwd: dir, env, timeout: 60000 });
    const lintDead = (entries) => {
      const args = ["lint", "--dead", ...entries.map((name) => `--entry=${name}`), "--json"];
      const res = runCmd("blood", args, { cwd: dir, env, timeout: 120000 });
      let parsed;
      try {
        parsed = JSON.parse(res.stdout);
      } catch {
        fail(
          `${project.repo}: blood lint --dead --json returned invalid JSON: ${(res.stdout + res.stderr).trim().slice(0, 200)}`,
        );
      }
      if (!parsed || !Array.isArray(parsed.dead?.dead) || !Array.isArray(parsed.dead?.test_only)) {
        fail(
          `${project.repo}: blood lint --dead --json has no lists of dead definitions: ${parsed?.message ?? "no message"}`,
        );
      }
      return parsed.dead;
    };
    const base = lintDead([]);
    const entries = extraEntries(base);
    const production = entries.production.length > 0 ? lintDead(entries.production) : null;
    const test = entries.test.length > 0 ? lintDead(entries.test) : null;
    const dead = mergeOracleRoots(base, production, test);
    return { compilerDead: dead, entries, typedReport: prepared() };
  } finally {
    gitOrFail(dir, ["reset", "--hard", "-q", project.commit]);
    gitOrFail(dir, ["clean", "-fdq"]);
  }
};

const runFallow = (bin, dir, args, internalOverride = false, env = process.env) => {
  let tmpDir = null;
  const extra = [];
  try {
    if (internalOverride) {
      tmpDir = mkdtempSync(join(tmpdir(), "blood-fallow-cfg-"));
      const cfgPath = join(tmpDir, "blood-fallow.json");
      writeFileSync(cfgPath, '{"internalPackages":["*"]}\n');
      extra.push("--config", cfgPath);
    }
    const res = runCmd(
      bin,
      [...args, "--root", dir, "--format", "json", "--report-only", ...extra],
      { env },
    );
    if (res.status !== 0) {
      fail(
        `blood-fallow exited ${res.status} on ${dir}: ${(res.stderr || res.stdout).trim().slice(0, 200)}`,
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      fail(`blood-fallow returned invalid JSON on ${dir}: ${res.stdout.slice(0, 200)}`);
    }
    if (parsed.error) fail(`blood-fallow error on ${dir}: ${parsed.message}`);
    return parsed;
  } finally {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  }
};

const runTypeAware = (bin, dir, internalOverride, cacheDir) => {
  const report = runFallow(
    bin,
    dir,
    ["dead-code", "--type-aware"],
    internalOverride,
    bloodEnv(cacheDir),
  );
  if (report.type_aware?.enabled !== true) {
    fail(
      `blood-fallow did not resolve types on ${dir}: ${report.type_aware?.reason ?? "no reason"}`,
    );
  }
  return report;
};

const deadCodeSection = (projects, corpus) => ({
  summary: {
    held_out: aggregateDeadCode(projects, corpus, "held_out"),
    tuning: aggregateDeadCode(projects, corpus, "tuning"),
  },
  projects,
});

const measurePerformance = (bin, dir, runs, expected) => {
  const samples = [];
  const timeFlag = process.platform === "darwin" ? "-l" : "-v";
  let peakRss = 0;
  let peakFootprint = 0;
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const res = runCmd(
      "/usr/bin/time",
      [timeFlag, bin, "--root", dir, "--format", "json", "--report-only"],
      {
        env: { ...process.env, LC_ALL: "C" },
      },
    );
    samples.push(Math.round(performance.now() - start));
    if (res.status !== 0) fail(`perf run failed on ${dir}: ${res.stderr.trim().slice(0, 200)}`);
    const memory = memorySample(res.stderr, process.platform);
    if (!memory) fail(`cannot read memory use from /usr/bin/time on ${dir}`);
    peakRss = Math.max(peakRss, memory.rss);
    peakFootprint = Math.max(peakFootprint, memory.footprint ?? 0);
    let report;
    try {
      report = JSON.parse(res.stdout);
    } catch {
      fail(`perf run returned invalid JSON on ${dir}`);
    }
    const metrics = report?.health?.metrics;
    if (
      report?.kind !== "combined" ||
      metrics?.total_files !== expected.files ||
      metrics?.lines !== expected.lines
    ) {
      fail(`perf run did not analyze the expected workspace on ${dir}`);
    }
  }
  samples.sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const median =
    samples.length % 2 === 1 ? samples[mid] : Math.round((samples[mid - 1] + samples[mid]) / 2);
  return {
    runs,
    wall_ms_median: median,
    wall_ms_min: samples[0],
    wall_ms_max: samples[samples.length - 1],
    peak_rss_bytes: peakRss,
    ...(peakFootprint ? { peak_footprint_bytes: peakFootprint } : {}),
  };
};

const checkPerformance = (ledger, bin, corpusDir) => {
  const project = ledger.corpus.blood;
  const expected = ledger.performance.find((row) => row.project === "blood");
  if (project?.repo !== "anomalyco/blood" || !expected || expected.commit !== project.commit) {
    fail("performance check needs the pinned anomalyco/blood workspace and its performance row");
  }
  const dir = join(corpusDir, "blood");
  ensureCheckout(dir, project);
  const sample = measurePerformance(resolve(bin), dir, 5, expected);
  console.log(`blood@${project.commit}: ${JSON.stringify(sample)}`);
  return performanceErrors(sample);
};

const cmdMeasure = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      bin: { type: "string", default: DEFAULT_BIN },
      "corpus-dir": { type: "string", default: DEFAULT_CORPUS_DIR },
      runs: { type: "string", default: "5" },
      "keep-performance": { type: "boolean", default: false },
      projects: { type: "string" },
      "type-aware-only": { type: "boolean", default: false },
      out: { type: "string" },
      ledger: { type: "string", default: LEDGER_PATH },
      summary: { type: "string", default: SUMMARY_PATH },
    },
  });
  const bin = resolve(values.bin);
  if (!existsSync(bin))
    fail(`binary not found: ${bin}. Build with: blood build --release -o blood-fallow`);
  const corpusDir = resolve(values["corpus-dir"]);
  const cacheDir = join(corpusDir, "_blood_cache");
  // Blood refuses a cache folder that the group can write to.
  mkdirSync(cacheDir, { recursive: true });
  chmodSync(cacheDir, 0o700);
  const runs = Number.parseInt(values.runs, 10);
  if (!Number.isInteger(runs) || runs < 1) fail("--runs must be a positive integer");

  const existing = readJson(values.ledger);
  const corpus = existing.corpus;
  const allNames = Object.keys(corpus);
  let selected = null;
  if (values.projects !== undefined) {
    const names = values.projects
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) fail("--projects needs at least one project name");
    const unknown = names.filter((n) => !(n in corpus));
    if (unknown.length > 0) fail(`unknown project(s) in --projects: ${unknown.join(", ")}`);
    selected = new Set(names);
    if (values["type-aware-only"])
      fail("--type-aware-only measures all oracle projects; remove --projects");
    const isPartial = allNames.some((n) => !selected.has(n));
    if (isPartial && !values.out) {
      fail("partial --projects runs cannot overwrite the canonical ledger; pass --out <file>");
    }
  }

  const toolVersionOut = runCmd(bin, ["--version"]).stdout.trim();
  const toolVersion = toolVersionOut.replace(/^blood-fallow\s+/, "") || "0.1.0";
  const bloodVersion = runCmd("blood", ["--version"], { env: bloodEnv(cacheDir) }).stdout.trim();
  const repoCommit = gitOrFail(REPO_ROOT, ["rev-parse", "HEAD"]);
  const platform = `${process.platform}-${process.arch}`;
  const releaseBytes = statSync(bin).size;
  const measuredOn = new Date().toISOString().slice(0, 10);

  const typeAwareOnly = values["type-aware-only"];
  const deadProjects = new Map();
  const typedProjects = new Map();
  const oracles = new Map();
  const inventoryMap = new Map();
  const perfMap = new Map();

  const measuredCorpus = selected
    ? Object.fromEntries(allNames.filter((n) => selected.has(n)).map((n) => [n, corpus[n]]))
    : corpus;

  for (const [name, project] of Object.entries(measuredCorpus)) {
    const dir = join(corpusDir, name);
    console.error(
      `[ledger] ${name} (${project.role}, ${project.repo}@${project.commit.slice(0, 10)})`,
    );
    if (typeAwareOnly && !project.oracle) continue;
    ensureCheckout(dir, project);

    if (project.oracle) {
      const useInternal = Boolean(project.internal_for_oracle);
      const { compilerDead, entries, typedReport } = runCompilerOracle(dir, project, cacheDir, () =>
        runTypeAware(bin, dir, useInternal, cacheDir),
      );
      oracles.set(name, { compilerDead, entries });
      typedProjects.set(name, {
        project: name,
        commit: project.commit,
        role: project.role,
        mode: useInternal ? "internal" : "default",
        extra_entries: entries,
        ...compareOracle(compilerDead, typedReport),
      });
    }
    if (typeAwareOnly) continue;

    // 1. Default full combined run (rules inventory + file/line counts)
    const fullReport = runFallow(bin, dir, [], false);
    const metrics = fullReport.health?.metrics ?? {};
    const ids = project.role === "held_out" ? reviewIds(fullReport) : {};
    const files = metrics.total_files ?? 0;
    const lines = metrics.lines ?? 0;

    inventoryMap.set(name, {
      project: name,
      commit: project.commit,
      role: project.role,
      files,
      lines,
      health_score: fullReport.health?.score ?? null,
      health_grade: fullReport.health?.grade ?? null,
      rules: countByRule(fullReport),
      ...(Object.keys(ids).length > 0 ? { review_ids: ids } : {}),
    });

    // 2. Compiler oracle dead-code comparison
    if (project.oracle) {
      const { compilerDead, entries } = oracles.get(name);
      const useInternal = Boolean(project.internal_for_oracle);
      const fallowDead = runFallow(bin, dir, ["dead-code"], useInternal);
      const comparison = compareOracle(compilerDead, fallowDead);
      deadProjects.set(name, {
        project: name,
        commit: project.commit,
        role: project.role,
        mode: useInternal ? "internal" : "default",
        files,
        lines,
        extra_entries: entries,
        ...comparison,
      });
    }

    // 3. Performance measurement
    if (values["keep-performance"]) continue;
    const perf = measurePerformance(bin, dir, runs, { files, lines });
    perfMap.set(name, {
      project: name,
      commit: project.commit,
      role: project.role,
      files,
      lines,
      ...perf,
    });
  }

  const orderedNames = Object.keys(measuredCorpus);
  const deadList = orderedNames.filter((n) => deadProjects.has(n)).map((n) => deadProjects.get(n));
  const invList = orderedNames.filter((n) => inventoryMap.has(n)).map((n) => inventoryMap.get(n));
  const keep = values["keep-performance"];
  const perfList = keep
    ? existing.performance.filter((row) => row.project in measuredCorpus)
    : orderedNames.filter((n) => perfMap.has(n)).map((n) => perfMap.get(n));

  const typedList = orderedNames
    .filter((n) => typedProjects.has(n))
    .map((n) => typedProjects.get(n));
  const typedSection = {
    tool: { commit: repoCommit, blood_version: bloodVersion, platform, measured_on: measuredOn },
    ...deadCodeSection(typedList, measuredCorpus),
  };

  const measuredLedger = {
    schema_version: SCHEMA_VERSION,
    tool: {
      name: "blood-fallow",
      version: toolVersion,
      commit: repoCommit,
      blood_version: bloodVersion,
      platform,
      measured_on: measuredOn,
    },
    ...(keep ? { performance_tool: existing.performance_tool ?? existing.tool } : {}),
    binary_size: keep ? existing.binary_size : { platform, release_bytes: releaseBytes },
    corpus: measuredCorpus,
    dead_code: deadCodeSection(deadList, measuredCorpus),
    dead_code_type_aware: typedSection,
    rules_inventory: invList,
    ...(existing.rule_precision
      ? {
          rule_precision: existing.rule_precision.filter((row) =>
            row.samples.every((item) => item.project in measuredCorpus),
          ),
        }
      : {}),
    performance: perfList,
  };
  // The other sections keep their own platform and commit.
  const nextLedger = typeAwareOnly
    ? { ...existing, dead_code_type_aware: typedSection }
    : measuredLedger;

  const errors = ledgerErrors(nextLedger);
  if (errors.length > 0) fail(`generated ledger failed validation:\n- ${errors.join("\n- ")}`);

  if (values.out) {
    const outPath = resolve(values.out);
    writeJson(outPath, nextLedger);
    console.error(`[ledger] wrote partial measurement to ${outPath}`);
  } else {
    writeJson(values.ledger, nextLedger);
    mkdirSync(dirname(values.summary), { recursive: true });
    writeFileSync(values.summary, renderSummary(nextLedger));
    console.error(`[ledger] wrote ${values.ledger} and ${values.summary}`);
  }
};

/** Writes one seeded sample of held-out findings for each rule, with the code of each finding. */
const cmdSample = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      bin: { type: "string", default: DEFAULT_BIN },
      "corpus-dir": { type: "string", default: DEFAULT_CORPUS_DIR },
      size: { type: "string", default: "30" },
      seed: { type: "string", default: "blood-fallow" },
      commit: { type: "string" },
      out: { type: "string" },
      ledger: { type: "string", default: LEDGER_PATH },
    },
  });
  const size = Number.parseInt(values.size, 10);
  if (!values.out || !Number.isInteger(size) || size < 1)
    fail("sample needs --out <folder> and a positive --size");
  const { corpus } = readJson(values.ledger);
  const byRule = new Map(SAMPLED_RULES.map((rule) => [rule, []]));
  for (const [project, pin] of Object.entries(corpus)) {
    if (pin.role !== "held_out") continue;
    const dir = join(resolve(values["corpus-dir"]), project);
    ensureCheckout(dir, pin);
    for (const finding of runFallow(resolve(values.bin), dir, []).findings) {
      const found = byRule.get(finding.rule);
      // One verdict covers all findings with the same ID.
      if (found?.some((f) => f.project === project && f.id === finding.id)) continue;
      found?.push({ project, commit: pin.commit, ...finding });
    }
  }
  mkdirSync(values.out, { recursive: true });
  for (const [rule, findings] of byRule) {
    console.log(`${rule}: ${findings.length} held-out findings`);
    if (findings.length === 0) continue;
    writeJson(join(values.out, `${rule}.json`), {
      rule,
      tool_commit: values.commit ?? gitOrFail(REPO_ROOT, ["rev-parse", "HEAD"]),
      seed: values.seed,
      sampled_on: new Date().toISOString().slice(0, 10),
      population: findings.length,
      findings: seededSample(findings, size, `${values.seed}:${rule}`).map(
        ({ project, commit, id, message, location, related_locations }) => ({
          project,
          commit,
          id,
          message,
          location,
          related_locations,
        }),
      ),
    });
  }
};

/** Adds the verdicts of two or three reviews to the ledger. It replaces the earlier row of the rule. */
const cmdRecord = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      sample: { type: "string" },
      verdicts: { type: "string", multiple: true, default: [] },
      ledger: { type: "string", default: LEDGER_PATH },
      summary: { type: "string", default: SUMMARY_PATH },
    },
  });
  if (!values.sample)
    fail(
      "usage: node scripts/ledger.mjs record --sample <file> --verdicts <file> --verdicts <file>",
    );
  const ledger = readJson(values.ledger);
  const sample = readJson(values.sample);
  const tuned = sample.findings.find((f) => ledger.corpus[f.project]?.role !== "held_out");
  if (tuned) fail(`${tuned.project} is not a held-out project`);
  const result = buildRow(sample, values.verdicts.map(readJson));
  if (!result.ok) fail(`cannot record ${sample.rule}:\n- ${result.errors.join("\n- ")}`);
  ledger.rule_precision = [
    ...(ledger.rule_precision ?? []).filter((row) => row.rule !== sample.rule),
    result.row,
  ].toSorted((a, b) => SAMPLED_RULES.indexOf(a.rule) - SAMPLED_RULES.indexOf(b.rule));
  const errors = ledgerErrors(ledger);
  if (errors.length > 0) fail(`ledger is invalid:\n- ${errors.join("\n- ")}`);
  const summary = renderSummary(ledger);
  mkdirSync(dirname(values.summary), { recursive: true });
  writeJson(values.ledger, ledger);
  writeFileSync(values.summary, summary);
  console.log(`recorded ${result.row.samples.length} verdicts for ${sample.rule}`);
};

const cmdCompare = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      with: { type: "string" },
      ledger: { type: "string", default: LEDGER_PATH },
    },
  });
  if (!values.with) fail("usage: node scripts/ledger.mjs compare --with <file from measure --out>");
  const differences = findingDifferences(readJson(values.ledger), readJson(values.with));
  if (differences.length > 0) {
    console.error(`the findings differ from the ledger:\n- ${differences.join("\n- ")}`);
    console.error(
      "Correct the regression, or record the change with: node scripts/ledger.mjs measure",
    );
    process.exitCode = 1;
    return;
  }
  console.log("ok: the findings are equal to the ledger");
};

const cmdSummary = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      ledger: { type: "string", default: LEDGER_PATH },
      summary: { type: "string", default: SUMMARY_PATH },
    },
  });
  const ledger = readJson(values.ledger);
  const errors = ledgerErrors(ledger);
  if (errors.length > 0) fail(`ledger is invalid:\n- ${errors.join("\n- ")}`);
  mkdirSync(dirname(values.summary), { recursive: true });
  writeFileSync(values.summary, renderSummary(ledger));
  console.log(`wrote ${values.summary}`);
};

const cmdCheck = (argv) => {
  const { values } = parseArgs({
    args: argv,
    options: {
      base: { type: "string" },
      bin: { type: "string" },
      "corpus-dir": { type: "string", default: DEFAULT_CORPUS_DIR },
      ledger: { type: "string", default: LEDGER_PATH },
      summary: { type: "string", default: SUMMARY_PATH },
    },
  });
  const ledger = readJson(values.ledger);
  const errors = ledgerErrors(ledger);
  const valid = errors.length === 0;
  if (valid) errors.push(...floorErrors(ledger));

  if (values.base) {
    const resolved = git(REPO_ROOT, [
      "rev-parse",
      "--verify",
      "--quiet",
      `${values.base}^{commit}`,
    ]);
    if (resolved.status !== 0) {
      errors.push(`--base ref \`${values.base}\` does not resolve to a commit`);
    } else {
      const hasFile = git(REPO_ROOT, ["cat-file", "-e", `${values.base}:benchmarks/ledger.json`]);
      if (hasFile.status === 0) {
        const show = git(REPO_ROOT, ["show", `${values.base}:benchmarks/ledger.json`]);
        if (show.status !== 0) {
          errors.push(
            `cannot read benchmarks/ledger.json from ${values.base}: ${show.stderr.trim()}`,
          );
        } else {
          const previous = JSON.parse(show.stdout);
          errors.push(...ledgerTransitionErrors(previous, ledger));
        }
      }
    }
  }

  if (!existsSync(values.summary)) {
    errors.push(`${values.summary} is missing; run \`node scripts/ledger.mjs summary\``);
  } else if (valid) {
    const actualSummary = readFileSync(values.summary, "utf8");
    if (actualSummary !== renderSummary(ledger)) {
      errors.push(`${values.summary} is stale; run \`node scripts/ledger.mjs summary\``);
    }
  }

  if (values.bin !== undefined && errors.length === 0) {
    errors.push(...checkPerformance(ledger, values.bin, resolve(values["corpus-dir"])));
  }
  if (errors.length > 0) {
    for (const err of errors) console.error(`error: ${err}`);
    process.exit(1);
  }
  console.log("ok: ledger is valid and summary is up to date");
};

const cmdRetire = (argv) => {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ref: { type: "string" },
      date: { type: "string", default: new Date().toISOString().slice(0, 10) },
      ledger: { type: "string", default: LEDGER_PATH },
      summary: { type: "string", default: SUMMARY_PATH },
    },
  });
  const name = positionals[0];
  if (!name || !values.ref) {
    fail(
      "usage: node scripts/ledger.mjs retire <project> --ref <url|commit:sha> [--date YYYY-MM-DD]",
    );
  }
  const ledger = readJson(values.ledger);
  const result = retireProject(ledger, name, { ref: values.ref, date: values.date });
  if (!result.ok) fail(result.error);
  writeJson(values.ledger, result.ledger);
  mkdirSync(dirname(values.summary), { recursive: true });
  writeFileSync(values.summary, renderSummary(result.ledger));
  console.log(`retired ${name} to tuning`);
};

const [command, ...rest] = process.argv.slice(2);
try {
  switch (command) {
    case "measure":
      cmdMeasure(rest);
      break;
    case "sample":
      cmdSample(rest);
      break;
    case "record":
      cmdRecord(rest);
      break;
    case "compare":
      cmdCompare(rest);
      break;
    case "summary":
      cmdSummary(rest);
      break;
    case "check":
      cmdCheck(rest);
      break;
    case "retire":
      cmdRetire(rest);
      break;
    default:
      fail(
        "usage: node scripts/ledger.mjs <measure|sample|record|compare|summary|check|retire> [options]",
      );
  }
} catch (err) {
  if (err instanceof LedgerError) {
    console.error(`ledger: ${err.message}`);
    process.exit(2);
  }
  throw err;
}
