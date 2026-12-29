import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRow,
  heldOutCounts,
  precisionErrors,
  precisionLines,
  seededSample,
} from "./precision.mjs";

const finding = (n) => ({
  project: "alpha",
  id: `f${n}`,
  location: { path: "src/a.blood", line: n },
});
const many = (n) => Array.from({ length: n }, (_, i) => finding(i));
const corpus = { alpha: { role: "held_out" } };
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
    assert.deepEqual(precisionErrors([rowOf("code-duplication")], corpus), []);
    assert.match(precisionErrors([rowOf("unused-dependency")], corpus).join(), /below 80%/);
    assert.match(precisionErrors([rowOf("code-duplication")], {}).join(), /not in corpus/);
    const now = heldOutCounts(
      [
        { project: "alpha", rules: { "code-duplication": 7 } },
        { project: "beta", rules: { "code-duplication": 9 } },
      ],
      { ...corpus, beta: { role: "tuning" } },
    );
    const text = precisionLines([rowOf("code-duplication")], now).join("\n");
    assert.match(text, /\| 30 \| 7 \| 30 \| 20 \| 10 \| 0 \| 66\.7%/);
    assert.match(text, /import list \(10\)/);
    assert.deepEqual(precisionLines([]), []);
  });
});
