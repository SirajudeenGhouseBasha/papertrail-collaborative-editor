import {
  AuthorizationError,
  getPermissionsForRole,
  requirePermission,
  validateGrantChange,
} from '../permissions/rbac.ts';
import type {
  CommentsAndSuggestionsService,
  CommentStatus,
  SuggestionOperation,
  SuggestionStatus,
} from '../comments/comments-service.ts';
import { CommentsServiceError } from '../comments/comments-service.ts';
import { exportDocument, type ExportFormat } from '../export/exporters.ts';
import type { PresenceTracker } from '../presence/presence-tracker.ts';
import type { VersionHistoryService } from '../versions/version-history.ts';
import type {
  BaseRole,
  DocumentRecord,
  InputRole,
  TextAnchor,
  UserSummary,
} from '../types.ts';

/**
 * Minimal structural Fastify-compatible types so this module plugs directly
 * into a Fastify instance without adding duplicate package dependencies.
 */
export interface RouteRequest {
  params: Record<string, string>;
  query?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
}

export interface RouteReply {
  code(statusCode: number): RouteReply;
  header(name: string, value: string): RouteReply;
  send(payload: unknown): unknown;
}

export interface RouteRegistrar {
  get(path: string, handler: (req: RouteRequest, reply: RouteReply) => Promise<unknown> | unknown): void;
  post(path: string, handler: (req: RouteRequest, reply: RouteReply) => Promise<unknown> | unknown): void;
  patch(path: string, handler: (req: RouteRequest, reply: RouteReply) => Promise<unknown> | unknown): void;
  delete(path: string, handler: (req: RouteRequest, reply: RouteReply) => Promise<unknown> | unknown): void;
}

export interface EnhancementRouteContext {
  getCurrentUser(req: RouteRequest): Promise<UserSummary | null>;
  getDocument(documentId: string): Promise<DocumentRecord | null>;
  saveDocument(document: DocumentRecord): Promise<void>;
  getUserRole(documentId: string, userId: string | null): Promise<BaseRole | null>;
  upsertGrant?(documentId: string, granteeId: string, role: BaseRole, grantedBy: string): Promise<void>;
  presence: PresenceTracker;
  comments: CommentsAndSuggestionsService;
  versions: VersionHistoryService;
}

function handleError(reply: RouteReply, err: unknown) {
  if (err instanceof AuthorizationError) {
    return reply.code(err.statusCode).send({ error: err.code, message: err.message });
  }
  if (err instanceof CommentsServiceError) {
    return reply.code(err.statusCode).send({ error: 'COMMENTS_ERROR', message: err.message });
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  return reply.code(500).send({ error: 'INTERNAL_ERROR', message });
}

export function registerEnhancementRoutes(app: RouteRegistrar, ctx: EnhancementRouteContext): void {
  // ---- Permissions summary ----
  app.get('/api/documents/:id/permissions', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      requirePermission(role, 'document:read', user?.id ?? null);
      return reply.code(200).send({
        documentId: req.params.id,
        role,
        permissions: getPermissionsForRole(role),
      });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/grants/validate', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const doc = await ctx.getDocument(req.params.id);
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Document not found.' });
      const actorRole = await ctx.getUserRole(doc.id, user.id);
      const targetUserId = String(req.body?.granteeId ?? '');
      const requestedRole = String(req.body?.role ?? '') as InputRole;
      const result = validateGrantChange({
        actorRole,
        actorId: user.id,
        targetUserId,
        documentOwnerId: doc.ownerId,
        requestedRole,
      });
      if (!result.ok) {
        return reply.code(result.statusCode).send({ error: 'INVALID_GRANT', message: result.reason });
      }
      if (ctx.upsertGrant) {
        await ctx.upsertGrant(doc.id, targetUserId, result.normalizedRole, user.id);
      }
      return reply.code(200).send({ ok: true, role: result.normalizedRole });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // ---- Presence snapshot ----
  app.get('/api/documents/:id/presence', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      requirePermission(role, 'document:read', user?.id ?? null);
      return reply.code(200).send(ctx.presence.getSnapshot(req.params.id));
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // ---- Comments ----
  app.get('/api/documents/:id/comments', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      const status = req.query?.status as CommentStatus | undefined;
      const items = ctx.comments.listComments({ documentId: req.params.id, role, status });
      return reply.code(200).send({ comments: items });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/comments', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const role = await ctx.getUserRole(req.params.id, user.id);
      const comment = ctx.comments.createComment({
        documentId: req.params.id,
        actor: user,
        role,
        body: String(req.body?.body ?? ''),
        anchor: (req.body?.anchor ?? null) as TextAnchor | null,
      });
      return reply.code(201).send({ comment });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/comments/:commentId/replies', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const role = await ctx.getUserRole(req.params.id, user.id);
      const comment = ctx.comments.addReply({
        documentId: req.params.id,
        commentId: req.params.commentId,
        actor: user,
        role,
        body: String(req.body?.body ?? ''),
      });
      return reply.code(201).send({ comment });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.patch('/api/documents/:id/comments/:commentId', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const role = await ctx.getUserRole(req.params.id, user.id);
      const status = (req.body?.status === 'resolved' ? 'resolved' : 'open') as CommentStatus;
      const comment = ctx.comments.setCommentStatus({
        documentId: req.params.id,
        commentId: req.params.commentId,
        actor: user,
        role,
        status,
      });
      return reply.code(200).send({ comment });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.delete('/api/documents/:id/comments/:commentId', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const role = await ctx.getUserRole(req.params.id, user.id);
      ctx.comments.deleteComment({
        documentId: req.params.id,
        commentId: req.params.commentId,
        actor: user,
        role,
      });
      return reply.code(204).send(null);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // ---- Suggestions ----
  app.get('/api/documents/:id/suggestions', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      const status = req.query?.status as SuggestionStatus | undefined;
      const suggestions = ctx.comments.listSuggestions({ documentId: req.params.id, role, status });
      return reply.code(200).send({ suggestions });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/suggestions', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const role = await ctx.getUserRole(req.params.id, user.id);
      const suggestion = ctx.comments.createSuggestion({
        documentId: req.params.id,
        actor: user,
        role,
        operation: String(req.body?.operation ?? 'replace') as SuggestionOperation,
        anchor: req.body?.anchor as TextAnchor,
        originalText: typeof req.body?.originalText === 'string' ? req.body.originalText : '',
        proposedText: typeof req.body?.proposedText === 'string' ? req.body.proposedText : '',
        rationale: typeof req.body?.rationale === 'string' ? req.body.rationale : '',
      });
      return reply.code(201).send({ suggestion });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/suggestions/:suggestionId/decision', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const doc = await ctx.getDocument(req.params.id);
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Document not found.' });
      const role = await ctx.getUserRole(doc.id, user.id);
      const decision = req.body?.decision === 'accept' ? 'accept' : 'reject';
      const result = ctx.comments.decideSuggestion({
        documentId: doc.id,
        suggestionId: req.params.suggestionId,
        actor: user,
        role,
        decision,
        document: decision === 'accept' ? doc.content : undefined,
      });

      if (decision === 'accept' && result.updatedDocument) {
        const updated: DocumentRecord = {
          ...doc,
          content: result.updatedDocument,
          revision: doc.revision + 1,
          updatedAt: new Date().toISOString(),
        };
        await ctx.saveDocument(updated);
        ctx.versions.recordSnapshot({
          document: updated,
          author: user,
          trigger: 'suggestion_accepted',
          summary: `Accepted suggestion from ${result.suggestion.author.displayName}`,
          force: true,
        });
        return reply.code(200).send({ suggestion: result.suggestion, document: updated });
      }

      return reply.code(200).send({ suggestion: result.suggestion });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // ---- Version history ----
  app.get('/api/documents/:id/versions', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      const versions = ctx.versions.listVersions({ documentId: req.params.id, role });
      return reply.code(200).send({ versions });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/versions', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const doc = await ctx.getDocument(req.params.id);
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Document not found.' });
      const role = await ctx.getUserRole(doc.id, user.id);
      requirePermission(role, 'document:edit', user.id);
      const snapshot = ctx.versions.recordSnapshot({
        document: doc,
        author: user,
        trigger: 'manual',
        summary: typeof req.body?.summary === 'string' ? req.body.summary : undefined,
        force: true,
      });
      return reply.code(201).send({ version: snapshot });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get('/api/documents/:id/versions/diff', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const role = await ctx.getUserRole(req.params.id, user?.id ?? null);
      const fromVersionId = req.query?.from;
      const toVersionId = req.query?.to;
      if (!fromVersionId || !toVersionId) {
        return reply.code(400).send({ error: 'BAD_REQUEST', message: 'Both `from` and `to` query params are required.' });
      }
      const diff = ctx.versions.diffVersions({
        documentId: req.params.id,
        fromVersionId,
        toVersionId,
        role,
      });
      if (!diff) return reply.code(404).send({ error: 'NOT_FOUND', message: 'One or both versions were not found.' });
      return reply.code(200).send({ diff });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post('/api/documents/:id/versions/:versionId/restore', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      if (!user) throw new AuthorizationError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' });
      const doc = await ctx.getDocument(req.params.id);
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Document not found.' });
      const role = await ctx.getUserRole(doc.id, user.id);
      const { restoredDocument, snapshot } = ctx.versions.restoreVersion({
        document: doc,
        targetVersionId: req.params.versionId,
        actor: user,
        role,
      });
      await ctx.saveDocument(restoredDocument);
      return reply.code(200).send({ document: restoredDocument, version: snapshot });
    } catch (err) {
      return handleError(reply, err);
    }
  });

  // ---- Export ----
  app.get('/api/documents/:id/export', async (req, reply) => {
    try {
      const user = await ctx.getCurrentUser(req);
      const doc = await ctx.getDocument(req.params.id);
      if (!doc) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Document not found.' });
      const role = await ctx.getUserRole(doc.id, user?.id ?? null);
      requirePermission(role, 'document:export', user?.id ?? null);

      const requested = req.query?.format === 'html-pdf' || req.query?.format === 'pdf' ? 'html-pdf' : 'markdown';
      const artifact = exportDocument(doc, requested as ExportFormat);
      return reply
        .code(200)
        .header('Content-Type', artifact.mimeType)
        .header('Content-Disposition', `attachment; filename="${artifact.filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(artifact.content);
    } catch (err) {
      return handleError(reply, err);
    }
  });
}
