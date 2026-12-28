import { randomUUID } from 'node:crypto';
import {
  AuthorizationError,
  hasPermission,
  requirePermission,
} from '../permissions/rbac.ts';
import type {
  BaseRole,
  RichTextDocument,
  RichTextNode,
  TextAnchor,
  UserSummary,
} from '../types.ts';

export type CommentStatus = 'open' | 'resolved';

export interface CommentReply {
  id: string;
  commentId: string;
  author: UserSummary;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentComment {
  id: string;
  documentId: string;
  author: UserSummary;
  body: string;
  anchor: TextAnchor | null;
  status: CommentStatus;
  resolvedBy: UserSummary | null;
  resolvedAt: string | null;
  replies: CommentReply[];
  createdAt: string;
  updatedAt: string;
}

export type SuggestionOperation = 'insert' | 'delete' | 'replace';
export type SuggestionStatus = 'pending' | 'accepted' | 'rejected';

export interface DocumentSuggestion {
  id: string;
  documentId: string;
  author: UserSummary;
  operation: SuggestionOperation;
  anchor: TextAnchor;
  originalText: string;
  proposedText: string;
  rationale: string;
  status: SuggestionStatus;
  decidedBy: UserSummary | null;
  decidedAt: string | null;
  createdAt: string;
}

export class CommentsServiceError extends Error {
  readonly statusCode: 400 | 404 | 409;

  constructor(message: string, statusCode: 400 | 404 | 409) {
    super(message);
    this.name = 'CommentsServiceError';
    this.statusCode = statusCode;
  }
}

export interface CommentsRepository {
  listComments(documentId: string): DocumentComment[];
  getComment(commentId: string): DocumentComment | undefined;
  saveComment(comment: DocumentComment): void;
  deleteComment(commentId: string): void;
  listSuggestions(documentId: string): DocumentSuggestion[];
  getSuggestion(suggestionId: string): DocumentSuggestion | undefined;
  saveSuggestion(suggestion: DocumentSuggestion): void;
}

export class InMemoryCommentsRepository implements CommentsRepository {
  private readonly comments = new Map<string, DocumentComment>();
  private readonly suggestions = new Map<string, DocumentSuggestion>();

  listComments(documentId: string): DocumentComment[] {
    return Array.from(this.comments.values())
      .filter((c) => c.documentId === documentId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(cloneComment);
  }

  getComment(commentId: string): DocumentComment | undefined {
    const found = this.comments.get(commentId);
    return found ? cloneComment(found) : undefined;
  }

  saveComment(comment: DocumentComment): void {
    this.comments.set(comment.id, cloneComment(comment));
  }

  deleteComment(commentId: string): void {
    this.comments.delete(commentId);
  }

  listSuggestions(documentId: string): DocumentSuggestion[] {
    return Array.from(this.suggestions.values())
      .filter((s) => s.documentId === documentId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((s) => ({ ...s, anchor: { ...s.anchor }, author: { ...s.author }, decidedBy: s.decidedBy ? { ...s.decidedBy } : null }));
  }

  getSuggestion(suggestionId: string): DocumentSuggestion | undefined {
    const s = this.suggestions.get(suggestionId);
    if (!s) return undefined;
    return { ...s, anchor: { ...s.anchor }, author: { ...s.author }, decidedBy: s.decidedBy ? { ...s.decidedBy } : null };
  }

  saveSuggestion(suggestion: DocumentSuggestion): void {
    this.suggestions.set(suggestion.id, {
      ...suggestion,
      anchor: { ...suggestion.anchor },
      author: { ...suggestion.author },
      decidedBy: suggestion.decidedBy ? { ...suggestion.decidedBy } : null,
    });
  }
}

export class CommentsAndSuggestionsService {
  private readonly repo: CommentsRepository;
  private readonly now: () => string;

  constructor(
    repo: CommentsRepository = new InMemoryCommentsRepository(),
    now: () => string = () => new Date().toISOString(),
  ) {
    this.repo = repo;
    this.now = now;
  }

  listComments(input: { documentId: string; role: BaseRole | null; status?: CommentStatus }): DocumentComment[] {
    requirePermission(input.role, 'document:read');
    const comments = this.repo.listComments(input.documentId);
    return input.status ? comments.filter((c) => c.status === input.status) : comments;
  }

  createComment(input: {
    documentId: string;
    actor: UserSummary;
    role: BaseRole | null;
    body: string;
    anchor?: TextAnchor | null;
  }): DocumentComment {
    requirePermission(input.role, 'document:comment', input.actor.id);
    const body = normalizeTextBody(input.body, 'Comment');
    const timestamp = this.now();
    const comment: DocumentComment = {
      id: randomUUID(),
      documentId: input.documentId,
      author: { ...input.actor },
      body,
      anchor: input.anchor ? validateAnchor(input.anchor) : null,
      status: 'open',
      resolvedBy: null,
      resolvedAt: null,
      replies: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.repo.saveComment(comment);
    return comment;
  }

  addReply(input: {
    documentId: string;
    commentId: string;
    actor: UserSummary;
    role: BaseRole | null;
    body: string;
  }): DocumentComment {
    requirePermission(input.role, 'document:comment', input.actor.id);
    const comment = this.getCommentOrThrow(input.documentId, input.commentId);
    const body = normalizeTextBody(input.body, 'Reply');
    const timestamp = this.now();
    comment.replies.push({
      id: randomUUID(),
      commentId: comment.id,
      author: { ...input.actor },
      body,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    comment.updatedAt = timestamp;
    this.repo.saveComment(comment);
    return comment;
  }

  setCommentStatus(input: {
    documentId: string;
    commentId: string;
    actor: UserSummary;
    role: BaseRole | null;
    status: CommentStatus;
  }): DocumentComment {
    requirePermission(input.role, 'document:comment', input.actor.id);
    const comment = this.getCommentOrThrow(input.documentId, input.commentId);
    const canResolve =
      comment.author.id === input.actor.id || hasPermission(input.role, 'document:edit');
    if (!canResolve) {
      throw new AuthorizationError('Only the comment author, an editor, or the owner can resolve this thread.');
    }

    const timestamp = this.now();
    comment.status = input.status;
    comment.resolvedBy = input.status === 'resolved' ? { ...input.actor } : null;
    comment.resolvedAt = input.status === 'resolved' ? timestamp : null;
    comment.updatedAt = timestamp;
    this.repo.saveComment(comment);
    return comment;
  }

  deleteComment(input: {
    documentId: string;
    commentId: string;
    actor: UserSummary;
    role: BaseRole | null;
  }): void {
    requirePermission(input.role, 'document:read', input.actor.id);
    const comment = this.getCommentOrThrow(input.documentId, input.commentId);
    const canDelete =
      comment.author.id === input.actor.id || hasPermission(input.role, 'document:delete');
    if (!canDelete) {
      throw new AuthorizationError('Only the comment author or document owner can delete this comment.');
    }
    this.repo.deleteComment(comment.id);
  }

  listSuggestions(input: {
    documentId: string;
    role: BaseRole | null;
    status?: SuggestionStatus;
  }): DocumentSuggestion[] {
    requirePermission(input.role, 'document:read');
    const items = this.repo.listSuggestions(input.documentId);
    return input.status ? items.filter((s) => s.status === input.status) : items;
  }

  createSuggestion(input: {
    documentId: string;
    actor: UserSummary;
    role: BaseRole | null;
    operation: SuggestionOperation;
    anchor: TextAnchor;
    originalText?: string;
    proposedText?: string;
    rationale?: string;
  }): DocumentSuggestion {
    requirePermission(input.role, 'document:suggest', input.actor.id);
    const anchor = validateAnchor(input.anchor);
    if (anchor.blockIndex === undefined) {
      throw new CommentsServiceError('Suggestions must specify a target blockIndex.', 400);
    }
    const originalText = input.originalText ?? '';
    const proposedText = input.proposedText ?? '';

    if (input.operation === 'insert' && proposedText.length === 0) {
      throw new CommentsServiceError('Insert suggestion requires non-empty proposedText.', 400);
    }
    if (input.operation === 'delete' && anchor.to <= anchor.from && originalText.length === 0) {
      throw new CommentsServiceError('Delete suggestion must cover a non-empty text range.', 400);
    }
    if (input.operation === 'replace' && proposedText === originalText) {
      throw new CommentsServiceError('Replace suggestion must propose a change.', 400);
    }

    const suggestion: DocumentSuggestion = {
      id: randomUUID(),
      documentId: input.documentId,
      author: { ...input.actor },
      operation: input.operation,
      anchor,
      originalText,
      proposedText,
      rationale: (input.rationale ?? '').trim().slice(0, 500),
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      createdAt: this.now(),
    };
    this.repo.saveSuggestion(suggestion);
    return suggestion;
  }

  decideSuggestion(input: {
    documentId: string;
    suggestionId: string;
    actor: UserSummary;
    role: BaseRole | null;
    decision: 'accept' | 'reject';
    document?: RichTextDocument;
  }): { suggestion: DocumentSuggestion; updatedDocument?: RichTextDocument } {
    requirePermission(input.role, 'document:accept_suggestion', input.actor.id);
    const suggestion = this.repo.getSuggestion(input.suggestionId);
    if (!suggestion || suggestion.documentId !== input.documentId) {
      throw new CommentsServiceError('Suggestion not found.', 404);
    }
    if (suggestion.status !== 'pending') {
      throw new CommentsServiceError(`Suggestion has already been ${suggestion.status}.`, 409);
    }

    let updatedDocument: RichTextDocument | undefined;
    if (input.decision === 'accept' && input.document) {
      updatedDocument = applySuggestionToDocument(input.document, suggestion);
    }

    suggestion.status = input.decision === 'accept' ? 'accepted' : 'rejected';
    suggestion.decidedBy = { ...input.actor };
    suggestion.decidedAt = this.now();
    this.repo.saveSuggestion(suggestion);

    return { suggestion, updatedDocument };
  }

  private getCommentOrThrow(documentId: string, commentId: string): DocumentComment {
    const comment = this.repo.getComment(commentId);
    if (!comment || comment.documentId !== documentId) {
      throw new CommentsServiceError('Comment not found.', 404);
    }
    return comment;
  }
}

/**
 * Applies a suggestion to a deep-cloned rich-text document.
 * Resolves the target block by `blockIndex`, falling back to `anchor.blockId`
 * or `anchor.quote` lookup if prior edits shifted block positions.
 */
export function applySuggestionToDocument(
  document: RichTextDocument,
  suggestion: DocumentSuggestion,
): RichTextDocument {
  const cloned = structuredClone(document);
  const { anchor, operation, proposedText } = suggestion;

  let blockIndex = anchor.blockIndex ?? -1;
  if (anchor.blockId) {
    const byId = cloned.content.findIndex((node) => node.attrs?.id === anchor.blockId);
    if (byId !== -1) blockIndex = byId;
  }

  const target = cloned.content[blockIndex];
  if (!target) {
    throw new CommentsServiceError('Target block for suggestion no longer exists.', 409);
  }

  const currentText = extractNodePlainText(target);
  let from = anchor.from;
  let to = anchor.to;

  if (anchor.quote && currentText.slice(from, to) !== anchor.quote) {
    const relocated = currentText.indexOf(anchor.quote);
    if (relocated === -1) {
      throw new CommentsServiceError(
        'Document text changed since this suggestion was created; please review manually.',
        409,
      );
    }
    from = relocated;
    to = relocated + anchor.quote.length;
  }

  if (from < 0 || to < from || to > currentText.length) {
    throw new CommentsServiceError('Suggestion text range is out of bounds for the target block.', 409);
  }

  const replacement = operation === 'delete' ? '' : proposedText;
  const nextText =
    operation === 'insert'
      ? currentText.slice(0, from) + replacement + currentText.slice(from)
      : currentText.slice(0, from) + replacement + currentText.slice(to);

  target.content = nextText.length > 0 ? [{ type: 'text', text: nextText }] : [];
  return cloned;
}

export function extractNodePlainText(node: RichTextNode): string {
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  if (!Array.isArray(node.content)) return '';
  return node.content.map(extractNodePlainText).join('');
}

function normalizeTextBody(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new CommentsServiceError(`${label} cannot be empty.`, 400);
  }
  if (trimmed.length > 4000) {
    throw new CommentsServiceError(`${label} must be 4000 characters or fewer.`, 400);
  }
  return trimmed;
}

function validateAnchor(anchor: TextAnchor): TextAnchor {
  if (!Number.isInteger(anchor.from) || !Number.isInteger(anchor.to) || anchor.from < 0 || anchor.to < anchor.from) {
    throw new CommentsServiceError('Invalid text anchor range.', 400);
  }
  if (anchor.blockIndex !== undefined && (!Number.isInteger(anchor.blockIndex) || anchor.blockIndex < 0)) {
    throw new CommentsServiceError('Invalid blockIndex in text anchor.', 400);
  }
  return {
    ...(anchor.blockIndex !== undefined ? { blockIndex: anchor.blockIndex } : {}),
    ...(anchor.blockId ? { blockId: anchor.blockId } : {}),
    from: anchor.from,
    to: anchor.to,
    ...(anchor.quote !== undefined ? { quote: anchor.quote } : {}),
  };
}

function cloneComment(comment: DocumentComment): DocumentComment {
  return {
    ...comment,
    author: { ...comment.author },
    anchor: comment.anchor ? { ...comment.anchor } : null,
    resolvedBy: comment.resolvedBy ? { ...comment.resolvedBy } : null,
    replies: comment.replies.map((r) => ({ ...r, author: { ...r.author } })),
  };
}
