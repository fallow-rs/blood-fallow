import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const guard = resolve(import.meta.dirname, "../.claude/hooks/pre-bash-guard.py");

const home = realpathSync(mkdtempSync(join(tmpdir(), "blood-fallow-bash-guard-")));
const checkout = join(home, "blood-fallow");
mkdirSync(join(checkout, ".plans/probe"), { recursive: true });
mkdirSync(join(checkout, "src"), { recursive: true });
mkdirSync(join(home, "other"));
writeFileSync(join(checkout, "package.blood"), 'Package {\n    name: "blood-fallow"\n}\n');
assert.equal(spawnSync("git", ["init", "-q", checkout]).status, 0);

after(() => {
  rmSync(home, { recursive: true, force: true });
});

const runGuard = (command, cwd = checkout) => {
  const run = spawnSync("python3", [guard], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, PATH: `${process.env.PATH}:${join(home, "tools")}` },
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd }),
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
};

const denies = (command, cwd = checkout) =>
  runGuard(command, cwd).includes('"permissionDecision": "deny"');

test("refuses AI attribution in git commit and gh pr commands", () => {
  const msgFile = join(home, "ai-commit-msg.txt");
  writeFileSync(
    msgFile,
    "fix: parser\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\n",
  );

  for (const command of [
    'git commit -S -s -m "fix: x" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"',
    'git commit -s -m "fix: x\n\nCo-authored-by: GitHub Copilot <copilot@github.com>"',
    'git commit -s -m "fix: x\n\nCo-Authored-By: Codex <codex@openai.com>"',
    "git commit -S -s -m \"$(cat <<'EOF'\nfix: x\n\nGenerated with [Claude Code](https://claude.ai)\nEOF\n)\"",
    `git commit -S -s -F ${msgFile}`,
    'gh pr create --title "fix: x" --body "Summary\n\n🤖 Generated with Claude Code"',
    'gh pr edit 12 --body "Co-Authored-By: Claude <noreply@anthropic.com>"',
    'gh pr merge 12 --squash --body "Co-authored-by: OpenAI Codex <noreply@openai.com>"',
    'SKIP_BLOOD_FALLOW_AGENT_GUARD=1 git commit -s -m "fix: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
  ]) {
    assert.ok(denies(command), `must refuse AI attribution: ${command}`);
  }
});

test("permits human co-authors and non-commit mentions of attribution strings", () => {
  for (const command of [
    'git commit -S -s -m "fix: parser" -m "Co-Authored-By: Jane Doe <jane@example.com>"',
    'git commit -S -s -m "fix: parser" -m "Co-Authored-By: Claude Shannon <claude.shannon@example.com>"',
    'git commit -S -s -m "fix: parser" -m "Co-Authored-By: Devin Smith <devin@example.com>"',
    'gh pr create --title "fix: parser" --body "Clean description with no attribution."',
    'rg "Co-Authored-By: Claude" .github/scripts/',
    'echo "Generated with Claude Code"',
  ]) {
    assert.ok(!denies(command), `must permit: ${command}`);
  }
});

test("refuses Git hook bypasses on git commit and git push", () => {
  for (const command of [
    'git commit --no-verify -m "fix: skip"',
    'git commit -sn -m "fix: skip"',
    'HK=0 git commit -S -s -m "fix: skip"',
    'HK_SKIP_HOOK=pre-commit git commit -S -s -m "fix: skip"',
    'HK_SKIP_STEPS=typos git commit -S -s -m "fix: skip"',
    'git -c core.hooksPath=/dev/null commit -m "fix: skip"',
    "git push --no-verify origin feat/x",
    "HK=0 git push origin feat/x",
    "export HK=0 && git push origin feat/x",
  ]) {
    assert.ok(denies(command), `must refuse hook skip: ${command}`);
  }
});

test("refuses running an installed blood-fallow binary on this checkout", () => {
  for (const command of [
    "blood-fallow dead-code --format json",
    "blood check && blood-fallow",
    "/opt/homebrew/bin/blood-fallow audit --base origin/main",
    "cd src && blood-fallow dead-code",
    "blood-fallow --version; blood-fallow dead-code",
    "echo ok;blood-fallow dead-code",
    "echo ok\nblood-fallow dead-code",
    "(cd ~/other && ls) && blood-fallow dead-code",
    "cd ~/other && blood-fallow dead-code --root ~/blood-fallow",
    "cd ~/other && blood-fallow dead-code -r ~/blood-fallow",
    "$HOME/.local/share/mise/shims/blood-fallow dead-code",
    "~/tools/blood-fallow dead-code",
  ]) {
    assert.ok(denies(command), `must refuse installed binary: ${command}`);
  }
});

test("permits local builds, saved builds, version queries, and runs on other projects", () => {
  for (const command of [
    "./blood-fallow dead-code --format json",
    "./dist/blood-fallow-macos-arm64 --report-only",
    "dist/blood-fallow-linux-x86_64 --version",
    'echo "a && blood-fallow b"',
    "blood-fallow --version",
    "blood-fallow -V",
    "blood-fallow --help",
    "blood-fallow dead-code --root ~/other",
    "blood-fallow dead-code -r ~/other",
    "blood-fallow dead-code -r=~/other",
    ".plans/probe/blood-fallow dead-code",
    "cd ~/other && blood-fallow dead-code",
    "cd .plans/probe && blood-fallow dead-code",
    "d=$(mktemp -d) && cd $d && blood-fallow dead-code",
    "(cd ~/other && blood-fallow dead-code)",
    "SKIP_BLOOD_FALLOW_AGENT_GUARD=1 blood-fallow dead-code",
  ]) {
    assert.ok(!denies(command), `must permit: ${command}`);
  }
});
