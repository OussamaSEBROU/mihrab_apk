// ══════════════════════════════════════════════════════════════
// READING CLUB API — HTTP layer for all backend calls
// ══════════════════════════════════════════════════════════════

import { readingClubAuth } from './readingClubAuth';
import type {
  ReadingClub, ClubMember, ClubPost, ClubQuote, ClubStage,
  ClubInvite, ClubInvitePreviewData, JoinRequestData, AuditLogEntry
} from '../types/readingClub';

const api = readingClubAuth.apiCall;

// شواهد حذف الأندية (محلية)
const TOMB_KEY = 'sanctuary_deleted_clubs';
export const clubTombstones = {
  all(): Set<string> {
    try { return new Set<string>(JSON.parse(localStorage.getItem(TOMB_KEY) || '[]')); } catch { return new Set<string>(); }
  },
  add(id: string) {
    try { const s = clubTombstones.all(); s.add(id); localStorage.setItem(TOMB_KEY, JSON.stringify(Array.from(s).slice(-300))); } catch {}
  },
};

// ══════════════════════════════════════════════════════════════
// GROUPS
// ══════════════════════════════════════════════════════════════
export const clubGroupsAPI = {
  create: async (data: {
    name: string; description?: string; privacy?: string;
    maxMembers?: number; joinApprovalRequired?: boolean; welcomeMessage?: string;
    currentBookId?: string; currentBookTitle?: string; currentBookAuthor?: string;
    bookVisibleToMembers?: boolean; bookReadableByMembers?: boolean;
  }) => api<{ group: ReadingClub; member: ClubMember }>('/groups', {
    method: 'POST', body: JSON.stringify(data)
  }),

  getMyGroups: async () => {
    const r = await api<ReadingClub[]>('/groups/mine', { method: 'GET' });
    // لا نُظهر الأندية المحذوفة (حذف ناعم في الخادم قد يُعيدها في القائمة)
    if (r.ok && Array.isArray(r.data)) {
      const dead = clubTombstones.all();
      r.data = r.data.filter(c => !dead.has(c._id) && (c as any).status !== 'deleted');
    }
    return r;
  },

  getGroup: async (groupId: string) =>
    api<{ group: ReadingClub; memberCount: number }>(`/groups/${groupId}`, { method: 'GET' }),

  updateGroup: async (groupId: string, data: Partial<ReadingClub>) =>
    api<ReadingClub>(`/groups/${groupId}`, {
      method: 'PUT', body: JSON.stringify(data)
    }),

  deleteGroup: async (groupId: string) => {
    const r = await api<{ success: boolean }>(`/groups/${groupId}`, { method: 'DELETE' });
    // نجاح، أو «غير موجود» أصلاً: النادي انتهى — نحفظ شاهد حذف محلياً حتى لا يعود بعد إعادة التشغيل
    if (r.ok || /not found|404/i.test(r.error || '')) clubTombstones.add(groupId);
    return r;
  },

  getUpdates: async (groupId: string, since: number) =>
    api<{ group: ReadingClub | null; members: ClubMember[]; messages: ClubPost[]; quotes: ClubQuote[]; stages: ClubStage[] }>(
      `/groups/${groupId}/updates?since=${since}`, { method: 'GET' }
    ),
};

// ══════════════════════════════════════════════════════════════
// MEMBERS
// ══════════════════════════════════════════════════════════════
export const clubMembersAPI = {
  list: async (groupId: string) =>
    api<ClubMember[]>(`/groups/${groupId}/members`, { method: 'GET' }),

  changeRole: async (groupId: string, userId: string, role: string, permissions?: any) =>
    api<ClubMember>(`/groups/${groupId}/members/${userId}/role`, {
      method: 'PUT', body: JSON.stringify({ role, permissions })
    }),

  updatePermissions: async (groupId: string, userId: string, permissions: any) =>
    api<ClubMember>(`/groups/${groupId}/members/${userId}/permissions`, {
      method: 'PUT', body: JSON.stringify({ permissions })
    }),

  removeMember: async (groupId: string, userId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/members/${userId}`, { method: 'DELETE' }),

  muteMember: async (groupId: string, userId: string, duration: number, reason?: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/members/${userId}/mute`, {
      method: 'PUT', body: JSON.stringify({ duration, reason })
    }),

  unmuteMember: async (groupId: string, userId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/members/${userId}/unmute`, { method: 'PUT' }),

  banMember: async (groupId: string, userId: string, reason?: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/members/${userId}/ban`, {
      method: 'PUT', body: JSON.stringify({ reason })
    }),

  leaveGroup: async (groupId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/members/leave`, { method: 'POST' }),
};

// ══════════════════════════════════════════════════════════════
// INVITES
// ══════════════════════════════════════════════════════════════
export const clubInvitesAPI = {
  create: async (groupId: string, expiresIn = 0, maxUses = 0) =>
    api<ClubInvite>(`/invites/${groupId}/create`, {
      method: 'POST', body: JSON.stringify({ expiresIn, maxUses })
    }),

  preview: async (token: string) => {
    // Preview is public — no auth needed, but use the shared transport for retry/native logic
    try {
      await readingClubAuth.wakeUpServer();
      return await readingClubAuth.publicGet<ClubInvitePreviewData>(`/invites/preview/${token}`, 30000);
    } catch (e: any) {
      return { ok: false, error: e.message, data: undefined };
    }
  },

  join: async (token: string) =>
    api<{ status: string; member?: ClubMember; group?: ReadingClub; message?: string }>(
      `/invites/join/${token}`, { method: 'POST' }
    ),

  revoke: async (groupId: string, inviteId: string) =>
    api<{ success: boolean }>(`/invites/${groupId}/revoke/${inviteId}`, { method: 'DELETE' }),

  list: async (groupId: string) =>
    api<any[]>(`/invites/${groupId}/list`, { method: 'GET' }),

  getJoinRequests: async (groupId: string) =>
    api<JoinRequestData[]>(`/invites/${groupId}/join-requests`, { method: 'GET' }),

  handleJoinRequest: async (groupId: string, requestId: string, action: 'approve' | 'reject') =>
    api<{ success: boolean }>(`/invites/${groupId}/join-requests/${requestId}`, {
      method: 'PUT', body: JSON.stringify({ action })
    }),
};

// ══════════════════════════════════════════════════════════════
// MESSAGES
// ══════════════════════════════════════════════════════════════
export const clubMessagesAPI = {
  list: async (groupId: string, cursor?: string, limit = 30, stageId?: string) => {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    params.set('limit', limit.toString());
    if (stageId) params.set('stageId', stageId);
    return api<{ messages: ClubPost[]; hasMore: boolean; nextCursor: string | null }>(
      `/groups/${groupId}/messages?${params}`, { method: 'GET' }
    );
  },

  send: async (groupId: string, data: {
    body: string; type?: string; pageReference?: number; chapterReference?: string;
    spoilerLevel?: number; replyToMessageId?: string; stageId?: string; clientOperationId?: string;
  }) => api<ClubPost>(`/groups/${groupId}/messages`, {
    method: 'POST', body: JSON.stringify(data)
  }),

  edit: async (groupId: string, messageId: string, body: string, spoilerLevel?: number) =>
    api<ClubPost>(`/groups/${groupId}/messages/${messageId}`, {
      method: 'PUT', body: JSON.stringify({ body, spoilerLevel })
    }),

  delete: async (groupId: string, messageId: string, reason?: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/messages/${messageId}`, {
      method: 'DELETE', body: reason ? JSON.stringify({ reason }) : undefined
    }),

  pin: async (groupId: string, messageId: string) =>
    api<ClubPost>(`/groups/${groupId}/messages/${messageId}/pin`, { method: 'POST' }),

  react: async (groupId: string, messageId: string, emoji: string) =>
    api<Record<string, string[]>>(`/groups/${groupId}/messages/${messageId}/react`, {
      method: 'POST', body: JSON.stringify({ emoji })
    }),

  report: async (groupId: string, messageId: string, reason: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/messages/${messageId}/report`, {
      method: 'POST', body: JSON.stringify({ reason })
    }),
};

// ══════════════════════════════════════════════════════════════
// BOOK
// ══════════════════════════════════════════════════════════════
export const clubBookAPI = {
  get: async (groupId: string) =>
    api<any>(`/groups/${groupId}/book`, { method: 'GET' }),

  set: async (groupId: string, data: {
    currentBookId?: string; currentBookTitle: string; currentBookAuthor?: string;
    bookVisibleToMembers?: boolean; bookReadableByMembers?: boolean;
    sharedQuotesEnabled?: boolean; stagesEnabled?: boolean;
  }) => api<any>(`/groups/${groupId}/book`, {
    method: 'PUT', body: JSON.stringify(data)
  }),

  remove: async (groupId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/book`, { method: 'DELETE' }),

  checkAccess: async (groupId: string) =>
    api<{ canView: boolean; canRead: boolean; canShareQuotes: boolean }>(
      `/groups/${groupId}/book/access`, { method: 'GET' }
    ),
};

// ══════════════════════════════════════════════════════════════
// STAGES
// ══════════════════════════════════════════════════════════════
export const clubStagesAPI = {
  list: async (groupId: string) =>
    api<ClubStage[]>(`/groups/${groupId}/stages`, { method: 'GET' }),

  create: async (groupId: string, data: Partial<ClubStage>) =>
    api<ClubStage>(`/groups/${groupId}/stages`, {
      method: 'POST', body: JSON.stringify(data)
    }),

  update: async (groupId: string, stageId: string, data: Partial<ClubStage>) =>
    api<ClubStage>(`/groups/${groupId}/stages/${stageId}`, {
      method: 'PUT', body: JSON.stringify(data)
    }),

  delete: async (groupId: string, stageId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/stages/${stageId}`, { method: 'DELETE' }),
};

// ══════════════════════════════════════════════════════════════
// QUOTES
// ══════════════════════════════════════════════════════════════
export const clubQuotesAPI = {
  list: async (groupId: string, cursor?: string, limit = 20) => {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    params.set('limit', limit.toString());
    return api<{ quotes: ClubQuote[]; hasMore: boolean; nextCursor: string | null }>(
      `/groups/${groupId}/quotes?${params}`, { method: 'GET' }
    );
  },

  add: async (groupId: string, data: { quoteText: string; pageReference?: number; reflection?: string; stageId?: string }) =>
    api<ClubQuote>(`/groups/${groupId}/quotes`, {
      method: 'POST', body: JSON.stringify(data)
    }),

  delete: async (groupId: string, quoteId: string) =>
    api<{ success: boolean }>(`/groups/${groupId}/quotes/${quoteId}`, { method: 'DELETE' }),
};

// ══════════════════════════════════════════════════════════════
// AUDIT LOG
// ══════════════════════════════════════════════════════════════
export const clubAuditAPI = {
  list: async (groupId: string, cursor?: string, limit = 30) => {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    params.set('limit', limit.toString());
    return api<{ entries: AuditLogEntry[]; hasMore: boolean; nextCursor: string | null }>(
      `/groups/${groupId}/audit?${params}`, { method: 'GET' }
    );
  },
};

// ══════════════════════════════════════════════════════════════
// FILES — رفع مرفقات المحادثة (حتى 100MB)
// العقد المطلوب من الخادم: POST /groups/:id/files (multipart/form-data، الحقل «file»)
// يردّ بـ { url, fileName?, mimeType?, size? } ويكون الرابط قابلاً للقراءة من أعضاء المجموعة.
// ══════════════════════════════════════════════════════════════
export const CLUB_FILE_MAX_BYTES = 100 * 1024 * 1024;

export const clubFilesAPI = {
  upload: (
    groupId: string,
    file: File,
    onProgress?: (pct: number) => void,
    hash?: string
  ): Promise<{ ok: boolean; url?: string; error?: string }> =>
    new Promise((resolve) => {
      if (file.size > CLUB_FILE_MAX_BYTES) { resolve({ ok: false, error: 'FILE_TOO_LARGE' }); return; }
      const base = readingClubAuth.API_BASE;
      const token = readingClubAuth.getToken();
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${base}/groups/${groupId}/files${hash ? `?hash=${encodeURIComponent(hash)}` : ''}`);
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.timeout = 15 * 60 * 1000;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      };
      xhr.onerror = () => resolve({ ok: false, error: 'NETWORK' });
      xhr.ontimeout = () => resolve({ ok: false, error: 'TIMEOUT' });
      xhr.onload = () => {
        let body: any = {};
        try { body = JSON.parse(xhr.responseText || '{}'); } catch {}
        if (xhr.status >= 200 && xhr.status < 300) {
          let url: string | undefined = body.url || body.data?.url || body.file?.url;
          if (url && url.startsWith('/')) url = base.replace(/\/api\/?$/, '') + url;
          if (url) { onProgress?.(100); resolve({ ok: true, url }); return; }
          resolve({ ok: false, error: 'NO_URL' });
          return;
        }
        resolve({ ok: false, error: xhr.status === 404 ? 'NOT_SUPPORTED' : (body.error || `HTTP ${xhr.status}`) });
      };
      const fd = new FormData();
      fd.append('file', file, file.name);
      xhr.send(fd);
    }),

  /** ملف مرفوع سابقاً بنفس البصمة في هذا النادي؟ (يوفّر الرفع والمساحة) */
  byHash: async (groupId: string, hash: string): Promise<{ url: string; size: number } | null> => {
    try {
      const token = readingClubAuth.getToken();
      const base = readingClubAuth.API_BASE;
      const r = await fetch(`${base}/groups/${groupId}/files/by-hash/${encodeURIComponent(hash)}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
      if (!r.ok) return null;
      const b: any = await r.json();
      return b?.url ? { url: b.url.startsWith('/') ? base.replace(/\/api\/?$/, '') + b.url : b.url, size: b.size || 0 } : null;
    } catch { return null; }
  },

  /** هل تتّسع حصّة النادي/الخادم لملف بهذا الحجم؟ (قبل رفع الملف الكبير) */
  quota: async (groupId: string, size: number): Promise<{ ok: boolean; reason?: string }> => {
    try {
      const token = readingClubAuth.getToken();
      const r = await fetch(`${readingClubAuth.API_BASE}/groups/${groupId}/files/quota?size=${size}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
      if (!r.ok) return { ok: true }; // خادم بلا هذا المسار: لا نمنع المحاولة
      const b: any = await r.json();
      return b?.ok === false ? { ok: false, reason: b.reason } : { ok: true };
    } catch { return { ok: true }; }
  },

  /** حذف نسخة سحابية (عند حذف الكتاب من المنافسة) — بلا أثر إن فشل */
  remove: async (fileUrl: string): Promise<void> => {
    try {
      const m = /\/groups\/([^/]+)\/files\/([^/?#]+)/.exec(fileUrl);
      const token = readingClubAuth.getToken();
      if (!m || !token) return;
      await fetch(`${readingClubAuth.API_BASE}/groups/${m[1]}/files/${m[2]}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    } catch { /* noop */ }
  },
};
