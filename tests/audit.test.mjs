import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { clean, git, project } from "./support.mjs";

const BASE_TEST = [
  "namespace app",
  'test "doubles positive" {',
  "    assert app.double(2) == 4",
  "    assert app.double(3) == 6",
  "}",
  'test "keeps zero" {',
  "    assert app.double(0) == 0",
  "}",
  "",
].join("\n");

const BASE_MAIN = [
  "namespace app",
  "pub fn main() { let _ = double(1) }",
  "pub fn double(n: i64) -> i64 { n * 2 }",
  "",
].join("\n");

const BASE_CI = [
  "name: CI",
  "on: push",
  "jobs:",
  "  check:",
  "    runs-on: ubuntu-24.04",
  "    steps:",
  "      - run: blood check",
  "      - run: blood test",
  "      - run: blood-fallow --ci",
  "",
].join("\n");

function auditRepo(t, config = "{}\n") {
  const made = project(t);
  const { cwd, write } = made;
  write("main.blood", BASE_MAIN);
  write("main_tests.blood", BASE_TEST);
  write(".github/workflows/ci.yml", BASE_CI);
  write("hk.pkl", 'check = "blood check"\n');
  write("blood-fallow.json", config);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");
  return made;
}

test("audit omits weakening fields when gate is off and passes cleanly when armed with no weakening", (t) => {
  const { write, run } = auditRepo(t);
  write("main.blood", `${BASE_MAIN}// comment\n`);

  const off = JSON.parse(run(0, "audit", "--base", "main", "-fjson", "-q"));
  assert.equal(off.weakening, undefined);
  assert.equal(off.gate_outcomes["guardrail-weakening"], undefined);

  const on = JSON.parse(run(0, "audit", "--base", "main", "--fail-on-weakening", "-fjson", "-q"));
  assert.deepEqual(on.weakening, []);
  assert.deepEqual(on.gate_outcomes["guardrail-weakening"], {
    status: "pass",
    enforced: true,
    observed: 0,
    threshold: 0,
    threshold_label: "all",
  });
});

test("suppression-added catches new fallow-ignore comments and config ignore entries, ignoring moved comments", (t) => {
  const { cwd, write, spawned } = auditRepo(t);
  const withExisting = `${BASE_MAIN}// fallow-ignore-next-line dead-private\npriv fn kept() {}\n`;
  write("main.blood", withExisting);
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "existing suppression");

  // Moving an existing suppression down without adding a new one passes.
  write("main.blood", `\n\n${withExisting}`);
  const moved = spawned(0, ["audit", "--base", "HEAD", "--fail-on-weakening", "-fjson", "-q"]);
  assert.deepEqual(JSON.parse(moved.stdout).weakening, []);

  // Adding a new suppression comment fails and prints exact stderr wording.
  write("main.blood", `${withExisting}// fallow-ignore-next-line complexity\npub fn extra() {}\n`);
  const added = spawned(1, [
    "audit",
    "--base",
    "HEAD",
    "--fail-on-weakening=suppression-added",
    "-fjson",
    "-q",
  ]);
  const doc = JSON.parse(added.stdout);
  assert.deepEqual(doc.weakening, [
    {
      kind: "suppression-added",
      file: "main.blood",
      evidence: "fallow-ignore-next-line complexity added",
    },
  ]);
  assert.equal(doc.gate_outcomes["guardrail-weakening"].status, "fail");
  assert.equal(doc.gate_outcomes["guardrail-weakening"].observed, 1);
  assert.equal(doc.gate_outcomes["guardrail-weakening"].threshold_label, "suppression-added");
  assert.match(
    added.stderr,
    /Guardrail-weakening gate failed: the change gives 1 weakening signal \(suppression-added\)\.\n {2}main\.blood: suppression-added: fallow-ignore-next-line complexity added\n/,
  );

  // Adding ignore and mutation.ignore entries in blood-fallow.json also triggers suppression-added.
  write("main.blood", withExisting);
  write(
    "blood-fallow.json",
    JSON.stringify({ ignore: ["gen/**"], mutation: { ignore: ["main.blood"] } }),
  );
  const cfgAdded = spawned(1, [
    "audit",
    "--base",
    "HEAD",
    "--fail-on-weakening=suppression-added",
    "-fjson",
    "-q",
  ]);
  const cfgDoc = JSON.parse(cfgAdded.stdout);
  assert.deepEqual(cfgDoc.weakening, [
    { kind: "suppression-added", file: "blood-fallow.json", evidence: "ignore: + gen/**" },
    {
      kind: "suppression-added",
      file: "blood-fallow.json",
      evidence: "mutation.ignore: + main.blood",
    },
  ]);
});

test("test-weakened catches removed tests, fewer asserts, and @skip, while allowing renames and moves", (t) => {
  const { write, spawned } = auditRepo(t);

  // Renaming a test keeps count and asserts -> passes.
  write("main_tests.blood", BASE_TEST.replace("doubles positive", "doubles positive values"));
  spawned(0, ["audit", "--base", "main", "--fail-on-weakening=test-weakened", "-fjson", "-q"]);

  // Moving a test to another file keeps total count -> passes.
  write(
    "main_tests.blood",
    BASE_TEST.replace('test "keeps zero" {\n    assert app.double(0) == 0\n}\n', ""),
  );
  write(
    "extra_tests.blood",
    'namespace app\ntest "keeps zero" {\n    assert app.double(0) == 0\n}\n',
  );
  spawned(0, ["audit", "--base", "main", "--fail-on-weakening=test-weakened", "-fjson", "-q"]);
});

test("test-weakened positive signals for removed test, dropped assert, and @skip", (t) => {
  const { cwd, write, spawned } = auditRepo(t);

  // Removing a test case fails.
  write(
    "main_tests.blood",
    'namespace app\ntest "doubles positive" {\n    assert app.double(2) == 4\n    assert app.double(3) == 6\n}\n',
  );
  const removed = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=test-weakened",
    "-fjson",
    "-q",
  ]);
  assert.deepEqual(JSON.parse(removed.stdout).weakening, [
    { kind: "test-weakened", file: "main_tests.blood", evidence: "test cases: 2 -> 1" },
  ]);

  // Reducing assertions in a same-named test fails.
  write("main_tests.blood", BASE_TEST.replace("    assert app.double(3) == 6\n", ""));
  const dropped = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=test-weakened",
    "-fjson",
    "-q",
  ]);
  assert.deepEqual(JSON.parse(dropped.stdout).weakening, [
    {
      kind: "test-weakened",
      file: "main_tests.blood",
      evidence: 'assertions in "doubles positive": 2 -> 1',
    },
  ]);

  // Adding @skip on a test fails with exactly 1 signal (not double-counted as removed case).
  write(
    "main_tests.blood",
    BASE_TEST.replace('test "keeps zero"', '@skip("wip")\ntest "keeps zero"'),
  );
  const skipped = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=test-weakened",
    "-fjson",
    "-q",
  ]);
  const skipSignals = JSON.parse(skipped.stdout).weakening;
  assert.deepEqual(skipSignals, [
    { kind: "test-weakened", file: "main_tests.blood", evidence: '@skip added on "keeps zero"' },
  ]);
  assert.ok(cwd.length > 0);
});

test("review regressions: out-of-scope renames, external --config, binary in ci/, unrelated parse error, and GitHub Action step", (t) => {
  // B1: Renaming a test file or workflow out of scope still triggers weakening.
  const r1 = auditRepo(t);
  git(r1.cwd, "mv", "main_tests.blood", "main_tests.blood.off");
  git(r1.cwd, "mv", ".github/workflows/ci.yml", ".github/workflows/ci.yml.off");
  const renamedOff = JSON.parse(
    r1.spawned(1, ["audit", "--base", "main", "--fail-on-weakening", "-fjson", "-q"]).stdout,
  );
  assert.ok(renamedOff.weakening.some((s) => s.kind === "test-weakened"));
  assert.ok(renamedOff.weakening.some((s) => s.kind === "security-check-removed"));

  // B2: --config outside --root inside the Git repo compares base vs head config.
  const r2 = project(t);
  r2.write("sub/package.blood", 'Package { name: "app", entry: "app.main" }\n');
  r2.write("sub/main.blood", BASE_MAIN);
  r2.write("strict.json", JSON.stringify({ health: { maxCyclomatic: 10 } }));
  git(r2.cwd, "init", "-q", "-b", "main");
  git(r2.cwd, "add", ".");
  git(r2.cwd, "commit", "-q", "-m", "base");
  r2.write("strict.json", JSON.stringify({ health: { maxCyclomatic: 99 } }));
  const extCfg = JSON.parse(
    r2.spawned(1, [
      "audit",
      "--root",
      "sub",
      "--config",
      "strict.json",
      "--base",
      "main",
      "--fail-on-weakening=threshold-lowered",
      "-fjson",
      "-q",
    ]).stdout,
  );
  assert.deepEqual(extCfg.weakening, [
    {
      kind: "threshold-lowered",
      file: "strict.json",
      evidence: "health.maxCyclomatic: 10 -> 99",
    },
  ]);

  // B3 & B4: Unchanged binary in ci/ and unrelated parse error do not fail a docs-only diff.
  const r3 = auditRepo(t);
  r3.write("ci/logo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe]));
  r3.write("bad.blood", "namespace app\npub fn broken( {\n");
  git(r3.cwd, "add", ".");
  git(r3.cwd, "commit", "-q", "-m", "preexisting binary and parse error");
  r3.write("README.md", "docs update\n");
  const docsOnly = JSON.parse(
    r3.spawned(0, ["audit", "--base", "HEAD", "--fail-on-weakening", "-fjson", "-q"]).stdout,
  );
  assert.equal(docsOnly.gate_outcomes["guardrail-weakening"].status, "pass");
  assert.deepEqual(docsOnly.weakening, []);

  // B5 & N3: Removing official GitHub Action step fails; replacing blood test with echo # blood test fails.
  const r4 = auditRepo(t);
  const actionCi = [
    "name: CI",
    "on: push",
    "jobs:",
    "  check:",
    "    runs-on: ubuntu-24.04",
    "    steps:",
    "      - uses: fallow-rs/blood-fallow@v1",
    "      - run: blood test",
    "",
  ].join("\n");
  r4.write(".github/workflows/ci.yml", actionCi);
  git(r4.cwd, "add", ".");
  git(r4.cwd, "commit", "-q", "-m", "with action");
  r4.write(
    ".github/workflows/ci.yml",
    actionCi
      .replace("      - uses: fallow-rs/blood-fallow@v1\n", "")
      .replace("      - run: blood test\n", "      - run: echo skip # blood test\n"),
  );
  const actionRemoved = JSON.parse(
    r4.spawned(1, [
      "audit",
      "--base",
      "HEAD",
      "--fail-on-weakening=security-check-removed",
      "-fjson",
      "-q",
    ]).stdout,
  );
  assert.deepEqual(
    actionRemoved.weakening.map((s) => s.evidence),
    ["blood test step removed", "blood-fallow step removed"],
  );
});

test("threshold-lowered catches relaxed config limits and rule severities and ignores stricter settings", (t) => {
  const { write, spawned } = auditRepo(
    t,
    JSON.stringify({
      health: { maxCyclomatic: 15 },
      duplication: { minTokens: 40 },
      mutation: { minScore: 80, minCoverage: 75 },
      rules: { complexity: "error" },
    }),
  );

  // Making limits stricter passes.
  write(
    "blood-fallow.json",
    JSON.stringify({
      health: { maxCyclomatic: 10 },
      duplication: { minTokens: 30 },
      mutation: { minScore: 85, minCoverage: 80 },
      rules: { complexity: "error", "large-function": "error" },
    }),
  );
  spawned(0, ["audit", "--base", "main", "--fail-on-weakening=threshold-lowered", "-fjson", "-q"]);

  // Relaxing limits and lowering severities fails.
  write(
    "blood-fallow.json",
    JSON.stringify({
      health: { maxCyclomatic: 25 },
      duplication: { minTokens: 60 },
      mutation: { minScore: 70, minCoverage: 75 },
      rules: { complexity: "warn" },
    }),
  );
  const relaxed = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=threshold-lowered",
    "-fjson",
    "-q",
  ]);
  const signals = JSON.parse(relaxed.stdout).weakening;
  assert.deepEqual(
    signals.map((s) => s.evidence),
    [
      "complexity: error -> warn",
      "duplication.minTokens: 40 -> 60",
      "health.maxCyclomatic: 15 -> 25",
      "mutation.minScore: 80 -> 70",
    ],
  );
});

test("security-check-removed catches removed CI checks and renamed workflows, ignoring moves and non-check lines", (t) => {
  const { cwd, write, spawned } = auditRepo(t);

  // Moving blood test to ci/build-release.sh keeps total count -> passes.
  write(".github/workflows/ci.yml", BASE_CI.replace("      - run: blood test\n", ""));
  write("ci/build-release.sh", "nice blood test\n");
  spawned(0, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=security-check-removed",
    "-fjson",
    "-q",
  ]);

  // Removing blood test altogether fails.
  rmSync(join(cwd, "ci/build-release.sh"));
  const removed = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=security-check-removed",
    "-fjson",
    "-q",
  ]);
  assert.deepEqual(JSON.parse(removed.stdout).weakening, [
    {
      kind: "security-check-removed",
      file: ".github/workflows/ci.yml",
      evidence: "blood test step removed",
    },
  ]);

  // Renaming the workflow while dropping blood-fallow fails.
  write(".github/workflows/ci.yml", BASE_CI);
  git(cwd, "mv", ".github/workflows/ci.yml", ".github/workflows/check.yml");
  write(".github/workflows/check.yml", BASE_CI.replace("      - run: blood-fallow --ci\n", ""));
  const renamed = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=security-check-removed",
    "-fjson",
    "-q",
  ]);
  assert.deepEqual(JSON.parse(renamed.stdout).weakening, [
    {
      kind: "security-check-removed",
      file: ".github/workflows/check.yml",
      evidence: "blood-fallow step removed",
    },
  ]);
});

test("config audit.failOnWeakening, --no-fail-on-weakening, kind precedence, --report-only, and replay", (t) => {
  const { cwd, write, spawned } = auditRepo(
    t,
    JSON.stringify({ audit: { failOnWeakening: ["test-weakened"] } }),
  );
  write("main_tests.blood", BASE_TEST.replace("    assert app.double(3) == 6\n", ""));

  // Config arms test-weakened automatically.
  const fromConfig = spawned(1, ["audit", "--base", "main", "-fjson", "-q"]);
  const cfgDoc = JSON.parse(fromConfig.stdout);
  assert.equal(cfgDoc.gate_outcomes["guardrail-weakening"].status, "fail");
  assert.equal(cfgDoc.gate_outcomes["guardrail-weakening"].threshold_label, "test-weakened");

  // --no-fail-on-weakening overrides config.
  const disabled = spawned(0, [
    "audit",
    "--base",
    "main",
    "--no-fail-on-weakening",
    "-fjson",
    "-q",
  ]);
  const disDoc = JSON.parse(disabled.stdout);
  assert.equal(disDoc.weakening, undefined);
  assert.equal(disDoc.gate_outcomes["guardrail-weakening"], undefined);

  // CLI --fail-on-weakening=threshold-lowered overrides config list.
  const narrowed = spawned(0, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=threshold-lowered",
    "-fjson",
    "-q",
  ]);
  assert.equal(JSON.parse(narrowed.stdout).gate_outcomes["guardrail-weakening"].status, "pass");

  // Bare --fail-on-weakening after a list arms all; declaration order applies for subsets.
  const ordered = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=security-check-removed,test-weakened",
    "-fjson",
    "-q",
  ]);
  assert.equal(
    JSON.parse(ordered.stdout).gate_outcomes["guardrail-weakening"].threshold_label,
    "test-weakened,security-check-removed",
  );
  const bareAll = spawned(1, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=suppression-added",
    "--fail-on-weakening",
    "-fjson",
    "-q",
  ]);
  assert.equal(
    JSON.parse(bareAll.stdout).gate_outcomes["guardrail-weakening"].threshold_label,
    "all",
  );

  // --report-only keeps weakening and gate entry, exits 0, and replays cleanly.
  const reportFile = join(cwd, "audit-report.json");
  const ro = spawned(0, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening",
    "--report-only",
    "-fjson",
    "-q",
    "--json-file",
    reportFile,
  ]);
  const roDoc = JSON.parse(ro.stdout);
  assert.equal(roDoc.exit_code, 0);
  assert.equal(roDoc.gate_outcomes["guardrail-weakening"].status, "fail");
  assert.equal(roDoc.gate_outcomes["guardrail-weakening"].enforced, false);
  assert.equal(roDoc.weakening.length, 1);
  spawned(0, ["report", "--from", reportFile, "-fjson", "-q"]);
});

test("guardrail-weakening is skipped when base commit has no project", (t) => {
  const { cwd, write, spawned } = project(t);
  write("main.blood", clean);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "empty base");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "add project");

  const res = spawned(0, ["audit", "--base", "main~1", "--fail-on-weakening", "-fjson", "-q"]);
  const doc = JSON.parse(res.stdout);
  assert.deepEqual(doc.weakening, []);
  assert.deepEqual(doc.gate_outcomes["guardrail-weakening"], {
    status: "skipped",
    enforced: true,
    observed: 0,
    threshold: 0,
    threshold_label: "all",
  });
});

test("invalid weakening flags and config values exit 2 with helpful messages", (t) => {
  const { write, spawned } = auditRepo(t);

  const badKind = spawned(2, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening=policy-relaxed",
    "-fjson",
    "-q",
  ]);
  const badMsg = JSON.parse(badKind.stdout).message;
  assert.match(badMsg, /policy-relaxed/);
  for (const kind of [
    "suppression-added",
    "test-weakened",
    "threshold-lowered",
    "security-check-removed",
  ]) {
    assert.ok(badMsg.includes(kind), `expected ${kind} in: ${badMsg}`);
  }

  spawned(2, ["audit", "--base", "main", "--fail-on-weakening=", "-fjson", "-q"]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--fail-on-weakening",
    "--no-fail-on-weakening",
    "-fjson",
    "-q",
  ]);
  spawned(2, ["dead-code", "--fail-on-weakening", "-fjson", "-q"]);
  spawned(2, ["--fail-on-weakening", "-fjson", "-q"]);

  write("blood-fallow.json", JSON.stringify({ audit: { unknownKey: true } }));
  spawned(2, ["audit", "--base", "main", "-fjson", "-q"]);

  write("blood-fallow.json", JSON.stringify({ audit: { failOnWeakening: ["policy-relaxed"] } }));
  spawned(2, ["audit", "--base", "main", "-fjson", "-q"]);
});
