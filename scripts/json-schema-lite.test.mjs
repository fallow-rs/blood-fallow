import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertSupportedSchema,
  assertValidSchema,
  extractOutputSchema,
  validateSchema,
} from "./lib/json-schema-lite.mjs";

describe("json-schema-lite", () => {
  it("validates primitives, union types, nullable, numeric bounds, and Unicode code point length", () => {
    const schema = {
      type: "object",
      required: ["count", "ratio", "tag"],
      additionalProperties: false,
      properties: {
        count: { type: "integer", minimum: 0 },
        ratio: { type: ["number", "null"], minimum: 0, maximum: 1 },
        tag: { type: "string", nullable: true, minLength: 1, maxLength: 1 },
      },
    };

    assert.equal(validateSchema(schema, { count: 0, ratio: 0.5, tag: "a" }).valid, true);
    assert.equal(validateSchema(schema, { count: 0, ratio: 0.5, tag: "😀" }).valid, true);
    assert.equal(validateSchema(schema, { count: 2, ratio: null, tag: null }).valid, true);
    assert.equal(validateSchema(schema, { count: 1.5, ratio: 0.5, tag: "a" }).valid, false);
    assert.equal(validateSchema(schema, { count: -1, ratio: 0.5, tag: "a" }).valid, false);
    assert.equal(validateSchema(schema, { count: 1, ratio: 2, tag: "a" }).valid, false);
    assert.equal(validateSchema(schema, { count: 1, ratio: 0.5, tag: "" }).valid, false);
    assert.equal(validateSchema(schema, { count: 1, ratio: 0.5, tag: "ab" }).valid, false);
    assert.equal(
      validateSchema(schema, { count: 1, ratio: 0.5, tag: "a", extra: true }).valid,
      false,
    );
  });

  it("validates arrays, items, minItems, enum, and const", () => {
    const schema = {
      type: "object",
      required: ["kind", "items"],
      properties: {
        kind: { const: "guard" },
        items: {
          type: "array",
          minItems: 1,
          items: { enum: ["a", "b"] },
        },
      },
    };

    assert.equal(validateSchema(schema, { kind: "guard", items: ["a"] }).valid, true);
    assert.equal(validateSchema(schema, { kind: "trace", items: ["a"] }).valid, false);
    assert.equal(validateSchema(schema, { kind: "guard", items: [] }).valid, false);
    assert.equal(validateSchema(schema, { kind: "guard", items: ["c"] }).valid, false);
  });

  it("validates minProperties, maxProperties, dependentRequired, and dependentSchemas", () => {
    const traceSchema = {
      type: "object",
      properties: {
        symbol: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        dependency: { type: "string" },
      },
      minProperties: 1,
      dependentRequired: { from: ["to"], to: ["from"] },
      dependentSchemas: {
        symbol: { maxProperties: 1 },
        dependency: { maxProperties: 1 },
      },
      additionalProperties: false,
    };

    assert.equal(validateSchema(traceSchema, { symbol: "app.main" }).valid, true);
    assert.equal(validateSchema(traceSchema, { from: "a", to: "b" }).valid, true);
    assert.equal(validateSchema(traceSchema, {}).valid, false);
    assert.equal(validateSchema(traceSchema, { from: "a" }).valid, false);
    assert.equal(validateSchema(traceSchema, { symbol: "app.main", dependency: "x" }).valid, false);
  });

  it("validates oneOf, anyOf, allOf, if/then/else, and $ref/$defs", () => {
    const schema = JSON.parse(`{
      "type": "object",
      "$defs": {
        "count": { "type": "integer", "minimum": 0 },
        "header": {
          "type": "object",
          "required": ["protocol_version"],
          "properties": { "protocol_version": { "const": 1 } }
        }
      },
      "allOf": [
        { "$ref": "#/$defs/header" },
        {
          "oneOf": [
            {
              "required": ["ok"],
              "properties": { "ok": { "const": true }, "count": { "$ref": "#/$defs/count" } }
            },
            { "required": ["error"], "properties": { "error": { "const": true } } }
          ]
        }
      ],
      "if": { "required": ["note"] },
      "then": { "properties": { "note": { "anyOf": [{ "type": "null" }, { "type": "string" }] } } }
    }`);

    assert.equal(validateSchema(schema, { protocol_version: 1, ok: true, count: 3 }).valid, true);
    assert.equal(
      validateSchema(schema, { protocol_version: 1, error: true, note: null }).valid,
      true,
    );
    assert.equal(
      validateSchema(schema, { protocol_version: 1, ok: true, error: true }).valid,
      false,
    );
    assert.equal(validateSchema(schema, { protocol_version: 1, ok: true, note: 123 }).valid, false);
  });

  it("throws explicitly on unknown keywords (including $ref targets) and malformed keyword shapes", () => {
    assert.throws(
      () => validateSchema({ type: "string", pattern: "^[a-z]+$" }, "abc"),
      /Unknown JSON Schema keyword "pattern"/u,
    );
    assert.throws(
      () =>
        assertSupportedSchema({
          type: "object",
          $defs: {
            unused: { type: "number", exclusiveMinimum: 0 },
          },
        }),
      /Unknown JSON Schema keyword "exclusiveMinimum"/u,
    );
    assert.throws(
      () => validateSchema({ $ref: "#/default", default: { pattern: "abc" } }, "z"),
      /Unknown JSON Schema keyword "pattern"/u,
    );
    assert.throws(
      () => validateSchema({ type: "object", required: "not-an-array" }, {}),
      /must be an array of strings/u,
    );
  });

  it("extracts output schema from a blood-fallow manifest while still rejecting unknown keywords", () => {
    const manifest = {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      title: "blood-fallow JSON output",
      manifest_version: "3",
      commands: ["dead-code"],
      subcommand_details: [],
      type: "object",
      required: ["kind"],
      properties: { kind: { const: "dead-code" } },
    };
    const schema = extractOutputSchema(manifest);
    assertValidSchema(schema, { kind: "dead-code" });

    assert.throws(
      () =>
        validateSchema(extractOutputSchema({ ...manifest, bogusKeyword: true }), {
          kind: "dead-code",
        }),
      /Unknown JSON Schema keyword "bogusKeyword"/u,
    );
  });
});
