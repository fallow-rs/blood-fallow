import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

const binary = resolve(process.env.BLOOD_FALLOW || "./blood-fallow");
const formats = [
  "human",
  "json",
  "compact",
  "github-annotations",
  "sarif",
  "markdown",
  "github-summary",
  "pr-comment-github",
  "pr-comment-gitlab",
  "badge",
  "codeclimate",
];
const clean = "namespace app\npub fn main() {}\n";
const problem = clean + "priv fn lost() {}\n";

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), "blood-fallow-report-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const write = (file, value) => writeFileSync(join(cwd, file), value);
  const read = (file) => readFileSync(join(cwd, file), "utf8");
  write("package.blood", 'Package { name: "app", entry: "app.main" }');
  write("main.blood", problem);
  function run(status, ...args) {
    const result = spawnSync(binary, args, { cwd, encoding: "utf8", timeout: 5000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, args.join(" ") + "\n" + result.stderr);
    return result.stdout;
  }
  return { cwd, write, read, run };
}

for (const format of formats) {
  test("report replays " + format + " without a project", (t) => {
    const { run, write } = project(t);
    const saved = run(1, "-fjson");
    write("saved.json", saved);
    const direct = run(1, "--format", format);
    write("blood-fallow.json", "{");
    const replay = run(0, "report", "--from", "saved.json", "-f", format);
    assert.equal(replay, direct);
    assert.ok(direct.length > 0);
    if (format === "codeclimate") {
      const [issue] = JSON.parse(direct);
      assert.equal(issue.type, "issue");
      assert.equal(issue.severity, "major");
      assert.equal(issue.check_name, "fallow/dead-private");
      assert.equal(issue.fingerprint, JSON.parse(saved).findings[0].id);
      assert.deepEqual(issue.location, { path: "main.blood", lines: { begin: 3, end: 3 } });
    }
    if (format === "badge") assert.match(direct, /<svg .*role="img".*<\/svg>/s);
    if (format === "github-summary" || format === "markdown" || format.startsWith("pr-")) {
      assert.match(direct, /dead-private/);
      assert.match(direct, /main\.blood:3/);
      if (format.startsWith("pr-")) assert.match(direct, /^<!-- fallow-id: /);
    }
  });
}

test("pretty, lean and side files have independent destinations", (t) => {
  const { run, read, write } = project(t);
  const full = run(1, "-fjson");
  const lean = run(
    1,
    "-fjson",
    "--lean",
    "--pretty",
    "--json-file",
    "full",
    "--sarif-file",
    "scan",
  );
  assert.match(lean, /^\{\n  "/);
  assert.match(read("full"), /^\{\n  "/);
  assert.deepEqual(JSON.parse(read("full")), JSON.parse(full));
  assert.equal(run(0, "report", "--from", "full", "-fjson"), full);
  assert.equal(read("scan"), run(1, "-fsarif"));
  const compact = JSON.parse(lean);
  write("lean", lean);
  assert.deepEqual(JSON.parse(run(0, "report", "--from", "lean", "-fjson")), JSON.parse(full));
  assert.equal(compact.findings[0].actions, undefined);
  assert.deepEqual(compact._meta.actions["dead-private"], JSON.parse(full).findings[0].actions);
  assert.equal(run(1, "-o", "main", "--json-file=side"), "");
  assert.equal(read("main"), run(1));
  assert.equal(read("side"), full);
  assert.equal(run(0, "report", "--from=side", "--format=sarif", "--output-file", "saved"), "");
  assert.equal(read("saved"), read("scan"));
});

test("refuse invalid reports, arguments and conflicting destinations", (t) => {
  const { run, write, read } = project(t);
  for (const args of [
    ["--lean"],
    ["--pretty"],
    ["--once"],
    ["--from=x"],
    ["report"],
    ["-o", "x", "--json-file", "./x"],
    ["--sarif-file", "missing/file"],
    ["watch", "--once", "-o", "blood-fallow.json"],
    ["watch", "--once", "-o", "main.blood"],
    ["--save-baseline", "data", "--json-file", "data"],
    ["report", "--from", "missing"],
    ["report", "--from=x", "--only-rules", "dead-public"],
  ])
    run(2, ...args);
  const full = run(1, "-fjson");
  for (const bad of [
    "{",
    "{}",
    full + "{}",
    full.replace('"protocol_version":1', '"protocol_version":2'),
    full.replace('"blood"', '"other"'),
    full.replace('"dead-private"', '"unknown"'),
    full.replace('"total_issues":1', '"total_issues":99'),
    full.replace('"status":"pass"', '"status":"oops"'),
    full.replace('"version":null', '"version":42'),
    full.replace('"error"', '"off"'),
    run(0, "explain", "dead-private", "-fjson"),
  ]) {
    write("bad", bad);
    run(2, "report", "--from=bad", "-fsarif");
  }
  write("input", full);
  run(2, "report", "--from=input", "-o", "input");
  assert.equal(read("input"), full);
});

test("the human report keeps advisory near matches", (t) => {
  const { run, write, read } = project(t);
  const doc = JSON.parse(run(0, "duplication", "-fjson", "--near"));
  doc.near_clone_groups = [
    {
      instances: ["a.blood", "b.blood"].map((file) => ({ file, start_line: 3, end_line: 14 })),
      token_count: 70,
      line_count: 12,
      similarity: 0.9,
      fingerprint: "123abc",
    },
  ];
  write("advice", JSON.stringify(doc));
  run(0, "report", "--from", "advice", "-o", "text");
  assert.match(read("text"), /Near matches .advisory.\n  a.blood:3-14, b.blood:3-14/);
});

test("markup and multiline text stay in one table cell", (t) => {
  const { run, write } = project(t);
  const report = JSON.parse(run(1, "-fjson"));
  report.findings[0].message = "<tag>|@team\n[link](file)";
  write("saved", JSON.stringify(report));
  const body = run(0, "report", "--from", "saved", "-fpr-comment-gitlab");
  assert.doesNotMatch(body, /<tag>|@team|\[link\]/);
  assert.match(body, /&lt;tag&gt;&#124;/);
});

test("watch --once and schema agree with the CLI", (t) => {
  const { run } = project(t);
  assert.equal(run(1, "watch", "--once", "-fjson"), run(1, "-fjson"));
  const schema = JSON.parse(run(0, "schema"));
  const help = run(0, "--help");
  assert.deepEqual(schema.output_formats.toSorted(), [...formats].toSorted());
  for (const format of formats) assert.ok(help.includes(format));
  for (const cmd of ["watch", "report"]) assert.ok(schema.commands.includes(cmd));
  for (const flag of [
    "--once",
    "--from",
    "--report-path-prefix",
    "--pretty",
    "--lean",
    "-o",
    "--output-file",
    "--json-file",
    "--sarif-file",
  ]) {
    assert.ok(schema.global_flags.includes(flag));
    assert.ok(help.includes(flag));
  }
});

test(
  "watch reacts to edits, additions, removals and config changes",
  { timeout: 12000 },
  async (t) => {
    const { cwd, write } = project(t);
    const child = spawn(binary, ["watch", "-fjson", "--json-file", "saved.json"], { cwd });
    const done = once(child, "close");
    t.after(async () => {
      child.kill();
      await done;
    });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function next(count) {
      const row = await lines.next();
      assert.equal(row.done, false);
      assert.equal(JSON.parse(row.value).total_issues, count);
    }
    await next(1);
    write("main.blood", problem.replace("lost", "gone"));
    assert.match((await lines.next()).value, /gone/);
    write("main.blood", clean);
    await next(0);
    write("extra.blood", "namespace extra\npub fn unused() {}\n");
    await next(1);
    rmSync(join(cwd, "extra.blood"));
    await next(0);
    write("main.blood", problem);
    await next(1);
    write("blood-fallow.json", '{"rules":{"dead-private":"off"}}');
    await next(0);
  },
);

test("CI paths include the project folder on live runs and replay", (t) => {
  const { run, read } = project(t);
  const flags = ["--report-path-prefix", "packages/my app"];
  const annotations = run(
    1,
    ...flags,
    "-fgithub-annotations",
    "--json-file",
    "saved",
    "--sarif-file",
    "scan",
  );
  assert.match(annotations, /file=packages\/my app\/main.blood,/);
  const loc = JSON.parse(read("scan")).runs[0].results[0].locations[0];
  assert.equal(loc.physicalLocation.artifactLocation.uri, "packages/my%20app/main.blood");
  assert.equal(run(0, "report", "--from", "saved", "-fsarif"), read("scan"));
  assert.match(
    run(0, "report", "--from", "saved", "-fgithub-summary"),
    /packages\/my app\/main.blood:3/,
  );
  const [issue] = JSON.parse(run(1, ...flags, "-fcodeclimate"));
  assert.equal(issue.location.path, "packages/my app/main.blood");
  assert.equal(issue.fingerprint, JSON.parse(run(1, "-fjson")).findings[0].id);
  run(2, "--report-path-prefix", "../other", "-fcodeclimate");
});

test("Code Climate distinguishes findings that share a baseline ID", (t) => {
  const { run, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub trait One { fn go(a: A) -> bool }",
      "pub trait Two { fn go(a: A) -> bool }",
      "pub struct A {}",
      ...["One", "Two"].map(
        (name) =>
          "impl " +
          name +
          " for A { fn go(a: A) -> bool { if true { return true } else { false } } }",
      ),
      "pub fn main() {}",
    ].join("\n"),
  );
  const flags = ["health", "--max-cyclomatic", "1"];
  const [a, b] = JSON.parse(run(0, ...flags, "-fjson")).findings;
  assert.equal(a.id, b.id);
  const text = run(0, ...flags, "-fcodeclimate", "--json-file", "saved");
  const [x, y] = JSON.parse(text);
  assert.notEqual(x.fingerprint, y.fingerprint);
  assert.equal(run(0, "report", "--from=saved", "-fcodeclimate"), text);
});

test("output files cannot replace Blood source or manifests", (t) => {
  const { run, read } = project(t);
  const manifest = read("package.blood");
  run(2, "-o", "main.blood", "-fjson");
  run(2, "--json-file", "package.blood");
  run(2, "--sarif-file", "main.blood");
  assert.equal(read("main.blood"), problem);
  assert.equal(read("package.blood"), manifest);
});

test("help takes priority over report and watch options", (t) => {
  const { run } = project(t);
  const help = run(0, "--help");
  assert.equal(run(0, "watch", "--once", "--help"), help);
  assert.equal(run(0, "report", "--from", "missing", "--help"), help);
});

test(
  "watch retries primary output on the next change after a write error",
  { timeout: 10000 },
  async (t) => {
    const { cwd, write, read } = project(t);
    const folder = join(cwd, "out");
    mkdirSync(folder);
    const child = spawn(binary, ["watch", "-fjson", "-o", "out/result"], { cwd });
    const done = once(child, "close");
    t.after(async () => {
      child.kill();
      await done;
    });
    const errors = createInterface({ input: child.stderr })[Symbol.asyncIterator]();
    async function waitForFile() {
      for (;;) {
        try {
          return JSON.parse(read("out/result"));
        } catch (e) {
          if (e.code !== "ENOENT" || child.exitCode !== null || t.signal.aborted) throw e;
          await new Promise((wake) => setTimeout(wake, 25));
        }
      }
    }
    assert.equal((await waitForFile()).total_issues, 1);
    rmSync(folder, { recursive: true });
    write("main.blood", clean);
    assert.match((await errors.next()).value, /cannot write/);
    mkdirSync(folder);
    write("main.blood", problem.replace("lost", "again"));
    assert.match((await waitForFile()).findings[0].message, /again/);
  },
);

function git(cwd, ...args) {
  const identity = ["-c", "user.name=test", "-c", "user.email=test@example.invalid"];
  const result = spawnSync("git", [...identity, "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
}

test("a saved baseline cannot replace source, a manifest, settings or a link", (t) => {
  const { cwd, run, read, write } = project(t);
  write("cov.info", "SF:main.blood\nDA:2,1\nend_of_record\n");
  write("blood-fallow.json", '{"health":{"coverage":"cov.info"},"baseline":"base.json"}');
  write("other.json", "keep");
  symlinkSync("other.json", join(cwd, "link.json"));
  const files = ["main.blood", "package.blood", "blood-fallow.json", "cov.info", "other.json"];
  const before = files.map(read);
  for (const file of ["main.blood", "package.blood", "blood-fallow.json", "cov.info", "link.json"])
    run(2, "--no-baseline", "--save-baseline", file);
  assert.deepEqual(files.map(read), before);
  run(1, "--save-baseline", "base.json");
  run(0);
  run(1, "--baseline", "base.json", "--save-baseline", "base.json");
  write("blood-fallow.json", JSON.stringify({ baseline: join(cwd, "base.json") }));
  run(0, "--root", "../" + basename(cwd));
});

test("no command writes its output over a baseline, a coverage report or its own files", (t) => {
  const { cwd, run, read, write } = project(t);
  mkdirSync(join(cwd, ".git"));
  mkdirSync(join(cwd, ".claude"));
  write("cov.info", "SF:main.blood\nDA:2,1\nend_of_record\n");
  write("blood-fallow.json", '{"health":{"coverage":"cov.info"},"baseline":"base.json"}');
  write("base.json", '{"schema_version":1,"ids":[]}');
  write("AGENTS.md", "keep");
  write(".claude/settings.json", "{}");
  const files = ["cov.info", "base.json", "AGENTS.md", ".claude/settings.json"];
  const before = files.map(read);
  for (const args of [
    ["trace", "app.main"],
    ["inspect", "--file", "main.blood"],
    ["guard", "main.blood"],
    ["mutation", "--all", "--plan"],
    ["explain", "dead-private"],
    ["doctor"],
    ["schema"],
    ["fix", "--dry-run"],
  ]) {
    run(2, ...args, "-o", "base.json");
    run(2, ...args, "-o", "cov.info");
  }
  run(2, "init", "--guide", "-o", "AGENTS.md");
  run(2, "setup", "hooks", "claude", "-o", ".claude/settings.json");
  assert.deepEqual(files.map(read), before);
});

test("a missing output folder stops fix before it edits a file", (t) => {
  const { cwd, run, read, write } = project(t);
  write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
  run(2, "fix", "--plan", "plan.json", "-o", "missing/out");
  assert.equal(read("main.blood"), problem);
  run(2, "init", "-o", "missing/out");
  assert.equal(existsSync(join(cwd, "blood-fallow.json")), false);
  run(0, "fix", "--plan", "plan.json", "-o", "out");
  assert.equal(read("main.blood"), clean);
});

test("a reader that stops early does not change the gate result", (t) => {
  const { cwd } = project(t);
  // CI runners often ignore SIGPIPE, and then the write fails.
  const script = `trap '' PIPE; { sleep 0.3; "$0" "$@"; echo "exit $?" >&2; } | true; wait`;
  for (const [args, code] of [
    [[], 1],
    [["--report-only"], 0],
  ]) {
    const result = spawnSync("bash", ["-c", script, binary, ...args], { cwd, encoding: "utf8" });
    assert.equal(result.stderr, `exit ${code}\n`);
  }
});

test(
  "a failed write to stdout gives an error message",
  { skip: !existsSync("/dev/full") && "this system has no /dev/full" },
  (t) => {
    const { cwd } = project(t);
    const result = spawnSync("sh", ["-c", '"$0" > /dev/full', binary], { cwd, encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /blood-fallow: cannot .*write the output: No space left/);
  },
);

test("audit reports all findings of a project that the base does not have", (t) => {
  const { cwd, run } = project(t);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "base");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "project");
  const report = JSON.parse(run(1, "audit", "--base", "main~1", "-fjson"));
  assert.deepEqual(
    report.findings.map((f) => f.rule),
    ["dead-private"],
  );
  assert.equal(JSON.parse(run(0, "audit", "--base", "main", "-fjson")).total_issues, 0);
});

test("audit tells how to correct an unknown base and a clone without the common commit", (t) => {
  const { cwd, run } = project(t);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "one");
  const message = (base) => JSON.parse(run(2, "audit", "--base", base, "-fjson")).message;
  assert.match(message("origin/main"), /does not know the commit `origin\/main`; fetch it/);
  git(cwd, "checkout", "-q", "--orphan", "other");
  git(cwd, "commit", "-q", "-m", "two");
  assert.match(message("main"), /no common commit.*git fetch --unshallow/);
});

test("a setting with a spelling error stops the run", (t) => {
  const { run, write } = project(t);
  for (const [config, name] of [
    ['{"ignored":["*"]}', "ignored"],
    ['{"health":{"maxCyclomatc":1}}', "maxCyclomatc"],
    ['{"duplication":{"minToken":1}}', "minToken"],
    ['{"boundaries":[{"from":"a","deny":[],"because":"b"}]}', "because"],
  ]) {
    write("blood-fallow.json", config);
    const { message } = JSON.parse(run(2, "-fjson"));
    assert.ok(message.includes("there is no setting `" + name + "`; use "), message);
  }
  write("blood-fallow.json", '{"health":{"maxCyclomatic":"x"}}');
  assert.match(
    JSON.parse(run(2, "-fjson")).message,
    /expected .* for `maxCyclomatic` at byte \d+$/,
  );
  write("blood-fallow.json", '{"$schema":"x","rules":{"dead-private":"off"}}');
  run(0);
});

test("a baseline with another schema version stops the run", (t) => {
  const { run, write } = project(t);
  write("base.json", '{"schema_version":2,"ids":[]}');
  assert.match(JSON.parse(run(2, "--baseline", "base.json", "-fjson")).message, /schema version 2/);
});
