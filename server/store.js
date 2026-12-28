import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { sanitizeHtml, previewText } from './document-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.join(here, '..', 'data');
export const DEFAULT_DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(defaultDataDir, 'store.json');

const MAX_VERSIONS_PER_DOC = 30;

const seedContent = `<p><strong>Make teamwork feel effortless.</strong></p><p>Ideas start in conversations, take shape in drafts, and get better when the right people can contribute at the right moment.</p><h2>What we’re focusing on</h2><ul><li><strong>Start quickly.</strong> Create a document without breaking your flow.</li><li><strong>Work together.</strong> See who has access and keep everyone up to date.</li><li><strong>Share with confidence.</strong> Invite reviewers with clear roles.</li></ul><p><em>North star:</em> make the shared document the clearest place for a team’s thinking to come together.</p>`;

function initialState() {
  const now = new Date().toISOString();
  return {
    users: [
      { id: 'jordan', displayName: 'Jordan Miller', email: 'jordan@papertrail.local', initials: 'JM', color: 'purple' },
      { id: 'avery', displayName: 'Avery Chen', email: 'avery@papertrail.local', initials: 'AC', color: 'blue' },
      { id: 'sam', displayName: 'Sam Rivera', email: 'sam@papertrail.local', initials: 'SR', color: 'coral' },
      { id: 'taylor', displayName: 'Taylor Reed', email: 'taylor@papertrail.local', initials: 'TR', color: 'gold' },
    ],
    documents: [{
      id: 'q3-brief',
      ownerId: 'jordan',
      title: 'Q3 Product Brief',
      content: seedContent,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: 'jordan',
      grants: [{ userId: 'avery', role: 'editor', grantedAt: now }],
      versions: [{
        id: 'q3-brief-v1',
        revision: 1,
        title: 'Q3 Product Brief',
        content: seedContent,
        authorId: 'jordan',
        label: 'Initial version',
        createdAt: now,
      }],
    }],
  };
}

function ensureStore(dataFile = DEFAULT_DATA_FILE) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, JSON.stringify(initialState(), null, 2));
  }
}

export function readStore(dataFile = DEFAULT_DATA_FILE) {
  ensureStore(dataFile);
  const store = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  // Backfill optional fields cleanly for pre-existing local store files.
  for (const doc of store.documents) {
    if (!Array.isArray(doc.grants)) doc.grants = [];
    if (!Array.isArray(doc.versions)) doc.versions = [];
    if (!doc.updatedBy) doc.updatedBy = doc.ownerId;
  }
  return store;
}

export function writeStore(store, dataFile = DEFAULT_DATA_FILE) {
  ensureStore(dataFile);
  const temp = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(store, null, 2));
  fs.renameSync(temp, dataFile);
}

export function getUser(store, userId) {
  return store.users.find((user) => user.id === userId) || null;
}

export function roleFor(document, userId) {
  if (!document || !userId) return null;
  if (document.ownerId === userId) return 'owner';
  return document.grants.find((grant) => grant.userId === userId)?.role || null;
}

export function visibleDocuments(store, userId) {
  return store.documents
    .filter((document) => roleFor(document, userId))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .map((document) => ({
      id: document.id,
      title: document.title,
      ownerId: document.ownerId,
      ownerName: getUser(store, document.ownerId)?.displayName || 'Unknown',
      updatedByName: getUser(store, document.updatedBy || document.ownerId)?.displayName || 'Unknown',
      role: roleFor(document, userId),
      updatedAt: document.updatedAt,
      preview: previewText(document.content),
      revision: document.revision,
    }));
}

export function hydrateDocument(store, document, userId) {
  return {
    id: document.id,
    ownerId: document.ownerId,
    title: document.title,
    content: document.content,
    revision: document.revision,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    updatedBy: document.updatedBy || document.ownerId,
    updatedByName: getUser(store, document.updatedBy || document.ownerId)?.displayName || 'Unknown',
    role: roleFor(document, userId),
    owner: getUser(store, document.ownerId),
    versionCount: Array.isArray(document.versions) ? document.versions.length : 0,
    grants: document.grants.map((grant) => ({ ...grant, user: getUser(store, grant.userId) })),
  };
}

export function canEdit(role) { return role === 'owner' || role === 'editor'; }

export function recordVersion(document, authorId, label = 'Saved snapshot', { force = false } = {}) {
  if (!Array.isArray(document.versions)) document.versions = [];
  const latest = document.versions[document.versions.length - 1];
  if (!force && latest) {
    const unchanged = latest.content === document.content && latest.title === document.title;
    if (unchanged) return null;
    const elapsedMs = Date.now() - new Date(latest.createdAt).getTime();
    if (elapsedMs < 60_000 && document.revision - latest.revision < 5) return null;
  }
  const snapshot = {
    id: randomUUID(),
    revision: document.revision,
    title: document.title,
    content: document.content,
    authorId,
    label: String(label || 'Saved snapshot').trim().slice(0, 80),
    createdAt: new Date().toISOString(),
  };
  document.versions.push(snapshot);
  if (document.versions.length > MAX_VERSIONS_PER_DOC) {
    document.versions = document.versions.slice(-MAX_VERSIONS_PER_DOC);
  }
  return snapshot;
}

export function listVersions(store, document) {
  return (document.versions || [])
    .slice()
    .sort((a, b) => b.revision - a.revision)
    .map((version) => ({
      id: version.id,
      revision: version.revision,
      title: version.title,
      label: version.label,
      authorId: version.authorId,
      authorName: getUser(store, version.authorId)?.displayName || 'Unknown',
      preview: previewText(version.content),
      createdAt: version.createdAt,
    }));
}

export function createDocument(store, { ownerId, title = 'Untitled document', content = '<p><br></p>', sourceLabel = 'Created' }) {
  const now = new Date().toISOString();
  const safeContent = sanitizeHtml(content);
  const safeTitle = String(title || '').trim().slice(0, 120) || 'Untitled document';
  const document = {
    id: randomUUID(),
    ownerId,
    title: safeTitle,
    content: safeContent,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    updatedBy: ownerId,
    grants: [],
    versions: [{
      id: randomUUID(),
      revision: 1,
      title: safeTitle,
      content: safeContent,
      authorId: ownerId,
      label: sourceLabel,
      createdAt: now,
    }],
  };
  store.documents.push(document);
  return document;
}
