import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SCHEMA_VERSION,
  aggregateDeadCode,
  clopperPearson,
  compareOracle,
  countByRule,
  extraEntries,
  extractSymbol,
  findingDifferences,
  ledgerErrors,
  ledgerTransitionErrors,
  memorySample,
  mergeOracleRoots,
  performanceErrors,
  rateSummary,
  renderSummary,
  retireProject,
} from "./core.mjs";

describe("extractSymbol", () => {
  it("extracts backtick-quoted definition path", () => {
    assert.equal(extractSymbol("nothing uses function `app.foo`"), "app.foo");
    assert.equal(
      extractSymbol("no code outside tests uses const `diff.BDIFF_INDEX`"),
      "diff.BDIFF_INDEX",
    );
    assert.equal(extractSymbol("nothing uses this file"), null);
  });
});

describe("oracle entry points", () => {
  const fn = (name, file, priv = false) => ({
    name,
    file,
    kind: "fn",
    binding: priv ? `~priv:${file}:${name}` : name,
  });
  const names = (items) => items.map((item) => item.name);

  it("finds each public main and separates the ones in test files", () => {
    const dead = [
      fn("app.tool.main", "src/tool.blood"),
      fn("app.trees.main", "tests/trees/main.blood"),
      fn("app.hidden.main", "src/hidden.blood", true),
      fn("app.domain", "src/domain.blood"),
      { ...fn("app.x.main", "src/x.blood"), kind: "const" },
    ];
    assert.deepEqual(extraEntries({ dead }), {
      production: ["app.tool.main"],
      test: ["app.trees.main"],
    });
  });

  it("keeps a definition dead only when no run reaches it", () => {
    const main = fn("app.tool.main", "src/tool.blood");
    const used = fn("app.used", "src/a.blood");
    const unused = fn("app.unused", "src/a.blood");
    const tested = fn("app.tested", "src/a.blood");
    const testMain = fn("app.trees.main", "tests/trees/main.blood");
    const helper = fn("app.helper", "src/a.blood");
    const appOnly = fn("app.main", "src/main.blood");
    const base = { dead: [main, used, unused, testMain, helper], test_only: [tested] };
    const production = { dead: [unused, testMain, helper, appOnly], test_only: [] };
    const test = { dead: [main, used, unused, appOnly], test_only: [tested] };
    const merged = mergeOracleRoots(base, production, test);
    assert.deepEqual(names(merged.dead), ["app.unused"]);
    assert.deepEqual(names(merged.test_only), ["app.helper"]);
    assert.deepEqual(mergeOracleRoots(base, null, null), base);
  });

  it("does not mix private definitions with the same name", () => {
    const one = fn("app.step", "src/a.blood", true);
    const two = fn("app.step", "src/b.blood", true);
    const merged = mergeOracleRoots(
      { dead: [one, two], test_only: [] },
      { dead: [two], test_only: [] },
      null,
    );
    assert.deepEqual(merged.dead, [two]);
  });
});

describe("clopperPearson and rateSummary", () => {
  it("returns null for zero trials", () => {
    assert.equal(clopperPearson(0, 0), null);
    assert.equal(rateSummary(0, 0), null);
  });

  it("handles 100% and 0% edge cases with exact bounds", () => {
    const all = clopperPearson(100, 100, 0.05);
    assert.equal(all.high, 1);
    assert.ok(all.low > 0.96 && all.low < 0.97, `expected ~0.9638, got ${all.low}`);

    const none = clopperPearson(0, 100, 0.05);
    assert.equal(none.low, 0);
    assert.ok(none.high > 0.03 && none.high < 0.04, `expected ~0.0362, got ${none.high}`);
  });

  it("computes symmetric interval for 50/100", () => {
    const mid = rateSummary(50, 100);
    assert.equal(mid.estimate, 50);
    assert.ok(mid.low >= 39.5 && mid.low <= 40.5);
    assert.ok(mid.high >= 59.5 && mid.high <= 60.5);
  });

  it("stays accurate for large n without float64 underflow", () => {
    // 401/401: exact lower bound is 0.025^(1/401) ~= 0.99084 -> 99.1%
    const perfect = rateSummary(401, 401);
    assert.equal(perfect.estimate, 100);
    assert.equal(perfect.low, 99.1);
    assert.equal(perfect.high, 100);

    // 401/527 ~= 76.1%: 95% CI is ~72.2% to 79.7%
    const recall = rateSummary(401, 527);
    assert.equal(recall.estimate, 76.1);
    assert.ok(recall.low >= 72.0 && recall.low <= 72.5, `unexpected low ${recall.low}`);
    assert.ok(recall.high >= 79.5 && recall.high <= 80.0, `unexpected high ${recall.high}`);

    // 371/380 ~= 97.6%: 95% CI is ~95.5% to 98.9%
    const testOnly = rateSummary(371, 380);
    assert.equal(testOnly.estimate, 97.6);
    assert.ok(testOnly.low >= 95.3 && testOnly.low <= 95.8, `unexpected low ${testOnly.low}`);
    assert.ok(testOnly.high >= 98.7 && testOnly.high <= 99.1, `unexpected high ${testOnly.high}`);
  });
});

describe("compareOracle", () => {
  it("matches dead definitions by (file, name), credits unused-file, and flags false positives", () => {
    const compiler = {
      dead: [
        { name: "app.a", binding: "app.a", kind: "fn", file: "src/a.blood", line: 10 },
        {
          name: "app.b",
          binding: "~priv:src/b.blood:app.b",
          kind: "fn",
          file: "src/b.blood",
          line: 5,
        },
        { name: "app.c", binding: "app.c", kind: "const", file: "src/dead_only.blood", line: 2 },
        { name: "app.missed", binding: "app.missed", kind: "fn", file: "src/a.blood", line: 20 },
      ],
      test_only: [
        { name: "app.helper", binding: "app.helper", kind: "fn", file: "src/h.blood", line: 4 },
        {
          name: "app.t_only_file_fn",
          binding: "app.t_only_file_fn",
          kind: "fn",
          file: "src/tfile.blood",
          line: 3,
        },
      ],
    };
    const fallow = {
      findings: [
        {
          rule: "dead-public",
          message: "nothing uses function `app.a`",
          location: { path: "src/a.blood", line: 10 },
        },
        // Same name in wrong file is a false positive, not a match for src/b.blood.
        {
          rule: "dead-private",
          message: "nothing uses function `app.b`",
          location: { path: "src/other.blood", line: 5 },
        },
        // Live item falsely reported as dead.
        {
          rule: "dead-public",
          message: "nothing uses function `app.live`",
          location: { path: "src/a.blood", line: 30 },
        },
        // Actually test-only item falsely reported as dead.
        {
          rule: "dead-public",
          message: "nothing uses function `app.helper`",
          location: { path: "src/h.blood", line: 4 },
        },
        // Verified unused file (has 1 compiler dead, 0 test-only).
        {
          rule: "unused-file",
          message: "nothing uses this file",
          location: { path: "src/dead_only.blood", line: 1 },
        },
        // False-positive unused file (compiler says test_only, 0 dead).
        {
          rule: "unused-file",
          message: "nothing uses this file",
          location: { path: "src/tfile.blood", line: 1 },
        },
        // True positive test-only.
        {
          rule: "test-only",
          message: "no code outside tests uses function `app.helper`",
          location: { path: "src/h.blood", line: 4 },
        },
        // False positive test-only (actually dead).
        {
          rule: "test-only",
          message: "no code outside tests uses function `app.missed`",
          location: { path: "src/a.blood", line: 20 },
        },
      ],
    };

    const result = compareOracle(compiler, fallow);
    assert.equal(result.parse_errors, 0);
    assert.equal(result.dead.compiler, 4);
    assert.equal(result.dead.reported_definitions, 4);
    assert.equal(result.dead.true_positives_direct, 1);
    assert.equal(result.dead.covered_by_unused_file, 1);
    assert.equal(result.dead.false_positives, 3);
    assert.equal(result.dead.false_negatives, 2); // app.b in src/b.blood + app.missed
    assert.deepEqual(result.dead.missed_by_kind, { fn: 2 });
    assert.equal(
      result.dead.false_positive_items.find((x) => x.name === "app.helper")?.reason,
      "actually_test_only",
    );

    assert.equal(result.unused_file.reported, 2);
    assert.equal(result.unused_file.verified, 1);
    assert.equal(result.unused_file.false_positives, 1);

    assert.equal(result.test_only.compiler, 2);
    assert.equal(result.test_only.reported, 2);
    assert.equal(result.test_only.true_positives, 1);
    assert.equal(result.test_only.false_positives, 1);
    assert.equal(result.test_only.false_negatives, 1);
    assert.equal(result.test_only.false_positive_items[0].reason, "actually_dead");
  });

  it("denies recall credit to false-positive unused-file, checks visibility, and counts unparseable messages", () => {
    const compiler = {
      dead: [
        {
          name: "app.priv_fn",
          binding: "~priv:src/a.blood:app.priv_fn",
          kind: "fn",
          file: "src/a.blood",
          line: 2,
        },
        {
          name: "app.in_mixed",
          binding: "app.in_mixed",
          kind: "fn",
          file: "src/mixed.blood",
          line: 1,
        },
      ],
      test_only: [
        {
          name: "app.t_in_mixed",
          binding: "app.t_in_mixed",
          kind: "fn",
          file: "src/mixed.blood",
          line: 5,
        },
      ],
    };
    const fallow = {
      findings: [
        // Wrong visibility: compiler binding is ~priv, reported as dead-public.
        {
          rule: "dead-public",
          message: "nothing uses function `app.priv_fn`",
          location: { path: "src/a.blood", line: 2 },
        },
        // Unparseable message without backticks must still count in reported_definitions & false_positives.
        {
          rule: "dead-private",
          message: "malformed message without symbol",
          location: { path: "src/a.blood", line: 9 },
        },
        // False-positive unused-file (contains a compiler test_only item): must NOT get recall credit for app.in_mixed.
        {
          rule: "unused-file",
          message: "nothing uses this file",
          location: { path: "src/mixed.blood", line: 1 },
        },
      ],
    };
    const r = compareOracle(compiler, fallow);
    assert.equal(r.dead.reported_definitions, 2);
    assert.equal(r.dead.true_positives_direct, 0);
    assert.equal(r.dead.covered_by_unused_file, 0);
    assert.equal(r.dead.false_positives, 2);
    assert.equal(r.dead.false_negatives, 2);
    assert.equal(
      r.dead.false_positive_items.find((x) => x.name === "app.priv_fn")?.reason,
      "wrong_visibility",
    );
    assert.equal(
      r.dead.false_positive_items.find((x) => x.reason === "unparseable_message")?.line,
      9,
    );
    assert.equal(r.unused_file.verified, 0);
    assert.equal(r.unused_file.false_positives, 1);
  });
});

describe("type-aware section", () => {
  const corpus = {
    demo: {
      repo: "org/demo",
      commit: "1".repeat(40),
      kind: "app",
      role: "held_out",
      oracle: true,
      tuned_by: [],
    },
  };
  const compiler = {
    dead: [
      { name: "app.Sock.close", binding: "app.Sock.close", kind: "fn", file: "a.blood", line: 5 },
    ],
    test_only: [],
  };
  const found = {
    findings: [
      {
        rule: "dead-public",
        message: "nothing uses function `app.Sock.close`",
        location: { path: "a.blood", line: 5 },
      },
    ],
  };
  const section = (report) => {
    const projects = [
      {
        project: "demo",
        commit: "1".repeat(40),
        role: "held_out",
        mode: "default",
        files: 1,
        lines: 9,
        ...compareOracle(compiler, report),
      },
    ];
    return {
      summary: {
        held_out: aggregateDeadCode(projects, corpus, "held_out"),
        tuning: aggregateDeadCode(projects, corpus, "tuning"),
      },
      projects,
    };
  };
  const tool = {
    commit: "3".repeat(40),
    blood_version: "blood 0.0.26",
    platform: "linux-x64",
    measured_on: "2026-12-29",
  };
  const build = () => ({
    schema_version: SCHEMA_VERSION,
    tool: { name: "blood-fallow", version: "0.1.0", ...tool },
    binary_size: { platform: "linux-x64", release_bytes: 1 },
    corpus,
    dead_code: section({ findings: [] }),
    dead_code_type_aware: { tool, ...section(found) },
    rules_inventory: [],
    performance: [],
  });

  it("validates and renders the section, and accepts a ledger without it", () => {
    const ledger = build();
    assert.deepEqual(ledgerErrors(ledger), []);
    const text = renderSummary(ledger);
    assert.ok(text.includes("## Dead code with `--type-aware`"));
    assert.ok(
      text.includes("| 1 | 1 | 1 | 0 | 0 | 100.0% (2.5 to 100.0) | 100.0% (2.5 to 100.0) |"),
    );
    const { dead_code_type_aware: _, ...older } = ledger;
    assert.deepEqual(ledgerErrors(older), []);
    assert.ok(!renderSummary(older).includes("--type-aware"));
  });

  it("rejects a stale summary, a missing row and a missing origin", () => {
    const stale = build();
    stale.dead_code_type_aware.summary.held_out.dead.compiler = 9;
    assert.ok(
      ledgerErrors(stale).some((e) => e.startsWith("dead_code_type_aware.summary.held_out")),
    );
    const missing = build();
    missing.dead_code_type_aware.projects = [];
    assert.ok(
      ledgerErrors(missing).some((e) =>
        e.includes("dead_code_type_aware: oracle corpus project demo"),
      ),
    );
    const unknown = build();
    delete unknown.dead_code_type_aware.tool;
    assert.ok(ledgerErrors(unknown).some((e) => e.includes("dead_code_type_aware.tool.commit")));
    const blank = build();
    blank.dead_code_type_aware.tool = { ...tool, commit: " " };
    assert.ok(ledgerErrors(blank).some((e) => e.includes("dead_code_type_aware.tool.commit")));
    for (const mode of [undefined, "internal"]) {
      const wrong = build();
      wrong.dead_code_type_aware.projects[0].mode = mode;
      assert.ok(ledgerErrors(wrong).some((e) => e.includes("mode must be default")));
    }
    const hollow = build();
    delete hollow.dead_code_type_aware.projects[0].dead;
    assert.ok(ledgerErrors(hollow).some((e) => e.includes("missing dead counts")));
  });

  it("moves its rows when a project retires", () => {
    const result = retireProject(build(), "demo", {
      ref: "https://github.com/org/demo/pull/1",
      date: "2026-12-29",
    });
    assert.equal(result.ok, true);
    assert.equal(result.ledger.dead_code_type_aware.projects[0].role, "tuning");
    assert.deepEqual(ledgerErrors(result.ledger), []);
  });
});

describe("ledger validation, retirement, and transitions", () => {
  const makeLedger = () => {
    const corpus = {
      alpha: {
        repo: "org/alpha",
        commit: "a".repeat(40),
        kind: "app",
        role: "held_out",
        oracle: true,
        tuned_by: [],
      },
      beta: {
        repo: "org/beta",
        commit: "b".repeat(40),
        kind: "lib",
        internal_for_oracle: true,
        role: "tuning",
        oracle: true,
        tuned_by: [{ ref: "commit:b9244ba", date: "2026-12-29" }],
      },
    };
    const deadProjects = [
      {
        project: "alpha",
        commit: "a".repeat(40),
        role: "held_out",
        mode: "default",
        files: 10,
        lines: 500,
        ...compareOracle(
          { dead: [{ name: "a.x", file: "src/a.blood", kind: "fn", line: 1 }], test_only: [] },
          {
            findings: [
              {
                rule: "dead-public",
                message: "nothing uses function `a.x`",
                location: { path: "src/a.blood", line: 1 },
              },
            ],
          },
        ),
      },
      {
        project: "beta",
        commit: "b".repeat(40),
        role: "tuning",
        mode: "internal",
        files: 5,
        lines: 200,
        ...compareOracle({ dead: [], test_only: [] }, { findings: [] }),
      },
    ];
    return {
      schema_version: SCHEMA_VERSION,
      tool: {
        name: "blood-fallow",
        version: "0.1.0",
        commit: "c".repeat(40),
        blood_version: "blood 0.0.26",
        platform: "darwin-arm64",
        measured_on: "2026-12-29",
      },
      binary_size: { platform: "darwin-arm64", release_bytes: 969577 },
      corpus,
      dead_code: {
        summary: {
          held_out: aggregateDeadCode(deadProjects, corpus, "held_out"),
          tuning: aggregateDeadCode(deadProjects, corpus, "tuning"),
        },
        projects: deadProjects,
      },
      rules_inventory: [
        {
          project: "alpha",
          role: "held_out",
          files: 10,
          lines: 500,
          health_score: "98.0",
          health_grade: "A",
          rules: countByRule({ findings: [{ rule: "dead-public" }] }),
        },
      ],
      performance: [
        {
          project: "alpha",
          role: "held_out",
          files: 10,
          lines: 500,
          runs: 3,
          wall_ms_median: 12,
          wall_ms_min: 10,
          wall_ms_max: 15,
          peak_rss_bytes: 8 * 1024 * 1024,
        },
      ],
    };
  };

  it("validates a well-formed ledger and renders deterministic summary", () => {
    const ledger = makeLedger();
    assert.deepEqual(ledgerErrors(ledger), []);
    const md = renderSummary(ledger);
    assert.ok(md.includes("# blood-fallow quality ledger"));
    assert.ok(
      md.includes("| `held_out` | 1 | `dead-public` / `dead-private` | 1 | 1 | 1 | 0 | 0 | 100.0%"),
    );
  });

  it("rejects incomplete or inconsistent performance samples", () => {
    for (const change of [
      { runs: 0 },
      { wall_ms_median: 16 },
      { wall_ms_min: -1 },
      { peak_rss_bytes: null },
    ]) {
      const ledger = makeLedger();
      Object.assign(ledger.performance[0], change);
      assert.ok(ledgerErrors(ledger).some((error) => error.includes("performance alpha")));
    }
  });

  it("retires a held_out project one-way and rejects reversing it", () => {
    const before = makeLedger();
    const res = retireProject(before, "alpha", {
      ref: "https://github.com/fallow-rs/blood-fallow/pull/1",
      date: "2026-12-29",
    });
    assert.equal(res.ok, true);
    assert.equal(res.ledger.corpus.alpha.role, "tuning");
    assert.deepEqual(ledgerErrors(res.ledger), []);
    assert.deepEqual(ledgerTransitionErrors(before, res.ledger), []);

    // Reversing back to before must fail transition validation.
    const reversed = ledgerTransitionErrors(res.ledger, before);
    assert.ok(reversed.length > 0);
    assert.ok(reversed[0].includes("cannot return to held_out"));
  });

  it("rejects malformed corpus entries, stale summaries, and history drops", () => {
    const base = makeLedger();
    const bad = structuredClone(base);
    bad.corpus.alpha.tuned_by = [{ ref: "commit:1234567", date: "2026-12-29" }];
    bad.corpus.beta.tuned_by = [];
    bad.dead_code.projects[0].dead.false_positives = 99;
    const errs = ledgerErrors(bad);
    assert.ok(errs.some((e) => e.includes("held_out project cannot have tuned_by")));
    assert.ok(errs.some((e) => e.includes("tuning project needs at least one tuned_by")));
    assert.ok(errs.some((e) => e.includes("true_positives_direct + false_positives")));
    assert.ok(errs.some((e) => e.includes("dead_code.summary.held_out")));

    // Dropping a tuning project or aliasing its repo as held_out must fail.
    const aliased = structuredClone(base);
    delete aliased.corpus.beta;
    aliased.corpus.beta_renamed = {
      repo: "ORG/BETA",
      commit: "b".repeat(40),
      kind: "lib",
      role: "held_out",
      oracle: true,
      tuned_by: [],
    };
    const tErrs = ledgerTransitionErrors(base, aliased);
    assert.ok(tErrs.some((e) => e.includes("was tuning as beta and cannot return to held_out")));

    // Dropping a tuned_by history entry must fail.
    const droppedHistory = structuredClone(base);
    droppedHistory.corpus.beta.tuned_by = [{ ref: "commit:abcdef1", date: "2026-12-30" }];
    const hErrs = ledgerTransitionErrors(base, droppedHistory);
    assert.ok(hErrs.some((e) => e.includes("tuning history entry")));

    // Swapping repo names between held_out and tuning keys must fail transition validation.
    const swapped = structuredClone(base);
    swapped.corpus.alpha.repo = base.corpus.beta.repo;
    swapped.corpus.beta.repo = base.corpus.alpha.repo;
    const swapErrs = ledgerTransitionErrors(base, swapped);
    assert.ok(
      swapErrs.some((e) => e.includes("org/beta") && e.includes("cannot return to held_out")),
    );

    // Disabling oracle while leaving stale dead_code rows must fail validation.
    const staleOracle = structuredClone(base);
    staleOracle.corpus.alpha.oracle = false;
    assert.ok(ledgerErrors(staleOracle).some((e) => e.includes("oracle=false")));

    // Retiring updates rules_inventory and performance roles in lockstep.
    const retired = retireProject(base, "alpha", {
      ref: "https://github.com/fallow-rs/blood-fallow/pull/2",
      date: "2026-12-29",
    });
    assert.equal(retired.ok, true);
    assert.equal(retired.ledger.rules_inventory[0].role, "tuning");
    assert.equal(retired.ledger.performance[0].role, "tuning");
    assert.deepEqual(ledgerErrors(retired.ledger), []);
  });
});

describe("large workspace performance", () => {
  const sample = {
    runs: 5,
    wall_ms_min: 3100,
    wall_ms_median: 4100,
    wall_ms_max: 5300,
    peak_rss_bytes: 420 * 1024 ** 2,
  };

  it("checks the median and the highest memory use, including the macOS footprint", () => {
    assert.deepEqual(performanceErrors(sample), []);
    const errors = performanceErrors({
      ...sample,
      wall_ms_median: 5000,
      peak_rss_bytes: 512 * 1024 ** 2,
      peak_footprint_bytes: 600 * 1024 ** 2,
    });
    assert.ok(errors.some((e) => e.includes("median")));
    assert.ok(errors.some((e) => e.includes("RSS")));
    assert.ok(errors.some((e) => e.includes("footprint")));
    assert.ok(performanceErrors({ ...sample, peak_rss_bytes: null }).length > 0);
  });

  it("reads KiB on Linux and bytes on macOS and rejects absent measurements", () => {
    assert.deepEqual(memorySample("Maximum resident set size (kbytes): 12345", "linux"), {
      rss: 12345 * 1024,
    });
    assert.deepEqual(
      memorySample("  12345 maximum resident set size\n  54321 peak memory footprint", "darwin"),
      {
        rss: 12345,
        footprint: 54321,
      },
    );
    assert.equal(memorySample("12345 maximum resident set size", "darwin"), null);
    assert.equal(memorySample("bad sample", "linux"), null);
    assert.equal(memorySample("Maximum resident set size (kbytes): 0", "linux"), null);
  });
});

describe("findingDifferences", () => {
  const ledger = (rules, dead) => ({
    dead_code: { projects: [{ project: "alpha", dead }] },
    rules_inventory: [{ project: "alpha", rules }],
  });

  it("names the project and the field that changed", () => {
    const before = ledger({ complexity: 1 }, 2);
    assert.deepEqual(findingDifferences(before, ledger({ complexity: 1 }, 2)), []);
    assert.deepEqual(findingDifferences(before, ledger({ complexity: 3 }, 0)), [
      "alpha, dead code: dead 2 -> 0",
      'alpha, findings: rules {"complexity":1} -> {"complexity":3}',
    ]);
    const typed = (dead) => ({
      ...before,
      dead_code_type_aware: { projects: [{ project: "alpha", dead }] },
    });
    assert.deepEqual(findingDifferences(typed(2), typed(1)), [
      "alpha, dead code with --type-aware: dead 2 -> 1",
    ]);
  });
});
