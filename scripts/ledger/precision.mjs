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
];

/** Rules with the default severity `error`. `boundary-violation` reports only what a config forbids. */
const ERROR_RULES = new Set(["unused-dependency"]);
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

const countOf = (row, verdict) => row.samples.filter((s) => s.verdict === verdict).length;

/** Validates the rows and applies the floor to rules that fail a run by default. */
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
    if (!ERROR_RULES.has(row.rule)) continue;
    const real = countOf(row, "real");
    const judged = real + countOf(row, "noise");
    if (judged < Math.min(MIN_JUDGED, row.findings))
      errors.push(`${where}: needs ${MIN_JUDGED} judged findings`);
    if (judged > 0 && (real / judged) * 100 < MIN_PRECISION)
      errors.push(`${where}: precision is below ${MIN_PRECISION}%`);
  }
  return errors;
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

/** Markdown lines for the summary. A sample describes the rule at its commit, so `now` shows later changes. */
export const precisionLines = (rows, now = new Map()) => {
  if (!rows?.length) return [];
  const lines = [
    "",
    "## Reviewed precision of the other rules",
    "",
    "Two independent AI reviewers judged each finding in a seeded random sample of the held-out projects.",
    "A third judged the disagreements. Ranges are exact 95% Clopper-Pearson intervals and leave out `unsure`.",
    "Each row describes the rule at the sampled commit. `Now` is the number of findings in this measurement.",
    "",
    "| Rule | Commit | Findings | Now | Sampled | Real | Noise | Unsure | Precision | First two agree |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  const classes = new Map();
  for (const row of rows) {
    const [real, noise, unsure] = ["real", "noise", "unsure"].map((v) => countOf(row, v));
    const rate = rateSummary(real, real + noise);
    const text = rate
      ? `${rate.estimate.toFixed(1)}% (${rate.low.toFixed(1)} to ${rate.high.toFixed(1)})`
      : "n/a";
    lines.push(
      `| \`${row.rule}\` | \`${row.tool_commit.slice(0, 12)}\` | ${row.findings} | ${now.get(row.rule) ?? 0} | ${row.samples.length} | ${real} | ${noise} | ${unsure} | ${text} | ${row.agreements}/${row.samples.length} |`,
    );
    for (const s of row.samples) {
      if (s.verdict !== "noise") continue;
      const key = `\`${row.rule}\`: ${s.class}`;
      classes.set(key, (classes.get(key) ?? 0) + 1);
    }
  }
  if (classes.size > 0)
    lines.push("", ...[...classes].map(([name, n]) => `- Noise in ${name} (${n})`));
  return lines;
};
