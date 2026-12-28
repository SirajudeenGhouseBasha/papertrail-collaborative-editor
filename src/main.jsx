import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const api = async (path, options = {}) => {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Something went wrong.');
  return body;
};

const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const comma = result.indexOf(',');
    resolve(comma >= 0 ? result.slice(comma + 1) : result);
  };
  reader.onerror = () => reject(new Error('Could not read the selected file.'));
  reader.readAsDataURL(file);
});

const Icon = ({ name, size = 18 }) => {
  const paths = {
    file: <><path d="M6.5 3.5h7l4 4v13h-11v-17Z" /><path d="M13.5 3.8v4h3.8M9 12h6M9 15.5h4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3.75 19v-1.1A4.9 4.9 0 0 1 8.65 13h.7a4.9 4.9 0 0 1 4.9 4.9V19M16 5.4a3 3 0 0 1 0 5.8m1.3 2.1a4.4 4.4 0 0 1 3 4.2V19" /></>,
    share: <><circle cx="6.5" cy="16.5" r="2.5" /><circle cx="16.5" cy="5.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /><path d="m8.8 15.3 5.4-2.7M8.8 8.2l5.4 2.7" /></>,
    upload: <><path d="M12 15V4m0 0L8 8m4-4 4 4" /><path d="M5 14v4.5h14V14" /></>,
    download: <><path d="M12 4v11m0 0-4-4m4 4 4-4" /><path d="M5 14v4.5h14V14" /></>,
    history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" /><path d="M3.5 3.5v5h5" /><path d="M12 7.5v5l3 2" /></>,
    trash: <><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M7 6.5l1 13h8l1-13" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    save: <><path d="M5 4.5h11l3 3V19.5H5v-15Z" /><path d="M8.5 4.5v5h7v-5M8.5 19.5v-5h7v5" /></>,
    undo: <><path d="M9 7 4 12l5 5" /><path d="M4 12h10a6 6 0 0 1 6 6v1" /></>,
    redo: <><path d="m15 7 5 5-5 5" /><path d="M20 12H10a6 6 0 0 0-6 6v1" /></>,
    strike: <><path d="M16 7.5c-.5-1.6-2-2.5-4-2.5-2.2 0-3.8 1.2-3.8 2.9 0 1.4 1 2.2 2.9 2.7" /><path d="M4 12h16" /><path d="M8 16.5c.6 1.7 2.2 2.5 4.2 2.5 2.3 0 4-1.2 4-3 0-1.1-.6-2-1.9-2.5" /></>,
    alignLeft: <><path d="M4 6h16M4 10h10M4 14h16M4 18h12" /></>,
    alignCenter: <><path d="M4 6h16M7 10h10M4 14h16M6 18h12" /></>,
    alignRight: <><path d="M4 6h16M10 10h10M4 14h16M8 18h12" /></>,
    bulletList: <><circle cx="5" cy="7" r="1.2" fill="currentColor" /><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="5" cy="17" r="1.2" fill="currentColor" /><path d="M9.5 7H20M9.5 12H20M9.5 17H20" /></>,
    orderedList: <><path d="M4 6h1.5v4M4 10h3M4 14.5c0-.8.7-1.5 1.5-1.5S7 13.7 7 14.5c0 1.2-3 2-3 3.5h3M9.5 7H20M9.5 12H20M9.5 17H20" /></>,
    quote: <><path d="M5 6h4v5a3 3 0 0 1-3 3H5M14 6h4v5a3 3 0 0 1-3 3h-1" /></>,
    hr: <><path d="M4 12h16" /></>,
    link: <><path d="M10 14a4 4 0 0 1 0-5.7l2.3-2.3a4 4 0 0 1 5.7 5.7l-1.3 1.3" /><path d="M14 10a4 4 0 0 1 0 5.7L11.7 18A4 4 0 0 1 6 12.3L7.3 11" /></>,
    clear: <><path d="M6 19 18 5M7 5h12l-2.5 5M5 19h7" /></>,
    highlight: <><path d="m14.5 4.5 5 5-9.2 9.2H5.3v-5l9.2-9.2Z" /><path d="M4 20h16" /></>,
    copy: <><rect x="8" y="8" width="11" height="12" rx="2" /><path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
    search: <><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></>,
    edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
};

const relativeTime = (value) => {
  if (!value) return 'just now';
  const seconds = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hr ago`;
  if (seconds < 604800) return `${Math.round(seconds / 86400)} days ago`;
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const roleLabel = (role) => {
  if (role === 'owner') return 'Owner';
  if (role === 'editor') return 'Can edit';
  return 'Can view';
};

function App() {
  const [users, setUsers] = useState([]);
  const [currentUserId, setCurrentUserId] = useState(localStorage.getItem('papertrail-user') || 'jordan');
  const [documents, setDocuments] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'shared'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [document, setDocument] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [contentSyncKey, setContentSyncKey] = useState(0);

  const pendingSaveRef = useRef(null);
  const saveTimerRef = useRef(null);
  const saveSeqRef = useRef(0);

  const showNotice = useCallback((message) => {
    setNotice(message);
    window.setTimeout(() => setNotice((prev) => (prev === message ? '' : prev)), 3200);
  }, []);

  const loadDocuments = useCallback(async (userId = currentUserId, preferId = selectedId) => {
    setLoading(true);
    setError('');
    try {
      const next = await api(`/api/documents?userId=${encodeURIComponent(userId)}`);
      setDocuments(next);
      const id = next.some((item) => item.id === preferId) ? preferId : next[0]?.id || null;
      setSelectedId(id);
      return next;
    } catch (err) {
      setError(err.message);
      return [];
    } finally {
      setLoading(false);
    }
  }, [currentUserId, selectedId]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    const seq = ++saveSeqRef.current;
    setSaving(true);
    try {
      const updated = await api(`/api/documents/${pending.docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...pending.patch, userId: pending.userId }),
      });
      if (seq === saveSeqRef.current) {
        setDirty(false);
        setDocument((prev) => (prev && prev.id === updated.id ? { ...updated, content: prev.content } : prev));
      }
      setDocuments((items) => items.map((item) => (
        item.id === updated.id
          ? {
            ...item,
            title: updated.title,
            updatedAt: updated.updatedAt,
            updatedByName: updated.updatedByName,
            revision: updated.revision,
          }
          : item
      )));
    } catch (err) {
      setError(err.message);
    } finally {
      if (seq === saveSeqRef.current) setSaving(false);
    }
  }, []);

  const scheduleSave = useCallback((docId, userId, patch, immediate = false) => {
    pendingSaveRef.current = {
      docId,
      userId,
      patch: { ...(pendingSaveRef.current?.docId === docId ? pendingSaveRef.current.patch : {}), ...patch },
    };
    setDirty(true);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    if (immediate) {
      flushPendingSave();
      return;
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushPendingSave();
    }, 450);
  }, [flushPendingSave]);

  useEffect(() => {
    api('/api/users').then(setUsers).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    localStorage.setItem('papertrail-user', currentUserId);
    setHistoryOpen(false);
    setShareOpen(false);
    flushPendingSave().then(() => loadDocuments(currentUserId, null));
  }, [currentUserId]);

  useEffect(() => {
    if (!selectedId) {
      setDocument(null);
      return;
    }
    let cancelled = false;
    api(`/api/documents/${selectedId}?userId=${encodeURIComponent(currentUserId)}`)
      .then((loaded) => {
        if (!cancelled) {
          setDocument(loaded);
          setDirty(false);
          setContentSyncKey((k) => k + 1);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => { cancelled = true; };
  }, [selectedId, currentUserId]);

  const selectDocument = async (nextId) => {
    if (nextId === selectedId) return;
    await flushPendingSave();
    setSelectedId(nextId);
  };

  const createDocument = async () => {
    try {
      await flushPendingSave();
      const created = await api('/api/documents', {
        method: 'POST',
        body: JSON.stringify({ ownerId: currentUserId }),
      });
      setDocument(created);
      setSelectedId(created.id);
      setContentSyncKey((k) => k + 1);
      await loadDocuments(currentUserId, created.id);
      showNotice('Created new document.');
    } catch (err) {
      setError(err.message);
    }
  };

  const duplicateDocument = async () => {
    if (!document) return;
    await flushPendingSave();
    try {
      const copy = await api('/api/documents', {
        method: 'POST',
        body: JSON.stringify({
          ownerId: currentUserId,
          title: `${document.title} (Copy)`,
          content: document.content,
        }),
      });
      setDocument(copy);
      setSelectedId(copy.id);
      setContentSyncKey((k) => k + 1);
      await loadDocuments(currentUserId, copy.id);
      showNotice(`Duplicated “${document.title}”.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteDocument = async () => {
    if (!document || document.role !== 'owner') return;
    const confirmed = window.confirm(`Delete “${document.title}”? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await api(`/api/documents/${document.id}?userId=${encodeURIComponent(currentUserId)}`, {
        method: 'DELETE',
      });
      setHistoryOpen(false);
      setShareOpen(false);
      setDocument(null);
      setSelectedId(null);
      await loadDocuments(currentUserId, null);
      showNotice('Document deleted.');
    } catch (err) {
      setError(err.message);
    }
  };

  const importFile = async (event, targetDocumentId = null) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      await flushPendingSave();
      const isDocx = file.name.toLowerCase().endsWith('.docx');
      const payload = isDocx
        ? { userId: currentUserId, filename: file.name, content: await fileToBase64(file), encoding: 'base64' }
        : { userId: currentUserId, filename: file.name, content: await file.text(), encoding: 'utf8' };
      if (targetDocumentId) payload.targetDocumentId = targetDocumentId;
      const imported = await api('/api/import', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setDocument(imported);
      setSelectedId(imported.id);
      setDirty(false);
      setContentSyncKey((k) => k + 1);
      await loadDocuments(currentUserId, imported.id);
      showNotice(targetDocumentId ? `Inserted “${file.name}” into draft.` : `Imported “${imported.title}”.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const updateTitle = async (title, targetId = document?.id) => {
    if (!targetId) return;
    const targetDoc = documents.find((d) => d.id === targetId) || document;
    if (!targetDoc || (targetDoc.role !== 'owner' && document?.role !== 'owner')) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    if (document && targetId === document.id && trimmed === document.title) return;
    try {
      const updated = await api(`/api/documents/${targetId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed, userId: currentUserId }),
      });
      setDocument((prev) => (prev && prev.id === updated.id ? { ...updated, content: prev.content } : prev));
      setDocuments((items) => items.map((item) => (
        item.id === updated.id ? { ...item, title: updated.title, updatedAt: updated.updatedAt, revision: updated.revision } : item
      )));
      showNotice(`Renamed to “${updated.title}”.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const promptRename = (doc) => {
    if (!doc || doc.role !== 'owner') return;
    const next = window.prompt('Rename document:', doc.title);
    if (next && next.trim() && next.trim() !== doc.title) {
      updateTitle(next, doc.id);
    }
  };

  const shareDocument = async (targetUserId, role) => {
    try {
      const updated = await api(`/api/documents/${document.id}/share`, {
        method: 'POST',
        body: JSON.stringify({ userId: currentUserId, targetUserId, role }),
      });
      setDocument((prev) => (prev && prev.id === updated.id ? { ...updated, content: prev.content } : updated));
      showNotice('Updated sharing permissions.');
      await loadDocuments(currentUserId, document.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const revokeShare = async (userId) => {
    try {
      const updated = await api(`/api/documents/${document.id}/share/${userId}?userId=${encodeURIComponent(currentUserId)}`, {
        method: 'DELETE',
      });
      setDocument((prev) => (prev && prev.id === updated.id ? { ...updated, content: prev.content } : updated));
      showNotice('Removed access.');
      await loadDocuments(currentUserId, document.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const openHistory = async () => {
    if (!document) return;
    await flushPendingSave();
    try {
      const items = await api(`/api/documents/${document.id}/versions?userId=${encodeURIComponent(currentUserId)}`);
      setVersions(items);
      setHistoryOpen(true);
    } catch (err) {
      setError(err.message);
    }
  };

  const createCheckpoint = async () => {
    if (!document) return;
    await flushPendingSave();
    try {
      const result = await api(`/api/documents/${document.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({ userId: currentUserId, label: 'Manual checkpoint' }),
      });
      setVersions(result.versions);
      showNotice('Saved version checkpoint.');
    } catch (err) {
      setError(err.message);
    }
  };

  const restoreVersion = async (versionId) => {
    if (!document) return;
    try {
      const updated = await api(`/api/documents/${document.id}/versions/${versionId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ userId: currentUserId }),
      });
      setDocument(updated);
      setDirty(false);
      setContentSyncKey((k) => k + 1);
      const items = await api(`/api/documents/${document.id}/versions?userId=${encodeURIComponent(currentUserId)}`);
      setVersions(items);
      showNotice(`Restored as revision ${updated.revision}.`);
      await loadDocuments(currentUserId, document.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const exportDocument = async (format) => {
    if (!document) return;
    await flushPendingSave();
    const url = `/api/documents/${document.id}/export?userId=${encodeURIComponent(currentUserId)}&format=${format}`;
    if (format === 'html') {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('Could not export printable HTML.');
        const html = await res.text();
        const popup = window.open('', '_blank', 'noopener,noreferrer');
        if (!popup) {
          setError('Popup blocked. Allow popups to print or save as PDF.');
          return;
        }
        popup.document.open();
        popup.document.write(html);
        popup.document.close();
        popup.focus();
        popup.print();
        showNotice('Opened print preview — choose "Save as PDF".');
      } catch (err) {
        setError(err.message);
      }
      return;
    }
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${document.title || 'document'}.md`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    showNotice('Downloaded Markdown export.');
  };

  const currentUser = users.find((user) => user.id === currentUserId);
  const filteredDocuments = useMemo(() => {
    const base = filter === 'shared' ? documents.filter((doc) => doc.role !== 'owner') : documents;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((doc) => (
      doc.title.toLowerCase().includes(q) || (doc.preview || '').toLowerCase().includes(q)
    ));
  }, [documents, filter, searchQuery]);

  return (
    <div className="app-shell">
      <Sidebar
        currentUser={currentUser}
        users={users}
        currentUserId={currentUserId}
        documents={filteredDocuments}
        allCount={documents.length}
        sharedCount={documents.filter((doc) => doc.role !== 'owner').length}
        filter={filter}
        setFilter={setFilter}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedId={selectedId}
        onUserChange={setCurrentUserId}
        onSelect={selectDocument}
        onRename={promptRename}
        onCreate={createDocument}
        onImport={importFile}
      />
      <main className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>{filter === 'shared' ? 'Shared with me' : 'Documents'}</span>
            <span>/</span>
            <strong>{document?.title || 'Workspace'}</strong>
          </div>
          <div className="top-actions">
            {document?.grants?.length > 0 && (
              <div className="presence" aria-label="People with access">
                {document.grants.slice(0, 3).map(({ user }) => <Avatar key={user.id} user={user} />)}
              </div>
            )}
            {document && (
              <button className="ghost-button" onClick={openHistory} aria-label="Version history">
                <Icon name="history" size={16} /> <span className="hide-xs">History</span>
              </button>
            )}
            {document && (
              <button className="ghost-button" onClick={() => exportDocument('markdown')} aria-label="Export Markdown">
                <Icon name="download" size={16} /> <span className="hide-xs">.md</span>
              </button>
            )}
            {document && (
              <button className="ghost-button" onClick={() => exportDocument('html')} aria-label="Print or save as PDF">
                <span className="hide-xs">PDF</span>
              </button>
            )}
            {document && document.role === 'owner' && (
              <button className="primary-button" onClick={() => setShareOpen(true)}>
                <Icon name="share" size={16} /> Share
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="toast error" role="alert">
            <span>{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss error"><Icon name="close" size={15} /></button>
          </div>
        )}
        {notice && !error && (
          <div className="toast notice" role="status" aria-live="polite">
            <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Dismiss notification"><Icon name="close" size={15} /></button>
          </div>
        )}

        {loading && !document ? (
          <div className="loading-state">Loading your documents…</div>
        ) : document ? (
          <Editor
            document={document}
            contentSyncKey={contentSyncKey}
            saving={saving}
            dirty={dirty}
            onTitleCommit={updateTitle}
            onContentChange={(html) => scheduleSave(document.id, currentUserId, { content: html })}
            onSaveNow={() => flushPendingSave()}
            onImportIntoDraft={(e) => importFile(e, document.id)}
            onDuplicate={duplicateDocument}
            onDelete={document.role === 'owner' ? deleteDocument : null}
          />
        ) : (
          <EmptyState onCreate={createDocument} onImport={importFile} />
        )}
      </main>

      {shareOpen && document && (
        <ShareDialog
          document={document}
          users={users}
          onClose={() => setShareOpen(false)}
          onShare={shareDocument}
          onRevoke={revokeShare}
        />
      )}

      {historyOpen && document && (
        <VersionHistoryDialog
          document={document}
          versions={versions}
          canRestore={document.role === 'owner' || document.role === 'editor'}
          onClose={() => setHistoryOpen(false)}
          onCheckpoint={createCheckpoint}
          onRestore={restoreVersion}
        />
      )}
    </div>
  );
}

function Sidebar({
  currentUser,
  users,
  currentUserId,
  documents,
  allCount,
  sharedCount,
  filter,
  setFilter,
  searchQuery,
  setSearchQuery,
  selectedId,
  onUserChange,
  onSelect,
  onRename,
  onCreate,
  onImport,
}) {
  return (
    <aside className="sidebar" aria-label="Workspace navigation">
      <div className="brand">
        <span className="brand-mark"><Icon name="file" size={19} /></span>
        <span>Papertrail</span>
      </div>
      <div className="search-box">
        <Icon name="search" size={14} />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search documents…"
          aria-label="Search documents"
        />
      </div>
      <div className="workspace-label">Workspace</div>
      <nav className="nav-links" aria-label="Document views">
        <button type="button" className={`nav-item ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          <Icon name="file" size={17} /> Documents <span className="nav-count">{allCount || ''}</span>
        </button>
        <button type="button" className={`nav-item ${filter === 'shared' ? 'active' : ''}`} onClick={() => setFilter('shared')}>
          <Icon name="users" size={17} /> Shared with me <span className="nav-count">{sharedCount || ''}</span>
        </button>
      </nav>
      <div className="section-heading">
        <span>{filter === 'shared' ? 'Shared documents' : 'Recent documents'}</span>
        <button className="icon-button" onClick={onCreate} aria-label="Create a document"><Icon name="plus" size={17} /></button>
      </div>
      <div className="doc-list" id="documents">
        {documents.length === 0 ? (
          <div className="sidebar-empty">
            {filter === 'shared' ? 'No shared documents yet' : 'No documents yet'}
          </div>
        ) : (
          documents.map((doc) => (
            <div className={`doc-row-wrap ${selectedId === doc.id ? 'selected' : ''}`} key={doc.id}>
              <button
                className={`doc-row ${selectedId === doc.id ? 'selected' : ''}`}
                onClick={() => onSelect(doc.id)}
              >
                <span className="doc-icon"><Icon name="file" size={16} /></span>
                <span className="doc-copy">
                  <span className="doc-name">{doc.title}</span>
                  <span className="doc-sub">
                    {doc.role === 'owner' ? 'Owned' : `Shared · ${roleLabel(doc.role)}`} · {relativeTime(doc.updatedAt)}
                  </span>
                </span>
              </button>
              {doc.role === 'owner' && (
                <button
                  type="button"
                  className="doc-action-btn"
                  onClick={() => onRename(doc)}
                  aria-label={`Rename ${doc.title}`}
                  title="Rename"
                >
                  <Icon name="edit" size={14} />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Compact document switcher for mobile viewports */}
      <div className="mobile-controls">
        <select
          aria-label="Select document"
          value={selectedId || ''}
          onChange={(e) => e.target.value && onSelect(e.target.value)}
        >
          {documents.length === 0 && <option value="">No documents</option>}
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>{doc.title}</option>
          ))}
        </select>
        <button type="button" className="icon-button" onClick={onCreate} aria-label="New document">
          <Icon name="plus" size={17} />
        </button>
      </div>

      <div className="sidebar-bottom">
        <label className="import-button">
          <Icon name="upload" size={16} /> Import new (.txt, .md, .docx)
          <input type="file" accept=".txt,.md,.markdown,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => onImport(e, null)} />
        </label>
        <p className="upload-hint">Max 5 MB · .txt, .md, .markdown, .docx</p>
        <div className="profile">
          <Avatar user={currentUser} />
          <div className="profile-copy">
            <strong>{currentUser?.displayName || 'Workspace user'}</strong>
            <span>Demo workspace</span>
          </div>
          <select aria-label="Switch demo user" value={currentUserId} onChange={(event) => onUserChange(event.target.value)}>
            {users.map((user) => <option key={user.id} value={user.id}>{user.displayName}</option>)}
          </select>
        </div>
      </div>
    </aside>
  );
}

function Avatar({ user }) {
  return <span className={`avatar ${user?.color || ''}`} title={user?.displayName}>{user?.initials || '?'}</span>;
}

const TEXT_COLORS = [
  { label: 'Default', value: '#17243b' },
  { label: 'Blue', value: '#3569d4' },
  { label: 'Teal', value: '#0f766e' },
  { label: 'Amber', value: '#b45309' },
  { label: 'Crimson', value: '#be123c' },
  { label: 'Purple', value: '#7c3aed' },
];

const HIGHLIGHT_COLORS = [
  { label: 'Yellow', value: '#fef08a' },
  { label: 'Green', value: '#bbf7d0' },
  { label: 'Blue', value: '#dbeafe' },
  { label: 'Pink', value: '#fbcfe8' },
  { label: 'Clear', value: 'transparent' },
];

function computeStats(html = '') {
  const text = String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text ? text.split(' ').length : 0;
  const chars = text.length;
  const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 200));
  return { words, chars, minutes };
}

function Editor({ document: doc, contentSyncKey, saving, dirty, onTitleCommit, onContentChange, onSaveNow, onImportIntoDraft, onDuplicate, onDelete }) {
  const editorRef = useRef(null);
  const titleInputRef = useRef(null);
  const [title, setTitle] = useState(doc.title);
  const [blockStyle, setBlockStyle] = useState('p');
  const [activeMarks, setActiveMarks] = useState({});
  const [openMenu, setOpenMenu] = useState(null); // 'color' | 'highlight' | null
  const [stats, setStats] = useState(() => computeStats(doc.content));
  const editable = doc.role === 'owner' || doc.role === 'editor';
  const canRename = doc.role === 'owner';

  useEffect(() => {
    setTitle(doc.title);
  }, [doc.id, doc.title]);

  // Only push HTML into contentEditable on document switch or version restore.
  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = doc.content;
      setStats(computeStats(doc.content));
    }
  }, [doc.id, contentSyncKey]);

  const syncToolbarState = useCallback(() => {
    const sel = globalThis.document.getSelection();
    if (!sel || !editorRef.current || !editorRef.current.contains(sel.anchorNode)) return;
    const query = (cmd) => {
      try { return globalThis.document.queryCommandState(cmd); } catch { return false; }
    };
    setActiveMarks({
      bold: query('bold'),
      italic: query('italic'),
      underline: query('underline'),
      strike: query('strikeThrough'),
      ul: query('insertUnorderedList'),
      ol: query('insertOrderedList'),
      left: query('justifyLeft'),
      center: query('justifyCenter'),
      right: query('justifyRight'),
    });
    try {
      const val = String(globalThis.document.queryCommandValue('formatBlock') || '').replace(/[<>]/g, '').toLowerCase();
      if (['p', 'h1', 'h2', 'h3', 'blockquote'].includes(val)) setBlockStyle(val);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    globalThis.document.addEventListener('selectionchange', syncToolbarState);
    return () => globalThis.document.removeEventListener('selectionchange', syncToolbarState);
  }, [syncToolbarState]);

  const commitContent = () => {
    if (editorRef.current && editable) {
      const html = editorRef.current.innerHTML;
      setStats(computeStats(html));
      onContentChange(html);
      syncToolbarState();
    }
  };

  const format = (command, value = null) => {
    if (!editable) return;
    editorRef.current?.focus();
    globalThis.document.execCommand(command, false, value);
    commitContent();
  };

  const insertLink = () => {
    if (!editable) return;
    const raw = window.prompt('Enter URL (https://, http://, or mailto:):', 'https://');
    if (!raw) return;
    const trimmed = raw.trim();
    if (!/^(https?:\/\/|mailto:|#)/i.test(trimmed)) {
      window.alert('Please enter a valid https://, http://, or mailto: link.');
      return;
    }
    format('createLink', trimmed);
  };

  const handleKeyDown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      onSaveNow();
    }
  };

  const statusText = saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved';
  const statusClass = saving ? 'saving' : dirty ? 'dirty' : '';

  return (
    <section className="workspace" aria-label="Document editor">
      <div className="document-heading">
        <div className="title-block">
          <div className="title-line">
            <input
              ref={titleInputRef}
              className={`title-input ${canRename ? 'editable' : ''}`}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => onTitleCommit(title)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  setTitle(doc.title);
                  event.currentTarget.blur();
                }
              }}
              disabled={!canRename}
              title={canRename ? 'Click to rename' : 'Only the owner can rename this document'}
              aria-label="Document title"
            />
            {canRename && (
              <button
                type="button"
                className="rename-chip"
                onClick={() => {
                  titleInputRef.current?.focus();
                  titleInputRef.current?.select();
                }}
                aria-label="Rename document"
                title="Rename document"
              >
                <Icon name="edit" size={13} /> Rename
              </button>
            )}
            <span className={`role-badge ${doc.role === 'owner' ? 'owner' : 'shared'}`}>
              {roleLabel(doc.role)}
            </span>
          </div>
          <div className="doc-meta">
            <span>Rev {doc.revision}</span>
            <span className="dot" />
            <span>Last edited {relativeTime(doc.updatedAt)} by {doc.updatedByName || doc.owner?.displayName}</span>
            <span className="dot" />
            <span className="save-state">
              <span className={`status-dot ${statusClass}`} />
              {statusText}
            </span>
          </div>
        </div>
        <div className="heading-actions">
          {editable && (
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                if (canRename && title.trim() !== doc.title) onTitleCommit(title);
                onSaveNow();
              }}
              disabled={saving || (!dirty && title.trim() === doc.title)}
              aria-label="Save now"
            >
              <Icon name="save" size={15} /> Save
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="ghost-button"
              onClick={() => editorRef.current?.focus()}
              aria-label="Focus editor to edit document"
              title="Edit document content"
            >
              <Icon name="edit" size={15} /> Edit
            </button>
          )}
          {editable && (
            <label
              className="ghost-button file-label"
              title="Insert .txt, .md, .markdown, or .docx content into this draft (max 5 MB)"
            >
              <Icon name="upload" size={15} /> Insert file
              <input
                type="file"
                accept=".txt,.md,.markdown,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={onImportIntoDraft}
              />
            </label>
          )}
          <button type="button" className="ghost-button" onClick={onDuplicate} aria-label="Duplicate document" title="Make a copy">
            <Icon name="copy" size={15} />
          </button>
          {onDelete && (
            <button type="button" className="ghost-button danger" onClick={onDelete} aria-label="Delete document" title="Delete document">
              <Icon name="trash" size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="toolbar" role="toolbar" aria-label="Text formatting">
        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('undo')} disabled={!editable} aria-label="Undo" title="Undo (Ctrl+Z)"><Icon name="undo" size={15} /></button>
        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('redo')} disabled={!editable} aria-label="Redo" title="Redo (Ctrl+Y)"><Icon name="redo" size={15} /></button>
        <span className="tool-divider" />

        <select
          className="tool-select"
          value={blockStyle}
          disabled={!editable}
          onChange={(event) => {
            const next = event.target.value;
            setBlockStyle(next);
            format('formatBlock', next);
          }}
          aria-label="Text style"
        >
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="blockquote">Quote</option>
        </select>
        <span className="tool-divider" />

        <button className={`tool-button text-bold ${activeMarks.bold ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('bold')} disabled={!editable} aria-label="Bold" aria-pressed={!!activeMarks.bold} title="Bold (Ctrl+B)">B</button>
        <button className={`tool-button text-italic ${activeMarks.italic ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('italic')} disabled={!editable} aria-label="Italic" aria-pressed={!!activeMarks.italic} title="Italic (Ctrl+I)">I</button>
        <button className={`tool-button text-underline ${activeMarks.underline ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('underline')} disabled={!editable} aria-label="Underline" aria-pressed={!!activeMarks.underline} title="Underline (Ctrl+U)">U</button>
        <button className={`tool-button ${activeMarks.strike ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('strikeThrough')} disabled={!editable} aria-label="Strikethrough" aria-pressed={!!activeMarks.strike} title="Strikethrough"><Icon name="strike" size={15} /></button>

        <div className="tool-popover-wrap">
          <button
            className="tool-button text-color-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'color' ? null : 'color'))}
            disabled={!editable}
            aria-label="Text color"
            title="Text color"
          >
            <span>A</span>
          </button>
          {openMenu === 'color' && (
            <div className="swatch-popover" role="menu" aria-label="Text colors">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className="swatch"
                  title={c.label}
                  aria-label={c.label}
                  style={{ backgroundColor: c.value }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { format('foreColor', c.value); setOpenMenu(null); }}
                />
              ))}
            </div>
          )}
        </div>

        <div className="tool-popover-wrap">
          <button
            className="tool-button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
            disabled={!editable}
            aria-label="Highlight color"
            title="Highlight text"
          >
            <Icon name="highlight" size={15} />
          </button>
          {openMenu === 'highlight' && (
            <div className="swatch-popover" role="menu" aria-label="Highlight colors">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className="swatch"
                  title={c.label}
                  aria-label={c.label}
                  style={{ backgroundColor: c.value === 'transparent' ? '#ffffff' : c.value, borderStyle: c.value === 'transparent' ? 'dashed' : 'solid' }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { format('hiliteColor', c.value); setOpenMenu(null); }}
                />
              ))}
            </div>
          )}
        </div>
        <span className="tool-divider" />

        <button className={`tool-button ${activeMarks.left ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('justifyLeft')} disabled={!editable} aria-label="Align left" title="Align left"><Icon name="alignLeft" size={15} /></button>
        <button className={`tool-button ${activeMarks.center ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('justifyCenter')} disabled={!editable} aria-label="Align center" title="Align center"><Icon name="alignCenter" size={15} /></button>
        <button className={`tool-button ${activeMarks.right ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('justifyRight')} disabled={!editable} aria-label="Align right" title="Align right"><Icon name="alignRight" size={15} /></button>
        <span className="tool-divider" />

        <button className={`tool-button ${activeMarks.ul ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('insertUnorderedList')} disabled={!editable} aria-label="Bulleted list" aria-pressed={!!activeMarks.ul} title="Bulleted list"><Icon name="bulletList" size={15} /></button>
        <button className={`tool-button ${activeMarks.ol ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => format('insertOrderedList')} disabled={!editable} aria-label="Numbered list" aria-pressed={!!activeMarks.ol} title="Numbered list"><Icon name="orderedList" size={15} /></button>
        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('formatBlock', 'blockquote')} disabled={!editable} aria-label="Block quote" title="Quote"><Icon name="quote" size={15} /></button>
        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('insertHorizontalRule')} disabled={!editable} aria-label="Insert divider" title="Horizontal divider"><Icon name="hr" size={15} /></button>
        <span className="tool-divider" />

        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={insertLink} disabled={!editable} aria-label="Insert link" title="Insert link"><Icon name="link" size={15} /></button>
        <button className="tool-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('removeFormat')} disabled={!editable} aria-label="Clear formatting" title="Clear formatting"><Icon name="clear" size={15} /></button>

        <span className="toolbar-spacer" />
        <span className="connection">
          <span className="connection-dot" /> {editable ? 'Editing enabled' : 'Read-only view'}
        </span>
      </div>

      <div className="canvas-frame" onClick={() => openMenu && setOpenMenu(null)}>
        <article
          className={`page ${!editable ? 'read-only' : ''}`}
          ref={editorRef}
          contentEditable={editable}
          suppressContentEditableWarning
          role="textbox"
          aria-label="Document content"
          aria-multiline="true"
          spellCheck
          onInput={commitContent}
          onKeyDown={handleKeyDown}
          onKeyUp={syncToolbarState}
          onMouseUp={syncToolbarState}
        />
        <div className="doc-footer" aria-label="Document statistics">
          <span>{stats.words} {stats.words === 1 ? 'word' : 'words'}</span>
          <span className="dot" />
          <span>{stats.chars} characters</span>
          <span className="dot" />
          <span>{stats.minutes === 0 ? 'Empty draft' : `${stats.minutes} min read`}</span>
        </div>
      </div>
    </section>
  );
}

function EmptyState({ onCreate, onImport }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon name="file" size={25} /></div>
      <h1>Your workspace is ready</h1>
      <p>Create a document or import a .txt, .md, or .docx file to get started.</p>
      <div className="empty-actions">
        <button className="primary-button" onClick={onCreate}><Icon name="plus" size={16} /> New document</button>
        <label className="secondary-button">
          <Icon name="upload" size={16} /> Import .txt, .md, .docx
          <input type="file" accept=".txt,.md,.markdown,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={onImport} />
        </label>
      </div>
    </div>
  );
}

function ShareDialog({ document, users, onClose, onShare, onRevoke }) {
  const available = users.filter((user) => user.id !== document.ownerId);
  const [shareTarget, setShareTarget] = useState(available[0]?.id || '');
  const [shareRole, setShareRole] = useState('editor');

  useEffect(() => {
    if (!available.some((u) => u.id === shareTarget)) {
      setShareTarget(available[0]?.id || '');
    }
  }, [document.ownerId, available.length]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="dialog-header">
          <div>
            <h2 id="share-title">Share “{document.title}”</h2>
            <p>Invite a teammate or adjust their access level.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close share dialog"><Icon name="close" size={18} /></button>
        </div>
        <div className="share-form">
          <select value={shareTarget} onChange={(event) => setShareTarget(event.target.value)} aria-label="Person to share with">
            {available.map((user) => <option key={user.id} value={user.id}>{user.displayName} · {user.email}</option>)}
          </select>
          <select value={shareRole} onChange={(event) => setShareRole(event.target.value)} aria-label="Access level">
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </select>
          <button className="primary-button" disabled={!shareTarget} onClick={() => onShare(shareTarget, shareRole)}>Share</button>
        </div>
        <div className="access-heading">People with access <span>{document.grants.length + 1}</span></div>
        <div className="access-list">
          <div className="access-row">
            <Avatar user={document.owner} />
            <div><strong>{document.owner.displayName}</strong><small>{document.owner.email}</small></div>
            <span className="access-role">Owner</span>
          </div>
          {document.grants.map((grant) => (
            <div className="access-row" key={grant.userId}>
              <Avatar user={grant.user} />
              <div><strong>{grant.user.displayName}</strong><small>{grant.user.email}</small></div>
              <div className="access-actions">
                <select
                  aria-label={`Change role for ${grant.user.displayName}`}
                  value={grant.role}
                  onChange={(e) => onShare(grant.userId, e.target.value)}
                >
                  <option value="editor">Can edit</option>
                  <option value="viewer">Can view</option>
                </select>
                <button className="text-button" onClick={() => onRevoke(grant.userId)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <div className="dialog-note">
          <Icon name="users" size={15} /> Sharing uses seeded workspace accounts. Switch users from the bottom-left profile to verify access.
        </div>
      </section>
    </div>
  );
}

function VersionHistoryDialog({ document, versions, canRestore, onClose, onCheckpoint, onRestore }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <div className="dialog-header">
          <div>
            <h2 id="history-title">Version history</h2>
            <p>Recent snapshots for “{document.title}”.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close version history"><Icon name="close" size={18} /></button>
        </div>
        {canRestore && (
          <div style={{ marginBottom: 14 }}>
            <button type="button" className="secondary-button" onClick={onCheckpoint}>
              <Icon name="save" size={15} /> Save checkpoint now
            </button>
          </div>
        )}
        <div className="version-list">
          {versions.length === 0 ? (
            <p className="sidebar-empty">No versions recorded yet.</p>
          ) : (
            versions.map((version) => (
              <div className="version-row" key={version.id}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>Rev {version.revision} · {version.label}</strong>
                  <small>{version.authorName} · {relativeTime(version.createdAt)}</small>
                  {version.preview && <p className="version-preview">{version.preview}</p>}
                </div>
                {canRestore && version.revision !== document.revision && (
                  <button type="button" className="ghost-button" onClick={() => onRestore(version.id)}>
                    Restore
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
