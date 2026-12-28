import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  htmlToMarkdown,
  markdownToHtml,
  parseImport,
  sanitizeHtml,
} from '../server/document-utils.js';

function buildMinimalZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content, deflate = true } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

test('markdown import groups consecutive list items and supports inline formatting', () => {
  const html = parseImport(
    'brief.md',
    '# Launch plan\n\nIntro with **bold**, *italic*, and `code`.\n\n- Write brief\n- Share draft\n\n1. Review\n2. Ship',
  );
  assert.match(html, /<h1>Launch plan<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<ul><li>Write brief<\/li><li>Share draft<\/li><\/ul>/);
  assert.match(html, /<ol><li>Review<\/li><li>Ship<\/li><\/ol>/);
});

test('plain text import escapes raw HTML markup safely', () => {
  const html = parseImport('notes.txt', 'Hello <script>alert(1)</script> & <b>world</b>');
  assert.doesNotMatch(html, /<script>/i);
  assert.doesNotMatch(html, /<b>/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &lt;b&gt;world&lt;\/b&gt;/);
});

test('docx import parses word/document.xml headings, styles, and lists', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Imported DOCX</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold intro</w:t></w:r><w:r><w:t> and normal text.</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>First item</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Second item</w:t></w:r></w:p>
      </w:body>
    </w:document>`;
  const zip = buildMinimalZip([{ name: 'word/document.xml', content: xml }]);
  const html = parseImport('spec.docx', zip.toString('base64'), 'base64');
  assert.match(html, /<h1>Imported DOCX<\/h1>/);
  assert.match(html, /<p><strong>Bold intro<\/strong> and normal text\.<\/p>/);
  assert.match(html, /<ul><li>First item<\/li><li>Second item<\/li><\/ul>/);
});

test('sanitizer enforces allowlist and blocks active tags/URLs', () => {
  const dirty = '<p style="text-align: center; position: fixed; background: url(javascript:alert(1))">Safe</p><script>alert(1)</script><svg onload="x()"><path/></svg><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a><a href="https://example.com" onclick="bad()">ok</a><span style="color: #3569d4; font-size: 999px">blue</span>';
  const clean = sanitizeHtml(dirty);
  assert.equal(clean, '<p style="text-align: center">Safe</p><a>bad</a><a href="https://example.com" rel="noopener noreferrer">ok</a><span style="color: #3569d4">blue</span>');
  assert.throws(() => parseImport('notes.pdf', 'not supported'), /Unsupported file type/);
  assert.equal(markdownToHtml('## Heading'), '<h2>Heading</h2>');
});

test('htmlToMarkdown converts structured editor HTML cleanly', () => {
  const md = htmlToMarkdown(
    'Q3 Plan',
    '<h2>Goals</h2><ul><li>Ship <strong>editor</strong></li><li>Verify <em>sharing</em></li></ul>',
  );
  assert.match(md, /^# Q3 Plan/);
  assert.match(md, /## Goals/);
  assert.match(md, /- Ship \*\*editor\*\*/);
  assert.match(md, /- Verify \*sharing\*/);
});
