import { describe, it, expect } from 'vitest';
import { parseTable, exportTable, parseDelimited, toObjects, inferValue } from '../../core/table-parse.js';

describe('parseDelimited', () => {
  it('handles quotes, embedded delimiters, newlines and escaped quotes', () => {
    expect(parseDelimited('a,"b,1","c ""q""\nx"\n1,2,3', ',')).toEqual([['a', 'b,1', 'c "q"\nx'], ['1', '2', '3']]);
  });
  it('skips blank lines but keeps quoted empties', () => {
    expect(parseDelimited('a,b\n\n1,2\n', ',')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('parseTable', () => {
  it('detects CSV, TSV and semicolon data with header', () => {
    expect(parseTable('id,name\n1,Ann\n2,Bob')).toMatchObject({ kind: 'delimited', delimiter: ',', header: ['id', 'name'], rows: [['1', 'Ann'], ['2', 'Bob']] });
    expect(parseTable('id\tname\n1\tAnn').delimiter).toBe('\t');
    expect(parseTable('id;name\n1;Ann\n2;Bob').delimiter).toBe(';');
  });
  it('parses Markdown and ASCII-art grids', () => {
    const md = '| id | name |\n|----|:----:|\n| 1 | Ann |\n| 2 | B\\|ob |';
    expect(parseTable(md)).toMatchObject({ kind: 'pipe', header: ['id', 'name'], rows: [['1', 'Ann'], ['2', 'B|ob']] });
    const ascii = '+----+------+\n| id | name |\n+----+------+\n|  1 | Ann  |\n+----+------+';
    expect(parseTable(ascii)).toMatchObject({ kind: 'pipe', header: ['id', 'name'], rows: [['1', 'Ann']] });
  });
  it('parses SSMS results-to-text with a dashed ruler and footer', () => {
    const ssms = 'Id          Name                 Created\n----------- -------------------- -----------------------\n1           Ann Marie            2024-01-01 10:00:00.000\n2           NULL                 2024-02-02 11:30:00.000\n\n(2 rows affected)\n';
    const t = parseTable(ssms);
    expect(t.kind).toBe('ruler');
    expect(t.header).toEqual(['Id', 'Name', 'Created']);
    expect(t.rows).toEqual([['1', 'Ann Marie', '2024-01-01 10:00:00.000'], ['2', 'NULL', '2024-02-02 11:30:00.000']]);
    expect(t.notes[0]).toMatch(/rows affected/);
  });
  it('parses psql output', () => {
    const psql = ' id | name\n----+------\n  1 | Ann\n  2 | Bob\n(2 rows)';
    expect(parseTable(psql)).toMatchObject({ header: ['id', 'name'], rows: [['1', 'Ann'], ['2', 'Bob']] });
  });
  it('parses space-aligned console output', () => {
    const docker = 'CONTAINER ID   IMAGE          STATUS\nabc123         nginx:latest   Up 2 hours\ndef456         redis          Exited (0)';
    const t = parseTable(docker);
    expect(t.kind).toBe('spaces');
    expect(t.header).toEqual(['CONTAINER ID', 'IMAGE', 'STATUS']);
    expect(t.rows[1]).toEqual(['def456', 'redis', 'Exited (0)']);
  });
  it('falls back to inferred fixed-width columns', () => {
    const fixed = 'NAME  AGE CITY\nAnn   30  Oslo\nBobby 4   Rome';
    const t = parseTable(fixed);
    expect(t.header).toEqual(['NAME', 'AGE', 'CITY']);
    expect(t.rows).toEqual([['Ann', '30', 'Oslo'], ['Bobby', '4', 'Rome']]);
  });
  it('honours header and kind overrides', () => {
    expect(parseTable('1,2\n3,4').header).toBeNull();
    expect(parseTable('1,2\n3,4', { header: true }).header).toEqual(['1', '2']);
    expect(parseTable('a|b\n1|2', { kind: 'delimited', delimiter: '|' }).rows).toEqual([['1', '2']]);
  });
  it('treats unstructured text as a single column and empty input as empty', () => {
    expect(parseTable('hello\nworld').kind).toBe('single');
    expect(parseTable('   \n').rows).toEqual([]);
  });
  it('pads ragged rows', () => {
    expect(parseTable('a,b,c\n1,2,3\n4,5').rows[1]).toEqual(['4', '5', '']);
  });
});

describe('exportTable', () => {
  const table = parseTable('id,name,note\n1,Ann,"say ""hi"""\n2,NULL,');
  it('infers JSON types', () => {
    expect(JSON.parse(exportTable(table, 'json'))).toEqual([
      { id: 1, name: 'Ann', note: 'say "hi"' }, { id: 2, name: null, note: '' },
    ]);
    expect(JSON.parse(exportTable(table, 'json', { infer: false }))[1].name).toBe('NULL');
  });
  it('writes CSV/TSV with quoting', () => {
    expect(exportTable(table, 'csv')).toBe('id,name,note\n1,Ann,"say ""hi"""\n2,NULL,\n');
    expect(exportTable(table, 'tsv').split('\n')[0]).toBe('id\tname\tnote');
  });
  it('writes SQL Server INSERTs with escaping and NULLs', () => {
    const t = parseTable("id,name\n1,O'Brien\n2,NULL\n3,Zoë");
    expect(exportTable(t, 'sql', { tableName: 'dbo.People' })).toBe(
      "INSERT INTO [dbo].[People] ([id], [name])\nVALUES\n    (1, 'O''Brien'),\n    (2, NULL),\n    (3, N'Zoë');\n",
    );
  });
  it('batches large inserts', () => {
    const rows = ['n', ...Array.from({ length: 5 }, (_, i) => i)].join('\n');
    const out = exportTable(parseTable(rows, { header: true }), 'sql', { batch: 2 });
    expect(out.match(/INSERT INTO/g)).toHaveLength(3);
  });
  it('writes Markdown and HTML', () => {
    expect(exportTable(parseTable('a,b\n1,x|y'), 'markdown')).toBe('| a   | b    |\n| --- | ---- |\n| 1   | x\\|y |\n');
    expect(exportTable(parseTable('a\n<b>'), 'html')).toContain('<td>&lt;b&gt;</td>');
  });
  it('dedupes column names and names headerless columns', () => {
    expect(Object.keys(toObjects(parseTable('a,a\n1,2'))[0])).toEqual(['a', 'a_2']);
    expect(Object.keys(toObjects(parseTable('1,2\n3,4'))[0])).toEqual(['column1', 'column2']);
  });
  it('inferValue keeps leading zeros and big numbers as text', () => {
    expect(inferValue('007')).toBe('007');
    expect(inferValue('12345678901234567890')).toBe('12345678901234567890');
    expect(inferValue('-1.50')).toBe(-1.5);
  });
});
