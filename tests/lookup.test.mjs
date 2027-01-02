import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { assertValidSchema, extractOutputSchema } from "../scripts/lib/json-schema-lite.mjs";
import { project } from "./support.mjs";

function loadSchema(run) {
  return extractOutputSchema(JSON.parse(run(0, "schema")));
}

function naiveFixpointClosure(edges, seeds) {
  const seedSet = new Set(seeds);
  const reached = new Set(seeds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [from, targets] of Object.entries(edges)) {
      if (reached.has(from)) continue;
      if (targets.some((target) => reached.has(target))) {
        reached.add(from);
        changed = true;
      }
    }
  }
  return [...reached].filter((file) => !seedSet.has(file)).toSorted();
}

function writeChainProject(write) {
  write("package.blood", 'Package { name: "app", deps: [Dep { name: "ext-kit" }] }');
  write(
    "leaf.blood",
    [
      "namespace app.leaf",
      "pub fn compute() {",
      "  ext_kit.work()",
      "  unknown_local()",
      "}",
      "pub fn helper() {}",
      "",
    ].join("\n"),
  );
  write(
    "mid.blood",
    [
      "namespace app.mid",
      "pub fn run() {",
      "  app.leaf.compute()",
      "  app.leaf.helper()",
      "}",
      "",
    ].join("\n"),
  );
  write("top.blood", "namespace app.top\npub fn entry() { app.mid.run() }\n");
  write("main.blood", "namespace app\npub fn main() { app.top.entry() }\n");
  write("mid_tests.blood", 'namespace app.mid.tests\ntest "covers mid" { app.mid.run() }\n');
}

test("inspect --impact-closure matches naive fixpoint and validates against schema", (t) => {
  const { run, write } = project(t);
  writeChainProject(write);
  const schema = loadSchema(run);

  const raw = run(0, "inspect", "--impact-closure", "leaf.blood", "--format", "json", "--quiet");
  const doc = JSON.parse(raw);
  assertValidSchema(schema, doc, "impact-closure");

  const expected = naiveFixpointClosure(
    {
      "leaf.blood": [],
      "mid.blood": ["leaf.blood"],
      "top.blood": ["mid.blood"],
      "main.blood": ["top.blood"],
      "mid_tests.blood": ["mid.blood"],
    },
    ["leaf.blood"],
  );
  assert.equal(doc.kind, "impact-closure");
  assert.deepEqual(doc.seed, ["leaf.blood"]);
  assert.equal(doc.affected_count, expected.length);
  assert.deepEqual(doc.affected_not_shown, expected);
  assert.deepEqual(doc.affected_packages, ["app"]);
  assert.equal(doc.coordination_gap.length, 1);
  assert.deepEqual(doc.coordination_gap[0], {
    consumer_file: "mid.blood",
    consumed_symbols: ["app.leaf.compute", "app.leaf.helper"],
    note: "syntactic attention pointer, not a correctness proof",
  });
  assert.equal(doc.unread_sources, undefined);

  const human = run(0, "inspect", "--impact-closure", "leaf.blood", "--format", "human");
  assert.match(human, /Impact closure for leaf\.blood/);
  assert.match(human, /mid\.blood: app\.leaf\.compute, app\.leaf\.helper/);
});

test("inspect --impact-closure handles cycles, workspaces, and parse errors safely", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["core", "web"] }');
  write("core/package.blood", 'Package { name: "core" }');
  write("core/a.blood", "namespace core.a\npub fn fa() { core.b.fb() }\n");
  write("core/b.blood", "namespace core.b\npub fn fb() { core.a.fa() }\n");
  write("web/package.blood", 'Package { name: "web", deps: [Dep { name: "core" }] }');
  write("web/app.blood", "namespace web\npub fn main() { core.a.fa() }\n");
  write("web/broken.blood", "namespace web.broken\npub fn bad( {\n");

  const schema = loadSchema(run);
  const doc = JSON.parse(
    run(0, "inspect", "--impact-closure", "core/b.blood", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, doc, "impact-closure workspace");

  const expected = naiveFixpointClosure(
    {
      "core/a.blood": ["core/b.blood"],
      "core/b.blood": ["core/a.blood"],
      "web/app.blood": ["core/a.blood"],
      "web/broken.blood": [],
    },
    ["core/b.blood"],
  );
  assert.deepEqual(doc.affected_not_shown, expected);
  assert.equal(doc.affected_count, expected.length);
  assert.deepEqual(doc.affected_packages, ["core", "web"]);
  assert.deepEqual(doc.unread_sources, ["web/broken.blood"]);
});

test("trace SYMBOL supports depth, direction filters, limit, FILE:SYMBOL, and unresolved callees", (t) => {
  const { run, write } = project(t);
  writeChainProject(write);
  const schema = loadSchema(run);

  const defaultDoc = JSON.parse(run(0, "trace", "app.mid.run", "--format", "json", "--quiet"));
  assertValidSchema(schema, defaultDoc, "trace default");
  assert.equal(defaultDoc.kind, "trace");
  assert.equal(defaultDoc.symbol_found, true);
  assert.equal(defaultDoc.depth, 1);
  assert.equal(defaultDoc.best_effort, true);
  assert.equal(defaultDoc.callees_omitted, undefined);
  assert.deepEqual(
    defaultDoc.callers.map((h) => [h.symbol, h.depth]),
    [
      ['app.mid.tests."covers mid"', 1],
      ["app.top.entry", 1],
    ],
  );
  assert.deepEqual(
    defaultDoc.callees.map((h) => [h.symbol, h.depth]),
    [
      ["app.leaf.compute", 1],
      ["app.leaf.helper", 1],
    ],
  );
  assert.deepEqual(defaultDoc.unresolved_callees, []);

  const callersDoc = JSON.parse(
    run(
      0,
      "trace",
      "mid.blood:app.mid.run",
      "--callers",
      "--depth",
      "2",
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, callersDoc, "trace callers depth 2");
  assert.equal(callersDoc.depth, 2);
  assert.deepEqual(callersDoc.callees, []);
  assert.equal(callersDoc.unresolved_callees, undefined);
  assert.ok(callersDoc.callers.some((h) => h.symbol === "app.main" && h.depth === 2));

  const limitedDoc = JSON.parse(
    run(
      0,
      "trace",
      "app.top.entry",
      "--callees",
      "--depth",
      "2",
      "--limit",
      "1",
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, limitedDoc, "trace callees limit");
  assert.deepEqual(limitedDoc.callers, []);
  assert.equal(limitedDoc.callees.length, 1);
  assert.equal(limitedDoc.callees_omitted, 2);

  const leafDoc = JSON.parse(
    run(0, "trace", "app.leaf.compute", "--callees", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, leafDoc, "trace unresolved callees");
  assert.deepEqual(leafDoc.unresolved_callees, [
    { callee: "ext_kit.work", reason: "member-or-dynamic" },
    { callee: "unknown_local", reason: "local-or-global" },
  ]);

  const human = run(0, "trace", "app.top.entry", "--callees", "--depth", "2", "--limit", "1");
  assert.match(human, /\[1\] app\.mid\.run/);
  assert.match(human, /Omitted 2 more resolved callee/);
});

test("trace --symbol-impact reports consumers, affected files, targeted tests, and confidence", (t) => {
  const { run, write } = project(t);
  writeChainProject(write);
  const schema = loadSchema(run);

  const doc = JSON.parse(
    run(0, "trace", "--symbol-impact", "app.leaf.compute", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, doc, "symbol-impact high");
  assert.equal(doc.kind, "symbol-impact");
  assert.equal(doc.target.symbol, "app.leaf.compute");
  assert.equal(doc.status, "complete");
  assert.equal(doc.confidence, "high");
  assert.equal(doc.total_direct_consumer_count, 1);
  assert.deepEqual(doc.direct_consumers, [
    { path: "mid.blood", relation: "reference", distance: 1 },
  ]);
  assert.equal(doc.total_affected_file_count, 2);
  assert.deepEqual(
    doc.affected_files.map((item) => [item.path, item.distance]),
    [
      ["top.blood", 2],
      ["main.blood", 3],
    ],
  );
  assert.equal(doc.total_targeted_test_count, 1);
  assert.deepEqual(doc.targeted_tests, [
    {
      path: "mid_tests.blood",
      relation: "targeted-test",
      distance: 2,
      via: ["mid.blood", "mid_tests.blood"],
    },
  ]);

  const human = run(0, "trace", "--symbol-impact", "leaf.blood:app.leaf.compute");
  assert.match(human, /Symbol impact for app\.leaf\.compute/);
  assert.match(human, /Status: complete \(confidence: high\)/);
  assert.match(human, /mid_tests\.blood \(targeted-test, distance 2\)/);
});

test("trace --symbol-impact marks confidence bounded on method guesses and trait impls", (t) => {
  const { run, write } = project(t);
  write("a.blood", "namespace app.a\npub struct A {}\npub fn A.ping(a: A) {}\n");
  write("b.blood", "namespace app.b\npub struct B {}\npub fn B.ping(b: B) {}\n");
  write("use.blood", "namespace app.u\npub fn call(x: Unknown) { x.ping() }\n");
  write("only.blood", "namespace app.only\npub struct S {}\npub fn S.uniq(s: S) {}\n");
  write("ext.blood", "namespace app.ext\npub fn call_ext() { ext_lib.uniq() }\n");
  write("leaf.blood", "namespace app.leaf\npub fn work() {}\n");
  write("shape.blood", "namespace app.shape\npub struct T {}\npub trait Show { fn show(t: T) }\n");
  write(
    "imp.blood",
    "namespace app.imp\nimpl app.shape.Show for app.shape.T {\n  fn show(t: app.shape.T) { app.leaf.work() }\n}\n",
  );
  write("driver.blood", "namespace app.driver\npub fn go(t: app.shape.T) { t.show() }\n");
  write(
    "driver_tests.blood",
    'namespace app.driver.tests\ntest "t" { app.driver.go(app.shape.T {}) }\n',
  );
  const schema = loadSchema(run);

  const multi = JSON.parse(
    run(0, "trace", "--symbol-impact", "app.a.A.ping", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, multi, "symbol-impact multi-candidate");
  assert.equal(multi.confidence, "bounded");
  assert.equal(multi.status, "partial");

  const single = JSON.parse(
    run(0, "trace", "--symbol-impact", "app.only.S.uniq", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, single, "symbol-impact single-candidate guess");
  assert.equal(single.confidence, "bounded");
  assert.equal(single.status, "partial");

  const implImpact = JSON.parse(
    run(0, "trace", "--symbol-impact", "app.leaf.work", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, implImpact, "symbol-impact through impl");
  assert.equal(implImpact.confidence, "bounded");
  assert.equal(implImpact.status, "partial");
  assert.equal(implImpact.total_targeted_test_count, 1);
  assert.equal(implImpact.targeted_tests[0].path, "driver_tests.blood");
});

test("impact-closure reports method-call consumers and unread omission counts", (t) => {
  const { run, write } = project(t);
  write("mk.blood", "namespace app.mk\npub struct A {}\npub fn make() -> A { A {} }\n");
  write("ext.blood", "namespace app.ext\npub fn A.extra(a: app.mk.A) {}\n");
  write(
    "caller.blood",
    [
      "namespace app.caller",
      "pub fn run() {",
      "  app.mk.make().extra()",
      "  let v: Option<u64> = .Some(1)",
      "  missing_sort { a => a }",
      "}",
      "",
    ].join("\n"),
  );
  for (let i = 0; i < 22; i += 1) {
    const id = String(i).padStart(2, "0");
    write(`broken_${id}.blood`, `namespace app.b${id}\npub fn bad( {\n`);
  }
  const schema = loadSchema(run);

  const closure = JSON.parse(
    run(0, "inspect", "--impact-closure", "ext.blood", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, closure, "impact-closure unresolved and omitted unread");
  assert.equal(closure.affected_count, 0);
  assert.deepEqual(closure.unresolved_consumers, ["caller.blood"]);
  assert.equal(closure.unread_sources.length, 20);
  assert.equal(closure.unread_sources_omitted, 2);

  const trace = JSON.parse(
    run(0, "trace", "app.caller.run", "--callees", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, trace, "trace trailing closure without enum variant");
  assert.equal(
    trace.unresolved_callees.some((u) => u.callee === "Some"),
    false,
  );
  assert.equal(
    trace.unresolved_callees.some((u) => u.callee === "missing_sort"),
    true,
  );

  const human = run(0, "trace", "app.caller.run", "--callees", "--format", "human");
  assert.doesNotMatch(human, /Callers \(/);
  assert.match(human, /Callees \(/);
});

test("lookup validation rejects invalid flags, zero bounds, and conflicting targets", (t) => {
  const { run, write } = project(t);
  writeChainProject(write);

  for (const args of [
    ["trace", "app.mid.run", "--depth", "0"],
    ["trace", "app.mid.run", "--limit", "0"],
    ["trace", "app.mid.run", "--callers", "--limit", "1"],
    ["trace", "app.mid.run", "--depth", "abc"],
    ["trace", "--path", "app", "app.mid", "--callers"],
    ["trace", "--dependency", "ext-kit", "--callees"],
    ["trace", "--symbol-impact", "app.mid.run", "--depth", "2"],
    ["trace", "--symbol-impact", "missing.sym"],
    ["inspect", "--impact-closure", "missing.blood"],
    ["inspect", "--impact-closure", "leaf.blood", "--limit", "5"],
    ["inspect", "--impact-closure", "leaf.blood", "--no-baseline"],
    ["inspect", "--file", "leaf.blood", "--impact-closure", "leaf.blood"],
    ["health", "--impact-closure", "leaf.blood"],
    ["health", "--symbol-impact", "app.mid.run"],
  ]) {
    const out = run(2, ...args, "--format", "json");
    assert.equal(JSON.parse(out).exit_code, 2, args.join(" "));
  }
});
