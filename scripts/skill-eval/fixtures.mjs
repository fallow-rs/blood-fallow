import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SAMPLE_PROJECT_DIR = join(REPO_ROOT, "tests", "fixtures", "agent", "sample-project");

const runGit = (cwd, args) => {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...env,
      GIT_AUTHOR_NAME: "Skill Eval",
      GIT_AUTHOR_EMAIL: "skill-eval@example.com",
      GIT_COMMITTER_NAME: "Skill Eval",
      GIT_COMMITTER_EMAIL: "skill-eval@example.com",
    },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr ?? "").trim()}`);
  }
};

export const SAMPLE_MUTATION_DIGEST = "511815fa1f852bf644794b3c303d4187";
export const SAMPLE_SURVIVED_MUTANT_ID = "1c46bb601e146b87";
export const SAMPLE_KILLED_MUTANT_ID = "31d74d710513dcba";
export const SAMPLE_UNCOVERED_MUTANT_ID = "1faf06ef787c59ca";

const makeSavedMutationReport = () =>
  `${JSON.stringify({
    protocol_version: 1,
    schema_version: 1,
    version: "0.2.0",
    language: "blood",
    type_aware: { enabled: false, version: null },
    kind: "mutation",
    exit_code: 1,
    scope: { mode: "all", base: "origin/main", commit: "", paths: [], functions: 4 },
    completion: "complete",
    files: { "src/main.blood": SAMPLE_MUTATION_DIGEST },
    summary: {
      counts: {
        total: 3,
        killed: 1,
        timeout: 0,
        survived: 1,
        no_coverage: 1,
        compile_error: 0,
        runtime_error: 0,
        pending: 0,
      },
      score: 0.5,
      coverage: 0.6667,
    },
    mutants: [
      {
        mutant_id: SAMPLE_KILLED_MUTANT_ID,
        file: "src/main.blood",
        line: 4,
        column: 8,
        span: [61, 66],
        operator: "negate-condition",
        function: "sample.add",
        original: "a > 0",
        replacement: "!(a > 0)",
        diff: "@@ -4,1 +4,1 @@\n-    if a > 0 { a + b } else { b }\n+    if !(a > 0) { a + b } else { b }\n",
        status: "killed",
        tests: 1,
        killed_by: "sample.t_add",
      },
      {
        mutant_id: SAMPLE_SURVIVED_MUTANT_ID,
        file: "src/main.blood",
        line: 4,
        column: 10,
        span: [63, 64],
        operator: "relational-operator",
        function: "sample.add",
        original: ">",
        replacement: ">=",
        diff: "@@ -4,1 +4,1 @@\n-    if a > 0 { a + b } else { b }\n+    if a >= 0 { a + b } else { b }\n",
        status: "survived",
        tests: 1,
        covering_tests: ["sample.t_add"],
      },
      {
        mutant_id: SAMPLE_UNCOVERED_MUTANT_ID,
        file: "src/main.blood",
        line: 12,
        column: 5,
        span: [175, 177],
        operator: "numeric-literal",
        function: "sample.unused_helper",
        original: "42",
        replacement: "43",
        diff: "@@ -12,1 +12,1 @@\n-    42\n+    43\n",
        status: "no_coverage",
        tests: 0,
        covering_tests: [],
      },
    ],
    gate_outcomes: {
      "mutation-survivors": { status: "fail", enforced: true, observed: 1, threshold: 0 },
    },
  })}\n`;

/**
 * Copy the sample Blood fixture project into `workspaceDir` and initialize a Git repo
 * with an `origin/main` ref so `audit` and `mutation --plan` run deterministically.
 */
export const createFixtureWorkspace = (
  workspaceDir,
  { withBranchChange = false, withMutationReport = false } = {},
) => {
  mkdirSync(workspaceDir, { recursive: true });
  cpSync(SAMPLE_PROJECT_DIR, workspaceDir, { recursive: true });
  runGit(workspaceDir, ["init", "-q", "-b", "main"]);
  runGit(workspaceDir, ["add", "."]);
  runGit(workspaceDir, ["commit", "-q", "--no-gpg-sign", "-m", "initial fixture"]);
  runGit(workspaceDir, ["update-ref", "refs/remotes/origin/main", "HEAD"]);

  if (withBranchChange) {
    const extraFile = join(workspaceDir, "src", "added.blood");
    writeFileSync(
      extraFile,
      "namespace sample\n\npriv fn added_dead() -> i64 {\n    7\n}\n",
      "utf8",
    );
  }

  if (withMutationReport) {
    const cacheDir = join(workspaceDir, ".blood-fallow", "cache", "mutation");
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(join(workspaceDir, ".blood-fallow", ".gitignore"), "*\n", "utf8");
    writeFileSync(join(cacheDir, "last.json"), makeSavedMutationReport(), "utf8");
  }
};

/**
 * Capture every non-`.git` entry in `workspaceDir`, recording raw file bytes,
 * symlinks, and unexpected entry types so no mutation escapes detection.
 */
export const snapshotWorkspaceFiles = (workspaceDir) => {
  const snapshot = new Map();
  if (!existsSync(workspaceDir)) return snapshot;
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === ".git") continue;
      const fullPath = join(dir, entry.name);
      const relPath = relative(workspaceDir, fullPath).replaceAll("\\", "/");
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        snapshot.set(relPath, { kind: "symlink", target: readlinkSync(fullPath) });
      } else if (stat.isDirectory()) {
        walk(fullPath);
      } else if (stat.isFile()) {
        snapshot.set(relPath, { kind: "file", bytes: readFileSync(fullPath) });
      } else {
        snapshot.set(relPath, { kind: "other", mode: stat.mode });
      }
    }
  };
  walk(workspaceDir);
  return snapshot;
};
