import assert from "node:assert/strict";
import test from "node:test";

import { render, shapes } from "./std-shapes.mjs";

const lines = (...text) => shapes(text.join("\n"));

test("a function has its result, and its parameters when a type depends on them", () => {
  assert.deepEqual(
    lines(
      "struct std.Vec<T> { .. }",
      "fn std.text.lines(s: str) -> Vec<str>",
      "fn std.Vec.pop<T>(mut v: Vec<T>) -> Option<T>",
      "fn std.Vec.map<T, U: Clone, E>(v: Vec<T>, f: (T) -> U fails { E }) -> Vec<U> fails { E }",
      'fn std.text.join(xs: [str], sep: str = ",") -> str from { xs }',
      "fn std.text.clear(mut s: str)",
      "fn std.path.read(p: str) -> str needs { Fs } fails { Bad }",
      "fn std.path.write(p: str) -> str fails { Bad, Worse }",
      "struct std.path.Bad { at: Missing }",
    ),
    [
      "Vec.map Vec<'1>^'2|(Vec<'0>,&('0))",
      "Vec.pop Option<'0>|(Vec<'0>)",
      "std.path.read str^std.path.Bad",
      "std.path.write str^",
      "std.text.join str",
      "std.text.lines Vec<str>",
    ],
  );
});

test("a struct has its fields and an enum its variants, with full names", () => {
  assert.deepEqual(
    lines(
      "struct std.url.Param { key: str, value: Url = Url { a: 1, b: 2 }, last: u64 }",
      "struct std.url.Url { host: str, .. }",
      "enum std.url.Part { None, Host(Param), Port { at: u64 }, Both { a: str, b: Missing } }",
    ),
    [
      "std.url.Param key:str|value:std.url.Url|last:u64|",
      "std.url.Part None=|Host=|Host.0:std.url.Param|Port=|Port.at:u64|Port.0:u64|Both=|Both.a:str|",
      "std.url.Url host:str|",
    ],
  );
});

test("a definition that is not clear is absent", () => {
  assert.deepEqual(
    lines(
      "fn std.path.sep() -> str",
      "fn std.path.sep() -> u8",
      "fn std.path.join(a: str",
      "fn std.path.odd(a: !) -> str",
      "fn std.other.name() -> str",
      "fn std.path.missing() -> Unknown",
    ),
    [],
  );
});

test("the file has each line as a string", () => {
  const file = render(["std.path.quote std.path.Quote"], "1.2.3");
  assert.match(file, /of Blood 1\.2\.3 says/);
  assert.match(file, /LINES: \[str; 1\] = \[\n {4}"std\.path\.quote std\.path\.Quote"\n\]\n$/);
});
