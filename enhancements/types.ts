/**
 * Shared domain types for the optional Papertrail enhancement modules
 * (real-time presence, comments/suggestions, version diffs, export, and RBAC).
 */

export type BaseRole = 'owner' | 'editor' | 'commenter' | 'viewer';

/**
 * Legacy role name (`reviewer`) is accepted at boundaries and normalized to
 * `commenter`.
 */
export type InputRole = BaseRole | 'reviewer';

export interface UserSummary {
  id: string;
  displayName: string;
  email?: string;
}

export interface TextMark {
  type: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'link';
  attrs?: {
    href?: string;
    title?: string;
    [key: string]: unknown;
  };
}

export interface RichTextNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: TextMark[];
  content?: RichTextNode[];
}

export interface RichTextDocument {
  type: 'doc';
  content: RichTextNode[];
}

export interface DocumentRecord {
  id: string;
  ownerId: string;
  title: string;
  content: RichTextDocument;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentGrant {
  documentId: string;
  granteeId: string;
  role: BaseRole;
  grantedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TextAnchor {
  /** Zero-based index into `document.content` top-level blocks (if known). */
  blockIndex?: number;
  /** Optional stable block ID from node `attrs.id`. */
  blockId?: string;
  /** Character start offset within the target block's plain text (inclusive). */
  from: number;
  /** Character end offset within the target block's plain text (exclusive). */
  to: number;
  /** Snapshot of the anchored quote for resilient re-anchoring after edits. */
  quote?: string;
}

export function isRichTextDocument(value: unknown): value is RichTextDocument {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.type === 'doc' && Array.isArray(candidate.content);
}
