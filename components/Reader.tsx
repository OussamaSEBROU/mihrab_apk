import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence, useMotionValue, animate } from 'framer-motion';
import type { Language, Book, ChatMessage, Annotation } from '../types';
import { translations } from '../i18n/translations';
import { storageService } from '../services/storageService';
import { pdfStorage } from '../services/pdfStorage';
import { syncBridge } from '../services/syncBridge';
import { challengeService } from '../services/challengeService';
import ChallengeLeaderboard from './ChallengeLeaderboard';
import WisdomIndex from './WisdomIndex';
import PageTranslateOverlay, { type OverlayState } from './PageTranslateOverlay';
import { locateEmphasis, emphasisSignature, type UserMark } from '../services/aiEmphasis';
import { AI_STATE_EVENT, getAiState, refreshAiStatus, translatePage, peekTranslationFull, aiTipSeen, markAiTipSeen, getTargetLang, setTargetLang, type AiState } from '../services/aiTranslate';
import AnnotationEditor, { type AnnotationPatch } from './AnnotationEditor';
import { 
  ChevronLeft, ChevronRight, Maximize2, Highlighter, 
  PenTool, MessageSquare, Trash2, X, MousePointer2, 
  ListOrdered, Volume2, CloudLightning, Waves, 
  Moon, Bird, Flame, VolumeX, Sparkles, Search, Droplets,
  Edit3, Sun, Clock, BoxSelect, Palette, Check, LayoutGrid,
  FileAudio, Users, Send, MessageCircle, Share2, Zap,
  Mic, MicOff, Hand, Ghost, BookOpen,
  PhoneOff, Video, VideoOff, MoreVertical, Monitor, ArrowLeft,
  Underline, Trophy, Languages
} from 'lucide-react';
import { Socket } from 'socket.io-client';
import Peer from 'simple-peer';
declare const pdfjsLib: any;
const MotionDiv = motion.div as any;
const MotionHeader = motion.header as any;
interface ReaderProps {
  book: Book;
  lang: Language;
  userId?: string;
  onBack: () => void;
  onStatsUpdate: (starReached?: number | null) => void;
  socket?: Socket | null;
  roomId?: string | null;
  roomData?: any;
}
interface RoomMember {
  id: string;
  name: string;
  currentPage: number;
  isMicActive?: boolean;
  isHandRaised?: boolean;
}
interface VoiceSignalPayload {
  from: string;
  signal: any;
}
interface MemberMovedPayload {
  id: string;
  page: number;
}
interface MemberCursorPayload {
  id: string;
  cursor: { x: number, y: number };
}
interface NewReactionPayload {
  id: string;
  reaction: string;
}
interface MicStatusPayload {
  id: string;
  active: boolean;
}
interface HandRaisedPayload {
  id: string;
  raised: boolean;
}
type Tool = 'view' | 'highlight' | 'underline' | 'box' | 'note';
const COLORS = [
  { name: 'Yellow', hex: '#fbbf24' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Purple', hex: '#a855f7' }
];
const SOUNDS = [
  { id: 'none', icon: VolumeX, url: '' },
  { id: 'rain', icon: CloudLightning, url: '/assets/sounds/rain.mp3' },
  { id: 'sea', icon: Waves, url: '/assets/sounds/sea.mp3' },
  { id: 'river', icon: Droplets, url: '/assets/sounds/river.mp3' },
  { id: 'night', icon: Moon, url: '/assets/sounds/night.mp3' },
  { id: 'birds', icon: Bird, url: '/assets/sounds/birds.mp3' },
  { id: 'fire', icon: Flame, url: '/assets/sounds/fire.mp3' }
];
const TOOL_ICONS = {
  view: MousePointer2,
  highlight: Highlighter,
  underline: Underline,
  box: BoxSelect,
  note: MessageSquare
};
const Reader: React.FC<ReaderProps> = ({ book, lang, userId, onBack, onStatsUpdate, socket, roomId, roomData }) => {
  const [isZenMode, setIsZenMode] = useState(false);
  const [isNightMode, setIsNightMode] = useState(false);
  // الترجمة السياقية بالذكاء الاصطناعي (للمقبولين فقط)
  const [aiStatus, setAiStatus] = useState<AiState>(() => getAiState());
  const [aiOpen, setAiOpen] = useState(false);
  const [aiView, setAiView] = useState<OverlayState>({ loading: false });
  const [aiTip, setAiTip] = useState(false);
  const [aiLang, setAiLang] = useState<string | null>(() => getTargetLang());
  const [aiPicking, setAiPicking] = useState(false);
  const aiReq = useRef(0);
  const [showControls, setShowControls] = useState(true);
  const [pages, setPages] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(book.lastPage || 0);
  const [isLoading, setIsLoading] = useState(false);
  const [totalPages, setTotalPages] = useState(0);
  
  const [activeTool, setActiveTool] = useState<Tool>('view');
  const [activeColor, setActiveColor] = useState(COLORS[0].hex);
  const [annotations, setAnnotations] = useState<Annotation[]>(book.annotations || []);
  const annotationsRef = useRef<Annotation[]>(annotations);
  const applyAnnotations = (next: Annotation[], persist: boolean) => {
    annotationsRef.current = next;
    setAnnotations(next);
    if (persist) storageService.updateBookAnnotations(book.id, next);
  };
  const [isDrawing, setIsDrawing] = useState(false);
  // Zen edit: شريط الأدوات يلتصق بالجهة المقابلة لمنطقة التحديد (لا يحجب النص) ويتلاشى أثناء الرسم/التكبير بالقرص
  const [toolDock, setToolDock] = useState<'top' | 'bottom'>('bottom');
  const [startPos, setStartPos] = useState({ x: 0, y: 0 });
  const [currentRect, setCurrentRect] = useState<{ x: number, y: number, w: number, h: number } | null>(null);
  
  const [editingAnnoId, setEditingAnnoId] = useState<string | null>(null);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [isGoToPageOpen, setIsGoToPageOpen] = useState(false);
  const [isSoundPickerOpen, setIsSoundPickerOpen] = useState(false);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [isThumbnailsOpen, setIsThumbnailsOpen] = useState(false);
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const [pdfRequestSent, setPdfRequestSent] = useState(false);
  const [activeSoundId, setActiveSoundId] = useState('none');
  const [volume, setVolume] = useState(0.5);
  const [customSoundName, setCustomSoundName] = useState('');
  const [targetPageInput, setTargetPageInput] = useState('');
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [zoomScale, setZoomScale] = useState(1);
  const [isPinching, setIsPinching] = useState(false);
  const [direction, setDirection] = useState(0); 
  const [thumbCache, setThumbCache] = useState<Record<number, string>>({});
  const [thumbRange, setThumbRange] = useState({ start: 0, end: 20 });
  const thumbInitialScrollDone = useRef(false);
  const pdfDocRef = useRef<any>(null);
  const PAGE_CACHE_MAX = 8;
  const [isFlashcardMode, setIsFlashcardMode] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const [memberCursors, setMemberCursors] = useState<Record<string, { x: number, y: number, name: string }>>({});
  const [activeReactions, setActiveReactions] = useState<any[]>([]);
  const [isMembersListOpen, setIsMembersListOpen] = useState(false);
  const [isMicActive, setIsMicActive] = useState(false);
  const [isSpeakerActive, setIsSpeakerActive] = useState(true);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [showCopySuccess, setShowCopySuccess] = useState(false);
  const [speakingMembers, setSpeakingMembers] = useState<Set<string>>(new Set());
  // بعد الانضمام لمنافسة نادٍ عبر العرض الجديد يُفتح الكتاب على لوحة الصدارة مباشرة
  const [isChallengeOpen, setIsChallengeOpen] = useState(() => {
    try { if (sessionStorage.getItem('mihrab_open_board') === book.id) { sessionStorage.removeItem('mihrab_open_board'); return true; } } catch { /* noop */ }
    return false;
  });
  // حالة بدل استدعاء الخدمة في كل render (القارئ يُعاد رسمه كل ثانية ومع كل حرف)
  const [hasActiveChallenge, setHasActiveChallenge] = useState(() => !!challengeService.getChallengeForBook(book.id));
  useEffect(() => {
    setHasActiveChallenge(!!challengeService.getChallengeForBook(book.id));
  }, [book.id, isChallengeOpen]);
  const challengeSyncRef = useRef<number>(0); // tracks last challenge sync time
  const [peers, setPeers] = useState<Record<string, Peer.Instance>>({});
  const streamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, Peer.Instance>>({});
  const isAdmin = socket && roomData?.adminId === userId;
  
  const initialPinchDistance = useRef<number | null>(null);
  const initialScaleOnPinch = useRef<number>(1);
  const timerRef = useRef<number | null>(null);
  const sessionSecondsRef = useRef<number>(0);
  const lastSyncedSecondsRef = useRef<number>(0);
  const onStatsUpdateRef = useRef(onStatsUpdate);
  const onBackRef = useRef(onBack);
  onStatsUpdateRef.current = onStatsUpdate;
  onBackRef.current = onBack;
  const pageRef = useRef<HTMLDivElement>(null);
  // إطار الصفحة المرجعي (نسبة 1:1.41 داخل الحاوية): كل التظليل/التسطير/التأطير تُحسب بالنسبة له،
  // فلا تنزاح العلامات بين الوضع العادي ووضع الاستغراق (كانت تُحسب بالنسبة لحاوية بملء الشاشة).
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameBox, setFrameBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = pageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const cw = el.clientWidth, ch = el.clientHeight;
      if (!cw || !ch) return;
      const w = Math.min(cw, ch / 1.41);
      setFrameBox(prev => (prev && Math.abs(prev.w - w) < 0.5 ? prev : { w, h: w * 1.41 }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isZenMode]);
  // ── زوم وتحريك بلا إعادة رسم: القيم الحيّة في motion values ومراجع، لا في state (ثبات تام أثناء اللمس) ──
  const scaleMV = useMotionValue(1);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const scaleRef = useRef(1);
  const [isZoomed, setIsZoomed] = useState(false);
  const gesture = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    d0: number; s0: number; mid0: { x: number; y: number }; pan0: { x: number; y: number };
    start: { x: number; y: number }; overX: number;
  }>({ mode: 'none', d0: 1, s0: 1, mid0: { x: 0, y: 0 }, pan0: { x: 0, y: 0 }, start: { x: 0, y: 0 }, overX: 0 });
  /** حدود التحريك: لا تخرج حافة الصفحة المكبَّرة إلى داخل الشاشة (لا فراغ خارج الصفحة) */
  const clampPan = (x: number, y: number, s: number) => {
    const el = pageRef.current;
    const host = el?.parentElement;
    if (!el || !host) return { x: 0, y: 0, ox: 0 };
    const vw = host.clientWidth, vh = host.clientHeight;
    const mx = Math.max(0, (el.offsetWidth * s - vw) / 2);
    const my = Math.max(0, (el.offsetHeight * s - vh) / 2);
    const cx = Math.max(-mx, Math.min(mx, x));
    const cy = Math.max(-my, Math.min(my, y));
    return { x: cx, y: cy, ox: x - cx };
  };
  const applyTransform = (s: number, x: number, y: number) => {
    const c = clampPan(x, y, s);
    scaleRef.current = s;
    scaleMV.set(s); panX.set(c.x); panY.set(c.y);
    const z = s > 1.02;
    setIsZoomed(prev => (prev === z ? prev : z));
    return c;
  };
  // تغيّر الزوم من خارج اللمس (تغيير الصفحة، الاستغراق): نعيد الضبط بسلاسة
  useEffect(() => {
    if (Math.abs(scaleRef.current - zoomScale) < 0.001) return;
    scaleRef.current = zoomScale;
    animate(scaleMV, zoomScale, { duration: 0.18 });
    if (zoomScale <= 1.02) { animate(panX, 0, { duration: 0.18 }); animate(panY, 0, { duration: 0.18 }); setIsZoomed(false); }
  }, [zoomScale]); // eslint-disable-line react-hooks/exhaustive-deps
  const containerRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const controlsTimeoutRef = useRef<number | null>(null);
  const enqueueWindowRef = useRef<any>(null);
  const pageReadyRef = useRef(false);
  // قيم حيّة لاستخدامها داخل المؤقّت (الـ closure القديم كان يرسل الصفحة 0 والإنجاز 0% للمنافسة)
  const currentPageRef = useRef(currentPage);
  const totalPagesRef = useRef(totalPages);
  currentPageRef.current = currentPage;
  totalPagesRef.current = totalPages;
  // دقائق لوحة الصدارة = المجموع التراكمي لنفس الكتاب: ما سُجّل قبل فتح القارئ + جلسة القراءة الحالية
  const baseSecondsRef = useRef<number>((() => {
    try { return storageService.getBooks().find(b => b.id === book.id)?.timeSpentSeconds ?? book.timeSpentSeconds ?? 0; }
    catch { return book.timeSpentSeconds || 0; }
  })());
  const getTotalMinutes = (sessionSecs: number) => Math.floor((baseSecondsRef.current + (sessionSecs || 0)) / 60);
  const getLiveStars = () => {
    try { return storageService.getBooks().find(b => b.id === book.id)?.stars || book.stars || 0; } catch { return book.stars || 0; }
  };
  const t = translations[lang];
  const isRTL = lang === 'ar';
  const fontClass = isRTL ? 'font-ar' : 'font-en';
  // TRUE-READING TIMER: Only counts when PDF page is loaded AND visible.
  // Uses pageReadyRef to gate counting — zero phantom seconds during PDF loading.
  // Uses timerRef for immediate suspension on back-button click.
  // Periodic sync every 30s ensures Dashboard/Notifications always reflect real-time reading.
  useEffect(() => {
    const syncDelta = () => {
      const total = sessionSecondsRef.current;
      const delta = total - lastSyncedSecondsRef.current;
      if (delta > 0) {
        const result = storageService.updateBookStats(book.id, delta);
        lastSyncedSecondsRef.current = total;
        onStatsUpdateRef.current(result.starReached);
      }
    };
    const startTimer = () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        if (document.visibilityState === 'visible' && pageReadyRef.current) {
          setSessionSeconds(prev => {
            const next = prev + 1;
            sessionSecondsRef.current = next;
            // Sync to storage every 30 seconds
            if (next % 30 === 0) {
              syncDelta();
              try { syncBridge.recordActivity(); } catch { /* تتبّع النشاط غير حيوي: لا يجوز أن يُسقط القارئ */ }   // Track activity for re-engagement system
              // Sync challenge progress every 60 seconds
              if (next % 60 === 0 && challengeService.getChallengeForBook(book.id)) {
                challengeService.syncProgress(
                  book.id,
                  currentPageRef.current,
                  totalPagesRef.current,
                  getTotalMinutes(next),
                  getLiveStars()
                );
              }
            }
            return next;
          });
        }
      }, 1000);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startTimer();
      } else {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        syncDelta(); // Save when app goes background
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    startTimer();
    return () => {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      syncDelta(); // Final save on unmount
    };
  }, [book.id]);
  const formatSessionTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs > 0 ? hrs + ':' : ''}${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };
  useEffect(() => {
    if (!socket || !roomId) return;
    socket.on("pdf-requested", async ({ bookId, requesterId }: { bookId: string, requesterId: string }) => {
      if (isAdmin && bookId === book.id) {
        const data = await pdfStorage.getFile(bookId);
        if (data) socket.emit("send-pdf", { roomId, bookId, requesterId, pdfData: data });
      }
    });
    socket.on("pdf-received", async ({ bookId, pdfData }: { bookId: string, pdfData: ArrayBuffer }) => {
      if (bookId === book.id) {
        await pdfStorage.saveFile(bookId, pdfData);
        setPdfRequestSent(false);
      }
    });
    const setupVoice = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        streamRef.current = stream;
        stream.getAudioTracks().forEach(track => track.enabled = isMicActive);
      } catch (err) { console.error("Voice error", err); }
    };
    setupVoice();
    socket.on("room-updated", (data: { members: RoomMember[] }) => {
      setMembers(data.members);
      if (streamRef.current) {
        data.members.forEach((member: RoomMember) => {
          if (member.id !== userId && !peersRef.current[member.id]) createPeer(member.id, streamRef.current!);
        });
      }
    });
    socket.on("voice-signal", ({ from, signal }: VoiceSignalPayload) => {
      const peer = peersRef.current[from];
      if (peer) peer.signal(signal);
      else if (streamRef.current) addPeer(signal, from, streamRef.current!);
    });
    const createPeer = (userToSignal: string, stream: MediaStream) => {
      const combinedStream = new MediaStream([...stream.getTracks()]);
      if (screenStreamRef.current) screenStreamRef.current.getTracks().forEach(track => combinedStream.addTrack(track));
      const peer = new Peer({ initiator: true, trickle: false, stream: combinedStream });
      peer.on("signal", (signal: any) => socket.emit("voice-signal", { signal, to: userToSignal, from: userId }));
      peer.on("stream", (stream: MediaStream) => {
        if (stream.getAudioTracks().length > 0) {
          const audio = document.createElement("audio");
          audio.srcObject = stream; audio.autoplay = true; audio.id = `audio-${userToSignal}`;
          document.body.appendChild(audio);
        }
      });
      peersRef.current[userToSignal] = peer;
      setPeers(prev => ({ ...prev, [userToSignal]: peer }));
    };
    const addPeer = (incomingSignal: any, callerId: string, stream: MediaStream) => {
      const combinedStream = new MediaStream([...stream.getTracks()]);
      const peer = new Peer({ initiator: false, trickle: false, stream: combinedStream });
      peer.on("signal", (signal: any) => socket.emit("voice-signal", { signal, to: callerId, from: userId }));
      peer.on("stream", (stream: MediaStream) => {
        if (stream.getAudioTracks().length > 0) {
          const audio = document.createElement("audio");
          audio.srcObject = stream; audio.autoplay = true; audio.id = `audio-${callerId}`;
          document.body.appendChild(audio);
        }
      });
      peer.signal(incomingSignal);
      peersRef.current[callerId] = peer;
      setPeers(prev => ({ ...prev, [callerId]: peer }));
    };
    return () => {
      socket.off("pdf-requested"); socket.off("pdf-received"); socket.off("room-updated"); socket.off("voice-signal");
      Object.values(peersRef.current).forEach(peer => peer.destroy());
      peersRef.current = {};
      if (streamRef.current) streamRef.current.getTracks().forEach(track => track.stop());
    };
  }, [socket, roomId, isAdmin, book.id, userId, isMicActive]);
  const handleUserActivity = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (!isToolsOpen && !isArchiveOpen && !isGoToPageOpen && !isSoundPickerOpen && !isThumbnailsOpen && !editingAnnoId) {
        setShowControls(false);
      }
    }, 4000);
  }, [isToolsOpen, isArchiveOpen, isGoToPageOpen, isSoundPickerOpen, isThumbnailsOpen, editingAnnoId]);
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') handlePageChange(currentPage - 1);
      else if (e.key === 'ArrowRight') handlePageChange(currentPage + 1);
      else if (e.key === 'Escape') { setIsToolsOpen(false); setIsArchiveOpen(false); setIsGoToPageOpen(false); setIsSoundPickerOpen(false); setIsThumbnailsOpen(false); setEditingAnnoId(null); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, totalPages]);
  const toggleZenMode = () => {
    setIsZenMode(!isZenMode);
    if (!isZenMode) {
      setIsZenMode(true); setZoomScale(1); setIsToolsOpen(false); setIsThumbnailsOpen(false);
    }
  };
  useEffect(() => {
    // ─── YIELD HELPER: real main-thread release, prevents UI freeze ──────────
    const yieldToMain = (): Promise<void> =>
      typeof (scheduler as any)?.yield === 'function'
        ? (scheduler as any).yield()
        : new Promise(r => setTimeout(r, 4)); // 4ms = one frame budget
    const loadPdf = async () => {
      setIsLoading(true); setIsPdfLoading(true);
      try {
        let data = await pdfStorage.getFile(book.id);
        if (!data && socket && roomId && !isAdmin) {
          socket.emit("request-pdf", { roomId, bookId: book.id, requesterId: userId });
          setPdfRequestSent(true); return;
        }
        if (!data) { setIsLoading(false); setIsPdfLoading(false); return; }
        const pdf = await pdfjsLib.getDocument({ data }).promise;
        const numPages = pdf.numPages; setTotalPages(numPages);
        const pageSlots: (string | null)[] = new Array(numPages).fill(null);
        let rendering = false; const queue: number[] = [];
        let thumbRendering = false; const thumbQueue: number[] = [];
        const thumbSlots: Record<number, string> = {};
        pdfDocRef.current = pdf;
        // ── HIGH-RES PAGE RENDERER (scale 1.5) ──
        const flushQueue = async () => {
          if (rendering || queue.length === 0) return;
          rendering = true;
          while (queue.length > 0) {
            const idx = queue.shift()!;
            if (pageSlots[idx]) continue;
            try {
              const p = await pdf.getPage(idx + 1);
              const vp = p.getViewport({ scale: 1.5 });
              const cv = document.createElement('canvas');
              cv.width = vp.width; cv.height = vp.height;
              const ctx = cv.getContext('2d', { alpha: false })!;
              await p.render({ canvasContext: ctx, viewport: vp }).promise;
              pageSlots[idx] = cv.toDataURL('image/jpeg', 0.82);
              cv.width = 0; cv.height = 0;
              setPages([...pageSlots]);
              await yieldToMain();
            } catch {}
          }
          rendering = false;
        };
        // ── MICRO-THUMBNAIL RENDERER (100px wide, JPEG 0.45 ≈ 5KB each) ──
        const flushThumbQueue = async () => {
          if (thumbRendering || thumbQueue.length === 0) return;
          thumbRendering = true;
          let batchCount = 0;
          while (thumbQueue.length > 0) {
            const idx = thumbQueue.shift()!;
            if (thumbSlots[idx]) continue;
            try {
              const p = await pdf.getPage(idx + 1);
              const baseW = p.getViewport({ scale: 1 }).width;
              const vp = p.getViewport({ scale: 100 / baseW });
              const cv = document.createElement('canvas');
              cv.width = vp.width; cv.height = vp.height;
              const ctx = cv.getContext('2d', { alpha: false })!;
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, cv.width, cv.height);
              await p.render({ canvasContext: ctx, viewport: vp }).promise;
              thumbSlots[idx] = cv.toDataURL('image/jpeg', 0.45);
              cv.width = 0; cv.height = 0;
              batchCount++;
              if (batchCount % 8 === 0 || thumbQueue.length === 0) {
                setThumbCache(prev => ({ ...prev, ...thumbSlots }));
              }
              await yieldToMain();
            } catch {}
          }
          thumbRendering = false;
          setThumbCache(prev => ({ ...prev, ...thumbSlots }));
        };
        const WINDOW = 2;
        const enqueueWindow = (center: number, isThumbnailRequest = false) => {
          // Evict high-res pages far from current to cap memory
          for (let i = 0; i < numPages; i++) {
            if (Math.abs(i - center) > WINDOW + 1 && pageSlots[i]) pageSlots[i] = null;
          }
          // Queue high-res pages around current reading position
          const priority = [center, center+1, center-1, center+2, center-2]
            .filter(i => i >= 0 && i < numPages && !pageSlots[i]);
          for (const p of priority.reverse()) {
            const existingIdx = queue.indexOf(p);
            if (existingIdx > -1) queue.splice(existingIdx, 1);
            queue.unshift(p);
          }
          flushQueue();
          // For thumbnails: queue MICRO-THUMBNAIL renders (not high-res)
          if (isThumbnailRequest) {
            for (let i = 0; i < numPages; i++) {
              if (!thumbSlots[i] && !thumbQueue.includes(i)) thumbQueue.push(i);
            }
            flushThumbQueue();
          }
        };
        (window as any).__pdfEnqueueWindow = enqueueWindow;
        enqueueWindow(currentPage);
        enqueueWindowRef.current = enqueueWindow;
        setIsLoading(false); setIsPdfLoading(false);
        pageReadyRef.current = true; // PDF loaded — timer may now count
      } catch (err) { setIsLoading(false); setIsPdfLoading(false); }
    };
    pageReadyRef.current = false; // Reset on new load cycle
    loadPdf();
    return () => {
      pageReadyRef.current = false;
      if (pdfDocRef.current) { pdfDocRef.current.destroy(); pdfDocRef.current = null; }
    };
  }, [book.id, roomId, socket, pdfRequestSent]);
  // ── الترجمة السياقية: تُترجم الصفحة الحالية عند الطلب فقط ──
  const pagesRef = useRef(pages); pagesRef.current = pages;
  const aiBookKey = (book as any).contentHash || String(book.id);
  useEffect(() => {
    const on = (e: any) => setAiStatus(e.detail as AiState);
    window.addEventListener(AI_STATE_EVENT, on);
    if (getAiState().status !== 'none') refreshAiStatus();
    return () => window.removeEventListener(AI_STATE_EVENT, on);
  }, []);
  const runAiTranslate = useCallback(async (code?: string) => {
    const target = code || getTargetLang();
    if (!target) { setAiPicking(true); return; }
    const my = ++aiReq.current;
    const pg = currentPageRef.current;
    setAiPicking(false);
    setAiView({ loading: true });
    const r = await translatePage({
      book: { id: book.id, title: book.title, author: (book as any).author, contentHash: (book as any).contentHash },
      page: pg, totalPages: totalPagesRef.current, lang: target, pdfDoc: pdfDocRef.current, pageImageUrl: pagesRef.current[pg],
    });
    if (my !== aiReq.current) return;
    setAiView(r.ok
      ? { loading: false, text: r.text, marks: r.marks, empty: r.empty, remaining: r.remaining }
      : { loading: false, error: r.error, retryAfterSec: r.retryAfterSec, until: r.until, reason: r.reason });
  }, [book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleAi = () => {
    if (aiOpen) { aiReq.current++; setAiOpen(false); setAiPicking(false); return; }
    setIsToolsOpen(false);   // شريط الأدوات كان يغطي رأس اللوحة
    setAiOpen(true);
    if (!aiTipSeen()) { setAiTip(true); markAiTipSeen(); }
    runAiTranslate();   // أول مرة بلا لغة محفوظة: يفتح اختيار اللغة بدل الترجمة
  };
  const pickAiLang = (code: string) => { setTargetLang(code); setAiLang(code); runAiTranslate(code); };
  // عند تغيير الصفحة: نُبقي الطبقة إن كانت ترجمتها محفوظة (بلا طلب)، وإلا نُخفيها ويبقى الزر متاحاً
  useEffect(() => {
    if (!aiOpen) return;
    const cached = aiLang ? peekTranslationFull(aiBookKey, currentPage, aiLang) : null;
    if (cached) { setAiPicking(false); setAiView({ loading: false, text: cached.t, marks: cached.m }); }
    else { aiReq.current++; setAiOpen(false); setAiPicking(false); }
  }, [currentPage]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePageChange = (newPage: number) => {
    if (newPage < 0 || newPage >= totalPages || newPage === currentPage) return;
    setDirection(newPage > currentPage ? 1 : -1);
    setCurrentPage(newPage); setZoomScale(1);
    if (socket && roomId) socket.emit("move-page", { roomId, page: newPage });
    if ((window as any).__pdfEnqueueWindow) (window as any).__pdfEnqueueWindow(newPage);
    storageService.updateBookPage(book.id, newPage);
  };
  const jumpToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseInt(targetPageInput) - 1;
    if (!isNaN(p)) handlePageChange(p);
    setIsGoToPageOpen(false); setTargetPageInput('');
  };
  const getRelativeCoords = (clientX: number, clientY: number) => {
    const target = frameRef.current || pageRef.current;
    if (!target) return { x: 0, y: 0 };
    const rect = target.getBoundingClientRect();
    const rawX = ((clientX - rect.left) / rect.width) * 100;
    const rawY = ((clientY - rect.top) / rect.height) * 100;
    return { x: Math.max(0, Math.min(100, rawX)), y: Math.max(0, Math.min(100, rawY)) };
  };
  const handleTouchStart = (e: React.TouchEvent) => {
    handleUserActivity();
    if (e.touches.length === 2) {
      const dist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY);
      initialPinchDistance.current = dist; initialScaleOnPinch.current = scaleRef.current; setIsPinching(true); setIsDrawing(false);
      gesture.current = {
        ...gesture.current, mode: 'pinch', d0: Math.max(1, dist), s0: scaleRef.current,
        mid0: { x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 },
        pan0: { x: panX.get(), y: panY.get() }, overX: 0,
      };
      return;
    }
    if (activeTool !== 'view' && e.touches.length === 1) { handleStart(e.touches[0].clientX, e.touches[0].clientY); return; }
    // تحريك الصفحة المكبَّرة بإصبع واحد
    if (activeTool === 'view' && e.touches.length === 1 && scaleRef.current > 1.02) {
      gesture.current = { ...gesture.current, mode: 'pan', start: { x: e.touches[0].clientX, y: e.touches[0].clientY }, pan0: { x: panX.get(), y: panY.get() }, overX: 0 };
    }
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && gesture.current.mode === 'pinch') {
      const g = gesture.current;
      const dist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY);
      const s = Math.max(1, Math.min((dist / g.d0) * g.s0, 4));
      const host = pageRef.current?.parentElement?.getBoundingClientRect();
      const mid = { x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 };
      if (host) {
        // النقطة تحت الإصبعين تبقى تحتهما أثناء الزوم (ويتبع المنتصف إن تحرّكا)
        const cx = host.left + host.width / 2, cy = host.top + host.height / 2;
        const px = (g.mid0.x - cx - g.pan0.x) / g.s0, py = (g.mid0.y - cy - g.pan0.y) / g.s0;
        applyTransform(s, mid.x - cx - px * s, mid.y - cy - py * s);
      } else applyTransform(s, 0, 0);
      return;
    }
    if (gesture.current.mode === 'pan' && e.touches.length === 1) {
      const g = gesture.current;
      const c = applyTransform(scaleRef.current, g.pan0.x + (e.touches[0].clientX - g.start.x), g.pan0.y + (e.touches[0].clientY - g.start.y));
      g.overX = c.ox;   // مقدار السحب الزائد عن حافة الصفحة (للانتقال بين الصفحات)
      return;
    }
    if (isDrawing && e.touches.length === 1) handleMove(e.touches[0].clientX, e.touches[0].clientY);
  };
  const handleStart = (clientX: number, clientY: number) => {
    handleUserActivity();
    if (activeTool === 'view' || isPinching) return;
    // إحداثيات الشاشة الفعلية (clientY) تعمل مع التكبير أيضاً: التحديد في النصف السفلي → الشريط أعلى، والعكس
    const nextDock = clientY > window.innerHeight * 0.5 ? 'top' : 'bottom';
    setToolDock(prev => (prev === nextDock ? prev : nextDock));
    const { x, y } = getRelativeCoords(clientX, clientY);
    if (activeTool === 'note') {
      const newNote: Annotation = { id: Math.random().toString(36).substr(2, 9), type: 'note', pageIndex: currentPage, x, y, text: '', title: '', color: activeColor };
      applyAnnotations([...annotationsRef.current, newNote], false); setEditingAnnoId(newNote.id); return;
    }
    setIsDrawing(true); setStartPos({ x, y }); setCurrentRect({ x, y, w: 0, h: 0 });
  };
  const handleMove = (clientX: number, clientY: number) => {
    if (!isDrawing || isPinching) return;
    const { x: currentX, y: currentY } = getRelativeCoords(clientX, clientY);
    setCurrentRect({ x: Math.min(startPos.x, currentX), y: Math.min(startPos.y, currentY), w: Math.abs(currentX - startPos.x), h: Math.abs(currentY - startPos.y) });
  };
  const handleEnd = () => {
    const g = gesture.current;
    if (g.mode === 'pinch') {
      // نثبّت الحالة النهائية؛ قريب من 1 ⇒ نعيد الصفحة لموضعها بالكامل
      if (scaleRef.current < 1.04) { applyTransform(1, 0, 0); setZoomScale(1); }
      else setZoomScale(scaleRef.current);
      g.mode = 'none';
    } else if (g.mode === 'pan') {
      g.mode = 'none';
      // سحب زائد عن حافة الصفحة المكبَّرة ⇒ الصفحة التالية/السابقة
      if (Math.abs(g.overX) > 70) { const goNext = g.overX < 0; g.overX = 0; handlePageChange(currentPage + (goNext ? 1 : -1)); }
      g.overX = 0;
    }
    if (isPinching) {
      setIsPinching(false);
      initialPinchDistance.current = null;
    }
    if (!isDrawing) return;
    if (currentRect && currentRect.w > 0.5) {
      const newAnno: Annotation = { 
        id: Math.random().toString(36).substr(2, 9), 
        type: activeTool as any, 
        pageIndex: currentPage, 
        x: currentRect.x, 
        y: currentRect.y, 
        width: currentRect.w, 
        height: activeTool === 'underline' ? 2 : currentRect.h, 
        color: activeColor, 
        text: '', title: '' 
      };
      applyAnnotations([...annotationsRef.current, newAnno], true);
      setEditingAnnoId(newAnno.id);
    }
    setIsDrawing(false); setCurrentRect(null);
  };
  // ── ZERO-LAG ANNOTATIONS ──
  // • الكتابة نفسها تتم داخل <AnnotationEditor/> بحالة محلية معزولة (لا يُعاد رسم القارئ مع كل حرف).
  // • إلى القارئ/التخزين يصل التعديل مرة واحدة بعد توقف الكتابة أو عند الإغلاق.
  // • مرجع annotationsRef يمنع قراءة نسخة قديمة داخل الـ closures.
  const currentEditingAnno = useMemo(
    () => (editingAnnoId ? annotations.find(a => a.id === editingAnnoId) : undefined),
    [annotations, editingAnnoId]
  );
  const annotationsForPage = useMemo(
    () => annotations.filter(a => a.pageIndex === currentPage),
    [annotations, currentPage]
  );
  // الترجمة: إبراز ما حدّده القارئ على هذه الصفحة بلونه
  const [aiUserMarks, setAiUserMarks] = useState<{ key: string; marks: UserMark[] }>({ key: '', marks: [] });
  const emphasisKey = `${currentPage}|${aiLang}|${emphasisSignature(annotationsForPage)}`;
  useEffect(() => {
    const el = frameRef.current;
    if (!aiOpen || !aiLang || !aiView.text || !el) return;
    let alive = true;
    locateEmphasis({
      bookKey: aiBookKey, page: currentPage, lang: aiLang, translation: aiView.text, annos: annotationsForPage,
      pdfDoc: pdfDocRef.current, pageImageUrl: pagesRef.current[currentPage], frame: { w: el.offsetWidth, h: el.offsetHeight },
    }).then(marks => { if (alive) setAiUserMarks({ key: emphasisKey, marks }); });
    return () => { alive = false; };
  }, [aiOpen, aiView.text, emphasisKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const commitAnnotationPatch = useCallback((id: string, patch: AnnotationPatch) => {
    const next = annotationsRef.current.map(a => a.id === id ? { ...a, ...patch } : a);
    applyAnnotations(next, true);
  }, [book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteAnnotation = useCallback((id: string) => {
    applyAnnotations(annotationsRef.current.filter(a => a.id !== id), true);
    setEditingAnnoId(null);
  }, [book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeEditor = useCallback((saved: boolean) => {
    setEditingAnnoId(null);
    if (saved) setActiveTool('view');
  }, []);
  const goToAnnotationFromIndex = useCallback((pageIndex: number) => {
    handlePageChange(pageIndex);
    setIsArchiveOpen(false);
  }, [currentPage, totalPages]); // eslint-disable-line react-hooks/exhaustive-deps
  const editAnnotationFromIndex = useCallback((id: string) => {
    setEditingAnnoId(id);
    setIsArchiveOpen(false);
  }, []);
  // عند فتح لوحة الصدارة: ادفع تقدّمك الحالي فوراً (محلياً أولاً) كي يظهر صفّك مباشرة
  useEffect(() => {
    if (!isChallengeOpen) return;
    challengeService.syncProgress(
      book.id, currentPageRef.current, totalPagesRef.current,
      getTotalMinutes(sessionSecondsRef.current), getLiveStars()
    );
  }, [isChallengeOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Removed periodic 60s auto-save to prevent double counting and ensure 
  // that we only save once on exit with the full accurate session time.
  // This also fixes the "0m" notification bug by ensuring the full session 
  // is committed to storage before the notification manager reads it.
  return (
    <div className={`fixed inset-0 z-[1000] bg-black flex flex-col ${fontClass} select-none overflow-hidden`} onMouseMove={handleUserActivity} onTouchStart={handleUserActivity}>
      <AnimatePresence>
        {showControls && (
          <MotionHeader key="header" initial={{ y: -100, opacity: 0 }} animate={{ y: 0, opacity: isDrawing || isPinching ? 0 : 1 }} exit={{ y: -100, opacity: 0 }} transition={{ duration: 0.12 }} style={{ pointerEvents: isDrawing || isPinching ? 'none' : 'auto' }} className="fixed top-0 left-0 right-0 px-3 py-2.5 md:p-6 flex items-center justify-between z-[1100] bg-black/80 backdrop-blur-2xl border-b border-white/10 pointer-events-auto">
            <div className="flex items-center gap-2 md:gap-3">
              <button onClick={() => {
                // IMMEDIATE timer kill — zero phantom seconds
                if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
                // Sync remaining unsaved seconds BEFORE navigating back
                const delta = sessionSecondsRef.current - lastSyncedSecondsRef.current;
                if (delta > 0) {
                  storageService.updateBookStats(book.id, delta);
                  lastSyncedSecondsRef.current = sessionSecondsRef.current;
                }
                // Final challenge progress sync on exit
                if (challengeService.getChallengeForBook(book.id)) {
                  challengeService.syncProgress(
                    book.id,
                    currentPageRef.current,
                    totalPagesRef.current,
                    getTotalMinutes(sessionSecondsRef.current),
                    getLiveStars()
                  );
                }
                onBackRef.current();
              }} className="flex items-center gap-1.5 px-3 py-2 md:px-5 md:py-2.5 bg-white/5 text-white rounded-full hover:bg-red-600/20 transition-all border border-white/10">
                <ArrowLeft size={16} className={isRTL ? "rotate-180" : ""} />
                <span className="text-[9px] md:text-xs font-black uppercase tracking-widest hidden mini:inline">{isRTL ? 'المحراب' : 'Sanctuary'}</span>
              </button>
              <button onClick={() => setIsArchiveOpen(true)} className="w-9 h-9 md:w-11 md:h-11 flex items-center justify-center bg-white/5 rounded-full text-white/40 hover:bg-white/10 border border-white/[0.06]"><ListOrdered size={16}/></button>
              <button onClick={() => setIsNightMode(!isNightMode)} className={`w-9 h-9 md:w-11 md:h-11 flex items-center justify-center rounded-full transition-all border border-white/[0.06] ${isNightMode ? 'bg-red-600 text-white border-red-600' : 'bg-white/5 text-white/40'}`}>{isNightMode ? <Sun size={16}/> : <Moon size={16}/>}</button>
              {aiStatus.status === 'approved' && <button onClick={toggleAi} aria-label={isRTL ? 'ترجمة الصفحة' : 'Translate page'} className={`w-9 h-9 md:w-11 md:h-11 flex items-center justify-center rounded-full transition-all border ${aiOpen ? 'bg-red-600 text-white border-red-600 shadow-[0_0_12px_rgba(220,38,38,0.5)]' : 'bg-white/5 text-white/40 border-white/[0.06] hover:bg-white/10'}`}><Languages size={16}/></button>}
            </div>
            <div className="flex items-center gap-2">
              {hasActiveChallenge && <button onClick={() => setIsChallengeOpen(!isChallengeOpen)} className={`w-9 h-9 md:w-11 md:h-11 flex items-center justify-center rounded-full transition-all border ${isChallengeOpen ? 'bg-amber-600 text-white border-amber-600 shadow-[0_0_12px_rgba(245,158,11,0.5)]' : 'bg-white/5 text-amber-500/60 border-white/[0.06] hover:bg-amber-600/20'}`}><Trophy size={16}/></button>}
              <button onClick={() => setIsToolsOpen(!isToolsOpen)} className={`w-9 h-9 md:w-11 md:h-11 flex items-center justify-center rounded-full transition-all border border-white/[0.06] ${isToolsOpen ? 'bg-white text-black border-white' : 'bg-white/5 text-white/40'}`}><Palette size={16}/></button>
              <button onClick={toggleZenMode} className={`w-9 h-9 md:w-11 md:h-11 flex items-center justify-center rounded-full border transition-all ${isZenMode ? 'bg-red-600 border-red-600 text-white' : 'bg-white/5 border-white/10 text-white/40'}`}><Maximize2 size={16}/></button>
            </div>
          </MotionHeader>
        )}
      </AnimatePresence>
      <main className="flex-1 flex items-center justify-center bg-black relative overflow-hidden" ref={containerRef}>
        {/* لمسة خارج شريط المصغّرات تغلقه */}
        {isThumbnailsOpen && <div className="fixed inset-0 z-[1050]" onClick={() => setIsThumbnailsOpen(false)} />}
        <AnimatePresence>
          {isThumbnailsOpen && (
            <MotionDiv key="thumbnails" initial={{ x: -100, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -100, opacity: 0 }} onAnimationComplete={() => { thumbInitialScrollDone.current = false; }} className="fixed left-0 top-0 bottom-0 w-24 md:w-32 bg-black/80 backdrop-blur-2xl z-[1500] border-r border-white/5 flex flex-col pt-24 pb-8 overflow-hidden">
              <div
                className="flex-1 overflow-y-auto no-scrollbar"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const ITEM_H = 120;
                  const s = Math.max(0, Math.floor(el.scrollTop / ITEM_H) - 4);
                  const end = Math.min(totalPages, Math.ceil((el.scrollTop + el.clientHeight) / ITEM_H) + 4);
                  if (s !== thumbRange.start || end !== thumbRange.end) setThumbRange({ start: s, end });
                  for (let i = s; i < end; i++) {
                    if (!thumbCache[i] && enqueueWindowRef.current) enqueueWindowRef.current(i, true);
                  }
                }}
                ref={(el) => {
                  if (!el || thumbInitialScrollDone.current) return;
                  thumbInitialScrollDone.current = true;
                  requestAnimationFrame(() => {
                    el.scrollTop = Math.max(0, (currentPage - 2) * 120);
                    const viewH = el.clientHeight;
                    const s = Math.max(0, currentPage - 4);
                    const end = Math.min(totalPages, currentPage + Math.ceil(viewH / 120) + 4);
                    setThumbRange({ start: s, end });
                    if (enqueueWindowRef.current) enqueueWindowRef.current(currentPage, true);
                  });
                }}
              >
                {/* VIRTUALIZED: Only render visible thumbnails + buffer */}
                <div style={{ height: `${totalPages * 120}px`, position: 'relative' }}>
                  {Array.from({ length: Math.min(thumbRange.end, totalPages) - thumbRange.start }, (_, i) => {
                    const idx = thumbRange.start + i;
                    if (idx < 0 || idx >= totalPages) return null;
                    const thumb = thumbCache[idx] || pages[idx];
                    return (
                      <button key={idx} onClick={() => { handlePageChange(idx); setIsThumbnailsOpen(false); }} className={`absolute left-0 right-0 p-2 md:p-3 transition-all ${currentPage === idx ? 'scale-110 brightness-125' : 'opacity-40 hover:opacity-100 grayscale hover:grayscale-0'}`} style={{ top: `${idx * 120}px`, height: '120px' }}>
                        <div className={`relative w-full h-full bg-white rounded-lg overflow-hidden border-2 ${currentPage === idx ? 'border-red-600 shadow-[0_0_15px_rgba(255,0,0,0.5)]' : 'border-transparent'}`}>
                          {thumb ? <img src={thumb} className="w-full h-full object-cover" alt={`Page ${idx + 1}`} /> : <div className="w-full h-full flex items-center justify-center bg-white/5"><div className="w-4 h-4 border border-white/10 border-t-red-600 rounded-full animate-spin" /></div>}
                          <div className="absolute bottom-0 left-0 right-0 bg-black/60 py-0.5 text-[7px] font-black text-white text-center">{idx + 1}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </MotionDiv>
          )}
        </AnimatePresence>
        <div className={`w-full h-full flex items-center justify-center ${isZenMode ? 'p-0' : 'p-4 md:p-12'}`} onClick={() => isZenMode && handleUserActivity()}>
          <MotionDiv 
            ref={pageRef}
            drag={activeTool === 'view' && !isZoomed && !isPinching ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragEnd={(e: any, info: any) => {
              if (activeTool !== 'view' || isPinching || isZoomed) return;
              const threshold = 50;
              if (info.offset.x < -threshold) handlePageChange(currentPage + 1);
              else if (info.offset.x > threshold) handlePageChange(currentPage - 1);
            }}
            onMouseDown={(e:any) => handleStart(e.clientX, e.clientY)} 
            onMouseMove={(e:any) => handleMove(e.clientX, e.clientY)} 
            onMouseUp={handleEnd} 
            onTouchStart={handleTouchStart} 
            onTouchMove={handleTouchMove} 
            onTouchEnd={handleEnd} 
            className={`relative shadow-[0_0_100px_rgba(0,0,0,1)] overflow-hidden touch-none ${isZenMode ? 'h-full w-full rounded-none' : 'max-h-[85vh] w-auto aspect-[1/1.41] rounded-2xl md:rounded-3xl'}`} style={{ x: panX, y: panY, scale: scaleMV, willChange: 'transform', backgroundColor: isNightMode ? '#000000' : '#ffffff', transformOrigin: 'center center' }}
          >
            <div ref={frameRef} className="relative" style={isZenMode && frameBox ? { width: frameBox.w, height: frameBox.h, position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' } : { width: '100%', height: '100%' }}>
            <AnimatePresence mode="wait">
              <MotionDiv key={currentPage} initial={{ x: direction * (isRTL ? -40 : 40), opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: direction * (isRTL ? 40 : -40), opacity: 0 }} transition={{ duration: 0.25 }} className="w-full h-full flex items-center justify-center">
                {pages[currentPage] ? <img src={pages[currentPage]} className="w-full h-full object-contain pointer-events-none" style={{ filter: isNightMode ? 'invert(1) hue-rotate(180deg)' : 'none' }} alt={`Page ${currentPage + 1}`} /> : <div className="absolute inset-0 flex items-center justify-center"><div className="w-10 h-10 rounded-full border-[2.5px] border-white/[0.06] border-t-red-600 animate-spin" style={{ animationDuration: '0.8s' }} /></div>}
              </MotionDiv>
            </AnimatePresence>
            <div className="absolute inset-0 pointer-events-none">
              {annotationsForPage.map(anno => (
                <div key={anno.id} className="absolute pointer-events-auto cursor-pointer" onClick={() => setEditingAnnoId(anno.id)} style={{
                  left: `${anno.x}%`,
                  top: `${anno.y}%`,
                  width: anno.width ? `${anno.width}%` : '0%',
                  height: anno.type === 'underline' ? '4px' : (anno.height ? `${anno.height}%` : '0%'),
                  backgroundColor: anno.type === 'highlight' ? `${anno.color}44` : (anno.type === 'underline' ? anno.color : 'transparent'),
                  borderRadius: anno.type === 'underline' ? '2px' : undefined,
                  boxShadow: anno.type === 'underline' ? `0 0 6px ${anno.color}88` : undefined,
                  border: anno.type === 'box' ? `2px solid ${anno.color}` : 'none'
                }}>
                  {anno.type === 'note' && <div className="w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-2xl border-2 border-white flex items-center justify-center" style={{ backgroundColor: anno.color }}><MessageSquare size={12} className="text-white" /></div>}
                </div>
              ))}
              {currentRect && <div className="absolute border-2 border-dashed pointer-events-none" style={{ left: `${currentRect.x}%`, top: `${currentRect.y}%`, width: `${currentRect.w}%`, height: activeTool === 'underline' ? '4px' : `${currentRect.h}%`, borderColor: activeColor, backgroundColor: activeTool === 'highlight' ? `${activeColor}22` : (activeTool === 'underline' ? activeColor : 'transparent') }} />}
            </div>
            </div>
          </MotionDiv>
        </div>
      </main>
      <div className="fixed bottom-6 left-0 right-0 z-[2000] pointer-events-none px-6 flex flex-col items-center gap-4">
        <AnimatePresence>
          {showControls && (
            <MotionDiv key="bottom-controls" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: isDrawing || isPinching ? 0 : 1 }} exit={{ y: 20, opacity: 0 }} transition={{ duration: 0.12 }} style={{ pointerEvents: isDrawing || isPinching ? 'none' : 'auto' }} className="flex flex-col items-center gap-4 pointer-events-auto">
              
              <div className="bg-red-600/10 border border-red-600/30 px-5 py-1.5 rounded-full backdrop-blur-xl flex items-center gap-2 shadow-2xl">
                 <Clock size={12} className="text-red-600 animate-pulse" />
                 <span className="text-[10px] md:text-xs font-black text-red-600 tracking-widest">{Math.floor(sessionSeconds/60)}m</span>
              </div>
              <div className="bg-black/60 backdrop-blur-3xl border border-white/10 rounded-full p-2 flex items-center gap-2 shadow-4xl">
                 <button onClick={() => setIsThumbnailsOpen(!isThumbnailsOpen)} className={`w-9 h-9 flex items-center justify-center rounded-full transition-all ${isThumbnailsOpen ? 'bg-white text-black shadow-xl' : 'text-white/40 hover:bg-white/5'}`}><LayoutGrid size={16}/></button>
                 <div className="flex items-center gap-1 bg-white/5 rounded-full px-4 py-1.5 border border-white/5">
                   <button onClick={() => handlePageChange(currentPage-1)} className="text-white/30 hover:text-white transition-colors"><ChevronLeft size={16}/></button>
                   <span className="text-[10px] font-black text-white px-2 min-w-[40px] text-center">{currentPage+1}/{totalPages}</span>
                   <button onClick={() => handlePageChange(currentPage+1)} className="text-white/30 hover:text-white transition-colors"><ChevronRight size={16}/></button>
                 </div>
                 <button onClick={() => setIsGoToPageOpen(true)} className="w-9 h-9 flex items-center justify-center rounded-full text-white/40 hover:bg-white/5 transition-colors"><Search size={16}/></button>
              </div>
            </MotionDiv>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {aiOpen && <PageTranslateOverlay key="ai-translate" state={aiView} page={currentPage} isNight={isNightMode} appLang={lang as 'ar' | 'en'} targetLang={aiLang} picking={aiPicking} showTip={aiTip} userMarks={aiUserMarks.key === emphasisKey ? aiUserMarks.marks : undefined} onClose={() => { aiReq.current++; setAiOpen(false); setAiPicking(false); }} onRetry={() => runAiTranslate()} onPick={pickAiLang} onTogglePicker={() => setAiPicking(v => !v)} />}
      </AnimatePresence>
      {/* ZEN EDIT TOOLBAR — شريط واحد مدمج (أدوات + ألوان) يلتصق بعيداً عن منطقة التحديد */}
      <AnimatePresence>
        {showControls && isToolsOpen && !editingAnnoId && (
          <MotionDiv
            key="tools"
            initial={{ opacity: 0, y: toolDock === 'top' ? -14 : 14 }}
            animate={{ opacity: isDrawing || isPinching ? 0 : 1, y: 0 }}
            exit={{ opacity: 0, y: toolDock === 'top' ? -14 : 14 }}
            transition={{ duration: 0.15 }}
            className={`fixed left-0 right-0 z-[2100] flex justify-center px-4 pointer-events-none ${toolDock === 'top' ? 'top-[72px] md:top-[104px]' : 'bottom-[150px]'}`}
            style={{ transition: 'top .2s ease, bottom .2s ease' }}
          >
            <div
              className="bg-black/70 backdrop-blur-2xl border border-white/10 rounded-[1.75rem] px-3 py-2 shadow-[0_10px_40px_rgba(0,0,0,0.6)] flex flex-col items-center gap-2"
              style={{ pointerEvents: isDrawing || isPinching ? 'none' : 'auto' }}
            >
              <div className="flex items-center gap-2.5">
                {(Object.keys(TOOL_ICONS) as Tool[]).map(tool => {
                  const Icon = TOOL_ICONS[tool];
                  const isActive = activeTool === tool;
                  return (
                    <button key={tool} onClick={() => setActiveTool(activeTool === tool ? 'view' : tool)} className={`w-9 h-9 flex items-center justify-center rounded-full transition-all duration-200 ${isActive ? 'bg-red-600 text-white shadow-xl scale-105' : 'text-white/35 hover:bg-white/5'}`}><Icon size={15}/></button>
                  );
                })}
              </div>
              {activeTool !== 'view' && (
                <div className="flex items-center gap-3 pt-2 border-t border-white/10 w-full justify-center">
                  {COLORS.map(c => (
                    <button key={c.hex} aria-label={c.name} onClick={() => setActiveColor(c.hex)} className={`w-6 h-6 rounded-full border-2 transition-all ${activeColor === c.hex ? 'border-white scale-110 shadow-[0_0_8px_rgba(255,255,255,0.7)]' : 'border-transparent opacity-60'}`} style={{ backgroundColor: c.hex }} />
                  ))}
                </div>
              )}
            </div>
          </MotionDiv>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {isArchiveOpen && (
          <WisdomIndex
            key="archive"
            lang={lang}
            annotations={annotations}
            currentPage={currentPage}
            totalPages={totalPages}
            onClose={() => setIsArchiveOpen(false)}
            onGoTo={goToAnnotationFromIndex}
            onEdit={editAnnotationFromIndex}
          />
        )}
        {editingAnnoId && currentEditingAnno && (
          <AnnotationEditor
            key={`editing-${editingAnnoId}`}
            lang={lang}
            annotation={currentEditingAnno}
            colors={COLORS}
            onCommit={commitAnnotationPatch}
            onDelete={deleteAnnotation}
            onClose={closeEditor}
          />
        )}
        {isGoToPageOpen && (
          <MotionDiv key="goto-page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[3000] bg-black/60 backdrop-blur-[40px] flex items-center justify-center p-6 pointer-events-auto">
            <MotionDiv initial={{ scale: 0.9, y: 30 }} animate={{ scale: 1, y: 0 }} className="bg-[#0b140b]/95 backdrop-blur-3xl border border-white/10 p-6 rounded-[2rem] w-full max-w-[280px] shadow-[0_0_80px_rgba(255,0,0,0.1)] flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-widest text-white/80">{t.goToPage}</h3>
                <button onClick={() => { setIsGoToPageOpen(false); setTargetPageInput(''); }} className="p-1.5 rounded-full bg-white/5 text-white/30 hover:text-white transition-colors"><X size={14}/></button>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  value={targetPageInput}
                  onChange={(e: any) => setTargetPageInput(e.target.value)}
                  onKeyDown={(e: any) => { if (e.key === 'Enter') { e.preventDefault(); const p = parseInt(targetPageInput) - 1; if (!isNaN(p)) handlePageChange(p); setIsGoToPageOpen(false); setTargetPageInput(''); } }}
                  placeholder={`1 - ${totalPages}`}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl p-3 text-sm font-black text-white text-center outline-none focus:border-red-600/50 transition-colors placeholder:text-white/15 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  autoFocus
                />
              </div>
              <button
                onClick={() => { const p = parseInt(targetPageInput) - 1; if (!isNaN(p)) handlePageChange(p); setIsGoToPageOpen(false); setTargetPageInput(''); }}
                className="w-full bg-red-600 py-3 rounded-xl font-black uppercase text-[9px] tracking-[0.3em] text-white hover:bg-red-500 active:scale-95 transition-all shadow-xl shadow-red-600/20 flex items-center justify-center gap-2"
              >
                <Search size={12}/>
                {t.jump}
              </button>
              <p className="text-[8px] text-white/15 text-center font-bold uppercase tracking-widest">{isRTL ? `صفحة ${currentPage + 1} من ${totalPages}` : `Page ${currentPage + 1} of ${totalPages}`}</p>
            </MotionDiv>
          </MotionDiv>
        )}
      </AnimatePresence>
      {/* Challenge Leaderboard Dropdown */}
      {hasActiveChallenge && (
        <ChallengeLeaderboard
          bookId={book.id}
          lang={lang}
          isOpen={isChallengeOpen}
          onToggle={() => setIsChallengeOpen(!isChallengeOpen)}
        />
      )}
    </div>
  );
};
export default Reader;
