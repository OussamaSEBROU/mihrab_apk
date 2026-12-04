// نافذة ترقية عضو إلى مشرف وتحديد صلاحياته بدقّة (رتبة جاهزة + تفعيل/تعطيل كل صلاحية).
import React, { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import type { MemberPermissions } from '../../types/readingClub';

type Role = 'full_admin' | 'content_admin' | 'member_admin' | 'discussion_mod';

const ALL: (keyof MemberPermissions)[] = [
  'manage_group_info', 'manage_members', 'manage_admins', 'manage_invite_links', 'post_messages', 'delete_messages',
  'edit_others_messages', 'pin_messages', 'manage_discussions', 'manage_stages', 'manage_spoilers', 'manage_shared_book',
  'manage_book_access', 'manage_quotes', 'manage_notifications', 'view_member_list', 'view_member_reading_status',
  'archive_group', 'delete_group',
];

const LABELS: Record<string, string> = {
  manage_group_info: 'تعديل معلومات النادي', manage_members: 'إدارة الأعضاء (كتم/إزالة/حظر)', manage_admins: 'ترقية المشرفين وتحديد صلاحياتهم',
  manage_invite_links: 'إدارة روابط الدعوة', post_messages: 'النشر في النقاش', delete_messages: 'حذف الرسائل',
  edit_others_messages: 'تعديل رسائل الآخرين', pin_messages: 'تثبيت الرسائل', manage_discussions: 'إدارة النقاشات',
  manage_stages: 'إدارة المراحل', manage_spoilers: 'إدارة التنبيه من الحرق', manage_shared_book: 'إدارة كتب النادي والمنافسات',
  manage_book_access: 'التحكم بوصول الكتاب', manage_quotes: 'إدارة الاقتباسات', manage_notifications: 'إدارة الإشعارات',
  view_member_list: 'عرض قائمة الأعضاء', view_member_reading_status: 'عرض تقدّم قراءة الأعضاء',
  archive_group: 'أرشفة النادي', delete_group: 'حذف النادي',
};

const PRESETS: Record<Role, { label: string; hint: string; perms: (keyof MemberPermissions)[] }> = {
  full_admin: { label: 'مشرف أول', hint: 'كل شيء عدا الأرشفة والحذف', perms: ALL.filter(p => p !== 'archive_group' && p !== 'delete_group') },
  content_admin: { label: 'مشرف محتوى', hint: 'الكتب والمنافسات والمراحل والاقتباسات', perms: ['post_messages', 'pin_messages', 'manage_stages', 'manage_spoilers', 'manage_shared_book', 'manage_book_access', 'manage_quotes', 'view_member_list', 'view_member_reading_status'] },
  member_admin: { label: 'مشرف أعضاء', hint: 'الأعضاء والدعوات', perms: ['post_messages', 'manage_members', 'manage_invite_links', 'view_member_list', 'view_member_reading_status'] },
  discussion_mod: { label: 'مشرف نقاش', hint: 'النقاش فقط', perms: ['post_messages', 'delete_messages', 'edit_others_messages', 'pin_messages', 'manage_discussions', 'manage_spoilers', 'view_member_list'] },
};

const toMap = (list: (keyof MemberPermissions)[]) => {
  const m: any = {};
  ALL.forEach(k => { m[k] = list.includes(k); });
  return m as MemberPermissions;
};

interface Props {
  memberName: string;
  initialRole?: string;
  initialPerms?: Partial<MemberPermissions>;
  onSave: (role: Role, perms: MemberPermissions) => Promise<void>;
  onClose: () => void;
}

const AdminPermissionsDialog: React.FC<Props> = ({ memberName, initialRole, initialPerms, onSave, onClose }) => {
  const startRole: Role = (['full_admin', 'content_admin', 'member_admin', 'discussion_mod'] as string[]).includes(initialRole || '')
    ? (initialRole as Role) : 'content_admin';
  const [role, setRole] = useState<Role>(startRole);
  const [perms, setPerms] = useState<MemberPermissions>(() =>
    initialPerms && Object.keys(initialPerms).length ? ({ ...toMap([]), ...initialPerms } as MemberPermissions) : toMap(PRESETS[startRole].perms));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const pick = (r: Role) => { setRole(r); setPerms(toMap(PRESETS[r].perms)); };
  const count = ALL.filter(k => perms[k]).length;

  const save = async () => {
    setSaving(true); setErr('');
    try { await onSave(role, perms); } catch (e: any) { setErr(e?.message || 'تعذّر الحفظ'); setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[14000] bg-black/90 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-[#0b120b] border border-white/10 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <div className="min-w-0">
            <h3 className="font-black text-sm text-white truncate">صلاحيات المشرف</h3>
            <p className="text-[11px] text-white/40 truncate">{memberName} · {count}/{ALL.length}</p>
          </div>
          <button onClick={onClose} className="p-2 text-white/50"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto p-4 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(PRESETS) as Role[]).map(r => (
              <button key={r} onClick={() => pick(r)}
                className={`text-start p-3 rounded-xl border ${role === r ? 'border-red-500/60 bg-red-900/20' : 'border-white/10 bg-white/[0.03]'}`}>
                <div className="text-xs font-black text-white">{PRESETS[r].label}</div>
                <div className="text-[10px] text-white/40 mt-0.5 leading-snug">{PRESETS[r].hint}</div>
              </button>
            ))}
          </div>
          <div className="space-y-1">
            {ALL.map(k => (
              <label key={k} className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg bg-white/[0.03]">
                <span className="text-xs font-bold text-white/80">{LABELS[k]}</span>
                <input type="checkbox" checked={!!perms[k]} onChange={e => setPerms(p => ({ ...p, [k]: e.target.checked }))}
                  className="w-5 h-5 accent-red-600 shrink-0" />
              </label>
            ))}
          </div>
          <p className="text-[10px] text-white/30 leading-relaxed">
            الرتبة الجاهزة تملأ الصلاحيات تلقائياً ويمكنك تعديلها بعدها. تُرسَل الرتبة والصلاحيات إلى السيرفر، وهو من يطبّقها.
          </p>
          {err && <p className="text-xs text-red-400 font-bold">{err}</p>}
        </div>
        <div className="p-4 border-t border-white/10 flex gap-3">
          <button onClick={onClose} className="flex-1 py-3 rounded-xl bg-white/5 text-white/60 text-xs font-black">إلغاء</button>
          <button onClick={save} disabled={saving} className="flex-1 py-3 rounded-xl bg-red-600 text-white text-xs font-black disabled:opacity-40 flex items-center justify-center gap-2">
            {saving && <Loader2 size={14} className="animate-spin" />}حفظ
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminPermissionsDialog;
