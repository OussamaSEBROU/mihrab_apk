import React, { useState, useEffect, useRef } from 'react';
import { addPendingJoin } from '../../services/joinInbox';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Loader2, Users, BookOpen, AlertCircle, CheckCircle, RefreshCw } from 'lucide-react';
import { ReadingClub, ClubUserProfile } from '../../types/readingClub';
import { clubInvitesAPI } from '../../services/readingClubAPI';
import { readingClubAuth } from '../../services/readingClubAuth';

const MotionDiv = motion.div as any;

interface Props {
  lang: 'ar' | 'en';
  inviteToken: string;
  userProfile: ClubUserProfile | null;
  onJoined: (club: ReadingClub) => void;
  onBack: () => void;
}

export default function ClubInvitePreview({ lang, inviteToken, userProfile, onJoined, onBack }: Props) {
  const isRTL = lang === 'ar';
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [joinStatus, setJoinStatus] = useState('');
  // اسم المنضمّ يُكتب قبل الانضمام (يُعرض للأعضاء)
  const [nickname, setNickname] = useState(userProfile?.nickname || '');

  const autoTried = useRef('');

  const fetchPreview = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await clubInvitesAPI.preview(inviteToken);
      if (res.ok && res.data) {
        setPreview(res.data);
      } else {
        setError(res.error || (isRTL ? 'رابط الدعوة غير صالح أو منتهي' : 'Invalid or expired invite link'));
      }
    } catch (err: any) {
      setError(isRTL ? 'رابط الدعوة غير صالح أو منتهي' : 'Invalid or expired invite link');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPreview();
  }, [inviteToken]);

  const handleJoin = async () => {
    if (!userProfile) return;
    const name = nickname.trim();
    if (!name) { setError(isRTL ? 'اكتب اسمك قبل الانضمام' : 'Enter your name before joining'); return; }
    setIsJoining(true);
    setError('');
    try {
      if (name !== userProfile.nickname) {
        await readingClubAuth.updateProfile({ nickname: name }).catch(() => false);
      }
      const res = await clubInvitesAPI.join(inviteToken);
      if (res.ok && res.data) {
        if (res.data.status === 'pending') {
          setJoinStatus('pending');
          addPendingJoin(inviteToken, preview?.group?.name || '');
        } else if (res.data.group) {
          onJoined(res.data.group);
        } else {
          onBack();
        }
      } else {
        setError(res.error || (isRTL ? 'فشل الانضمام للنادي' : 'Failed to join club'));
      }
    } catch (err: any) {
      setError(isRTL ? 'فشل الانضمام للنادي' : 'Failed to join club');
    } finally {
      setIsJoining(false);
    }
  };

  // انضمام مباشر: بمجرد فتح الرابط وتوفر اسم المستخدم ينضم دون ضغطة تأكيد (مرة لكل رابط)
  useEffect(() => {
    if (preview && !isJoining && !joinStatus && userProfile?.nickname?.trim() && autoTried.current !== inviteToken) {
      autoTried.current = inviteToken;
      handleJoin();
    }
  }, [preview, userProfile, inviteToken]);

  return (
    <div className="flex flex-col h-full bg-[#000a00] text-white" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="p-4">
        <button onClick={onBack} className="text-red-600 p-2 hover:bg-red-900/20 rounded-full">
          {isRTL ? <ArrowRight size={24} /> : <ArrowLeft size={24} />}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        {isLoading ? (
          <Loader2 className="animate-spin text-red-600" size={48} />
        ) : error && !preview ? (
          <MotionDiv initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-red-900/20 border border-red-600/50 rounded-2xl p-8 text-center max-w-sm w-full">
            <AlertCircle className="mx-auto text-red-500 mb-4" size={48} />
            <h2 className="font-black uppercase tracking-widest text-lg mb-2 text-red-500">{isRTL ? 'خطأ' : 'Error'}</h2>
            <p className="text-gray-300 text-sm mb-6">{error}</p>
            <button onClick={fetchPreview} className="w-full bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-widest py-3 rounded-xl flex items-center justify-center gap-2 transition-colors">
              <RefreshCw size={20} />
              {isRTL ? 'حاول مرة أخرى' : 'Try Again'}
            </button>
          </MotionDiv>
        ) : joinStatus === 'pending' ? (
          <MotionDiv initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-gray-900 border border-green-600/50 rounded-2xl p-8 text-center max-w-sm w-full">
            <CheckCircle className="mx-auto text-green-500 mb-4" size={48} />
            <h2 className="font-black uppercase tracking-widest text-lg mb-2 text-green-500">{isRTL ? 'تم الإرسال' : 'Request Sent'}</h2>
            <p className="text-gray-300 text-sm">{isRTL ? 'طلب الانضمام الخاص بك قيد المراجعة.' : 'Your join request is pending approval.'}</p>
          </MotionDiv>
        ) : preview ? (
          <MotionDiv initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-gradient-to-b from-gray-900 to-black border border-gray-800 rounded-3xl p-8 w-full max-w-sm shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-red-900 via-red-600 to-red-900"></div>
            
            <div className="text-center mb-8">
              {preview.group?.avatarUrl && (
                <img src={preview.group.avatarUrl} alt="Club Avatar" className="w-20 h-20 rounded-full mx-auto mb-4 border-2 border-red-600/50 object-cover" />
              )}
              <h1 className="font-black mb-2 px-2" style={{ fontSize: 20, lineHeight: 1.4, letterSpacing: 0, wordBreak: 'break-word' }}>{preview.group?.name || ''}</h1>
              {preview.group?.description && <p className="text-gray-400 text-sm">{preview.group?.description}</p>}
            </div>

            <div className="space-y-4 mb-8">
              <div className="flex items-center gap-3 bg-black/50 p-3 rounded-xl border border-gray-800/50">
                <BookOpen className="text-red-600" size={20} />
                <span className="text-sm font-bold text-gray-300">{preview.group?.currentBookTitle || (isRTL ? 'كتاب غير محدد' : 'No book set')}</span>
              </div>
              <div className="flex items-center gap-3 bg-black/50 p-3 rounded-xl border border-gray-800/50">
                <Users className="text-red-600" size={20} />
                <span className="text-sm font-bold text-gray-300">{preview.group?.memberCount || 0} {isRTL ? 'أعضاء' : 'Members'}</span>
              </div>
            </div>

            {error && (
              <div className="mb-4 text-center text-red-500 text-sm font-bold bg-red-900/20 p-3 rounded-xl border border-red-500/50 flex flex-col items-center gap-2">
                <span>{error}</span>
                <button onClick={() => setError('')} className="flex items-center gap-1 text-xs bg-red-600/20 px-3 py-1 rounded-full hover:bg-red-600/40">
                  <RefreshCw size={12} />
                  {isRTL ? 'إخفاء الخطأ' : 'Dismiss'}
                </button>
              </div>
            )}

            {userProfile && (
              <div className="mb-4">
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2">
                  {isRTL ? 'اسمك في النادي' : 'YOUR NAME IN THE CLUB'}
                </label>
                <input
                  value={nickname}
                  onChange={e => setNickname(e.target.value)}
                  maxLength={30}
                  autoComplete="off"
                  placeholder={isRTL ? 'اكتب اسمك…' : 'Type your name…'}
                  className="w-full bg-black/50 border border-white/10 rounded-xl py-3 px-4 text-white font-bold focus:outline-none focus:border-red-500"
                />
              </div>
            )}

            {!userProfile ? (
              <div className="text-center text-yellow-500 text-sm font-bold bg-yellow-900/20 p-4 rounded-xl">
                {isRTL ? 'يجب إعداد ملفك الشخصي أولاً للانضمام.' : 'You must setup your profile first to join.'}
              </div>
            ) : (
              <button onClick={handleJoin} disabled={isJoining || !nickname.trim()} className="w-full bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-widest py-4 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50">
                {isJoining ? <Loader2 className="animate-spin" size={20} /> : (isRTL ? 'انضمام للنادي' : 'Join Club')}
              </button>
            )}
          </MotionDiv>
        ) : null}
      </div>
    </div>
  );
}
