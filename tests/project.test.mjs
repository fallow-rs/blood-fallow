import assert from "node:assert/strict";
import { chmodSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { assertValidSchema, extractOutputSchema } from "../scripts/lib/json-schema-lite.mjs";
import { clean, git, project } from "./support.mjs";

const loadSchema = (run) => extractOutputSchema(JSON.parse(run(0, "schema")));

test("project info renders default and optional sections and matches JSON schema", (t) => {
  const { run, write } = project(t);
  write("src/lib.blood", 'namespace app.lib\npub fn helper() {}\ntest "smoke" { helper() }\n');
  write("main.blood", "namespace app\npub fn main() { app.lib.helper() }\n");
  write(
    "blood-fallow.json",
    JSON.stringify({
      boundaries: [{ from: "app.lib", deny: ["app"], reason: "Keep lib independent" }],
    }),
  );

  const schema = loadSchema(run);

  const baseDoc = JSON.parse(run(0, "project", "info", "--format", "json", "--quiet"));
  assertValidSchema(schema, baseDoc);
  assert.equal(baseDoc.kind, "project-info");
  assert.equal(baseDoc.package_count, 1);
  assert.deepEqual(baseDoc.packages, [{ name: "app", path: ".", origin: "path" }]);
  assert.equal(baseDoc.file_count, 2);
  assert.equal(baseDoc.entry_point_count, 2);
  assert.equal(baseDoc.files, undefined);
  assert.equal(baseDoc.entry_points, undefined);
  assert.equal(baseDoc.boundaries, undefined);

  const fullDoc = JSON.parse(
    run(
      0,
      "project",
      "info",
      "--files",
      "--entry-points",
      "--boundaries",
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, fullDoc);
  assert.deepEqual(fullDoc.files, ["main.blood", "src/lib.blood"]);
  assert.deepEqual(fullDoc.entry_points, [
    { path: "main.blood", source: "package-entry", symbol: "app.main" },
    { path: "src/lib.blood", source: "test", symbol: 'app.lib."smoke"' },
  ]);
  assert.equal(fullDoc.boundaries.configured, true);
  assert.equal(fullDoc.boundaries.rule_count, 1);
  assert.equal(fullDoc.boundaries.namespace_count, 2);

  const human = run(0, "project", "info", "--files", "--entry-points", "--boundaries");
  assert.match(human, /2 files, 1 package, 2 entry points/);
  assert.match(human, /Files \(2\)/);
  assert.match(human, /Entry points \(2\)/);
  assert.match(human, /Boundaries: 1 rule, 2 namespaces/);
});

test("project info reports workspace members and library public-api entry points", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["core", "cli"] }');
  write("core/package.blood", 'Package { name: "core" }');
  write("core/lib.blood", "namespace core\npub fn compute() {}\npriv fn secret() {}\n");
  write("cli/package.blood", 'Package { name: "cli", entry: "cli.main" }');
  write("cli/main.blood", "namespace cli\npub fn main() {}\n");

  const schema = loadSchema(run);
  const doc = JSON.parse(
    run(0, "project", "info", "--entry-points", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, doc);
  assert.equal(doc.package_count, 2);
  assert.deepEqual(doc.packages, [
    { name: "cli", path: "cli", origin: "member" },
    { name: "core", path: "core", origin: "member" },
  ]);
  assert.deepEqual(doc.entry_points, [
    { path: "cli/main.blood", source: "package-entry", symbol: "cli.main" },
    { path: "core/lib.blood", source: "public-api", symbol: "core.compute" },
  ]);
});

test("project boundaries reports unconfigured and configured boundaries and matches JSON schema", (t) => {
  const { run, write } = project(t);
  write("main.blood", clean);
  write("src/ui.blood", "namespace app.ui\npub fn view() {}\n");

  const schema = loadSchema(run);
  const unconfigured = JSON.parse(run(0, "project", "boundaries", "--format", "json", "--quiet"));
  assertValidSchema(schema, unconfigured);
  assert.equal(unconfigured.kind, "list-boundaries");
  assert.equal(unconfigured.boundaries.configured, false);
  assert.equal(unconfigured.boundaries.rule_count, 0);
  assert.deepEqual(unconfigured.boundaries.namespaces, [
    { name: "app", file_count: 1 },
    { name: "app.ui", file_count: 1 },
  ]);
  assert.match(run(0, "project", "boundaries"), /Boundaries: not configured/);

  write(
    "blood-fallow.json",
    JSON.stringify({
      boundaries: [{ from: "app", deny: ["app.ui"], reason: "No UI import" }],
    }),
  );
  const configured = JSON.parse(run(0, "project", "boundaries", "--format", "json", "--quiet"));
  assertValidSchema(schema, configured);
  assert.equal(configured.boundaries.configured, true);
  assert.equal(configured.boundaries.rule_count, 1);
  assert.deepEqual(configured.boundaries.rules, [
    { from: "app", deny: ["app.ui"], reason: "No UI import" },
  ]);
  assert.match(run(0, "project", "boundaries"), /app -> deny app\.ui \(No UI import\)/);
});

test("project suppressions supports repeatable --file, --changed-since, reasons, and schema validation", (t) => {
  const { cwd, run, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "// fallow-ignore-next-line dead-private -- kept for callback",
      "priv fn callback() {}",
      "// fallow-ignore-next-line complexity",
      "priv fn simple() {}",
      "",
    ].join("\n"),
  );
  write(
    "extra.blood",
    [
      "// fallow-ignore-file unused-file -- fixture file",
      "namespace app.extra",
      "// fallow-ignore-next-line dead-private, bogus-rule -- mixed rules",
      "priv fn unused_fn() {}",
      "",
    ].join("\n"),
  );

  git(cwd, "init", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-m", "init");

  write(
    "changed.blood",
    [
      "namespace app.changed",
      "// fallow-ignore-next-line dead-private because plugin calls it",
      "priv fn hooked() {}",
      "",
    ].join("\n"),
  );

  const schema = loadSchema(run);
  const allDoc = JSON.parse(run(0, "project", "suppressions", "--format", "json", "--quiet"));
  assertValidSchema(schema, allDoc);
  assert.equal(allDoc.kind, "suppression-inventory");
  assert.equal(allDoc.summary.total, 6);
  assert.equal(allDoc.summary.files, 3);
  assert.equal(allDoc.summary.without_reason, 1);
  assert.deepEqual(
    allDoc.files.map((f) => f.path),
    ["changed.blood", "extra.blood", "main.blood"],
  );

  // Verify repeatable --file
  const twoFiles = JSON.parse(
    run(
      0,
      "project",
      "suppressions",
      "--file",
      "main.blood",
      "--file",
      "changed.blood",
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, twoFiles);
  assert.deepEqual(
    twoFiles.files.map((f) => f.path),
    ["changed.blood", "main.blood"],
  );
  assert.equal(twoFiles.files[0].suppressions[0].reason, "because plugin calls it");
  assert.equal(twoFiles.files[0].suppressions[0].reason_present, true);

  // Verify --changed-since filters to new/changed files
  const sinceDoc = JSON.parse(
    run(0, "project", "suppressions", "--changed-since", "main", "--format", "json", "--quiet"),
  );
  assertValidSchema(schema, sinceDoc);
  assert.deepEqual(
    sinceDoc.files.map((f) => f.path),
    ["changed.blood"],
  );
  assert.equal(sinceDoc.summary.total, 1);

  // Verify intersection of --file and --changed-since
  const emptyIntersection = JSON.parse(
    run(
      0,
      "project",
      "suppressions",
      "--changed-since",
      "main",
      "--file",
      "main.blood",
      "--format",
      "json",
      "--quiet",
    ),
  );
  assertValidSchema(schema, emptyIntersection);
  assert.equal(emptyIntersection.summary.total, 0);
  assert.deepEqual(emptyIntersection.files, []);

  // Verify human output
  const human = run(0, "project", "suppressions");
  assert.match(human, /Suppression inventory \(6\)/);
  assert.match(human, /Totals by kind/);
  assert.match(human, /unknown kind, no effect/);
  assert.match(human, /reason: missing/);
  assert.match(human, /reason: because plugin calls it/);
});

test("project rejects invalid subcommands, missing subcommand, and incompatible flags with exit 2", (t) => {
  const { spawned } = project(t);
  for (const args of [
    ["project"],
    ["project", "unknown"],
    ["project", "info", "extra"],
    ["project", "boundaries", "--files"],
    ["project", "info", "--file", "main.blood"],
    ["project", "info", "--format", "sarif"],
  ]) {
    const res = spawned(2, [...args, "--format", "json"]);
    assert.ok(res.stderr.trim().length > 0, `expected stderr for ${args.join(" ")}`);
    const doc = JSON.parse(res.stdout);
    assert.equal(doc.error, true);
    assert.equal(doc.exit_code, 2);
  }
  assert.match(spawned(2, ["project"]).stderr, /project info/);
  assert.match(spawned(2, ["project", "nope"]).stderr, /unknown `project` subcommand `nope`/);
});

test("project suppressions resolves coverage relative to --root and reports unread files", (t) => {
  const { cwd, run, spawned, write } = project(t);
  write("blood-fallow.json", JSON.stringify({ health: { coverage: "lcov.info" } }));
  write("lcov.info", "SF:main.blood\nDA:2,1\nend_of_record\n");
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "// fallow-ignore-next-line dead-private -- callback",
      "priv fn cb() {}",
      "",
    ].join("\n"),
  );
  const schema = loadSchema(run);

  // Run from parent folder using --root so relative coverage path must resolve against --root.
  const fromParent = spawned(
    0,
    ["--root", cwd, "project", "suppressions", "--format", "json", "--quiet"],
    { cwd: dirname(cwd) },
  );
  const doc = JSON.parse(fromParent.stdout);
  assertValidSchema(schema, doc);
  assert.equal(doc.summary.total, 1);
  assert.equal(doc.unread, undefined);

  if (process.getuid && process.getuid() !== 0) {
    write("locked.blood", "namespace app.locked\npub fn f() {}\n");
    const lockedPath = join(cwd, "locked.blood");
    chmodSync(lockedPath, 0);
    try {
      const withUnread = JSON.parse(
        run(0, "project", "suppressions", "--format", "json", "--quiet"),
      );
      assertValidSchema(schema, withUnread);
      assert.deepEqual(withUnread.unread, ["locked.blood"]);
    } finally {
      chmodSync(lockedPath, 0o644);
    }
  }
});
