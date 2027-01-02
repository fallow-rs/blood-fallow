import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { assertValidSchema, extractOutputSchema } from "../scripts/lib/json-schema-lite.mjs";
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

test("audit --brief exits 0 on a failing diff, stays deterministic, and omits TS-only fields", (t) => {
  const { write, spawned } = auditRepo(t);
  write("main.blood", `${BASE_MAIN}pub fn dead_added() -> i64 { 42 }\n`);

  // Plain audit fails on the introduced dead-public error.
  spawned(1, ["audit", "--base", "main", "-fjson", "-q"]);

  // audit --brief reports verdict fail with the finding, but exits 0.
  const first = spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]);
  const second = spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]);
  assert.equal(first.stdout, second.stdout);

  const doc = JSON.parse(first.stdout);
  const schema = extractOutputSchema(JSON.parse(spawned(0, ["schema"]).stdout));
  assertValidSchema(schema, doc, "audit-brief failing diff");
  assert.equal(doc.protocol_version, 1);
  assert.equal(doc.schema_version, 1);
  assert.equal(doc.kind, "audit-brief");
  assert.equal(doc.exit_code, 0);
  assert.equal(doc.verdict, "fail");
  assert.equal(doc.changed_files_count, 1);
  assert.equal(doc.base_ref, "main");
  assert.match(doc.head_sha, /^[0-9a-f]{40}$/u);
  assert.equal(doc.diff_risk, undefined);
  assert.equal(doc.elapsed_ms, undefined);
  assert.equal(doc.decisions.length, 1);
  assert.equal(doc.decisions[0].category, "public-api-contract");
  assert.match(doc.decisions[0].signal_id, /^sig:[0-9a-f]{16}$/u);
  assert.equal(doc.decisions[0].anchor_file, "main.blood");
  assert.equal(doc.decisions[0].anchor_line, 4);
  assert.deepEqual(doc.decisions[0].actions, []);
  assert.equal(doc.dead_code.introduced, 1);
  assert.equal(doc.dead_code.top[0].rule, "dead-public");
  assert.equal(doc.summary.dead_code_findings, 1);
  assert.equal(doc.summary.dead_code_has_errors, true);
  assert.equal(doc.graph_facts.exports_added, 1);
  assert.equal(doc.graph_facts.exports_removed, 0);
  assert.equal(doc.graph_facts.api_width_delta, 1);
  assert.deepEqual(doc.deltas.public_api_added, ["app.dead_added"]);

  const human = spawned(0, ["audit", "--base", "main", "--brief"]);
  assert.match(human.stdout, /blood-fallow audit brief:/);
  assert.match(human.stdout, /verdict: fail/);
});

test("audit --brief computes API, boundary, cycle, dependency, partition, impact, and focus facts", (t) => {
  const { cwd, write, spawned } = project(t);
  write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v1.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  write("blood-fallow.json", JSON.stringify({ boundaries: [{ from: "ui", deny: ["db"] }] }));
  write("src/core/mod.blood", "namespace core\npub fn keep() {}\npub fn old_api() {}\n");
  write(
    "src/consumer/use.blood",
    "namespace consumer\npub fn run() { core.old_api(); core.keep() }\n",
  );
  write("src/ui/view.blood", "namespace ui\npub fn show() { core.keep() }\n");
  write("src/db/store.blood", "namespace db\npub fn query() {}\n");
  write(
    "src/main.blood",
    "namespace app\npub fn main() { consumer.run(); ui.show(); db.query() }\n",
  );
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");

  write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v2.0.0" } },',
      '  Dep { name: "json", source: .Git { url: "https://example.invalid/json", tag: "v1.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  write("src/core/mod.blood", "namespace core\npub fn keep() {}\npub fn new_api() {}\n");
  write(
    "src/ui/view.blood",
    "namespace ui\npub fn show() { core.keep(); core.new_api(); db.query() }\n",
  );
  write("src/db/store.blood", "namespace db\npub fn query() { ui.show() }\n");

  const doc = JSON.parse(spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]).stdout);
  assert.deepEqual(doc.deltas.boundary_introduced, ["ui->db"]);
  assert.deepEqual(doc.deltas.cycle_introduced, ["db,ui"]);
  assert.deepEqual(doc.deltas.public_api_added, ["core.new_api"]);
  assert.deepEqual(doc.deltas.public_api_removed, [
    { symbol: "core.old_api", consumers: ["src/consumer/use.blood"] },
  ]);
  assert.deepEqual(doc.deltas.dependency_added, ["package.blood::json"]);
  assert.deepEqual(doc.deltas.dependency_major_bumped, ["package.blood::http@v1.0.0->v2.0.0"]);
  assert.deepEqual(doc.graph_facts.boundaries_touched, ["db", "ui"]);
  assert.equal(doc.graph_facts.exports_added, 1);
  assert.equal(doc.graph_facts.exports_removed, 1);
  assert.equal(doc.graph_facts.api_width_delta, 0);

  // src/core defines what src/ui consumes, so src/core precedes src/ui in review order.
  assert.ok(doc.partition.order.indexOf("src/core") < doc.partition.order.indexOf("src/ui"));
  assert.ok(doc.impact_closure.affected_count >= 1);
  assert.ok(
    doc.impact_closure.coordination_gap.some(
      (g) =>
        g.changed_file === "src/core/mod.blood" && g.consumer_file === "src/consumer/use.blood",
    ),
  );
  // Complete focus partition: every changed source file appears once.
  assert.equal(doc.focus.review_here.length + doc.focus.deprioritized.length, 3);
  const coreUnit = doc.focus.review_here.find((u) => u.file === "src/core/mod.blood");
  assert.ok(coreUnit, "expected src/core/mod.blood in focus.review_here");
  assert.equal(coreUnit.label, "review_here");
  assert.ok(coreUnit.score.risk_zone >= 2);
  assert.ok(coreUnit.score.change_shape >= 2);
  assert.ok(doc.decisions.length >= 1 && doc.decisions.length <= 4);
  for (const dec of doc.decisions) {
    assertValidAnchor(cwd, dec);
    assert.deepEqual(dec.actions, []);
  }
});

test("audit --brief tracks cleared_complexity when splitting an over-limit function", (t) => {
  const { cwd, write, spawned } = auditRepo(
    t,
    JSON.stringify({ health: { maxCyclomatic: 3, maxCognitive: 3 } }),
  );
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() { let _ = decide(1, true) }",
      "pub fn decide(n: i64, flag: bool) -> i64 {",
      "    if flag {",
      "        if n > 0 {",
      "            if n > 10 { return 10 }",
      "            return n",
      "        }",
      "    }",
      "    0",
      "}",
      "",
    ].join("\n"),
  );
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "complex base");

  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() { let _ = decide(1, true) }",
      "pub fn decide(n: i64, flag: bool) -> i64 {",
      "    if !flag { return 0 }",
      "    clamp_pos(n)",
      "}",
      "priv fn clamp_pos(n: i64) -> i64 {",
      "    if n > 10 { return 10 }",
      "    if n > 0 { return n }",
      "    0",
      "}",
      "",
    ].join("\n"),
  );

  const doc = JSON.parse(spawned(0, ["audit", "--base", "HEAD", "--brief", "-fjson", "-q"]).stdout);
  const schema = extractOutputSchema(JSON.parse(spawned(0, ["schema"]).stdout));
  assertValidSchema(schema, doc, "audit-brief cleared_complexity");
  assert.equal(doc.summary.max_cyclomatic, null);
  assert.ok(doc.cleared_complexity, "expected cleared_complexity section");
  assert.equal(doc.cleared_complexity.functions.length, 1);
  const fn = doc.cleared_complexity.functions[0];
  assert.equal(fn.path, "main.blood");
  assert.equal(fn.name, "app.decide");
  assert.ok(fn.cognitive.current < fn.cognitive.previous);
  assert.ok(fn.expanded_cognitive.current > fn.cognitive.current);
  assert.equal(fn.new_helpers.length, 1);
  assert.equal(fn.new_helpers[0].name, "app.clamp_pos");
  assert.equal(fn.new_helpers[0].call_sites, 1);
});

test("audit --brief --mutation-report joins fresh added-line survivors and skips stale files", (t) => {
  const { cwd, write, spawned } = auditRepo(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() { let _ = double(1); let _ = extra(2) }",
      "pub fn double(n: i64) -> i64 { n * 2 }",
      "pub fn extra(n: i64) -> i64 { n + 1 }",
      "",
    ].join("\n"),
  );
  write(
    "main_tests.blood",
    [
      BASE_TEST.trimEnd(),
      'test "calls extra without checking result" {',
      "    let _ = app.extra(2)",
      "    assert true",
      "}",
      "",
    ].join("\n"),
  );

  // Run a real mutation pass so saved file digests and survived statuses match production output.
  const mutOut = spawned(0, ["mutation", "--all", "--no-cache", "--report-only", "-fjson", "-q"], {
    timeout: 60_000,
  }).stdout;
  const mutDoc = JSON.parse(mutOut);
  assert.ok(
    mutDoc.mutants.some((m) => m.file === "main.blood" && m.line === 4 && m.status === "survived"),
    "expected a surviving mutant on added line 4 of main.blood",
  );
  const reportPath = join(cwd, "mut.json");
  write("mut.json", mutOut);

  const freshDoc = JSON.parse(
    spawned(0, [
      "audit",
      "--base",
      "main",
      "--brief",
      "--mutation-report",
      reportPath,
      "-fjson",
      "-q",
    ]).stdout,
  );
  const schema = extractOutputSchema(JSON.parse(spawned(0, ["schema"]).stdout));
  assertValidSchema(schema, freshDoc, "audit-brief mutation_focus");
  assert.ok(freshDoc.mutation_focus.survivors.length >= 1);
  assert.ok(
    freshDoc.mutation_focus.survivors.every((s) => s.file === "main.blood" && s.line === 4),
  );
  assert.deepEqual(freshDoc.mutation_focus.skipped_files, []);
  const unit = [...freshDoc.focus.review_here, ...freshDoc.focus.deprioritized].find(
    (u) => u.file === "main.blood",
  );
  assert.ok(unit.score.mutation >= 1);

  // Editing main.blood after the mutation run makes the saved report stale.
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() { let _ = double(1); let _ = extra(2) }",
      "pub fn double(n: i64) -> i64 { n * 2 }",
      "pub fn extra(n: i64) -> i64 { n + 2 }",
      "",
    ].join("\n"),
  );
  const staleDoc = JSON.parse(
    spawned(0, [
      "audit",
      "--base",
      "main",
      "--brief",
      "--mutation-report",
      reportPath,
      "-fjson",
      "-q",
    ]).stdout,
  );
  assert.deepEqual(staleDoc.mutation_focus.survivors, []);
  assert.deepEqual(staleDoc.mutation_focus.skipped_files, ["main.blood"]);
  const staleUnit = [...staleDoc.focus.review_here, ...staleDoc.focus.deprioritized].find(
    (u) => u.file === "main.blood",
  );
  assert.equal(staleUnit.score.mutation, 0);

  // Passing a mutation-plan document exits 2.
  const planOut = spawned(0, ["mutation", "--plan", "--all", "-fjson", "-q"]).stdout;
  write("plan.json", planOut);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--brief",
    "--mutation-report",
    "plan.json",
    "-fjson",
    "-q",
  ]);
});

test("audit --brief handles parse errors, broken base manifest, and empty base safely", (t) => {
  const r1 = auditRepo(t);
  const schema = extractOutputSchema(JSON.parse(r1.spawned(0, ["schema"]).stdout));
  r1.write("main.blood", "namespace app\npub fn broken( {\n");
  const parseDoc = JSON.parse(
    r1.spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, parseDoc, "audit-brief parse error");
  assert.equal(parseDoc.kind, "audit-brief");
  assert.equal(parseDoc.exit_code, 0);
  assert.ok(
    Array.isArray(parseDoc.unread_sources) &&
      parseDoc.unread_sources.some((s) => s.includes("main.blood")),
    "expected main.blood parse error in unread_sources",
  );

  // Empty base commit keeps deltas empty instead of flagging every symbol as new.
  const r2 = project(t);
  r2.write("main.blood", clean);
  git(r2.cwd, "init", "-q", "-b", "main");
  git(r2.cwd, "commit", "-q", "--allow-empty", "-m", "empty base");
  git(r2.cwd, "add", ".");
  git(r2.cwd, "commit", "-q", "-m", "add project");
  const emptyBase = JSON.parse(
    r2.spawned(0, ["audit", "--base", "main~1", "--brief", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, emptyBase, "audit-brief empty base");
  assert.equal(emptyBase.kind, "audit-brief");
  assert.equal(emptyBase.exit_code, 0);
  assert.deepEqual(emptyBase.deltas.public_api_added, []);
  assert.deepEqual(emptyBase.deltas.dependency_added, []);

  // Broken base manifest keeps deltas empty and reports the incomplete base in unread_sources.
  const r3 = project(t);
  r3.write("package.blood", "Package { name: 123 }\n");
  r3.write("main.blood", BASE_MAIN);
  git(r3.cwd, "init", "-q", "-b", "main");
  git(r3.cwd, "add", ".");
  git(r3.cwd, "commit", "-q", "-m", "broken base manifest");
  r3.write("package.blood", 'Package { name: "app", entry: "app.main" }\n');
  const brokenBase = JSON.parse(
    r3.spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, brokenBase, "audit-brief broken base manifest");
  assert.equal(brokenBase.exit_code, 0);
  assert.deepEqual(brokenBase.deltas.public_api_added, []);
  assert.ok(
    Array.isArray(brokenBase.unread_sources) && brokenBase.unread_sources.length > 0,
    "expected unread_sources to report the broken base manifest",
  );
});

test("audit --brief applies effective config to both trees for external --config and newly added rules", (t) => {
  // External --config outside --root detects boundary deltas.
  const r1 = project(t);
  r1.write("sub/package.blood", 'Package { name: "app", entry: "app.main" }\n');
  r1.write("sub/ui.blood", "namespace ui\npub fn show() {}\n");
  r1.write("sub/db.blood", "namespace db\npub fn query() {}\n");
  r1.write("sub/main.blood", "namespace app\npub fn main() { ui.show(); db.query() }\n");
  r1.write("rules.json", JSON.stringify({ boundaries: [{ from: "ui", deny: ["db"] }] }));
  git(r1.cwd, "init", "-q", "-b", "main");
  git(r1.cwd, "add", ".");
  git(r1.cwd, "commit", "-q", "-m", "base");
  r1.write("sub/ui.blood", "namespace ui\npub fn show() { db.query() }\n");
  const extDoc = JSON.parse(
    r1.spawned(0, [
      "audit",
      "--root",
      "sub",
      "--config",
      "rules.json",
      "--base",
      "main",
      "--brief",
      "-fjson",
      "-q",
    ]).stdout,
  );
  assert.deepEqual(extDoc.deltas.boundary_introduced, ["ui->db"]);

  // Adding a boundary rule without changing code does not claim pre-existing edges as introduced.
  const r2 = project(t);
  r2.write("ui.blood", "namespace ui\npub fn show() { db.query() }\n");
  r2.write("db.blood", "namespace db\npub fn query() {}\n");
  r2.write("main.blood", "namespace app\npub fn main() { ui.show() }\n");
  r2.write("blood-fallow.json", "{}\n");
  git(r2.cwd, "init", "-q", "-b", "main");
  git(r2.cwd, "add", ".");
  git(r2.cwd, "commit", "-q", "-m", "base without rule");
  r2.write("blood-fallow.json", JSON.stringify({ boundaries: [{ from: "ui", deny: ["db"] }] }));
  const ruleOnly = JSON.parse(
    r2.spawned(0, ["audit", "--base", "main", "--brief", "-fjson", "-q"]).stdout,
  );
  assert.deepEqual(ruleOnly.deltas.boundary_introduced, []);
  assert.deepEqual(ruleOnly.graph_facts.boundaries_touched, ["db", "ui"]);
});

test("audit --brief flag conflicts and --mutation-report without --brief exit 2", (t) => {
  const { spawned } = auditRepo(t);

  const noBrief = spawned(2, [
    "audit",
    "--base",
    "main",
    "--mutation-report",
    "mut.json",
    "-fjson",
    "-q",
  ]);
  assert.equal(
    JSON.parse(noBrief.stdout).message,
    "`--mutation-report` has no effect on `blood-fallow audit` without --brief. Add --brief or remove --mutation-report",
  );

  spawned(2, ["audit", "--base", "main", "--brief", "--fail-on-weakening", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--brief", "--no-fail-on-weakening", "-fjson", "-q"]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--brief",
    "--only-analyses",
    "dead-code",
    "-fjson",
    "-q",
  ]);
  spawned(2, ["audit", "--base", "main", "--brief", "--skip-analyses", "health", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--brief", "--fail-on-findings", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--brief", "--ci", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--brief", "--report-path-prefix", "pkg", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--brief", "--format", "sarif", "-q"]);
  spawned(2, ["dead-code", "--brief", "-fjson", "-q"]);
  spawned(2, ["dead-code", "--mutation-report", "mut.json", "-fjson", "-q"]);
});

function fileLineCount(cwd, relPath) {
  const text = readFileSync(join(cwd, relPath), "utf8");
  if (text.length === 0) return 0;
  const lines = text.split("\n");
  return text.endsWith("\n") ? lines.length - 1 : lines.length;
}

function assertValidAnchor(cwd, decision) {
  assert.ok(
    typeof decision.anchor_file === "string" && decision.anchor_file.length > 0,
    "expected non-empty anchor_file",
  );
  const totalLines = fileLineCount(cwd, decision.anchor_file);
  assert.ok(
    Number.isInteger(decision.anchor_line) &&
      decision.anchor_line >= 1 &&
      decision.anchor_line <= totalLines,
    `expected anchor_line 1..=${totalLines} for ${decision.anchor_file}, got ${decision.anchor_line}`,
  );
}

test("audit --decisions validates schema, keeps signal_id deterministic, validates anchors, and omits suppress actions", (t) => {
  const { cwd, write, spawned } = project(t);
  write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v1.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  write("blood-fallow.json", JSON.stringify({ boundaries: [{ from: "ui", deny: ["db"] }] }));
  write("src/core/mod.blood", "namespace core\npub fn keep() {}\npub fn old_api() {}\n");
  write(
    "src/consumer/use.blood",
    "namespace consumer\npub fn run() { core.old_api(); core.keep() }\n",
  );
  write("src/ui/view.blood", "namespace ui\npub fn show() { core.keep() }\n");
  write("src/db/store.blood", "namespace db\npub fn query() {}\n");
  write(
    "src/main.blood",
    "namespace app\npub fn main() { consumer.run(); ui.show(); db.query() }\n",
  );
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");

  write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v2.0.0" } },',
      '  Dep { name: "json", source: .Git { url: "https://example.invalid/json", tag: "v1.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  write("src/core/mod.blood", "namespace core\npub fn keep() {}\npub fn new_api() {}\n");
  write(
    "src/ui/view.blood",
    "namespace ui\npub fn show() { core.keep(); core.new_api(); db.query() }\n",
  );
  write("src/db/store.blood", "namespace db\npub fn query() { ui.show() }\n");

  const run1 = spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]);
  const run2 = spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]);
  assert.equal(run1.stdout, run2.stdout);

  const doc = JSON.parse(run1.stdout);
  const doc2 = JSON.parse(run2.stdout);
  const schema = extractOutputSchema(JSON.parse(spawned(0, ["schema"]).stdout));
  assertValidSchema(schema, doc, "decision-surface full diff");
  assert.equal(doc.kind, "decision-surface");
  assert.equal(doc.exit_code, 0);
  assert.equal(doc.decisions.length, 4);
  assert.equal(doc.signal_count, 9);
  assert.equal(doc.truncated.collapsed, 5);
  assert.match(doc.truncated.reason, /below the cap of 4/);
  assert.deepEqual(
    doc.decisions.map((d) => d.signal_id),
    doc2.decisions.map((d) => d.signal_id),
  );

  // With cap 5 on a change with boundary, cycle, public-API, and dependency decisions,
  // verify concrete anchors and content.
  const cap5Check = JSON.parse(
    spawned(0, ["audit", "--base", "main", "--decisions", "--max-decisions", "5", "-fjson", "-q"])
      .stdout,
  );
  const boundaryDec = cap5Check.decisions.find((d) => d.signal_key === "ui->db");
  assert.ok(boundaryDec, "expected boundary decision ui->db");
  assert.equal(boundaryDec.category, "coupling-boundary");
  assert.equal(boundaryDec.anchor_file, "src/ui/view.blood");
  assert.equal(boundaryDec.anchor_line, 2);
  const cycleDec = cap5Check.decisions.find((d) => d.signal_key === "cycle:db,ui");
  assert.ok(cycleDec, "expected cycle decision cycle:db,ui");
  assert.equal(cycleDec.category, "coupling-boundary");
  assert.equal(cycleDec.anchor_line, 2);

  for (const d of doc.decisions) {
    assert.match(d.signal_id, /^sig:[0-9a-f]{16}$/u);
    assert.ok(
      ["coupling-boundary", "public-api-contract", "dependency"].includes(d.category),
      `unexpected category ${d.category}`,
    );
    assert.deepEqual(d.actions, []);
    assertValidAnchor(cwd, d);
  }

  // Explicit --max-decisions 3 and 5 enforce bounds and update truncation metadata.
  const cap3 = JSON.parse(
    spawned(0, ["audit", "--base", "main", "--decisions", "--max-decisions", "3", "-fjson", "-q"])
      .stdout,
  );
  assertValidSchema(schema, cap3, "decision-surface cap 3");
  assert.equal(cap3.decisions.length, 3);
  assert.equal(cap3.signal_count, doc.signal_count);
  assert.equal(cap3.truncated.collapsed, doc.signal_count - 3);
  for (const d of cap3.decisions) assertValidAnchor(cwd, d);

  const cap5 = JSON.parse(
    spawned(0, ["audit", "--base", "main", "--decisions", "--max-decisions", "5", "-fjson", "-q"])
      .stdout,
  );
  assertValidSchema(schema, cap5, "decision-surface cap 5");
  assert.equal(cap5.decisions.length, 5);
  assert.equal(cap5.signal_count, doc.signal_count);
  assert.equal(cap5.truncated.collapsed, doc.signal_count - 5);
  for (const d of cap5.decisions) assertValidAnchor(cwd, d);

  // Human output prints numbered decisions and truncation note, and --json-file writes JSON.
  const jsonOut = join(cwd, "decisions.json");
  const human = spawned(0, ["audit", "--base", "main", "--decisions", "--json-file", jsonOut]);
  assert.match(human.stdout, /Decisions to make \(4\):/);
  assert.match(human.stdout, /anchor: /);
  assert.match(human.stdout, /trade-off: /);
  assert.match(human.stdout, /collapsed below the cap of 4/);
  const saved = JSON.parse(readFileSync(jsonOut, "utf8"));
  assert.deepEqual(saved, doc);
});

test("audit --decisions anchors removed public API safely when the declaring file is deleted", (t) => {
  const { cwd, write, spawned } = project(t);
  write("removed.blood", "namespace removed\npub fn gone() {}\n");
  write("main.blood", "namespace app\npub fn main() { removed.gone() }\n");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");

  rmSync(join(cwd, "removed.blood"));
  write("main.blood", "namespace app\npub fn main() {}\n");

  const doc = JSON.parse(
    spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  const schema = extractOutputSchema(JSON.parse(spawned(0, ["schema"]).stdout));
  assertValidSchema(schema, doc, "decision-surface deleted file");
  assert.equal(doc.decisions.length, 1);
  assert.equal(doc.decisions[0].category, "public-api-contract");
  assert.ok(doc.decisions[0].signal_key.startsWith("removed:"));
  assertValidAnchor(cwd, doc.decisions[0]);
});

test("audit --decisions handles clean diff, parse errors, empty base, and broken base manifest", (t) => {
  const r1 = auditRepo(t);
  const schema = extractOutputSchema(JSON.parse(r1.spawned(0, ["schema"]).stdout));

  // Clean diff yields 0 decisions and no truncation.
  const emptyDoc = JSON.parse(
    r1.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, emptyDoc, "decision-surface clean diff");
  assert.deepEqual(emptyDoc.decisions, []);
  assert.equal(emptyDoc.signal_count, 0);
  assert.equal(emptyDoc.truncated, undefined);
  assert.match(r1.spawned(0, ["audit", "--base", "main", "--decisions"]).stdout, /Decisions: none/);

  // Parse error never crashes and reports unread_sources.
  r1.write("main.blood", "namespace app\npub fn broken( {\n");
  const parseDoc = JSON.parse(
    r1.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, parseDoc, "decision-surface parse error");
  assert.equal(parseDoc.exit_code, 0);
  assert.ok(
    Array.isArray(parseDoc.unread_sources) &&
      parseDoc.unread_sources.some((s) => s.includes("main.blood")),
    "expected main.blood parse error in unread_sources",
  );

  // Empty base commit exits 0 with empty decisions.
  const r2 = project(t);
  r2.write("main.blood", clean);
  git(r2.cwd, "init", "-q", "-b", "main");
  git(r2.cwd, "commit", "-q", "--allow-empty", "-m", "empty base");
  git(r2.cwd, "add", ".");
  git(r2.cwd, "commit", "-q", "-m", "add project");
  const emptyBase = JSON.parse(
    r2.spawned(0, ["audit", "--base", "main~1", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, emptyBase, "decision-surface empty base");
  assert.equal(emptyBase.exit_code, 0);
  assert.deepEqual(emptyBase.decisions, []);

  // Broken base manifest exits 0 and reports unread_sources.
  const r3 = project(t);
  r3.write("package.blood", "Package { name: 123 }\n");
  r3.write("main.blood", BASE_MAIN);
  git(r3.cwd, "init", "-q", "-b", "main");
  git(r3.cwd, "add", ".");
  git(r3.cwd, "commit", "-q", "-m", "broken base");
  r3.write("package.blood", 'Package { name: "app", entry: "app.main" }\n');
  const brokenBase = JSON.parse(
    r3.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, brokenBase, "decision-surface broken base");
  assert.equal(brokenBase.exit_code, 0);
  assert.ok(Array.isArray(brokenBase.unread_sources) && brokenBase.unread_sources.length > 0);
});

test("audit --decisions flag conflicts and --max-decisions validation exit 2", (t) => {
  const { spawned } = auditRepo(t);

  const noDecisions = spawned(2, [
    "audit",
    "--base",
    "main",
    "--max-decisions",
    "4",
    "-fjson",
    "-q",
  ]);
  assert.match(JSON.parse(noDecisions.stdout).message, /--max-decisions.*--decisions/u);

  spawned(2, ["audit", "--base", "main", "--decisions", "--max-decisions", "2", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--max-decisions", "6", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--max-decisions", "0", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--max-decisions", "abc", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--brief", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--fail-on-weakening", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--no-fail-on-weakening", "-fjson", "-q"]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--decisions",
    "--mutation-report",
    "mut.json",
    "-fjson",
    "-q",
  ]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--decisions",
    "--only-analyses",
    "dead-code",
    "-fjson",
    "-q",
  ]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--decisions",
    "--skip-analyses",
    "health",
    "-fjson",
    "-q",
  ]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--fail-on-findings", "-fjson", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--ci", "-fjson", "-q"]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--decisions",
    "--report-path-prefix",
    "pkg",
    "-fjson",
    "-q",
  ]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--format", "sarif", "-q"]);
  spawned(2, ["audit", "--base", "main", "--decisions", "--lean", "-fjson", "-q"]);
  spawned(2, [
    "audit",
    "--base",
    "main",
    "--decisions",
    "--sarif-file",
    "out.sarif",
    "-fjson",
    "-q",
  ]);
  spawned(2, ["dead-code", "--decisions", "-fjson", "-q"]);
  spawned(2, ["dead-code", "--max-decisions", "4", "-fjson", "-q"]);
});

test("audit --decisions review regressions: dependency importers, base parse errors, empty file, cycles, anchors, and external config", (t) => {
  const schema = extractOutputSchema(JSON.parse(auditRepo(t).spawned(0, ["schema"]).stdout));

  // B1: Git dependency major bump counts in-repo prefix importers and notes Git caveat.
  const r1 = project(t);
  r1.write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v1.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  r1.write("a.blood", 'namespace a\npub fn one() { http.get("x") }\n');
  r1.write("b.blood", 'namespace b\npub fn two() { http.get("y") }\n');
  r1.write("main.blood", "namespace app\npub fn main() { a.one(); b.two() }\n");
  git(r1.cwd, "init", "-q", "-b", "main");
  git(r1.cwd, "add", ".");
  git(r1.cwd, "commit", "-q", "-m", "base");
  r1.write(
    "package.blood",
    [
      'Package { name: "app", entry: "app.main", deps: [',
      '  Dep { name: "http", source: .Git { url: "https://example.invalid/http", tag: "v2.0.0" } }',
      "] }",
      "",
    ].join("\n"),
  );
  const depDoc = JSON.parse(
    r1.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, depDoc, "decision-surface git dep importers");
  assert.equal(depDoc.decisions.length, 1);
  assert.equal(depDoc.decisions[0].category, "dependency");
  assert.equal(depDoc.decisions[0].blast, 2);
  assert.equal(depDoc.decisions[0].internal_consumer_count, 2);
  assert.equal(depDoc.decisions[0].consequence, 6);
  assert.match(depDoc.decisions[0].question, /imported by 2 in-repo modules/);
  assert.match(depDoc.decisions[0].tradeoff, /Git packages can use different namespaces/);
  assertValidAnchor(r1.cwd, depDoc.decisions[0]);

  // B2: Fixing a base parse error reports unread_sources and does not invent added public API.
  const r2 = project(t);
  r2.write(
    "a.blood",
    'namespace a\npub fn broken() -> str { "unterminated\n}\npub fn two() {}\npub fn three() {}\n',
  );
  r2.write("main.blood", "namespace app\npub fn main() {}\n");
  git(r2.cwd, "init", "-q", "-b", "main");
  git(r2.cwd, "add", ".");
  git(r2.cwd, "commit", "-q", "-m", "broken base");
  r2.write(
    "a.blood",
    'namespace a\npub fn broken() -> str { "ok" }\npub fn two() {}\npub fn three() {}\n',
  );
  const baseErrDoc = JSON.parse(
    r2.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, baseErrDoc, "decision-surface base parse error");
  assert.ok(
    Array.isArray(baseErrDoc.unread_sources) &&
      baseErrDoc.unread_sources.some((s) => s.includes("a.blood")),
    "expected base parse error in unread_sources",
  );
  assert.equal(
    baseErrDoc.decisions.filter((d) => d.category === "public-api-contract").length,
    0,
    "fixing a base parse error must not falsely claim recovered symbols as added public API",
  );

  // B3: Truncating a file with removed public API to 0 bytes falls back to a non-empty anchor file.
  const r3 = project(t);
  r3.write("r.blood", "namespace r\npub fn gone() {}\n");
  r3.write("main.blood", "namespace app\npub fn main() { r.gone() }\n");
  git(r3.cwd, "init", "-q", "-b", "main");
  git(r3.cwd, "add", ".");
  git(r3.cwd, "commit", "-q", "-m", "base");
  r3.write("r.blood", "");
  r3.write("main.blood", "namespace app\npub fn main() {}\n");
  const emptyFileDoc = JSON.parse(
    r3.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assertValidSchema(schema, emptyFileDoc, "decision-surface truncated file");
  assert.equal(emptyFileDoc.decisions.length, 1);
  assert.notEqual(emptyFileDoc.decisions[0].anchor_file, "r.blood");
  assertValidAnchor(r3.cwd, emptyFileDoc.decisions[0]);

  // A1 & A2: Shrinking a cycle is not reported as new; circular-dependency: "off" suppresses cycle decisions.
  const r4 = project(t);
  r4.write("a.blood", "namespace a\npub fn fa() { b.fb() }\n");
  r4.write("b.blood", "namespace b\npub fn fb() { c.fc(); a.fa() }\n");
  r4.write("c.blood", "namespace c\npub fn fc() { a.fa() }\n");
  r4.write("main.blood", "namespace app\npub fn main() { a.fa() }\n");
  git(r4.cwd, "init", "-q", "-b", "main");
  git(r4.cwd, "add", ".");
  git(r4.cwd, "commit", "-q", "-m", "3-cycle base");
  r4.write("c.blood", "namespace c\npub fn fc() {}\n");
  const shrunkDoc = JSON.parse(
    r4.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  assert.equal(
    shrunkDoc.decisions.filter((d) => d.signal_key.startsWith("cycle:")).length,
    0,
    "shrinking cycle a,b,c -> a,b must not emit a new cycle decision",
  );

  // A2 + A4: External --config with circular-dependency: "off" and a broken unused root config.
  const r5 = project(t);
  r5.write("sub/package.blood", 'Package { name: "app", entry: "app.main" }\n');
  r5.write("sub/blood-fallow.json", "{ broken json\n");
  r5.write("sub/a.blood", "namespace a\npub fn aaa() {}\npub fn culprit() {}\n");
  r5.write("sub/b.blood", "namespace b\npub fn fb() { a.aaa() }\n");
  r5.write("sub/main.blood", "namespace app\npub fn main() { a.culprit(); b.fb() }\n");
  r5.write("ext-on.json", "{}\n");
  r5.write("ext-off.json", JSON.stringify({ rules: { "circular-dependency": "off" } }));
  git(r5.cwd, "init", "-q", "-b", "main");
  git(r5.cwd, "add", ".");
  git(r5.cwd, "commit", "-q", "-m", "base");
  r5.write("sub/a.blood", "namespace a\npub fn aaa() {}\npub fn culprit() { b.fb() }\n");

  // With external config enabling cycles: cycle anchor hits line 3 (culprit) and root broken config is not reported.
  const extOn = JSON.parse(
    r5.spawned(0, [
      "audit",
      "--root",
      "sub",
      "--config",
      "ext-on.json",
      "--base",
      "main",
      "--decisions",
      "-fjson",
      "-q",
    ]).stdout,
  );
  assertValidSchema(schema, extOn, "decision-surface external config cycles on");
  assert.equal(extOn.unread_sources, undefined);
  const extCycle = extOn.decisions.find((d) => d.signal_key === "cycle:a,b");
  assert.ok(extCycle, "expected cycle:a,b decision");
  assert.equal(extCycle.anchor_file, "a.blood");
  assert.equal(extCycle.anchor_line, 3);

  // With circular-dependency: "off": no cycle decision is emitted.
  const extOff = JSON.parse(
    r5.spawned(0, [
      "audit",
      "--root",
      "sub",
      "--config",
      "ext-off.json",
      "--base",
      "main",
      "--decisions",
      "-fjson",
      "-q",
    ]).stdout,
  );
  assert.equal(
    extOff.decisions.filter((d) => d.signal_key.startsWith("cycle:")).length,
    0,
    "circular-dependency: off must suppress cycle decisions",
  );

  // A3: Removal anchor skips earlier comment edit and pins removed declaration hunk (and works across renames).
  const r6 = project(t);
  r6.write(
    "lib.blood",
    [
      "namespace lib",
      "// old note about gone",
      "pub fn keep() {}",
      "pub fn stay() {}",
      "pub fn gone() {}",
      "",
    ].join("\n"),
  );
  r6.write("main.blood", "namespace app\npub fn main() { lib.keep(); lib.stay() }\n");
  git(r6.cwd, "init", "-q", "-b", "main");
  git(r6.cwd, "add", ".");
  git(r6.cwd, "commit", "-q", "-m", "base");
  r6.write(
    "lib.blood",
    ["namespace lib", "// new note about gone", "pub fn keep() {}", "pub fn stay() {}", ""].join(
      "\n",
    ),
  );
  const remDoc = JSON.parse(
    r6.spawned(0, ["audit", "--base", "main", "--decisions", "-fjson", "-q"]).stdout,
  );
  const remDec = remDoc.decisions.find((d) => d.signal_key === "removed:lib.gone");
  assert.ok(remDec, "expected removed:lib.gone decision");
  assert.equal(remDec.anchor_file, "lib.blood");
  assert.equal(remDec.anchor_line, 4);
  assertValidAnchor(r6.cwd, remDec);
});
