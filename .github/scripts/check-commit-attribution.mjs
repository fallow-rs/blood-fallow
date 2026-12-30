// Checks that commit messages contain no AI attribution trailers or lines
// (for example `Co-Authored-By` for Claude, Anthropic, Codex, Copilot, OpenAI,
// or `Generated with ...`). Legitimate human `Co-Authored-By` trailers remain
// allowed.
//
// Run:
//   node .github/scripts/check-commit-attribution.mjs --message-file <path>
//   node .github/scripts/check-commit-attribution.mjs --from <ref> --to <ref>
//   node .github/scripts/check-commit-attribution.mjs --last
//   BASE_SHA=<sha> node .github/scripts/check-commit-attribution.mjs

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const FIELD_SEPARATOR = "\u001f";
const RECORD_SEPARATOR = "\u001e";
const SCISSORS = /^# -+ >8 -+\s*$/mu;

const AI_EMAIL_DOMAINS = new Set([
  "anthropic.com",
  "openai.com",
  "cursor.sh",
  "cursor.com",
  "codeium.com",
  "windsurf.ai",
  "cognition.ai",
  "devin.ai",
]);

const AI_NOREPLY_LOCAL =
  /(?:^|[+._-])(?:github-copilot|copilot|claude|codex|cursor-agent|devin-ai-integration|gemini-code-assist|aider|windsurf|antigravity)(?:\[bot\])?(?:$|[+._-])/iu;

const AI_BOT_LOCAL =
  /(?:^|[+._-])(?:github-copilot|copilot|claude|codex|cursor|devin(?:-ai-integration)?|gemini(?:-code-assist)?|aider|windsurf|antigravity)\[bot\]$/iu;

const AI_COAUTHOR_NAME =
  /^(?:claude(?:\s+(?:code|opus|sonnet|haiku|fable|mythos|ai|agent|bot|\d).*)?|devin(?:\s+(?:ai|agent|bot).*)?|gemini(?:\s+(?:cli|code\s+assist|pro|flash|neon|carbon|ai|agent|bot|\d).*)?)$|\b(?:anthropic|codex|github\s+copilot|copilot|chatgpt|openai|google\s+gemini|devin-ai-integration|cursor\s+(?:agent|ai)|aider|windsurf|antigravity)\b/iu;

const COAUTHOR_LINE = /^\s*Co-Authored-By:\s*(?<name>[^<\n]+?)\s*(?:<(?<email>[^>\n]+)>)?\s*$/iu;

const GENERATED_LINE =
  /(?:🤖\s*Generated\s+with\b|\bGenerated\s+(?:with|by)\s+(?:an?\s+)?(?:\[)?(?:Claude(?:\s+Code)?|Anthropic|Codex|Copilot|GitHub\s+Copilot|ChatGPT|OpenAI|Gemini|Cursor|Windsurf|Aider|Devin|Antigravity|AI)\b|^\s*(?:Assisted-By|Made-With):\s*(?:Claude|Anthropic|Codex|Copilot|ChatGPT|OpenAI|Gemini|Cursor|Windsurf|Aider|Devin|Antigravity|AI)\b)/iu;

/**
 * Strip git scissors preview and comment lines from a commit-msg buffer.
 * @param {string} message
 * @param {{ stripComments?: boolean }} [options]
 * @returns {string}
 */
export const normalizeMessage = (message, { stripComments = false } = {}) => {
  const cut = stripComments ? message.split(SCISSORS)[0] : message;
  if (!stripComments) {
    return cut;
  }
  return cut
    .split(/\r?\n/u)
    .filter((line) => !line.startsWith("#"))
    .join("\n");
};

/**
 * Returns every disallowed AI attribution line found in `message`.
 * @param {string} message
 * @param {{ stripComments?: boolean }} [options]
 * @returns {string[]}
 */
export const findAiAttribution = (message, options = {}) => {
  const violations = [];
  const text = normalizeMessage(message, options);
  for (const line of text.split(/\r?\n/u)) {
    const coauthor = COAUTHOR_LINE.exec(line);
    if (coauthor) {
      const name = (coauthor.groups?.name ?? "").trim();
      const email = (coauthor.groups?.email ?? "").trim().toLowerCase();
      const at = email.indexOf("@");
      const local = at === -1 ? "" : email.slice(0, at);
      const domain = at === -1 ? "" : email.slice(at + 1);
      if (
        AI_EMAIL_DOMAINS.has(domain) ||
        email === "copilot@github.com" ||
        (domain === "users.noreply.github.com" && AI_NOREPLY_LOCAL.test(local)) ||
        (local !== "" && AI_BOT_LOCAL.test(local)) ||
        AI_COAUTHOR_NAME.test(name)
      ) {
        violations.push(line.trim());
        continue;
      }
    }
    if (GENERATED_LINE.test(line)) {
      violations.push(line.trim());
    }
  }
  return violations;
};

/**
 * Returns the commits carrying disallowed AI attribution lines.
 * @param {{ sha: string, message: string }[]} commits
 * @returns {{ ok: true } | { ok: false, offending: { sha: string, matches: string[] }[] }}
 */
export const checkAttribution = (commits) => {
  const offending = [];
  for (const commit of commits) {
    const matches = findAiAttribution(commit.message);
    if (matches.length > 0) {
      offending.push({ sha: commit.sha, matches });
    }
  }
  return offending.length === 0 ? { ok: true } : { ok: false, offending };
};

/**
 * Parses `git log --format=%H<US>%B<RS>` output.
 * @param {string} output
 * @returns {{ sha: string, message: string }[]}
 */
export const parseLog = (output) =>
  output
    .split(RECORD_SEPARATOR)
    .map((record) => record.replace(/^\n+/u, ""))
    .filter((record) => record.length > 0)
    .map((record) => {
      const [sha, ...rest] = record.split(FIELD_SEPARATOR);
      return { sha, message: rest.join(FIELD_SEPARATOR) };
    });

const readCommits = (gitArgs) => {
  const output = execFileSync(
    "git",
    ["log", `--format=%H${FIELD_SEPARATOR}%B${RECORD_SEPARATOR}`, ...gitArgs],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return parseLog(output);
};

const checkMessageFile = (messageFile) => {
  const message = readFileSync(messageFile, "utf8");
  const matches = findAiAttribution(message, { stripComments: true });
  if (matches.length === 0) {
    return 0;
  }
  console.error("commit-msg: disallowed AI attribution found in commit message:");
  for (const line of matches) {
    console.error(`  ${line}`);
  }
  console.error("Remove AI Co-Authored-By and Generated-with lines, then commit again.");
  return 1;
};

const reportCommitResult = (result) => {
  if (result.ok) {
    return 0;
  }
  console.error("These commits contain disallowed AI attribution trailers or lines:");
  for (const { sha, matches } of result.offending) {
    console.error(`  ${sha}`);
    for (const line of matches) {
      console.error(`    ${line}`);
    }
  }
  console.error("Remove AI Co-Authored-By and Generated-with lines and push again.");
  return 1;
};

const argValue = (args, flag) => {
  const index = args.indexOf(flag);
  if (index === -1) {
    return undefined;
  }
  return args[index + 1] ?? "";
};

const checkStdin = () => {
  const message = readFileSync(0, "utf8");
  const matches = findAiAttribution(message);
  if (matches.length === 0) {
    return 0;
  }
  console.error("disallowed AI attribution found in text:");
  for (const line of matches) {
    console.error(`  ${line}`);
  }
  console.error("Remove AI Co-Authored-By and Generated-with lines.");
  return 1;
};

const main = (argv = process.argv.slice(2)) => {
  if (argv.includes("--stdin")) {
    return checkStdin();
  }

  const messageFile = argValue(argv, "--message-file");
  if (messageFile !== undefined) {
    if (messageFile === "") {
      console.error("--message-file needs a path.");
      return 2;
    }
    return checkMessageFile(messageFile);
  }

  if (argv.includes("--last")) {
    return reportCommitResult(checkAttribution(readCommits(["-1", "HEAD"])));
  }

  const from = argValue(argv, "--from");
  const to = argValue(argv, "--to") ?? "HEAD";
  if (from !== undefined) {
    if (from === "" || to === "") {
      console.error("--from and --to need valid git refs.");
      return 2;
    }
    return reportCommitResult(checkAttribution(readCommits(["--no-merges", `${from}..${to}`])));
  }

  const base = process.env.BASE_SHA;
  if (!base) {
    console.error("Specify --message-file <path>, --from <ref> [--to <ref>], --last, or BASE_SHA.");
    return 2;
  }
  const mergeRef = spawnSync("git", ["rev-parse", "-q", "--verify", "HEAD^2"], {
    stdio: "ignore",
  });
  const lower = mergeRef.status === 0 ? "HEAD^1" : base;
  return reportCommitResult(checkAttribution(readCommits(["--no-merges", `${lower}..HEAD`])));
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
