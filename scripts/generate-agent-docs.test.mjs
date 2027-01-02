import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  collectSkillFiles,
  formatBloodRawString,
  main,
  renderBlock,
  renderEmbeddedBlood,
  rewriteGeneratedBlocks,
  runEmbedPhase,
  runTablesPhase,
  validateEmbeddedPath,
} from "./generate-agent-docs.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_V3_FIXTURE = join(REPO_ROOT, "tests", "fixtures", "agent", "schema-v3.json");

const withTempDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "blood-fallow-docs-test-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("generate-agent-docs tables phase", () => {
  it("passes --check cleanly on the canonical skills/blood-fallow tree", () => {
    assert.equal(main(["--schema-file", SCHEMA_V3_FIXTURE, "--root", REPO_ROOT, "--check"]), 0);
  });

  it("renders subcommand_details rows inside the commands block and routed kinds inside mcp-tools", () => {
    const manifest = JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));
    const commandsTable = renderBlock("commands", manifest);
    assert.ok(commandsTable.includes("| `mutation tasks` |"));
    assert.ok(commandsTable.includes("| `mutation inspect` |"));
    const mcpTable = renderBlock("mcp-tools", manifest);
    assert.ok(mcpTable.includes("| Tool | Kinds |"));
    assert.ok(mcpTable.includes("`dead-code`"));
    assert.ok(mcpTable.includes("`tasks`"));
    assert.ok(mcpTable.includes("| `project` |"));
    assert.ok(mcpTable.includes("`brief`"));
    assert.ok(mcpTable.includes("`decision-surface`"));
    assert.ok(mcpTable.includes("`impact-closure`"));
    assert.ok(mcpTable.includes("`symbol-chain`"));
    assert.ok(mcpTable.includes("`symbol-impact`"));
    const resourcesTable = renderBlock("mcp-resources", manifest);
    assert.ok(resourcesTable.includes("`blood-fallow://tools/{name}`"));
    const queryOpsTable = renderBlock("query-ops", manifest);
    assert.ok(queryOpsTable.includes("| Op | Parameters | Result |"));
    assert.ok(queryOpsTable.includes("| `graph.modules` |"));
    assert.ok(queryOpsTable.includes("| `graph.affectedPackages` |"));
    assert.ok(queryOpsTable.includes("| `facts.complexity` |"));
  });

  it("rewrites all 8 generated block types deterministically and detects deliberate drift", () => {
    const manifest = JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));
    withTempDir((rootDir) => {
      cpSync(join(REPO_ROOT, "skills"), join(rootDir, "skills"), { recursive: true });
      mkdirSync(join(rootDir, "docs"), { recursive: true });
      writeFileSync(
        join(rootDir, "docs", "editors.md"),
        [
          "# Editors",
          "<!-- generated:mcp-tools:start -->",
          "stale content",
          "<!-- generated:mcp-tools:end -->",
          "<!-- generated:mcp-resources:start -->",
          "stale resources",
          "<!-- generated:mcp-resources:end -->",
          "",
        ].join("\n"),
        "utf8",
      );
      const rulesPath = join(rootDir, "skills", "blood-fallow", "references", "rules.md");
      writeFileSync(
        rulesPath,
        "# Rules\n<!-- generated:rules:start -->\ndrifted\n<!-- generated:rules:end -->\n",
        "utf8",
      );

      const checkBefore = runTablesPhase({ rootDir, manifest, check: true });
      assert.ok(checkBefore.stale.includes("docs/editors.md"));
      assert.ok(checkBefore.stale.includes("skills/blood-fallow/references/rules.md"));
      assert.equal(checkBefore.updated.length, 0);
      assert.equal(
        readFileSync(join(rootDir, "docs", "editors.md"), "utf8").includes("stale content"),
        true,
      );

      const writePass = runTablesPhase({ rootDir, manifest, check: false });
      assert.ok(writePass.updated.includes("docs/editors.md"));
      assert.ok(writePass.updated.includes("skills/blood-fallow/references/rules.md"));

      const editorsAfter = readFileSync(join(rootDir, "docs", "editors.md"), "utf8");
      assert.ok(editorsAfter.includes("| `fix_preview` |"));
      assert.ok(editorsAfter.includes("| `fix_apply` |"));

      const checkAfter = runTablesPhase({ rootDir, manifest, check: true });
      assert.deepEqual(checkAfter.stale, []);
    });
  });

  it("fails hard on malformed, unmatched, nested, mismatched, unknown, or missing blocks", () => {
    const manifest = JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));

    assert.throws(
      () => rewriteGeneratedBlocks("<!-- generated:rules:begin -->\n", manifest, "bad.md"),
      /malformed generated marker/u,
    );
    assert.throws(
      () => rewriteGeneratedBlocks("<!-- generated:rules:start\n", manifest, "trunc.md"),
      /malformed generated marker/u,
    );
    assert.throws(
      () => rewriteGeneratedBlocks("<!-- generated:rules:start -->\nbody\n", manifest, "a.md"),
      /unclosed generated start marker/u,
    );
    assert.throws(
      () => rewriteGeneratedBlocks("<!-- generated:rules:end -->\n", manifest, "b.md"),
      /unmatched generated end marker/u,
    );
    assert.throws(
      () =>
        rewriteGeneratedBlocks(
          "<!-- generated:rules:start -->\n<!-- generated:flags:start -->\n<!-- generated:flags:end -->\n",
          manifest,
          "c.md",
        ),
      /nested generated start/u,
    );
    assert.throws(
      () =>
        rewriteGeneratedBlocks(
          "<!-- generated:rules:start -->\n<!-- generated:flags:end -->\n",
          manifest,
          "d.md",
        ),
      /mismatched generated end/u,
    );
    assert.throws(
      () =>
        rewriteGeneratedBlocks(
          "<!-- generated:not-a-block:start -->\n<!-- generated:not-a-block:end -->\n",
          manifest,
          "e.md",
        ),
      /unknown generated block ID/u,
    );

    withTempDir((rootDir) => {
      mkdirSync(join(rootDir, "skills", "blood-fallow"), { recursive: true });
      writeFileSync(
        join(rootDir, "skills", "blood-fallow", "SKILL.md"),
        "<!-- generated:exit-codes:start -->\noutdated\n<!-- generated:exit-codes:end -->\n",
        "utf8",
      );
      assert.throws(
        () => runTablesPhase({ rootDir, manifest, check: true }),
        /Missing required generated block/u,
      );
    });

    withTempDir((rootDir) => {
      cpSync(join(REPO_ROOT, "skills"), join(rootDir, "skills"), { recursive: true });
      mkdirSync(join(rootDir, "docs"), { recursive: true });
      writeFileSync(join(rootDir, "docs", "editors.md"), "# Editors\nNo blocks here.\n", "utf8");
      assert.throws(
        () => runTablesPhase({ rootDir, manifest, check: true }),
        /docs\/editors\.md is missing required generated block\(s\): mcp-tools, mcp-resources/u,
      );
    });
  });

  it("returns non-zero from CLI --check when any file is stale", () => {
    withTempDir((rootDir) => {
      cpSync(join(REPO_ROOT, "skills"), join(rootDir, "skills"), { recursive: true });
      const jsonDoc = join(rootDir, "skills", "blood-fallow", "references", "json.md");
      writeFileSync(
        jsonDoc,
        [
          "<!-- generated:query-ops:start -->",
          "outdated",
          "<!-- generated:query-ops:end -->",
          "<!-- generated:exit-codes:start -->",
          "outdated",
          "<!-- generated:exit-codes:end -->",
          "",
        ].join("\n"),
        "utf8",
      );
      assert.equal(main(["--schema-file", SCHEMA_V3_FIXTURE, "--root", rootDir, "--check"]), 1);
      assert.equal(main(["--schema-file", SCHEMA_V3_FIXTURE, "--root", rootDir]), 0);
      assert.equal(main(["--schema-file", SCHEMA_V3_FIXTURE, "--root", rootDir, "--check"]), 0);
    });
  });
});

describe("generate-agent-docs embed phase", () => {
  it("picks the exact Blood raw string delimiter count", () => {
    assert.equal(formatBloodRawString("plain text"), 'r#"plain text"#');
    assert.equal(formatBloodRawString('contains "# fence'), 'r##"contains "# fence"##');
    assert.equal(formatBloodRawString('has "# and "## inside'), 'r###"has "# and "## inside"###');
  });

  it("rejects unsafe embedded paths and incompatible CLI flags", () => {
    assert.throws(() => validateEmbeddedPath("../escape.md"), /forbidden segment/u);
    assert.throws(() => validateEmbeddedPath("/abs/path.md"), /cannot be absolute/u);
    assert.throws(() => validateEmbeddedPath("a\\b.md"), /forbidden backslash/u);
    assert.throws(() => validateEmbeddedPath(""), /cannot be empty/u);
    assert.doesNotThrow(() => validateEmbeddedPath("references/cli.md"));

    assert.throws(
      () => main(["--embed", "--check"]),
      /Use --embed-check instead of combining --embed and --check/u,
    );
    assert.throws(
      () => main(["--embed", "--schema-file", SCHEMA_V3_FIXTURE]),
      /do not accept --bin or --schema-file/u,
    );
  });

  it("generates and checks src/skill.generated.blood in a temp directory without touching repo", () => {
    withTempDir((rootDir) => {
      cpSync(join(REPO_ROOT, "skills"), join(rootDir, "skills"), { recursive: true });
      const target = join(rootDir, "src", "skill.generated.blood");

      assert.equal(main(["--embed-check", "--root", rootDir]), 1);
      assert.equal(existsSync(target), false);

      assert.equal(main(["--embed", "--root", rootDir]), 0);
      assert.equal(existsSync(target), true);

      const generated = readFileSync(target, "utf8");
      assert.ok(generated.includes("namespace fallow.skill"));
      assert.ok(generated.includes("pub struct File { pub path: str, pub text: str }"));
      assert.ok(generated.includes("pub fn files() -> Vec<File>"));
      assert.ok(generated.includes("pub fn tree_hash() -> str"));
      assert.ok(generated.includes('"SKILL.md"'));
      assert.ok(generated.includes('"agents/openai.yaml"'));
      assert.ok(generated.includes('"references/cli.md"'));

      assert.equal(main(["--embed-check", "--root", rootDir]), 0);

      writeFileSync(target, `${generated}\n// drift\n`, "utf8");
      assert.equal(main(["--embed-check", "--root", rootDir]), 1);
    });
  });

  it("rejects non-UTF-8 files, symlinks inside or at root, and duplicate paths", () => {
    withTempDir((rootDir) => {
      const skillDir = join(rootDir, "skills", "blood-fallow");
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(join(skillDir, "bad.md"), Buffer.from([0xff, 0xfe, 0xfd]));

      assert.throws(() => collectSkillFiles(skillDir, rootDir), /not valid UTF-8/u);
    });

    withTempDir((rootDir) => {
      const skillDir = join(rootDir, "skills", "blood-fallow");
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(join(rootDir, "outside.txt"), "secret", "utf8");
      symlinkSync(join(rootDir, "outside.txt"), join(skillDir, "link.md"));

      assert.throws(() => runEmbedPhase({ rootDir, check: false }), /Symlinks are not allowed/u);
    });

    withTempDir((rootDir) => {
      const realSkills = join(rootDir, "real-skills");
      mkdirSync(realSkills, { recursive: true });
      mkdirSync(join(rootDir, "skills"), { recursive: true });
      symlinkSync(realSkills, join(rootDir, "skills", "blood-fallow"));

      assert.throws(() => runEmbedPhase({ rootDir, check: false }), /Symlinks are not allowed/u);
    });

    assert.throws(
      () =>
        renderEmbeddedBlood([
          { path: "SKILL.md", text: "a" },
          { path: "SKILL.md", text: "b" },
        ]),
      /Duplicate embedded path/u,
    );
  });

  it("produces deterministic output regardless of input file order", () => {
    const first = renderEmbeddedBlood([
      { path: "references/cli.md", text: 'has "# quote' },
      { path: "SKILL.md", text: "# Skill\n" },
    ]);
    const second = renderEmbeddedBlood([
      { path: "SKILL.md", text: "# Skill\n" },
      { path: "references/cli.md", text: 'has "# quote' },
    ]);
    assert.equal(first, second);
    assert.ok(first.includes('r##"has "# quote"##'));
  });
});
