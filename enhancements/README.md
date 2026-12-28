# Collaborative Document Editor — Parallel Enhancements

This folder contains five self-contained, strictly-typed enhancements aligned with `.azure/project-plan.md`, built in an isolated `enhancements/` directory so it does not conflict with the base scaffolding in progress.

## Included Enhancements

| Enhancement | Core Module | UI Component |
|---|---|---|
| **Role-based sharing permissions** (`owner`, `editor`, `commenter`, `viewer` + share link policies + legacy `reviewer` normalization) | [permissions/rbac.ts](./permissions/rbac.ts) | [web/SharePermissionsPanel.tsx](./web/SharePermissionsPanel.tsx) |
| **Real-time collaboration indicators** (room presence, deterministic colors, cursors, typing/idle states, multi-tab deduplication) | [presence/presence-tracker.ts](./presence/presence-tracker.ts) | [web/CollaboratorPresenceBar.tsx](./web/CollaboratorPresenceBar.tsx) |
| **Commenting & suggestion mode** (threaded replies, resolve/reopen, anchored text ranges, accept/reject suggestions with quote relocation) | [comments/comments-service.ts](./comments/comments-service.ts) | [web/CommentsSuggestionsDrawer.tsx](./web/CommentsSuggestionsDrawer.tsx) |
| **Document version history** (throttled autosave snapshots, LCS line diffs, forward-only restore) | [versions/version-history.ts](./versions/version-history.ts) | [web/VersionHistoryPanel.tsx](./web/VersionHistoryPanel.tsx) |
| **Export to Markdown & PDF** (GFM Markdown serializer, XSS-safe print-ready HTML for Save-as-PDF) | [export/exporters.ts](./export/exporters.ts) | [web/ExportMenu.tsx](./web/ExportMenu.tsx) |

## Additional Artifacts

- **Database migration**: [migrations/001_enhancements.sql](./migrations/001_enhancements.sql) — idempotent PostgreSQL migration adding `document_share_links`, `document_versions`, `document_comments`, `document_comment_replies`, and `document_suggestions`, and extending `document_grants.role`.
- **Fastify route registrar**: [api/register-enhancement-routes.ts](./api/register-enhancement-routes.ts) — registers `/api/documents/:id/{permissions,grants/validate,presence,comments,suggestions,versions,export}`.
- **Styles**: [web/enhancements.css](./web/enhancements.css) — uses the CSS variables from `.azure/.preview-temp/theme.css`.

## Verification

Run the standalone enhancement test suite with Node 22+:

```powershell
node --experimental-strip-types --test enhancements/tests/enhancements.test.ts
```

## Integration Steps (after base scaffolding completes)

1. Apply `enhancements/migrations/001_enhancements.sql` after your base `users` / `documents` / `document_grants` migration.
2. Call `registerEnhancementRoutes(fastify, ctx)` in the API server bootstrap, passing your auth/document/grant store adapters plus shared `PresenceTracker`, `CommentsAndSuggestionsService`, and `VersionHistoryService` instances.
3. On WebSocket join/update/leave events, call `presence.join(...)`, `presence.update(...)`, and `presence.leave(...)`, checking `authorizeWebSocketAction(role, msg.type)` before accepting edits, comments, or suggestions.
4. Import the components from `enhancements/web/` and `enhancements/web/enhancements.css` into the editor view (or wrap their markup with Fluent UI v9 controls).
