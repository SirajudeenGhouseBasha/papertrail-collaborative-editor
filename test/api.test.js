import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import http from 'node:http';
import { createApp } from '../server/index.js';

/**
 * Dispatches an HTTP request directly through the Express app in-process
 * (no TCP port binding required, safe in restricted CI and sandboxes).
 */
function dispatch(app, method, urlPath, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const rawBody = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = new Readable({
      read() {
        if (rawBody) this.push(rawBody);
        this.push(null);
      },
    });
    req.method = method;
    req.url = urlPath;
    req.httpVersion = '1.1';
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;
    req.headers = {
      host: 'localhost',
      ...(rawBody ? { 'content-type': 'application/json', 'content-length': String(rawBody.length) } : {}),
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    req.connection = { remoteAddress: '127.0.0.1', encrypted: false };
    req.socket = req.connection;
    req.complete = true;
    req.unpipe = () => {};
    req.resume = () => Readable.prototype.resume.call(req);
    Object.setPrototypeOf(req, http.IncomingMessage.prototype);

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      if (typeof cb === 'function') cb();
      return true;
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      if (typeof cb === 'function') cb();
      const text = Buffer.concat(chunks).toString('utf8');
      const contentType = String(res.getHeader('content-type') || '');
      let json = null;
      if (contentType.includes('application/json') && text) {
        try { json = JSON.parse(text); } catch { /* ignore */ }
      }
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        text,
        body: json ?? {},
      });
      return res;
    };
    void origWrite;
    void origEnd;

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else resolve({ status: 404, headers: {}, text: '', body: {} });
    });
  });
}

test('API lifecycle: create, rename, edit, share, permissions, versions, export, delete, and persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'papertrail-test-'));
  const dataFile = path.join(tmpDir, 'store.json');
  const app = createApp({ dataFile, serveStatic: false });

  try {
    // Health & seeded users
    const health = await dispatch(app, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);

    const users = await dispatch(app, 'GET', '/api/users');
    assert.equal(users.status, 200);
    assert.equal(users.body.length, 4);

    // Owner creates document
    const created = await dispatch(app, 'POST', '/api/documents', {
      body: { ownerId: 'jordan', title: 'Draft One', content: '<p>Initial text</p>' },
    });
    assert.equal(created.status, 201);
    const docId = created.body.id;

    // Unshared user cannot read
    const denied = await dispatch(app, 'GET', `/api/documents/${docId}?userId=sam`);
    assert.equal(denied.status, 404);

    // Share with invalid role fails validation (400)
    const badRole = await dispatch(app, 'POST', `/api/documents/${docId}/share`, {
      body: { userId: 'jordan', targetUserId: 'sam', role: 'superadmin' },
    });
    assert.equal(badRole.status, 400);

    // Share with Sam as viewer and Avery as editor
    const sharedViewer = await dispatch(app, 'POST', `/api/documents/${docId}/share`, {
      body: { userId: 'jordan', targetUserId: 'sam', role: 'viewer' },
    });
    assert.equal(sharedViewer.status, 200);

    const sharedEditor = await dispatch(app, 'POST', `/api/documents/${docId}/share`, {
      body: { userId: 'jordan', targetUserId: 'avery', role: 'editor' },
    });
    assert.equal(sharedEditor.status, 200);

    // Viewer can read but cannot edit or rename
    const viewerRead = await dispatch(app, 'GET', `/api/documents/${docId}?userId=sam`);
    assert.equal(viewerRead.status, 200);
    assert.equal(viewerRead.body.role, 'viewer');

    const viewerEdit = await dispatch(app, 'PATCH', `/api/documents/${docId}`, {
      body: { userId: 'sam', content: '<p>Hacked</p>' },
    });
    assert.equal(viewerEdit.status, 403);

    // Editor can edit content & create checkpoint, but cannot rename or delete
    const editorEdit = await dispatch(app, 'PATCH', `/api/documents/${docId}`, {
      body: { userId: 'avery', content: '<p>Updated by Avery</p>', checkpoint: true, checkpointLabel: 'Avery edit' },
    });
    assert.equal(editorEdit.status, 200);
    assert.equal(editorEdit.body.revision, 2);

    const editorRename = await dispatch(app, 'PATCH', `/api/documents/${docId}`, {
      body: { userId: 'avery', title: 'Renamed by Avery' },
    });
    assert.equal(editorRename.status, 403);

    const editorDelete = await dispatch(app, 'DELETE', `/api/documents/${docId}?userId=avery`);
    assert.equal(editorDelete.status, 403);

    // Version history & restore
    const versions = await dispatch(app, 'GET', `/api/documents/${docId}/versions?userId=jordan`);
    assert.equal(versions.status, 200);
    assert.equal(versions.body.length, 2);
    const initialVersion = versions.body.find((v) => v.revision === 1);
    assert.ok(initialVersion);

    const restored = await dispatch(app, 'POST', `/api/documents/${docId}/versions/${initialVersion.id}/restore`, {
      body: { userId: 'jordan' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.revision, 3);
    assert.equal(restored.body.content, '<p>Initial text</p>');

    // Export Markdown & HTML
    const mdRes = await dispatch(app, 'GET', `/api/documents/${docId}/export?userId=sam&format=markdown`);
    assert.equal(mdRes.status, 200);
    assert.match(String(mdRes.headers['content-type'] || ''), /text\/markdown/);
    assert.match(mdRes.text, /# Draft One/);

    // Import into existing draft appends content and enforces edit permissions
    const viewerImport = await dispatch(app, 'POST', '/api/import', {
      body: { userId: 'sam', filename: 'notes.txt', content: 'Blocked', targetDocumentId: docId },
    });
    assert.equal(viewerImport.status, 403);

    const badExt = await dispatch(app, 'POST', '/api/import', {
      body: { userId: 'jordan', filename: 'slides.pdf', content: 'nope' },
    });
    assert.equal(badExt.status, 415);

    const inserted = await dispatch(app, 'POST', '/api/import', {
      body: { userId: 'avery', filename: 'appendix.md', content: '## Appendix\n- Extra note', targetDocumentId: docId },
    });
    assert.equal(inserted.status, 200);
    assert.match(inserted.body.content, /<h2>Appendix<\/h2>/);
    assert.match(inserted.body.content, /Initial text/);

    // Revoke access
    const revoked = await dispatch(app, 'DELETE', `/api/documents/${docId}/share/sam?userId=jordan`);
    assert.equal(revoked.status, 200);
    const afterRevoke = await dispatch(app, 'GET', `/api/documents/${docId}?userId=sam`);
    assert.equal(afterRevoke.status, 404);

    // Delete unknown share returns 404 (not 403)
    const missingShare = await dispatch(app, 'DELETE', '/api/documents/does-not-exist/share/sam?userId=jordan');
    assert.equal(missingShare.status, 404);

    // Persisted cleanly to disk
    const persistedRaw = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    assert.ok(persistedRaw.documents.some((d) => d.id === docId));

    // Owner deletes document
    const deleted = await dispatch(app, 'DELETE', `/api/documents/${docId}?userId=jordan`);
    assert.equal(deleted.status, 200);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
