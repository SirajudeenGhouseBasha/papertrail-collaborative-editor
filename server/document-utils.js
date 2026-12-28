import zlib from 'node:zlib';

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'mark', 'font',
  'ul', 'ol', 'li',
  'blockquote', 'pre', 'code',
  'div', 'span', 'a',
]);

const SAFE_ALIGN = new Set(['left', 'center', 'right', 'justify']);
const SAFE_HEX_COLOR = /^#[0-9a-f]{3,6}$/i;
const SAFE_RGB_COLOR = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i;

function sanitizeColor(raw = '') {
  const val = String(raw).trim();
  if (SAFE_HEX_COLOR.test(val)) return val.toLowerCase();
  const rgb = val.match(SAFE_RGB_COLOR);
  if (rgb) {
    const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    if (r <= 255 && g <= 255 && b <= 255) return `rgb(${r}, ${g}, ${b})`;
  }
  return null;
}

function sanitizeSafeStyle(attrs = '') {
  const styleMatch = String(attrs).match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  if (!styleMatch) return '';
  const rawStyle = styleMatch[1] ?? styleMatch[2] ?? '';
  const safeParts = [];
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':');
    if (colon === -1) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (prop === 'text-align' && SAFE_ALIGN.has(val.toLowerCase())) {
      safeParts.push(`text-align: ${val.toLowerCase()}`);
    } else if (prop === 'color' || prop === 'background-color') {
      const color = sanitizeColor(val);
      if (color) safeParts.push(`${prop}: ${color}`);
    }
  }
  return safeParts.length > 0 ? ` style="${safeParts.join('; ')}"` : '';
}

const VOID_TAGS = new Set(['br', 'hr']);

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024; // 8 MB uncompressed guard

export function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeXml(value = '') {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

function isSafeHref(raw = '') {
  const trimmed = String(raw).trim().toLowerCase();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  );
}

/**
 * Allowlist-based HTML sanitizer suitable for rich-text editor content.
 * Strips active tags (`script`, `style`, `iframe`, `svg`, `object`, `embed`,
 * `form`, etc.) and all attributes except safe `href` on `<a>`.
 */
export function sanitizeHtml(input = '') {
  let text = String(input);
  // Drop dangerous container tags including their contents.
  text = text.replace(
    /<\s*(script|style|iframe|object|embed|noscript|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    '',
  );
  // Drop self-closing or unclosed dangerous tags.
  text = text.replace(
    /<\s*(script|style|iframe|object|embed|noscript|svg|math|link|meta|base|form|input|button|textarea|select|img|video|audio|source)\b[^>]*\/?>/gi,
    '',
  );

  // Filter remaining tags through the strict allowlist.
  return text.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_match, slash, rawTag, attrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (slash) return VOID_TAGS.has(tag) ? '' : tag === 'font' ? '</span>' : `</${tag}>`;
    if (VOID_TAGS.has(tag)) return `<${tag}>`;

    if (tag === 'a' && attrs) {
      const hrefMatch = String(attrs).match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const href = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
      if (isSafeHref(href)) {
        return `<a href="${escapeHtml(unescapeXml(href))}" rel="noopener noreferrer">`;
      }
      return '<a>';
    }
    if (tag === 'font' && attrs) {
      const colorMatch = String(attrs).match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const color = colorMatch ? sanitizeColor(colorMatch[1] ?? colorMatch[2] ?? colorMatch[3] ?? '') : null;
      return color ? `<span style="color: ${color}">` : '<span>';
    }
    if (slash === '' && rawTag.toLowerCase() === 'font') return '<span>';
    const styleAttr = attrs ? sanitizeSafeStyle(attrs) : '';
    return `<${tag}${styleAttr}>`;
  });
}

function renderInlineMarkdown(escapedLine) {
  let out = escapedLine;
  // Inline code first so formatting chars inside backticks stay literal.
  out = out.replace(/`([^`]+)`/g, (_m, code) => `<code>${code}</code>`);
  // Safe links [label](https://...)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_m, label, url) => (
    `<a href="${url}" rel="noopener noreferrer">${label}</a>`
  ));
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return out;
}

/**
 * Converts plain Markdown into clean, grouped rich-text HTML.
 */
export function markdownToHtml(input = '') {
  const escaped = escapeHtml(input);
  const lines = escaped.split(/\r?\n/);
  const blocks = [];
  let listType = null; // 'ul' | 'ol' | null
  let listItems = [];
  let inCodeBlock = false;
  let codeLines = [];

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    blocks.push(`<${listType}>${listItems.map((item) => `<li>${item}</li>`).join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      flushList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        blocks.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
        inCodeBlock = false;
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      blocks.push('<hr>');
      continue;
    }
    if (/^###\s+/.test(line)) {
      flushList();
      blocks.push(`<h3>${renderInlineMarkdown(line.replace(/^###\s+/, ''))}</h3>`);
      continue;
    }
    if (/^##\s+/.test(line)) {
      flushList();
      blocks.push(`<h2>${renderInlineMarkdown(line.replace(/^##\s+/, ''))}</h2>`);
      continue;
    }
    if (/^#\s+/.test(line)) {
      flushList();
      blocks.push(`<h1>${renderInlineMarkdown(line.replace(/^#\s+/, ''))}</h1>`);
      continue;
    }
    if (/^&gt;\s?/.test(line)) {
      flushList();
      blocks.push(`<blockquote><p>${renderInlineMarkdown(line.replace(/^&gt;\s?/, ''))}</p></blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(renderInlineMarkdown(trimmed.slice(2)));
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, '')));
      continue;
    }

    flushList();
    blocks.push(`<p>${renderInlineMarkdown(line)}</p>`);
  }

  flushList();
  if (inCodeBlock && codeLines.length > 0) {
    blocks.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
  }

  return blocks.length > 0 ? blocks.join('') : '<p><br></p>';
}

/**
 * Extracts `word/document.xml` from a `.docx` ZIP buffer using Node built-in `zlib`.
 * Supports stored (method 0) and deflate-raw (method 8) ZIP entries.
 */
function extractZipEntry(buffer, targetName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    const error = new Error('Invalid .docx file: archive is too short.');
    error.status = 400;
    throw error;
  }

  // Find End of Central Directory signature (0x06054b50) near end of buffer.
  const maxSearch = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= maxSearch; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    const error = new Error('Invalid .docx file: missing ZIP directory.');
    error.status = 400;
    throw error;
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

    if (name === targetName) {
      if (uncompressedSize > MAX_DOCX_XML_BYTES) {
        const error = new Error('The .docx document is too large to import safely.');
        error.status = 413;
        throw error;
      }
      if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        const error = new Error('Invalid .docx file: corrupted entry header.');
        error.status = 400;
        throw error;
      }
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) {
        const error = new Error('Invalid .docx file: truncated entry data.');
        error.status = 400;
        throw error;
      }
      const slice = buffer.subarray(dataStart, dataEnd);
      if (method === 0) return slice.toString('utf8');
      if (method === 8) {
        return zlib.inflateRawSync(slice, { maxOutputLength: MAX_DOCX_XML_BYTES }).toString('utf8');
      }
      const error = new Error(`Unsupported .docx compression method (${method}).`);
      error.status = 415;
      throw error;
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  const error = new Error('Invalid .docx file: missing word/document.xml.');
  error.status = 400;
  throw error;
}

export function docxBufferToHtml(buffer) {
  const xml = extractZipEntry(buffer, 'word/document.xml');
  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
  const blocks = [];
  let inList = false;
  let listItems = [];

  const flushList = () => {
    if (!inList || listItems.length === 0) return;
    blocks.push(`<ul>${listItems.map((item) => `<li>${item}</li>`).join('')}</ul>`);
    inList = false;
    listItems = [];
  };

  for (const para of paragraphs) {
    const pStyleMatch = para.match(/<w:pStyle\s+[^>]*w:val="([^"]+)"/);
    const style = pStyleMatch ? pStyleMatch[1] : '';
    const isList = /<w:numPr\b/.test(para);

    const runMatches = para.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g) || [];
    let innerHtml = '';
    for (const run of runMatches) {
      const textParts = [];
      const tokenRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g;
      let match;
      while ((match = tokenRegex.exec(run)) !== null) {
        if (match[1] !== undefined) textParts.push(escapeHtml(unescapeXml(match[1])));
        else if (match[0].startsWith('<w:tab')) textParts.push(' ');
        else textParts.push('<br>');
      }
      if (textParts.length === 0) continue;
      let segment = textParts.join('');
      const rPrMatch = run.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/);
      const rPr = rPrMatch ? rPrMatch[1] : '';
      if (/<w:b\b(?![^>]*w:val="(?:0|false)")/.test(rPr)) segment = `<strong>${segment}</strong>`;
      if (/<w:i\b(?![^>]*w:val="(?:0|false)")/.test(rPr)) segment = `<em>${segment}</em>`;
      if (/<w:u\b(?![^>]*w:val="none")/.test(rPr)) segment = `<u>${segment}</u>`;
      innerHtml += segment;
    }

    if (!innerHtml.trim()) {
      flushList();
      continue;
    }

    if (isList) {
      inList = true;
      listItems.push(innerHtml);
      continue;
    }

    flushList();
    if (/^Heading1$/i.test(style) || /^Title$/i.test(style)) blocks.push(`<h1>${innerHtml}</h1>`);
    else if (/^Heading2$/i.test(style) || /^Subtitle$/i.test(style)) blocks.push(`<h2>${innerHtml}</h2>`);
    else if (/^Heading[3-6]$/i.test(style)) blocks.push(`<h3>${innerHtml}</h3>`);
    else blocks.push(`<p>${innerHtml}</p>`);
  }

  flushList();
  return sanitizeHtml(blocks.length > 0 ? blocks.join('') : '<p><br></p>');
}

export function parseImport(filename, content, encoding = 'utf8') {
  const lower = String(filename || '').toLowerCase();
  if (!/\.(txt|md|markdown|docx)$/.test(lower)) {
    const error = new Error('Unsupported file type. Upload a .txt, .md, .markdown, or .docx file.');
    error.status = 415;
    throw error;
  }

  if (lower.endsWith('.docx')) {
    const buffer = encoding === 'base64'
      ? Buffer.from(String(content || ''), 'base64')
      : Buffer.isBuffer(content)
        ? content
        : Buffer.from(String(content || ''), 'binary');
    if (buffer.length > MAX_IMPORT_BYTES) {
      const error = new Error('File exceeds the 5 MB import limit.');
      error.status = 413;
      throw error;
    }
    return docxBufferToHtml(buffer);
  }

  const rawText = String(content ?? '');
  if (Buffer.byteLength(rawText, 'utf8') > MAX_IMPORT_BYTES) {
    const error = new Error('File exceeds the 5 MB import limit.');
    error.status = 413;
    throw error;
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return sanitizeHtml(markdownToHtml(rawText));
  }

  // Plain text: escape HTML strictly so raw markup cannot be injected.
  const html = rawText
    .split(/\r?\n/)
    .map((line) => (line ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>'))
    .join('');
  return sanitizeHtml(html);
}

/**
 * Converts stored editor HTML into clean Markdown for export.
 */
export function htmlToMarkdown(title = '', html = '') {
  const blocks = [];
  const trimmedTitle = String(title || '').trim();
  let body = String(html || '');

  const inline = (segment) => String(segment)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<(s|del)>([\s\S]*?)<\/\1>/gi, '~~$2~~')
    .replace(/<code>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

  if (trimmedTitle && !new RegExp(`^\\s*<h1[^>]*>\\s*${trimmedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*</h1>`, 'i').test(body)) {
    blocks.push(`# ${trimmedTitle}`);
  }

  const blockRegex = /<(h[1-6]|p|ul|ol|blockquote|pre|hr)\b[^>]*>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;
  let match;
  while ((match = blockRegex.exec(body)) !== null) {
    const tag = (match[1] || 'hr').toLowerCase();
    const inner = match[2] || '';
    if (tag === 'hr') {
      blocks.push('---');
    } else if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const text = inline(inner);
      if (text) blocks.push(`${'#'.repeat(level)} ${text}`);
    } else if (tag === 'p') {
      const text = inline(inner);
      if (text) blocks.push(text);
    } else if (tag === 'blockquote') {
      const text = inline(inner);
      if (text) blocks.push(text.split('\n').map((l) => `> ${l}`).join('\n'));
    } else if (tag === 'pre') {
      const code = inner.replace(/<\/?code[^>]*>/gi, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      blocks.push(`\`\`\`\n${code}\n\`\`\``);
    } else if (tag === 'ul' || tag === 'ol') {
      const items = inner.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi) || [];
      const rendered = items.map((item, idx) => `${tag === 'ol' ? `${idx + 1}.` : '-'} ${inline(item)}`);
      if (rendered.length > 0) blocks.push(rendered.join('\n'));
    }
  }

  return `${blocks.join('\n\n')}\n`;
}

export function sanitizeFilename(raw = 'document') {
  const cleaned = String(raw)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned.toLowerCase() : 'document';
}

export function previewText(html = '') {
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
}
