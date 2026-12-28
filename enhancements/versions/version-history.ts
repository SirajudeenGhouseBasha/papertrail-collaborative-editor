import { randomUUID } from 'node:crypto';
import { requirePermission } from '../permissions/rbac.ts';
import type { BaseRole, DocumentRecord, RichTextDocument, RichTextNode, UserSummary } from '../types.ts';

export type VersionTrigger = 'manual' | 'autosave' | 'import' | 'restore' | 'suggestion_accepted';

export interface DocumentVersion {
  id: string;
  documentId: string;
  revision: number;
  title: string;
  content: RichTextDocument;
  summary: string;
  trigger: VersionTrigger;
  author: UserSummary;
  wordCount: number;
  characterCount: number;
  createdAt: string;
}

export interface DocumentVersionMetadata {
  id: string;
  documentId: string;
  revision: number;
  title: string;
  summary: string;
  trigger: VersionTrigger;
  author: UserSummary;
  wordCount: number;
  characterCount: number;
  createdAt: string;
}

export type DiffLineKind = 'unchanged' | 'added' | 'removed';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface VersionDiff {
  documentId: string;
  fromRevision: number;
  toRevision: number;
  titleChanged: boolean;
  fromTitle: string;
  toTitle: string;
  lines: DiffLine[];
  stats: {
    added: number;
    removed: number;
    unchanged: number;
  };
}

export interface SnapshotPolicy {
  /** Minimum revisions elapsed before creating an automatic snapshot. */
  minRevisionDelta?: number;
  /** Minimum elapsed milliseconds before creating an automatic snapshot. */
  minIntervalMs?: number;
}

export function shouldCreateAutoSnapshot(
  latestVersion: Pick<DocumentVersion, 'revision' | 'createdAt'> | null,
  nextRevision: number,
  nowMs: number = Date.now(),
  policy: SnapshotPolicy = {},
): boolean {
  if (!latestVersion) return true;
  const minRevisionDelta = policy.minRevisionDelta ?? 10;
  const minIntervalMs = policy.minIntervalMs ?? 5 * 60 * 1000;
  const revisionDelta = nextRevision - latestVersion.revision;
  const elapsedMs = nowMs - Date.parse(latestVersion.createdAt);
  return revisionDelta >= minRevisionDelta || elapsedMs >= minIntervalMs;
}

export function extractDocumentLines(doc: RichTextDocument): string[] {
  const lines: string[] = [];
  for (const node of doc.content) {
    collectBlockLines(node, lines);
  }
  return lines;
}

function collectBlockLines(node: RichTextNode, out: string[]): void {
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    for (const item of node.content ?? []) {
      const text = flattenInline(item).trim();
      out.push(node.type === 'orderedList' ? `1. ${text}` : `- ${text}`);
    }
    return;
  }
  if (node.type === 'blockquote') {
    for (const child of node.content ?? []) {
      out.push(`> ${flattenInline(child)}`);
    }
    return;
  }
  if (node.type === 'codeBlock') {
    const raw = flattenInline(node);
    for (const line of raw.split('\n')) {
      out.push(line);
    }
    return;
  }
  if (node.type === 'horizontalRule') {
    out.push('---');
    return;
  }
  out.push(flattenInline(node));
}

function flattenInline(node: RichTextNode): string {
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  if (!Array.isArray(node.content)) return '';
  return node.content.map(flattenInline).join('');
}

export function countWordsAndCharacters(doc: RichTextDocument): {
  wordCount: number;
  characterCount: number;
} {
  const fullText = extractDocumentLines(doc).join('\n');
  const trimmed = fullText.trim();
  const wordCount = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  return { wordCount, characterCount: fullText.length };
}

/**
 * Longest-common-subsequence line diff for readable version comparisons.
 */
export function computeVersionDiff(fromVersion: DocumentVersion, toVersion: DocumentVersion): VersionDiff {
  const oldLines = extractDocumentLines(fromVersion.content);
  const newLines = extractDocumentLines(toVersion.content);

  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      lines.push({
        kind: 'unchanged',
        text: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
      });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        kind: 'removed',
        text: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: null,
      });
      removed += 1;
      i += 1;
    } else {
      lines.push({
        kind: 'added',
        text: newLines[j],
        oldLineNumber: null,
        newLineNumber: j + 1,
      });
      added += 1;
      j += 1;
    }
  }

  while (i < m) {
    lines.push({ kind: 'removed', text: oldLines[i], oldLineNumber: i + 1, newLineNumber: null });
    removed += 1;
    i += 1;
  }

  while (j < n) {
    lines.push({ kind: 'added', text: newLines[j], oldLineNumber: null, newLineNumber: j + 1 });
    added += 1;
    j += 1;
  }

  return {
    documentId: fromVersion.documentId,
    fromRevision: fromVersion.revision,
    toRevision: toVersion.revision,
    titleChanged: fromVersion.title !== toVersion.title,
    fromTitle: fromVersion.title,
    toTitle: toVersion.title,
    lines,
    stats: { added, removed, unchanged },
  };
}

export class VersionHistoryService {
  private readonly versions = new Map<string, DocumentVersion[]>();
  private readonly now: () => string;

  constructor(now: () => string = () => new Date().toISOString()) {
    this.now = now;
  }

  recordSnapshot(input: {
    document: DocumentRecord;
    author: UserSummary;
    trigger: VersionTrigger;
    summary?: string;
    force?: boolean;
    policy?: SnapshotPolicy;
  }): DocumentVersion | null {
    const existing = this.versions.get(input.document.id) ?? [];
    const latest = existing.length > 0 ? existing[existing.length - 1] : null;
    const nowIso = this.now();

    if (
      !input.force &&
      input.trigger === 'autosave' &&
      !shouldCreateAutoSnapshot(latest, input.document.revision, Date.parse(nowIso), input.policy)
    ) {
      return null;
    }

    const { wordCount, characterCount } = countWordsAndCharacters(input.document.content);
    const version: DocumentVersion = {
      id: randomUUID(),
      documentId: input.document.id,
      revision: input.document.revision,
      title: input.document.title,
      content: structuredClone(input.document.content),
      summary: input.summary?.trim() || defaultSummary(input.trigger, input.document.revision),
      trigger: input.trigger,
      author: { ...input.author },
      wordCount,
      characterCount,
      createdAt: nowIso,
    };

    existing.push(version);
    this.versions.set(input.document.id, existing);
    return structuredClone(version);
  }

  listVersions(input: { documentId: string; role: BaseRole | null }): DocumentVersionMetadata[] {
    requirePermission(input.role, 'document:view_history');
    const items = this.versions.get(input.documentId) ?? [];
    return items
      .slice()
      .sort((a, b) => b.revision - a.revision)
      .map(({ content: _content, ...metadata }) => ({
        ...metadata,
        author: { ...metadata.author },
      }));
  }

  getVersion(input: { documentId: string; versionId: string; role: BaseRole | null }): DocumentVersion | null {
    requirePermission(input.role, 'document:view_history');
    const items = this.versions.get(input.documentId) ?? [];
    const found = items.find((v) => v.id === input.versionId);
    return found ? structuredClone(found) : null;
  }

  diffVersions(input: {
    documentId: string;
    fromVersionId: string;
    toVersionId: string;
    role: BaseRole | null;
  }): VersionDiff | null {
    requirePermission(input.role, 'document:view_history');
    const fromVersion = this.getVersion({
      documentId: input.documentId,
      versionId: input.fromVersionId,
      role: input.role,
    });
    const toVersion = this.getVersion({
      documentId: input.documentId,
      versionId: input.toVersionId,
      role: input.role,
    });
    if (!fromVersion || !toVersion) return null;
    return computeVersionDiff(fromVersion, toVersion);
  }

  /**
   * Restores a historical version by advancing the document to a new forward
   * revision rather than mutating or deleting past snapshots.
   */
  restoreVersion(input: {
    document: DocumentRecord;
    targetVersionId: string;
    actor: UserSummary;
    role: BaseRole | null;
  }): { restoredDocument: DocumentRecord; snapshot: DocumentVersion } {
    requirePermission(input.role, 'document:restore_version', input.actor.id);
    const items = this.versions.get(input.document.id) ?? [];
    const target = items.find((v) => v.id === input.targetVersionId);
    if (!target) {
      throw new Error(`Version ${input.targetVersionId} not found for document ${input.document.id}.`);
    }

    const updatedAt = this.now();
    const restoredDocument: DocumentRecord = {
      ...input.document,
      title: target.title,
      content: structuredClone(target.content),
      revision: input.document.revision + 1,
      updatedAt,
    };

    const snapshot = this.recordSnapshot({
      document: restoredDocument,
      author: input.actor,
      trigger: 'restore',
      summary: `Restored from revision ${target.revision}`,
      force: true,
    })!;

    return { restoredDocument, snapshot };
  }
}

function defaultSummary(trigger: VersionTrigger, revision: number): string {
  switch (trigger) {
    case 'manual':
      return `Manual checkpoint at revision ${revision}`;
    case 'import':
      return `Imported document (revision ${revision})`;
    case 'restore':
      return `Restored revision ${revision}`;
    case 'suggestion_accepted':
      return `Accepted suggestion (revision ${revision})`;
    case 'autosave':
    default:
      return `Auto-saved revision ${revision}`;
  }
}
