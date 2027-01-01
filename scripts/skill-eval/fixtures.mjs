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

/**
 * Copy the sample Blood fixture project into `workspaceDir` and initialize a Git repo
 * with an `origin/main` ref so `audit` and `mutation --plan` run deterministically.
 */
export const createFixtureWorkspace = (workspaceDir, { withBranchChange = false } = {}) => {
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
