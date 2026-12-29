import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRow,
  floorErrors,
  heldOutCounts,
  precisionErrors,
  precisionLines,
  SAMPLED_RULES,
  seededSample,
} from "./precision.mjs";

const finding = (n) => ({
  project: "alpha",
  id: `f${n}`,
  location: { path: "src/a.blood", line: n },
});
const many = (n) => Array.from({ length: n }, (_, i) => finding(i));
const corpus = { alpha: { role: "held_out" } };
const ledgerOf = (rows, unusedDependencies) => ({
  corpus,
  rules_inventory: [{ project: "alpha", rules: { "unused-dependency": unusedDependencies } }],
  rule_precision: rows,
});
const sampleOf = (n, rule = "code-duplication") => ({
  rule,
  tool_commit: "1".repeat(40),
  seed: "s",
  sampled_on: "2026-12-29",
  population: n,
  findings: many(n),
});
const review = (verdicts) => ({
  verdicts: verdicts.map((verdict, i) => ({
    project: "alpha",
    id: `f${i}`,
    verdict,
    ...(verdict === "noise" ? { class: "import list", reason: "only imports" } : {}),
  })),
});

describe("rule precision", () => {
  it("takes the same sample for each input order and another one for another seed", () => {
    const a = seededSample(many(50), 10, "one");
    assert.equal(a.length, 10);
    assert.deepEqual(seededSample(many(50).toReversed(), 10, "one"), a);
    assert.notDeepEqual(seededSample(many(50), 10, "two"), a);
  });

  it("needs a third review for a disagreement and takes the majority", () => {
    const first = review(["real", "real", "noise"]);
    const second = review(["real", "noise", "noise"]);
    assert.match(buildRow(sampleOf(3), [first, second]).errors[0], /f1 needs a third review/);
    const third = { verdicts: [{ project: "alpha", id: "f1", verdict: "real" }] };
    const { ok, row } = buildRow(sampleOf(3), [first, second, third]);
    assert.ok(ok);
    assert.deepEqual(
      row.samples.map((s) => s.verdict),
      ["real", "real", "noise"],
    );
    assert.equal(row.agreements, 2);
    const open = buildRow(sampleOf(3), [
      first,
      second,
      { verdicts: [{ project: "alpha", id: "f1", verdict: "unsure" }] },
    ]);
    assert.equal(open.row.samples[1].verdict, "unsure");
  });

  it("refuses missing, extra and duplicate verdicts, and noise without a cause", () => {
    const good = review(["real", "real"]);
    const errorsOf = (verdicts) => buildRow(sampleOf(2), [good, { verdicts }]).errors.join("\n");
    const [a, b] = good.verdicts;
    assert.match(errorsOf([a]), /f1 has no verdict/);
    assert.match(errorsOf([a, b, { ...b, id: "f9" }]), /f9 was not expected/);
    assert.match(errorsOf([a, b, b]), /f1 has two verdicts/);
    assert.match(errorsOf([a, { ...b, verdict: "noise" }]), /needs a class and a reason/);
  });

  it("applies the floor only to rules that fail a run by default", () => {
    const verdicts = Array.from({ length: 30 }, (_, i) => (i < 10 ? "noise" : "real"));
    const rowOf = (rule) => buildRow(sampleOf(30, rule), [review(verdicts), review(verdicts)]).row;
    assert.deepEqual(floorErrors(ledgerOf([rowOf("code-duplication")], 0)), []);
    // A bad result is a valid record. Only the floor rejects it.
    assert.deepEqual(precisionErrors([rowOf("unused-dependency")], corpus), []);
    assert.match(
      floorErrors(ledgerOf([rowOf("unused-dependency")], 30)).join(),
      /66\.7% is below 80%/,
    );
    assert.match(precisionErrors([rowOf("code-duplication")], {}).join(), /not in corpus/);
    const now = heldOutCounts(
      [
        { project: "alpha", rules: { "code-duplication": 7 } },
        { project: "beta", rules: { "code-duplication": 9 } },
      ],
      { ...corpus, beta: { role: "tuning" } },
    );
    const text = precisionLines([rowOf("code-duplication")], now, corpus).join("\n");
    assert.match(text, /\| 30 \| 7 \| 30 \| 20 \| 10 \| 0 \| 66\.7%/);
    assert.match(text, /import list \(10\)/);
  });

  it("needs a reviewed sample when an error rule has held-out findings", () => {
    const rowOf = (n, verdict = "real") => {
      const verdicts = review(Array.from({ length: n }, () => verdict));
      return buildRow(sampleOf(n, "unused-dependency"), [verdicts, verdicts]).row;
    };
    const errorsOf = (rows, now) => floorErrors(ledgerOf(rows, now)).join("\n");
    assert.equal(errorsOf([], 0), "");
    assert.equal(errorsOf(undefined, 0), "");
    assert.match(errorsOf([], 4), /4 held-out findings need 4 judged samples, not 0/);
    assert.match(errorsOf(undefined, 4), /not 0/);
    // All findings are enough below 30. Above that, 30 are enough.
    assert.equal(errorsOf([rowOf(4)], 4), "");
    assert.match(errorsOf([rowOf(4)], 40), /need 30 judged samples, not 4/);
    assert.equal(errorsOf([rowOf(30)], 40), "");
    // `unsure` is not a judgment.
    assert.match(errorsOf([rowOf(4, "unsure")], 4), /not 0/);
    // The floor does not apply to an old sample when the rule reports nothing now.
    assert.equal(errorsOf([rowOf(4, "noise")], 0), "");
  });

  it("needs an inventory row for each held-out project", () => {
    const ledger = { ...ledgerOf([], 0), rules_inventory: [] };
    assert.match(floorErrors(ledger).join(), /rules_inventory: held-out project alpha has no row/);
    ledger.corpus = { alpha: { role: "tuning" } };
    assert.deepEqual(floorErrors(ledger), []);
  });

  it("counts only the samples of projects that are still held out", () => {
    const verdicts = review(Array.from({ length: 5 }, () => "real"));
    const { row } = buildRow(sampleOf(5, "unused-dependency"), [verdicts, verdicts]);
    const retired = { alpha: { role: "tuning" } };
    const now = new Map([["unused-dependency", 5]]);
    const ledger = ledgerOf([row], 5);
    ledger.corpus = { ...retired, beta: { role: "held_out" } };
    ledger.rules_inventory = [{ project: "beta", rules: { "unused-dependency": 5 } }];
    assert.match(floorErrors(ledger).join(), /not 0/);
    assert.match(
      precisionLines([row], now, retired).join("\n"),
      /`unused-dependency` .* \| 0 \| 0 \| 0 \| 0 \| n\/a \|/,
    );
  });

  it("shows each sampled rule, also without a sample or findings", () => {
    const text = precisionLines([], new Map([["complexity", 3]]), corpus).join("\n");
    for (const rule of SAMPLED_RULES) assert.ok(text.includes(`| \`${rule}\` |`), rule);
    assert.match(text, /`complexity` \| - \| - \| 3 \| 0 \| 0 \| 0 \| 0 \| n\/a \| - \|/);
    assert.match(text, /`unused-dependency` \| - \| - \| 0 \|/);
  });

  it("applies the floor to the error rules that the compiler judges", () => {
    const errorsOf = (tp, fp, verified, wrong) =>
      floorErrors({
        ...ledgerOf([], 0),
        dead_code: {
          summary: {
            held_out: {
              dead: { true_positives_direct: tp, reported_definitions: tp + fp },
              unused_file: { verified, reported: verified + wrong },
            },
          },
        },
      }).join("\n");
    assert.equal(errorsOf(8, 2, 0, 0), "");
    assert.equal(errorsOf(0, 0, 0, 0), "");
    assert.match(errorsOf(7, 3, 0, 0), /dead-public \/ dead-private: .*70\.0% is below 80%/);
    assert.match(errorsOf(8, 0, 1, 1), /unused-file: .*50\.0% is below 80%/);
  });
});
