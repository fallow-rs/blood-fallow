/**
 * Precision of the rules that the Blood compiler cannot judge: seeded samples of held-out
 * findings, verdicts of independent reviewers, and the precision floor. Pure functions.
 */
import { createHash } from "node:crypto";
import { rateSummary } from "./core.mjs";

export const SAMPLED_RULES = [
  "unused-dependency",
  "test-only-dependency",
  "circular-dependency",
  "code-duplication",
  "large-function",
  "complexity",
  "boundary-violation",
];

/** Sampled rules with the default severity `error`. The compiler judges the other error rules. */
const ERROR_RULES = ["unused-dependency", "boundary-violation"];
const COMPILER_ERROR_RULES = ["dead-public", "dead-private"];
const VERDICTS = new Set(["real", "noise", "unsure"]);
const MIN_JUDGED = 30;
const MIN_PRECISION = 80;

const sha = (text) => createHash("sha256").update(text).digest("hex");
const keyOf = (item) => `${item.project}\0${item.id}`;

/** Takes at most `size` findings from all projects together. The input order does not matter. */
export const seededSample = (findings, size, seed) =>
  findings
    .map((finding) => [sha(`${seed}\0${keyOf(finding)}`), finding])
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, size)
    .map(([, finding]) => finding);

const reviewErrors = (label, review, expected) => {
  const errors = [];
  const seen = new Set();
  for (const entry of review?.verdicts ?? []) {
    const where = `${label}: ${entry?.project} ${entry?.id}`;
    const key = keyOf(entry ?? {});
    if (!expected.has(key)) errors.push(`${where} was not expected`);
    if (seen.has(key)) errors.push(`${where} has two verdicts`);
    seen.add(key);
    if (!VERDICTS.has(entry?.verdict))
      errors.push(`${where} needs the verdict real, noise or unsure`);
    if (entry?.verdict === "noise" && !(entry.class && entry.reason)) {
      errors.push(`${where} is noise, so it needs a class and a reason`);
    }
  }
  for (const key of expected)
    if (!seen.has(key)) errors.push(`${label}: ${key.replace("\0", " ")} has no verdict`);
  return errors;
};

/**
 * Builds a row from a sample and two or three reviews. The first two cover the full sample. The
 * third covers only their disagreements, and the majority wins. Without a majority it is `unsure`.
 */
export const buildRow = (sample, reviews) => {
  if (reviews.length < 2 || reviews.length > 3)
    return { ok: false, errors: ["give two or three reviews"] };
  const all = new Set(sample.findings.map(keyOf));
  const errors = reviews
    .slice(0, 2)
    .flatMap((review, i) => reviewErrors(`review ${i + 1}`, review, all));
  if (errors.length > 0) return { ok: false, errors };
  const [first, second, third] = reviews.map(
    (review) => new Map(review.verdicts.map((v) => [keyOf(v), v])),
  );
  const split = new Set(
    [...all].filter((key) => first.get(key).verdict !== second.get(key).verdict),
  );
  if (split.size > 0 && !third) {
    return {
      ok: false,
      errors: [...split].map((key) => `${key.replace("\0", " ")} needs a third review`),
    };
  }
  if (third) {
    const thirdErrors = reviewErrors("review 3", reviews[2], split);
    if (thirdErrors.length > 0) return { ok: false, errors: thirdErrors };
  }
  const samples = sample.findings.map((finding) => {
    const votes = [first, second, third].map((r) => r?.get(keyOf(finding))).filter(Boolean);
    const winner = votes.find((v) => votes.filter((o) => o.verdict === v.verdict).length > 1);
    return {
      project: finding.project,
      ...(finding.commit ? { commit: finding.commit } : {}),
      id: finding.id,
      path: finding.location.path,
      line: finding.location.line,
      verdict: winner?.verdict ?? "unsure",
      ...(winner?.verdict === "noise" ? { class: winner.class, reason: winner.reason } : {}),
    };
  });
  return {
    ok: true,
    row: {
      rule: sample.rule,
      tool_commit: sample.tool_commit,
      seed: sample.seed,
      sampled_on: sample.sampled_on,
      findings: sample.population,
      agreements: all.size - split.size,
      samples,
    },
  };
};

const countOf = (samples, verdict) => samples.filter((s) => s.verdict === verdict).length;

/** Validates the rows. A low precision is a valid record; `floorErrors` rejects it. */
export const precisionErrors = (rows, corpus) => {
  if (!Array.isArray(rows)) return ["rule_precision must be an array"];
  const errors = [];
  const seen = new Set();
  for (const row of rows) {
    const where = `rule_precision ${row?.rule ?? "(unknown)"}`;
    if (!SAMPLED_RULES.includes(row?.rule)) errors.push(`${where}: unknown rule`);
    if (seen.has(row?.rule)) errors.push(`${where}: duplicate row`);
    seen.add(row?.rule);
    if (!Array.isArray(row?.samples)) {
      errors.push(`${where}: samples must be an array`);
      continue;
    }
    if (new Set(row.samples.map(keyOf)).size !== row.samples.length)
      errors.push(`${where}: duplicate sample`);
    if (!/^[0-9a-f]{40}$/.test(row.tool_commit ?? "")) {
      errors.push(`${where}: tool_commit must be a full 40-character SHA`);
    }
    if (!Number.isInteger(row.findings) || row.findings < row.samples.length) {
      errors.push(`${where}: findings must be at least the sample size`);
    }
    if (
      !Number.isInteger(row.agreements) ||
      row.agreements < 0 ||
      row.agreements > row.samples.length
    ) {
      errors.push(`${where}: agreements must be between 0 and the sample size`);
    }
    for (const s of row.samples) {
      if (!corpus[s.project]) errors.push(`${where}: ${s.project} is not in corpus`);
      if (!VERDICTS.has(s.verdict))
        errors.push(`${where}: ${s.project} ${s.id} has an invalid verdict`);
      if (s.verdict === "noise" && !(s.class && s.reason))
        errors.push(`${where}: ${s.id} is noise without a cause`);
    }
  }
  return errors;
};

/**
 * IDs of the findings that need a review before `check` passes. The inventory stores them, so an
 * old verdict cannot stand in for a new finding.
 */
export const reviewIds = (report) => {
  const found = report.findings.filter((f) => ERROR_RULES.includes(f.rule));
  return Object.fromEntries(
    ERROR_RULES.map((rule) => [
      rule,
      found
        .filter((f) => f.rule === rule)
        .map((f) => f.id)
        .toSorted(),
    ]).filter(([, ids]) => ids.length > 0),
  );
};

/**
 * Checks that the inventory has an ID for each held-out finding that needs a review. Two findings
 * can share an ID, for example when two boundary rules forbid the same use.
 */
export const reviewIdErrors = (inventory, corpus) => {
  if (!Array.isArray(inventory)) return [];
  return inventory.flatMap((row) => {
    const where = `rules_inventory ${row?.project ?? "(unknown)"}`;
    const all = row?.review_ids ?? {};
    if (corpus[row?.project]?.role !== "held_out") {
      return Object.keys(all).length > 0
        ? [`${where}: only a held-out project has review_ids`]
        : [];
    }
    return ERROR_RULES.filter((rule) => {
      const ids = all[rule] ?? [];
      return !(
        Array.isArray(ids) &&
        ids.every((id) => typeof id === "string" && id !== "") &&
        ids.length === (row.rules?.[rule] ?? 0)
      );
    }).map((rule) => `${where}: review_ids need an ID for each ${rule} finding`);
  });
};

/** Held-out findings for each rule in the latest inventory. */
export const heldOutCounts = (inventory, corpus) => {
  const counts = new Map();
  for (const { project, rules } of inventory) {
    if (corpus[project]?.role !== "held_out") continue;
    for (const [rule, n] of Object.entries(rules)) counts.set(rule, (counts.get(rule) ?? 0) + n);
  }
  return counts;
};

const heldOutSamples = (row, corpus) =>
  (row?.samples ?? []).filter((s) => corpus[s.project]?.role === "held_out");

const belowFloor = (where, real, judged) =>
  judged > 0 && real * 100 < MIN_PRECISION * judged
    ? [
        `${where}: held-out precision ${((real / judged) * 100).toFixed(1)}% is below ${MIN_PRECISION}%`,
      ]
    : [];

/**
 * Applies the precision floor to each rule that fails a run by default. The necessary samples come
 * from the inventory, so a missing or old row cannot hide new findings. Needs a valid ledger.
 */
export const floorErrors = (ledger) => {
  const { corpus, rules_inventory: inventory } = ledger;
  const heldOut = Object.keys(corpus).filter((name) => corpus[name].role === "held_out");
  const rows = new Map(inventory.map((row) => [row.project, row]));
  const errors = [];
  for (const name of heldOut) {
    if (!rows.has(name)) errors.push(`rules_inventory: held-out project ${name} has no row`);
    if (corpus[name].oracle !== true) {
      errors.push(`corpus ${name}: a held-out project needs oracle=true for the precision floor`);
    }
  }
  const now = heldOutCounts(inventory, corpus);
  for (const rule of ERROR_RULES) {
    const findings = now.get(rule) ?? 0;
    if (findings === 0) continue;
    const where = `rule_precision ${rule}`;
    const reviewed = ledger.rule_precision?.find((row) => row.rule === rule);
    const current = new Set(
      heldOut.flatMap((project) =>
        (rows.get(project)?.review_ids?.[rule] ?? []).map((id) => keyOf({ project, id })),
      ),
    );
    const samples = heldOutSamples(reviewed, corpus).filter(
      (s) => s.commit === corpus[s.project].commit && current.has(keyOf(s)),
    );
    const real = countOf(samples, "real");
    const judged = real + countOf(samples, "noise");
    const needed = Math.min(MIN_JUDGED, current.size || findings);
    if (judged < needed) {
      errors.push(
        `${where}: ${findings} held-out findings need ${needed} judged samples, not ${judged}`,
      );
    }
    errors.push(...belowFloor(where, real, judged));
  }
  const judgedRows = ledger.dead_code.projects.filter(
    (row) => corpus[row.project].role === "held_out",
  );
  const sum = (valueOf) => judgedRows.reduce((total, row) => total + valueOf(row), 0);
  for (const rule of COMPILER_ERROR_RULES) {
    const real = sum((row) => row.dead.true_positives_by_rule[rule]);
    const wrong = sum((row) => row.dead.false_positive_items.filter((i) => i.rule === rule).length);
    errors.push(...belowFloor(`dead_code ${rule}`, real, real + wrong));
  }
  errors.push(
    ...belowFloor(
      "dead_code unused-file",
      sum((row) => row.unused_file.verified),
      sum((row) => row.unused_file.reported),
    ),
  );
  // The compiler accepts each oracle project, so each parse error is wrong.
  const parseErrors = Math.max(
    now.get("parse-error") ?? 0,
    sum((row) => row.parse_errors),
  );
  errors.push(...belowFloor("parse-error", 0, parseErrors));
  return errors;
};

/**
 * Markdown lines for the summary, with one row for each sampled rule. A sample describes the rule
 * at its commit, so `now` shows later changes.
 */
export const precisionLines = (rows, now, corpus) => {
  const lines = [
    "",
    "## Reviewed precision of the other rules",
    "",
    "Two independent AI reviewers judged each finding in a seeded random sample of the held-out projects.",
    "A third judged the disagreements. Ranges are exact 95% Clopper-Pearson intervals and leave out `unsure`.",
    "Each row describes the rule at the sampled commit. `Now` is the number of findings in this measurement.",
    "A rule without a sample had no held-out findings to judge, or nobody reviewed them yet. Its precision is unknown.",
    "`Findings` and the agreement describe the full sample, also when a project leaves the held-out set later.",
    "",
    "| Rule | Commit | Findings | Now | Sampled | Real | Noise | Unsure | Precision | First two agree |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  const classes = new Map();
  for (const rule of SAMPLED_RULES) {
    const row = rows?.find((r) => r.rule === rule);
    const samples = heldOutSamples(row, corpus);
    const [real, noise, unsure] = ["real", "noise", "unsure"].map((v) => countOf(samples, v));
    const rate = rateSummary(real, real + noise);
    const text = rate
      ? `${rate.estimate.toFixed(1)}% (${rate.low.toFixed(1)} to ${rate.high.toFixed(1)})`
      : "n/a";
    const commit = row ? `\`${row.tool_commit.slice(0, 12)}\`` : "-";
    const agree = row ? `${row.agreements}/${row.samples.length}` : "-";
    lines.push(
      `| \`${rule}\` | ${commit} | ${row?.findings ?? "-"} | ${now.get(rule) ?? 0} | ${samples.length} | ${real} | ${noise} | ${unsure} | ${text} | ${agree} |`,
    );
    for (const s of samples) {
      if (s.verdict !== "noise") continue;
      const key = `\`${rule}\`: ${s.class}`;
      classes.set(key, (classes.get(key) ?? 0) + 1);
    }
  }
  if (classes.size > 0)
    lines.push("", ...[...classes].map(([name, n]) => `- Noise in ${name} (${n})`));
  return lines;
};
