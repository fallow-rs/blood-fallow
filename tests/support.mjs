import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const binary = resolve(process.env.BLOOD_FALLOW || "./blood-fallow");
export const clean = "namespace app\npub fn main() {}\n";
export const problem = clean + "priv fn lost() {}\n";

export function project(t) {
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

export function git(cwd, ...args) {
  const identity = ["-c", "user.name=test", "-c", "user.email=test@example.invalid"];
  const result = spawnSync("git", [...identity, "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
}

/**
 * Create a workspace member whose unloaded pattern starts at the workspace root.
 * Without the workspace manifest, the pattern selects the nested fixture file.
 */
export function member(t) {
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
