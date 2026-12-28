-- Additive PostgreSQL migration for Collaborative Document Editor enhancements.
-- Run after the base schema (`users`, `documents`, `document_grants`) is created.
-- Safe to run multiple times (idempotent).

BEGIN;

-- 1. Extend document_grants roles to support owner, editor, commenter, viewer
--    while keeping legacy `reviewer` values valid until migrated.
UPDATE document_grants
SET role = 'commenter'
WHERE role = 'reviewer';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'document_grants_role_check'
  ) THEN
    ALTER TABLE document_grants DROP CONSTRAINT document_grants_role_check;
  END IF;
END $$;

ALTER TABLE document_grants
  ADD CONSTRAINT document_grants_role_check
  CHECK (role IN ('owner', 'editor', 'commenter', 'viewer'));

-- 2. Share links with role ceiling and expiry
CREATE TABLE IF NOT EXISTS document_share_links (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  visibility TEXT NOT NULL CHECK (visibility IN ('disabled', 'authenticated')),
  max_role TEXT NOT NULL CHECK (max_role IN ('editor', 'commenter', 'viewer')),
  expires_at TIMESTAMPTZ NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_document_share_links_doc_active
  ON document_share_links (document_id)
  WHERE revoked_at IS NULL AND visibility = 'authenticated';

-- 3. Immutable document version snapshots
CREATE TABLE IF NOT EXISTS document_versions (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  title TEXT NOT NULL,
  content JSONB NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'autosave', 'import', 'restore', 'suggestion_accepted')),
  author_id UUID NOT NULL REFERENCES users(id),
  word_count INTEGER NOT NULL DEFAULT 0,
  character_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (document_id, revision)
);

CREATE INDEX IF NOT EXISTS idx_document_versions_doc_rev
  ON document_versions (document_id, revision DESC);

-- 4. Threaded comments anchored to document blocks/offsets
CREATE TABLE IF NOT EXISTS document_comments (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  anchor JSONB NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_by UUID NULL REFERENCES users(id),
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_comments_doc_status
  ON document_comments (document_id, status, created_at);

CREATE TABLE IF NOT EXISTS document_comment_replies (
  id UUID PRIMARY KEY,
  comment_id UUID NOT NULL REFERENCES document_comments(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_comment_replies_comment
  ON document_comment_replies (comment_id, created_at);

-- 5. Track-changes suggestion mode
CREATE TABLE IF NOT EXISTS document_suggestions (
  id UUID PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  operation TEXT NOT NULL CHECK (operation IN ('insert', 'delete', 'replace')),
  anchor JSONB NOT NULL,
  original_text TEXT NOT NULL DEFAULT '',
  proposed_text TEXT NOT NULL DEFAULT '',
  rationale TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  decided_by UUID NULL REFERENCES users(id),
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_suggestions_doc_status
  ON document_suggestions (document_id, status, created_at);

COMMIT;
