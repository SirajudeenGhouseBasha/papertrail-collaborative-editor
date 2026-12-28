import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DATA_FILE,
  readStore,
  writeStore,
  getUser,
  roleFor,
  visibleDocuments,
  hydrateDocument,
  canEdit,
  createDocument,
  recordVersion,
  listVersions,
} from './store.js';
import {
  escapeHtml,
  htmlToMarkdown,
  parseImport,
  sanitizeFilename,
  sanitizeHtml,
} from './document-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const VALID_SHARE_ROLES = new Set(['editor', 'viewer']);

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

function authUser(store, userId) {
  return userId ? getUser(store, String(userId)) : null;
}

function findDoc(store, id) {
  return store.documents.find((document) => document.id === id) || null;
}

export function createApp({ dataFile = DEFAULT_DATA_FILE, serveStatic = true } = {}) {
  const app = express();
  app.use(express.json({ limit: '7mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/users', (_req, res) => res.json(readStore(dataFile).users));

  app.get('/api/documents', (req, res) => {
    const store = readStore(dataFile);
    if (!authUser(store, req.query.userId)) return fail(res, 401, 'Choose a workspace user first.');
    return res.json(visibleDocuments(store, String(req.query.userId)));
  });

  app.get('/api/documents/:id', (req, res) => {
    const store = readStore(dataFile);
    const document = findDoc(store, req.params.id);
    const user = authUser(store, req.query.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    return res.json(hydrateDocument(store, document, user.id));
  });

  app.post('/api/documents', (req, res) => {
    const store = readStore(dataFile);
    const owner = authUser(store, req.body?.ownerId);
    if (!owner) return fail(res, 401, 'Choose a workspace user first.');
    const document = createDocument(store, {
      ownerId: owner.id,
      title: req.body?.title,
      content: req.body?.content,
    });
    writeStore(store, dataFile);
    return res.status(201).json(hydrateDocument(store, document, owner.id));
  });

  app.patch('/api/documents/:id', (req, res) => {
    const store = readStore(dataFile);
    const document = findDoc(store, req.params.id);
    const user = authUser(store, req.body?.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    const role = roleFor(document, user.id);
    if (req.body.title !== undefined && role !== 'owner') {
      return fail(res, 403, 'Only owners can rename documents.');
    }
    if ((req.body.content !== undefined || req.body.title !== undefined) && !canEdit(role)) {
      return fail(res, 403, 'You have view-only access to this document.');
    }
    if (req.body.title !== undefined) {
      document.title = String(req.body.title).trim().slice(0, 120) || 'Untitled document';
    }
    if (req.body.content !== undefined) {
      document.content = sanitizeHtml(req.body.content);
    }
    document.revision += 1;
    document.updatedAt = new Date().toISOString();
    document.updatedBy = user.id;
    recordVersion(document, user.id, req.body.checkpointLabel || 'Auto-saved', {
      force: Boolean(req.body.checkpoint),
    });
    writeStore(store, dataFile);
    return res.json(hydrateDocument(store, document, user.id));
  });

  app.delete('/api/documents/:id', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.query.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    if (document.ownerId !== user.id) return fail(res, 403, 'Only the document owner can delete this document.');
    store.documents = store.documents.filter((item) => item.id !== document.id);
    writeStore(store, dataFile);
    return res.json({ ok: true, id: document.id });
  });

  app.post('/api/documents/:id/share', (req, res) => {
    const store = readStore(dataFile);
    const owner = authUser(store, req.body?.userId);
    if (!owner) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, owner.id)) return fail(res, 404, 'Document not found.');
    if (document.ownerId !== owner.id) return fail(res, 403, 'Only the document owner can manage sharing.');
    const target = getUser(store, req.body?.targetUserId);
    if (!target || target.id === owner.id) return fail(res, 400, 'Choose another workspace user.');
    if (!VALID_SHARE_ROLES.has(req.body?.role)) {
      return fail(res, 400, 'Share role must be "editor" or "viewer".');
    }
    const existing = document.grants.find((grant) => grant.userId === target.id);
    if (existing) existing.role = req.body.role;
    else document.grants.push({ userId: target.id, role: req.body.role, grantedAt: new Date().toISOString() });
    document.updatedAt = new Date().toISOString();
    writeStore(store, dataFile);
    return res.json(hydrateDocument(store, document, owner.id));
  });

  app.delete('/api/documents/:id/share/:targetId', (req, res) => {
    const store = readStore(dataFile);
    const owner = authUser(store, req.query.userId);
    if (!owner) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, owner.id)) return fail(res, 404, 'Document not found.');
    if (document.ownerId !== owner.id) return fail(res, 403, 'Only the document owner can manage sharing.');
    document.grants = document.grants.filter((grant) => grant.userId !== req.params.targetId);
    document.updatedAt = new Date().toISOString();
    writeStore(store, dataFile);
    return res.json(hydrateDocument(store, document, owner.id));
  });

  app.get('/api/documents/:id/versions', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.query.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    return res.json(listVersions(store, document));
  });

  app.post('/api/documents/:id/versions', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.body?.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    if (!canEdit(roleFor(document, user.id))) return fail(res, 403, 'You have view-only access to this document.');
    const snapshot = recordVersion(document, user.id, req.body?.label || 'Saved checkpoint', { force: true });
    writeStore(store, dataFile);
    return res.status(201).json({ snapshot, versions: listVersions(store, document) });
  });

  app.post('/api/documents/:id/versions/:versionId/restore', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.body?.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    if (!canEdit(roleFor(document, user.id))) return fail(res, 403, 'You have view-only access to this document.');
    const target = (document.versions || []).find((v) => v.id === req.params.versionId);
    if (!target) return fail(res, 404, 'Version not found.');
    document.title = target.title;
    document.content = sanitizeHtml(target.content);
    document.revision += 1;
    document.updatedAt = new Date().toISOString();
    document.updatedBy = user.id;
    recordVersion(document, user.id, `Restored from rev ${target.revision}`, { force: true });
    writeStore(store, dataFile);
    return res.json(hydrateDocument(store, document, user.id));
  });

  app.get('/api/documents/:id/export', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.query.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    const document = findDoc(store, req.params.id);
    if (!document || !roleFor(document, user.id)) return fail(res, 404, 'Document not found.');
    const safeName = sanitizeFilename(document.title);
    const format = String(req.query.format || 'markdown').toLowerCase();
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (format === 'html' || format === 'pdf') {
      const updated = new Date(document.updatedAt).toISOString().slice(0, 10);
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(document.title)}</title>
<style>
  @page { size: A4; margin: 20mm 18mm; }
  body { font: 14px/1.65 "Segoe UI", system-ui, sans-serif; color: #17243b; max-width: 760px; margin: 0 auto; padding: 32px 24px; }
  header { border-bottom: 1px solid #dce3ee; margin-bottom: 24px; padding-bottom: 12px; }
  h1 { margin: 0 0 4px; font-size: 26px; }
  .meta { color: #63718a; font-size: 12px; margin: 0; }
  blockquote { border-left: 3px solid #3569d4; color: #63718a; padding: 2px 14px; margin-left: 0; }
  pre { background: #f5f7fb; border: 1px solid #dce3ee; border-radius: 6px; padding: 12px; overflow-x: auto; }
  @media print { body { max-width: none; padding: 0; } }
</style>
</head>
<body>
<article>
<header><h1>${escapeHtml(document.title)}</h1><p class="meta">Revision ${document.revision} &middot; Updated ${updated}</p></header>
<main>${sanitizeHtml(document.content)}</main>
</article>
</body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.html"`);
      return res.send(html);
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.md"`);
    return res.send(htmlToMarkdown(document.title, document.content));
  });

  app.post('/api/import', (req, res) => {
    const store = readStore(dataFile);
    const user = authUser(store, req.body?.userId);
    if (!user) return fail(res, 401, 'Choose a workspace user first.');
    try {
      const filename = String(req.body?.filename || '');
      const encoding = req.body?.encoding === 'base64' ? 'base64' : 'utf8';
      const content = parseImport(filename, req.body?.content, encoding);
      const targetId = req.body?.targetDocumentId;

      if (targetId) {
        const targetDoc = findDoc(store, String(targetId));
        if (!targetDoc || !roleFor(targetDoc, user.id)) return fail(res, 404, 'Document not found.');
        if (!canEdit(roleFor(targetDoc, user.id))) {
          return fail(res, 403, 'You have view-only access to this document.');
        }
        const existing = targetDoc.content === '<p><br></p>' ? '' : targetDoc.content;
        targetDoc.content = sanitizeHtml(existing ? `${existing}<hr>${content}` : content);
        targetDoc.revision += 1;
        targetDoc.updatedAt = new Date().toISOString();
        targetDoc.updatedBy = user.id;
        recordVersion(targetDoc, user.id, `Inserted ${filename.slice(0, 40)}`, { force: true });
        writeStore(store, dataFile);
        return res.json(hydrateDocument(store, targetDoc, user.id));
      }

      const title = filename.replace(/\.(txt|md|markdown|docx)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Imported document';
      const document = createDocument(store, {
        ownerId: user.id,
        title,
        content,
        sourceLabel: `Imported ${filename.slice(0, 40)}`,
      });
      writeStore(store, dataFile);
      return res.status(201).json(hydrateDocument(store, document, user.id));
    } catch (error) {
      return fail(res, error.status || 400, error.message);
    }
  });

  if (serveStatic) {
    const dist = path.join(here, '..', 'dist');
    app.use(express.static(dist));
    app.get('*', (_req, res, next) => {
      if (_req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(dist, 'index.html'), (error) => error && next());
    });
  }

  return app;
}

const app = createApp();
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log(`Papertrail API listening on http://localhost:${port}`));
}

export { app };
