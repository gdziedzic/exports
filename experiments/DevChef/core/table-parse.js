/**
 * Turn pasted "table-looking" text into rows and columns, then export it.
 * Handles: CSV/TSV/semicolon/pipe, Markdown and ASCII-art grids, psql output,
 * SSMS "results to text" (dashed header line), fixed-width and space-aligned
 * console output (docker ps, kubectl, ls -l style). Pure functions, no DOM.
 */

const SEPARATOR_LINE = /^[\s|+:=-]*$/;

/** Quote-aware delimited parser (RFC 4180 flavoured; tolerates stray quotes). */
export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => { row.push(cell); cell = ''; wasQuoted = false; };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === '' && !wasQuoted)) rows.push(row);
    row = [];
  };
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') { quoted = true; wasQuoted = true; }
    else if (c === delimiter) endCell();
    else if (c === '\n') endRow();
    else cell += c;
  }
  if (cell !== '' || row.length) endRow();
  return rows;
}

function consistentColumns(rows, min = 2, ratio = 0.6) {
  if (rows.length < 1) return false;
  const counts = new Map();
  for (const r of rows) counts.set(r.length, (counts.get(r.length) || 0) + 1);
  const [width, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return width >= min && n / rows.length >= ratio;
}

const pad = rows => {
  const w = Math.max(0, ...rows.map(r => r.length));
  return rows.map(r => (r.length < w ? [...r, ...Array(w - r.length).fill('')] : r));
};

function splitPipeLine(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
}

/** Column boundaries from a dashed ruler line like "---- ----- ---". */
function rulerRanges(ruler) {
  const ranges = [];
  for (const m of ruler.matchAll(/-+/g)) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}

function sliceByRanges(line, ranges) {
  return ranges.map(([start], idx) => {
    const end = idx + 1 < ranges.length ? ranges[idx + 1][0] : undefined;
    return line.slice(start, end).trim();
  });
}

/** Infer fixed columns from blank vertical gutters shared by every line. */
function inferFixedWidth(lines) {
  const width = Math.max(...lines.map(l => l.length));
  const blankAt = Array.from({ length: width }, (_, x) => lines.every(l => l[x] === undefined || l[x] === ' '));
  const starts = [];
  for (let x = 0; x < width; x++) if (!blankAt[x] && (x === 0 || blankAt[x - 1])) starts.push(x);
  if (starts.length < 2) return null;
  return starts.map(x => [x, x]);
}

const KIND_LABELS = {
  delimited: 'Delimited text', pipe: 'Pipe / Markdown / ASCII table', ruler: 'Dashed-header results (SSMS, psql)',
  spaces: 'Space-aligned columns', fixed: 'Fixed-width columns', single: 'Single column',
};

/**
 * @param {string} text
 * @param {{kind?: string, delimiter?: string, header?: boolean|'auto'}} [opts]
 * @returns {{rows: string[][], header: string[]|null, kind: string, label: string, delimiter?: string, notes: string[]}}
 */
export function parseTable(text, opts = {}) {
  const notes = [];
  const source = String(text).replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  let lines = source.split('\n');
  while (lines.length && lines[0].trim() === '') lines.shift();
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (!lines.length) return { rows: [], header: null, kind: 'single', label: KIND_LABELS.single, notes };

  // drop result footers such as "(3 rows affected)" / "(3 rows)" / "3 rows in set"
  const footer = /^\(?\d+\s+rows?\b.*\)?$|^Time:|^Completion time:/i;
  while (lines.length > 1 && footer.test(lines[lines.length - 1].trim())) { notes.push(`Ignored footer "${lines.pop().trim()}"`); }
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();

  let kind = opts.kind && opts.kind !== 'auto' ? opts.kind : null;
  let rows = null;
  let delimiter;
  let headerFromRuler = false;

  const tryRuler = () => {
    const idx = lines.findIndex((l, k) => k > 0 && /^\s*-{2,}(\s+-{2,})+\s*$/.test(l) && !/[|+]/.test(l));
    if (idx !== 1 && idx !== 2) return null;
    const ruler = lines[idx];
    const ranges = rulerRanges(ruler);
    const header = lines[idx - 1];
    const body = lines.slice(idx + 1).filter(l => l.trim() !== '');
    headerFromRuler = true;
    return [sliceByRanges(header, ranges), ...body.map(l => sliceByRanges(l, ranges))];
  };
  const tryPipe = () => {
    const content = lines.filter(l => l.trim() !== '' && !SEPARATOR_LINE.test(l));
    const piped = content.filter(l => l.includes('|'));
    if (!piped.length || piped.length < Math.ceil(content.length * 0.8)) return null;
    const data = content.map(splitPipeLine);
    return consistentColumns(data, 2, 0.8) ? data : null;
  };
  const tryDelimited = () => {
    const candidates = opts.delimiter ? [opts.delimiter === '\\t' ? '\t' : opts.delimiter] : ['\t', ',', ';', '|'];
    let best = null;
    for (const d of candidates) {
      const parsed = parseDelimited(lines.join('\n'), d);
      if (!consistentColumns(parsed)) continue;
      const score = parsed[0].length * (d === '\t' ? 1.5 : 1);
      if (!best || score > best.score) best = { rows: parsed, d, score };
    }
    if (best) delimiter = best.d;
    return best?.rows || null;
  };
  const trySpaces = () => {
    const nonEmpty = lines.filter(l => l.trim() !== '');
    const split = nonEmpty.map(l => l.trim().split(/ {2,}|\t/));
    return consistentColumns(split, 2, 0.9) ? split : null;
  };
  const tryFixed = () => {
    const nonEmpty = lines.filter(l => l.trim() !== '');
    const ranges = inferFixedWidth(nonEmpty);
    if (!ranges) return null;
    const data = nonEmpty.map(l => sliceByRanges(l, ranges));
    return data;
  };

  const order = kind
    ? [kind]
    : ['ruler', 'pipe', 'delimited', 'spaces', 'fixed'];
  for (const k of order) {
    const result = { ruler: tryRuler, pipe: tryPipe, delimited: tryDelimited, spaces: trySpaces, fixed: tryFixed }[k]?.();
    if (result && result.length) { rows = result; kind = k; break; }
  }
  if (!rows) {
    rows = lines.filter(l => l.trim() !== '').map(l => [l.trim()]);
    kind = 'single';
  }

  rows = pad(rows.map(r => r.map(c => c.trim())));
  if (opts.kind === 'delimited' && opts.delimiter) delimiter = opts.delimiter === '\\t' ? '\t' : opts.delimiter;

  // header decision
  let useHeader;
  if (opts.header === true || opts.header === false) useHeader = opts.header;
  else useHeader = headerFromRuler || looksLikeHeader(rows);
  let header = null;
  if (useHeader && rows.length) {
    header = rows[0].map((h, i) => (h === '' ? `column${i + 1}` : h));
    rows = rows.slice(1);
  }
  return { rows, header, kind, label: KIND_LABELS[kind], delimiter, notes };
}

function looksLikeHeader(rows) {
  if (rows.length < 2) return false;
  const first = rows[0];
  if (first.some(c => c === '')) return false;
  const numeric = c => c !== '' && !Number.isNaN(Number(c.replace(/,/g, '')));
  const firstNumeric = first.filter(numeric).length;
  const restNumeric = rows.slice(1).flat().filter(numeric).length / Math.max(1, rows.slice(1).flat().length);
  if (firstNumeric === 0) return true;
  return firstNumeric / first.length < 0.3 && restNumeric > 0.3;
}

// ------------------------------------------------------------- exporting ---

export function inferValue(cell) {
  const c = cell.trim();
  if (/^(null|NULL|\\N)$/.test(c)) return null;
  if (/^(true|false)$/i.test(c)) return c.toLowerCase() === 'true';
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(c)) return Number(c);
  return cell;
}

const columnNames = (table, count) => {
  const base = table.header || Array.from({ length: count }, (_, i) => `column${i + 1}`);
  const seen = new Map();
  return base.map(name => {
    const n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    return n === 1 ? name : `${name}_${n}`;
  });
};

export function toObjects(table, { infer = true } = {}) {
  const names = columnNames(table, table.rows[0]?.length || 0);
  return table.rows.map(r => Object.fromEntries(names.map((n, i) => [n, infer ? inferValue(r[i] ?? '') : (r[i] ?? '')])));
}

const csvCell = (v, delimiter) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /["\n\r]/.test(s) || s.includes(delimiter) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const sqlIdent = name => `[${String(name).replace(/\]/g, ']]')}]`;
const sqlLiteral = v => {
  if (v === null) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  const s = String(v).replace(/'/g, "''");
  return /[^\x00-\x7F]/.test(s) ? `N'${s}'` : `'${s}'`;
};

/**
 * @param {ReturnType<typeof parseTable>} table
 * @param {'csv'|'tsv'|'json'|'markdown'|'sql'|'html'} format
 */
export function exportTable(table, format, { infer = true, tableName = 'ImportedData', batch = 500 } = {}) {
  const width = table.header?.length || table.rows[0]?.length || 0;
  const names = columnNames(table, width);
  if (!table.rows.length && format !== 'json') return '';
  switch (format) {
    case 'csv':
    case 'tsv': {
      const d = format === 'csv' ? ',' : '\t';
      const all = [names, ...table.rows];
      return `${all.map(r => r.map(c => csvCell(c, d)).join(d)).join('\n')}\n`;
    }
    case 'json':
      return `${JSON.stringify(toObjects(table, { infer }), null, 2)}\n`;
    case 'markdown': {
      const esc = c => String(c).replace(/\|/g, '\\|').replace(/\n/g, ' ');
      const widths = names.map((n, i) => Math.max(3, esc(n).length, ...table.rows.map(r => esc(r[i] ?? '').length)));
      const line = cells => `| ${cells.map((c, i) => esc(c).padEnd(widths[i])).join(' | ')} |`;
      return `${[line(names), `| ${widths.map(w => '-'.repeat(w)).join(' | ')} |`, ...table.rows.map(r => line(names.map((_, i) => r[i] ?? '')))].join('\n')}\n`;
    }
    case 'html': {
      const esc = c => String(c).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<table>\n  <thead>\n    <tr>${names.map(n => `<th>${esc(n)}</th>`).join('')}</tr>\n  </thead>\n  <tbody>\n${table.rows.map(r => `    <tr>${names.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('\n')}\n  </tbody>\n</table>\n`;
    }
    case 'sql': {
      const objs = table.rows.map(r => names.map((_, i) => (infer ? inferValue(r[i] ?? '') : (r[i] ?? ''))));
      const cols = names.map(sqlIdent).join(', ');
      const target = tableName.split('.').map(sqlIdent).join('.');
      const out = [];
      for (let i = 0; i < objs.length; i += batch) {
        const chunk = objs.slice(i, i + batch).map(r => `    (${r.map(sqlLiteral).join(', ')})`);
        out.push(`INSERT INTO ${target} (${cols})\nVALUES\n${chunk.join(',\n')};`);
      }
      return `${out.join('\n\n')}\n`;
    }
    default:
      throw new Error(`Unknown export format: ${format}`);
  }
}
