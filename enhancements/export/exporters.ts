import type { DocumentRecord, RichTextDocument, RichTextNode, TextMark } from '../types.ts';

export type ExportFormat = 'markdown' | 'html-pdf';

export interface ExportArtifact {
  format: ExportFormat;
  filename: string;
  mimeType: string;
  content: string;
}

export function exportDocument(
  document: Pick<DocumentRecord, 'title' | 'content' | 'updatedAt' | 'revision'>,
  format: ExportFormat,
): ExportArtifact {
  const safeBase = sanitizeFilename(document.title || 'untitled-document');
  if (format === 'markdown') {
    return {
      format,
      filename: `${safeBase}.md`,
      mimeType: 'text/markdown; charset=utf-8',
      content: documentToMarkdown(document.title, document.content),
    };
  }
  return {
    format,
    filename: `${safeBase}.html`,
    mimeType: 'text/html; charset=utf-8',
    content: documentToPrintableHtml(document),
  };
}

export function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned.toLowerCase() : 'document';
}

export function documentToMarkdown(title: string, doc: RichTextDocument): string {
  const blocks: string[] = [];
  const trimmedTitle = title.trim();
  const firstNode = doc.content[0];
  const startsWithSameH1 =
    firstNode?.type === 'heading' &&
    firstNode.attrs?.level === 1 &&
    nodePlainText(firstNode).trim().toLowerCase() === trimmedTitle.toLowerCase();

  if (trimmedTitle && !startsWithSameH1) {
    blocks.push(`# ${trimmedTitle}`);
  }

  for (const node of doc.content) {
    const rendered = renderBlockMarkdown(node, 0);
    if (rendered.length > 0) {
      blocks.push(rendered);
    }
  }

  return `${blocks.join('\n\n')}\n`;
}

function renderBlockMarkdown(node: RichTextNode, listDepth: number): string {
  switch (node.type) {
    case 'heading': {
      const level = clampHeadingLevel(node.attrs?.level);
      return `${'#'.repeat(level)} ${renderInlineMarkdown(node.content ?? [])}`;
    }
    case 'paragraph':
      return renderInlineMarkdown(node.content ?? []);
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((child) => renderBlockMarkdown(child, listDepth))
        .filter(Boolean)
        .join('\n\n');
      return inner
        .split('\n')
        .map((line) => (line.length > 0 ? `> ${line}` : '>'))
        .join('\n');
    }
    case 'bulletList':
      return (node.content ?? [])
        .map((item) => renderListItemMarkdown(item, '-', listDepth))
        .join('\n');
    case 'orderedList': {
      const start = typeof node.attrs?.start === 'number' && node.attrs.start >= 1 ? Math.floor(node.attrs.start) : 1;
      return (node.content ?? [])
        .map((item, idx) => renderListItemMarkdown(item, `${start + idx}.`, listDepth))
        .join('\n');
    }
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language.replace(/[^a-zA-Z0-9_+-]/g, '') : '';
      const raw = nodePlainText(node);
      const fence = raw.includes('```') ? '````' : '```';
      return `${fence}${language}\n${raw}\n${fence}`;
    }
    case 'horizontalRule':
      return '---';
    default:
      return renderInlineMarkdown(node.content ?? []);
  }
}

function renderListItemMarkdown(item: RichTextNode, marker: string, depth: number): string {
  const indent = '  '.repeat(depth);
  const children = item.content ?? [];
  if (children.length === 0) return `${indent}${marker} `;

  const parts: string[] = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.type === 'bulletList' || child.type === 'orderedList') {
      parts.push(renderBlockMarkdown(child, depth + 1));
    } else if (i === 0) {
      parts.push(`${indent}${marker} ${renderBlockMarkdown(child, depth)}`);
    } else {
      parts.push(`${indent}  ${renderBlockMarkdown(child, depth)}`);
    }
  }
  return parts.join('\n');
}

function renderInlineMarkdown(nodes: RichTextNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '  \n';
      if (node.type !== 'text' || typeof node.text !== 'string') {
        return node.content ? renderInlineMarkdown(node.content) : '';
      }
      return applyMarksMarkdown(node.text, node.marks ?? []);
    })
    .join('');
}

function applyMarksMarkdown(text: string, marks: TextMark[]): string {
  if (marks.some((m) => m.type === 'code')) {
    const delimiter = text.includes('`') ? '``' : '`';
    const content = text.includes('`') ? ` ${text} ` : text;
    let wrapped = `${delimiter}${content}${delimiter}`;
    const link = marks.find((m) => m.type === 'link' && isSafeHref(m.attrs?.href));
    if (link?.attrs?.href) {
      wrapped = `[${wrapped}](${escapeMarkdownUrl(link.attrs.href)})`;
    }
    return wrapped;
  }

  let out = escapeMarkdownText(text);
  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        out = `**${out}**`;
        break;
      case 'italic':
        out = `*${out}*`;
        break;
      case 'strike':
        out = `~~${out}~~`;
        break;
      case 'underline':
        out = `<u>${out}</u>`;
        break;
      case 'link':
        if (isSafeHref(mark.attrs?.href)) {
          out = `[${out}](${escapeMarkdownUrl(mark.attrs.href)})`;
        }
        break;
    }
  }
  return out;
}

/**
 * Produces a self-contained, XSS-safe, print-ready HTML document tuned for
 * browser "Save as PDF" (`window.print()`) or headless Chromium PDF export.
 */
export function documentToPrintableHtml(
  document: Pick<DocumentRecord, 'title' | 'content' | 'updatedAt' | 'revision'>,
): string {
  const safeTitle = escapeHtml(document.title || 'Untitled Document');
  const updatedDate = Number.isNaN(Date.parse(document.updatedAt))
    ? ''
    : new Date(document.updatedAt).toISOString().slice(0, 10);
  const bodyHtml = document.content.content.map(renderBlockHtml).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #17243b;
      --muted: #63718a;
      --accent: #3569d4;
      --border: #dce3ee;
      --surface: #f5f7fb;
    }
    @page {
      size: A4;
      margin: 20mm 18mm;
    }
    body {
      margin: 0 auto;
      max-width: 780px;
      padding: 32px 24px;
      color: var(--ink);
      font: 14px/1.6 "Segoe UI", system-ui, -apple-system, sans-serif;
    }
    header.doc-header {
      border-bottom: 1px solid var(--border);
      margin-bottom: 24px;
      padding-bottom: 12px;
    }
    header.doc-header h1 {
      margin: 0 0 4px;
      font-size: 26px;
      line-height: 1.25;
    }
    .doc-meta {
      margin: 0;
      color: var(--muted);
      font-size: 12px;
    }
    h1, h2, h3, h4, h5, h6 {
      line-height: 1.3;
      page-break-after: avoid;
      break-after: avoid;
    }
    p, li, blockquote, pre {
      margin: 0 0 12px;
    }
    blockquote {
      border-left: 3px solid var(--accent);
      color: var(--muted);
      margin-left: 0;
      padding: 4px 16px;
    }
    code {
      background: var(--surface);
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 0.92em;
      padding: 1px 5px;
    }
    pre {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow-x: auto;
      padding: 12px 14px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    pre code {
      background: none;
      padding: 0;
    }
    a {
      color: var(--accent);
    }
    hr {
      border: 0;
      border-top: 1px solid var(--border);
      margin: 20px 0;
    }
    @media print {
      body {
        max-width: none;
        padding: 0;
      }
      a[href^="http"]::after {
        content: " (" attr(href) ")";
        color: var(--muted);
        font-size: 0.85em;
      }
    }
  </style>
</head>
<body>
  <article>
    <header class="doc-header">
      <h1>${safeTitle}</h1>
      <p class="doc-meta">Revision ${document.revision}${updatedDate ? ` &middot; Updated ${escapeHtml(updatedDate)}` : ''}</p>
    </header>
    <main>
${bodyHtml}
    </main>
  </article>
</body>
</html>
`;
}

function renderBlockHtml(node: RichTextNode): string {
  switch (node.type) {
    case 'heading': {
      const level = clampHeadingLevel(node.attrs?.level);
      return `<h${level}>${renderInlineHtml(node.content ?? [])}</h${level}>`;
    }
    case 'paragraph':
      return `<p>${renderInlineHtml(node.content ?? [])}</p>`;
    case 'blockquote':
      return `<blockquote>${(node.content ?? []).map(renderBlockHtml).join('\n')}</blockquote>`;
    case 'bulletList':
      return `<ul>${(node.content ?? []).map((item) => `<li>${(item.content ?? []).map(renderBlockHtml).join('')}</li>`).join('')}</ul>`;
    case 'orderedList': {
      const start = typeof node.attrs?.start === 'number' && node.attrs.start >= 1 ? Math.floor(node.attrs.start) : 1;
      const startAttr = start !== 1 ? ` start="${start}"` : '';
      return `<ol${startAttr}>${(node.content ?? []).map((item) => `<li>${(item.content ?? []).map(renderBlockHtml).join('')}</li>`).join('')}</ol>`;
    }
    case 'codeBlock':
      return `<pre><code>${escapeHtml(nodePlainText(node))}</code></pre>`;
    case 'horizontalRule':
      return '<hr />';
    default:
      return `<p>${renderInlineHtml(node.content ?? [])}</p>`;
  }
}

function renderInlineHtml(nodes: RichTextNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br />';
      if (node.type !== 'text' || typeof node.text !== 'string') {
        return node.content ? renderInlineHtml(node.content) : '';
      }
      let out = escapeHtml(node.text);
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold':
            out = `<strong>${out}</strong>`;
            break;
          case 'italic':
            out = `<em>${out}</em>`;
            break;
          case 'underline':
            out = `<u>${out}</u>`;
            break;
          case 'strike':
            out = `<s>${out}</s>`;
            break;
          case 'code':
            out = `<code>${out}</code>`;
            break;
          case 'link':
            if (isSafeHref(mark.attrs?.href)) {
              out = `<a href="${escapeHtml(mark.attrs.href)}" rel="noopener noreferrer">${out}</a>`;
            }
            break;
        }
      }
      return out;
    })
    .join('');
}

function nodePlainText(node: RichTextNode): string {
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  if (!Array.isArray(node.content)) return '';
  return node.content.map(nodePlainText).join('');
}

function clampHeadingLevel(level: unknown): 1 | 2 | 3 | 4 | 5 | 6 {
  if (typeof level !== 'number' || !Number.isFinite(level)) return 2;
  const clamped = Math.min(6, Math.max(1, Math.round(level)));
  return clamped as 1 | 2 | 3 | 4 | 5 | 6;
}

function isSafeHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  );
}

function escapeMarkdownText(text: string): string {
  return text.replace(/([\\*_~`[\]])/g, '\\$1');
}

function escapeMarkdownUrl(url: string): string {
  return url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
