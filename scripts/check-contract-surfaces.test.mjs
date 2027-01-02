import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkDocReferences,
  checkGateWiring,
  checkHelpVsSchema,
  checkMcpParity,
  checkMcpRoutes,
  checkMcpSafetyInvariants,
  checkServerJsonVersion,
  extractMarkdownSections,
} from "./check-contract-surfaces.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_V3_FIXTURE = join(REPO_ROOT, "tests", "fixtures", "agent", "schema-v3.json");

const loadFixtureManifest = () => JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));

const buildMinimalHelp = (manifest) => {
  const commandLines = manifest.commands
    .filter((cmd) => !["combined", "help", "version"].includes(cmd))
    .map((cmd) => `  ${cmd}  summary`);
  const subcommandLines = (manifest.subcommand_details ?? []).map(
    (sub) => `  ${sub.name}  summary`,
  );
  const flagLines = manifest.global_flags.map((flag) => `  ${flag}  description`);
  return [
    "usage: blood-fallow [OPTIONS] [COMMAND]",
    "",
    "commands:",
    ...commandLines,
    ...subcommandLines,
    "",
    "When no command is given, blood-fallow runs default analyses.",
    "",
    "options:",
    ...flagLines,
    "",
  ].join("\n");
};

const buildLiveMcpFromManifest = (manifest) => ({
  liveTools: manifest.mcp_tools.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: structuredClone(t.input_schema),
    annotations: {
      readOnlyHint: t.read_only,
      destructiveHint: t.modifies_source,
      idempotentHint: t.read_only,
      openWorldHint: false,
    },
  })),
  liveResources: manifest.mcp_resources
    .filter((r) => !r.template)
    .map((r) => ({
      uri: r.uri,
      name: r.name,
      description: r.description,
      mimeType: r.mime_type,
    })),
  liveTemplates: manifest.mcp_resources
    .filter((r) => r.template)
    .map((r) => ({
      uriTemplate: r.uri,
      name: r.name,
      description: r.description,
      mimeType: r.mime_type,
    })),
});

describe("check-contract-surfaces", () => {
  it("detects bidirectional command and flag drift between --help and schema", () => {
    const manifest = loadFixtureManifest();
    const helpOutput = buildMinimalHelp(manifest);
    assert.equal(checkHelpVsSchema({ helpOutput, manifest }).passed, true);

    const staleHelp = `${helpOutput.trimEnd()}\n  --ghost-flag  stale help entry\n`;
    const staleResult = checkHelpVsSchema({ helpOutput: staleHelp, manifest });
    assert.equal(staleResult.passed, false);
    assert.ok(staleResult.errors.some((e) => e.includes("--ghost-flag")));

    const missingFlagManifest = {
      ...manifest,
      global_flags: [...manifest.global_flags, "--undocumented-flag"],
    };
    const missingFlagResult = checkHelpVsSchema({ helpOutput, manifest: missingFlagManifest });
    assert.equal(missingFlagResult.passed, false);
    assert.ok(missingFlagResult.errors.some((e) => e.includes("--undocumented-flag")));

    const missingCmdHelp = helpOutput.replace("  doctor  summary\n", "");
    const missingCmdResult = checkHelpVsSchema({ helpOutput: missingCmdHelp, manifest });
    assert.equal(missingCmdResult.passed, false);
    assert.ok(missingCmdResult.errors.some((e) => e.includes('"doctor"')));

    // Removing a flag declaration must fail even when another option's description mentions it.
    const describedOnlyHelp = helpOutput
      .replace("  --fail-on-findings  description\n", "")
      .replace(
        "  --ci  description\n",
        "  --ci  equivalent to --format sarif --fail-on-findings --quiet\n",
      );
    const describedResult = checkHelpVsSchema({ helpOutput: describedOnlyHelp, manifest });
    assert.equal(describedResult.passed, false);
    assert.ok(describedResult.errors.some((e) => e.includes("--fail-on-findings")));

    const streamManifest = {
      ...manifest,
      global_flags: [...manifest.global_flags, "--lookup-flag", "--audit-flag", "--project-flag"],
      flags: [
        ...manifest.flags,
        { name: "--lookup-flag", aliases: [], value: "", commands: ["inspect"], description: "" },
        { name: "--audit-flag", aliases: [], value: "", commands: ["audit"], description: "" },
        { name: "--project-flag", aliases: [], value: "", commands: ["init"], description: "" },
      ],
    };
    const streamHelp = [
      helpOutput.trimEnd(),
      "",
      "lookup options:",
      "      --lookup-flag   lookup seam flag",
      "",
      "audit options:",
      "      --audit-flag    audit seam flag",
      "",
      "project options:",
      "      --project-flag  project seam flag",
      "",
    ].join("\n");
    assert.equal(
      checkHelpVsSchema({ helpOutput: streamHelp, manifest: streamManifest }).passed,
      true,
    );
  });

  it("detects MCP tool and resource drift against live server metadata", () => {
    const manifest = loadFixtureManifest();
    const live = buildLiveMcpFromManifest(manifest);
    assert.equal(checkMcpParity({ manifest, ...live }).passed, true);

    const wrongAnnotations = structuredClone(live);
    wrongAnnotations.liveTools[0].annotations.openWorldHint = true;
    const annResult = checkMcpParity({ manifest, ...wrongAnnotations });
    assert.equal(annResult.passed, false);
    assert.ok(annResult.errors.some((e) => e.includes("annotations mismatch")));

    const wrongSchema = structuredClone(live);
    wrongSchema.liveTools[0].inputSchema.additionalProperties = true;
    const schemaResult = checkMcpParity({ manifest, ...wrongSchema });
    assert.equal(schemaResult.passed, false);
    assert.ok(schemaResult.errors.some((e) => e.includes("inputSchema mismatch")));

    const missingResource = structuredClone(live);
    missingResource.liveResources.pop();
    const resResult = checkMcpParity({ manifest, ...missingResource });
    assert.equal(resResult.passed, false);
    assert.ok(resResult.errors.some((e) => e.includes("missing from live resources/list")));

    const wrongTemplateMime = structuredClone(live);
    wrongTemplateMime.liveTemplates[0].mimeType = "text/plain";
    const tmplResult = checkMcpParity({ manifest, ...wrongTemplateMime });
    assert.equal(tmplResult.passed, false);
    assert.ok(tmplResult.errors.some((e) => e.includes("mimeType mismatch")));

    const duplicateResource = structuredClone(live);
    duplicateResource.liveResources.push(structuredClone(duplicateResource.liveResources[0]));
    const dupResResult = checkMcpParity({ manifest, ...duplicateResource });
    assert.equal(dupResResult.passed, false);
    assert.ok(dupResResult.errors.some((e) => e.includes("duplicate static resource")));
  });

  it("enforces MCP safety invariants (single writer fix_apply, plan-only mutation, valid CLI)", () => {
    const manifest = loadFixtureManifest();
    assert.equal(checkMcpSafetyInvariants({ manifest }).passed, true);

    const secondWriter = structuredClone(manifest);
    secondWriter.mcp_tools[0].modifies_source = true;
    const writerResult = checkMcpSafetyInvariants({ manifest: secondWriter });
    assert.equal(writerResult.passed, false);
    assert.ok(writerResult.errors.some((e) => e.includes('only "fix_apply"')));

    const unsafeMutation = structuredClone(manifest);
    const mutTool = unsafeMutation.mcp_tools.find((t) => t.name === "mutation");
    mutTool.cli = "blood-fallow mutation --all";
    const mutResult = checkMcpSafetyInvariants({ manifest: unsafeMutation });
    assert.equal(mutResult.passed, false);
    assert.ok(mutResult.errors.some((e) => e.includes("must pass --plan")));

    const badCliCmd = structuredClone(manifest);
    badCliCmd.mcp_tools[0].cli = "blood-fallow nonexistent-subcommand";
    const badCmdResult = checkMcpSafetyInvariants({ manifest: badCliCmd });
    assert.equal(badCmdResult.passed, false);
    assert.ok(badCmdResult.errors.some((e) => e.includes("nonexistent-subcommand")));

    const leadingFlagMutation = structuredClone(manifest);
    const leadingMutTool = leadingFlagMutation.mcp_tools.find((t) => t.name === "mutation");
    leadingMutTool.cli = "blood-fallow --quiet mutation --all";
    const leadingMutResult = checkMcpSafetyInvariants({ manifest: leadingFlagMutation });
    assert.equal(leadingMutResult.passed, false);
    assert.ok(leadingMutResult.errors.some((e) => e.includes("must pass --plan")));

    const leadingFlagBogus = structuredClone(manifest);
    leadingFlagBogus.mcp_tools[0].cli = "blood-fallow --root DIR bogus-cmd";
    const leadingBogusResult = checkMcpSafetyInvariants({ manifest: leadingFlagBogus });
    assert.equal(leadingBogusResult.passed, false);
    assert.ok(leadingBogusResult.errors.some((e) => e.includes("bogus-cmd")));

    const kindWithMutation = structuredClone(manifest);
    kindWithMutation.mcp_tools[0].input_schema.properties.kind.enum.push("mutation");
    const kindMutResult = checkMcpSafetyInvariants({ manifest: kindWithMutation });
    assert.equal(kindMutResult.passed, false);
    assert.ok(kindMutResult.errors.some((e) => e.includes("must pass --plan")));

    const askFirstMutationSub = structuredClone(manifest);
    assert.ok(askFirstMutationSub.subcommands.mutation.includes("verify-tests"));
    assert.ok(
      askFirstMutationSub.subcommand_details.some(
        (s) => s.name === "mutation verify-tests" && s.agent_use === "ask-first",
      ),
    );
    askFirstMutationSub.mcp_tools.push({
      name: "mutation_verify",
      title: "Verify",
      description: "Verify tests",
      read_only: true,
      modifies_source: false,
      cli: "blood-fallow mutation verify-tests --plan",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
    });
    const askSubResult = checkMcpSafetyInvariants({ manifest: askFirstMutationSub });
    assert.equal(askSubResult.passed, false);
    assert.ok(askSubResult.errors.some((e) => e.includes("must pass --plan")));
  });

  it("validates MCP kind routes, cli_commands parity, flat schemas, and legacy aliases", () => {
    const manifest = loadFixtureManifest();
    const okProbes = manifest.mcp_tool_aliases.map((a) => ({
      name: a.name,
      error: null,
      result: { isError: false },
    }));
    assert.equal(checkMcpRoutes({ manifest, aliasProbes: okProbes }).passed, true);

    const badAliasTool = structuredClone(manifest);
    badAliasTool.mcp_tool_aliases[0].tool = "missing_tool";
    const toolRes = checkMcpRoutes({ manifest: badAliasTool });
    assert.equal(toolRes.passed, false);
    assert.ok(toolRes.errors.some((e) => e.includes('unknown tool "missing_tool"')));

    const badAliasKind = structuredClone(manifest);
    badAliasKind.mcp_tool_aliases[0].kind = "missing-kind";
    const kindRes = checkMcpRoutes({ manifest: badAliasKind });
    assert.equal(kindRes.passed, false);
    assert.ok(kindRes.errors.some((e) => e.includes('unknown kind "missing-kind"')));

    const missingCliRow = structuredClone(manifest);
    missingCliRow.mcp_tools[0].cli_commands.pop();
    const cliRes = checkMcpRoutes({ manifest: missingCliRow });
    assert.equal(cliRes.passed, false);
    assert.ok(cliRes.errors.some((e) => e.includes("missing a cli_commands row")));

    const oneOfSchema = structuredClone(manifest);
    oneOfSchema.mcp_tools[0].input_schema.oneOf = [];
    const oneOfRes = checkMcpRoutes({ manifest: oneOfSchema });
    assert.equal(oneOfRes.passed, false);
    assert.ok(oneOfRes.errors.some((e) => e.includes("no top-level oneOf")));

    const failedProbe = structuredClone(okProbes);
    failedProbe[0].error = { code: -32602, message: "Unknown tool" };
    const probeRes = checkMcpRoutes({ manifest, aliasProbes: failedProbe });
    assert.equal(probeRes.passed, false);
    assert.ok(probeRes.errors.some((e) => e.includes("-32602")));

    const okGuides = [
      ...manifest.mcp_tools.map((t) => ({
        uri: `blood-fallow://tools/${t.name}`,
        error: null,
        contents: [
          {
            uri: `blood-fallow://tools/${t.name}`,
            mimeType: "application/json",
            text: JSON.stringify({
              tool: t.name,
              sections: [{ topic: "kind", summary: "s", detail: "d" }],
            }),
          },
        ],
      })),
      {
        uri: "blood-fallow://tools/no-such-tool",
        error: { code: -32002, message: "not found" },
        contents: null,
      },
    ];
    assert.equal(
      checkMcpRoutes({ manifest, aliasProbes: okProbes, guideProbes: okGuides }).passed,
      true,
    );

    const badGuides = structuredClone(okGuides);
    badGuides[badGuides.length - 1].error = null;
    const badGuideRes = checkMcpRoutes({ manifest, aliasProbes: okProbes, guideProbes: badGuides });
    assert.equal(badGuideRes.passed, false);
    assert.ok(badGuideRes.errors.some((e) => e.includes("-32002")));

    const noQueryOps = structuredClone(manifest);
    noQueryOps.query_ops = [];
    const noQueryRes = checkMcpRoutes({ manifest: noQueryOps });
    assert.equal(noQueryRes.passed, false);
    assert.ok(noQueryRes.errors.some((e) => e.includes("query_ops")));
  });

  it("rejects unknown commands and flags in skill, README, and init --guide docs", () => {
    const manifest = loadFixtureManifest();
    const okDocs = [
      {
        label: "skills/blood-fallow/SKILL.md",
        content: [
          "Run `blood-fallow audit --base origin/main --format json --quiet`.",
          "| `analyze` | `blood-fallow --report-only \\| blood-fallow {kind} --report-only` |",
          "```bash",
          "blood-fallow --root . dead-code --format json --quiet",
          "blood-fallow mutation tasks --report saved.json --format json --quiet",
          "blood-fallow mutation inspect <mutant-id> --format json --quiet",
          "blood-fallow mutation src",
          "blood-fallow mutation src/lex.blood",
          "blood-fallow mutation --plan src/a.blood",
          "```",
          "```json",
          '{"message": "unknown option --bogus-example"}',
          "```",
        ].join("\n"),
      },
    ];
    assert.equal(checkDocReferences({ manifest, docs: okDocs }).passed, true);

    const badDocs = [
      {
        label: "skills/blood-fallow/SKILL.md",
        content: [
          "Run `blood-fallow bogus-cmd --format json`.",
          "Run `blood-fallow trace <symbol> --after-placeholder-bogus`.",
          "Pass `--format json --inline-bogus`.",
          "```bash",
          "blood-fallow fix --dry-run > plan.json && blood-fallow fix --chained-bogus",
          "```",
          "| `analyze` | `blood-fallow --report-only \\| blood-fallow stale-alt` |",
          "Run `blood-fallow mutation --plan tasks`.",
          "Also pass `--made-up-flag`.",
        ].join("\n"),
      },
    ];
    const badResult = checkDocReferences({ manifest, docs: badDocs });
    assert.equal(badResult.passed, false);
    assert.ok(badResult.errors.some((e) => e.includes('"bogus-cmd"')));
    assert.ok(badResult.errors.some((e) => e.includes('"--after-placeholder-bogus"')));
    assert.ok(badResult.errors.some((e) => e.includes('"--inline-bogus"')));
    assert.ok(badResult.errors.some((e) => e.includes('"--chained-bogus"')));
    assert.ok(badResult.errors.some((e) => e.includes('"stale-alt"')));
    assert.ok(badResult.errors.some((e) => e.includes("mutation tasks")));
    assert.ok(badResult.errors.some((e) => e.includes('"--made-up-flag"')));

    const readme = [
      "## Other section",
      "Uses `--frozen`.",
      "## Set up a project",
      "Run `blood-fallow init --guide`.",
      "## Editors and coding tools",
      "Run `blood-fallow mcp`.",
    ].join("\n");
    const extracted = extractMarkdownSections(
      readme,
      new Set(["Set up a project", "Editors and coding tools"]),
    );
    assert.equal(extracted.includes("--frozen"), false);
    assert.equal(
      checkDocReferences({
        manifest,
        docs: [{ label: "README.md", content: extracted }],
      }).passed,
      true,
    );
  });

  it("detects missing gate wiring in ci.yml, hk.pkl, and verify-repo.mjs", () => {
    const goodCi = [
      "        run: npm run check:agent-adapters",
      "        run: npm run check:agent-embed",
      '        run: node scripts/generate-agent-docs.mjs --check --bin "$BIN"',
      '        run: node scripts/check-contract-surfaces.mjs --bin "$BIN"',
      '        run: node scripts/skill-eval.mjs --verify-cases --bin "$BIN"',
    ].join("\n");
    const goodHk = [
      '      ["agent-adapters"] {',
      '        glob = List("skills/**", ".agents/**")',
      '        check = "npm run --silent check:agent-adapters"',
      "      }",
      '      ["agent-embed"] {',
      '        glob = List("skills/**", "src/skill.generated.blood")',
      '        check = "npm run --silent check:agent-embed"',
      "      }",
    ].join("\n");
    const goodVerify = [
      '    args: ["run", "check:agent-adapters"],',
      '    args: ["run", "check:agent-embed"],',
      '    args: ["scripts/generate-agent-docs.mjs", "--check", "--bin", "./blood-fallow"],',
      '    args: ["scripts/check-contract-surfaces.mjs", "--bin", "./blood-fallow"],',
      '    args: ["scripts/skill-eval.mjs", "--verify-cases", "--bin", "./blood-fallow"],',
    ].join("\n");

    assert.equal(
      checkGateWiring({ ciYml: goodCi, hkPkl: goodHk, verifyRepo: goodVerify }).passed,
      true,
    );

    const commentedCi = goodCi.replace(
      '        run: node scripts/skill-eval.mjs --verify-cases --bin "$BIN"',
      '        # run: node scripts/skill-eval.mjs --verify-cases --bin "$BIN"',
    );
    const commentedResult = checkGateWiring({
      ciYml: commentedCi,
      hkPkl: goodHk,
      verifyRepo: goodVerify,
    });
    assert.equal(commentedResult.passed, false);
    assert.ok(commentedResult.errors.some((e) => e.includes("skill-eval")));

    const missingCheckVerify = goodVerify.replace('"--check", ', "");
    const verifyResult = checkGateWiring({
      ciYml: goodCi,
      hkPkl: goodHk,
      verifyRepo: missingCheckVerify,
    });
    assert.equal(verifyResult.passed, false);
    assert.ok(verifyResult.errors.some((e) => e.includes("generate-agent-docs.mjs --check")));

    const missingSkillsGlob = goodHk.replace('"skills/**", ', "");
    const hkResult = checkGateWiring({
      ciYml: goodCi,
      hkPkl: missingSkillsGlob,
      verifyRepo: goodVerify,
    });
    assert.equal(hkResult.passed, false);
    assert.ok(hkResult.errors.some((e) => e.includes('"skills/**"')));
  });

  it("checks optional server.json version against package.blood", () => {
    const packageBlood = 'Package {\n    name: "blood-fallow"\n    version: "0.1.0"\n}\n';
    assert.equal(checkServerJsonVersion({ packageBlood, serverJson: null }).passed, true);
    assert.equal(
      checkServerJsonVersion({
        packageBlood,
        serverJson: JSON.stringify({
          name: "io.github.fallow-rs/blood-fallow",
          version: "0.1.0",
          packages: [{ identifier: "blood-fallow", version: "0.1.0" }],
        }),
      }).passed,
      true,
    );

    const mismatch = checkServerJsonVersion({
      packageBlood,
      serverJson: JSON.stringify({ name: "io.github.fallow-rs/blood-fallow", version: "0.2.0" }),
    });
    assert.equal(mismatch.passed, false);
    assert.ok(mismatch.errors.some((e) => e.includes("0.2.0")));
  });
});
