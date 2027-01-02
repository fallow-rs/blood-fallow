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
    ["inspect", "--file", "leaf.blood", "--query", '[{"op":"graph.modules"}]'],
    ["inspect", "--query", '[{"op":"graph.modules"}]', "--no-baseline"],
    ["inspect", "--query", '[{"op":"graph.modules"}]', "--limit", "5"],
    ["inspect", "--query", '[{"op":"graph.modules"}]', "--format", "compact"],
    ["health", "--impact-closure", "leaf.blood"],
    ["health", "--symbol-impact", "app.mid.run"],
    ["health", "--query", '[{"op":"graph.modules"}]'],
  ]) {
    const out = run(2, ...args, "--format", "json");
    assert.equal(JSON.parse(out).exit_code, 2, args.join(" "));
  }
});

test("inspect --query executes all 12 ops in one batch and validates against schema", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["core", "web"] }');
  write("core/package.blood", 'Package { name: "core", deps: [Dep { name: "ext-kit" }] }');
  write(
    "core/a.blood",
    [
      "namespace core.a",
      "pub fn fa(x: u64) -> u64 {",
      "  ext_kit.work()",
      "  if x > 0 { core.b.fb(x) } else { 0 }",
      "}",
      "priv fn secret() {}",
      "",
    ].join("\n"),
  );
  write(
    "core/b.blood",
    "namespace core.b\npub fn fb(x: u64) -> u64 { if x > 1 { core.a.fa(0) } else { 1 } }\n",
  );
  write("core/dead.blood", "namespace core.dead\npriv fn unused() {}\n");
  write("web/package.blood", 'Package { name: "web", deps: [Dep { name: "core" }] }');
  write("web/app.blood", "namespace web\npub fn main() { let _ = core.a.fa(2) }\n");
  write("web/app_tests.blood", 'namespace web.tests\ntest "covers" { let _ = core.b.fb(1) }\n');
  const schema = loadSchema(run);

  const batch = [
    { op: "graph.modules", params: { package: ["core"], reachable: true } },
    { op: "graph.importers", params: { path: "core/a.blood", exclude: ["core/*"] } },
    { op: "graph.imports", params: { path: "web/app.blood" } },
    { op: "graph.cycles", params: { files: ["core/**/*.blood"] } },
    { op: "graph.shortestPath", params: { from: "web/app.blood", to: "core/b.blood" } },
    { op: "graph.impactClosure", params: { files: ["core/b.blood", "missing.blood"] } },
    { op: "graph.affectedPackages", params: { files: ["core/b.blood"] } },
    { op: "facts.imports", params: { files: ["web/app.blood"] } },
    { op: "facts.exports", params: { files: ["core/*.blood"] } },
    { op: "facts.callees", params: { files: ["core/a.blood"] } },
    { op: "facts.dependencies", params: {} },
    { op: "facts.complexity", params: { minCyclomatic: 2 } },
  ];

  const doc = JSON.parse(
    run(0, "inspect", "--query", JSON.stringify(batch), "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, doc, "graph-query 12 ops");
  assert.equal(doc.kind, "graph-query");
  assert.equal(doc.results.length, 12);
  assert.deepEqual(
    doc.results.map((r) => r.op),
    batch.map((b) => b.op),
  );

  assert.deepEqual(
    doc.results[0].data.map((m) => [m.path, m.package, m.namespace, m.exportCount]),
    [
      ["core/a.blood", "core", "core.a", 1],
      ["core/b.blood", "core", "core.b", 1],
    ],
  );
  assert.deepEqual(doc.results[1].data, ["web/app.blood"]);
  assert.deepEqual(doc.results[2].data, ["core/a.blood"]);
  assert.deepEqual(doc.results[3].data, [["core/a.blood", "core/b.blood"]]);
  assert.deepEqual(doc.results[4].data, {
    reachable: true,
    hops: 2,
    path: ["web/app.blood", "core/a.blood", "core/b.blood"],
    edges: [
      { from: "web/app.blood", to: "core/a.blood" },
      { from: "core/a.blood", to: "core/b.blood" },
    ],
    unresolved: [],
  });
  assert.deepEqual(doc.results[5].data.inDiff, ["core/b.blood"]);
  assert.deepEqual(doc.results[5].data.affected, [
    "core/a.blood",
    "web/app.blood",
    "web/app_tests.blood",
  ]);
  assert.deepEqual(doc.results[5].data.affectedPackages, ["core", "web"]);
  assert.deepEqual(doc.results[5].data.unresolved, ["missing.blood"]);
  assert.deepEqual(doc.results[6].data, { packages: ["core", "web"], unresolved: [] });
  assert.deepEqual(doc.results[7].data, [
    {
      path: "web/app.blood",
      line: 2,
      source: "core.a",
      packageName: "core",
      resolvedPath: "core/a.blood",
      names: ["fa"],
    },
  ]);
  assert.deepEqual(
    doc.results[8].data.map((e) => [e.path, e.name, e.symbol, e.kind]),
    [
      ["core/a.blood", "fa", "core.a.fa", "function"],
      ["core/b.blood", "fb", "core.b.fb", "function"],
    ],
  );
  assert.deepEqual(
    doc.results[9].data.map((c) => [c.path, c.line, c.name]),
    [
      ["core/a.blood", 3, "ext_kit.work"],
      ["core/a.blood", 4, "core.b.fb"],
    ],
  );
  assert.deepEqual(doc.results[10].data, [
    {
      packageName: "core",
      package: "web",
      files: ["web/app.blood", "web/app_tests.blood"],
      importCount: 2,
    },
    { packageName: "ext-kit", package: "core", files: ["core/a.blood"], importCount: 1 },
  ]);
  assert.deepEqual(
    doc.results[11].data.map((f) => [f.path, f.name, f.cyclomatic, f.lineCount]),
    [
      ["core/a.blood", "core.a.fa", 2, 4],
      ["core/b.blood", "core.b.fb", 2, 1],
    ],
  );

  // Batch of 32 ops succeeds.
  const maxBatch = Array.from({ length: 32 }, () => ({ op: "graph.cycles" }));
  const maxDoc = JSON.parse(
    run(0, "inspect", "--query", JSON.stringify(maxBatch), "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, maxDoc, "graph-query 32 ops");
  assert.equal(maxDoc.results.length, 32);

  // Parse-error resilience: broken file does not crash batch query.
  write("web/broken.blood", "namespace web.broken\npub fn bad( {\n");
  const resilient = JSON.parse(
    run(
      0,
      "inspect",
      "--query",
      JSON.stringify([{ op: "graph.modules" }]),
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, resilient, "graph-query parse-error resilient");
  assert.ok(resilient.results[0].data.some((m) => m.path === "web/app.blood"));
});

test("inspect --query reports BLOOD_FALLOW_INVALID_QUERY errors with TS wording and hints", (t) => {
  const { run, write } = project(t);
  writeChainProject(write);
  const schema = loadSchema(run);

  const cases = [
    ["[]", /queries must contain at least one query item/u, /Supported ops:/u],
    [
      JSON.stringify(Array.from({ length: 33 }, () => ({ op: "graph.cycles" }))),
      /queries contains 33 items, exceeding the limit of 32/u,
      null,
    ],
    [
      JSON.stringify([{ op: "graph.affectedWorkspaces" }]),
      /unsupported query op 'graph\.affectedWorkspaces'/u,
      /graph\.affectedPackages/u,
    ],
    [
      JSON.stringify([{ op: "graph.modules", params: [] }]),
      /query params must be a JSON object or null/u,
      null,
    ],
    [
      JSON.stringify([{ op: "graph.modules", params: { workspace: ["app"] } }]),
      /invalid query parameters:.*use 'package' instead/u,
      null,
    ],
    [
      JSON.stringify([{ op: "graph.importers", params: { path: "missing.blood" } }]),
      /unknown module path 'missing\.blood' in graph\.importers/u,
      null,
    ],
  ];

  for (const [payload, msgRe, helpRe] of cases) {
    const out = run(2, "inspect", "--query", payload, "--format", "json");
    const doc = JSON.parse(out);
    assertValidSchema(schema, doc, `invalid query ${payload.slice(0, 40)}`);
    assert.equal(doc.error, true);
    assert.equal(doc.exit_code, 2);
    assert.equal(doc.code, "BLOOD_FALLOW_INVALID_QUERY");
    assert.deepEqual(doc.context, ["graph_query"]);
    assert.match(doc.message, msgRe);
    if (helpRe !== null) {
      assert.match(doc.help ?? "", helpRe);
    }
  }
});

test("inspect --format compact stays within 1024 bytes and accounts for every finding", (t) => {
  const { run, write } = project(t);
  const lines = ["namespace app.crowded", "pub fn keep() {}"];
  for (let i = 0; i < 40; i += 1) {
    lines.push(`priv fn unused_helper_${String(i).padStart(2, "0")}() {}`);
  }
  lines.push("");
  write("crowded.blood", lines.join("\n"));
  write("main.blood", "namespace app\npub fn main() { app.crowded.keep() }\n");
  const schema = loadSchema(run);

  const jsonDoc = JSON.parse(
    run(0, "inspect", "--file", "crowded.blood", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, jsonDoc, "inspect-target with target and identity");
  assert.deepEqual(jsonDoc.target, { type: "file", file: "crowded.blood" });
  assert.equal(jsonDoc.identity.file, "crowded.blood");
  assert.equal(jsonDoc.identity.is_reachable, true);
  assert.equal(jsonDoc.findings.length, 40);

  const compact = run(0, "inspect", "--file", "crowded.blood", "--format", "compact", "--quiet");
  const bytes = Buffer.byteLength(compact, "utf8");
  assert.ok(bytes <= 1024, `compact bytes ${bytes} exceeded 1024`);
  assert.ok(compact.endsWith("\n"));
  const outLines = compact.trimEnd().split("\n");
  assert.equal(outLines[0], "blood-fallow crowded.blood");
  const shown = outLines.filter((l) => l.startsWith("finding ")).length;
  const last = outLines[outLines.length - 1];
  const m = /^truncated (\d+) more$/u.exec(last);
  assert.ok(m !== null, `expected truncated footer, got: ${last}`);
  const truncated = Number(m[1]);
  assert.ok(shown > 0 && truncated > 0);
  assert.equal(shown + truncated, jsonDoc.findings.length);

  // Clean file with many findings fits or truncates accurately.
  const symJson = JSON.parse(
    run(0, "inspect", "--symbol", "app.main", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, symJson, "inspect-target symbol");
  assert.deepEqual(symJson.target, { type: "symbol", symbol: "app.main" });
  assert.equal(symJson.identity.symbol, "app.main");
  assert.equal(symJson.identity.is_entry_point, true);
  assert.equal(symJson.identity.is_used, true);

  const symCompact = run(0, "inspect", "--symbol", "app.main", "--format", "compact", "--quiet");
  assert.equal(symCompact, "blood-fallow main.blood app.main\n");
});

test("inspect --query respects internalPackages, batch-invariant dependencies, and filtered dense cycles", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("package.blood", 'Package { name: "lib", deps: [Dep { name: "csv" }] }');
  write("blood-fallow.json", JSON.stringify({ internalPackages: ["lib"] }));
  write("api.blood", "namespace lib.api\npub fn unused_pub() {}\n");
  write(
    "use_csv.blood",
    [
      "namespace lib.use_csv",
      "struct Holder { csv: str }",
      "pub fn real_use(o: Holder, csv: str) -> u64 {",
      '  csv.parse("x")',
      "  let _ = o.csv.len()",
      "  csv.len()",
      "}",
      'pub fn only_real() { csv.parse("y") }',
      "",
    ].join("\n"),
  );
  write(
    "field_only.blood",
    [
      "namespace lib.field_only",
      "struct Boxed { csv: str }",
      "pub fn read_field(b: Boxed) -> u64 { b.csv.len() }",
      "",
    ].join("\n"),
  );
  for (let i = 0; i < 7; i += 1) {
    const calls = [];
    for (let j = 0; j < 7; j += 1) {
      if (j !== i) calls.push(`lib.a${j}.f()`);
    }
    if (i === 0) calls.push("lib.y.f()");
    write(`a${i}.blood`, `namespace lib.a${i}\npub fn f() { ${calls.join("; ")} }\n`);
  }
  write("y.blood", "namespace lib.y\npub fn f() { lib.z.f(); lib.a0.f() }\n");
  write("z.blood", "namespace lib.z\npub fn f() { lib.y.f() }\n");

  // 1. graph.modules agrees with inspect --file when internalPackages is configured.
  const inspectApi = JSON.parse(
    run(0, "inspect", "--file", "api.blood", "--format", "json", "--quiet"),
  );
  const modApi = JSON.parse(
    run(
      0,
      "inspect",
      "--query",
      JSON.stringify([{ op: "graph.modules", params: { files: ["api.blood"] } }]),
      "--format",
      "json",
      "--quiet",
    ),
  ).results[0].data[0];
  assert.equal(inspectApi.identity.is_entry_point, false);
  assert.equal(inspectApi.identity.is_reachable, false);
  assert.equal(modApi.isEntry, false);
  assert.equal(modApi.isReachable, false);

  // 2. facts.dependencies returns identical counts alone vs batched with facts.imports,
  //    ignoring struct fields and shadowed local parameters.
  const depsAlone = JSON.parse(
    run(
      0,
      "inspect",
      "--query",
      JSON.stringify([{ op: "facts.dependencies" }]),
      "--format",
      "json",
      "--quiet",
    ),
  ).results[0].data;
  const depsWithImports = JSON.parse(
    run(
      0,
      "inspect",
      "--query",
      JSON.stringify([
        { op: "facts.imports", params: { files: ["api.blood"] } },
        { op: "facts.dependencies" },
      ]),
      "--format",
      "json",
      "--quiet",
    ),
  ).results[1].data;
  assert.deepEqual(depsAlone, depsWithImports);
  assert.deepEqual(depsAlone, [
    { packageName: "csv", package: "lib", files: ["use_csv.blood"], importCount: 1 },
  ]);

  // 3. graph.cycles with files filter finds [y.blood, z.blood] even when a0..a6 exceeds the 64-cycle SCC cap.
  const cyc = JSON.parse(
    run(
      0,
      "inspect",
      "--query",
      JSON.stringify([{ op: "graph.cycles", params: { files: ["y.blood", "z.blood"] } }]),
      "--format",
      "json",
      "--quiet",
    ),
  ).results[0].data;
  assert.deepEqual(cyc, [["y.blood", "z.blood"]]);
});
