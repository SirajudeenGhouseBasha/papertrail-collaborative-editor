import React from 'react';
import type { CollaboratorSummary } from '../presence/presence-tracker.ts';

export interface CollaboratorPresenceBarProps {
  users: readonly CollaboratorSummary[];
  currentUserId?: string;
  connectionState: 'connected' | 'reconnecting' | 'disconnected';
  maxVisibleAvatars?: number;
}

const STATUS_DOT_COLOR: Record<CollaboratorSummary['status'], string> = {
  typing: '#16a34a',
  active: '#2563eb',
  idle: '#94a3b8',
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CollaboratorPresenceBar({
  users,
  currentUserId,
  connectionState,
  maxVisibleAvatars = 5,
}: CollaboratorPresenceBarProps) {
  const typingUsers = users.filter((u) => u.status === 'typing' && u.userId !== currentUserId);
  const visible = users.slice(0, maxVisibleAvatars);
  const overflow = Math.max(0, users.length - visible.length);

  return (
    <div
      className="cde-presence-bar"
      role="status"
      aria-live="polite"
      aria-label={`Collaboration status: ${connectionState}, ${users.length} active collaborator${users.length === 1 ? '' : 's'}`}
    >
      <span className="cde-badge" data-connection-state={connectionState}>
        {connectionState === 'connected'
          ? 'Live'
          : connectionState === 'reconnecting'
            ? 'Reconnecting...'
            : 'Offline'}
      </span>

      <div style={{ display: 'inline-flex', alignItems: 'center' }} aria-label="Active collaborators">
        {visible.map((user, idx) => (
          <span
            key={user.userId}
            className="cde-presence-avatar"
            title={`${user.displayName} (${user.role}) — ${user.status}`}
            aria-label={`${user.displayName}, ${user.role}, ${user.status}`}
            style={{
              backgroundColor: user.color,
              marginLeft: idx === 0 ? 0 : -8,
            }}
          >
            {initialsFor(user.displayName)}
            <span
              className="cde-presence-dot"
              style={{ backgroundColor: STATUS_DOT_COLOR[user.status] }}
              aria-hidden="true"
            />
          </span>
        ))}
        {overflow > 0 && (
          <span
            className="cde-presence-avatar"
            style={{ backgroundColor: '#63718a', marginLeft: -8 }}
            aria-label={`${overflow} more collaborators`}
          >
            +{overflow}
          </span>
        )}
      </div>

      {typingUsers.length > 0 && (
        <span className="cde-enh-muted">
          {typingUsers.length === 1
            ? `${typingUsers[0].displayName} is typing...`
            : `${typingUsers.length} collaborators are typing...`}
        </span>
      )}
    </div>
  );
}
