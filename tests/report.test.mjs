import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

import { assertValidSchema, extractOutputSchema } from "../scripts/lib/json-schema-lite.mjs";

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
  const write = (file, value) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), value);
  };
  const read = (file) => readFileSync(join(cwd, file), "utf8");
  write("package.blood", 'Package { name: "app", entry: "app.main" }');
  write("main.blood", problem);
  function spawned(status, args, options) {
    const result = spawnSync(binary, args, { cwd, encoding: "utf8", timeout: 5000, ...options });
    assert.ifError(result.error);
    assert.equal(result.status, status, args.join(" ") + "\n" + result.stderr);
    return result;
  }
  const run = (status, ...args) => spawned(status, args).stdout;
  return { cwd, write, read, run, spawned };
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
  symlinkSync("other.json", join(cwd, ".link.json"));
  const files = ["main.blood", "package.blood", "blood-fallow.json", "cov.info", "other.json"];
  const before = files.map(read);
  for (const file of ["main.blood", "package.blood", "blood-fallow.json", "cov.info", ".link.json"])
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

test("a reader that stops early does not change the gate result", async (t) => {
  const { cwd } = project(t);
  const pipeDir = mkdtempSync(join(tmpdir(), "blood-fallow-pipe-"));
  const fifoPath = join(pipeDir, "closed.fifo");
  const mk = spawnSync("mkfifo", [fifoPath], { encoding: "utf8" });
  assert.equal(mk.status, 0, `mkfifo failed: ${mk.stderr}`);

  // Open both ends non-blocking, then close the reader so writes hit a real
  // broken kernel pipe (no SO_NOSIGPIPE) under default SIGPIPE disposition.
  const readFd = openSync(fifoPath, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK);
  const writeFd = openSync(fifoPath, fsConstants.O_WRONLY | fsConstants.O_NONBLOCK);
  closeSync(readFd);

  const runWithSocket = (args, stdio) =>
    new Promise((resolveRun, rejectRun) => {
      const child = spawn(binary, args, { cwd, stdio });
      let stderr = "";
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("error", rejectRun);
      child.on("close", (code, signal) => resolveRun({ code, signal, stderr }));
    });

  const openClosedPeer = async (name) => {
    const sockPath = join(pipeDir, name);
    const server = createServer((conn) => conn.destroy());
    await new Promise((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(sockPath, resolveListen);
    });
    const client = connect({ path: sockPath, allowHalfOpen: true });
    await once(client, "end");
    return {
      client,
      close: () =>
        new Promise((resolveClose) => {
          client.destroy();
          server.close(() => resolveClose());
        }),
    };
  };

  try {
    // Prove the FIFO actually terminates an unprotected writer with SIGPIPE.
    const control = spawnSync("/bin/echo", ["probe"], {
      stdio: ["ignore", writeFd, "pipe"],
      encoding: "utf8",
    });
    assert.equal(control.signal, "SIGPIPE");

    for (const [args, code] of [
      [[], 1],
      [["--report-only"], 0],
      [["watch", "--once", "-fjson"], 1],
      [["--help"], 0],
    ]) {
      const result = spawnSync(binary, args, {
        cwd,
        stdio: ["ignore", writeFd, "pipe"],
        encoding: "utf8",
      });
      assert.equal(result.signal, null);
      assert.equal(result.status, code);
      assert.equal(result.stderr, "");
    }
    const errPipe = spawnSync(binary, ["none"], {
      cwd,
      stdio: ["ignore", "ignore", writeFd],
      encoding: "utf8",
    });
    assert.equal(errPipe.signal, null);
    assert.equal(errPipe.status, 2);

    // Also verify EPIPE handling when SIGPIPE is suppressed on the stream.
    const closedStdout = await openClosedPeer("stdout.sock");
    try {
      for (const [args, code] of [
        [[], 1],
        [["--report-only"], 0],
        [["watch", "--once", "-fjson"], 1],
        [["--help"], 0],
      ]) {
        const result = await runWithSocket(args, ["ignore", closedStdout.client, "pipe"]);
        assert.equal(result.signal, null);
        assert.equal(result.code, code);
        assert.equal(result.stderr, "");
      }
    } finally {
      await closedStdout.close();
    }
  } finally {
    closeSync(writeFd);
    rmSync(pipeDir, { recursive: true, force: true });
  }
});

test("a character that Blood does not accept is a problem and hides no definition", (t) => {
  const { run, write } = project(t);
  for (const character of ["\0", "\u00a0", "#"]) {
    write("main.blood", clean + character + "priv fn lost() {}\n");
    const rows = run(1, "-fcompact");
    assert.match(
      rows,
      /^main\.blood:3: parse-error: Blood does not accept a character on this line$/m,
    );
    assert.match(rows, /nothing uses function `app\.lost`/);
  }
  write("main.blood", clean + "/* note */\n");
  assert.match(run(1, "-fcompact"), /^main\.blood:3: parse-error/m);
});

test("white space and a first line for an interpreter hide no definition", (t) => {
  const { run, write } = project(t);
  const lost = "priv fn lost() {}\n";
  for (const text of [
    clean + "\f" + lost,
    clean + "\v" + lost,
    "namespace app\rpub fn main() {}\r" + lost,
    clean + "// note\r" + lost,
    '#!/usr/bin/env -S blood run "{\n' + clean + lost,
  ]) {
    write("main.blood", text);
    assert.match(run(1, "-fcompact"), /^main\.blood:\d: dead-private: .*`app\.lost`\n$/);
  }
  // The name in the string ends before the letter that is not ASCII.
  write("main.blood", 'namespace app\npub fn main() -> str { "$Aé" }\npriv const A: u64 = 1\n');
  assert.equal(run(0, "-fcompact"), "");
});

test("each file that blood-fallow reads can start with a byte order mark", (t) => {
  const { cwd, run, read, write } = project(t);
  const mark = "\ufeff";
  write("lines.info", mark + "SF:main.blood\nDA:2,1\nend_of_record\n");
  run(1, "health", "--coverage", "lines.info", "--max-crap", "1", "--fail-on-findings");
  const preview = run(0, "fix", "--dry-run", "-fjson");
  write("saved.json", mark + run(1, "-fjson"));
  assert.match(run(0, "report", "--from", "saved.json"), /app\.lost/);
  run(1, "--save-baseline", "base.json");
  write("base.json", mark + read("base.json"));
  run(0, "--baseline", "base.json");
  write("blood-fallow.json", mark + '{"rules":{"dead-private":"warn"}}');
  run(0);
  rmSync(join(cwd, "blood-fallow.json"));
  mkdirSync(join(cwd, ".claude"));
  write(".claude/settings.json", mark + '{"model":"x"}');
  run(0, "setup", "hooks", "claude");
  const settings = read(".claude/settings.json");
  assert.ok(settings.startsWith(mark + "{") && settings.includes("blood-fallow setup hooks run"));
  assert.equal(JSON.parse(settings.slice(1)).model, "x");
  write("plan.json", mark + preview);
  run(0, "fix", "--plan", "plan.json");
  assert.equal(read("main.blood"), clean);
});

test(
  "doctor reports a source file that the system refuses to read",
  { skip: process.getuid?.() === 0 && "root can read each file" },
  (t) => {
    const { cwd, run, write } = project(t);
    write("secret.blood", clean);
    chmodSync(join(cwd, "secret.blood"), 0);
    assert.match(
      run(2, "doctor"),
      /^\[error\] project: cannot read the file secret\.blood: Permission denied$/m,
    );
  },
);

test("each command refuses the options that cannot change its result", (t) => {
  const { run } = project(t);
  for (const [option, ...commands] of [
    ["--coverage=x", "architecture", "dead-code", "duplication", "security", "audit"],
    ["--max-crap=9", "architecture", "dead-code", "duplication", "security"],
    ["--mode=loose", "architecture", "dead-code", "security"],
    ["--near", "architecture", "dead-code", "health", "security", "fix"],
    ["--no-baseline", "audit", "fix"],
    ["--all", "fix", "flags", "doctor"],
    ["--skipped", "fix", "health"],
    ["--ci", "schema", "mutation"],
    ["--config=x", "report", "init", "setup", "schema"],
  ])
    for (const command of commands)
      assert.match(
        JSON.parse(run(2, command, option, "-fjson")).message,
        new RegExp(`^\`${option.split("=")[0]}\` does not apply to \`${command}\`; it applies to `),
      );
  // A script can give these options to each command.
  const common = ["--root=.", "--quiet", "-fjson", "-o", "out.json"];
  for (const command of ["dead-code", "architecture", "duplication", "health", "security"])
    run(command === "dead-code" ? 1 : 0, command, ...common);
  for (const args of [
    ["flags"],
    ["schema"],
    ["trace", "app.main"],
    ["explain", "dead-public"],
    ["setup", "hooks", "--status"],
  ])
    run(0, ...args, ...common);
});

test(
  "a failed write to stdout gives an error message",
  { skip: !existsSync("/dev/full") && "this system has no /dev/full" },
  (t) => {
    const { cwd } = project(t);
    const fd = openSync("/dev/full", "w");
    try {
      const result = spawnSync(binary, [], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", fd, "pipe"],
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /blood-fallow: cannot .*write the output: No space left/);
    } finally {
      closeSync(fd);
    }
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

test("a selection without a name stops the run", (t) => {
  const { run } = project(t);
  for (const args of [
    ["dead-code", "--only-rules", ""],
    ["dead-code", "--only-rules="],
    ["dead-code", "--only-rules", " , "],
    ["fix", "--dry-run", "--only-rules="],
    ["--only-analyses="],
    ["--only-analyses", ","],
  ])
    assert.match(JSON.parse(run(2, ...args, "-fjson")).message, /has no names/);
  // An empty list skips nothing.
  run(1, "dead-code", "--skip-rules", "");
});

test(
  "a folder without read permission fails the gate, but the other files get their checks",
  { skip: process.getuid?.() === 0 && "root can read each folder" },
  (t) => {
    const { cwd, run, write, spawned } = project(t);
    const folder = join(cwd, "data");
    mkdirSync(folder);
    write("data/x.blood", "namespace app.x\npub fn go() { app.lost() }\n");
    chmodSync(folder, 0);
    try {
      const { stdout, stderr } = spawned(1, ["-fjson"]);
      assert.match(stderr, /cannot list the folder data: Permission denied/);
      assert.deepEqual(
        JSON.parse(stdout).findings.map((f) => [f.rule, f.location.path]),
        [["parse-error", "data/"]],
      );
      run(1, "dead-code", "--only-rules", "test-only");
      run(0, "--report-only");
      run(2, "mutation", "--all", "--plan");
      run(2, "doctor");
      // The folder can have a use of `lost`.
      assert.deepEqual(JSON.parse(run(0, "fix", "--dry-run", "-fjson")).fixes, []);
      assert.match(spawned(0, ["trace", "app.lost"]).stderr, /cannot list the folder data/);
      write("blood-fallow.json", '{"ignore":["data/*"]}');
      run(0, "dead-code", "--only-rules", "test-only");
      write("blood-fallow.json", "{}");
      // The package does not load files from this folder.
      mkdirSync(join(cwd, "src"));
      write("package.blood", 'Package { name: "app", entry: "app.main", src: "src" }');
      write("src/main.blood", clean);
      assert.equal(spawned(0, []).stderr, "");
    } finally {
      chmodSync(folder, 0o700);
    }
  },
);

test(
  "a source file that the system refuses to read fails the gate without wrong findings",
  { skip: process.getuid?.() === 0 && "root can read each file" },
  (t) => {
    const { cwd, run, read, write, spawned } = project(t);
    const branches = Array.from({ length: 8 }, (_, i) => `    if a == ${i} { return ${i} }\n`);
    const copy = (name) =>
      `priv fn ${name}(a: u64) -> u64 {\n${branches.join("")}    std.sys.Env.var("HOME")\n    a\n}\n`;
    write(
      "package.blood",
      `Package { name: "app", entry: "app.main", deps: [Dep { name: "kit" }], caps: [.Env, .Net] }`,
    );
    write("main.blood", clean + copy("lost") + "priv fn T.own() {}\n");
    write(
      "z.blood",
      "namespace app\n// fallow-ignore-next-line dead-public\npub fn kept() {}\n" + copy("lost2"),
    );
    write("secret.blood", "namespace app.s\npub fn main() { app.lost(1); kit.run() }\n");
    write("saved.json", '{"schema_version":1,"ids":[]}');
    // Neither the unused dependency nor the comment is wrong when the file is readable.
    const before = new Set(JSON.parse(run(1, "-fjson")).findings.map((f) => f.rule));
    assert.ok(!before.has("unused-dependency") && !before.has("stale-suppression"));
    const file = join(cwd, "secret.blood");
    chmodSync(file, 0);
    try {
      const { stdout, stderr } = spawned(1, ["-fjson", "--max-crap", "20"]);
      assert.match(stderr, /cannot read the file secret\.blood: Permission denied/);
      const { findings, exit_code: code } = JSON.parse(stdout);
      assert.equal(code, 1);
      assert.deepEqual(
        findings.map((f) => [f.rule, f.location.path]),
        [
          ["parse-error", "secret.blood"],
          ["dead-private", "main.blood"],
          ["code-duplication", "main.blood"],
        ],
      );
      // Only its own file can name `T.own`.
      assert.match(findings[1].message, /`app\.T\.own`/);
      for (const args of [["duplication"], ["architecture"], ["dead-code"], ["health"]])
        assert.match(run(1, ...args, "-fcompact"), /^secret\.blood:1: parse-error: /);
      const { findings: risks } = JSON.parse(run(1, "security", "--candidates", "-fjson"));
      assert.deepEqual(
        risks.map((f) => f.rule),
        ["parse-error"],
      );
      // A baseline cannot make the run look clean.
      run(1, "dead-code", "--save-baseline", "saved.json");
      assert.equal(JSON.parse(read("saved.json")).ids.length, 1);
      assert.match(run(1, "dead-code", "--baseline", "saved.json", "-fcompact"), /parse-error/);
      run(0, "--report-only");
      assert.equal(JSON.parse(run(0, "fix", "--dry-run", "-fjson")).plan.files.length, 0);
      for (const args of [
        ["mutation", "--all", "--plan"],
        ["inspect", "--file", "secret.blood"],
      ])
        assert.match(spawned(2, args).stderr, /cannot read the file secret\.blood/);
      assert.match(run(0, "trace", "app.lost"), /could not read can use it/);
      assert.match(spawned(0, ["flags"]).stderr, /cannot read the file secret\.blood/);
      write("blood-fallow.json", '{"ignore":["secret.blood"]}');
      assert.match(spawned(0, ["architecture"]).stderr, /cannot read the file secret\.blood/);
    } finally {
      chmodSync(file, 0o600);
    }
  },
);

test(
  "an unread file hides no findings of a package that it cannot use",
  { skip: process.getuid?.() === 0 && "root can read each file" },
  (t) => {
    const { cwd, run, write } = project(t);
    rmSync(join(cwd, "package.blood"));
    rmSync(join(cwd, "main.blood"));
    write("workspace.blood", 'Workspace { members: ["a", "b", "c"] }');
    for (const [name, deps] of [
      ["a", 'Dep { name: "b", source: .Path { path: "../b" } }'],
      ["b", ""],
      ["c", ""],
    ]) {
      mkdirSync(join(cwd, name));
      write(
        name + "/package.blood",
        `Package { name: "${name}", entry: "${name}.main", deps: [${deps}] }`,
      );
      write(name + "/m.blood", `namespace ${name}\npub fn main() {}\npub fn spare() {}\n`);
    }
    write("a/x.blood", "namespace a.x\npub fn go() { b.spare() }\n");
    chmodSync(join(cwd, "a/x.blood"), 0);
    const rows = run(1, "dead-code", "-fcompact").trim().split("\n");
    assert.deepEqual(
      rows.map((row) => row.split(": ").slice(0, 2).join(" ")),
      ["a/x.blood:1 parse-error", "c/m.blood:3 dead-public"],
    );
  },
);

test("a link or a name that Blood does not load is a problem and hides no use", (t) => {
  const { cwd, run, write, spawned } = project(t);
  const other = project(t);
  other.write("main.blood", "namespace app.x\npub fn main() { app.lost() }\n");
  mkdirSync(join(cwd, "src"));
  write("package.blood", 'Package { name: "app", entry: "app.main", src: "src" }');
  write("src/main.blood", problem);
  // The package does not load this folder.
  symlinkSync(other.cwd, join(cwd, "docs"));
  assert.equal(spawned(1, []).stderr, "");
  const links = [
    ["file.blood", "main.blood", "src/file.blood"],
    ["none.blood", "nothing", "src/none.blood"],
    ["dir", "", "src/dir/"],
    ["notes.txt", "main.blood", "src/notes.txt"],
  ];
  for (const [name, target, path] of links) {
    symlinkSync(join(other.cwd, target), join(cwd, "src", name));
    assert.match(spawned(1, []).stderr, /it is a symbolic link, which Blood does not load/);
    assert.deepEqual(
      JSON.parse(run(1, "-fjson")).findings.map((f) => [f.rule, f.location.path]),
      [["parse-error", path]],
    );
    rmSync(join(cwd, "src", name));
  }
  // Blood does not search a hidden name.
  symlinkSync("main.blood", join(cwd, "src/.notes.txt"));
  assert.match(run(1, "-fcompact"), /dead-private/);
});

test(
  "a source name that is not UTF-8 is a problem",
  { skip: process.platform === "darwin" && "macOS accepts only UTF-8 names" },
  (t) => {
    const { cwd, run } = project(t);
    writeFileSync(
      Buffer.concat([Buffer.from(join(cwd, "q")), Buffer.from([0xff]), Buffer.from(".blood")]),
      clean,
    );
    assert.match(run(1, "-fcompact"), /^q\ufffd\.blood:1: parse-error: .*not UTF-8 text/);
  },
);

const onlyUtf8 = process.platform === "darwin" && "macOS accepts only UTF-8 names";
const bytes = (cwd, name) => Buffer.concat([Buffer.from(cwd + "/"), Buffer.from(name, "latin1")]);

test(
  "mutation names a file that its copy leaves out, also with --quiet",
  { skip: onlyUtf8 },
  (t) => {
    const { cwd, spawned, write } = project(t);
    write("main.blood", clean + "pub fn f(a: u64) -> bool { a > 1 }\n");
    writeFileSync(bytes(cwd, "a\xff"), "");
    const args = ["mutation", "--all", "--max-mutants=1", "--quiet"];
    const { stderr } = spawned(0, args, { timeout: 60000 });
    assert.match(stderr, /^the copy has no .*a\ufffd, because its name is not UTF-8 text\n$/);
  },
);

test("mutation does not read a workspace in the folder for temporary files", (t) => {
  const { cwd, spawned, write } = project(t);
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  const code = "pub fn f(a: u64) -> bool { a > 1 }\n";
  write("app/main.blood", clean + code + 'test "works" { assert f(5) }\n');
  write("temporary/workspace.blood", Buffer.from([0xff]));
  const env = { ...process.env, TMPDIR: join(cwd, "temporary") };
  const args = ["mutation", "--all", "--max-mutants=1", "--root=app"];
  const { stdout } = spawned(1, args, { env, timeout: 60000 });
  assert.match(stdout, /1 survived/);
});

test("mutation stops for a damaged file that gets no mutants", (t) => {
  const { spawned, write } = project(t);
  for (const main of [clean, clean + "pub fn f(a: u64) -> bool { a > 1 }\n"]) {
    write("main.blood", main);
    write("main_tests.blood", Buffer.from("namespace app\n// \xff\n", "latin1"));
    for (const more of [[], ["--plan"]])
      assert.match(
        spawned(2, ["mutation", "--all", ...more]).stderr,
        /main_tests\.blood is not UTF-8/,
      );
    write("main_tests.blood", "namespace app\n)\n");
    assert.match(spawned(2, ["mutation", "--all"]).stderr, /cannot read main_tests\.blood:2/);
  }
});

test("an argument that is not UTF-8 does not select another file", { skip: onlyUtf8 }, (t) => {
  const { cwd, write } = project(t);
  write("c\ufffd", '{"rules":{"dead-private":"off"}}');
  writeFileSync(bytes(cwd, "c\xff"), "{}");
  // Node cannot pass such an argument, so the shell makes it.
  const script = `"$BINARY" --config "$(printf 'c\\377')" "$@"`;
  const run = (...more) =>
    spawnSync("sh", ["-c", script, "sh", ...more], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, BINARY: binary },
    });
  const human = run();
  assert.equal(human.status, 2);
  assert.equal(human.stdout, "");
  assert.match(human.stderr, /an argument is not UTF-8 text/);
  const json = run("-fjson");
  assert.equal(json.status, 2);
  assert.equal(JSON.parse(json.stdout).exit_code, 2);
});

test(
  "the Git history of a name that is not UTF-8 goes to no other file",
  { skip: onlyUtf8 },
  (t) => {
    const { cwd, run, spawned, write } = project(t);
    write("a\ufffd.blood", "namespace app.a\npub fn f() {}\n");
    writeFileSync(bytes(cwd, "a\xff.blood"), "namespace app.b\n\n\n\n\n");
    git(cwd, "init", "-q", "-b", "main");
    git(cwd, "add", ".");
    git(cwd, "commit", "-q", "-m", "one");
    rmSync(bytes(cwd, "a\xff.blood"));
    const args = ["health", "--hotspots", "--min-commits=1", "-fjson"];
    const spot = JSON.parse(run(0, ...args)).hotspots.find((h) => h.path === "a\ufffd.blood");
    assert.deepEqual([spot.commits, spot.lines_added], [1, 2]);
    git(cwd, "commit", "-q", "-a", "-m", "two");
    // Git tells only about a new file with the damaged name.
    write("a\ufffd.blood", "namespace app.a\npub fn f(a: u64) -> bool { a > 1 }\n");
    const script = `#!/bin/sh\n[ "$1" = ls-files ] && printf 'a\\377.blood\\0'\n[ "$1" != diff ] && echo 0\nexit 0\n`;
    write("bin/git", script);
    chmodSync(join(cwd, "bin/git"), 0o755);
    const env = { ...process.env, PATH: `${join(cwd, "bin")}:${process.env.PATH}` };
    const plan = (...more) => spawned(0, ["mutation", "--plan", ...more, "-fjson"], { env }).stdout;
    assert.match(plan("--all"), /"operator"/);
    assert.doesNotMatch(plan("--base", "main"), /"operator"/);
  },
);

test("a repeated rule or manifest field stops the run", (t) => {
  const { run, write } = project(t);
  const message = (...args) => JSON.parse(run(2, ...args, "-fjson")).message;
  write("blood-fallow.json", '{"rules":{"dead-private":"error","dead-private":"off"}}');
  assert.match(message(), /the rule `dead-private` occurs twice/);
  write("blood-fallow.json", "{}");
  for (const more of [
    'entry: "app.lost"',
    'deps: [Dep { name: "a", name: "b", source: .Path { path: "x" } }]',
  ]) {
    write("package.blood", `Package { name: "app", entry: "app.main",\n${more} }`);
    assert.match(
      message("fix", "--dry-run"),
      /package\.blood:2: the field `(entry|name)` occurs twice/,
    );
  }
  // Two entries of a list can have the same fields.
  const dep = (name) => `Dep { name: "${name}", source: .Path { path: "../${name}" } }`;
  write("package.blood", `Package { name: "app", deps: [${dep("a")}, ${dep("b")}] }`);
  run(1);
});

test("report refuses an exit code that its gates contradict, and a score out of range", (t) => {
  const { run, write } = project(t);
  const replay = (status, saved) => {
    write("saved.json", JSON.stringify(saved));
    run(status, "report", "--from", "saved.json");
  };
  const failed = JSON.parse(run(1, "-fjson"));
  replay(2, { ...failed, exit_code: 0 });
  const advice = JSON.parse(run(0, "-fjson", "--report-only"));
  replay(0, advice);
  replay(2, { ...advice, exit_code: 1 });
  const health = JSON.parse(run(0, "health", "-fjson"));
  replay(0, health);
  health.file_scores[0].maintainability_index = -1;
  replay(2, health);
});

test("report refuses gates that its findings contradict, and repeated members", (t) => {
  const { run, write } = project(t);
  const replay = (status, text) => {
    write("saved.json", text);
    run(status, "report", "--from", "saved.json");
  };
  const text = run(1, "-fjson");
  replay(0, text);
  const failed = JSON.parse(text);
  failed.exit_code = 0;
  Object.assign(failed.gate_outcomes["dead-code"], { status: "pass", observed: 0 });
  replay(2, JSON.stringify(failed));
  const gate = '"dead-code":{"status":"pass","enforced":true,"observed":0,"threshold":0}';
  const twice = text.replace('"exit_code":1', '"exit_code":0');
  replay(2, twice.replace('"gate_outcomes":{', `"gate_outcomes":{${gate},`));
  replay(2, text.replace('"exit_code":1', '"exit_code":1,"exit_code":1'));
  const extra = JSON.parse(text);
  extra.gate_outcomes.architecture = { status: "fail", enforced: true, observed: 1, threshold: 0 };
  replay(2, JSON.stringify(extra));
  // `--top` hides the finding, and the gate still counts it.
  write("blood-fallow.json", '{"rules":{"high-crap-score":"error"}}');
  const top = run(1, "health", "--max-crap=1", "--top=0", "-fjson");
  replay(0, top);
  const hidden = JSON.parse(top);
  hidden.exit_code = 0;
  Object.assign(hidden.gate_outcomes.health, { status: "pass", observed: 0 });
  replay(2, JSON.stringify(hidden));
  write("blood-fallow.json", "{}");
  write("main.blood", problem + "pub fn more() {}\n");
  const all = run(1, "health", "--max-crap=1", "--top=0", "--fail-on-findings", "-fjson");
  replay(0, all);
  // A gate counts all findings or only the errors, but not one of the warnings.
  const some = JSON.parse(all);
  assert.ok(some.gate_outcomes.health.observed > 1);
  some.gate_outcomes.health.observed = 1;
  replay(2, JSON.stringify(some));
  // The sum of these numbers does not fit in 64 bits.
  const large = all
    .replace(/"total_issues":\d+/, '"total_issues":18446744073709551615')
    .replaceAll(/"observed":\d+/g, '"observed":9223372036854775808')
    .replaceAll('"status":"pass"', '"status":"fail"');
  replay(2, large);
  replay(0, run(1, "health", "--max-crap=1", "--fail-on-findings", "-fjson"));
  // Only `health` can have findings that the report does not show.
  const swapped = JSON.parse(
    run(1, "health", "--max-crap=1", "--top=0", "--fail-on-findings", "-fjson"),
  );
  const gates = swapped.gate_outcomes;
  [gates.health, gates.parse] = [gates.parse, gates.health];
  replay(2, JSON.stringify(swapped));
  // Without the summary, two errors are also too many for one hidden finding and two warnings.
  write("main.blood", clean + "pub fn a() {}\npub fn b() {}\n");
  const three = JSON.parse(
    run(1, "health", "--max-crap=1", "--top=2", "--fail-on-findings", "-fjson"),
  );
  delete three.summary;
  replay(0, JSON.stringify(three));
  three.gate_outcomes.health.observed = 2;
  replay(2, JSON.stringify(three));
  // The visible warning of `parse` does not take the place of the hidden error of `health`.
  write("main.blood", clean);
  write("bad.blood", Buffer.from("namespace app\n// \xff\n", "latin1"));
  write("blood-fallow.json", '{"rules":{"parse-error":"warn","high-crap-score":"error"}}');
  const mixed = run(1, "health", "--max-crap=1", "--top=0", "-fjson");
  replay(0, mixed);
  const moved = JSON.parse(mixed);
  const { health, parse } = moved.gate_outcomes;
  Object.assign(moved.gate_outcomes, { health: parse, parse: health });
  replay(2, JSON.stringify(moved));
});

test("report refuses two rows for one untested export", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npub fn main() { f() }\npub fn f() {}\n");
  const saved = JSON.parse(run(0, "health", "--coverage-gaps", "-fjson"));
  const { exports } = saved.coverage_gaps;
  assert.equal(exports.length, 2);
  write("saved.json", JSON.stringify(saved));
  run(0, "report", "--from", "saved.json");
  exports[1] = exports[0];
  write("saved.json", JSON.stringify(saved));
  run(2, "report", "--from", "saved.json");
});

test("report refuses untested exports in more files than it has", (t) => {
  const { run, write } = project(t);
  write(
    "main.blood",
    'namespace app\npub fn main() { foo()\n bar() }\npub fn foo() {}\npub fn bar() {}\ntest "calls" { foo() }\n',
  );
  const saved = JSON.parse(run(0, "health", "--coverage-gaps", "-fjson"));
  assert.equal(saved.coverage_gaps.exports.length, 2);
  write("saved.json", JSON.stringify(saved));
  run(0, "report", "--from", "saved.json");
  // The project has one file.
  const { summary } = saved.coverage_gaps;
  Object.assign(summary, { runtime_files: 2, covered_files: 2 });
  write("saved.json", JSON.stringify(saved));
  run(2, "report", "--from", "saved.json");
  Object.assign(summary, { runtime_files: 1, covered_files: 1 });
  saved.coverage_gaps.exports[1].path = "other.blood";
  write("saved.json", JSON.stringify(saved));
  run(2, "report", "--from", "saved.json");
});

test("report refuses each health number that has no text", (t) => {
  const { run, write } = project(t);
  write(
    "main.blood",
    clean + "pub fn f(a: u64) -> bool { a > 1 }\npriv fn gone() {}\npriv fn lost() {}\n",
  );
  const args = ["health", "--targets", "--coverage-gaps", "--file-scores", "-fjson"];
  const text = run(0, ...args);
  const replay = (status, change) => {
    const saved = JSON.parse(text);
    change(saved);
    write("saved.json", JSON.stringify(saved));
    run(status, "report", "--from", "saved.json");
  };
  replay(0, () => {});
  replay(2, (saved) => (saved.targets[0].priority = -1));
  replay(2, (saved) => (saved.targets[0].efficiency = 101));
  replay(2, (saved) => (saved.coverage_gaps.summary.file_coverage_pct = 105));
  replay(2, (saved) => (saved.coverage_gaps.summary.file_coverage_pct = 99));
  replay(2, (saved) => (saved.file_scores[0].complexity_density = 1e18));
  replay(2, (saved) => (saved.coverage_gaps.summary.untested_files += 1));
  replay(2, (saved) => (saved.coverage_gaps.summary.untested_exports += 1));
  replay(2, (saved) => {
    const { summary } = saved.coverage_gaps;
    summary.covered_files = summary.runtime_files;
    summary.file_coverage_pct = 100;
  });
  replay(2, (saved) => (saved.coverage_gaps.exports[0].line = 0));
  replay(2, (saved) => (saved.coverage_gaps.files[0].value_export_count += 1));
  replay(2, (saved) => (saved.sections[0] = "file_score"));
  replay(2, (saved) => saved.file_scores.push(saved.file_scores[0]));
  replay(2, (saved) => saved.targets.push(saved.targets[0]));
  replay(2, (saved) => {
    const gaps = saved.coverage_gaps;
    gaps.files.push(gaps.files[0]);
    gaps.summary.untested_files += 1;
    gaps.summary.runtime_files += 1;
    gaps.summary.file_coverage_pct = 0;
  });
  replay(2, (saved) => (saved.sections = ["score"]));
  replay(2, (saved) => delete saved.sections);
  replay(2, (saved) => saved.sections.push("score"));
  const factor = (metric, value) => (saved) =>
    (saved.targets[0].factors[0] = { ...saved.targets[0].factors[0], metric, value });
  replay(0, factor("hotspot_score", 100));
  replay(2, factor("hotspot_score", 101));
  replay(2, (saved) => (saved.coverage.files_matched = saved.coverage.files_total + 1));
  replay(2, (saved) => (saved.targets[0].factors[0].value = -1));
  replay(2, (saved) => {
    saved.targets[0].factors.find((f) => f.metric === "dead_code_ratio").value = 2;
  });
  // The decoder has a default for these members, but the schema needs them.
  replay(2, (saved) => delete saved.coverage_gaps.summary.file_coverage_pct);
  replay(2, (saved) => delete saved.file_scores[0].maintainability_index);
});

test("doctor and mutation accept a damaged file that Blood does not load", (t) => {
  const { cwd, run, write } = project(t);
  const accepts = () => {
    run(0, "doctor", "--root=app");
    assert.match(run(0, "mutation", "--plan", "--all", "--root=app"), /4 mutants/);
  };
  write("app/main.blood", clean + "pub fn f(a: u64) -> bool { a > 1 }\n");
  write("app/bad_tests.blood", Buffer.from("namespace app\n// \xff\n", "latin1"));
  const manifest = (more) => write("app/package.blood", `Package { name: "app"${more} }`);
  const batch = (files) => `, batches: [Batch { name: "main", include: [${files}] }]`;
  manifest(batch('"main.blood"'));
  accepts();
  manifest(batch('"main.blood", "bad_tests.blood"'));
  run(2, "doctor", "--root=app");
  run(2, "mutation", "--plan", "--all", "--root=app");
  // Without a batch in the list, Blood loads each file.
  manifest(", batches: []");
  run(2, "doctor", "--root=app");
  run(2, "mutation", "--plan", "--all", "--root=app");
  // The patterns start at the workspace.
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app"] }');
  manifest(', unloaded: ["app/bad_tests.blood"]');
  accepts();
  manifest("");
  run(2, "doctor", "--root=app");
});

test("doctor and mutation read all files that Blood loads for a member", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("app/main.blood", clean + "pub fn f(a: u64) -> bool { a > 1 }\n");
  write("app/package.blood", 'Package { name: "app", unloaded: ["app/fixture.blood"] }');
  write("lib/package.blood", 'Package { name: "lib" }');
  write("lib/lib.blood", "namespace lib\n");
  const damaged = Buffer.from("namespace app\n// \xff\n", "latin1");
  const both = (status) => {
    run(status, "doctor", "--root=app");
    run(status, "mutation", "--plan", "--all", "--root=app");
  };
  write("app/fixture.blood", damaged);
  both(0);
  // The pattern names no file in the folder `app/app`.
  write("app/app/fixture.blood", damaged);
  both(2);
  rmSync(join(cwd, "app/app"), { recursive: true });
  // Blood loads all members, also without a dependency on them.
  write("lib/lib.blood", damaged);
  both(2);
  write("lib/lib.blood", "namespace lib\n)\n");
  run(2, "mutation", "--plan", "--all", "--root=app");
  write("lib/lib.blood", "namespace lib\n");
  write("lib/package.blood", "Package { name: lib }");
  both(2);
  // Blood reads a project outside the list on its own.
  write("workspace.blood", 'Workspace { members: ["lib"] }');
  write("app/package.blood", 'Package { name: "app", unloaded: ["fixture.blood"] }');
  both(0);
});

/// A member with a pattern that starts at the workspace. Without the workspace, it selects the other file.
function member(t) {
  const made = project(t);
  const { cwd, write } = made;
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("ws/workspace.blood", 'Workspace { members: ["app"] }');
  write(
    "ws/app/package.blood",
    'Package { name: "app", entry: "app.main", unloaded: ["./app/fixture.blood"] }',
  );
  write("ws/app/main.blood", clean);
  write("ws/app/fixture.blood", "namespace app\n");
  return made;
}

test("audit reads the workspace of a member also in the base version", (t) => {
  const { cwd, run, write } = member(t);
  write("ws/app/app/fixture.blood", "namespace app\npriv fn lost() {}\n");
  // The workspace is in the repository, at its top, and around it.
  for (const repository of [".", "ws", "ws/app"]) {
    const top = join(cwd, repository);
    git(top, "init", "-q", "-b", "main");
    git(top, "add", ".");
    git(top, "commit", "-q", "-m", "one");
    const text = run(0, "audit", "--base=HEAD", "--root=ws/app", "-fjson");
    assert.equal(JSON.parse(text).total_issues, 0, repository);
    rmSync(join(top, ".git"), { recursive: true });
  }
});

test("audit reads a source file with the name workspace.blood in both versions", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("ws/workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("ws/lib/package.blood", 'Package { name: "lib" }');
  write("ws/lib/lib.blood", "namespace lib\n");
  write("ws/app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("ws/app/workspace.blood", problem);
  const top = join(cwd, "ws");
  git(top, "init", "-q", "-b", "main");
  git(top, "add", ".");
  git(top, "commit", "-q", "-m", "one");
  for (const root of ["ws", "ws/app"]) run(0, "audit", "--base=HEAD", `--root=${root}`);
  write("ws/app/workspace.blood", problem + "priv fn gone() {}\n");
  for (const root of ["ws", "ws/app"]) run(1, "audit", "--base=HEAD", `--root=${root}`);
});

test("audit accepts a folder with the name workspace.blood above the project", (t) => {
  const { cwd, run, write } = project(t);
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("app/main.blood", clean);
  write("workspace.blood/README", "plain");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "one");
  run(0, "audit", "--base=HEAD", "--root=app");
});

test("audit does not read a workspace in the folder for temporary files", (t) => {
  const { cwd, spawned, write } = project(t);
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  const code = (body) => `namespace app\npub fn main() {${body}}\npriv fn gone() {}\n`;
  write("app/main.blood", code(" gone() "));
  const top = join(cwd, "app");
  git(top, "init", "-q", "-b", "main");
  git(top, "add", ".");
  git(top, "commit", "-q", "-m", "one");
  write("app/main.blood", code(""));
  write("temporary/workspace.blood", Buffer.from([0xff]));
  const env = { ...process.env, TMPDIR: join(cwd, "temporary") };
  const { stdout } = spawned(1, ["audit", "--base=HEAD", "--root=app", "-fjson"], { env });
  assert.equal(JSON.parse(stdout).total_issues, 1);
});

test("a damaged workspace around a member stops each analysis", (t) => {
  const { run, write } = member(t);
  run(0, "fix", "--dry-run", "--root=ws/app");
  write("ws/workspace.blood", Buffer.from('Workspace { members: ["app"] }\xff', "latin1"));
  for (const args of [["fix", "--dry-run"], ["dead-code"], ["doctor"], ["mutation", "--plan"]])
    run(2, ...args, "--root=ws/app");
});

test("a manifest pattern does not select a name that is not UTF-8", { skip: onlyUtf8 }, (t) => {
  const { cwd, run, write } = project(t);
  const exclude = (name) => {
    const batch = `Batch { name: "m", include: ["*.blood"], exclude: ["${name}"] }`;
    write("package.blood", `Package { name: "app", batches: [${batch}] }`);
  };
  write("main.blood", clean);
  write("a\ufffd.blood", "namespace app\n");
  writeFileSync(bytes(cwd, "a\xff.blood"), "namespace app\n");
  exclude("a\ufffd.blood");
  run(2, "doctor");
  assert.match(run(1, "dead-code", "-fcompact"), /parse-error/);
  exclude("a*.blood");
  run(0, "doctor");
  // Blood compares the pattern with `a\xff.blood`, where the bytes have escapes.
  exclude("*xff.blood");
  run(0, "doctor");
  exclude("a\\0.blood");
  run(2, "doctor");
  write("package.blood", 'Package { name: "app", unloaded: ["a\ufffd.blood"] }');
  run(2, "doctor");
  rmSync(bytes(cwd, "a\xff.blood"));
  run(0, "doctor");
  // The name starts with the two bytes of `é`.
  writeFileSync(bytes(cwd, "\xc3\xa9\xff.blood"), "namespace app\n");
  exclude("é*.blood");
  run(2, "doctor");
  assert.match(run(1, "dead-code", "-fcompact"), /parse-error/);
  const batch = 'Batch { name: "m", include: ["main.blood", "é*.blood"] }';
  write("package.blood", `Package { name: "app", batches: [${batch}] }`);
  run(0, "doctor");
});

test("a damaged name with the other extension of Blood is not lost", { skip: onlyUtf8 }, (t) => {
  const { cwd, run, write } = project(t);
  write("main.blood", clean);
  writeFileSync(bytes(cwd, "x\xff.\xf0\x9f\xa9\xb8"), "namespace app\n");
  run(2, "doctor");
  assert.match(run(1, "dead-code", "-fcompact"), /parse-error/);
  // The pattern selects files in the folders of the package, and not the file itself.
  write("folder/file.blood", "namespace app\n");
  write("package.blood", 'Package { name: "app", unloaded: ["*/*"] }');
  run(2, "doctor");
  assert.match(run(1, "dead-code", "-fcompact"), /parse-error/);
});

test("a pattern in a raw string keeps its quotes", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npub fn main() { helper() }\npriv fn used() {}\n");
  write("helper.blood", "namespace app\npub fn helper() { used() }\n");
  write('""helper.blood', "namespace app\n)\n");
  write(
    "package.blood",
    'Package { name: "app", entry: "app.main", unloaded: [r#"""helper.blood"#] }',
  );
  assert.doesNotMatch(run(0, "fix", "--dry-run"), /app\.used/);
  run(0, "doctor");
});

test("only the members that Blood finds use the workspace", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("ws/pkg/app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("ws/pkg/app/main.blood", clean);
  write("ws/lib/package.blood", 'Package { name: "lib" }');
  write("ws/lib/lib.blood", Buffer.from("namespace lib\n// \xff\n", "latin1"));
  const doctor = (status, path) => {
    write("ws/workspace.blood", `Workspace { members: ["lib", "${path}"] }`);
    run(status, "doctor", "--root=ws/pkg/app");
  };
  // A listed project also needs `lib`, which is damaged.
  for (const path of ["pkg/app", "pkg/app/", "./pkg/./app/.", "pkg/*", "pkg/./*", "./pkg/**", "**"])
    doctor(2, path);
  for (const path of ["pkg/app//", "pkg//app", "pkg//*", "pkg/*/", "x/../pkg/app", "/pkg/app", "*"])
    doctor(0, path);
  mkdirSync(join(cwd, "ws/empty"));
  mkdirSync(join(cwd, "ws/folder/package.blood"), { recursive: true });
  mkdirSync(join(cwd, "ws/linked"));
  symlinkSync(join(cwd, "ws/lib/package.blood"), join(cwd, "ws/linked/package.blood"));
  write("ws/file", "");
  // A member that does not exist is a mistake in the workspace itself.
  write("ws/lib/lib.blood", "namespace lib\n");
  for (const [status, path] of [
    [0, "pkg/app"],
    [0, "pkg//*"],
    [2, "pkg/none"],
    [2, "pkg/app//"],
    [2, "../ws/lib"],
    [2, "./lib"],
    [2, "empty"],
    [2, "file"],
    [2, "../*"],
    [2, "lib\\0/*"],
    [2, "folder"],
    [2, "linked"],
    [2, "lib///*"],
    [0, "lib//*"],
    [0, "none/*"],
  ]) {
    write("ws/workspace.blood", `Workspace { members: ["lib", "${path}"] }`);
    run(status, "doctor", "--root=ws");
  }
});

test("a pattern of a member must start with the folder of the member", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app"] }');
  write("app/main.blood", "namespace app\npub fn main() { helper() }\npriv fn used() {}\n");
  write("app/helper.blood", "namespace app\npub fn helper() { used() }\n");
  write("app/ahelper.blood", "namespace app\n");
  const all = 'include: ["app/*"]';
  for (const [status, field] of [
    [2, 'unloaded: ["a*helper.blood"]'],
    [2, 'unloaded: ["ahelper.blood"]'],
    [2, `batches: [Batch { name: "a", ${all}, exclude: ["*/ahelper.blood"] }]`],
    [2, 'batches: [Batch { name: "a", include: ["app*"] }]'],
    [0, 'unloaded: ["app/a*helper.blood"]'],
    [0, 'unloaded: ["./app/ahelper.blood"]'],
    [0, `batches: [Batch { name: "a", ${all}, exclude: ["app/ahelper.blood"] }]`],
  ]) {
    write("app/package.blood", `Package { name: "app", entry: "app.main", ${field} }`);
    for (const root of ["app", "."])
      assert.doesNotMatch(run(status, "fix", "--dry-run", `--root=${root}`), /app\.used/);
  }
  // Blood accepts a package without a file that it loads.
  write("app/package.blood", 'Package { name: "app", unloaded: ["app/*"] }');
  run(0, "dead-code", "--root=app");
  run(0, "doctor", "--root=app");
});

test("a hidden folder that a manifest names is part of the project", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("app/main.blood", clean + "pub fn used() {}\n");
  const damaged = Buffer.from("namespace lib\n// \xff\n", "latin1");
  for (const [path, dir] of [
    [".lib", ".lib"],
    [".tools/*", ".tools/lib"],
    ["lib", "lib/.src"],
  ]) {
    write("workspace.blood", `Workspace { members: ["app", "${path}"] }`);
    const src = dir === "lib/.src" ? ', src: ".src"' : "";
    const root = src ? "lib" : dir;
    write(
      `${root}/package.blood`,
      `Package { name: "lib", entry: "lib.main", deps: [Dep { name: "app" }]${src} }`,
    );
    write(`${dir}/lib.blood`, "namespace lib\npub fn main() { app.used() }\n");
    assert.doesNotMatch(run(0, "fix", "--dry-run"), /app\.used/, path);
    run(0, "doctor", "--root=app");
    // Blood does not search the other hidden folders.
    write(`${dir}/.other/bad.blood`, damaged);
    run(0, "doctor", "--root=app");
    write(`${dir}/bad.blood`, damaged);
    run(2, "doctor", "--root=app");
    run(2, "mutation", "--plan", "--all", "--root=app");
    rmSync(join(cwd, dir), { recursive: true });
  }
  write("workspace.blood", 'Workspace { members: ["*"] }');
  write(".lib/package.blood", 'Package { name: "lib" }');
  write(".lib/lib.blood", damaged);
  rmSync(join(cwd, "lib"), { recursive: true });
  run(0, "doctor");
});

test("a hidden folder that is a symbolic link stops the run", (t) => {
  const { cwd, read, run, write } = project(t);
  const other = "namespace app\npub fn main() {}\npriv fn gone() {}\n";
  write("other/x/lib.blood", other);
  write("other/x/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("real/.lib/x/lib.blood", other);
  symlinkSync(join(cwd, "other"), join(cwd, "real/.link"));
  for (const [status, src] of [
    [2, ".link"],
    [2, ".link/x"],
    [0, ".lib/x"],
  ]) {
    write("real/package.blood", `Package { name: "app", entry: "app.main", src: "${src}" }`);
    run(status, "doctor", "--root=real");
    run(status, "fix", "--dry-run", "--root=real");
  }
  // The system can refuse the list of a folder that has the link.
  mkdirSync(join(cwd, "real/.closed/dir/x"), { recursive: true });
  write("real/.closed/dir/x/lib.blood", other);
  write("sibling/lib.blood", other);
  symlinkSync(join(cwd, "sibling"), join(cwd, "real/.closed/link"));
  chmodSync(join(cwd, "real/.closed"), 0o111);
  try {
    for (const [status, src] of [
      [2, ".closed/link"],
      [0, ".closed/dir/x"],
    ]) {
      write("real/package.blood", `Package { name: "app", entry: "app.main", src: "${src}" }`);
      run(status, "fix", "--dry-run", "--root=real");
    }
  } finally {
    chmodSync(join(cwd, "real/.closed"), 0o700);
  }
  rmSync(join(cwd, "real/package.blood"));
  for (const path of [".link/x", ".link/*"]) {
    write("real/workspace.blood", `Workspace { members: ["${path}"] }`);
    run(2, "fix", "--dry-run", "--root=real");
  }
  assert.equal(read("other/x/lib.blood"), other);
  assert.equal(read("sibling/lib.blood"), other);
});

test("a pattern must start with the folder of the source files", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("app/src/main.blood", "namespace app\npub fn main() { helper() }\npriv fn used() {}\n");
  write("app/src/helper.blood", "namespace app\npub fn helper() { used() }\n");
  write("app/src/ahelper.blood", "namespace app\n");
  const check = (status, pattern, ...roots) => {
    const field = `src: "src", unloaded: ["${pattern}"]`;
    write("app/package.blood", `Package { name: "app", entry: "app.main", ${field} }`);
    for (const root of roots)
      assert.doesNotMatch(run(status, "fix", "--dry-run", `--root=${root}`), /app\.used/);
  };
  for (const pattern of ["s*helper.blood", "*", "src*", "**/ahelper.blood"])
    check(2, pattern, "app");
  check(0, "src/a*helper.blood", "app");
  check(0, "./src/ahelper.blood", "app");
  write("workspace.blood", 'Workspace { members: ["app"] }');
  for (const pattern of ["app/s*helper.blood", "src/ahelper.blood"]) check(2, pattern, "app", ".");
  check(0, "app/src/a*helper.blood", "app", ".");
});

test("a member without source files stops the run", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("app/main.blood", clean + "pub fn used() {}\n");
  write("lib/src/lib.blood", "namespace lib\npub fn main() { app.used() }\n");
  const deps = 'entry: "lib.main", deps: [Dep { name: "app" }]';
  const check = (status, fields) => {
    write("lib/package.blood", `Package { name: "lib", ${fields} }`);
    run(status, "doctor", "--root=app");
    run(status, "mutation", "--plan", "--all", "--root=app");
    return run(status, "fix", "--dry-run", "--only-rules=dead-public");
  };
  for (const src of ["src", "./src", "src/"])
    assert.doesNotMatch(check(0, `${deps}, src: "${src}"`), /app\.used/);
  for (const src of ["src\\0", "src\0", "src\\\\", "src ", "-src", "s:rc", "source"])
    assert.equal(check(2, `${deps}, src: "${src}"`), "", src);
  // Blood accepts a package when its manifest leaves out the files.
  check(0, 'src: "src", unloaded: ["lib/src/*"]');
  check(0, 'src: "src", batches: [Batch { name: "a", include: [] }]');
});

test("fix in a member keeps what another package can use", (t) => {
  const { cwd, run, write, read } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  const code = "pub fn used() { inner() }\nfn bare() {}\npriv fn inner() {}\n";
  write("app/main.blood", clean + code + "priv fn gone() {}\n");
  write("lib/package.blood", 'Package { name: "lib", deps: [Dep { name: "app" }] }');
  write("lib/lib.blood", "namespace lib\npub fn l() { app.used()\n app.bare() }\n");
  const plan = run(0, "fix", "--dry-run", "--root=app", "-fjson");
  const reasons = JSON.parse(plan).fixes.map((f) => [f.message, f.skip_reason ?? "applied"]);
  for (const [name, reason] of [
    ["app.used", "visible_in_workspace"],
    ["app.bare", "visible_in_workspace"],
    ["app.gone", "applied"],
  ])
    assert.equal(reasons.find(([message]) => message.includes(name))?.[1], reason, name);
  write("plan.json", plan);
  run(0, "fix", "--root=app", "--plan=plan.json");
  assert.equal(read("app/main.blood"), clean + code);
  // A grant of the workspace names the dependency.
  write("lib/lib.blood", "namespace lib\npub fn l() {}\n");
  for (const [grants, planned] of [
    ["", undefined],
    [', grants: [Grant { via: ["lib", "app"], caps: [.Fs] }]', "used_by_grant"],
  ]) {
    write("workspace.blood", `Workspace { members: ["app", "lib"]${grants} }`);
    // The folder `lib` does not have the code of the dependency.
    for (const [root, reason] of [
      ["lib", "unknown_dependency"],
      [".", planned],
    ]) {
      const { fixes } = JSON.parse(run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
      assert.equal(fixes.find((f) => f.rule === "unused-dependency").skip_reason, reason, root);
    }
  }
  // Without a workspace, no other package has access.
  rmSync(join(cwd, "workspace.blood"));
  assert.doesNotMatch(run(0, "fix", "--dry-run", "--root=app", "-fjson"), /visible_in_workspace/);
});

test(
  "a member in the folder of another package keeps its unread files in the report",
  { skip: onlyUtf8 },
  (t) => {
    const { cwd, run, write } = project(t);
    rmSync(join(cwd, "package.blood"));
    rmSync(join(cwd, "main.blood"));
    write("outer/package.blood", 'Package { name: "outer" }');
    write("outer/x.blood", "namespace outer\n");
    for (const dir of ["outer/app", "outer/.app"]) {
      write("workspace.blood", `Workspace { members: ["${dir}"] }`);
      write(`${dir}/package.blood`, 'Package { name: "app", entry: "app.main" }');
      write(`${dir}/main.blood`, "namespace app\npub fn main() { call() }\npriv fn used() {}\n");
      write(`${dir}/x.blood`, "namespace app\npub fn call() { used() }\n");
      run(0, "doctor");
      renameSync(join(cwd, dir, "x.blood"), bytes(cwd, `${dir}/x\xff.blood`));
      run(2, "doctor");
      run(2, "mutation", "--plan", "--all");
      assert.match(run(1, "dead-code"), /parse-error|not UTF-8/);
      const { plan } = JSON.parse(run(0, "fix", "--dry-run", "-fjson"));
      assert.deepEqual(plan.files, []);
      renameSync(bytes(cwd, `${dir}/x\xff.blood`), join(cwd, dir, "x.blood"));
      rmSync(join(cwd, dir), { recursive: true });
    }
  },
);

test("a project in a folder whose name is not UTF-8 text is refused", { skip: onlyUtf8 }, (t) => {
  const { cwd, spawned, write } = project(t);
  write("dir/workspace.blood", 'Workspace { members: ["app"] }');
  write("dir/app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("dir/app/main.blood", problem);
  const check = (status) => {
    for (const args of [["health", "--score"], ["fix", "--dry-run"], ["doctor"]]) {
      // Node accepts only text for the folder of a command. The system gives the command the folder behind the link.
      for (const place of ["link/app", "link"]) spawned(status, args, { cwd: join(cwd, place) });
    }
  };
  symlinkSync("dir", join(cwd, "link"));
  check(0);
  rmSync(join(cwd, "link"));
  renameSync(join(cwd, "dir"), bytes(cwd, "dir\xff"));
  symlinkSync(Buffer.from("dir\xff", "latin1"), join(cwd, "link"));
  check(2);
  renameSync(bytes(cwd, "dir\xff"), join(cwd, "dir"));
});

test("fix keeps what another workspace around the package can use", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  const code = "pub fn used() {}\n";
  const list = (...members) => `Workspace { members: ${JSON.stringify(members)} }`;
  for (const [app, outer, inner, root] of [
    ["pkg/.app", list("pkg/.app", "lib"), list(".app"), "pkg"],
    ["pkg/app", list("pkg/app", "lib"), list("app"), "pkg"],
    ["pkg/app", list("pkg/app", "lib"), list("other"), "pkg/app"],
    ["pkg/app", list("pkg//*", "lib"), "", "pkg/app"],
    // The caller is in the inner workspace, and the outer one does not have it.
    ["pkg/app", list("pkg/app"), list("app", "other"), "."],
  ]) {
    write("workspace.blood", outer);
    if (inner) write("pkg/workspace.blood", inner);
    write(`${app}/package.blood`, 'Package { name: "app", entry: "app.main" }');
    write(`${app}/main.blood`, clean + code + "priv fn gone() {}\n");
    for (const [dir, name] of [
      ["lib", "lib"],
      ["pkg/other", "other"],
    ]) {
      write(`${dir}/package.blood`, `Package { name: "${name}" }`);
      write(`${dir}/x.blood`, `namespace ${name}\n`);
    }
    write("plan.json", run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
    run(0, "fix", `--root=${root}`, "--plan=plan.json");
    assert.equal(read(`${app}/main.blood`), clean + code, `${app} ${root}`);
    rmSync(join(cwd, "pkg"), { recursive: true });
  }
  // A workspace without the package needs nothing from it.
  write("workspace.blood", list("lib"));
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("app/main.blood", clean + code);
  write("plan.json", run(0, "fix", "--dry-run", "--root=app", "-fjson"));
  run(0, "fix", "--root=app", "--plan=plan.json");
  assert.equal(read("app/main.blood"), clean);
});

test("fix keeps private code that another workspace loads other files for", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  const code = "namespace app\npub fn main() { helper() }\npriv fn used() {}\n";
  write("workspace.blood", 'Workspace { members: ["app/app"] }');
  write("app/workspace.blood", 'Workspace { members: ["app"] }');
  const app = (field) =>
    write("app/app/package.blood", `Package { name: "app", entry: "app.main"${field} }`);
  app(', unloaded: ["app/app/helper.blood"]');
  write("app/app/main.blood", code);
  write("app/app/helper.blood", "namespace app\npub fn helper() {}\n");
  write("app/app/app/helper.blood", "namespace app\npub fn helper() { used() }\n");
  const apply = (root) => {
    write("plan.json", run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
    run(0, "fix", `--root=${root}`, "--plan=plan.json");
    return read("app/app/main.blood");
  };
  for (const root of ["app/app", "app", "."]) assert.equal(apply(root), code, root);
  // Without patterns, each workspace loads the same files.
  app("");
  rmSync(join(cwd, "app/app/helper.blood"));
  write("app/app/app/helper.blood", "namespace app\npub fn helper() {}\n");
  assert.doesNotMatch(apply("app/app"), /used/);
});

test("fix keeps a dependency whose code is not in the project", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("lib/package.blood", 'Package { name: "lib" }');
  write("lib/lib.blood", "namespace maths\npub fn used() {}\n");
  const fields = 'name: "app", entry: "app.main"';
  const apply = (root) => {
    write("plan.json", run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
    run(0, "fix", `--root=${root}`, "--plan=plan.json");
    return read("app/package.blood");
  };
  // `fix` still removes a package of the Blood release in a member.
  write("app/main.blood", clean);
  write("app/package.blood", `Package { ${fields}, deps: [Dep { name: "csv", source: .Blood }] }`);
  assert.doesNotMatch(apply("app"), /Dep/);
  for (const dep of [
    'name: "lib"',
    'name: ("lib")',
    'name: "lib", source: .Path { path: "../lib" }',
  ]) {
    const manifest = `Package { ${fields}, deps: [Dep { ${dep} }] }`;
    write("app/package.blood", manifest);
    write("app/main.blood", "namespace app\npub fn main() { maths.used() }\n");
    for (const root of ["app", "."]) assert.equal(apply(root), manifest);
    write("app/main.blood", clean);
    assert.equal(apply("app"), manifest);
    assert.doesNotMatch(apply("."), /Dep/);
  }
});

test("the folder in src must not be in another package", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("x/src/main.blood", clean);
  const manifest = (field) =>
    write("package.blood", `Package { name: "app", src: "x/src"${field} }`);
  const batch = (include) => `, batches: [Batch { name: "a", include: [${include}] }]`;
  for (const field of ["", batch(""), batch('"x/src/*"')]) {
    manifest(field);
    run(0, "doctor");
    for (const [path, text] of [
      ["x/package.blood", 'Package { name: "other" }'],
      ["x/src/package.blood", 'Package { name: "other" }'],
      ["x/src/workspace.blood", 'Workspace { members: ["a"] }'],
    ]) {
      write(path, text);
      run(2, "doctor");
      run(2, "fix", "--dry-run");
      rmSync(join(cwd, path));
    }
    // Another package below the folder is no problem.
    write("x/src/sub/package.blood", 'Package { name: "other" }');
    run(0, "doctor");
  }
});

test("fix sees a workspace around it with each spelling", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("package.blood", 'Package { name: "outer" }');
  write("app/package.blood", 'Package { name: "app", entry: "app.main", src: ".src" }');
  write("lib/package.blood", 'Package { name: "lib", deps: [Dep { name: "app" }] }');
  write("lib/lib.blood", "namespace lib\npub fn f() { app.used() }\n");
  const code = "namespace app\npub fn main() {}\npub fn used() {}\n";
  const apply = () => {
    write("app/.src/main.blood", code);
    write("plan.json", run(0, "fix", "--dry-run", "--root=app", "-fjson"));
    run(0, "fix", "--root=app", "--plan=plan.json");
    return read("app/.src/main.blood");
  };
  for (const name of ["Workspace", "(Workspace)", "r#Workspace", "((r#Workspace))"]) {
    write("workspace.blood", `${name} { members: ["app", "lib"] }`);
    assert.equal(apply(), code, name);
  }
  // A workspace without the package and a source file with this name do not count.
  for (const text of ['(Workspace) { members: ["lib"] }', "namespace outer\n"]) {
    write("workspace.blood", text);
    assert.doesNotMatch(apply(), /used/, text);
  }
});

test("fix adds no second list of test dependencies", (t) => {
  const { read, run, write } = project(t);
  write("main.blood", clean + 'test "uses" { csv.x() }\n');
  const manifest = (lists) => `Package { name: "app", entry: "app.main", ${lists} }`;
  const apply = (lists) => {
    write("package.blood", manifest(lists));
    write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
    run(0, "fix", "--plan=plan.json");
    return read("package.blood");
  };
  const dep = 'Dep { name: "csv", source: .Blood }';
  for (const lists of [`deps: [${dep}], test_deps: ([])`, `deps: ([${dep}])`])
    assert.equal(apply(lists), manifest(lists));
  // An empty list in parentheses does not stop an edit of the other list.
  write("main.blood", clean);
  assert.ok(apply(`deps: [${dep}], test_deps: ([])`).includes("deps: [], test_deps: ([])"));
  write("main.blood", clean + 'test "uses" { csv.x() }\n');
  const raw = apply(`r#deps: [${dep}], r#test_deps: []`);
  assert.ok(raw.includes(`r#test_deps: [${dep}]`), raw);
});

test("a link in src stops the run", { skip: process.platform === "win32" }, (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("file.txt", "text");
  const batch = ', batches: [Batch { name: "b", include: [] }]';
  for (const src of ["src", "a/src"]) {
    write("package.blood", `Package { name: "app", src: "${src}"${batch} }`);
    mkdirSync(join(cwd, "a"), { recursive: true });
    run(0, "doctor");
    if (src === "a/src") {
      // A file in the place of the folder is no link.
      rmSync(join(cwd, "a"), { recursive: true });
      write("a", "text");
      run(0, "doctor");
      rmSync(join(cwd, "a"));
      mkdirSync(join(cwd, "a"));
    }
    for (const target of ["missing", join(cwd, "file.txt")]) {
      symlinkSync(target, join(cwd, src));
      run(2, "doctor");
      run(2, "mutation", "--all", "--plan");
      run(2, "fix", "--dry-run");
      rmSync(join(cwd, src));
    }
  }
});

test("fix keeps a suppression that another workspace can need", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app/app"] }');
  write("app/workspace.blood", 'Workspace { members: ["app"] }');
  write("app/app/package.blood", 'Package { name: "app", entry: "app.main" }');
  const code =
    "namespace app\npub fn main() { used() }\n// fallow-ignore-next-line dead-private\npriv fn used() {}\n";
  write("app/app/main.blood", code);
  const apply = (root) => {
    write("plan.json", run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
    run(0, "fix", `--root=${root}`, "--plan=plan.json");
    return read("app/app/main.blood");
  };
  for (const root of [".", "app", "app/app"]) assert.equal(apply(root), code, root);
  rmSync(join(cwd, "app/workspace.blood"));
  assert.equal(apply("app/app"), code);
  assert.doesNotMatch(apply("."), /fallow-ignore/);
});

test("a branch expression can have the name of a coverage record", (t) => {
  const { run, write } = project(t);
  const coverage = (status, expression, total = "") => {
    write("lcov.info", `SF:main.blood\nDA:2,1\nBRDA:2,0,${expression},0\n${total}end_of_record\n`);
    run(status, "health", "--coverage=lcov.info");
  };
  coverage(0, 'f("DA:", value)');
  coverage(0, 'é("SF:", value)');
  coverage(0, 'f("DA:word", value)');
  coverage(0, 'f("DA:2", value)');
  coverage(0, 'f("DA:2,0")');
  coverage(2, "0,0BRF:1BRH:0DA:2");
  coverage(2, "0,0\\nDA:2");
  coverage(2, "0,0, DA:2");
  coverage(2, "c == '\"',1DA:2");
  // Each second branch has a quote that could close a literal of the first.
  coverage(2, `x == "a\\"",0DA:3,0BRDA:2,0,x == "a"`);
  coverage(2, `c == '"',0DA:3,0BRDA:2,0,c == '"'`);
  coverage(2, `c == '\\'',0DA:3,0BRDA:2,0,c == '\\''`);
  coverage(2, 'x == "a,0DA:3,0BRDA:2,0,x == "a"', "LF:2\n");
  coverage(0, 'x == "\\"DA:2,0"');
  coverage(0, 'x == "\\"DA:2,0"', "LF:1\n");
  coverage(2, "x,1\u2028DA:3");
  coverage(2, "x,1DA:3");
  coverage(2, "x,1DA:+3");
  coverage(2, "x,1,SF:other.blood");
});

test("a coverage path cannot hide the next record", { skip: process.platform === "win32" }, (t) => {
  const { cwd, run, write } = project(t);
  for (const [status, path, lines] of [
    [2, "main.blood", "DA:2,0"],
    [2, "main.blood", "FN:2,main\nDA:2,0\nLF:1"],
    [2, "main.blood", "BRDA:2,0,0,1\nDA:2,0\nLF:1"],
    [2, "main.blood", "end_of_record\nSF:main.blood\nDA:2,1"],
    [2, "main.blood", 'BRDA:2,0,path == "dir/../x",1\nDA:2,0\nLF:1'],
    [2, "main.blood", "\u2028DA:2,0"],
    [2, "main.blood", ",DA:2,0"],
    [2, "main.blood", "\u0085\ufeffDA:2,0"],
    [0, "main.blood", "\nDA:2,0"],
    [0, "main.blood.old", "\nDA:2,0"],
    [0, "aDA:1.blood", "\nDA:2,0"],
    [0, "main.blood#test.blood", "\nDA:2,0"],
    [0, "./main.blood#test.blood", "\nDA:2,0"],
    [0, "./main.blood#test..blood", "\nDA:2,0"],
  ]) {
    write("main.blood", clean);
    if (path !== "main.blood") write(path, "namespace other\npub fn other() {}\n");
    write("lcov.info", `SF:${path}${lines}\nend_of_record\nSF:main.blood\nDA:2,1\nLF:1\n`);
    run(status, "health", "--coverage=lcov.info");
    if (path !== "main.blood") rmSync(join(cwd, path));
  }
});

test("a coverage checksum cannot hide the next record", (t) => {
  const { run, write } = project(t);
  write("main.blood", clean);
  for (const [status, checksum] of [
    [0, "1B2M2Y8AsgTpgAmY7PhCfg==\n"],
    [2, "abc"],
    [2, "abc\u0001"],
  ]) {
    write("lcov.info", `SF:main.blood\nDA:2,0,${checksum}SF:other.blood\nDA:2,1\nend_of_record\n`);
    run(status, "health", "--coverage=lcov.info");
  }
});

test("a pattern can start with the name of the folder of the package", (t) => {
  const { cwd, read, run, write } = project(t);
  const code = "namespace app\npub fn main() { helper() }\npriv fn used() {}\n";
  const helper = (body) => `namespace app\npub fn helper() {${body}}\n`;
  write("demo/main.blood", code);
  const apply = () => {
    write("plan.json", run(0, "fix", "--dry-run", "--root=demo", "-fjson"));
    run(0, "fix", "--root=demo", "--plan=plan.json");
    return read("demo/main.blood");
  };
  // Blood leaves out `helper.blood` for the first pattern and `demo/helper.blood` for the others.
  for (const [pattern, loaded, other] of [
    ["demo/helper.blood", "demo/demo/helper.blood", "demo/helper.blood"],
    ["./demo/helper.blood", "demo/helper.blood", "demo/demo/helper.blood"],
    ["demo/demo/helper.blood", "demo/helper.blood", "demo/demo/helper.blood"],
  ]) {
    write(
      "demo/package.blood",
      `Package { name: "app", entry: "app.main", unloaded: ["${pattern}"] }`,
    );
    write(loaded, helper(" used() "));
    write(other, helper(""));
    assert.equal(apply(), code, pattern);
    write(other, Buffer.from("namespace app\n// \xff\n", "latin1"));
    run(0, "doctor", "--root=demo");
    write(loaded, Buffer.from("namespace app\n// \xff\n", "latin1"));
    run(2, "doctor", "--root=demo");
  }
  // In a workspace, the pattern starts at the workspace.
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["demo"] }');
  write(
    "demo/package.blood",
    'Package { name: "app", entry: "app.main", unloaded: ["demo/helper.blood"] }',
  );
  run(2, "doctor", "--root=demo");
  write("demo/demo/helper.blood", helper(" used() "));
  run(0, "doctor", "--root=demo");
});

test("the copies of audit and mutation keep the name of the folder", (t) => {
  const { cwd, run, spawned, write } = project(t);
  const root = join(cwd, "demo");
  write(
    "demo/package.blood",
    'Package { name: "app", entry: "app.main", unloaded: ["demo/old.blood"] }',
  );
  const code = clean + 'pub fn f(a: u64) -> bool { a > 1 }\ntest "works" { assert f(5) }\n';
  write("demo/main.blood", code);
  // Blood does not load this file with a second `f`.
  write("demo/old.blood", "namespace app\npub fn f() {}\npriv fn unused() {}\n");
  const args = ["mutation", "--all", "--max-mutants=1", "--root=demo"];
  assert.match(spawned(1, args, { timeout: 60000 }).stdout, /1 survived/);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "base");
  // The base version of a damaged file that Blood does not load has no effect.
  write("demo/old.blood", Buffer.from("namespace app\n// \xff\n", "latin1"));
  git(root, "commit", "-q", "-a", "-m", "damaged");
  write("demo/main.blood", code + "priv fn gone() {}\n");
  const report = JSON.parse(run(1, "audit", "--base=main", "--root=demo", "-fjson"));
  assert.deepEqual(
    report.findings.map((f) => f.rule),
    ["dead-private"],
  );
});

test("fix keeps private code that the package needs in its own folder", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("package.blood", 'Package { name: "outer" }');
  const code = "namespace app\npub fn main() { helper() }\npriv fn used() {}\n";
  const apply = (workspace, dir, unloaded, user) => {
    write("workspace.blood", workspace);
    write(
      `${dir}/package.blood`,
      `Package { name: "app", entry: "app.main", unloaded: ["${unloaded}"] }`,
    );
    write(`${dir}/main.blood`, code);
    for (const file of [`${dir}/helper.blood`, `${dir}/${dir}/helper.blood`])
      write(file, `namespace app\npub fn helper() {${file === user ? " used() " : ""}}\n`);
    write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
    run(0, "fix", "--plan=plan.json");
    const text = read(`${dir}/main.blood`);
    rmSync(join(cwd, dir), { recursive: true });
    return text;
  };
  // Only a run in the folder of the package loads the file with the call.
  const own = (dir) => [dir, `./${dir}/helper.blood`, `${dir}/helper.blood`];
  assert.equal(apply('(Workspace) { members: ["app"] }', ...own("app")), code);
  assert.equal(apply('Workspace { members: ["pkg//*"] }', ...own("pkg/app")), code);
  assert.doesNotMatch(apply('Workspace { members: ["app"] }', ...own("app")), /used/);
});

test("fix keeps a suppression for the whole file", (t) => {
  const { read, run, write } = project(t);
  const apply = (comment) => {
    const code = `${clean}priv fn gone() {\n    // ${comment}\n}\npub fn kept() {}\n`;
    write("main.blood", code);
    write("plan.json", run(0, "fix", "--dry-run", "--only-rules=dead-private", "-fjson"));
    run(0, "fix", "--only-rules=dead-private", "--plan=plan.json");
    return read("main.blood") === code;
  };
  assert.equal(apply("fallow-ignore-file dead-public"), true);
  assert.equal(apply("Only text."), false);
  // A stale comment goes with the definition in one run.
  const gone = "priv fn gone() {\n    // fallow-ignore-file complexity\n}\n";
  write("main.blood", clean + gone);
  write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
  run(0, "fix", "--plan=plan.json");
  assert.equal(read("main.blood"), clean);
});

test("a folder or a source file with the name workspace.blood is no workspace", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("app/package.blood", 'Package { name: "app", entry: "app.main", unloaded: ["old.blood"] }');
  write("app/old.blood", "namespace app\n");
  const apply = () => {
    write("app/main.blood", `${clean}pub fn a() {}\npriv fn b() {}\n`);
    write("plan.json", run(0, "fix", "--dry-run", "--root=app", "-fjson"));
    run(0, "fix", "--root=app", "--plan=plan.json");
    return read("app/main.blood");
  };
  write("workspace.blood/README", "text");
  assert.equal(apply(), clean);
  rmSync(join(cwd, "workspace.blood"), { recursive: true });
  write("workspace.blood", 'namespace x\npub struct Workspace { a: str }\nconst A: str = "app"\n');
  assert.equal(apply(), clean);
});

test("fix keeps a dependency that another workspace resolves to other code", (t) => {
  const { cwd, read, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["dev/app", "one", "two"] }');
  write("dev/workspace.blood", 'Workspace { members: ["app", "one", "two"] }');
  const manifest =
    'Package { name: "app", entry: "app.main", deps: [Dep { name: "one" }, Dep { name: "two" }] }';
  write("dev/app/package.blood", manifest);
  write("dev/app/main.blood", "namespace app\npub fn main() { maths.used() }\n");
  for (const dir of ["one", "two", "dev/one", "dev/two"]) {
    write(`${dir}/package.blood`, `Package { name: "${dir.replace("dev/", "")}" }`);
    const used = dir === "one" || dir === "dev/two";
    write(
      `${dir}/lib.blood`,
      used ? "namespace maths\npub fn used() {}\n" : "namespace other\npub fn f() {}\n",
    );
  }
  const apply = (root) => {
    write("plan.json", run(0, "fix", "--dry-run", `--root=${root}`, "-fjson"));
    run(0, "fix", `--root=${root}`, "--plan=plan.json");
    return read("dev/app/package.blood");
  };
  for (const root of [".", "dev", "dev/app"]) assert.equal(apply(root), manifest, root);
  rmSync(join(cwd, "dev/workspace.blood"));
  assert.doesNotMatch(apply("."), /two/);
});

test("a manifest that is a link stops the run", { skip: process.platform === "win32" }, (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("package.blood", 'Package { name: "app", entry: "app.main", src: "src" }');
  write("src/main.blood", clean + "pub fn used() {}\n");
  write("lib/package.blood", 'Package { name: "lib", deps: [Dep { name: "app" }] }');
  write("lib/lib.blood", "namespace lib\npub fn f() { app.used() }\n");
  const link = (path) => {
    renameSync(join(cwd, path), join(cwd, `${path}.real`));
    symlinkSync(basename(path) + ".real", join(cwd, path));
  };
  const restore = (path) => renameSync(join(cwd, `${path}.real`), join(cwd, path));
  for (const [members, path, root] of [
    ['".", "lib"', "workspace.blood", "."],
    ['".", "lib"', "workspace.blood", "lib"],
    ['".", "lib"', "lib/package.blood", "."],
    ['".", "*"', "lib/package.blood", "."],
  ]) {
    write("workspace.blood", `Workspace { members: [${members}] }`);
    run(0, "doctor", `--root=${root}`);
    link(path);
    run(2, "doctor", `--root=${root}`);
    run(2, "mutation", "--all", "--plan", `--root=${root}`);
    run(2, "fix", "--dry-run", `--root=${root}`);
    restore(path);
  }
  // Blood does not read a manifest outside the source files that is not in the workspace.
  write("workspace.blood", 'Workspace { members: ["."] }');
  link("lib/package.blood");
  run(0, "doctor");
});

test("each link that Blood refuses stops the run", { skip: process.platform === "win32" }, (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("src/main.blood", clean);
  write("other/file.txt", "text");
  const cases = (manifest, workspace, bad, good) => {
    write("package.blood", `Package { name: "app", src: "src"${manifest} }`);
    if (workspace) write("workspace.blood", `Workspace { members: [".", "${workspace}"] }`);
    for (const target of ["missing", "other/file.txt", "other"])
      for (const [status, paths] of [
        [2, bad],
        [0, good],
      ])
        for (const path of paths) {
          mkdirSync(dirname(join(cwd, path)), { recursive: true });
          symlinkSync(join(cwd, target), join(cwd, path));
          run(status, "doctor");
          run(status, "mutation", "--all", "--plan");
          rmSync(join(cwd, path));
        }
  };
  cases("", "", ["src/lib", "src/a/N.md"], ["lib", "src/.lib"]);
  cases(', unloaded: ["src/lib"]', "", ["src/lib"], ["lib"]);
  cases("", "*", ["lib", "n.blood"], [".lib", "q/lib"]);
  cases("", "pkg/*", ["pkg/lib"], ["lib"]);
});

test("fix keeps an entry point with spaces around its name", (t) => {
  const { read, run, write } = project(t);
  const code = clean + "pub fn start() {}\n";
  write("main.blood", code);
  for (const entry of ['"""\n    app.start\n  """', '" app.start "', '"\\tapp.start\\n"']) {
    write("package.blood", `Package { name: "app", entry: ${entry} }`);
    write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
    run(0, "fix", "--plan=plan.json");
    assert.match(read("main.blood"), /pub fn start/, entry);
  }
});

test(
  "a link in the path to a hidden member stops the run",
  { skip: process.platform === "win32" },
  (t) => {
    const { cwd, read, run, write } = project(t);
    rmSync(join(cwd, "main.blood"));
    write("package.blood", 'Package { name: "app", src: "src" }');
    const code = clean + "pub fn used() {}\n";
    write("src/main.blood", code);
    write(".libs/x/lib/package.blood", 'Package { name: "lib", deps: [Dep { name: "app" }] }');
    write(".libs/x/lib/lib.blood", "namespace lib\npub fn f() { app.used() }\n");
    write("workspace.blood", 'Workspace { members: [".", ".libs/x/*"] }');
    run(0, "doctor");
    renameSync(join(cwd, ".libs"), join(cwd, ".moved"));
    symlinkSync("missing", join(cwd, ".libs"));
    run(2, "doctor");
    run(2, "mutation", "--all", "--plan");
    write("plan.json", run(0, "fix", "--dry-run", "-fjson"));
    run(0, "fix", "--plan=plan.json");
    assert.equal(read("src/main.blood"), code);
  },
);

test("doctor names the workspace manifest with each spelling", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("app/package.blood", 'Package { name: "app" }');
  write("app/main.blood", clean);
  for (const name of ["Workspace", "r#Workspace"]) {
    write("workspace.blood", `${name} { members: ["app"] }`);
    assert.match(run(0, "doctor"), /workspace\.blood, packages: 1/);
  }
  write("workspace.blood", 'Workspace { members: ["app"] }');
  assert.match(run(0, "doctor", "--root=app"), /package\.blood, packages: 1/);
});

test("report reads the coverage gaps of a file with a mistake", (t) => {
  const { cwd, run, write } = project(t);
  for (const code of ["pub fn f() {\n", "pub fn f() {} pub fn f() {}\n"]) {
    write("main.blood", `namespace app\n${code}`);
    const args = ["health", "--coverage-gaps", "-fjson"];
    const { status, stdout } = spawnSync(binary, args, { cwd, encoding: "utf8" });
    assert.notEqual(status, 2);
    write("saved.json", stdout);
    run(0, "report", "--from", "saved.json");
  }
});

test("fix tells that a suppression goes with its definition", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  write("workspace.blood", 'Workspace { members: ["app"] }');
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  const comment = "// fallow-ignore-next-line complexity\n";
  write("app/main.blood", `${clean}${comment}priv fn gone() {}\n${comment}pub fn kept() {}\n`);
  const { fixes } = JSON.parse(run(0, "fix", "--dry-run", "--root=app", "-fjson"));
  assert.deepEqual(
    fixes.filter((f) => f.rule === "stale-suppression").map((f) => f.skip_reason),
    [undefined, "visible_in_workspace"],
  );
});

test("two grants for one package stop the run", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  for (const [name, deps] of [
    ["app", '[Dep { name: "lib" }, Dep { name: "mid" }]'],
    ["mid", '[Dep { name: "lib" }]'],
    ["lib", "[]"],
  ]) {
    write(`${name}/package.blood`, `Package { name: "${name}", deps: ${deps} }`);
    write(`${name}/a.blood`, `namespace ${name}\n`);
  }
  const grant = (via, right) => `Grant { via: [${via}], ${right} }`;
  const [fs, ffi] = ["caps: [.Fs]", "allow_ffi: true"];
  for (const [status, ...grants] of [
    [2, grant('"app", "lib"', fs), grant('"app", "lib"', ffi)],
    [2, grant('"app", "lib"', fs), grant('"app", "mid", "lib"', ffi)],
    [0, grant('"app", "lib"', fs), grant('"app", "mid"', fs)],
    [0, grant('"app", "lib"', `${fs}, ${ffi}`)],
  ]) {
    write(
      "workspace.blood",
      `Workspace { members: ["app", "mid", "lib"], grants: [${grants.join(", ")}] }`,
    );
    run(status, "doctor", "--root=app");
    run(status, "fix", "--dry-run");
  }
});

test("a workspace.blood that Blood does not see as a workspace is ignored", (t) => {
  const { run, write } = project(t);
  write("app/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("app/main.blood", clean);
  const rest = '{ members: ["other"] }';
  for (const text of [
    "Workspace\ufeff ",
    "Workspace /* a */ ",
    "/* a */ Workspace ",
    "\0Workspace ",
  ]) {
    write("workspace.blood", text + rest);
    run(0, "dead-code", "--root=app");
  }
  const headers = [
    "\ufeff",
    "// a\n ",
    ". ",
    "\ufeff#!/bin/blood\n",
    "#!/bin/blood\r",
    "// a\r",
    "// a\r\n",
  ];
  for (const text of [...headers.map((h) => `${h}Workspace `), "Workspace\n", "Workspace// a\r"]) {
    write("workspace.blood", `${text}{ members: [other] }`);
    run(2, "dead-code", "--root=app");
  }
});

test("security reads each form of a capability and a C symbol", (t) => {
  const { run, write } = project(t);
  write("main.blood", clean);
  const args = ["security", "--candidates", "--fail-on-findings"];
  for (const [status, field] of [
    [1, "caps: [.Fs]"],
    [1, "caps: [Fs]"],
    [1, "caps: ([(.Fs)])"],
    [2, 'caps: ["Fs"]'],
    [2, "caps: .Fs"],
    [1, 'caps: [], ffi: Ffi { symbols: ["abc"] }'],
    [1, 'caps: [], ffi: (Ffi { symbols: ["abc"] })'],
    [1, 'caps: [], ffi: (Ffi) { symbols: [("abc")] }'],
    // `ffi` is the only field that Blood also accepts as an option.
    [1, 'caps: [], ffi: .Some { value: Ffi { symbols: ["abc"] } }'],
    [1, 'caps: [], ffi: ((Some) { value: (.Ffi { symbols: ["abc"] }) })'],
    [0, "caps: [], ffi: (.None)"],
    [2, "caps: [], ffi: .Some"],
    [2, "caps: [], ffi: .Some { value: .None }"],
    [2, 'caps: [], ffi: .Some { value: Ffi { symbols: ["abc"] }, more: 1 }'],
    [2, "caps: [], ffi: .Some { value: Ffi { symbols: [123] } }"],
    [2, "caps: .Some { value: [.Fs] }"],
    [2, "caps: [], ffi: Ffi { symbols: [123] }"],
    [2, "caps: [], ffi: Ffi"],
  ]) {
    write("package.blood", `Package { name: "app", ${field} }`);
    run(status, ...args);
  }
});

test("a workspace manifest can have a raw name or parentheses", (t) => {
  const { run, write } = project(t);
  write("main.blood", clean);
  for (const name of ["Workspace", ".Workspace", "r#Workspace", "(Workspace)"]) {
    write("workspace.blood", `${name} { members: ["."] }`);
    run(0, "dead-code");
  }
});

test("a source file with the name workspace.blood is not a workspace", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  rmSync(join(cwd, "main.blood"));
  const app = 'Package { name: "app", entry: "app.main", unloaded: ["a*helper.blood"] }';
  write("mid/app/package.blood", app);
  write("mid/app/main.blood", "namespace app\npub fn main() { helper() }\npriv fn used() {}\n");
  write("mid/app/helper.blood", "namespace app\npub fn helper() { used() }\n");
  write("mid/app/ahelper.blood", "namespace app\n");
  const both = (status) => {
    run(status, "doctor", "--root=mid/app");
    run(status, "mutation", "--plan", "--all", "--root=mid/app");
  };
  // The field `members` is part of a value in the code.
  write("mid/workspace.blood", 'namespace mid\npub const A: B = B { members: ["app"] }\n');
  assert.doesNotMatch(run(0, "fix", "--dry-run", "--root=mid/app"), /app\.used/);
  both(0);
  // The workspace is above that source file, and Blood loads all its members.
  write("workspace.blood", 'Workspace { members: ["mid/app", "lib"] }');
  write("lib/package.blood", 'Package { name: "lib" }');
  write("lib/lib.blood", "namespace lib\n");
  write("mid/app/package.blood", 'Package { name: "app" }');
  both(0);
  // In a member, such a file is one of its source files.
  write("mid/app/workspace.blood", "namespace app\n");
  both(0);
  write("lib/lib.blood", Buffer.from("namespace lib\n// \xff\n", "latin1"));
  both(2);
  // The nearest workspace decides, also when it does not list the project.
  rmSync(join(cwd, "mid/app/workspace.blood"));
  write("mid/workspace.blood", '.Workspace { members: ["other"] }');
  both(0);
  write("mid/workspace.blood", "Workspace { members: other }");
  both(2);
});

test("a name or constructor in parentheses is the same in a manifest", (t) => {
  const { run, write } = project(t);
  write("workspace.blood", 'Workspace { members: ["app", "lib"] }');
  write("app/main.blood", "namespace app\npub fn main() { lib.f() }\n");
  write("lib/package.blood", 'Package { name: "lib" }');
  write("lib/lib.blood", "namespace lib\npub fn f() {}\n");
  const dep = (status, text) => {
    write("app/package.blood", `Package { name: "app", entry: "app.main", deps: [${text}] }`);
    return run(status, "dead-code", "-fcompact", "--root=app");
  };
  const path = '{ path: "../lib" }';
  for (const text of [
    '(Dep) { name: "lib" }',
    '((.Dep)) { name: "lib" }',
    '(\nDep\n) { name: "lib" }',
    'Dep { name: "lib", source: (DepSource).Workspace }',
    `Dep { name: "lib", source: (DepSource).Path ${path} }`,
    `Dep { name: "lib", source: ((DepSource.Path) ${path}) }`,
    'Dep { name: """\r  lib\r  """ }',
  ])
    dep(0, text);
  // The entry is not lost: without a use, it gives a finding.
  write("app/main.blood", clean);
  assert.match(dep(1, '(Dep) { name: "lib" }'), /unused-dependency/);
  for (const text of [
    '.(Dep) { name: "lib" }',
    '(Dep)\n{ name: "lib" }',
    `Dep { name: "lib", source: DepSource.(Path) ${path} }`,
    'Dep { name: "lib", source: (Dep).Workspace }',
    'Dep { name: """\nlib\n  """ }',
    'Dep { name: r"""lib""" }',
    'Dep { name: "lib", source: .Git { url: "x", path: 4 } }',
  ])
    dep(2, text);
  const batch = '(Batch) { name: "m", include: ["app/main.blood"] }';
  // Blood does not load a file outside the batch.
  write("app/more.blood", Buffer.from("namespace app\n// \xff\n", "latin1"));
  write("app/package.blood", `(Package) { name: "app", batches: [${batch}] }`);
  run(0, "doctor", "--root=app");
});

test("the name of a package must be one that Blood accepts", (t) => {
  const { run, write } = project(t);
  const named = (status, name) => {
    write("package.blood", `Package { name: "${name}" }`);
    run(status, "doctor");
    run(status, "mutation", "--plan", "--all");
  };
  write("main.blood", clean + "pub fn f(a: u64) -> bool { a > 1 }\n");
  for (const name of ["app", "ui.app", "_a-1._b", "a".repeat(128)]) named(0, name);
  for (const name of [
    "_",
    "app._",
    "",
    "a\0b",
    "a\\0b",
    "a..b",
    ".a",
    "a.",
    "1a",
    "a.1",
    "é",
    "a".repeat(129),
  ])
    named(2, name);
});

test("a manifest field with the wrong shape stops the run", (t) => {
  const { run, write } = project(t);
  const parse = (manifest) => {
    write("package.blood", manifest);
    return run(2, "fix", "--dry-run", "-fjson");
  };
  for (const [more, message] of [
    ["entry: app.gone", "the field `entry` must be a string"],
    ['entry: "app.${gone}"', "the field `entry` must be a string"],
    ['entry "app.gone"', "`Package` needs a field with a `:` here"],
    ['unloaded: "x"', "the field `unloaded` must be a list of strings"],
    ["unloaded: [x]", "the field `unloaded` must be a list of strings"],
    ['deps: ["a"]', "the field `deps` must be a list of `Dep`"],
    ["deps: [Dep { source: .Blood }]", "`Dep` needs a field `name`"],
    ['deps: [Dep { name: "a", source: .Path { path: x } }]', "the field `path` must be a string"],
    ['batches: [Batch { name: "a", include: "x" }]', "`include` must be a list of strings"],
    ['batches: [Batch { name: "a", marks: .Test }]', "`marks` must be a list of marks"],
    ['batches: [Batch { include: ["x"] }]', "`Batch` needs a field `name`"],
    ['batches: [Batch { name: "a", marks: [.Test, false] }]', "`marks` must be a list of marks"],
    ['deps: [Dep { name: "a", source: .Workspace {} }]', "`.Workspace` has no fields"],
    ["grants: [Grant {}]", "`Grant` needs a field `via`"],
    ["grants: [Grant { via: 1 }]", "`via` must be a list of strings"],
    ["grants: [Grant { via: [] }]", "`via` must have two or more different names"],
    ['grants: [Grant { via: ["a", "a"] }]', "`via` must have two or more different names"],
    [
      'version: "1.2.3" entry: app.gone',
      "a comma or a line break must be before the field `entry`",
    ],
    ["trust: 1", "the field `trust` must be a mark"],
    ["version: 1", "the field `version` must be a string"],
    ['deps: [Dep { name: "a", allow_ffi: 1 }]', "`allow_ffi` must be `true` or `false`"],
    ['src: "a/.."', "`src` must be a folder in the package"],
    ['unloaded: ["../a.blood"]', "`unloaded` has a path that is not in the package"],
    ['unloaded: ["C:/a.blood"]', "`unloaded` has a path that is not in the package"],
    ['unloaded: ["./c:a.blood"]', "`unloaded` has a path that is not in the package"],
    ['deps: [Dep { name: "a" }, Dep { name: "a" }]', "the dependency `a` occurs twice"],
    ['deps: [Dep { name: "a" }], test_deps: [Dep { name: "a" }]', "`a` occurs twice"],
    ['deps: [Dep { name: "a", source: . }]', "`source` must be a source"],
    ['deps: [Dep { name: "a", source: .Git {} }]', "`Git` needs a field `url`"],
    ...["\\u{D800}", "\\u{110000}", "\\u{}", "\\u6e", "\\x80", "\\q", "$x", "${}"].map((escape) => [
      `entry: "app.go${escape}ne"`,
      "the field `entry` must be a string",
    ]),
  ])
    assert.ok(parse(`Package { name: "app", ${more} }`).includes(message), more);
  assert.match(parse("Package { }"), /needs a field `name`/);
  assert.match(parse('Package { name: "app" } x'), /there is text after the end of `Package`/);
  write("main.blood", clean + "priv fn gone() {}\n");
  // Blood accepts parentheses, line breaks for commas and raw names.
  for (const entry of [
    'entry: ("app.gone")',
    'r#entry: "app.gone"',
    'entry:\n"app.gone"',
    'entry: "app.go\\u{6e}e"',
    'entry: "app.go\\x6ee"',
    'entry: r"app.gone"',
    'entry: "app.gone"\ndeps: [Dep { name: "lib", source: .\nPath { path: "../lib" } }]',
    'entry: "app.gone"\ndeps: [.Dep { name: "lib", source: DepSource.Path { path: "../lib" } }]',
    'entry: "app.gone"\ndeps: [Dep { name: "lib", source: DepSource.Workspace }]',
  ]) {
    write("package.blood", `Package {\nname: "app"\n${entry}\n}`);
    assert.doesNotMatch(run(0, "fix", "--dry-run"), /app\.gone/);
  }
  write("app/package.blood", 'Package { name: "app" }');
  write("app/main.blood", clean + "pub fn f(a: u64) -> bool { a > 1 }\n");
  for (const members of ["", "members: [1]"]) {
    write("workspace.blood", `Workspace { ${members} }`);
    run(2, "mutation", "--plan", "--all", "--root=app");
  }
});

test("a baseline leaves a warning for a file that is not UTF-8 text", (t) => {
  const { run, spawned, write } = project(t);
  write("main.blood", Buffer.from(clean + "// \xff\n", "latin1"));
  run(1, "dead-code", "--save-baseline=saved");
  const { stderr } = spawned(0, ["dead-code", "--baseline=saved"]);
  assert.match(stderr, /main\.blood:3: the file is not UTF-8 text on this line/);
});

test("doctor finds the CI file when it is not UTF-8 text", (t) => {
  const { run, write } = project(t);
  write(".gitlab-ci.yml", Buffer.from("# \xe9\nrun: blood-fallow\n", "latin1"));
  const checks = JSON.parse(run(0, "doctor", "-fjson")).checks;
  assert.equal(checks.find((c) => c.name === "CI").status, "ok");
});

/// Starts `watch`, and returns a function that waits for a report.
function watched(t, cwd, root) {
  const args = ["watch", "-fcompact", "--output-file=out.txt", "--root", root];
  const child = spawn(binary, args, { cwd });
  t.after(() => child.kill());
  const file = join(cwd, "out.txt");
  return async (matches) => {
    for (let i = 0; i < 400; i++) {
      if (existsSync(file) && matches(readFileSync(file, "utf8"))) return;
      await new Promise((wake) => setTimeout(wake, 25));
    }
    assert.fail("no new report");
  };
}

test(
  "watch sees a new source file with a name that is not UTF-8",
  { skip: onlyUtf8 },
  async (t) => {
    const { cwd, write } = project(t);
    write("main.blood", clean);
    const until = watched(t, cwd, ".");
    await until((text) => !text.includes("parse-error"));
    writeFileSync(bytes(cwd, "bad\xff.blood"), "namespace app\n");
    await until((text) => text.includes("parse-error"));
    rmSync(bytes(cwd, "bad\xff.blood"));
    await until((text) => !text.includes("parse-error"));
    // Both names have the same text on the screen, and only the second one is in the batch.
    writeFileSync(bytes(cwd, "a\xff\xef\xbf\xbd.blood"), "namespace app\n");
    const batch = 'Batch { name: "m", include: ["main.blood", "*xbd*xff.blood"] }';
    write("package.blood", `Package { name: "app", batches: [${batch}] }`);
    await new Promise((wake) => setTimeout(wake, 1500));
    renameSync(bytes(cwd, "a\xff\xef\xbf\xbd.blood"), bytes(cwd, "a\xef\xbf\xbd\xff.blood"));
    await until((text) => text.includes("parse-error"));
  },
);

test("watch sees a change of the workspace around a member", async (t) => {
  const { cwd, write } = member(t);
  write("ws/app/fixture.blood", "namespace app\n)\n");
  const until = watched(t, cwd, "ws/app");
  await until((text) => !text.includes("parse-error"));
  // Blood reads a project outside the list on its own, so the pattern then selects no file.
  write("ws/workspace.blood", 'Workspace { members: ["lib"] }');
  await until((text) => text.includes("parse-error"));
});

test("mcp answers a last message without a line break or tells that it is cut off", (t) => {
  const { spawned } = project(t);
  const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
  assert.equal(JSON.parse(spawned(0, ["mcp"], { input: ping }).stdout).id, 1);
  const cut = spawned(1, ["mcp"], { input: ping + "\n" + ping.slice(0, 20) });
  assert.equal(JSON.parse(cut.stdout).id, 1);
  assert.match(cut.stderr, /mcp: the input ended inside a message/);
});

test("init --guide keeps the text of AGENTS.md, its mode and a read-only file", (t) => {
  const { cwd, run, read, write } = project(t);
  const text = "This is a Blood package.\r\n";
  const file = join(cwd, "AGENTS.md");
  write("AGENTS.md", text);
  chmodSync(file, 0o444);
  assert.match(run(0, "init", "--guide"), /skipped .*AGENTS\.md: it is read-only/);
  assert.equal(read("AGENTS.md"), text);
  chmodSync(file, 0o640);
  assert.match(run(0, "init", "--guide"), /added the guide to/);
  assert.ok(read("AGENTS.md").startsWith(text));
  assert.equal(statSync(file).mode & 0o777, 0o640);
  assert.match(run(0, "init", "--guide"), /unchanged/);
  writeFileSync(file, Buffer.from([0xff, 0x0a]));
  assert.match(run(0, "init", "--guide"), /not UTF-8/);
});

test("mutation tells how to correct a shallow clone", (t) => {
  const { cwd, run, write } = project(t);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "one");
  git(cwd, "checkout", "-q", "-b", "work");
  write("main.blood", clean);
  git(cwd, "commit", "-q", "-am", "two");
  git(cwd, "checkout", "-q", "main");
  git(cwd, "commit", "-q", "--allow-empty", "-m", "three");
  git(cwd, "clone", "-q", "--depth=1", "--no-single-branch", "file://" + cwd, "copy");
  git(join(cwd, "copy"), "checkout", "-q", "work");
  const args = ["mutation", "--plan", "-fjson", "-r", "copy"];
  assert.match(JSON.parse(run(2, ...args)).message, /no common commit.*git fetch --unshallow/);
  assert.match(
    JSON.parse(run(2, ...args, "--base", "nothing")).message,
    /does not know the commit `nothing`; fetch it/,
  );
});

test("audit reads the files that git archive leaves out", (t) => {
  const { cwd, run, write } = project(t);
  mkdirSync(join(cwd, "sub"));
  write("sub/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("sub/main.blood", problem);
  write(".gitattributes", "main.blood export-ignore\n");
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "one");
  const total = (status, ...args) =>
    JSON.parse(run(status, "audit", "--base", "main", "-fjson", ...args)).total_issues;
  assert.equal(total(0), 0);
  assert.equal(total(0, "-r", "sub"), 0);
  write("sub/main.blood", problem + "priv fn gone() {}\n");
  assert.equal(total(1, "-r", "sub"), 1);
  // A folder that the base does not have.
  mkdirSync(join(cwd, "new"));
  write("new/package.blood", 'Package { name: "app", entry: "app.main" }');
  write("new/main.blood", problem);
  assert.equal(total(1, "-r", "new"), 1);
});

test("a server tells why it ends the session", (t) => {
  const { spawned } = project(t);
  const large = "a".repeat(64 * 1024 * 1024 + 1);
  for (const [server, input, cause] of [
    ["mcp", large, /mcp: a message is larger than 64 MiB/],
    ["lsp", large, /lsp: a message is larger than 64 MiB/],
    ["lsp", "Content-Length: 99999999\r\n\r\n{", /lsp: a message is larger than 64 MiB/],
    ["lsp", "nothing\r\n\r\n", /lsp: a message does not start with a valid Content-Length/],
    ["lsp", "Content-Length: 9\r\n\r\n{", /lsp: the input ended inside a message/],
  ])
    assert.match(spawned(1, [server], { input }).stderr, cause);
});

test("a file name cannot make a row or a CI command", (t) => {
  const { cwd, run, write, spawned } = project(t);
  const names = ["a\n::error::b.blood", "::error::c.blood", "d##[error]\u001b[31m\r.blood"];
  const source =
    'namespace app.z\npriv fn gone(a: u64) { if a == 1 { std.sys.Env.var("::x\\n::y") } }\n';
  for (const name of names) write(name, source);
  git(cwd, "init", "-q");
  const bad = /^\s*::(?!error file=)|##\[error\](?!.*::)|\r/m;
  for (const args of [
    ["--all"],
    ["-fcompact"],
    ["-fgithub-annotations"],
    ["-fmarkdown"],
    ["-fgithub-summary"],
    ["health", "--coverage-gaps", "--file-scores", "--targets", "--all"],
    ["flags"],
    ["trace", "app.z.gone"],
    ["trace", "--dependency", "std"],
    ["fix", "--dry-run"],
    ["mutation", "--all", "--plan"],
    ...names.map((name) => ["inspect", "--file", name]),
    ["guard", ...names],
    ["inspect", "--file", "no\n::error::file"],
  ]) {
    const { stdout, stderr } = spawnSync(binary, args, { cwd, encoding: "utf8" });
    assert.doesNotMatch(stdout + stderr, bad, args.join(" "));
  }
  const rows = run(1, "-fcompact").trim().split("\n");
  assert.deepEqual(
    rows.map((row) => row.replace(/: .*/, "")),
    [
      "\\x3a:error::c.blood:1",
      "a\\n::error::b.blood:1",
      "d#\\x23[error]\\x1b[31m\\r.blood:1",
      "main.blood:3",
    ],
  );
  assert.equal(run(1, "-fgithub-annotations").trim().split("\n").length, 4);
  assert.match(spawned(2, ["inspect", "--file", "x\ny"]).stderr, /`x\\ny`\n$/);
});

test("explain refuses the options that have no effect on it", (t) => {
  const { run } = project(t);
  for (const flag of [
    "--all",
    "--report-only",
    "--fail-on-findings",
    "--only-rules=dead-public",
    "-cx",
  ])
    assert.match(
      JSON.parse(run(2, "explain", "dead-private", "-fjson", flag)).message,
      /does not apply to `explain`/,
    );
  run(2, "explain", "dead-private", "-fsarif");
  run(0, "explain", "dead-private", "-r.", "--quiet", "-o", "text");
});

test("the hook commands tell that blood-fallow is not on PATH", (t) => {
  const { cwd, spawned } = project(t);
  git(cwd, "init", "-q");
  const bin = join(cwd, "bin");
  mkdirSync(bin);
  const env = { ...process.env, PATH: "/usr/bin:/bin" };
  const missing = /no blood-fallow on PATH/;
  assert.match(spawned(0, ["init", "--hooks"], { env }).stderr, missing);
  assert.match(spawned(0, ["setup", "hooks"], { env }).stderr, missing);
  const report = (options) => {
    const result = spawnSync(binary, ["doctor", "-fjson"], { cwd, encoding: "utf8", ...options });
    return JSON.parse(result.stdout).checks.find((c) => c.name === "blood-fallow");
  };
  assert.equal(report({ env }).status, "info");
  symlinkSync(binary, join(bin, "blood-fallow"));
  env.PATH += ":" + bin;
  assert.equal(spawned(0, ["setup", "hooks"], { env }).stderr, "");
  assert.equal(report({ env }).status, "ok");
});

test("a new workspace without members gets a message about its members", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "package.blood"));
  write("workspace.blood", "Workspace {\n    members: []\n}\n");
  assert.match(JSON.parse(run(2, "-fjson")).message, /has no package; .* `members`/);
});

test("duplication counts the definitions of the project", (t) => {
  const { run } = project(t);
  assert.match(run(0, "duplication"), /2 definitions/);
});

test("code after a mistake in a file keeps the definitions that it can use", (t) => {
  const { run, write } = project(t);
  write(
    "package.blood",
    'Package { name: "app", entry: "app.main", deps: [Dep { name: "extra", source: .Path { path: "extra" } }] }',
  );
  const helper =
    "namespace app\npub fn help() -> u64 { 1 }\npub fn alone() {}\n" +
    "pub struct Box { value: u64 }\npub fn Box.open(b: Box) -> u64 { b.value }\n";
  const uses =
    "pub fn later(b: Box) -> u64 { help() + b.open() + extra.count() }\n" +
    "pub fn main() { let n = later(Box { value: 1 }) }\n";
  const row = (cause) => [`main.blood:2: parse-error: ${cause}`];
  write("helper.blood", helper);
  for (const [mistake, cause] of [
    ['const A: str = "a', "a string or an interpolation has no end"],
    ['const A: str = "a${b"', "a string or an interpolation has no end"],
    ["const A: u64 = (1", "a bracket has no partner"],
    ["const A: [char; 1] = ['ab]", "Blood does not accept a character on this line"],
    ["priv fn a() { if true { }", "a bracket has no partner"],
  ]) {
    write("main.blood", "namespace app\n" + mistake + "\n" + uses);
    const rows = run(1, "-fcompact").trimEnd().split("\n");
    assert.deepEqual(
      rows.filter((r) => r.startsWith("main.blood:2: parse-error")),
      row(cause),
      mistake,
    );
    // The mistake hides no finding about code that no word after it can use.
    assert.deepEqual(
      rows.filter((r) => !r.startsWith("main.blood")),
      ["helper.blood:3: dead-public: nothing uses function `app.alone`"],
      mistake,
    );
    const plan = JSON.parse(run(0, "fix", "--dry-run", "-fjson"));
    assert.ok(!JSON.stringify(plan).includes("app.help"), mistake);
    assert.deepEqual(plan.plan.files, [], mistake);
  }
});

test("a definition inside another one tells that a bracket is missing", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npriv fn a() {\npub fn main() { a() }\n}\n");
  assert.match(
    run(1, "-fcompact"),
    /^main\.blood:3: parse-error: a definition starts inside another one, so a bracket is missing before it$/m,
  );
});

test("the commands without findings tell about a file with a mistake", (t) => {
  const { spawned, write } = project(t);
  write("main.blood", problem + 'const A: str = "a\n');
  for (const args of [["trace", "app.main"], ["flags"], ["fix", "--dry-run"]])
    assert.match(
      spawned(0, args).stderr,
      /^blood-fallow: main\.blood:4: a string or an interpolation has no end; the results can be wrong$/m,
    );
});

test("a block comment hides no definition", (t) => {
  const { run, write } = project(t);
  for (const comment of ["/* note */", '/* a "\n } */']) {
    write("main.blood", clean + comment + "\npriv fn lost() {}\n");
    const rows = run(1, "-fcompact");
    assert.match(rows, /^main\.blood:3: parse-error: Blood does not accept a character/m);
    assert.match(rows, /dead-private: nothing uses function `app\.lost`/);
  }
});

test("a file that is not UTF-8 text is a problem, also in a comment or a string", (t) => {
  const { run, write } = project(t);
  for (const text of ["// \xe9\n", 'pub const A: str = "\xe9"\n', "priv fn \xe9() {}\n"]) {
    write("main.blood", Buffer.from(clean + text, "latin1"));
    assert.match(
      run(1, "-fcompact"),
      /^main\.blood:3: parse-error: the file is not UTF-8 text on this line$/m,
    );
  }
});

test("a selection of analyses refuses the options that only other analyses use", (t) => {
  const { run } = project(t);
  const message = (...args) => JSON.parse(run(2, ...args, "-fjson")).message;
  for (const [analysis, option, need] of [
    ["architecture", "--coverage=x", "`health`"],
    ["dead-code", "--max-crap=9", "`health`"],
    ["health", "--near", "`duplication`"],
    ["duplication", "--type-aware", "`dead-code` or `health`"],
  ])
    assert.equal(
      message("--only-analyses", analysis, option),
      `\`${option.split("=")[0]}\` has no effect without the analysis ${need}; add it to \`--only-analyses\``,
    );
  assert.equal(
    message("--skip-analyses", "duplication", "--near"),
    "`--near` has no effect without the analysis `duplication`; remove it from `--skip-analyses`",
  );
  run(1, "--only-analyses", "duplication,dead-code", "--mode", "loose");
  for (const [args, need] of [
    [["--score", "--sort", "lines"], "`--sort` has no effect without `--complexity`"],
    [["--score", "--since", "6m"], "`--since` has no effect without `--hotspots` or `--targets`"],
  ])
    assert.equal(message("health", ...args), need);
});

test("the shell hook reads an event with a byte order mark and tells about one it cannot read", (t) => {
  const { spawned } = project(t);
  const hook = (status, input) => spawned(status, ["setup", "hooks", "run"], { input }).stderr;
  const event = (command, tool_name = "Bash") =>
    JSON.stringify({ tool_name, tool_input: { command } });
  hook(2, event("git commit -m a"));
  hook(2, "\ufeff" + event("git commit -m a"));
  hook(2, event(`cat <<'E' > a\n${"a".repeat(2 ** 21)}\nE\ngit commit -m a`));
  assert.equal(hook(0, event("git status")), "");
  assert.equal(hook(0, event(undefined, "Read")), "");
  for (const input of ["", '{"tool_input":', "[]", event(undefined), event(1)])
    assert.equal(
      hook(1, input),
      "blood-fallow: the hook cannot read its event on stdin, so it did not check the project\n",
      input,
    );
});

test("a manifest with a mistake stops the run", (t) => {
  const { run, write } = project(t);
  const message = () => JSON.parse(run(2, "-fjson")).message;
  write("package.blood", 'Package {\n  name: "app",\n  entry: "app.main\n}');
  assert.match(message(), /package\.blood:3: a string or an interpolation has no end, so Blood/);
  write("package.blood", 'Package {\n  name: "app", deps: [\n}');
  assert.match(message(), /package\.blood:\d: a bracket has no partner, so Blood/);
  write("package.blood", 'package { name: "app" }');
  assert.match(message(), /package\.blood must start with `Package \{`$/);
});

test("a source file can have a drop of blood as its extension", (t) => {
  const { cwd, run, write } = project(t);
  rmSync(join(cwd, "main.blood"));
  write("main.\u{1FA78}", problem);
  write("a_tests.\u{1FA78}", 'namespace app\ntest "a" { lost() }\n');
  assert.equal(
    run(0, "-fcompact"),
    "main.\u{1FA78}:3: test-only: no code outside tests uses function `app.lost`\n",
  );
});

test("the path patterns of a manifest select the same files as in Blood", (t) => {
  const { cwd, run, write } = project(t);
  const manifest = (rest) =>
    write("package.blood", `Package { name: "app", entry: "app.main", ${rest} }`);
  write("main.blood", clean);
  for (const dir of ["gen", "a", "a/gen"]) mkdirSync(join(cwd, dir));
  write("gen/x.blood", problem.replace("main", "one"));
  write("a/gen/x.blood", problem.replace("main", "two"));
  for (const pattern of ["**/gen/**", "**/gen/*.blood", "./**/gen/**"]) {
    manifest(`unloaded: ["${pattern}"]`);
    assert.equal(run(0, "-fcompact"), "", pattern);
  }
});

test("a workspace has the members of a star and not another workspace in a folder", (t) => {
  const { cwd, run, write } = project(t);
  const dead = (file) => `${file}:3: dead-private: nothing uses function \`app.lost\`\n`;
  for (const dir of ["one", "one/deep", "sub"]) mkdirSync(join(cwd, dir));
  rmSync(join(cwd, "main.blood"));
  rmSync(join(cwd, "package.blood"));
  for (const dir of ["one", "one/deep"]) {
    write(dir + "/package.blood", 'Package { name: "app", entry: "app.main" }');
    write(dir + "/main.blood", problem);
  }
  write("workspace.blood", 'Workspace { members: ["*"] }');
  assert.equal(run(1, "-fcompact"), dead("one/main.blood"));
  rmSync(join(cwd, "workspace.blood"));
  write("package.blood", 'Package { name: "app", entry: "app.main" }');
  write("main.blood", clean);
  write("sub/x.blood", problem.replace("main", "one"));
  write("sub/workspace.blood", "Workspace { members: [] }");
  assert.equal(run(0, "-fcompact"), "");
  // With other text, the file is a source file.
  write("sub/workspace.blood", "namespace app\npriv fn gone() {}\n");
  assert.match(run(1, "-fcompact"), /^sub\/workspace\.blood:/m);
});

test("the main function can be in a namespace with a capital letter", (t) => {
  const { run, write } = project(t);
  write("package.blood", 'Package { name: "app", entry: "App.Core.main" }');
  write("main.blood", "namespace App.Core\npub fn main() {}\npub fn alone() {}\n");
  // Without a main function, the package is a library and `alone` is its interface.
  assert.match(run(1, "-fcompact"), /dead-public: nothing uses function `App\.Core\.alone`/);
});

test("a baseline option has an effect with each selection of analyses", (t) => {
  const { read, run, write } = project(t);
  write("blood-fallow.json", '{"baseline":"missing.json"}');
  for (const args of [
    ["--only-analyses", "architecture"],
    ["--skip-analyses", "dead-code"],
    ["watch", "--once", "--only-analyses", "health"],
  ]) {
    run(2, ...args);
    run(0, ...args, "--no-baseline");
  }
  run(2, "--only-analyses", "architecture", "--baseline", "absent.json");
  run(0, "--only-analyses", "architecture", "--save-baseline", "saved.json");
  assert.deepEqual(JSON.parse(read("saved.json")).ids, []);
});

test("audit does not report old code as new after the correction of a mistake", (t) => {
  const { cwd, read, spawned, write } = project(t);
  const audit = (status) => {
    const { stdout, stderr } = spawned(status, ["audit", "--base", "HEAD", "-fjson"]);
    return { symbols: JSON.parse(stdout).findings.map((f) => f.message), stderr };
  };
  const manifest = 'Package { name: "app", entry: "app.main"';
  const rest = "priv fn b() { help() }\n";
  write("main.blood", "namespace app\npub fn main() { a() }\n");
  write("help.blood", "namespace app\npub fn help() {}\npub fn used() {}\n");
  write("x.blood", "namespace app\npriv fn a() {\nif true {\n}\n" + rest);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "bracket");
  write("x.blood", "namespace app\npriv fn a() {\nif true { }\n}\n" + rest);
  let result = audit(0);
  assert.deepEqual(result.symbols, []);
  assert.match(
    result.stderr,
    /^blood-fallow: the base version has a mistake \(x\.blood:2: a bracket has no partner\), so/,
  );
  // A name that the base version does not have is new.
  write("x.blood", "namespace app\npriv fn a() {\nif true { }\n}\n" + rest + "priv fn c() {}\n");
  assert.deepEqual(audit(1).symbols, ["nothing uses function `app.c`"]);

  write("package.blood", manifest);
  git(cwd, "commit", "-q", "-a", "-m", "manifest");
  write("package.blood", manifest + " }");
  result = audit(0);
  assert.deepEqual(result.symbols, []);
  assert.match(
    result.stderr,
    /has a mistake \(package\.blood:1: a bracket has no partner, so Blood/,
  );
  // The mistake can also be a byte that is not UTF-8, in the manifest and in a source file.
  write("package.blood", Buffer.from(manifest + " } // \xe9", "latin1"));
  write("help.blood", Buffer.from(read("help.blood") + "// \xe9\n", "latin1"));
  git(cwd, "commit", "-q", "-a", "-m", "latin1");
  write("package.blood", manifest + " }");
  write("help.blood", "namespace app\npub fn help() {}\npub fn used() {}\n");
  result = audit(0);
  assert.deepEqual(result.symbols, []);
  assert.match(result.stderr, /has a mistake \(package\.blood is not UTF-8 text\), so/);

  write("new.blood", "namespace app\npriv fn d() {}\npriv fn e() { d() }\n");
  assert.deepEqual(audit(1).symbols, ["nothing uses this file"]);
});

test("a definition in a place where Blood accepts none tells that a bracket is missing", (t) => {
  const { read, run, write } = project(t);
  write("help.blood", "namespace app\npub fn help() -> u64 { 1 }\npub fn alone() {}\n");
  write("main.blood", "namespace app\npub fn main() { run() }\n");
  const run_ = "pub fn run() { let q = help() }\n";
  const contract =
    "struct S { a: u64 }\npub trait T {\n    fn t(x: Self) -> u64\n}\n" +
    "pub fn use(s: S) -> u64 { T.t(s) }\n";
  const cases = [
    [run_ + 'priv fn dead() {\nif true { }\ntest "x" { assert help() == 1 }\n}\n', 5],
    ["pub struct S {\n    a: u64\n" + run_ + "}\n", 4],
    ["pub enum E {\n    A\n    B\n" + run_ + "}\n", 5],
    [run_ + "priv fn dead() {\nstruct Q { a: u64 }\n}\n", 4],
    [run_ + "priv fn dead() {\nimpl<X: Y> Z for X { }\n}\n", 4],
    [contract + "impl T for S {\n    fn t(x: S) -> u64 { x.a }\n" + run_ + "}\n", 9],
  ];
  for (const [text, line] of cases) {
    write("x.blood", "namespace app\n" + text);
    const rows = run(1, "-fcompact");
    assert.ok(
      rows.startsWith(
        `x.blood:${line}: parse-error: a definition starts inside another one, so a bracket is missing before it\n`,
      ),
      rows,
    );
    assert.deepEqual(
      rows.split("\n").filter((r) => r.startsWith("help.blood")),
      ["help.blood:3: dead-public: nothing uses function `app.alone`"],
    );
    const plan = JSON.parse(run(0, "fix", "--dry-run", "-fjson")).plan;
    assert.deepEqual(plan.files, []);
    assert.ok(read("x.blood").includes("help()"));
  }
});

test("a bracket at a wrong place tells about the mistake, also when the numbers are equal", (t) => {
  const { run, write } = project(t);
  write("help.blood", "namespace app\npub fn help(n: u64) {}\npub fn alone() {}\n");
  for (const [text, message] of [
    [
      "pub fn main() {\n(    let n = 1\n    helpn)\n}\n",
      "3: parse-error: a statement starts inside `(` or `[`, so a bracket is missing before it",
    ],
    [
      "{pub fn main() {\n    if true  help(1) }\n}\n",
      "2: parse-error: a definition starts inside another one, so a bracket is missing before it",
    ],
  ]) {
    write("main.blood", "namespace app\n" + text + "priv fn last() {}\n");
    assert.ok(run(1, "-fcompact").startsWith(`main.blood:${message}\n`), text);
  }
  assert.doesNotMatch(run(1, "-fcompact"), /app\.help/);
});

test("code that Blood accepts gives no message about a bracket", (t) => {
  const { spawned, write } = project(t);
  for (const text of [
    "priv fn f(pub: u64, type: u64) -> u64 {\n    let test_ = type\n    pub\n}\n",
    "priv fn f(\n    g:\n    fn(u64) -> u64\n) -> u64 { g(1) }\n",
    "const F: fn(u64) -> u64 =\n    fn(x: u64) -> u64 { x }\n",
    "impl T for (u64, u64) {\n    @inline\n    pub fn t(x: Self) -> u64 { 1 }\n}\n",
    "impl T for u64 { fn t(x: Self) -> u64 { 1 } }\n",
    "layer L(a: u64): Q needs { R } {\n    fn q() -> u64 { 1 }\n}\n",
    'const A: str = "a\npub fn x() {\n" // note\nconst B: bool = "a\nb" is "c"\n',
    "priv fn f(impl: u64, a: u64, b: bool) {\n    let struct_ = impl < a && b\n    x.test\n}\n",
  ]) {
    write("main.blood", clean + "pub trait T { fn t(x: Self) -> u64 }\n" + text);
    const { stdout, stderr } = spawned(0, ["--report-only", "-fcompact"]);
    assert.doesNotMatch(stdout + stderr, /parse-error|bracket/, text);
  }
});

test("fix keeps a definition whose lines can belong to a definition of their own", (t) => {
  const { read, spawned, write } = project(t);
  // Blood accepts `run` as an operation of the trait, so only the layout shows the mistake.
  const text =
    "namespace app\npub fn main() {}\npub trait T {\n    fn t(x: Self) -> u64\npub fn run() { help() }\n}\npub fn help() {}\n";
  write("main.blood", text);
  const { stdout, stderr } = spawned(0, ["fix", "--dry-run", "-fjson"]);
  assert.deepEqual(JSON.parse(stdout).plan.files, []);
  assert.match(stderr, /^blood-fallow: main\.blood:5: this function is in the braces of/m);
  assert.doesNotMatch(spawned(0, ["--report-only", "-fcompact"]).stdout, /app\.help/);
  assert.equal(read("main.blood"), text);
});

test("each mistake in the quotes of a file keeps the definitions that its code can use", (t) => {
  const { run, write } = project(t);
  write("help.blood", "namespace app\npub fn help() -> u64 { 1 }\npub fn alone() {}\n");
  const open = 'const A: str = "a\npub fn main() { let q = help() }\n';
  for (const [end, cause] of [
    [`priv const QUOTE: u8 = '"'\n`, "Blood does not accept a character on this line"],
    ['// the " sign\n', "a quote is missing before this line"],
  ]) {
    write("main.blood", "namespace app\n" + open + end);
    const rows = run(1, "-fcompact");
    assert.match(rows, new RegExp(`^main\\.blood:4: parse-error: ${cause}$`, "m"));
    assert.deepEqual(
      rows.split("\n").filter((r) => r.startsWith("help.blood")),
      ["help.blood:3: dead-public: nothing uses function `app.alone`"],
      end,
    );
  }
});

test("text in a string after a missing quote makes no cycle of namespaces", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npub fn main() { app.a.f() }\n");
  write("b.blood", "namespace app.b\npub fn h() { app.a.f() }\n");
  write(
    "a.blood",
    'namespace app.a\npub fn f() {}\nconst Q: str = "x\nconst R: str = "\npub fn t() { app.b.h() }\n"\n',
  );
  const rows = run(1, "-fcompact");
  assert.match(rows, /^a\.blood:\d: parse-error/m);
  assert.doesNotMatch(rows, /circular-dependency/);
});

test("a path pattern with a needless part matches nothing, as in Blood", (t) => {
  const { cwd, run, write } = project(t);
  mkdirSync(join(cwd, "a"));
  write("main.blood", clean);
  write("a/x.blood", 'namespace app\npriv fn lost() {}\ntest "x" { lost() }\n');
  for (const [pattern, excluded] of [
    ["a", true],
    ["./a/", true],
    ["a//x.blood", false],
    ["a/./x.blood", false],
  ]) {
    write(
      "package.blood",
      `Package { name: "app", batches: [Batch { name: "m", include: ["main.blood"] }, Batch { name: "t", marks: [.Test], include: ["a"], exclude: ["${pattern}"] }] }`,
    );
    const rows = run(0, "--report-only", "-fcompact");
    assert.equal(rows.includes("test-only"), excluded, pattern);
  }
});

test("a call without its first bracket keeps the functions that it names", (t) => {
  const { run, write } = project(t);
  write("help.blood", "namespace app\npub fn help(n: u64) {}\npub fn alone() {}\n");
  for (const call of ["helpn)", "printhelp(n))"]) {
    write("main.blood", `namespace app\npub fn main() {\n    let n = 1\n    ${call}\n}\n`);
    assert.equal(
      run(1, "-fcompact"),
      "main.blood:4: parse-error: a bracket has no partner\n" +
        "help.blood:3: dead-public: nothing uses function `app.alone`\n",
    );
  }
});

test("only the trait of an operation decides if the operation is a mistake", (t) => {
  const { spawned, write } = project(t);
  const trait = "pub trait Show {\n    fn mine(x: Self) -> u64\n}\n";
  const implement = (name) =>
    `pub struct S { a: u64 }\nimpl ${name} for S {\nfn show(x: S) {}\n}\n`;
  const error = /^b\.blood:\d: parse-error: a definition starts inside another one/m;
  const hint = /^blood-fallow: b\.blood:\d: this function is in the braces of/m;
  write("main.blood", clean + trait);
  for (const [name, namespace, wrong] of [
    ["Show", "app", true],
    ["app.Show", "app.b", true],
    ["std.Show", "app", false],
    // Blood does not look in the namespace above.
    ["Show", "app.b", false],
    ["other.Show", "app", false],
    ["Show<u64>", "app", true],
  ]) {
    write("b.blood", `namespace ${namespace}\n` + implement(name));
    const { stdout, stderr } = spawned(0, ["--report-only", "-fcompact"]);
    assert.equal(error.test(stdout), wrong, name + " in " + namespace);
    assert.equal(hint.test(stderr), !wrong, name + " in " + namespace);
  }
});

test("a mistake that the result does not show gives a message", (t) => {
  const { cwd, spawned, write } = project(t);
  const broken =
    "namespace app\npub fn live() {}\npriv fn a() { if true {\n}\npriv fn b() { old() }\n";
  const message =
    /^blood-fallow: x\.blood:3: a bracket has no partner; the result leaves out findings that depend on this file$/m;
  write("main.blood", "namespace app\npub fn main() { live() }\n");
  write("help.blood", "namespace app\npub fn old() {}\n");
  write("x.blood", broken);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");
  write("help.blood", "namespace app\npub fn old() {}\npub fn added() {}\n");
  write("x.blood", broken + "priv fn fresh() { added() }\n");
  const audit = spawned(0, ["audit", "--base", "HEAD", "-fcompact"]);
  assert.equal(audit.stdout, "");
  assert.match(audit.stderr, message);
  // A baseline can have the finding too. A run that reports it needs no message.
  assert.equal(spawned(1, ["dead-code", "--save-baseline", "base.json"]).stderr, "");
  assert.match(spawned(0, ["dead-code", "--baseline", "base.json"]).stderr, message);
});

test("fix keeps the code that a broken attribute or raw string hides", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npub fn main() { keep() run() }\n");
  write(
    "help.blood",
    "namespace app\npub fn keep() {}\npub fn help() -> u64 { 1 }\npriv fn lost() {}\n",
  );
  const plan = () => JSON.parse(run(0, "fix", "--dry-run", "-fjson"));
  write(
    "x.blood",
    'namespace app\npub fn run() {}\n@budget(max_steps: 3\ntest "x" { assert help() == 1 }\n)\npriv fn dead() {}\n',
  );
  assert.match(run(1, "-fcompact"), /^x\.blood:4: parse-error: a definition starts inside/m);
  assert.deepEqual(plan().plan.files, []);
  write(
    "x.blood",
    'namespace app\nconst A: str = r#"text"\npub fn run() { let q = help() }\nconst B: str = r#"text"#\n',
  );
  const fixes = plan().fixes.map((f) => [f.message, f.skip_reason]);
  assert.deepEqual(fixes, [
    ["nothing uses function `app.help`", "named_in_text"],
    ["nothing uses function `app.lost`", undefined],
  ]);
});

test("an attribute that goes on past a definition gives a parse-error", (t) => {
  const { run, write } = project(t);
  write("main.blood", "namespace app\npub fn main() { keep() run() }\n");
  write("help.blood", "namespace app\npub fn keep() {}\npub fn help() -> u64 { 1 }\n");
  const nested = "a definition starts inside another one";
  const check = (code, line, cause) => {
    write("x.blood", "namespace app\npub fn run() {}\n" + code);
    const lines = run(1, "-fcompact").split("\n");
    assert.ok(
      lines.some((l) => l.startsWith(`x.blood:${line}: parse-error: ${cause}`)),
      code + lines,
    );
    assert.ok(!lines.some((l) => l.includes("app.help")), code + lines);
    assert.deepEqual(JSON.parse(run(0, "fix", "--dry-run", "-fjson")).plan.files, [], code);
  };
  // The attribute can end before a later definition, or hide the rest of the file.
  for (const rest of ["priv fn dead() {}\n", ""]) {
    for (const definition of [
      "fn a() { let _ = help() }",
      "pub fn a() { let _ = help() }",
      "priv fn a() { let _ = help() }",
      "@inline pub fn a() { let _ = help() }",
      "pub linear struct A { n: u64 = help() }",
      "pub const A: u64 = help()",
      "priv type A = u64 where help() == 1",
      "priv shareable extern service A { fn a() -> u64 { help() } }",
      "impl<T: Show> Show for Vec<T> { fn show(x: Vec<T>) -> u64 { help() } }",
      'test "a" { assert help() == 1 }',
    ]) {
      check(`@budget(max_steps: 3\n${definition}\n)\n${rest}`, 4, nested);
      check(`@budget(max_steps: 3 ${definition}\n)\n${rest}`, 3, nested);
    }
  }
  // An operation can have an attribute too.
  check(
    "impl Show for A {\n    @budget(max_steps: 3\n    fn show(a: A) { let _ = help() }\n    )\n}\n",
    5,
    nested,
  );
  // Blood refuses an attribute without a definition.
  check("@budget(max_steps: help())\n", 3, "no definition comes after this code");
  // Words in an argument are not definitions.
  write(
    "x.blood",
    'namespace app\n@deriver(gen, outputs: ["struct {T}W", "impl Show for {T}W"])\n@budget(\n    max_steps: 3\n)\npub fn run() { let _ = help() }\n',
  );
  assert.equal(run(0, "-fcompact"), "");
});

test("schema manifest v3 derives commands, flags, tools, resources, and agent catalogs", (t) => {
  const { run } = project(t);
  const schema = JSON.parse(run(0, "schema"));
  assert.equal(schema.manifest_version, "3");
  assert.ok(
    Array.isArray(schema.command_details) &&
      schema.command_details.length === schema.commands.length,
  );
  const fixDetail = schema.command_details.find((c) => c.name === "fix");
  assert.equal(fixDetail.agent_use, "preview-first");
  assert.equal(schema.command_details.find((c) => c.name === "mutation").agent_use, "plan-first");
  assert.equal(schema.command_details.find((c) => c.name === "watch").agent_use, "never");
  assert.ok(
    Array.isArray(schema.flags) &&
      schema.flags.some((f) => f.name === "--root" && f.aliases.includes("-r")) &&
      schema.flags.some((f) => f.name === "--operators" && f.commands.includes("mutation")) &&
      schema.flags.some(
        (f) => f.name === "--exclude-operators" && f.commands.includes("mutation"),
      ) &&
      schema.flags.some((f) => f.name === "--kill-matrix" && f.commands.includes("mutation")),
  );
  assert.ok(
    Array.isArray(schema.mutation_operators) &&
      schema.mutation_operators.length === 16 &&
      schema.mutation_operators.filter((op) => op.tier === "default").length === 11 &&
      schema.mutation_operators.filter((op) => op.tier === "opt-in").length === 5 &&
      schema.mutation_operators.every(
        (op) =>
          typeof op.name === "string" &&
          (op.tier === "default" || op.tier === "opt-in") &&
          typeof op.summary === "string" &&
          op.summary.length > 0,
      ),
  );
  assert.deepEqual(
    schema.$defs.mutant.properties.operator.enum,
    schema.mutation_operators.map((op) => op.name),
  );
  assert.deepEqual(schema.$defs.mutant.properties.killing_tests, { $ref: "#/$defs/strings" });
  assert.deepEqual(schema.$defs.authored_mutant.properties.killing_tests, {
    $ref: "#/$defs/strings",
  });
  assert.deepEqual(schema.$defs.mutation.properties.kill_matrix, { $ref: "#/$defs/kill_matrix" });
  assert.deepEqual(schema.$defs.kill_matrix_test.required, ["name", "kills", "unique_kills"]);
  assert.ok(Array.isArray(schema.task_matrix) && schema.task_matrix.length > 0);
  assert.ok(Array.isArray(schema.agent_rules) && schema.agent_rules.length > 0);
  assert.ok(typeof schema.agent_guide === "string" && schema.agent_guide.includes("fix_preview"));
  assert.equal(schema.mcp_tools.length, 14);
  assert.ok(
    schema.subcommand_details.some((c) => c.name === "mutation tasks" && c.agent_use === "run"),
  );
  assert.ok(
    schema.subcommand_details.some((c) => c.name === "mutation inspect" && c.agent_use === "run"),
  );
  assert.ok(
    schema.subcommand_details.some(
      (c) => c.name === "mutation verify-tests" && c.agent_use === "ask-first",
    ),
  );
  assert.ok(schema.subcommands.mutation.includes("verify-tests"));
  assert.ok(schema.$defs["mutation-verify-tests"]);
  assert.equal(schema.mcp_tools.find((x) => x.name === "fix_apply").modifies_source, true);
  assert.equal(schema.mcp_tools.find((x) => x.name === "fix_preview").read_only, true);
  assert.equal(schema.mcp_resources.length, 6);
  assert.ok(
    schema.mcp_resources.some(
      (r) =>
        r.uri === "skill://blood-fallow/{path}" &&
        r.mime_type === "text/markdown" &&
        r.template === true,
    ),
  );
  assert.equal(schema.agent_hosts.length, 6);
  assert.deepEqual(
    schema.agent_hosts.map((h) => h.name),
    ["claude", "codex", "opencode", "cursor", "gemini", "copilot"],
  );
  assert.equal(schema.$defs.fix.properties.plan_id.type, "string");
  assert.deepEqual(schema.$defs["agent-setup"].required, [
    "kind",
    "exit_code",
    "mode",
    "dry_run",
    "harnesses",
    "evidence",
    "steps",
    "next_actions",
  ]);
  assert.deepEqual(schema.$defs["agent-setup"].properties.harnesses, { $ref: "#/$defs/strings" });
});

test("mcp server exposes expanded tools, resources, and safe two-step fix_preview/fix_apply", (t) => {
  const { cwd, read, write, spawned } = project(t);
  const send = (messages) => {
    const input = messages.map((m) => JSON.stringify(m)).join("\n") + "\n";
    const result = spawned(0, ["mcp", "--root", cwd], { input });
    return result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  };

  const responses = send([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 3, method: "resources/list", params: {} },
    { jsonrpc: "2.0", id: 4, method: "resources/templates/list", params: {} },
    { jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "blood-fallow://tasks" } },
    {
      jsonrpc: "2.0",
      id: 6,
      method: "resources/read",
      params: { uri: "blood-fallow://explain/dead-private" },
    },
    { jsonrpc: "2.0", id: 7, method: "resources/read", params: { uri: "blood-fallow://missing" } },
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "check", arguments: { analysis: "dead-code" } },
    },
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: {
        name: "mutation",
        arguments: {
          all: true,
          operators: ["default"],
          exclude_operators: ["return-value"],
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "fix_preview", arguments: {} },
    },
  ]);

  assert.equal(responses[0].result.capabilities.resources.subscribe, false);
  assert.ok(responses[0].result.instructions.includes("fix_preview"));
  assert.equal(responses[1].result.tools.length, 14);
  assert.equal(responses[2].result.resources.length, 4);
  assert.equal(
    responses[3].result.resourceTemplates[0].uriTemplate,
    "blood-fallow://explain/{rule}",
  );
  assert.ok(JSON.parse(responses[4].result.contents[0].text).task_matrix.length > 0);
  assert.equal(JSON.parse(responses[5].result.contents[0].text).rules[0].rule, "dead-private");
  assert.equal(responses[6].error.code, -32002);
  assert.equal(responses[7].result.isError, false);
  assert.equal(responses[7].result.structuredContent.kind, "dead-code");
  assert.equal(responses[8].result.isError, false);
  assert.equal(responses[8].result.structuredContent.kind, "mutation-plan");

  const preview = responses[9].result.structuredContent;
  assert.match(preview.plan_id, /^sha256:[0-9a-f]{64}$/);
  assert.equal(read("main.blood"), problem);

  const [badId] = send([
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "fix_apply", arguments: { plan_id: "sha256:bad" } },
    },
  ]);
  assert.equal(badId.result.isError, true);
  assert.equal(read("main.blood"), problem);

  write("main.blood", problem + "// edited\n");
  const [stale] = send([
    {
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "fix_apply", arguments: { plan_id: preview.plan_id } },
    },
  ]);
  assert.equal(stale.result.isError, true);
  assert.equal(read("main.blood"), problem + "// edited\n");

  write("main.blood", problem);
  const [applied] = send([
    {
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "fix_apply", arguments: { plan_id: preview.plan_id } },
    },
  ]);
  assert.equal(applied.result.isError, false);
  assert.equal(applied.result.structuredContent.total_fixed, 1);
  assert.equal(read("main.blood"), clean);

  const failedDoctor = spawned(0, ["mcp", "--root", cwd], {
    env: { ...process.env, PATH: "" },
    input:
      JSON.stringify({
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: { name: "doctor", arguments: {} },
      }) + "\n",
  });
  const doctorReply = JSON.parse(failedDoctor.stdout.trim());
  assert.equal(doctorReply.result.isError, true);
  assert.equal(doctorReply.result.structuredContent, undefined);
  assert.equal(JSON.parse(doctorReply.result.content[0].text).exit_code, 2);

  const skillResponses = send([
    {
      jsonrpc: "2.0",
      id: 15,
      method: "resources/read",
      params: { uri: "skill://blood-fallow/SKILL.md" },
    },
    {
      jsonrpc: "2.0",
      id: 16,
      method: "resources/read",
      params: { uri: "skill://blood-fallow/../etc/passwd" },
    },
  ]);
  assert.equal(skillResponses[0].result.contents[0].mimeType, "text/markdown");
  assert.match(skillResponses[0].result.contents[0].text, /# blood-fallow/);
  assert.equal(skillResponses[1].error.code, -32002);
});

test("setup agent, init --agents, and doctor manage embedded skills and configs end-to-end", (t) => {
  const { cwd, spawned, read, write } = project(t);
  const isolatedHome = join(cwd, "_home");
  mkdirSync(isolatedHome, { recursive: true });
  const env = {
    ...process.env,
    HOME: isolatedHome,
    CODEX_HOME: "",
    XDG_CONFIG_HOME: "",
    COPILOT_HOME: "",
    CLAUDECODE: "",
    CODEX_THREAD_ID: "",
    OPENCODE: "",
    CURSOR_AGENT: "",
    GEMINI_CLI: "",
    COPILOT_CLI: "",
  };
  const runIso = (code, ...args) => spawned(code, args, { env }).stdout;

  mkdirSync(join(cwd, ".claude"), { recursive: true });
  mkdirSync(join(cwd, ".codex"), { recursive: true });
  write(".mcp.json", '{\n  "keep": true\n}\n');
  write(".codex/config.toml", '# keep\nmodel = "o3"\n');

  const initOut = JSON.parse(runIso(0, "init", "--agents", "-fjson"));
  assert.equal(initOut.kind, "init");
  assert.deepEqual(initOut.agent_setup.harnesses, ["claude", "codex"]);
  assert.ok(existsSync(join(cwd, "blood-fallow.json")));
  assert.match(read("AGENTS.md"), /## Safety rules/);
  const escapedVersion = initOut.version.replaceAll(".", "\\.");
  assert.match(
    read(".claude/skills/blood-fallow/SKILL.md"),
    new RegExp(
      `<!-- blood-fallow:agent-install v1 skill=blood-fallow version=${escapedVersion} sha256=[0-9a-f]{64} -->`,
    ),
  );
  assert.ok(existsSync(join(cwd, ".agents/skills/blood-fallow/SKILL.md")));

  const checkOut = JSON.parse(runIso(0, "setup", "agent", "status", "--check", "-fjson"));
  assert.equal(checkOut.kind, "agent-setup");
  assert.equal(checkOut.exit_code, 0);
  assert.ok(checkOut.steps.every((s) => s.status === "installed"));

  const docOut = JSON.parse(runIso(0, "doctor", "-fjson"));
  const claudeRow = docOut.checks.find((c) => c.name === "agent:claude");
  assert.equal(claudeRow.status, "ok");
  assert.equal(
    claudeRow.message,
    "skill=installed, mcp=installed, hooks=installed, guide=installed",
  );

  // Edit installed skill -> refused without --force, replaced with backup with --force.
  const skillPath = ".claude/skills/blood-fallow/SKILL.md";
  write(skillPath, read(skillPath) + "\n# custom note\n");
  const refused = JSON.parse(
    runIso(
      1,
      "setup",
      "agent",
      "install",
      "--harness",
      "claude",
      "--without",
      "hooks,guide,mcp",
      "-fjson",
    ),
  );
  assert.equal(refused.steps[0].status, "refused");
  const forced = JSON.parse(
    runIso(
      0,
      "setup",
      "agent",
      "install",
      "--harness",
      "claude",
      "--without",
      "hooks,guide,mcp",
      "--force",
      "-fjson",
    ),
  );
  assert.equal(forced.steps[0].status, "written");
  assert.match(read(".claude/skills/blood-fallow.blood-fallow-bak/SKILL.md"), /# custom note/);

  // Uninstall restores pre-existing configs byte-for-byte.
  runIso(0, "setup", "agent", "uninstall", "-fjson");
  assert.equal(read(".mcp.json"), '{\n  "keep": true\n}\n');
  assert.equal(read(".codex/config.toml"), '# keep\nmodel = "o3"\n');
  assert.equal(existsSync(join(cwd, ".claude/skills/blood-fallow")), false);
  assert.equal(existsSync(join(cwd, ".agents/skills/blood-fallow")), false);
});

test("mutation tasks, mutation inspect, and MCP tools read saved reports without running tests", (t) => {
  const { cwd, write, read, run, spawned } = project(t);
  const src = [
    "namespace app",
    "pub fn main() {}",
    "pub fn adult(age: u64) -> bool {",
    "    if age >= 18 {",
    "        true",
    "    } else {",
    "        false",
    "    }",
    "}",
    "",
  ].join("\n");
  write("main.blood", src);
  const plan = JSON.parse(run(0, "mutation", "--plan", "--all", "-fjson", "-q"));
  write("plan.json", JSON.stringify(plan));
  // Reject mutation-plan documents and invalid flag combinations.
  run(2, "mutation", "tasks", "--report", "plan.json", "-fjson");
  run(2, "mutation", "tasks", "--plan", "-fjson");
  run(2, "mutation", "--plan", "--all", "--report", "plan.json", "-fjson");

  const relMutant = plan.mutants.find((m) => m.operator === "relational-operator");
  const boolMutant = plan.mutants.find(
    (m) => m.operator === "boolean-literal" && m.original === "true",
  );
  assert.ok(relMutant && boolMutant);

  // Build a saved mutation report (using a mismatched digest first to test relocated state).
  const saved = {
    protocol_version: 1,
    schema_version: 1,
    version: plan.version,
    language: "blood",
    type_aware: { enabled: false, version: null },
    kind: "mutation",
    exit_code: 1,
    scope: plan.scope,
    completion: "complete",
    files: { "main.blood": "0".repeat(32) },
    summary: {
      counts: {
        total: 2,
        killed: 0,
        timeout: 0,
        survived: 2,
        no_coverage: 0,
        compile_error: 0,
        runtime_error: 0,
        pending: 0,
      },
      score: 0,
      coverage: 1,
    },
    mutants: [
      { ...boolMutant, status: "survived", tests: 1, covering_tests: ["app.t_adult"] },
      { ...relMutant, status: "survived", tests: 1, covering_tests: ["app.t_adult"] },
    ],
    gate_outcomes: {
      "mutation-survivors": { status: "fail", enforced: true, observed: 2, threshold: 0 },
    },
  };
  write(".blood-fallow/cache/mutation/last.json", JSON.stringify(saved));

  // Operator priority: relational-operator sorts before boolean-literal.
  const tasks = JSON.parse(run(0, "mutation", "tasks", "-fjson", "-q"));
  assert.equal(tasks.kind, "mutation-tasks");
  assert.equal(tasks.summary.tasks, 2);
  assert.equal(tasks.tasks[0].operator, "relational-operator");
  assert.equal(tasks.tasks[1].operator, "boolean-literal");
  assert.equal(tasks.tasks[0].state, "relocated");
  assert.equal(tasks.tasks[0].context.start_line, 1);

  // Inspect by 6-char unique prefix.
  const prefix = relMutant.mutant_id.slice(0, 6);
  const inspected = JSON.parse(run(0, "mutation", "inspect", prefix, "-fjson", "-q"));
  assert.equal(inspected.kind, "mutation-inspect");
  assert.equal(inspected.mutant_id, relMutant.mutant_id);
  assert.equal(inspected.state, "relocated");

  // MCP mutation_tasks and mutation_inspect match CLI JSON output identically.
  const mcpInput =
    [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "mutation_tasks", arguments: {} },
      },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "mutation_inspect", arguments: { mutant_id: prefix } },
      },
    ]
      .map((m) => JSON.stringify(m))
      .join("\n") + "\n";
  const mcpOut = spawned(0, ["mcp", "--root", cwd], { input: mcpInput })
    .stdout.trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(mcpOut[1].result.structuredContent, tasks);
  assert.deepEqual(mcpOut[2].result.structuredContent, inspected);

  // Protect input file from being overwritten by -o.
  run(2, "mutation", "tasks", "-o", ".blood-fallow/cache/mutation/last.json");
  assert.ok(read(".blood-fallow/cache/mutation/last.json").includes(relMutant.mutant_id));
});

test("mutation --mutants validates, plans, runs authored mutants, and feeds tasks/inspect/MCP", (t) => {
  const { cwd, write, run, spawned } = project(t);
  const src = [
    "namespace app",
    "const LIMIT: u64 = 18",
    "pub fn main() {}",
    "pub fn adult(age: u64) -> bool {",
    "    age >= LIMIT",
    "}",
    "pub fn bonus(x: u64) -> u64 {",
    "    x + 5",
    "}",
    "",
  ].join("\n");
  const testSrc = [
    "namespace app",
    'test "adult rejects child" { assert !adult(10) }',
    'test "bonus adds five" { assert bonus(2) == 7 }',
    "",
  ].join("\n");
  write("main.blood", src);
  write("main_tests.blood", testSrc);
  write("blood-fallow.json", JSON.stringify({ ignore: ["ignored.blood"] }));
  write("ignored.blood", "namespace app.ig\npub fn f(x: u64) -> bool { x > 0 }\n");

  // Whole-document errors: >16 MiB file, unknown member, test file, ignored file, traversal.
  const oversize = join(cwd, "huge.json");
  writeFileSync(oversize, Buffer.alloc(16 * 1024 * 1024 + 1, 0x20));
  run(2, "mutation", "--plan", "--mutants", "huge.json", "-fjson", "-q");
  rmSync(oversize);

  for (const bad of [
    JSON.stringify([
      {
        id: "ok",
        source: "main.blood",
        find: "age >= LIMIT",
        replace: "age > LIMIT",
        extra: true,
      },
    ]),
    JSON.stringify([
      { id: "ok", source: "main_tests.blood", find: "adult(10)", replace: "adult(11)" },
    ]),
    JSON.stringify([{ id: "ok", source: "ignored.blood", find: "x > 0", replace: "x >= 0" }]),
    JSON.stringify([
      { id: "ok", source: "../main.blood", find: "age >= LIMIT", replace: "age > LIMIT" },
    ]),
  ]) {
    write("bad.json", bad);
    run(2, "mutation", "--plan", "--mutants", "bad.json", "-fjson", "-q");
  }

  const mutants = [
    {
      id: "adult-boundary",
      source: "main.blood",
      find: "age >= LIMIT",
      replace: "age > LIMIT",
      intent: "the limit itself must count as adult",
      author: "agent",
    },
    {
      id: "bonus-wrong",
      source: "main.blood",
      find: "x + 5",
      replace: "x + 6",
      intent: "bonus must add 5",
    },
    {
      id: "outside-const",
      source: "main.blood",
      find: "LIMIT: u64 = 18",
      replace: "LIMIT: u64 = 19",
    },
    {
      id: "missing-snippet",
      source: "main.blood",
      find: "does_not_exist()",
      replace: "other()",
    },
  ];
  write("mutants.json", JSON.stringify(mutants));

  // Protect --mutants input from being overwritten by -o.
  run(2, "mutation", "--plan", "--mutants", "mutants.json", "-o", "mutants.json");

  // Plan-only authored scope and MCP parity.
  const plan = JSON.parse(
    run(0, "mutation", "--plan", "--mutants", "mutants.json", "-fjson", "-q"),
  );
  assert.equal(plan.kind, "mutation-plan");
  assert.equal(plan.scope.mode, "authored");
  assert.equal(plan.mutants.length, 0);
  assert.equal(plan.authored.length, 4);
  assert.equal(plan.authored[0].disposition, "planned");
  assert.equal(plan.authored[2].status, "not_applied");
  assert.equal(plan.authored[2].reason, "outside-function");
  assert.equal(plan.authored[3].status, "not_applied");
  assert.equal(plan.authored[3].reason, "find-missing");

  const mcpPlanInput =
    [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "mutation", arguments: { mutants: "mutants.json" } },
      },
    ]
      .map((m) => JSON.stringify(m))
      .join("\n") + "\n";
  const mcpPlanOut = spawned(0, ["mcp", "--root", cwd], { input: mcpPlanInput })
    .stdout.trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(mcpPlanOut[1].result.structuredContent, plan);

  // Live run against tests: surviving authored mutant fails gate (exit 1), automated summary stays empty.
  const report = JSON.parse(
    spawned(1, ["mutation", "--mutants", "mutants.json", "-fjson", "-q"], { timeout: 60_000 })
      .stdout,
  );
  assert.equal(report.kind, "mutation");
  assert.equal(report.scope.mode, "authored");
  assert.equal(report.summary.counts.total, 0);
  assert.equal(report.summary.score, null);
  assert.equal(report.gate_outcomes["mutation-survivors"].status, "pass");
  assert.equal(report.gate_outcomes["mutation-authored-survivors"].status, "fail");
  assert.equal(report.gate_outcomes["mutation-authored-survivors"].observed, 1);
  assert.equal(report.authored[0].status, "survived");
  assert.equal(report.authored[1].status, "killed");
  assert.equal(report.authored[2].status, "not_applied");
  assert.equal(report.authored[3].status, "not_applied");

  // --report-only returns exit 0 while keeping gate observations.
  const reportOnly = JSON.parse(
    spawned(0, ["mutation", "--mutants", "mutants.json", "--report-only", "-fjson", "-q"], {
      timeout: 60_000,
    }).stdout,
  );
  assert.equal(reportOnly.gate_outcomes["mutation-authored-survivors"].enforced, false);

  // Saved last.json powers mutation tasks and mutation inspect without --mutants.
  const tasks = JSON.parse(run(0, "mutation", "tasks", "-fjson", "-q"));
  assert.equal(tasks.summary.tasks, 1);
  assert.equal(tasks.tasks[0].operator, "authored");
  assert.equal(tasks.tasks[0].authored_id, "adult-boundary");
  assert.equal(tasks.tasks[0].intent, "the limit itself must count as adult");
  assert.equal(tasks.tasks[0].author, "agent");
  assert.equal(tasks.tasks[0].state, "fresh");

  const prefix = tasks.tasks[0].mutant_id.slice(0, 6);
  const inspected = JSON.parse(run(0, "mutation", "inspect", prefix, "-fjson", "-q"));
  assert.equal(inspected.authored_id, "adult-boundary");
  assert.equal(inspected.state, "fresh");

  // Shift file lines: authored mutant relocates cleanly without needing mutants.json.
  rmSync(join(cwd, "mutants.json"));
  write("main.blood", "// shifted line 1\n// shifted line 2\n" + src);
  const relocated = JSON.parse(run(0, "mutation", "tasks", "-fjson", "-q"));
  assert.equal(relocated.tasks[0].state, "relocated");
  assert.equal(relocated.tasks[0].line, 7);
});

test("mutation --workers validates bounds, appears in schema, and preserves deterministic JSON order", (t) => {
  const { run, spawned, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn adult(age: u64) -> bool { age >= 18 }",
      "pub fn limit() -> u64 { 18 }",
      "",
    ].join("\n"),
  );
  write(
    "main_tests.blood",
    [
      "namespace app",
      'test "t adult" { assert adult(30) && !adult(5) }',
      'test "t limit" { assert limit() == 18 }',
      "",
    ].join("\n"),
  );

  const schema = JSON.parse(run(0, "schema"));
  assert.ok(schema.global_flags.includes("--workers"));
  const flag = schema.flags.find((f) => f.name === "--workers");
  assert.ok(flag);
  assert.deepEqual(flag.commands, ["mutation", "mutation verify-tests"]);

  for (const bad of ["0", "65", "abc"]) {
    run(2, "mutation", "--plan", "--all", "--workers", bad);
  }
  run(2, "health", "--workers", "2");

  const serial = JSON.parse(
    spawned(1, ["mutation", "--all", "--workers", "1", "--no-cache", "-fjson", "--quiet"], {
      timeout: 60000,
    }).stdout,
  );
  const parallel = JSON.parse(
    spawned(1, ["mutation", "--all", "--workers", "2", "--no-cache", "-fjson", "--quiet"], {
      timeout: 60000,
    }).stdout,
  );
  assert.deepEqual(parallel, serial);
});

test("mutation score, coverage, regression gates and mutation config work end-to-end", (t) => {
  const { cwd, run, spawned, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn adult(age: u64) -> bool { age >= 18 }",
      "pub fn limit() -> u64 { 18 }",
      "pub fn bonus() -> u64 { 7 }",
      "pub fn lonely(n: u64) -> bool { n == 18 }",
      "",
    ].join("\n"),
  );
  write("gen.blood", "namespace app.gen\npub fn ignored_fn(x: u64) -> bool { x > 0 }\n");
  write(
    "main_tests.blood",
    [
      "namespace app",
      'test "t adult" { assert adult(30) && !adult(5) }',
      'test "t limit" { assert limit() == 18 }',
      'test "t bonus" { assert bonus() == 7 }',
      "",
    ].join("\n"),
  );

  // Schema includes new flags, threshold_gate, and mutation_compare.
  const schema = JSON.parse(run(0, "schema"));
  const outputSchema = extractOutputSchema(schema);
  for (const flag of ["--min-score", "--min-coverage", "--compare"]) {
    assert.ok(schema.global_flags.includes(flag), `missing flag ${flag}`);
    const row = schema.flags.find((f) => f.name === flag);
    assert.ok(row && row.commands.includes("mutation"));
  }
  assert.ok(schema.$defs.threshold_gate);
  assert.ok(schema.$defs.mutation_compare);
  assert.ok(schema.$defs.mutation_regression);

  // Validation errors: invalid flag bounds, --plan conflicts, unknown config keys, -o input overwrite.
  for (const args of [
    ["mutation", "--plan", "--all", "--min-score", "80"],
    ["mutation", "--plan", "--all", "--min-coverage", "90"],
    ["mutation", "--plan", "--all", "--compare", "base.json"],
    ["mutation", "--all", "--min-score=-1"],
    ["mutation", "--all", "--min-score", "101"],
    ["mutation", "--all", "--min-coverage", "nope"],
    ["mutation", "tasks", "--min-score", "80"],
    ["health", "--compare", "base.json"],
  ]) {
    run(2, ...args, "-fjson");
  }
  write("blood-fallow.json", JSON.stringify({ mutation: { min_score: 80 } }));
  assert.match(JSON.parse(run(2, "-fjson")).message, /there is no setting `min_score`/);

  // Config mutation section: operators, ignore, minScore, minCoverage, workers, mutantTimeCap.
  write(
    "blood-fallow.json",
    JSON.stringify({
      mutation: {
        minScore: 50,
        minCoverage: 40,
        operators: ["relational-operator", "numeric-literal"],
        excludeOperators: [],
        workers: 2,
        mutantTimeCap: "2m",
        ignore: ["gen.blood"],
      },
    }),
  );
  // Plan respects mutation.ignore and mutation.operators while allowing config minScore/minCoverage.
  const plan = JSON.parse(run(0, "mutation", "--plan", "--all", "-fjson", "-q"));
  assert.ok(plan.mutants.every((m) => m.file === "main.blood"));
  assert.ok(
    plan.mutants.every(
      (m) => m.operator === "relational-operator" || m.operator === "numeric-literal",
    ),
  );

  // Live run using config minScore: 50 passes even with survivors (mutation-survivors becomes advisory).
  const configPass = JSON.parse(
    spawned(0, ["mutation", "--all", "-fjson", "-q"], { timeout: 60000 }).stdout,
  );
  assert.equal(configPass.exit_code, 0);
  assert.ok(configPass.summary.counts.survived > 0);
  assert.equal(configPass.gate_outcomes["mutation-survivors"].status, "fail");
  assert.equal(configPass.gate_outcomes["mutation-survivors"].enforced, false);
  assert.equal(configPass.gate_outcomes["mutation-score"].status, "pass");
  assert.equal(configPass.gate_outcomes["mutation-score"].enforced, true);
  assert.equal(configPass.gate_outcomes["mutation-score"].threshold, 50);
  assert.equal(configPass.gate_outcomes["mutation-coverage"].status, "pass");
  assert.equal(configPass.gate_outcomes["mutation-coverage"].threshold, 40);

  // CLI --min-score overrides config minScore and fails when above observed score.
  const cliFail = JSON.parse(
    spawned(1, ["mutation", "--all", "--min-score", "95", "--no-cache", "-fjson", "-q"], {
      timeout: 60000,
    }).stdout,
  );
  assert.equal(cliFail.exit_code, 1);
  assert.equal(cliFail.gate_outcomes["mutation-survivors"].enforced, false);
  assert.equal(cliFail.gate_outcomes["mutation-score"].status, "fail");
  assert.equal(cliFail.gate_outcomes["mutation-score"].threshold, 95);

  // CLI --min-coverage fails when coverage is below threshold.
  const covFail = JSON.parse(
    spawned(1, ["mutation", "--all", "--min-coverage", "99", "--no-cache", "-fjson", "-q"], {
      timeout: 60000,
    }).stdout,
  );
  assert.equal(covFail.gate_outcomes["mutation-coverage"].status, "fail");

  // --compare: protect input from -o overwrite, reject plan / unrelated baseline, detect regression and improvement.
  write("baseline.json", JSON.stringify(configPass));
  run(2, "mutation", "--all", "--compare", "baseline.json", "-o", "baseline.json");
  write("plan.json", JSON.stringify(plan));
  run(2, "mutation", "--all", "--compare", "plan.json", "-fjson", "-q");
  const unrelated = structuredClone(configPass);
  unrelated.mutants = unrelated.mutants.map((m, idx) => ({ ...m, mutant_id: `other-${idx}` }));
  write("unrelated.json", JSON.stringify(unrelated));
  run(2, "mutation", "--all", "--compare", "unrelated.json", "-fjson", "-q");

  // Synthesize a regression: mark the currently surviving mutant as killed in baseline.
  const regBase = structuredClone(configPass);
  const surv = regBase.mutants.find((m) => m.status === "survived");
  assert.ok(surv);
  surv.status = "killed";
  surv.killed_by = "app.t_old_guard";
  write("reg-base.json", JSON.stringify(regBase));
  const regReport = JSON.parse(
    spawned(1, ["mutation", "--all", "--compare", "reg-base.json", "--no-cache", "-fjson", "-q"], {
      timeout: 60000,
    }).stdout,
  );
  assert.equal(regReport.compare.compared, configPass.mutants.length);
  assert.equal(regReport.compare.not_compared, 0);
  assert.equal(regReport.compare.regressions.length, 1);
  assert.equal(regReport.compare.regressions[0].mutant_id, surv.mutant_id);
  assert.equal(regReport.compare.regressions[0].killed_by, "app.t_old_guard");
  assert.equal(regReport.compare.regressions[0].previous_status, "killed");
  assert.equal(regReport.compare.regressions[0].status, "survived");
  assert.equal(regReport.gate_outcomes["mutation-regressions"].status, "fail");
  assert.equal(regReport.gate_outcomes["mutation-regressions"].observed, 1);

  // Untested mutants (--max-mutants 1) count in not_compared rather than compared.
  const partialCmp = JSON.parse(
    spawned(
      0,
      [
        "mutation",
        "--all",
        "--max-mutants",
        "1",
        "--compare",
        "baseline.json",
        "--report-only",
        "--no-cache",
        "-fjson",
        "-q",
      ],
      { timeout: 60000 },
    ).stdout,
  );
  assert.equal(partialCmp.compare.compared, 1);
  assert.equal(partialCmp.compare.not_compared, configPass.mutants.length - 1);
  assert.equal(partialCmp.compare.missing, 0);

  // Comparing against .blood-fallow/cache/mutation/last.json preserves last.json on retry.
  write(".blood-fallow/cache/mutation/last.json", JSON.stringify(regBase));
  const retry1 = JSON.parse(
    spawned(
      1,
      ["mutation", "--all", "--compare", ".blood-fallow/cache/mutation/last.json", "-fjson", "-q"],
      { timeout: 60000 },
    ).stdout,
  );
  const retry2 = JSON.parse(
    spawned(
      1,
      ["mutation", "--all", "--compare", ".blood-fallow/cache/mutation/last.json", "-fjson", "-q"],
      { timeout: 60000 },
    ).stdout,
  );
  assert.equal(retry1.compare.regressions.length, 1);
  assert.equal(retry2.compare.regressions.length, 1);

  // Saved report with threshold_gate and compare still works with mutation tasks and mutation inspect.
  write(".blood-fallow/cache/mutation/last.json", JSON.stringify(regReport));
  const tasks = JSON.parse(run(0, "mutation", "tasks", "-fjson", "-q"));
  assert.equal(tasks.kind, "mutation-tasks");
  assert.ok(tasks.summary.tasks >= 1);
  const inspected = JSON.parse(
    run(0, "mutation", "inspect", surv.mutant_id.slice(0, 8), "-fjson", "-q"),
  );
  assert.equal(inspected.kind, "mutation-inspect");
  assert.equal(inspected.mutant_id, surv.mutant_id);

  // Clean up blood-fallow.json -> verify v0.2.0 default behavior (no threshold gates, survivors enforced).
  rmSync(join(cwd, "blood-fallow.json"));
  const v02 = JSON.parse(
    spawned(
      1,
      ["mutation", "--all", "--operators", "relational-operator", "--no-cache", "-fjson", "-q"],
      {
        timeout: 60000,
      },
    ).stdout,
  );
  assert.deepEqual(Object.keys(v02.gate_outcomes), ["mutation-survivors"]);
  assert.equal(v02.gate_outcomes["mutation-survivors"].enforced, true);
  assert.equal(v02.compare, undefined);

  for (const doc of [configPass, cliFail, covFail, regReport, partialCmp, v02]) {
    assertValidSchema(outputSchema, doc);
  }
});

test("mutation verdict cache exposes schema fields, fast-paths unchanged trees, and reuses kills by cone", (t) => {
  const { cwd, run, spawned, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn adult(age: u64) -> bool { age >= 18 }",
      "pub fn positive(x: u64) -> bool { x > 0 }",
      "",
    ].join("\n"),
  );
  const testsV1 = [
    "namespace app",
    'test "t adult" { assert adult(30) && !adult(5) }',
    'test "t positive" { assert positive(1) && !positive(0) }',
    "",
  ].join("\n");
  write("main_tests.blood", testsV1);

  const schema = JSON.parse(run(0, "schema"));
  const outputSchema = extractOutputSchema(schema);
  assert.ok(schema.$defs.mutation.required.includes("run_key"));
  assert.ok(schema.$defs.mutation.properties.summary.required.includes("cache"));
  assert.deepEqual(schema.$defs.mutant.properties.cache.enum, ["hit", "partial", "miss"]);
  assert.deepEqual(schema.$defs.authored_mutant.properties.cache.enum, ["hit", "partial", "miss"]);

  // Cold run populates facts-<env_key>.jsonl, env.json, and last.json.
  const cold = JSON.parse(
    spawned(
      1,
      ["mutation", "--all", "--operators", "relational-operator", "--workers", "1", "-fjson", "-q"],
      { timeout: 60_000 },
    ).stdout,
  );
  assert.match(cold.run_key, /^[0-9a-f]{32}$/);
  assert.deepEqual(cold.summary.cache, { hit: 0, partial: 0, miss: 2 });
  assert.ok(cold.mutants.every((m) => m.cache === "miss"));

  // Second run on unchanged tree hits last.json fast path with identical verdicts.
  const fast = JSON.parse(
    spawned(
      1,
      ["mutation", "--all", "--operators", "relational-operator", "--workers", "1", "-fjson", "-q"],
      { timeout: 30_000 },
    ).stdout,
  );
  assert.equal(fast.run_key, cold.run_key);
  assert.deepEqual(fast.summary.cache, { hit: 2, partial: 0, miss: 0 });
  assert.ok(fast.mutants.every((m) => m.cache === "hit"));
  assert.deepEqual(
    fast.mutants.map((m) => [m.mutant_id, m.status, m.killed_by ?? ""]),
    cold.mutants.map((m) => [m.mutant_id, m.status, m.killed_by ?? ""]),
  );

  // Add one new test: already-killed mutant is a hit, open survivor is partial and now killed.
  write("main_tests.blood", testsV1 + 'test "t z adult edge" { assert adult(18) }\n');
  const afterNewTest = JSON.parse(
    spawned(
      0,
      ["mutation", "--all", "--operators", "relational-operator", "--workers", "1", "-fjson", "-q"],
      { timeout: 60_000 },
    ).stdout,
  );
  assert.notEqual(afterNewTest.run_key, cold.run_key);
  assert.deepEqual(afterNewTest.summary.cache, { hit: 1, partial: 1, miss: 0 });
  const adultM = afterNewTest.mutants.find((m) => m.function === "app.adult");
  const posM = afterNewTest.mutants.find((m) => m.function === "app.positive");
  assert.equal(adultM.status, "killed");
  assert.equal(adultM.cache, "partial");
  assert.equal(adultM.killed_by, "app.t z adult edge");
  assert.equal(posM.status, "killed");
  assert.equal(posM.cache, "hit");

  // --no-cache skips cache reads and writes.
  rmSync(join(cwd, ".blood-fallow"), { recursive: true, force: true });
  const noCache = JSON.parse(
    spawned(
      0,
      [
        "mutation",
        "--all",
        "--operators",
        "relational-operator",
        "--workers",
        "1",
        "--no-cache",
        "-fjson",
        "-q",
      ],
      { timeout: 60_000 },
    ).stdout,
  );
  assert.deepEqual(noCache.summary.cache, { hit: 0, partial: 0, miss: 2 });
  assert.equal(existsSync(join(cwd, ".blood-fallow")), false);

  for (const doc of [cold, fast, afterNewTest, noCache]) {
    assertValidSchema(outputSchema, doc);
  }
});

test("mutation verify-tests classifies changed tests and matches the schema contract", (t) => {
  const { cwd, run, spawned, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn adult(age: u64) -> bool { age > 18 }",
      "pub fn ok(x: u64) -> u64 { x + 1 }",
      "",
    ].join("\n"),
  );
  write(
    "main_tests.blood",
    [
      "namespace app",
      'test "t adult" { assert adult(30) }',
      'test "t ok" { assert ok(1) == 2 }',
      "",
    ].join("\n"),
  );

  git(cwd, "init", "-q", "-b", "main", ".");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "base");
  git(cwd, "checkout", "-q", "-b", "feat");

  // Production fix + strengthened test -> fail_to_pass, exit 0.
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn adult(age: u64) -> bool { age >= 18 }",
      "pub fn ok(x: u64) -> u64 { x + 1 }",
      "",
    ].join("\n"),
  );
  write(
    "main_tests.blood",
    [
      "namespace app",
      'test "t adult" { assert adult(18) }',
      'test "t ok" { assert ok(1) == 2 }',
      "",
    ].join("\n"),
  );

  const doc = JSON.parse(
    spawned(0, ["mutation", "verify-tests", "--base", "main", "-fjson", "-q"], {
      timeout: 60_000,
    }).stdout,
  );
  assert.equal(doc.kind, "mutation-verify-tests");
  assert.equal(doc.exit_code, 0);
  assert.equal(doc.production_hunks, 1);
  assert.equal(doc.summary.fail_to_pass, 1);
  assert.equal(doc.tests[0].verdict, "fail_to_pass");
  assert.equal(doc.gate_outcomes["tests-detect-change"].status, "pass");
  assert.equal(doc.gate_outcomes["tests-detect-change"].observed, 0);
  assert.deepEqual(doc.warnings, []);
  const schema = JSON.parse(run(0, "schema"));
  assertValidSchema(extractOutputSchema(schema), doc, "mutation-verify-tests");

  // --plan is rejected on mutation verify-tests.
  run(2, "mutation", "verify-tests", "--plan", "--base", "main");
});

test("mutation opt-in operators and --kill-matrix match the schema contract end-to-end", (t) => {
  const { run, spawned, write } = project(t);
  write(
    "main.blood",
    [
      "namespace app",
      "pub fn main() {}",
      "pub fn greet(name: Option<str>) -> str {",
      '  let who = name ?? "world"',
      '  if who.starts_with("A") {',
      "    match who {",
      '      "Alice" => "hi Alice"',
      '      _ => "hi A"',
      "    }",
      "  } else {",
      "    who.clone()",
      "  }",
      "}",
      "pub fn check(x: u64) -> bool { x >= 10 }",
      "",
    ].join("\n"),
  );
  write(
    "main_tests.blood",
    [
      "namespace app",
      'test "t greet" {',
      '  assert greet(.Some("Alice")) == "hi Alice"',
      '  assert greet(.Some("Amy")) == "hi A"',
      '  assert greet(.Some("Bob")) == "Bob"',
      '  assert greet(.None) == "world"',
      "}",
      'test "t check a" { assert check(10) && !check(9) }',
      'test "t check b" { assert check(10) && !check(9) }',
      'test "t check passive" { let _ = check(20) }',
      "",
    ].join("\n"),
  );

  const schema = JSON.parse(run(0, "schema"));
  const outputSchema = extractOutputSchema(schema);

  // Plan with opt-in operators validates against schema.
  const planDoc = JSON.parse(
    spawned(0, ["mutation", "--plan", "--all", "--operators", "opt-in", "-fjson", "-q"], {
      timeout: 30_000,
    }).stdout,
  );
  assertValidSchema(outputSchema, planDoc, "mutation-plan opt-in");
  assert.ok(planDoc.mutants.some((m) => m.operator === "string-literal"));
  assert.ok(planDoc.mutants.some((m) => m.operator === "predicate-pair"));
  assert.ok(planDoc.mutants.some((m) => m.operator === "coalesce-fallback"));
  assert.ok(planDoc.mutants.some((m) => m.operator === "match-arm"));

  // Live kill-matrix run validates against schema and records multiple killers + zero unique kills.
  const kmDoc = JSON.parse(
    spawned(
      0,
      [
        "mutation",
        "--all",
        "--operators",
        "relational-operator",
        "--kill-matrix",
        "--workers",
        "1",
        "-fjson",
        "-q",
      ],
      { timeout: 60_000 },
    ).stdout,
  );
  assertValidSchema(outputSchema, kmDoc, "mutation kill-matrix");
  assert.equal(kmDoc.mutants.length, 1);
  assert.deepEqual(kmDoc.mutants[0].killing_tests, ["app.t check a", "app.t check b"]);
  assert.equal(kmDoc.mutants[0].killed_by, "app.t check a");
  assert.deepEqual(kmDoc.kill_matrix.tests, [
    { name: "app.t check a", kills: 1, unique_kills: 0 },
    { name: "app.t check b", kills: 1, unique_kills: 0 },
    { name: "app.t check passive", kills: 0, unique_kills: 0 },
  ]);

  // Saved mutation inspect and mutation tasks read the kill-matrix report cleanly.
  const inspDoc = JSON.parse(
    spawned(0, ["mutation", "inspect", kmDoc.mutants[0].mutant_id, "-fjson", "-q"], {
      timeout: 30_000,
    }).stdout,
  );
  assertValidSchema(outputSchema, inspDoc, "mutation-inspect kill-matrix");
  assert.deepEqual(inspDoc.killing_tests, ["app.t check a", "app.t check b"]);

  const tasksDoc = JSON.parse(
    spawned(0, ["mutation", "tasks", "-fjson", "-q"], { timeout: 30_000 }).stdout,
  );
  assertValidSchema(outputSchema, tasksDoc, "mutation-tasks kill-matrix");
  assert.equal(tasksDoc.summary.tasks, 0);

  // --kill-matrix with --plan is rejected.
  run(2, "mutation", "--plan", "--all", "--kill-matrix");
});
