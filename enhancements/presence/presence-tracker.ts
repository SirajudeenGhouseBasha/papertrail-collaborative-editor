import type { BaseRole, UserSummary } from '../types.ts';

export type ActivityStatus = 'active' | 'typing' | 'idle';

export interface CursorPosition {
  /** Index of the active top-level block in the document. */
  blockIndex: number;
  /** Optional stable block ID. */
  blockId?: string;
  /** Selection anchor offset within the block. */
  anchor: number;
  /** Selection head offset within the block (equals anchor for collapsed caret). */
  head: number;
}

export interface CollaboratorPresence {
  sessionId: string;
  userId: string;
  displayName: string;
  role: BaseRole;
  color: string;
  status: ActivityStatus;
  cursor: CursorPosition | null;
  lastActiveAt: string;
}

export interface CollaboratorSummary {
  userId: string;
  displayName: string;
  role: BaseRole;
  color: string;
  status: ActivityStatus;
  activeTabs: number;
  cursor: CursorPosition | null;
  lastActiveAt: string;
}

export type PresenceEvent =
  | {
      type: 'presence:snapshot';
      documentId: string;
      collaborators: CollaboratorPresence[];
      users: CollaboratorSummary[];
      serverTime: string;
    }
  | {
      type: 'presence:join';
      documentId: string;
      collaborator: CollaboratorPresence;
    }
  | {
      type: 'presence:update';
      documentId: string;
      collaborator: CollaboratorPresence;
    }
  | {
      type: 'presence:leave';
      documentId: string;
      sessionId: string;
      userId: string;
    };

/** Accessible high-contrast palette tuned to complement `#3569d4` in theme.css. */
export const COLLABORATOR_PALETTE = [
  '#3569d4', // cobalt blue
  '#0f766e', // teal
  '#b45309', // amber-ochre
  '#7c3aed', // violet
  '#be123c', // crimson-rose
  '#15803d', // forest green
  '#0369a1', // cerulean
  '#9a3412', // burnt sienna
] as const;

export function assignCollaboratorColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return COLLABORATOR_PALETTE[hash % COLLABORATOR_PALETTE.length];
}

export interface PresenceTrackerOptions {
  /** Milliseconds without activity before switching from active/typing to idle. */
  idleAfterMs?: number;
  /** Milliseconds without heartbeat before pruning a disconnected session. */
  staleAfterMs?: number;
  now?: () => number;
}

interface InternalEntry extends CollaboratorPresence {
  lastHeartbeatMs: number;
}

const STATUS_PRIORITY: Readonly<Record<ActivityStatus, number>> = {
  typing: 3,
  active: 2,
  idle: 1,
};

export class PresenceTracker {
  private readonly rooms = new Map<string, Map<string, InternalEntry>>();
  private readonly idleAfterMs: number;
  private readonly staleAfterMs: number;
  private readonly now: () => number;

  constructor(options: PresenceTrackerOptions = {}) {
    this.idleAfterMs = options.idleAfterMs ?? 30_000;
    this.staleAfterMs = options.staleAfterMs ?? 90_000;
    this.now = options.now ?? (() => Date.now());
  }

  join(input: {
    documentId: string;
    sessionId: string;
    user: UserSummary;
    role: BaseRole;
  }): PresenceEvent {
    const room = this.getOrCreateRoom(input.documentId);
    const nowMs = this.now();
    const entry: InternalEntry = {
      sessionId: input.sessionId,
      userId: input.user.id,
      displayName: input.user.displayName,
      role: input.role,
      color: assignCollaboratorColor(input.user.id),
      status: 'active',
      cursor: null,
      lastActiveAt: new Date(nowMs).toISOString(),
      lastHeartbeatMs: nowMs,
    };
    room.set(input.sessionId, entry);
    return {
      type: 'presence:join',
      documentId: input.documentId,
      collaborator: toPublic(entry),
    };
  }

  update(input: {
    documentId: string;
    sessionId: string;
    status?: ActivityStatus;
    cursor?: CursorPosition | null;
    role?: BaseRole;
  }): PresenceEvent | null {
    const room = this.rooms.get(input.documentId);
    const entry = room?.get(input.sessionId);
    if (!entry) return null;

    const nowMs = this.now();
    entry.lastHeartbeatMs = nowMs;
    entry.lastActiveAt = new Date(nowMs).toISOString();

    if (input.status !== undefined) {
      entry.status = input.status;
    } else if (input.cursor !== undefined && entry.status === 'idle') {
      entry.status = 'active';
    }
    if (input.cursor !== undefined) {
      entry.cursor = sanitizeCursor(input.cursor);
    }
    if (input.role !== undefined) {
      entry.role = input.role;
    }

    return {
      type: 'presence:update',
      documentId: input.documentId,
      collaborator: toPublic(entry),
    };
  }

  heartbeat(documentId: string, sessionId: string): boolean {
    const entry = this.rooms.get(documentId)?.get(sessionId);
    if (!entry) return false;
    entry.lastHeartbeatMs = this.now();
    return true;
  }

  leave(documentId: string, sessionId: string): PresenceEvent | null {
    const room = this.rooms.get(documentId);
    if (!room) return null;
    const existing = room.get(sessionId);
    if (!existing) return null;
    room.delete(sessionId);
    if (room.size === 0) {
      this.rooms.delete(documentId);
    }
    return {
      type: 'presence:leave',
      documentId,
      sessionId,
      userId: existing.userId,
    };
  }

  pruneStale(documentId?: string): PresenceEvent[] {
    const nowMs = this.now();
    const events: PresenceEvent[] = [];
    const targetRooms = documentId
      ? (this.rooms.has(documentId) ? [[documentId, this.rooms.get(documentId)!]] as const : [])
      : Array.from(this.rooms.entries());

    for (const [docId, room] of targetRooms) {
      for (const [sessionId, entry] of Array.from(room.entries())) {
        const elapsed = nowMs - entry.lastHeartbeatMs;
        if (elapsed >= this.staleAfterMs) {
          room.delete(sessionId);
          events.push({
            type: 'presence:leave',
            documentId: docId,
            sessionId,
            userId: entry.userId,
          });
        } else if (elapsed >= this.idleAfterMs && entry.status !== 'idle') {
          entry.status = 'idle';
          events.push({
            type: 'presence:update',
            documentId: docId,
            collaborator: toPublic(entry),
          });
        }
      }
      if (room.size === 0) {
        this.rooms.delete(docId);
      }
    }

    return events;
  }

  getSnapshot(documentId: string): Extract<PresenceEvent, { type: 'presence:snapshot' }> {
    this.pruneStale(documentId);
    const room = this.rooms.get(documentId);
    const collaborators = room
      ? Array.from(room.values())
          .map(toPublic)
          .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.sessionId.localeCompare(b.sessionId))
      : [];

    return {
      type: 'presence:snapshot',
      documentId,
      collaborators,
      users: aggregateByUser(collaborators),
      serverTime: new Date(this.now()).toISOString(),
    };
  }

  getActiveRoomIds(): string[] {
    return Array.from(this.rooms.keys());
  }

  private getOrCreateRoom(documentId: string): Map<string, InternalEntry> {
    let room = this.rooms.get(documentId);
    if (!room) {
      room = new Map<string, InternalEntry>();
      this.rooms.set(documentId, room);
    }
    return room;
  }
}

function toPublic(entry: InternalEntry): CollaboratorPresence {
  return {
    sessionId: entry.sessionId,
    userId: entry.userId,
    displayName: entry.displayName,
    role: entry.role,
    color: entry.color,
    status: entry.status,
    cursor: entry.cursor ? { ...entry.cursor } : null,
    lastActiveAt: entry.lastActiveAt,
  };
}

function sanitizeCursor(cursor: CursorPosition | null): CursorPosition | null {
  if (!cursor) return null;
  if (
    !Number.isInteger(cursor.blockIndex) ||
    cursor.blockIndex < 0 ||
    !Number.isInteger(cursor.anchor) ||
    cursor.anchor < 0 ||
    !Number.isInteger(cursor.head) ||
    cursor.head < 0
  ) {
    return null;
  }
  return {
    blockIndex: cursor.blockIndex,
    ...(cursor.blockId ? { blockId: cursor.blockId } : {}),
    anchor: cursor.anchor,
    head: cursor.head,
  };
}

/** Deduplicates multiple browser tabs belonging to the same user. */
export function aggregateByUser(collaborators: readonly CollaboratorPresence[]): CollaboratorSummary[] {
  const byUser = new Map<string, CollaboratorSummary>();
  for (const session of collaborators) {
    const existing = byUser.get(session.userId);
    if (!existing) {
      byUser.set(session.userId, {
        userId: session.userId,
        displayName: session.displayName,
        role: session.role,
        color: session.color,
        status: session.status,
        activeTabs: 1,
        cursor: session.cursor ? { ...session.cursor } : null,
        lastActiveAt: session.lastActiveAt,
      });
      continue;
    }

    existing.activeTabs += 1;
    if (STATUS_PRIORITY[session.status] > STATUS_PRIORITY[existing.status]) {
      existing.status = session.status;
    }
    if (session.lastActiveAt > existing.lastActiveAt) {
      existing.lastActiveAt = session.lastActiveAt;
      if (session.cursor) {
        existing.cursor = { ...session.cursor };
      }
    } else if (session.lastActiveAt === existing.lastActiveAt && session.cursor && !existing.cursor) {
      existing.cursor = { ...session.cursor };
    }
  }
  return Array.from(byUser.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
}
