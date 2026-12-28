import React from 'react';
import type { DocumentVersionMetadata, VersionDiff } from '../versions/version-history.ts';

export interface VersionHistoryPanelProps {
  versions: readonly DocumentVersionMetadata[];
  selectedVersionId: string | null;
  diff: VersionDiff | null;
  canRestore: boolean;
  isBusy?: boolean;
  onSelectVersion(versionId: string): void;
  onCompareWithPrevious(versionId: string): void;
  onRestoreVersion(versionId: string): void;
  onCreateCheckpoint?(): void;
}

export function VersionHistoryPanel({
  versions,
  selectedVersionId,
  diff,
  canRestore,
  isBusy = false,
  onSelectVersion,
  onCompareWithPrevious,
  onRestoreVersion,
  onCreateCheckpoint,
}: VersionHistoryPanelProps) {
  return (
    <section className="cde-enh-panel" aria-label="Document version history">
      <div className="cde-enh-header">
        <h3 className="cde-enh-title">Version history</h3>
        {onCreateCheckpoint && (
          <button
            type="button"
            className="cde-enh-btn cde-enh-btn-primary"
            disabled={!canRestore || isBusy}
            onClick={onCreateCheckpoint}
          >
            Save checkpoint
          </button>
        )}
      </div>

      {versions.length === 0 ? (
        <p className="cde-enh-muted" style={{ margin: 0 }}>
          No snapshots yet. Save a checkpoint or edit to record history.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {versions.map((version, idx) => {
            const isSelected = version.id === selectedVersionId;
            return (
              <li
                key={version.id}
                style={{
                  border: `1px solid ${isSelected ? 'var(--preview-accent, #3569d4)' : 'var(--preview-border, #dce3ee)'}`,
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <div className="cde-enh-header">
                  <button
                    type="button"
                    className="cde-enh-btn"
                    aria-pressed={isSelected}
                    onClick={() => onSelectVersion(version.id)}
                  >
                    Rev {version.revision}
                  </button>
                  <span className="cde-badge">{version.trigger.replace('_', ' ')}</span>
                </div>
                <p style={{ margin: '6px 0 2px', fontSize: 13 }}>{version.summary}</p>
                <p className="cde-enh-muted" style={{ margin: 0 }}>
                  {version.author.displayName} &middot; {version.wordCount} words &middot;{' '}
                  {new Date(version.createdAt).toLocaleString()}
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  {idx < versions.length - 1 && (
                    <button
                      type="button"
                      className="cde-enh-btn"
                      disabled={isBusy}
                      onClick={() => onCompareWithPrevious(version.id)}
                    >
                      Compare
                    </button>
                  )}
                  {canRestore && (
                    <button
                      type="button"
                      className="cde-enh-btn"
                      disabled={isBusy}
                      onClick={() => onRestoreVersion(version.id)}
                    >
                      Restore
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {diff && (
        <div aria-label={`Diff from revision ${diff.fromRevision} to ${diff.toRevision}`}>
          <p className="cde-enh-muted" style={{ margin: '4px 0' }}>
            Rev {diff.fromRevision} &rarr; Rev {diff.toRevision}: +{diff.stats.added} / -{diff.stats.removed} lines
          </p>
          <div style={{ border: '1px solid var(--preview-border, #dce3ee)', borderRadius: 6, overflow: 'hidden' }}>
            {diff.lines.map((line, idx) => (
              <pre
                key={`${idx}-${line.kind}`}
                className={`cde-diff-line cde-diff-${line.kind}`}
              >
                {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
                {line.text}
              </pre>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
