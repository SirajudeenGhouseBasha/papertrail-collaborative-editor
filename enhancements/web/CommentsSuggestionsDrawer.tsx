import React, { useState } from 'react';
import type { DocumentComment, DocumentSuggestion } from '../comments/comments-service.ts';

export interface CommentsSuggestionsDrawerProps {
  comments: readonly DocumentComment[];
  suggestions: readonly DocumentSuggestion[];
  canComment: boolean;
  canDecideSuggestions: boolean;
  onAddComment(body: string): void;
  onToggleResolve(commentId: string, nextStatus: 'open' | 'resolved'): void;
  onReply(commentId: string, body: string): void;
  onDecideSuggestion(suggestionId: string, decision: 'accept' | 'reject'): void;
}

export function CommentsSuggestionsDrawer({
  comments,
  suggestions,
  canComment,
  canDecideSuggestions,
  onAddComment,
  onToggleResolve,
  onReply,
  onDecideSuggestion,
}: CommentsSuggestionsDrawerProps) {
  const [tab, setTab] = useState<'comments' | 'suggestions'>('comments');
  const [draft, setDraft] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  function submitComment(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onAddComment(trimmed);
    setDraft('');
  }

  return (
    <aside className="cde-enh-panel" aria-label="Comments and suggestions">
      <div role="tablist" aria-label="Review tabs" style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'comments'}
          className={`cde-enh-btn ${tab === 'comments' ? 'cde-enh-btn-primary' : ''}`}
          onClick={() => setTab('comments')}
        >
          Comments ({comments.filter((c) => c.status === 'open').length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'suggestions'}
          className={`cde-enh-btn ${tab === 'suggestions' ? 'cde-enh-btn-primary' : ''}`}
          onClick={() => setTab('suggestions')}
        >
          Suggestions ({suggestions.filter((s) => s.status === 'pending').length})
        </button>
      </div>

      {tab === 'comments' ? (
        <div role="tabpanel" aria-label="Comments panel" style={{ display: 'grid', gap: 10 }}>
          {canComment && (
            <form onSubmit={submitComment} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add a comment..."
                aria-label="New comment"
                style={{
                  border: '1px solid var(--preview-border, #dce3ee)',
                  borderRadius: 6,
                  flex: 1,
                  padding: '6px 10px',
                }}
              />
              <button type="submit" className="cde-enh-btn cde-enh-btn-primary">
                Post
              </button>
            </form>
          )}
          {comments.map((comment) => (
            <article
              key={comment.id}
              style={{
                border: '1px solid var(--preview-border, #dce3ee)',
                borderRadius: 8,
                padding: 10,
                opacity: comment.status === 'resolved' ? 0.7 : 1,
              }}
            >
              <div className="cde-enh-header">
                <strong style={{ fontSize: 13 }}>{comment.author.displayName}</strong>
                <span className="cde-badge">{comment.status}</span>
              </div>
              {comment.anchor?.quote && (
                <blockquote className="cde-enh-muted" style={{ margin: '4px 0', borderLeft: '2px solid #dce3ee', paddingLeft: 8 }}>
                  &ldquo;{comment.anchor.quote}&rdquo;
                </blockquote>
              )}
              <p style={{ margin: '6px 0', fontSize: 13 }}>{comment.body}</p>
              {comment.replies.length > 0 && (
                <ul style={{ listStyle: 'none', margin: '6px 0', paddingLeft: 12, borderLeft: '2px solid #dce3ee' }}>
                  {comment.replies.map((reply) => (
                    <li key={reply.id} style={{ fontSize: 12, marginBottom: 4 }}>
                      <strong>{reply.author.displayName}:</strong> {reply.body}
                    </li>
                  ))}
                </ul>
              )}
              {canComment && (
                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    value={replyDrafts[comment.id] ?? ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [comment.id]: e.target.value }))}
                    placeholder="Reply..."
                    aria-label={`Reply to ${comment.author.displayName}`}
                    style={{
                      border: '1px solid var(--preview-border, #dce3ee)',
                      borderRadius: 6,
                      flex: 1,
                      minWidth: 100,
                      padding: '4px 8px',
                    }}
                  />
                  <button
                    type="button"
                    className="cde-enh-btn"
                    onClick={() => {
                      const text = (replyDrafts[comment.id] ?? '').trim();
                      if (!text) return;
                      onReply(comment.id, text);
                      setReplyDrafts((prev) => ({ ...prev, [comment.id]: '' }));
                    }}
                  >
                    Reply
                  </button>
                  <button
                    type="button"
                    className="cde-enh-btn"
                    onClick={() => onToggleResolve(comment.id, comment.status === 'open' ? 'resolved' : 'open')}
                  >
                    {comment.status === 'open' ? 'Resolve' : 'Reopen'}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div role="tabpanel" aria-label="Suggestions panel" style={{ display: 'grid', gap: 10 }}>
          {suggestions.length === 0 && (
            <p className="cde-enh-muted" style={{ margin: 0 }}>
              No suggestions yet.
            </p>
          )}
          {suggestions.map((suggestion) => (
            <article
              key={suggestion.id}
              style={{
                border: '1px solid var(--preview-border, #dce3ee)',
                borderRadius: 8,
                padding: 10,
              }}
            >
              <div className="cde-enh-header">
                <strong style={{ fontSize: 13 }}>{suggestion.author.displayName}</strong>
                <span className="cde-badge">{suggestion.status}</span>
              </div>
              <p style={{ margin: '6px 0', fontSize: 12 }}>
                {suggestion.originalText && (
                  <del style={{ background: '#fce8e6', color: '#a50e0e', marginRight: 6 }}>
                    {suggestion.originalText}
                  </del>
                )}
                {suggestion.proposedText && (
                  <ins style={{ background: '#e6f4ea', color: '#137333', textDecoration: 'none' }}>
                    {suggestion.proposedText}
                  </ins>
                )}
              </p>
              {suggestion.rationale && <p className="cde-enh-muted" style={{ margin: '2px 0' }}>{suggestion.rationale}</p>}
              {canDecideSuggestions && suggestion.status === 'pending' && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="cde-enh-btn cde-enh-btn-primary"
                    onClick={() => onDecideSuggestion(suggestion.id, 'accept')}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="cde-enh-btn"
                    onClick={() => onDecideSuggestion(suggestion.id, 'reject')}
                  >
                    Reject
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}
