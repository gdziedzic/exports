import { describe, it, expect } from 'vitest';
import {
  parseYAML, toYAML, parseXML, toXML, parseTOML, toTOML, convert, detectFormat, queryPath, FormatError,
} from '../../core/formats.js';

const sample = {
  name: 'DevChef',
  version: 11,
  ratio: 1.5,
  enabled: true,
  nothing: null,
  tags: ['a', 'b c', '123', 'true'],
  nested: { list: [{ id: 1, label: 'x: y' }, { id: 2, label: '#hash' }], empty: {}, none: [] },
  text: 'line1\nline2\n',
};

describe('YAML', () => {
  it('parses block maps, sequences, comments and scalars', () => {
    const y = `
# comment
name: App   # trailing
port: 8080
pi: 3.14
on: yes
debug: false
empty:
list:
  - one
  - "two: 2"
  - 'it''s'
people:
  - name: Ann
    age: 30
  - name: Bob
    tags: [x, y]
inline: {a: 1, b: [1, 2]}
`;
    expect(parseYAML(y)).toEqual({
      name: 'App', port: 8080, pi: 3.14, on: 'yes', debug: false, empty: null,
      list: ['one', 'two: 2', "it's"],
      people: [{ name: 'Ann', age: 30 }, { name: 'Bob', tags: ['x', 'y'] }],
      inline: { a: 1, b: [1, 2] },
    });
  });

  it('parses block scalars and same-indent sequences', () => {
    const y = 'script: |\n  echo a\n  echo b\nfolded: >\n  one\n  two\nitems:\n- 1\n- 2\n';
    expect(parseYAML(y)).toEqual({ script: 'echo a\necho b\n', folded: 'one two\n', items: [1, 2] });
  });

  it('parses nested sequences and top-level lists', () => {
    expect(parseYAML('- - 1\n  - 2\n- - 3\n')).toEqual([[1, 2], [3]]);
    expect(parseYAML('- a\n- b: 1\n  c: 2\n')).toEqual(['a', { b: 1, c: 2 }]);
  });

  it('rejects unsupported syntax clearly', () => {
    expect(() => parseYAML('a: &x 1\nb: *x')).toThrow(FormatError);
    expect(() => parseYAML('a: 1\n---\nb: 2\n')).toThrow(/Multiple/);
    expect(() => parseYAML('a: "open')).toThrow(/Unterminated/);
  });

  it('round-trips a complex value', () => {
    expect(parseYAML(toYAML(sample))).toEqual(sample);
  });

  it('quotes ambiguous strings when writing', () => {
    const out = toYAML({ a: '123', b: 'true', c: 'null', d: '', e: 'x: y', f: ' lead' });
    expect(parseYAML(out)).toEqual({ a: '123', b: 'true', c: 'null', d: '', e: 'x: y', f: ' lead' });
  });
});

describe('XML', () => {
  const xml = `<?xml version="1.0"?>
<!-- c -->
<order id="7" status='open'>
  <item sku="A">Pen &amp; Ink</item>
  <item sku="B"/>
  <note><![CDATA[a < b]]></note>
  <empty/>
</order>`;
  it('maps attributes, repeats and text', () => {
    expect(parseXML(xml)).toEqual({
      order: {
        '@id': '7', '@status': 'open',
        item: [{ '@sku': 'A', '#text': 'Pen & Ink' }, { '@sku': 'B' }],
        note: 'a < b', empty: null,
      },
    });
  });
  it('writes XML that parses back', () => {
    const value = parseXML(xml);
    expect(parseXML(toXML(value))).toEqual(value);
  });
  it('wraps multi-key objects and arrays in a root', () => {
    expect(toXML({ a: 1, b: [2, 3] }, { declaration: false })).toBe('<root>\n  <a>1</a>\n  <b>2</b>\n  <b>3</b>\n</root>\n');
    expect(toXML([1, 2], { declaration: false })).toContain('<item>1</item>');
  });
  it('escapes and sanitises names', () => {
    const out = toXML({ 'a b': '<&>', '1x': { '@q': '"' } }, { declaration: false });
    expect(out).toContain('&lt;&amp;&gt;');
    expect(out).toContain('<_1x q="&quot;"/>');
  });
  it('reports errors with a line', () => {
    expect(() => parseXML('<a><b></a>')).toThrow(/Mismatched/);
    expect(() => parseXML('<a>')).toThrow(/Missing closing/);
    expect(() => parseXML('text')).toThrow(FormatError);
  });
});

describe('TOML', () => {
  const toml = `
title = "T" # c
count = 1_000
pi = 3.14
on = true
when = 1979-05-27T07:32:00Z
list = [1, 2,
  3]
multi = """
a
b"""
lit = 'C:\\path'
dotted.key = 1

[server]
host = "h"
ports = [80, 443]
inline = { a = 1, b = "x" }

[server.tls]
enabled = true

[[products]]
name = "A"

[[products]]
name = "B"
tags = ["x"]
`;
  it('parses tables, arrays of tables and inline values', () => {
    expect(parseTOML(toml)).toEqual({
      title: 'T', count: 1000, pi: 3.14, on: true, when: '1979-05-27T07:32:00Z', list: [1, 2, 3],
      multi: 'a\nb', lit: 'C:\\path', dotted: { key: 1 },
      server: { host: 'h', ports: [80, 443], inline: { a: 1, b: 'x' }, tls: { enabled: true } },
      products: [{ name: 'A' }, { name: 'B', tags: ['x'] }],
    });
  });
  it('round-trips and refuses null', () => {
    const v = { a: 1, s: 'x"y', arr: [1, 2], t: { u: { v: 2 } }, items: [{ n: 1 }, { n: 2 }] };
    expect(parseTOML(toTOML(v))).toEqual(v);
    expect(() => toTOML({ a: null })).toThrow(/no null/);
    expect(() => toTOML([1])).toThrow(/object/);
  });
  it('reports bad input with a line number', () => {
    expect(() => parseTOML('a = 1\na = 2')).toThrow(/Duplicate key "a" \(line 2\)/);
    expect(() => parseTOML('what')).toThrow(/line 1/);
  });
});

describe('convert and detect', () => {
  it('detects formats', () => {
    expect(detectFormat('{"a":1}')).toBe('json');
    expect(detectFormat('<a/>')).toBe('xml');
    expect(detectFormat('[s]\na = 1')).toBe('toml');
    expect(detectFormat('a: 1\nb:\n  - x')).toBe('yaml');
    expect(detectFormat('- a\n- b')).toBe('yaml');
  });
  it('converts across all pairs losslessly for plain data', () => {
    const data = { cfg: { name: 'x', n: 3, ok: true, list: ['a', 'b'] } };
    const json = JSON.stringify(data);
    const yaml = convert(json, 'json', 'yaml').text;
    expect(convert(yaml, 'auto', 'json').value).toEqual(data);
    const toml = convert(json, 'json', 'toml').text;
    expect(convert(toml, 'auto', 'json').value).toEqual(data);
    const xml = convert(json, 'json', 'xml').text;
    expect(convert(xml, 'auto', 'json').value.cfg.name).toBe('x');
  });
});

describe('queryPath', () => {
  const data = {
    store: {
      book: [
        { title: 'A', price: 8, tags: ['x'], isbn: '1' },
        { title: 'B', price: 12, tags: [] },
        { title: 'C', price: 22, tags: ['y', 'z'], isbn: '3' },
      ],
      bicycle: { color: 'red', price: 19 },
    },
  };
  it('supports dotted, indexed, wildcard and recursive paths', () => {
    expect(queryPath(data, '$.store.bicycle.color')).toEqual(['red']);
    expect(queryPath(data, 'store.book[0].title')).toEqual(['A']);
    expect(queryPath(data, '$.store.book[-1].title')).toEqual(['C']);
    expect(queryPath(data, '$.store.book[*].title')).toEqual(['A', 'B', 'C']);
    expect(queryPath(data, '$..price')).toEqual([8, 12, 22, 19]);
    expect(queryPath(data, "$.store['bicycle']['color']")).toEqual(['red']);
    expect(queryPath(data, '$.store.book[0,2].title')).toEqual(['A', 'C']);
    expect(queryPath(data, '$.store.book[0:2].title')).toEqual(['A', 'B']);
    expect(queryPath(data, '$..book[1].title')).toEqual(['B']);
    expect(queryPath(data, '$')).toEqual([data]);
  });
  it('supports filters without eval', () => {
    expect(queryPath(data, '$.store.book[?(@.price > 10)].title')).toEqual(['B', 'C']);
    expect(queryPath(data, '$.store.book[?(@.price < 20 && @.isbn)].title')).toEqual(['A']);
    expect(queryPath(data, '$.store.book[?(@.title == "B" || @.price == 22)].title')).toEqual(['B', 'C']);
    expect(queryPath(data, '$.store.book[?(@.title =~ /^[AC]$/)].title')).toEqual(['A', 'C']);
    expect(queryPath(data, '$.store.book[?(!@.isbn)].title')).toEqual(['B']);
    expect(queryPath(data, '$.store.book[?(@.tags[0] == "y")].title')).toEqual(['C']);
    expect(() => queryPath(data, '$.store.book[?(process.exit())]')).toThrow(FormatError);
  });
  it('returns nothing for missing paths and errors on bad syntax', () => {
    expect(queryPath(data, '$.nope.deeper')).toEqual([]);
    expect(() => queryPath(data, '$.store[')).toThrow(FormatError);
  });
});
