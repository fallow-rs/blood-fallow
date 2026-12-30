// Writes the table in src/standard.blood from the signatures of `std` in a Blood toolchain. `src/receiver.blood`
// describes the format of a shape.
//
// Usage: node scripts/std-shapes.mjs <toolchain>/share/skill/std.sig <version> > src/standard.blood

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runCliMain } from "./cli-main.mjs";

/** Names of the prelude. The table has them without `std.`. */
const PRELUDE = new Set(
  (
    "Vec Map Set Option Result Box Ordering Atomic Mutex Shared NotFound str bool buf " +
    "u8 u16 u32 u64 u128 i8 i16 i32 i64 i128 f32 f64"
  ).split(" "),
);

/** The parts of `std` that most projects use. A name that is not in the table has an unknown type. */
const KEPT = [
  "Vec slice text Map Set Option Result Box bytes num mem path json time sync VecDeque OrderedMap",
  "BTreeMap BTreeSet OrderedSet BinaryHeap NonEmptyVec SecureMap io url test hash ord iter rand",
  "tasks fs_ops regex",
  "sys.Fs sys.Env sys.Process sys.Stdio sys.Time sys.Clock sys.Net sys.command sys.spawn_io",
  "sys.write_text sys.DirEntry sys.Output sys.Stat sys.Command sys.Status sys.IoError sys.Interest",
  "sys.Host sys.ShBuilder os.args os.env os.target os.arch os.Target",
]
  .join(" ")
  .split(" ");

const isKept = (path) =>
  KEPT.some((part) => path === `std.${part}` || path.startsWith(`std.${part}.`));

const MODES = new Set(["view", "mut", "move", "linear"]);
const TOKEN = /->|=>|\|\||[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|\d+|"[^"]*"|\S/g;

/** Stops the reader at a form that it does not know. */
class Unclear extends Error {}

const plain = (line) => line.replace(/^((linear|shareable|extern|unsafe) )+/, "");

/** `Vec.pop` for `std.Vec.pop`, and `std.text.split` as it is. */
const tableName = (path) => {
  const parts = path.split(".").slice(1);
  return parts.length <= 2 && PRELUDE.has(parts[0]) ? parts.join(".") : path;
};

/** Reads the tokens after the name of one definition. */
class Reader {
  constructor(text, namespace, types) {
    this.tokens = text.match(TOKEN) ?? [];
    this.at = 0;
    this.namespace = namespace;
    this.types = types;
    this.generics = new Map();
    if (this.peek() === "<") this.readGenerics();
  }

  peek() {
    return this.tokens[this.at];
  }

  next() {
    if (this.at >= this.tokens.length) throw new Unclear("end of line");
    return this.tokens[this.at++];
  }

  take(token) {
    if (this.peek() !== token) return false;
    this.at += 1;
    return true;
  }

  expect(token) {
    if (!this.take(token)) throw new Unclear(`no ${token} at ${this.peek()}`);
  }

  readGenerics() {
    let depth = 0;
    let last = "";
    do {
      const token = this.next();
      if (token === "<") depth += 1;
      else if (token === ">") depth -= 1;
      else if (depth === 1 && (last === "<" || last === ",")) {
        this.generics.set(token, this.generics.size);
      }
      last = token;
    } while (depth > 0);
  }

  /** The full name of a type, `'0` for the first type parameter, or `?`. */
  name(word) {
    if (this.generics.has(word)) return `'${this.generics.get(word)}`;
    const short = (path) => (PRELUDE.has(path.slice(4)) ? path.slice(4) : path);
    if (word.startsWith("std.") && this.types.has(word)) return short(word);
    let space = this.namespace;
    while (space) {
      if (this.types.has(`${space}.${word}`)) return short(`${space}.${word}`);
      space = space.slice(0, Math.max(space.lastIndexOf("."), 0));
    }
    return PRELUDE.has(word) ? word : "?";
  }

  /** The types up to the token `end`. */
  list(end) {
    const out = [];
    while (!this.take(end)) {
      out.push(this.type());
      if (!this.take(",") && this.peek() !== end) throw new Unclear("list");
    }
    return out.join(",");
  }

  skipTo(...ends) {
    while (!ends.includes(this.peek())) this.next();
  }

  /** Skips the result of a function type. */
  skipResult() {
    this.type();
    while (this.peek() === "from" || this.peek() === "fails") {
      this.next();
      if (this.next() === "{") {
        this.skipTo("}");
        this.next();
      }
    }
  }

  type() {
    while (MODES.has(this.peek())) this.at += 1;
    const token = this.next();
    let text = "";
    if (token === "fn") return this.type();
    if (token === "(") {
      const parts = this.list(")");
      if (!this.take("->")) return `(${parts})`;
      this.skipResult();
      return `&(${parts})`;
    }
    if (token === "|" || token === "||") {
      const parts = token === "|" ? this.list("|") : "";
      if (this.take("->")) this.skipResult();
      return `&(${parts})`;
    }
    if (token === "[") {
      const item = this.type();
      const fixed = this.peek() === ";";
      this.skipTo("]");
      this.next();
      text = fixed ? `[${item};?]` : `[${item}]`;
    } else if (/^[A-Za-z_]/.test(token)) {
      text = this.name(token);
      if (this.take("<")) {
        const parts = this.list(">");
        text = /['?]/.test(text) ? "?" : `${text}<${parts}>`;
      }
    } else throw new Unclear(token);
    if (!this.take("->")) return text;
    this.skipResult();
    return `&(${text})`;
  }

  /** Skips a default value such as `= Map.new<str, u64>()`. */
  skipDefault(end) {
    if (!this.take("=")) return;
    let depth = 0;
    while (depth > 0 || (this.peek() !== "," && this.peek() !== end)) {
      const token = this.next();
      if ("([{<".includes(token)) depth += 1;
      if (")]}>".includes(token)) depth -= 1;
    }
  }

  parameters() {
    this.expect("(");
    const out = [];
    while (!this.take(")")) {
      while (MODES.has(this.peek())) this.at += 1;
      this.next();
      this.expect(":");
      out.push(this.type());
      this.skipDefault(")");
      if (!this.take(",") && this.peek() !== ")") throw new Unclear("parameter");
    }
    return out;
  }

  /** `^` when the function can fail, with the type of the error when it has only one. */
  failure() {
    this.at = this.tokens.indexOf("fails", this.at);
    if (this.at < 0) return "";
    this.next();
    if (!this.take("{")) return "^";
    const errors = this.list("}");
    return errors.includes(",") || errors === "?" ? "^" : `^${errors}`;
  }

  /** The members `name: type` up to the closing brace. A `..` stands for hidden ones. */
  fields() {
    const out = [];
    while (!this.take("}")) {
      const name = this.next();
      if (name === "." || name === ",") continue;
      this.expect(":");
      out.push([name, this.type()]);
      this.skipDefault("}");
    }
    return out;
  }
}

const members = (prefix, fields) =>
  fields
    .filter(([, type]) => type !== "?")
    .map(([name, type]) => `${prefix}${name}:${type}|`)
    .join("");

const functionShape = (reader) => {
  const params = reader.parameters();
  let result = reader.take("->") ? reader.type() : "()";
  result += reader.failure();
  const closure = params.some((type) => type.startsWith("&(") && type !== "&()");
  if (result.includes("'") || closure) return `${result}|(${params.join(",")})`;
  return ["()", "?", "?^"].includes(result) ? "" : result;
};

const structShape = (reader) => {
  reader.expect("{");
  return members("", reader.fields());
};

const enumShape = (reader) => {
  reader.expect("{");
  let out = "";
  while (!reader.take("}")) {
    const name = reader.next();
    if (!/^[A-Z]/.test(name)) continue;
    out += `${name}=|`;
    if (reader.take("(")) {
      const parts = [];
      while (!reader.take(")")) {
        parts.push([parts.length, reader.type()]);
        reader.take(",");
      }
      out += members(`${name}.`, parts);
    } else if (reader.take("{")) {
      const fields = reader.fields();
      out += members(`${name}.`, fields);
      // `.Paid(at)` also matches the only field of `Paid { at: u64 }`.
      if (fields.length === 1) out += members(`${name}.`, [[0, fields[0][1]]]);
    }
    reader.skipDefault("}");
  }
  return out;
};

const SHAPES = { fn: functionShape, struct: structShape, enum: enumShape };

/** The sorted lines `name shape` for the text of `std.sig`. */
export const shapes = (text) => {
  const lines = text.split("\n").map(plain);
  const types = new Set(
    lines.flatMap((line) => line.match(/^(?:struct|enum|type|service|trait) ([\w.]+)/)?.[1] ?? []),
  );
  const found = new Map();
  for (const line of lines) {
    const [, kind, path, rest] = line.match(/^(fn|struct|enum) ([\w.]+)(.*)$/) ?? [];
    if (!kind || !isKept(path)) continue;
    let shape = "";
    try {
      shape = SHAPES[kind](new Reader(rest, path.slice(0, path.lastIndexOf(".")), types));
    } catch (error) {
      if (!(error instanceof Unclear)) throw error;
    }
    if (!shape) continue;
    const name = tableName(path);
    // Two definitions with one name, such as those for two systems, must say the same.
    found.set(name, found.has(name) && found.get(name) !== shape ? "" : shape);
  }
  return [...found]
    .filter(([, shape]) => shape)
    .map(([name, shape]) => `${name} ${shape}`)
    .toSorted((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
};

export const render = (
  lines,
  version,
) => `/// What \`std\` of Blood ${version} says about types, for a project without the source of \`std\`. Each line has a name and its
/// shape, as \`fallow.receiver\` writes it. \`scripts/std-shapes.mjs\` writes this file. A name that is missing here has no
/// known type.
namespace fallow.standard

/// The shape of the type or the function of \`std\`, or \`""\`. The name has no \`std.\` when a name of the prelude starts it.
pub fn shape(name: str) -> str {
    let (lo, hi) = (0u64, LINES.len())
    while lo < hi {
        let mid = (lo + hi) / 2
        let line = LINES[mid]
        let order = compare(line, name)
        if order == 0 { return line[name.len() + 1..line.len()].clone() }
        if order < 0 { lo = mid + 1 } else { hi = mid }
    }
    ""
}

/// Compares the name at the start of the line with \`name\`.
priv fn compare(line: str, name: str) -> i64 {
    for i in 0..name.len() {
        if i == line.len() { return -1 }
        if line.byte(i) != name.byte(i) { return if line.byte(i) < name.byte(i) { -1 } else { 1 } }
    }
    if name.len() < line.len() && line.byte(name.len()) == ' ' { 0 } else { 1 }
}

/// In the order of the bytes.
priv const LINES: [str; ${lines.length}] = [
${lines.map((line) => `    ${JSON.stringify(line)}`).join("\n")}
]
`;

const main = () => {
  const [file, version] = process.argv.slice(2);
  if (!file || !version) {
    console.error("usage: node scripts/std-shapes.mjs <std.sig> <version>");
    return 2;
  }
  process.stdout.write(render(shapes(readFileSync(file, "utf8")), version));
  return 0;
};

const invokedPath =
  process.argv[1] === undefined ? null : pathToFileURL(resolve(process.argv[1])).href;
if (invokedPath === import.meta.url) {
  runCliMain(main);
}
