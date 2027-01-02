/**
 * Minimal strict JSON Schema validator for the subset emitted by `blood-fallow schema`.
 * Throws an explicit Error on any unknown JSON Schema keyword or malformed schema shape.
 */

const KNOWN_KEYWORDS = new Set([
  "$schema",
  "$id",
  "$comment",
  "$defs",
  "$ref",
  "title",
  "description",
  "default",
  "examples",
  "type",
  "nullable",
  "properties",
  "required",
  "additionalProperties",
  "minProperties",
  "maxProperties",
  "dependentRequired",
  "dependentSchemas",
  "items",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "enum",
  "const",
  "oneOf",
  "anyOf",
  "allOf",
  "if",
  "then",
  "else",
]);

const KNOWN_MANIFEST_ROOT_KEYS = new Set([
  "manifest_version",
  "protocol_version",
  "schema_version",
  "version",
  "language",
  "type_aware",
  "commands",
  "command_details",
  "global_flags",
  "flags",
  "subcommands",
  "subcommand_details",
  "hook_targets",
  "agent_hosts",
  "output_formats",
  "exit_codes",
  "security_candidates",
  "mutation_operators",
  "weakening_kinds",
  "query_ops",
  "severity_levels",
  "rules",
  "rule_groups",
  "mcp_tools",
  "mcp_tool_aliases",
  "mcp_resources",
  "task_matrix",
  "agent_rules",
  "agent_guide",
]);

const VALID_TYPES = new Set(["null", "boolean", "integer", "number", "string", "array", "object"]);

const NUMERIC_KEYWORDS = [
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minProperties",
  "maxProperties",
];

const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const codePointLength = (text) => [...text].length;

const deepEqual = (left, right) => {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (typeof left === "object") {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
};

const matchesSingleType = (value, typeName) => {
  switch (typeName) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "array":
      return Array.isArray(value);
    case "object":
      return isPlainObject(value);
    default:
      throw new Error(`Unknown JSON Schema type: ${JSON.stringify(typeName)}`);
  }
};

const unescapePointerToken = (token) => token.replaceAll("~1", "/").replaceAll("~0", "~");

const resolvePointer = (rootSchema, ref) => {
  if (typeof ref !== "string" || !ref.startsWith("#")) {
    throw new Error(`Unsupported $ref (only local '#' pointers are supported): ${String(ref)}`);
  }
  if (ref === "#") return rootSchema;
  if (!ref.startsWith("#/")) {
    throw new Error(`Invalid JSON Pointer in $ref: ${ref}`);
  }
  const tokens = ref.slice(2).split("/").map(unescapePointerToken);
  let current = rootSchema;
  for (const token of tokens) {
    if (!isPlainObject(current) || !Object.hasOwn(current, token)) {
      throw new Error(`Unresolved $ref pointer: ${ref}`);
    }
    current = current[token];
  }
  return current;
};

const assertStringArray = (value, label) => {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`Schema ${label} must be an array of strings`);
  }
};

/**
 * Recursively verify that every schema node (including resolved $ref targets)
 * uses only supported keywords and valid keyword value shapes.
 */
export const assertSupportedSchema = (
  schema,
  schemaPath = "#",
  rootSchema = schema,
  validatedRefs = new Set(),
) => {
  if (typeof schema === "boolean") return;
  if (!isPlainObject(schema)) {
    throw new Error(`Schema at ${schemaPath} must be an object or boolean`);
  }
  for (const key of Object.keys(schema)) {
    if (!KNOWN_KEYWORDS.has(key)) {
      throw new Error(`Unknown JSON Schema keyword "${key}" at ${schemaPath}`);
    }
  }
  if (Object.hasOwn(schema, "$ref")) {
    if (typeof schema.$ref !== "string") {
      throw new Error(`Schema "$ref" at ${schemaPath} must be a string`);
    }
    if (!validatedRefs.has(schema.$ref)) {
      validatedRefs.add(schema.$ref);
      const target = resolvePointer(rootSchema, schema.$ref);
      assertSupportedSchema(target, schema.$ref, rootSchema, validatedRefs);
    }
  }
  if (Object.hasOwn(schema, "type")) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (types.length === 0) {
      throw new Error(`Schema "type" array at ${schemaPath} cannot be empty`);
    }
    for (const typeName of types) {
      if (typeof typeName !== "string" || !VALID_TYPES.has(typeName)) {
        throw new Error(`Unknown JSON Schema type ${JSON.stringify(typeName)} at ${schemaPath}`);
      }
    }
  }
  if (Object.hasOwn(schema, "nullable") && typeof schema.nullable !== "boolean") {
    throw new Error(`Schema "nullable" at ${schemaPath} must be a boolean`);
  }
  if (Object.hasOwn(schema, "required")) {
    assertStringArray(schema.required, `"required" at ${schemaPath}`);
  }
  if (Object.hasOwn(schema, "enum")) {
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
      throw new Error(`Schema "enum" at ${schemaPath} must be a non-empty array`);
    }
  }
  for (const numKey of NUMERIC_KEYWORDS) {
    if (
      Object.hasOwn(schema, numKey) &&
      (typeof schema[numKey] !== "number" || !Number.isFinite(schema[numKey]))
    ) {
      throw new Error(`Schema "${numKey}" at ${schemaPath} must be a finite number`);
    }
  }
  if (Object.hasOwn(schema, "dependentRequired")) {
    if (!isPlainObject(schema.dependentRequired)) {
      throw new Error(`Schema "dependentRequired" at ${schemaPath} must be an object`);
    }
    for (const [key, deps] of Object.entries(schema.dependentRequired)) {
      assertStringArray(deps, `"dependentRequired.${key}" at ${schemaPath}`);
    }
  }
  if (Object.hasOwn(schema, "$defs")) {
    if (!isPlainObject(schema.$defs)) {
      throw new Error(`Schema "$defs" at ${schemaPath} must be an object`);
    }
    for (const [name, subschema] of Object.entries(schema.$defs)) {
      assertSupportedSchema(subschema, `${schemaPath}/$defs/${name}`, rootSchema, validatedRefs);
    }
  }
  if (Object.hasOwn(schema, "properties")) {
    if (!isPlainObject(schema.properties)) {
      throw new Error(`Schema "properties" at ${schemaPath} must be an object`);
    }
    for (const [name, subschema] of Object.entries(schema.properties)) {
      assertSupportedSchema(
        subschema,
        `${schemaPath}/properties/${name}`,
        rootSchema,
        validatedRefs,
      );
    }
  }
  if (Object.hasOwn(schema, "additionalProperties")) {
    assertSupportedSchema(
      schema.additionalProperties,
      `${schemaPath}/additionalProperties`,
      rootSchema,
      validatedRefs,
    );
  }
  if (Object.hasOwn(schema, "dependentSchemas")) {
    if (!isPlainObject(schema.dependentSchemas)) {
      throw new Error(`Schema "dependentSchemas" at ${schemaPath} must be an object`);
    }
    for (const [name, subschema] of Object.entries(schema.dependentSchemas)) {
      assertSupportedSchema(
        subschema,
        `${schemaPath}/dependentSchemas/${name}`,
        rootSchema,
        validatedRefs,
      );
    }
  }
  if (Object.hasOwn(schema, "items")) {
    assertSupportedSchema(schema.items, `${schemaPath}/items`, rootSchema, validatedRefs);
  }
  for (const combinator of ["oneOf", "anyOf", "allOf"]) {
    if (Object.hasOwn(schema, combinator)) {
      if (!Array.isArray(schema[combinator])) {
        throw new Error(`Schema "${combinator}" at ${schemaPath} must be an array`);
      }
      schema[combinator].forEach((subschema, index) => {
        assertSupportedSchema(
          subschema,
          `${schemaPath}/${combinator}/${index}`,
          rootSchema,
          validatedRefs,
        );
      });
    }
  }
  for (const branch of ["if", "then", "else"]) {
    if (Object.hasOwn(schema, branch)) {
      assertSupportedSchema(schema[branch], `${schemaPath}/${branch}`, rootSchema, validatedRefs);
    }
  }
};

/**
 * Strip `blood-fallow schema` manifest metadata keys from a root document so the
 * remaining object can be validated strictly as a JSON Schema.
 */
export const extractOutputSchema = (manifest) => {
  if (!isPlainObject(manifest)) {
    throw new Error("Schema manifest must be a JSON object");
  }
  const output = {};
  for (const [key, value] of Object.entries(manifest)) {
    if (!KNOWN_MANIFEST_ROOT_KEYS.has(key)) {
      output[key] = value;
    }
  }
  return output;
};

const validateNode = (schema, value, instancePath, rootSchema, errors, activeRefs) => {
  if (typeof schema === "boolean") {
    if (!schema) {
      errors.push({ path: instancePath, message: "value is forbidden by false schema" });
    }
    return;
  }

  if (Object.hasOwn(schema, "$ref")) {
    const refKey = `${schema.$ref}\0${instancePath}`;
    if (activeRefs.has(refKey)) {
      throw new Error(`Cyclic $ref detected at ${instancePath}: ${schema.$ref}`);
    }
    const target = resolvePointer(rootSchema, schema.$ref);
    activeRefs.add(refKey);
    try {
      validateNode(target, value, instancePath, rootSchema, errors, activeRefs);
    } finally {
      activeRefs.delete(refKey);
    }
  }

  if (Object.hasOwn(schema, "const")) {
    if (!deepEqual(value, schema.const)) {
      errors.push({
        path: instancePath,
        message: `expected constant ${JSON.stringify(schema.const)}`,
      });
    }
  }

  if (Object.hasOwn(schema, "enum")) {
    if (!schema.enum.some((item) => deepEqual(value, item))) {
      errors.push({
        path: instancePath,
        message: `value must match one of ${JSON.stringify(schema.enum)}`,
      });
    }
  }

  if (Object.hasOwn(schema, "type")) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const allowNull = schema.nullable === true;
    const typeMatched =
      (allowNull && value === null) || types.some((t) => matchesSingleType(value, t));
    if (!typeMatched) {
      errors.push({
        path: instancePath,
        message: `expected type ${types.join(" | ")}${allowNull ? " | null" : ""}`,
      });
      return;
    }
  }

  if (typeof value === "number") {
    if (Object.hasOwn(schema, "minimum") && value < schema.minimum) {
      errors.push({ path: instancePath, message: `value ${value} is less than ${schema.minimum}` });
    }
    if (Object.hasOwn(schema, "maximum") && value > schema.maximum) {
      errors.push({
        path: instancePath,
        message: `value ${value} is greater than ${schema.maximum}`,
      });
    }
  }

  if (typeof value === "string") {
    const cpLen = codePointLength(value);
    if (Object.hasOwn(schema, "minLength") && cpLen < schema.minLength) {
      errors.push({
        path: instancePath,
        message: `string length ${cpLen} is less than ${schema.minLength}`,
      });
    }
    if (Object.hasOwn(schema, "maxLength") && cpLen > schema.maxLength) {
      errors.push({
        path: instancePath,
        message: `string length ${cpLen} is greater than ${schema.maxLength}`,
      });
    }
  }

  if (Array.isArray(value)) {
    if (Object.hasOwn(schema, "minItems") && value.length < schema.minItems) {
      errors.push({
        path: instancePath,
        message: `array length ${value.length} is less than minItems ${schema.minItems}`,
      });
    }
    if (Object.hasOwn(schema, "maxItems") && value.length > schema.maxItems) {
      errors.push({
        path: instancePath,
        message: `array length ${value.length} is greater than maxItems ${schema.maxItems}`,
      });
    }
    if (Object.hasOwn(schema, "items")) {
      value.forEach((item, index) => {
        validateNode(
          schema.items,
          item,
          `${instancePath}[${index}]`,
          rootSchema,
          errors,
          activeRefs,
        );
      });
    }
  }

  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (Object.hasOwn(schema, "minProperties") && keys.length < schema.minProperties) {
      errors.push({
        path: instancePath,
        message: `object has ${keys.length} properties, fewer than minProperties ${schema.minProperties}`,
      });
    }
    if (Object.hasOwn(schema, "maxProperties") && keys.length > schema.maxProperties) {
      errors.push({
        path: instancePath,
        message: `object has ${keys.length} properties, more than maxProperties ${schema.maxProperties}`,
      });
    }
    if (Array.isArray(schema.required)) {
      for (const requiredKey of schema.required) {
        if (!Object.hasOwn(value, requiredKey)) {
          errors.push({
            path: instancePath,
            message: `missing required property "${requiredKey}"`,
          });
        }
      }
    }
    if (isPlainObject(schema.dependentRequired)) {
      for (const [trigger, deps] of Object.entries(schema.dependentRequired)) {
        if (!Object.hasOwn(value, trigger)) continue;
        for (const dep of deps) {
          if (!Object.hasOwn(value, dep)) {
            errors.push({
              path: instancePath,
              message: `property "${trigger}" requires property "${dep}"`,
            });
          }
        }
      }
    }
    if (isPlainObject(schema.dependentSchemas)) {
      for (const [trigger, depSchema] of Object.entries(schema.dependentSchemas)) {
        if (!Object.hasOwn(value, trigger)) continue;
        validateNode(depSchema, value, instancePath, rootSchema, errors, activeRefs);
      }
    }
    const properties = isPlainObject(schema.properties) ? schema.properties : {};
    for (const [propKey, propSchema] of Object.entries(properties)) {
      if (!Object.hasOwn(value, propKey)) continue;
      validateNode(
        propSchema,
        value[propKey],
        `${instancePath}.${propKey}`,
        rootSchema,
        errors,
        activeRefs,
      );
    }
    if (Object.hasOwn(schema, "additionalProperties")) {
      for (const key of keys) {
        if (Object.hasOwn(properties, key)) continue;
        if (schema.additionalProperties === false) {
          errors.push({
            path: `${instancePath}.${key}`,
            message: `additional property "${key}" is not allowed`,
          });
        } else if (schema.additionalProperties !== true) {
          validateNode(
            schema.additionalProperties,
            value[key],
            `${instancePath}.${key}`,
            rootSchema,
            errors,
            activeRefs,
          );
        }
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const subschema of schema.allOf) {
      validateNode(subschema, value, instancePath, rootSchema, errors, activeRefs);
    }
  }

  if (Array.isArray(schema.anyOf)) {
    const matched = schema.anyOf.some((subschema) => {
      const subErrors = [];
      validateNode(subschema, value, instancePath, rootSchema, subErrors, activeRefs);
      return subErrors.length === 0;
    });
    if (!matched) {
      errors.push({ path: instancePath, message: "value did not match any branch of anyOf" });
    }
  }

  if (Array.isArray(schema.oneOf)) {
    let matches = 0;
    for (const subschema of schema.oneOf) {
      const subErrors = [];
      validateNode(subschema, value, instancePath, rootSchema, subErrors, activeRefs);
      if (subErrors.length === 0) matches += 1;
    }
    if (matches !== 1) {
      errors.push({
        path: instancePath,
        message: `value matched ${matches} branches of oneOf (expected exactly 1)`,
      });
    }
  }

  if (Object.hasOwn(schema, "if")) {
    const condErrors = [];
    validateNode(schema.if, value, instancePath, rootSchema, condErrors, activeRefs);
    if (condErrors.length === 0) {
      if (Object.hasOwn(schema, "then")) {
        validateNode(schema.then, value, instancePath, rootSchema, errors, activeRefs);
      }
    } else if (Object.hasOwn(schema, "else")) {
      validateNode(schema.else, value, instancePath, rootSchema, errors, activeRefs);
    }
  }
};

/**
 * Validate `value` against `schema`. Throws if `schema` contains any unknown keyword.
 */
export const validateSchema = (schema, value) => {
  assertSupportedSchema(schema);
  const errors = [];
  validateNode(schema, value, "$", schema, errors, new Set());
  return { valid: errors.length === 0, errors };
};

/**
 * Validate `value` against `schema` and throw a detailed Error on mismatch.
 */
export const assertValidSchema = (schema, value, label = "value") => {
  const result = validateSchema(schema, value);
  if (!result.valid) {
    const details = result.errors.map((e) => `${e.path}: ${e.message}`).join("; ");
    throw new Error(`${label} failed JSON Schema validation: ${details}`);
  }
};
