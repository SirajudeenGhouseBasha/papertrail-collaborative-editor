import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AuthorizationError,
  authorizeWebSocketAction,
  hasPermission,
  normalizeRole,
  requirePermission,
  resolveEffectiveRole,
  validateGrantChange,
  validateRevokeGrant,
  type ShareLinkPolicy,
} from '../permissions/rbac.ts';
import {
  PresenceTracker,
  assignCollaboratorColor,
} from '../presence/presence-tracker.ts';
import {
  CommentsAndSuggestionsService,
  CommentsServiceError,
} from '../comments/comments-service.ts';
import {
  VersionHistoryService,
  computeVersionDiff,
  shouldCreateAutoSnapshot,
} from '../versions/version-history.ts';
import {
  documentToMarkdown,
  documentToPrintableHtml,
  exportDocument,
  sanitizeFilename,
} from '../export/exporters.ts';
import {
  registerEnhancementRoutes,
  type RouteRegistrar,
  type RouteReply,
  type RouteRequest,
} from '../api/register-enhancement-routes.ts';
import type { DocumentRecord, RichTextDocument, UserSummary } from '../types.ts';

const alice: UserSummary = { id: 'u-alice', displayName: 'Alice Owner' };
const bob: UserSummary = { id: 'u-bob', displayName: 'Bob Editor' };
const carol: UserSummary = { id: 'u-carol', displayName: 'Carol Commenter' };
const dave: UserSummary = { id: 'u-dave', displayName: 'Dave Viewer' };

function sampleDoc(revision = 1, text = 'Hello collaborative world'): DocumentRecord {
  const content: RichTextDocument = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1, id: 'h1' }, content: [{ type: 'text', text: 'Project Spec' }] },
      { type: 'paragraph', attrs: { id: 'p1' }, content: [{ type: 'text', text }] },
    ],
  };
  return {
    id: 'doc-1',
    ownerId: alice.id,
    title: 'Project Spec',
    content,
    revision,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:05:00.000Z',
  };
}

// ---------------------------------------------------------------------------
// 1. Role-based sharing permissions (RBAC)
// ---------------------------------------------------------------------------
test('RBAC: normalizes legacy reviewer role to commenter and enforces hierarchy', () => {
  assert.equal(normalizeRole('reviewer'), 'commenter');
  assert.equal(hasPermission('viewer', 'document:read'), true);
  assert.equal(hasPermission('viewer', 'document:comment'), false);
  assert.equal(hasPermission('viewer', 'document:edit'), false);

  assert.equal(hasPermission('commenter', 'document:comment'), true);
  assert.equal(hasPermission('commenter', 'document:suggest'), true);
  assert.equal(hasPermission('commenter', 'document:edit'), false);
  assert.equal(hasPermission('commenter', 'document:accept_suggestion'), false);

  assert.equal(hasPermission('editor', 'document:edit'), true);
  assert.equal(hasPermission('editor', 'document:accept_suggestion'), true);
  assert.equal(hasPermission('editor', 'document:restore_version'), true);
  assert.equal(hasPermission('editor', 'share:grant_role'), false);
  assert.equal(hasPermission('editor', 'document:delete'), false);

  assert.equal(hasPermission('owner', 'share:grant_role'), true);
  assert.equal(hasPermission('owner', 'document:delete'), true);
});

test('RBAC: resolves effective role from ownership, grants, and active share links', () => {
  const doc = sampleDoc();
  const activeLink: ShareLinkPolicy = {
    documentId: doc.id,
    token: 'secret-token-1234',
    visibility: 'authenticated',
    maxRole: 'commenter',
    expiresAt: '2027-01-01T00:00:00.000Z',
    createdBy: alice.id,
    createdAt: '2026-12-29T00:00:00.000Z',
    revokedAt: null,
  };

  assert.equal(
    resolveEffectiveRole({ userId: alice.id, document: doc, grants: [] }),
    'owner',
  );
  assert.equal(
    resolveEffectiveRole({
      userId: bob.id,
      document: doc,
      grants: [{ documentId: doc.id, granteeId: bob.id, role: 'editor', grantedBy: alice.id, createdAt: '', updatedAt: '' }],
      shareLink: activeLink,
      providedShareToken: activeLink.token,
      now: new Date('2026-12-29T01:00:00.000Z'),
    }),
    'editor',
  );
  assert.equal(
    resolveEffectiveRole({
      userId: dave.id,
      document: doc,
      grants: [],
      shareLink: activeLink,
      providedShareToken: activeLink.token,
      now: new Date('2026-12-29T01:00:00.000Z'),
    }),
    'commenter',
  );
  assert.equal(
    resolveEffectiveRole({
      userId: dave.id,
      document: doc,
      grants: [],
      shareLink: activeLink,
      providedShareToken: activeLink.token,
      now: new Date('2027-02-01T00:00:00.000Z'),
    }),
    null,
  );
});

test('RBAC: validates grant mutations and WebSocket action authorization', () => {
  assert.deepEqual(
    validateGrantChange({
      actorRole: 'editor',
      actorId: bob.id,
      targetUserId: carol.id,
      documentOwnerId: alice.id,
      requestedRole: 'editor',
    }).ok,
    false,
  );
  assert.deepEqual(
    validateGrantChange({
      actorRole: 'owner',
      actorId: alice.id,
      targetUserId: carol.id,
      documentOwnerId: alice.id,
      requestedRole: 'owner',
    }).ok,
    false,
  );
  assert.deepEqual(
    validateGrantChange({
      actorRole: 'owner',
      actorId: alice.id,
      targetUserId: carol.id,
      documentOwnerId: alice.id,
      requestedRole: 'reviewer',
    }),
    { ok: true, normalizedRole: 'commenter' },
  );
  assert.equal(
    validateRevokeGrant({ actorRole: 'owner', targetUserId: alice.id, documentOwnerId: alice.id }).ok,
    false,
  );
  assert.equal(authorizeWebSocketAction('viewer', 'doc:update'), false);
  assert.equal(authorizeWebSocketAction('commenter', 'suggestion:create'), true);
  assert.equal(authorizeWebSocketAction('commenter', 'suggestion:decide'), false);
  assert.equal(authorizeWebSocketAction('editor', 'suggestion:decide'), true);

  assert.throws(() => requirePermission(null, 'document:read', null), AuthorizationError);
});

// ---------------------------------------------------------------------------
// 2. Real-time collaboration indicators (Presence)
// ---------------------------------------------------------------------------
test('Presence: tracks rooms, multi-tab deduplication, idle and stale pruning', () => {
  let clock = Date.parse('2026-12-29T01:00:00.000Z');
  const tracker = new PresenceTracker({
    idleAfterMs: 10_000,
    staleAfterMs: 30_000,
    now: () => clock,
  });

  tracker.join({ documentId: 'doc-1', sessionId: 'tab-1', user: alice, role: 'owner' });
  tracker.join({ documentId: 'doc-1', sessionId: 'tab-2', user: alice, role: 'owner' });
  tracker.join({ documentId: 'doc-1', sessionId: 'tab-3', user: bob, role: 'editor' });

  tracker.update({
    documentId: 'doc-1',
    sessionId: 'tab-2',
    status: 'typing',
    cursor: { blockIndex: 1, anchor: 4, head: 4 },
  });

  assert.equal(assignCollaboratorColor(alice.id), assignCollaboratorColor(alice.id));

  const snapshot = tracker.getSnapshot('doc-1');
  assert.equal(snapshot.collaborators.length, 3);
  assert.equal(snapshot.users.length, 2);
  const aliceSummary = snapshot.users.find((u) => u.userId === alice.id);
  assert.equal(aliceSummary?.activeTabs, 2);
  assert.equal(aliceSummary?.status, 'typing');
  assert.deepEqual(aliceSummary?.cursor, { blockIndex: 1, anchor: 4, head: 4 });

  clock += 15_000;
  const idleEvents = tracker.pruneStale('doc-1');
  assert.equal(idleEvents.filter((e) => e.type === 'presence:update').length, 3);

  clock += 20_000;
  const staleEvents = tracker.pruneStale('doc-1');
  assert.equal(staleEvents.filter((e) => e.type === 'presence:leave').length, 3);
  assert.equal(tracker.getSnapshot('doc-1').users.length, 0);
  assert.deepEqual(tracker.getActiveRoomIds(), []);
});

// ---------------------------------------------------------------------------
// 3. Commenting & suggestion mode
// ---------------------------------------------------------------------------
test('Comments: threaded replies, resolve/reopen, and ownership checks', () => {
  const service = new CommentsAndSuggestionsService();
  assert.throws(
    () => service.createComment({ documentId: 'doc-1', actor: dave, role: 'viewer', body: 'Nope' }),
    AuthorizationError,
  );

  const comment = service.createComment({
    documentId: 'doc-1',
    actor: carol,
    role: 'commenter',
    body: 'Please clarify the launch date.',
    anchor: { blockIndex: 1, from: 6, to: 19, quote: 'collaborative' },
  });
  const withReply = service.addReply({
    documentId: 'doc-1',
    commentId: comment.id,
    actor: bob,
    role: 'editor',
    body: 'Updated to Q1.',
  });
  assert.equal(withReply.replies.length, 1);

  const resolved = service.setCommentStatus({
    documentId: 'doc-1',
    commentId: comment.id,
    actor: bob,
    role: 'editor',
    status: 'resolved',
  });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolvedBy?.id, bob.id);

  assert.throws(
    () => service.deleteComment({ documentId: 'doc-1', commentId: comment.id, actor: bob, role: 'editor' }),
    AuthorizationError,
  );
  service.deleteComment({ documentId: 'doc-1', commentId: comment.id, actor: alice, role: 'owner' });
  assert.equal(service.listComments({ documentId: 'doc-1', role: 'owner' }).length, 0);
});

test('Suggestions: commenter creates, editor accepts, quote relocation handles shifted text', () => {
  const service = new CommentsAndSuggestionsService();
  const doc = sampleDoc(1, 'Intro: Hello collaborative world!');

  const suggestion = service.createSuggestion({
    documentId: doc.id,
    actor: carol,
    role: 'commenter',
    operation: 'replace',
    anchor: { blockIndex: 1, blockId: 'p1', from: 0, to: 13, quote: 'collaborative' },
    originalText: 'collaborative',
    proposedText: 'real-time collaborative',
    rationale: 'Be more specific.',
  });

  assert.throws(
    () =>
      service.decideSuggestion({
        documentId: doc.id,
        suggestionId: suggestion.id,
        actor: carol,
        role: 'commenter',
        decision: 'accept',
        document: doc.content,
      }),
    AuthorizationError,
  );

  const accepted = service.decideSuggestion({
    documentId: doc.id,
    suggestionId: suggestion.id,
    actor: bob,
    role: 'editor',
    decision: 'accept',
    document: doc.content,
  });
  assert.equal(accepted.suggestion.status, 'accepted');
  assert.equal(
    accepted.updatedDocument?.content[1].content?.[0].text,
    'Intro: Hello real-time collaborative world!',
  );

  assert.throws(
    () =>
      service.decideSuggestion({
        documentId: doc.id,
        suggestionId: suggestion.id,
        actor: alice,
        role: 'owner',
        decision: 'reject',
      }),
    CommentsServiceError,
  );
});

// ---------------------------------------------------------------------------
// 4. Document version history & diffing
// ---------------------------------------------------------------------------
test('Versions: throttling policy, LCS diffing, and forward-only restore', () => {
  let step = 0;
  const timestamps = [
    '2026-12-29T01:00:00.000Z',
    '2026-12-29T01:01:00.000Z',
    '2026-12-29T01:02:00.000Z',
    '2026-12-29T01:08:00.000Z',
    '2026-12-29T01:09:00.000Z',
  ];
  const history = new VersionHistoryService(() => timestamps[step++] ?? timestamps[timestamps.length - 1]);

  const v1Doc = sampleDoc(1, 'Line one');
  const v1 = history.recordSnapshot({ document: v1Doc, author: alice, trigger: 'import' });
  assert.ok(v1);

  const v2Doc = sampleDoc(2, 'Line one updated');
  const throttled = history.recordSnapshot({ document: v2Doc, author: bob, trigger: 'autosave' });
  assert.equal(throttled, null);

  assert.equal(
    shouldCreateAutoSnapshot(v1, 11, Date.parse('2026-12-29T01:00:30.000Z')),
    true,
  );

  const v2 = history.recordSnapshot({ document: v2Doc, author: bob, trigger: 'manual', summary: 'Updated line' });
  assert.ok(v2);

  const diff = computeVersionDiff(v1, v2);
  assert.equal(diff.stats.added, 1);
  assert.equal(diff.stats.removed, 1);
  assert.equal(diff.stats.unchanged, 1);

  assert.throws(
    () =>
      history.restoreVersion({
        document: v2Doc,
        targetVersionId: v1.id,
        actor: dave,
        role: 'viewer',
      }),
    AuthorizationError,
  );

  const restored = history.restoreVersion({
    document: v2Doc,
    targetVersionId: v1.id,
    actor: bob,
    role: 'editor',
  });
  assert.equal(restored.restoredDocument.revision, 3);
  assert.equal(restored.restoredDocument.content.content[1].content?.[0].text, 'Line one');
  assert.equal(history.listVersions({ documentId: v1Doc.id, role: 'viewer' }).length, 3);
});

// ---------------------------------------------------------------------------
// 5. Export to Markdown & PDF-ready HTML
// ---------------------------------------------------------------------------
test('Export: renders rich-text JSON to Markdown and XSS-safe printable HTML', () => {
  const richDoc: RichTextDocument = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Q1 <Roadmap>' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'team', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' — visit ' },
          { type: 'text', text: 'docs', marks: [{ type: 'link', attrs: { href: 'https://example.com/a(b)' } }] },
          { type: 'text', text: ' and ' },
          { type: 'text', text: 'evil', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
        ],
      },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item one' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item two' }] }] },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'ts' },
        content: [{ type: 'text', text: 'const x = "<script>";' }],
      },
    ],
  };

  const md = documentToMarkdown('Q1 <Roadmap>', richDoc);
  assert.match(md, /^# Q1 <Roadmap>/);
  assert.match(md, /\*\*team\*\*/);
  assert.match(md, /\[docs\]\(https:\/\/example\.com\/a%28b%29\)/);
  assert.doesNotMatch(md, /javascript:/);
  assert.match(md, /- Item one\n- Item two/);
  assert.match(md, /```ts\nconst x = "<script>";\n```/);

  const html = documentToPrintableHtml({
    title: 'Q1 <Roadmap>',
    content: richDoc,
    revision: 4,
    updatedAt: '2026-12-29T00:00:00.000Z',
  });
  assert.match(html, /@media print/);
  assert.match(html, /&lt;Roadmap&gt;/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /javascript:alert/);

  const artifact = exportDocument(
    { title: 'My Report: Q1/2027!', content: richDoc, revision: 2, updatedAt: '2026-12-29T00:00:00.000Z' },
    'markdown',
  );
  assert.equal(sanitizeFilename('My Report: Q1/2027!'), 'my-report-q1-2027');
  assert.equal(artifact.filename, 'my-report-q1-2027.md');
  assert.equal(artifact.mimeType, 'text/markdown; charset=utf-8');
});

// ---------------------------------------------------------------------------
// 6. Fastify-compatible route registrar smoke test
// ---------------------------------------------------------------------------
test('Routes: registers and authorizes enhancement endpoints cleanly', async () => {
  const routes = new Map<string, (req: RouteRequest, reply: RouteReply) => Promise<unknown> | unknown>();
  const registrar: RouteRegistrar = {
    get: (p, h) => routes.set(`GET ${p}`, h),
    post: (p, h) => routes.set(`POST ${p}`, h),
    patch: (p, h) => routes.set(`PATCH ${p}`, h),
    delete: (p, h) => routes.set(`DELETE ${p}`, h),
  };

  let currentDoc = sampleDoc(1, 'Initial draft');
  const presence = new PresenceTracker();
  const comments = new CommentsAndSuggestionsService();
  const versions = new VersionHistoryService();
  versions.recordSnapshot({ document: currentDoc, author: alice, trigger: 'import' });

  registerEnhancementRoutes(registrar, {
    getCurrentUser: async (req) => (req.headers?.['x-user'] === 'dave' ? dave : alice),
    getDocument: async () => currentDoc,
    saveDocument: async (d) => {
      currentDoc = d;
    },
    getUserRole: async (_docId, userId) => (userId === alice.id ? 'owner' : userId === dave.id ? 'viewer' : null),
    presence,
    comments,
    versions,
  });

  function makeReply() {
    const state: { status: number; headers: Record<string, string>; body: unknown } = {
      status: 200,
      headers: {},
      body: undefined,
    };
    const reply: RouteReply = {
      code(statusCode) {
        state.status = statusCode;
        return reply;
      },
      header(name, value) {
        state.headers[name] = value;
        return reply;
      },
      send(payload) {
        state.body = payload;
        return state;
      },
    };
    return { reply, state };
  }

  const viewerExport = makeReply();
  await routes.get('GET /api/documents/:id/export')!(
    { params: { id: 'doc-1' }, query: { format: 'markdown' }, headers: { 'x-user': 'dave' } },
    viewerExport.reply,
  );
  assert.equal(viewerExport.state.status, 200);
  assert.match(String(viewerExport.state.body), /Initial draft/);
  assert.match(viewerExport.state.headers['Content-Disposition'], /attachment; filename="project-spec\.md"/);

  const viewerComment = makeReply();
  await routes.get('POST /api/documents/:id/comments')!(
    { params: { id: 'doc-1' }, body: { body: 'Should fail' }, headers: { 'x-user': 'dave' } },
    viewerComment.reply,
  );
  assert.equal(viewerComment.state.status, 403);
});
