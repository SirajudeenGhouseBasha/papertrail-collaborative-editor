import React from 'react';
import { ROLE_DESCRIPTIONS } from '../permissions/rbac.ts';
import type { BaseRole, UserSummary } from '../types.ts';

export interface ShareGrantRow {
  user: UserSummary;
  role: BaseRole;
}

export interface SharePermissionsPanelProps {
  currentUserRole: BaseRole;
  grants: readonly ShareGrantRow[];
  canManageSharing: boolean;
  onChangeRole(userId: string, role: Exclude<BaseRole, 'owner'>): void;
  onRevoke(userId: string): void;
}

const ASSIGNABLE_ROLES: ReadonlyArray<Exclude<BaseRole, 'owner'>> = ['editor', 'commenter', 'viewer'];

export function SharePermissionsPanel({
  currentUserRole,
  grants,
  canManageSharing,
  onChangeRole,
  onRevoke,
}: SharePermissionsPanelProps) {
  return (
    <section className="cde-enh-panel" aria-label="Role-based sharing permissions">
      <div className="cde-enh-header">
        <h3 className="cde-enh-title">Access &amp; roles</h3>
        <span className="cde-badge">Your role: {currentUserRole}</span>
      </div>
      <p className="cde-enh-muted" style={{ margin: 0 }}>
        {ROLE_DESCRIPTIONS[currentUserRole]}
      </p>

      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {grants.map((grant) => (
          <li
            key={grant.user.id}
            style={{
              alignItems: 'center',
              border: '1px solid var(--preview-border, #dce3ee)',
              borderRadius: 8,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              padding: 10,
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{grant.user.displayName}</div>
              {grant.user.email && <div className="cde-enh-muted">{grant.user.email}</div>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {grant.role === 'owner' || !canManageSharing ? (
                <span className="cde-badge">{grant.role}</span>
              ) : (
                <>
                  <select
                    aria-label={`Role for ${grant.user.displayName}`}
                    value={grant.role}
                    onChange={(e) => onChangeRole(grant.user.id, e.target.value as Exclude<BaseRole, 'owner'>)}
                    style={{
                      border: '1px solid var(--preview-border, #dce3ee)',
                      borderRadius: 6,
                      padding: '4px 8px',
                    }}
                  >
                    {ASSIGNABLE_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="cde-enh-btn"
                    onClick={() => onRevoke(grant.user.id)}
                  >
                    Revoke
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
