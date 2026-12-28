import type { BaseRole, DocumentGrant, DocumentRecord, InputRole } from '../types.ts';

export type Permission =
  | 'document:read'
  | 'document:edit'
  | 'document:rename'
  | 'document:delete'
  | 'document:export'
  | 'document:comment'
  | 'document:suggest'
  | 'document:accept_suggestion'
  | 'document:view_history'
  | 'document:restore_version'
  | 'share:view'
  | 'share:manage'
  | 'share:grant_role';

export type ShareLinkVisibility = 'disabled' | 'authenticated';

export interface ShareLinkPolicy {
  documentId: string;
  token: string;
  visibility: ShareLinkVisibility;
  maxRole: Exclude<BaseRole, 'owner'>;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
}

export const ROLE_RANK: Readonly<Record<BaseRole, number>> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export const ROLE_PERMISSIONS: Readonly<Record<BaseRole, ReadonlySet<Permission>>> = {
  viewer: new Set<Permission>([
    'document:read',
    'document:export',
    'document:view_history',
  ]),
  commenter: new Set<Permission>([
    'document:read',
    'document:export',
    'document:view_history',
    'document:comment',
    'document:suggest',
  ]),
  editor: new Set<Permission>([
    'document:read',
    'document:edit',
    'document:rename',
    'document:export',
    'document:view_history',
    'document:restore_version',
    'document:comment',
    'document:suggest',
    'document:accept_suggestion',
    'share:view',
  ]),
  owner: new Set<Permission>([
    'document:read',
    'document:edit',
    'document:rename',
    'document:delete',
    'document:export',
    'document:view_history',
    'document:restore_version',
    'document:comment',
    'document:suggest',
    'document:accept_suggestion',
    'share:view',
    'share:manage',
    'share:grant_role',
  ]),
};

export const ROLE_DESCRIPTIONS: Readonly<Record<BaseRole, string>> = {
  owner: 'Full control including deleting the document and managing sharing roles.',
  editor: 'Can edit content, rename, restore versions, comment, and resolve suggestions.',
  commenter: 'Can read, export, view history, add comments, and propose suggestions.',
  viewer: 'Read-only access with export and version history viewing.',
};

export class AuthorizationError extends Error {
  readonly statusCode: 401 | 403;
  readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN';
  readonly requiredPermission?: Permission;

  constructor(
    message: string,
    options: {
      statusCode?: 401 | 403;
      code?: 'UNAUTHENTICATED' | 'FORBIDDEN';
      requiredPermission?: Permission;
    } = {},
  ) {
    super(message);
    this.name = 'AuthorizationError';
    this.statusCode = options.statusCode ?? 403;
    this.code = options.code ?? 'FORBIDDEN';
    this.requiredPermission = options.requiredPermission;
  }
}

export function normalizeRole(role: InputRole): BaseRole {
  return role === 'reviewer' ? 'commenter' : role;
}

export function isValidRole(value: unknown): value is InputRole {
  return (
    value === 'owner' ||
    value === 'editor' ||
    value === 'commenter' ||
    value === 'viewer' ||
    value === 'reviewer'
  );
}

export function hasPermission(role: BaseRole | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function isRoleAtLeast(role: BaseRole | null, minimum: BaseRole): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export function getPermissionsForRole(role: BaseRole | null): Permission[] {
  if (!role) return [];
  return Array.from(ROLE_PERMISSIONS[role]);
}

export function resolveEffectiveRole(input: {
  userId: string | null;
  document: Pick<DocumentRecord, 'id' | 'ownerId'>;
  grants: readonly DocumentGrant[];
  shareLink?: ShareLinkPolicy | null;
  providedShareToken?: string | null;
  now?: Date;
}): BaseRole | null {
  const { userId, document, grants, shareLink, providedShareToken, now = new Date() } = input;
  if (!userId) return null;

  if (document.ownerId === userId) {
    return 'owner';
  }

  let bestRole: BaseRole | null = null;
  for (const grant of grants) {
    if (grant.documentId !== document.id || grant.granteeId !== userId) continue;
    const normalized = normalizeRole(grant.role);
    if (!bestRole || ROLE_RANK[normalized] > ROLE_RANK[bestRole]) {
      bestRole = normalized;
    }
  }

  if (
    shareLink &&
    providedShareToken &&
    isShareLinkActive(shareLink, providedShareToken, document.id, now)
  ) {
    const linkRole = shareLink.maxRole;
    if (!bestRole || ROLE_RANK[linkRole] > ROLE_RANK[bestRole]) {
      bestRole = linkRole;
    }
  }

  return bestRole;
}

export function isShareLinkActive(
  link: ShareLinkPolicy,
  providedToken: string,
  documentId: string,
  now: Date = new Date(),
): boolean {
  if (link.documentId !== documentId) return false;
  if (link.visibility !== 'authenticated') return false;
  if (link.revokedAt !== null) return false;
  if (link.expiresAt !== null && Date.parse(link.expiresAt) <= now.getTime()) return false;
  return constantTimeEqual(link.token, providedToken);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export function requirePermission(
  role: BaseRole | null,
  permission: Permission,
  userId?: string | null,
): void {
  if (userId === null) {
    throw new AuthorizationError('Authentication is required.', {
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      requiredPermission: permission,
    });
  }
  if (!hasPermission(role, permission)) {
    throw new AuthorizationError(`Missing required permission: ${permission}.`, {
      statusCode: 403,
      code: 'FORBIDDEN',
      requiredPermission: permission,
    });
  }
}

export function validateGrantChange(input: {
  actorRole: BaseRole | null;
  actorId: string;
  targetUserId: string;
  documentOwnerId: string;
  requestedRole: InputRole;
}): { ok: true; normalizedRole: BaseRole } | { ok: false; reason: string; statusCode: 403 | 400 } {
  if (!hasPermission(input.actorRole, 'share:grant_role')) {
    return {
      ok: false,
      reason: 'Only the document owner can grant or change access roles.',
      statusCode: 403,
    };
  }
  if (input.targetUserId === input.documentOwnerId) {
    return {
      ok: false,
      reason: 'Cannot modify the document owner grant via sharing.',
      statusCode: 400,
    };
  }
  const normalizedRole = normalizeRole(input.requestedRole);
  if (normalizedRole === 'owner') {
    return {
      ok: false,
      reason: 'Ownership cannot be assigned through a standard share grant.',
      statusCode: 400,
    };
  }
  if (input.targetUserId === input.actorId) {
    return {
      ok: false,
      reason: 'You cannot change your own sharing role.',
      statusCode: 400,
    };
  }
  return { ok: true, normalizedRole };
}

export function validateRevokeGrant(input: {
  actorRole: BaseRole | null;
  targetUserId: string;
  documentOwnerId: string;
}): { ok: true } | { ok: false; reason: string; statusCode: 403 | 400 } {
  if (!hasPermission(input.actorRole, 'share:manage')) {
    return {
      ok: false,
      reason: 'Only the document owner can revoke access.',
      statusCode: 403,
    };
  }
  if (input.targetUserId === input.documentOwnerId) {
    return {
      ok: false,
      reason: 'Cannot revoke the document owner.',
      statusCode: 400,
    };
  }
  return { ok: true };
}

export type WebSocketMessageType =
  | 'doc:update'
  | 'presence:update'
  | 'comment:create'
  | 'suggestion:create'
  | 'suggestion:decide';

const WS_PERMISSION_MAP: Readonly<Record<WebSocketMessageType, Permission>> = {
  'doc:update': 'document:edit',
  'presence:update': 'document:read',
  'comment:create': 'document:comment',
  'suggestion:create': 'document:suggest',
  'suggestion:decide': 'document:accept_suggestion',
};

export function authorizeWebSocketAction(
  role: BaseRole | null,
  action: WebSocketMessageType,
): boolean {
  return hasPermission(role, WS_PERMISSION_MAP[action]);
}
