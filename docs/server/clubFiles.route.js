// ملحق الخادم: رفع/تنزيل نسخة كتاب المنافسة (مسار /groups/:id/files الذي يستعمله التطبيق)
// التخزين: MongoDB GridFS (لأن قرص Render المجاني يُمسح عند كل إعادة تشغيل).
// الاستعمال في ملف الخادم الرئيسي، قبل الـ routes وبعد cors:
//
//   const mountClubFiles = require('./clubFiles.route');
//   mountClubFiles(apiRouter, {
//     auth,                                   // نفس middleware المصادقة المستعمل في بقية المسارات (يضع req.user)
//     canUpload:   async (req, groupId) => /* true إن كان req.user مالك/مشرف النادي */,
//     canDownload: async (req, groupId) => /* true إن كان req.user عضواً في النادي */,
//   });
//
// ويجب أن تسمح إعدادات cors بالأصل https://sanctuary.app (وأن تُظهر Content-Length لشريط التقدّم):
//   app.use(cors({ origin: true, exposedHeaders: ['Content-Length'] }));
//
// الحزم: npm i multer   (mongoose موجودة غالباً)
const multer = require('multer');
const mongoose = require('mongoose');

const MAX = 100 * 1024 * 1024; // نفس حدّ التطبيق
const uploadOne = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX } }).single('file');
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'clubfiles' });

module.exports = function mountClubFiles(router, { auth, canUpload, canDownload }) {
  router.post('/groups/:id/files', auth, (req, res) => {
    uploadOne(req, res, async (err) => {
      if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code || 'UPLOAD_ERROR' });
      try {
        if (!(await canUpload(req, req.params.id))) return res.status(403).json({ error: 'FORBIDDEN' });
        if (!req.file) return res.status(400).json({ error: 'NO_FILE' });
        const up = bucket().openUploadStream(req.file.originalname, {
          metadata: { groupId: String(req.params.id), mime: req.file.mimetype || 'application/pdf' },
        });
        up.once('error', () => res.status(500).json({ error: 'STORE_FAILED' }));
        up.once('finish', () => res.json({ id: String(up.id), size: req.file.size, url: `/api/groups/${req.params.id}/files/${up.id}` }));
        up.end(req.file.buffer);
      } catch { res.status(500).json({ error: 'SERVER' }); }
    });
  });

  router.get('/groups/:id/files/:fileId', auth, async (req, res) => {
    try {
      if (!(await canDownload(req, req.params.id))) return res.status(403).json({ error: 'FORBIDDEN' });
      const _id = new mongoose.Types.ObjectId(req.params.fileId);
      const f = await mongoose.connection.db.collection('clubfiles.files').findOne({ _id, 'metadata.groupId': String(req.params.id) });
      if (!f) return res.status(404).json({ error: 'NOT_FOUND' });
      res.set({ 'Content-Type': f.metadata?.mime || 'application/pdf', 'Content-Length': String(f.length), 'Cache-Control': 'private, max-age=3600' });
      bucket().openDownloadStream(_id).on('error', () => res.end()).pipe(res);
    } catch { res.status(400).json({ error: 'BAD_ID' }); }
  });
};
