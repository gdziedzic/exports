/**
 * Data-format codecs shared by tools: YAML, XML and TOML <-> plain JS values,
 * plus a small JSONPath engine. Pure functions, no DOM, no dependencies.
 *
 * Scope is deliberate: the common 95% of config/data files. Unsupported syntax
 * (YAML anchors/tags/multi-document, XML namespaces semantics, TOML datetime
 * objects) fails with a clear message instead of producing wrong output.
 */

export class FormatError extends Error {
  constructor(message, line) {
    super(line ? `${message} (line ${line})` : message);
    this.name = 'FormatError';
    this.line = line || null;
  }
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ============================================================ YAML ==========

function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) {
        if (quote === "'" && line[i + 1] === "'") i++;
        else quote = null;
      }
    } else if (c === '"' || c === "'") {
      if (i === 0 || /[\s[{,:]/.test(line[i - 1])) quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function yamlScalar(raw, line) {
  const s = raw.trim();
  if (s === '' || s === '~' || /^(null|Null|NULL)$/.test(s)) return null;
  if (/^(true|True|TRUE)$/.test(s)) return true;
  if (/^(false|False|FALSE)$/.test(s)) return false;
  if (s[0] === '"') {
    if (s.length < 2 || s[s.length - 1] !== '"') throw new FormatError('Unterminated double-quoted string', line);
    try { return JSON.parse(s); } catch { return s.slice(1, -1).replace(/\\(.)/g, '$1'); }
  }
  if (s[0] === "'") {
    if (s.length < 2 || s[s.length - 1] !== "'") throw new FormatError('Unterminated single-quoted string', line);
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[&*!]/.test(s)) throw new FormatError('YAML anchors, aliases and tags are not supported', line);
  if (/^[-+]?(0|[1-9]\d{0,14})$/.test(s)) return Number(s);
  if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?$/.test(s) && /[.eE]/.test(s)) return Number(s);
  return s;
}

function parseYamlFlow(text, line) {
  let pos = 0;
  const ws = () => { while (pos < text.length && /\s/.test(text[pos])) pos++; };
  const value = () => {
    ws();
    const c = text[pos];
    if (c === '[') {
      pos++;
      const arr = [];
      ws();
      while (text[pos] !== ']') {
        if (pos >= text.length) throw new FormatError('Unterminated [ ] list', line);
        arr.push(value());
        ws();
        if (text[pos] === ',') { pos++; ws(); }
      }
      pos++;
      return arr;
    }
    if (c === '{') {
      pos++;
      const obj = {};
      ws();
      while (text[pos] !== '}') {
        if (pos >= text.length) throw new FormatError('Unterminated { } map', line);
        const k = flowToken(':');
        ws();
        if (text[pos] === ':') pos++;
        obj[String(yamlScalar(k, line))] = value();
        ws();
        if (text[pos] === ',') { pos++; ws(); }
      }
      pos++;
      return obj;
    }
    return yamlScalar(flowToken(',]}'), line);
  };
  const flowToken = stops => {
    ws();
    const start = pos;
    if (text[pos] === '"' || text[pos] === "'") {
      const q = text[pos++];
      while (pos < text.length && (text[pos] !== q || (q === "'" && text[pos + 1] === "'" && ++pos))) {
        if (text[pos] === '\\' && q === '"') pos++;
        pos++;
      }
      pos++;
    } else {
      while (pos < text.length && !stops.includes(text[pos])) pos++;
    }
    return text.slice(start, pos);
  };
  const result = value();
  ws();
  if (pos < text.length) throw new FormatError('Unexpected text after flow collection', line);
  return result;
}

function splitYamlKey(text) {
  if (/^[[{]/.test(text) || text.startsWith('- ') || text === '-') return null;
  if (text[0] === '"' || text[0] === "'") {
    const q = text[0];
    let i = 1;
    while (i < text.length && (text[i] !== q || (q === "'" && text[i + 1] === "'" && ++i))) {
      if (text[i] === '\\' && q === '"') i++;
      i++;
    }
    const after = text.slice(i + 1);
    const m = after.match(/^\s*:(\s+|$)/);
    if (!m) return null;
    return [yamlScalar(text.slice(0, i + 1)), after.slice(m[0].length)];
  }
  const m = text.match(/^(.*?[^\s]):(\s+|$)/) || text.match(/^():(\s+|$)/);
  if (!m || m[1] === '') return null;
  return [m[1], text.slice(m[0].length)];
}

export function parseYAML(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  const indentOf = l => l.match(/^ */)[0].length;
  const blank = l => /^\s*(#.*)?$/.test(l);

  while (i < lines.length && (blank(lines[i]) || /^%/.test(lines[i]))) i++;
  if (i < lines.length && /^---(\s|$)/.test(lines[i])) {
    const rest = lines[i].slice(3).trim();
    if (rest && !rest.startsWith('#')) lines[i] = rest; else i++;
  }
  const skipBlank = () => { while (i < lines.length && blank(lines[i])) i++; };

  const blockScalar = (header, parentIndent) => {
    const m = header.match(/^([|>])([+-]?)(\d?)([+-]?)\s*$/);
    const style = m[1];
    const chomp = m[2] || m[4];
    const body = [];
    let blockIndent = null;
    while (i < lines.length) {
      const l = lines[i];
      if (l.trim() === '') { body.push(''); i++; continue; }
      const ind = indentOf(l);
      if (ind <= parentIndent) break;
      if (blockIndent === null) blockIndent = ind;
      if (ind < blockIndent) break;
      body.push(l.slice(blockIndent));
      i++;
    }
    let trailing = 0;
    while (body.length && body[body.length - 1] === '') { body.pop(); trailing++; }
    let text;
    if (style === '|') text = body.join('\n');
    else text = body.reduce((acc, l, idx) => (idx === 0 ? l : acc + (l === '' || body[idx - 1] === '' ? '\n' : ' ') + l), '');
    if (chomp === '-') return text;
    if (chomp === '+') return `${text}\n${'\n'.repeat(trailing)}`;
    return body.length ? `${text}\n` : '';
  };

  const inlineValue = (rest, parentIndent, lineNo) => {
    const text = stripYamlComment(rest).trim();
    if (/^[|>]/.test(text)) return blockScalar(text, parentIndent);
    if (/^[[{]/.test(text)) {
      let flow = text;
      const balanced = s => {
        let depth = 0; let q = null;
        for (let k = 0; k < s.length; k++) {
          const c = s[k];
          if (q) { if (c === '\\' && q === '"') k++; else if (c === q) q = null; }
          else if (c === '"' || c === "'") q = c;
          else if (c === '[' || c === '{') depth++;
          else if (c === ']' || c === '}') depth--;
        }
        return depth <= 0;
      };
      while (!balanced(flow) && i < lines.length) flow += ` ${stripYamlComment(lines[i++]).trim()}`;
      return parseYamlFlow(flow, lineNo);
    }
    // multi-line plain scalar continuation
    let value = text;
    if (text !== '' && !/^["']/.test(text)) {
      while (i < lines.length && !blank(lines[i]) && indentOf(lines[i]) > parentIndent && !splitYamlKey(stripYamlComment(lines[i]).trim()) && !/^- /.test(lines[i].trim())) {
        value += ` ${stripYamlComment(lines[i++]).trim()}`;
      }
    }
    return yamlScalar(value, lineNo);
  };

  const parseNode = minIndent => {
    skipBlank();
    if (i >= lines.length) return null;
    const ind = indentOf(lines[i]);
    if (ind < minIndent) return null;
    const text = stripYamlComment(lines[i]).trim();
    if (/^(-\s|-$)/.test(text)) return parseSeq(ind);
    if (splitYamlKey(text)) return parseMap(ind);
    const lineNo = i + 1;
    i++;
    return inlineValue(text, ind - 1, lineNo);
  };

  const parseSeq = ind => {
    const out = [];
    for (;;) {
      skipBlank();
      if (i >= lines.length || indentOf(lines[i]) !== ind) break;
      const text = stripYamlComment(lines[i]).trim();
      if (!/^(-\s|-$)/.test(text)) break;
      const rest = text.slice(1).trim();
      const lineNo = i + 1;
      if (rest === '') {
        i++;
        out.push(parseNode(ind + 1));
      } else if (splitYamlKey(rest) || /^(-\s|-$)/.test(rest)) {
        // "- key: v" / "- - x": re-indent the remainder so it parses as a nested block
        const raw = lines[i];
        const offset = raw.indexOf('-') + 1 + (raw.slice(raw.indexOf('-') + 1).match(/^\s*/)[0].length);
        lines[i] = ' '.repeat(offset) + raw.slice(offset);
        out.push(parseNode(ind + 1));
      } else {
        i++;
        out.push(inlineValue(rest, ind, lineNo));
      }
    }
    return out;
  };

  const parseMap = ind => {
    const out = {};
    for (;;) {
      skipBlank();
      if (i >= lines.length || indentOf(lines[i]) !== ind) break;
      const text = stripYamlComment(lines[i]).trim();
      const kv = splitYamlKey(text);
      if (!kv) break;
      const [rawKey, rest] = kv;
      const key = typeof rawKey === 'string' && !/^["']/.test(text) ? rawKey : String(rawKey);
      const lineNo = i + 1;
      i++;
      if (rest.trim() === '') {
        skipBlank();
        if (i < lines.length) {
          const nextInd = indentOf(lines[i]);
          const nextText = stripYamlComment(lines[i]).trim();
          if (nextInd > ind) out[key] = parseNode(ind + 1);
          else if (nextInd === ind && /^(-\s|-$)/.test(nextText)) out[key] = parseSeq(ind);
          else out[key] = null;
        } else out[key] = null;
      } else {
        out[key] = inlineValue(rest, ind, lineNo);
      }
    }
    return out;
  };

  const result = parseNode(0);
  skipBlank();
  if (i < lines.length && !/^\.\.\.\s*$/.test(lines[i])) {
    if (/^---(\s|$)/.test(lines[i])) throw new FormatError('Multiple YAML documents are not supported', i + 1);
    throw new FormatError('Unexpected content (check indentation)', i + 1);
  }
  return result;
}

const YAML_RESERVED = /^(~|null|Null|NULL|true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF)$/;

function yamlKey(k) {
  return /^[A-Za-z_][\w.-]*$/.test(k) && !YAML_RESERVED.test(k) ? k : JSON.stringify(k);
}

function yamlInline(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v !== 'string') return JSON.stringify(v);
  if (v === '') return '""';
  const plain = /^[^\s\-?:,[\]{}#&*!|>'"%@`]/.test(v) || /^-[^\s]/.test(v);
  const risky = YAML_RESERVED.test(v) || /^[-+]?[\d.]/.test(v) && !Number.isNaN(Number(v)) || /^0x/i.test(v)
    || /:\s|\s#|:$|\s$|^\s/.test(v) || !plain;
  return risky ? JSON.stringify(v) : v;
}

export function toYAML(value, indent = 2) {
  const step = ' '.repeat(indent);
  const isEmpty = v => (Array.isArray(v) && v.length === 0) || (isPlainObject(v) && Object.keys(v).length === 0);
  const scalarLines = (v, pad) => {
    if (typeof v === 'string' && v.includes('\n') && !/^\s|\s$/.test(v.replace(/\n$/, ''))) {
      const chomp = v.endsWith('\n') ? '' : '-';
      const body = v.replace(/\n$/, '').split('\n').map(l => (l === '' ? '' : pad + step + l));
      return [`|${chomp}`, ...body];
    }
    return null;
  };
  const dump = (v, level) => {
    const pad = step.repeat(level);
    const lines = [];
    if (Array.isArray(v)) {
      for (const item of v) {
        if (isEmpty(item) || !(item !== null && typeof item === 'object')) {
          const block = scalarLines(item, pad);
          if (block) { lines.push(`${pad}- ${block[0]}`, ...block.slice(1)); }
          else lines.push(`${pad}- ${isEmpty(item) ? (Array.isArray(item) ? '[]' : '{}') : yamlInline(item)}`);
        } else {
          const nested = dump(item, level + 1);
          nested[0] = pad + '- ' + nested[0].slice(pad.length + step.length);
          lines.push(...nested);
        }
      }
    } else {
      for (const [k, val] of Object.entries(v)) {
        const key = yamlKey(k);
        if (val !== null && typeof val === 'object') {
          if (isEmpty(val)) lines.push(`${pad}${key}: ${Array.isArray(val) ? '[]' : '{}'}`);
          else { lines.push(`${pad}${key}:`); lines.push(...dump(val, level + 1)); }
        } else {
          const block = scalarLines(val, pad);
          if (block) lines.push(`${pad}${key}: ${block[0]}`, ...block.slice(1));
          else lines.push(`${pad}${key}: ${yamlInline(val)}`);
        }
      }
    }
    return lines;
  };
  if (value === null || typeof value !== 'object') return `${yamlInline(value)}\n`;
  if (isEmpty(value)) return Array.isArray(value) ? '[]\n' : '{}\n';
  return `${dump(value, 0).join('\n')}\n`;
}

// ============================================================ XML ===========

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return XML_ENTITIES[e] ?? m;
});
const escapeXmlText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeXmlAttr = s => escapeXmlText(s).replace(/"/g, '&quot;');

function lineAt(src, pos) {
  let n = 1;
  for (let k = 0; k < pos && k < src.length; k++) if (src[k] === '\n') n++;
  return n;
}

/** Parse XML to a tree: { name, attrs, children: [node|string] }. */
function parseXmlTree(src) {
  let pos = 0;
  const root = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  while (pos < src.length) {
    const lt = src.indexOf('<', pos);
    if (lt === -1) { addText(src.slice(pos)); break; }
    if (lt > pos) addText(src.slice(pos, lt));
    pos = lt;
    if (src.startsWith('<!--', pos)) {
      const end = src.indexOf('-->', pos + 4);
      if (end === -1) throw new FormatError('Unterminated comment', lineAt(src, pos));
      pos = end + 3;
    } else if (src.startsWith('<![CDATA[', pos)) {
      const end = src.indexOf(']]>', pos);
      if (end === -1) throw new FormatError('Unterminated CDATA', lineAt(src, pos));
      top().children.push({ cdata: src.slice(pos + 9, end) });
      pos = end + 3;
    } else if (src.startsWith('<?', pos)) {
      const end = src.indexOf('?>', pos);
      if (end === -1) throw new FormatError('Unterminated processing instruction', lineAt(src, pos));
      pos = end + 2;
    } else if (src.startsWith('<!', pos)) {
      let depth = 0; let k = pos;
      for (; k < src.length; k++) {
        if (src[k] === '<') depth++;
        else if (src[k] === '>' && --depth === 0) break;
      }
      pos = k + 1;
    } else if (src.startsWith('</', pos)) {
      const end = src.indexOf('>', pos);
      if (end === -1) throw new FormatError('Unterminated closing tag', lineAt(src, pos));
      const name = src.slice(pos + 2, end).trim();
      const node = stack.pop();
      if (!node || node === root || node.name !== name) {
        throw new FormatError(`Mismatched closing tag </${name}>${node && node !== root ? `, expected </${node.name}>` : ''}`, lineAt(src, pos));
      }
      pos = end + 1;
    } else {
      const m = /^<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(src.slice(pos, pos + 20000));
      if (!m) throw new FormatError('Malformed tag', lineAt(src, pos));
      const attrs = {};
      for (const a of m[2].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeXml(a[3] ?? a[4]);
      const node = { name: m[1], attrs, children: [] };
      top().children.push(node);
      if (!m[3]) stack.push(node);
      pos += m[0].length;
    }
  }
  if (stack.length > 1) throw new FormatError(`Missing closing tag </${top().name}>`);
  const elements = root.children.filter(c => typeof c !== 'string' && !c.cdata);
  if (elements.length !== 1) throw new FormatError(elements.length ? 'XML must have a single root element' : 'No XML element found');
  return elements[0];

  function addText(t) {
    if (t.trim() === '') return;
    if (top() === root) throw new FormatError('Text outside the root element', lineAt(src, pos));
    top().children.push(decodeXml(t));
  }
}

function xmlNodeToValue(node) {
  const keys = Object.keys(node.attrs);
  const elems = node.children.filter(c => typeof c !== 'string' && c.name);
  const text = node.children.filter(c => typeof c === 'string' || c.cdata !== undefined)
    .map(c => (typeof c === 'string' ? c : c.cdata)).join('').trim();
  if (!keys.length && !elems.length) return text === '' ? null : text;
  const out = {};
  for (const k of keys) out[`@${k}`] = node.attrs[k];
  for (const el of elems) {
    const v = xmlNodeToValue(el);
    if (el.name in out) {
      if (!Array.isArray(out[el.name]) || out[el.name].__single) out[el.name] = [out[el.name]];
      out[el.name].push(v);
    } else out[el.name] = v;
  }
  if (text !== '') out['#text'] = text;
  // A lone child that is itself an array-in-waiting stays as-is; repeated children became arrays above.
  return out;
}

export function parseXML(src) {
  const tree = parseXmlTree(String(src).replace(/^\uFEFF/, ''));
  return { [tree.name]: xmlNodeToValue(tree) };
}

const xmlName = k => {
  let name = String(k).replace(/[^\w.\-:]/g, '_');
  if (!/^[A-Za-z_]/.test(name)) name = `_${name}`;
  return name;
};

export function toXML(value, { indent = 2, declaration = true, rootName = 'root' } = {}) {
  const step = ' '.repeat(indent);
  const text = v => (v === null || v === undefined ? '' : escapeXmlText(v));
  const element = (name, v, level) => {
    const pad = step.repeat(level);
    const tag = xmlName(name);
    if (Array.isArray(v)) return v.map(item => element(name, item, level)).join('\n');
    if (!isPlainObject(v)) {
      const t = text(v);
      return t === '' ? `${pad}<${tag}/>` : `${pad}<${tag}>${t}</${tag}>`;
    }
    const attrs = Object.entries(v).filter(([k]) => k.startsWith('@'))
      .map(([k, a]) => ` ${xmlName(k.slice(1))}="${escapeXmlAttr(a ?? '')}"`).join('');
    const children = Object.entries(v).filter(([k]) => !k.startsWith('@') && k !== '#text');
    const own = v['#text'] !== undefined ? text(v['#text']) : '';
    if (!children.length) return own === '' ? `${pad}<${tag}${attrs}/>` : `${pad}<${tag}${attrs}>${own}</${tag}>`;
    const inner = children.map(([k, c]) => element(k, c, level + 1)).filter(Boolean).join('\n');
    return `${pad}<${tag}${attrs}>${own ? `${own}\n` : '\n'}${inner}\n${pad}</${tag}>`;
  };
  let body;
  if (isPlainObject(value) && Object.keys(value).length === 1 && !Array.isArray(Object.values(value)[0])
      && !Object.keys(value)[0].startsWith('@') && Object.keys(value)[0] !== '#text') {
    const [name, v] = Object.entries(value)[0];
    body = element(name, v, 0);
  } else if (Array.isArray(value)) {
    body = element(rootName, { item: value }, 0);
  } else {
    body = element(rootName, value, 0);
  }
  return `${declaration ? '<?xml version="1.0" encoding="UTF-8"?>\n' : ''}${body}\n`;
}

// ============================================================ TOML ==========

const tomlBare = k => /^[A-Za-z0-9_-]+$/.test(k);

function tomlStringBody(raw, line) {
  if (/\\[^btnfr"\\uU\s]/.test(raw)) throw new FormatError('Invalid escape in string', line);
  return raw
    .replace(/\\\s*\n\s*/g, '')
    .replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[btnfr"\\])/g, (m, e) => {
      if (e[0] === 'u' || e[0] === 'U') return String.fromCodePoint(parseInt(e.slice(1), 16));
      return { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' }[e];
    });
}

function tomlValueEnd(s) {
  // returns index just past the first complete value in s (for arrays/inline tables)
  let depth = 0; let q = null;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (q) { if (c === '\\' && q === '"') k++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return k + 1; }
    else if (c === '#') return -2;
  }
  return -1;
}

export function parseTOML(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const root = {};
  let current = root;

  const splitDotted = (s, line) => {
    const parts = [];
    let rest = s.trim();
    while (rest) {
      let m;
      if ((m = rest.match(/^"((?:[^"\\]|\\.)*)"\s*/))) parts.push(tomlStringBody(m[1], line));
      else if ((m = rest.match(/^'([^']*)'\s*/))) parts.push(m[1]);
      else if ((m = rest.match(/^([A-Za-z0-9_-]+)\s*/))) parts.push(m[1]);
      else throw new FormatError(`Invalid key "${s}"`, line);
      rest = rest.slice(m[0].length);
      if (rest.startsWith('.')) rest = rest.slice(1).trimStart();
      else if (rest) throw new FormatError(`Invalid key "${s}"`, line);
    }
    return parts;
  };

  const descend = (base, parts, line) => {
    let node = base;
    for (const p of parts) {
      if (Array.isArray(node[p])) node = node[p][node[p].length - 1];
      else {
        if (node[p] === undefined) node[p] = {};
        if (!isPlainObject(node[p])) throw new FormatError(`Key "${p}" is already a value`, line);
        node = node[p];
      }
    }
    return node;
  };

  const parseValue = (s, line) => {
    s = s.trim();
    if (s === '') throw new FormatError('Missing value', line);
    let m;
    if (s[0] === '"') {
      if (!(m = s.match(/^"((?:[^"\\]|\\.)*)"$/))) throw new FormatError('Invalid string', line);
      return tomlStringBody(m[1], line);
    }
    if (s[0] === "'") {
      if (!(m = s.match(/^'([^']*)'$/))) throw new FormatError('Invalid string', line);
      return m[1];
    }
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s[0] === '[') return parseArray(s, line);
    if (s[0] === '{') return parseInline(s, line);
    if (/^[-+]?(inf|nan)$/.test(s)) return s.endsWith('nan') ? NaN : (s[0] === '-' ? -Infinity : Infinity);
    if (/^[-+]?\d[\d_]*$/.test(s)) return Number(s.replace(/_/g, ''));
    if (/^0x[0-9a-fA-F_]+$/.test(s)) return parseInt(s.slice(2).replace(/_/g, ''), 16);
    if (/^0o[0-7_]+$/.test(s)) return parseInt(s.slice(2).replace(/_/g, ''), 8);
    if (/^0b[01_]+$/.test(s)) return parseInt(s.slice(2).replace(/_/g, ''), 2);
    if (/^[-+]?\d[\d_]*(\.\d[\d_]*)?([eE][-+]?\d+)?$/.test(s)) return Number(s.replace(/_/g, ''));
    if (/^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[-+]\d{2}:\d{2})?)?$/.test(s) || /^\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) return s;
    throw new FormatError(`Unrecognised value "${s.slice(0, 30)}"`, line);
  };

  const splitTop = (inner, line) => {
    const parts = []; let depth = 0; let q = null; let start = 0;
    for (let k = 0; k < inner.length; k++) {
      const c = inner[k];
      if (q) { if (c === '\\' && q === '"') k++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
      else if (c === ',' && depth === 0) { parts.push(inner.slice(start, k)); start = k + 1; }
    }
    if (q || depth) throw new FormatError('Unbalanced brackets or quotes', line);
    parts.push(inner.slice(start));
    return parts.map(p => p.trim()).filter((p, idx, arr) => p !== '' || idx < arr.length - 1);
  };

  const parseArray = (s, line) => {
    const inner = s.slice(1, -1).trim();
    if (inner === '') return [];
    return splitTop(inner, line).map(p => parseValue(p, line));
  };

  const parseInline = (s, line) => {
    const inner = s.slice(1, -1).trim();
    const out = {};
    if (inner === '') return out;
    for (const part of splitTop(inner, line)) {
      const eq = part.search(/=/);
      if (eq < 0) throw new FormatError('Expected key = value in inline table', line);
      const keys = splitDotted(part.slice(0, eq), line);
      const target = descend(out, keys.slice(0, -1), line);
      target[keys[keys.length - 1]] = parseValue(part.slice(eq + 1), line);
    }
    return out;
  };

  const stripToml = l => {
    let q = null;
    for (let k = 0; k < l.length; k++) {
      const c = l[k];
      if (q) { if (c === '\\' && q === '"') k++; else if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '#') return l.slice(0, k);
    }
    return l;
  };

  for (let n = 0; n < lines.length; n++) {
    const lineNo = n + 1;
    const text = stripToml(lines[n]).trim();
    if (text === '') continue;
    let m;
    if ((m = text.match(/^\[\[(.+)\]\]$/))) {
      const parts = splitDotted(m[1], lineNo);
      const parent = descend(root, parts.slice(0, -1), lineNo);
      const last = parts[parts.length - 1];
      if (parent[last] === undefined) parent[last] = [];
      if (!Array.isArray(parent[last])) throw new FormatError(`"${last}" is not an array of tables`, lineNo);
      const entry = {};
      parent[last].push(entry);
      current = entry;
      continue;
    }
    if ((m = text.match(/^\[(.+)\]$/))) {
      current = descend(root, splitDotted(m[1], lineNo), lineNo);
      continue;
    }
    const eq = (() => {
      let q = null;
      for (let k = 0; k < text.length; k++) {
        const c = text[k];
        if (q) { if (c === '\\' && q === '"') k++; else if (c === q) q = null; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '=') return k;
      }
      return -1;
    })();
    if (eq < 0) throw new FormatError('Expected "key = value" or a [table] header', lineNo);
    const keys = splitDotted(text.slice(0, eq), lineNo);
    let valueText = text.slice(eq + 1).trim();
    // multi-line strings
    const delim = valueText.startsWith('"""') ? '"""' : valueText.startsWith("'''") ? "'''" : null;
    let value;
    if (delim) {
      let body = valueText.slice(3);
      let closed = body.indexOf(delim);
      while (closed === -1 && n + 1 < lines.length) { body += `\n${lines[++n]}`; closed = body.indexOf(delim); }
      if (closed === -1) throw new FormatError('Unterminated multi-line string', lineNo);
      body = body.slice(0, closed).replace(/^\n/, '');
      value = delim === '"""' ? tomlStringBody(body, lineNo) : body;
    } else {
      // arrays / inline tables may continue on following lines
      while (/^[[{]/.test(valueText) && tomlValueEnd(valueText) === -1 && n + 1 < lines.length) {
        valueText += ` ${stripToml(lines[++n]).trim()}`;
      }
      value = parseValue(valueText, lineNo);
    }
    const target = descend(current, keys.slice(0, -1), lineNo);
    const last = keys[keys.length - 1];
    if (last in target) throw new FormatError(`Duplicate key "${last}"`, lineNo);
    target[last] = value;
  }
  return root;
}

export function toTOML(value) {
  if (!isPlainObject(value)) throw new FormatError('TOML documents must be an object at the top level');
  const key = k => (tomlBare(k) ? k : JSON.stringify(k));
  const scalar = (v, path) => {
    if (v === null || v === undefined) throw new FormatError(`TOML has no null value (at ${path || 'root'}); remove or replace it`);
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : (Number.isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf');
    if (typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return `[${v.map((x, i) => scalar(x, `${path}[${i}]`)).join(', ')}]`;
    if (isPlainObject(v)) return `{ ${Object.entries(v).map(([k, x]) => `${key(k)} = ${scalar(x, `${path}.${k}`)}`).join(', ')} }`;
    return JSON.stringify(String(v));
  };
  const out = [];
  const emit = (obj, path) => {
    const tables = []; const arrays = [];
    for (const [k, v] of Object.entries(obj)) {
      if (isPlainObject(v)) tables.push([k, v]);
      else if (Array.isArray(v) && v.length && v.every(isPlainObject)) arrays.push([k, v]);
      else out.push(`${key(k)} = ${scalar(v, [...path, k].join('.'))}`);
    }
    for (const [k, v] of tables) {
      const p = [...path, k];
      if (out.length) out.push('');
      out.push(`[${p.map(key).join('.')}]`);
      emit(v, p);
    }
    for (const [k, list] of arrays) {
      const p = [...path, k];
      for (const item of list) {
        if (out.length) out.push('');
        out.push(`[[${p.map(key).join('.')}]]`);
        emit(item, p);
      }
    }
  };
  emit(value, []);
  return `${out.join('\n')}\n`;
}

// ============================================================ JSON ==========

export function parseJSON(src) {
  try { return JSON.parse(src); } catch (e) { throw new FormatError(e.message.replace(/^JSON\.parse: /, '')); }
}

export const FORMATS = Object.freeze({
  json: { label: 'JSON', parse: parseJSON, stringify: (v, indent = 2) => `${JSON.stringify(v, null, indent === 0 ? undefined : indent)}\n` },
  yaml: { label: 'YAML', parse: parseYAML, stringify: (v, indent = 2) => toYAML(v, indent || 2) },
  xml: { label: 'XML', parse: parseXML, stringify: (v, indent = 2) => toXML(v, { indent: indent || 2 }) },
  toml: { label: 'TOML', parse: parseTOML, stringify: v => toTOML(v) },
});

/** Guess the format of pasted text. Returns a key of FORMATS. */
export function detectFormat(text) {
  const t = String(text).trim();
  if (!t) return 'json';
  if (t[0] === '<') return 'xml';
  if (t[0] === '{' || t[0] === '[') {
    try { JSON.parse(t); return 'json'; } catch { /* maybe TOML array table or YAML flow */ }
    if (/^\[\[?[\w."'-]+\]\]?\s*$/m.test(t) && /^\s*[\w."'-]+\s*=/m.test(t)) return 'toml';
    return t[0] === '{' || /^\[[^\]]*\]\s*$/.test(t) ? 'yaml' : 'json';
  }
  const lines = t.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
  const tomlish = lines.filter(l => /^\s*\[\[?[\w."' -]+\]\]?\s*$/.test(l) || /^\s*[\w."'-]+\s*=\s*\S/.test(l)).length;
  const yamlish = lines.filter(l => /^\s*(-\s|[\w."'-]+:(\s|$))/.test(l)).length;
  return tomlish > yamlish ? 'toml' : 'yaml';
}

export function convert(text, from, to, { indent = 2 } = {}) {
  const source = from === 'auto' ? detectFormat(text) : from;
  const value = FORMATS[source].parse(text);
  return { from: source, value, text: FORMATS[to].stringify(value, indent) };
}

// ========================================================== JSONPath ========

/**
 * Query a value with a practical JSONPath subset:
 *   $  .key  ['key']  [0]  [-1]  [*]  .*  ..key  [a,b]  [1:3]  [?(@.price > 10 && @.ok)]
 * A path not starting with `$` is treated as relative to the root (`a.b[0]`).
 * Filters never use eval(): comparisons, &&, ||, !, parentheses and =~ /re/ only.
 */
export function queryPath(data, path) {
  const expr = String(path).trim();
  if (expr === '' || expr === '$') return [data];
  const tokens = tokenizePath(expr.startsWith('$') ? expr : `$.${expr.replace(/^\./, '')}`);
  let nodes = [data];
  for (const tok of tokens) {
    const next = [];
    for (const node of nodes) next.push(...applySelector(node, tok));
    nodes = next;
  }
  return nodes;
}

function tokenizePath(p) {
  const tokens = [];
  let i = 1;
  let pendingDescend = false;
  const readName = () => {
    const m = /^[^.[\]\s]+/.exec(p.slice(i));
    if (!m) throw new FormatError(`Expected a name at position ${i} of "${p}"`);
    i += m[0].length;
    return m[0];
  };
  while (i < p.length) {
    if (p.startsWith('..', i)) {
      i += 2;
      if (p[i] === '[') { pendingDescend = true; continue; }
      if (p[i] === '*') { i++; tokens.push({ type: 'descend', then: { type: 'wild' } }); continue; }
      tokens.push({ type: 'descend', then: { type: 'key', keys: [readName()] } });
    } else if (p[i] === '.') {
      i++;
      if (p[i] === '*') { i++; tokens.push({ type: 'wild' }); } else tokens.push({ type: 'key', keys: [readName()] });
    } else if (p[i] === '[') {
      let depth = 0; let j = i; let q = null;
      for (; j < p.length; j++) {
        const c = p[j];
        if (q) { if (c === q) q = null; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '[') depth++;
        else if (c === ']' && --depth === 0) break;
      }
      if (j >= p.length) throw new FormatError(`Unclosed [ in "${p}"`);
      const inner = p.slice(i + 1, j).trim();
      i = j + 1;
      const tok = bracketToken(inner);
      tokens.push(pendingDescend ? { type: 'descend', then: tok } : tok);
      pendingDescend = false;
    } else {
      throw new FormatError(`Unexpected "${p[i]}" at position ${i} of "${p}"`);
    }
  }
  return tokens;
}

function bracketToken(inner) {
  if (inner === '*') return { type: 'wild' };
  if (inner.startsWith('?')) {
    const body = inner.replace(/^\?\s*\(?/, '').replace(/\)\s*$/, '');
    return { type: 'filter', test: parseFilter(body) };
  }
  if (/^-?\d*:-?\d*(:-?\d+)?$/.test(inner)) {
    const [a, b, c] = inner.split(':');
    return { type: 'slice', start: a === '' ? null : Number(a), end: b === '' ? null : Number(b), step: c ? Number(c) : 1 };
  }
  const parts = [];
  const re = /\s*("([^"\\]|\\.)*"|'([^'\\]|\\.)*'|-?\d+)\s*(,|$)/y;
  let m;
  while ((m = re.exec(inner)) && m[0] !== '') {
    const raw = m[1];
    parts.push(/^-?\d+$/.test(raw) ? Number(raw) : raw.slice(1, -1).replace(/\\(.)/g, '$1'));
    if (m[4] === '') break;
  }
  if (!parts.length) throw new FormatError(`Unsupported selector [${inner}]`);
  return { type: 'key', keys: parts };
}

function applySelector(node, tok) {
  if (tok.type === 'descend') {
    const out = [];
    const walk = n => {
      out.push(...applySelector(n, tok.then));
      if (Array.isArray(n)) n.forEach(walk);
      else if (isPlainObject(n)) Object.values(n).forEach(walk);
    };
    walk(node);
    return out;
  }
  const isObj = isPlainObject(node);
  const isArr = Array.isArray(node);
  if (tok.type === 'wild') return isArr ? [...node] : isObj ? Object.values(node) : [];
  if (tok.type === 'key') {
    const out = [];
    for (const k of tok.keys) {
      if (typeof k === 'number' && isArr) { const v = node[k < 0 ? node.length + k : k]; if (v !== undefined) out.push(v); }
      else if (isObj && Object.prototype.hasOwnProperty.call(node, k)) out.push(node[k]);
      else if (isArr && /^\d+$/.test(String(k)) && node[Number(k)] !== undefined) out.push(node[Number(k)]);
    }
    return out;
  }
  if (tok.type === 'slice' && isArr) {
    const len = node.length;
    const norm = (v, d) => (v === null ? d : v < 0 ? Math.max(len + v, 0) : Math.min(v, len));
    const step = tok.step || 1;
    const out = [];
    if (step > 0) for (let k = norm(tok.start, 0); k < norm(tok.end, len); k += step) out.push(node[k]);
    else for (let k = norm(tok.start, len - 1); k > norm(tok.end, -1); k += step) out.push(node[k]);
    return out;
  }
  if (tok.type === 'filter') {
    const items = isArr ? node : isObj ? Object.values(node) : [];
    return items.filter(item => { try { return Boolean(tok.test(item)); } catch { return false; } });
  }
  return [];
}

function parseFilter(src) {
  let pos = 0;
  const peek = () => src.slice(pos);
  const ws = () => { while (/\s/.test(src[pos] || '')) pos++; };
  const eat = re => { ws(); const m = re.exec(peek()); if (m && m.index === 0) { pos += m[0].length; return m; } return null; };

  const operand = () => {
    ws();
    let m;
    if ((m = eat(/^\(/))) { const e = or(); if (!eat(/^\)/)) throw new FormatError('Missing ) in filter'); return e; }
    if ((m = eat(/^!/))) { const e = operand(); return item => !truthy(e(item)); }
    if (src[pos] === '@') {
      const start = pos;
      pos++;
      let depth = 0; let q = null;
      while (pos < src.length) {
        const c = src[pos];
        if (q) { if (c === q) q = null; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (depth === 0 && /[\s<>=!&|)(]/.test(c)) break;
        pos++;
      }
      const sub = `$${src.slice(start + 1, pos)}`;
      const toks = sub === '$' ? [] : tokenizePath(sub);
      return item => {
        let nodes = [item];
        for (const t of toks) nodes = nodes.flatMap(n => applySelector(n, t));
        return nodes.length ? { value: nodes[0], exists: true } : { value: undefined, exists: false };
      };
    }
    if ((m = eat(/^"((?:[^"\\]|\\.)*)"/)) || (m = eat(/^'((?:[^'\\]|\\.)*)'/))) { const v = m[1].replace(/\\(.)/g, '$1'); return () => ({ value: v, exists: true }); }
    if ((m = eat(/^-?\d+(\.\d+)?([eE][-+]?\d+)?/))) { const v = Number(m[0]); return () => ({ value: v, exists: true }); }
    if ((m = eat(/^(true|false|null)\b/))) { const v = m[1] === 'true' ? true : m[1] === 'false' ? false : null; return () => ({ value: v, exists: true }); }
    if ((m = eat(/^\/((?:[^/\\]|\\.)+)\/([gimsu]*)/))) { const re = new RegExp(m[1], m[2].replace('g', '')); return () => ({ value: re, exists: true, regex: true }); }
    throw new FormatError(`Unexpected "${peek().slice(0, 10)}" in filter`);
  };
  const unwrap = r => (r && typeof r === 'object' && 'exists' in r ? r : { value: r, exists: r !== undefined });
  const truthy = r => { const u = unwrap(r); return u.exists && u.value !== false && u.value !== null && u.value !== undefined && u.value !== 0 && u.value !== ''; };

  const cmp = () => {
    const left = operand();
    const op = eat(/^(==|!=|<=|>=|<|>|=~)/);
    if (!op) return item => truthy(left(item));
    const right = operand();
    return item => {
      const a = unwrap(left(item)); const b = unwrap(right(item));
      switch (op[1]) {
        case '==': return a.exists && a.value === b.value;
        case '!=': return !a.exists || a.value !== b.value;
        case '<': return a.exists && a.value < b.value;
        case '<=': return a.exists && a.value <= b.value;
        case '>': return a.exists && a.value > b.value;
        case '>=': return a.exists && a.value >= b.value;
        default: return a.exists && typeof a.value === 'string' && b.regex && b.value.test(a.value);
      }
    };
  };
  const and = () => { let l = cmp(); while (eat(/^&&/)) { const a = l; const r = cmp(); l = item => a(item) && r(item); } return l; };
  const or = () => { let l = and(); while (eat(/^\|\|/)) { const a = l; const r = and(); l = item => a(item) || r(item); } return l; };
  const test = or();
  ws();
  if (pos < src.length) throw new FormatError(`Unexpected "${peek().slice(0, 10)}" in filter`);
  return item => truthy(test(item));
}
