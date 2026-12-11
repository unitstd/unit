require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const PACKAGES = require('./packages');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const store = require('./store')(DATA_DIR);
const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

if (!ADMIN_PASSWORD) {
  console.error('ضع ADMIN_PASSWORD في ملف .env قبل التشغيل');
  process.exit(1);
}
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const num = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };

function quote(pkgKey, addonIds) {
  const pkg = PACKAGES[pkgKey];
  if (!pkg) return null;
  const addons = pkg.addons.filter(a => addonIds.includes(a.id));
  return {
    package: pkgKey,
    packageName: pkg.name,
    addons: addons.map(a => ({ id: a.id, name: a.name, price: a.price })),
    estimate: pkg.price + addons.reduce((s, a) => s + a.price, 0)
  };
}

// ---------- جلسة الإدارة (كوكي موقّع) ----------
function sign(v) { return crypto.createHmac('sha256', SECRET).update(v).digest('hex'); }
function makeToken() {
  const exp = String(Date.now() + 7 * 24 * 3600 * 1000);
  return exp + '.' + sign(exp);
}
function validToken(t) {
  if (!t) return false;
  const [exp, sig] = t.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
function getCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function requireAdmin(req, res, next) {
  if (validToken(getCookie(req, 'unit_admin'))) return next();
  res.status(401).json({ error: 'غير مصرّح' });
}

// حد بسيط لعدد المحاولات لكل IP
function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const arr = (hits.get(req.ip) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'محاولات كثيرة، حاول لاحقاً' });
    arr.push(now); hits.set(req.ip, arr); next();
  };
}

// ---------- رفع الملفات ----------
const ALLOWED = /\.(pdf|png|jpe?g|webp|svg|ai|eps|psd|zip)$/i;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 4 },
  fileFilter: (req, file, cb) => cb(null, ALLOWED.test(file.originalname))
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/api/packages', (req, res) => res.json(PACKAGES));

const CONTACT = { instagram: 'انستقرام', email: 'البريد الإلكتروني' };

// ---------- إرسال النموذج من العميل ----------
app.post('/api/submit', limiter(30, 60 * 60 * 1000),
  upload.fields([{ name: 'identity', maxCount: 1 }, { name: 'refs', maxCount: 3 }]),
  a(async (req, res) => {
    const files = req.files || {};
    const b = req.body;
    const addonIds = [].concat(b.addons || []).map(String);
    const q = quote(b.package, addonIds);
    const fail = msg => res.status(400).json({ error: msg });

    if (!q) return fail('اختر الباقة');
    if (!files.identity?.length) return fail('ارفع ملف الهوية البصرية');
    if ((files.refs || []).length !== 3) return fail('ارفع 3 تصاميم مرجعية');
    if (!str(b.name)) return fail('اكتب الاسم الكامل');
    if (!str(b.project)) return fail('اكتب اسم المشروع');
    if (!CONTACT[b.contactMethod] || !str(b.contactValue)) return fail('اختر طريقة التواصل واكتب حسابك أو رقمك');
    if (b.terms !== 'yes') return fail('يجب الموافقة على الشروط والأحكام');

    const all = [files.identity[0], ...files.refs];
    for (const f of all) f.filename = crypto.randomUUID() + path.extname(f.originalname).toLowerCase();
    await Promise.all(all.map(f => store.putFile(f.filename, f.buffer, f.mimetype)));
    const fileInfo = f => ({ file: f.filename, original: str(f.originalname, 200), size: f.size });
    const rec = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      source: 'form',
      ...q,
      identity: fileInfo(files.identity[0]),
      identityNote: str(b.identityNote, 1000),
      refs: files.refs.map(fileInfo),
      refsNote: str(b.refsNote, 1000),
      termsAcceptedAt: new Date().toISOString(),
      name: str(b.name, 120),
      project: str(b.project, 120),
      contactMethod: b.contactMethod,
      contactValue: str(b.contactValue, 120),
      phone: b.contactMethod === 'whatsapp' ? str(b.contactValue, 120) : '',
      amount: q.estimate,
      paid: 0,
      status: 'new',
      notes: ''
    };
    await store.insert(rec);
    res.json({ ok: true });
  }));

// ---------- الإدارة ----------
app.post('/api/admin/login', limiter(10, 15 * 60 * 1000), (req, res) => {
  const p = Buffer.from(String(req.body.password || ''));
  const good = Buffer.from(ADMIN_PASSWORD);
  if (p.length !== good.length || !crypto.timingSafeEqual(p, good)) return res.status(401).json({ error: 'كلمة السر غير صحيحة' });
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `unit_admin=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'unit_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true }));

app.get('/api/admin/clients', requireAdmin, a(async (req, res) => res.json(await store.list())));

const STATUSES = ['new', 'progress', 'done', 'cancelled'];
function applyEdits(rec, b) {
  for (const k of ['name', 'project', 'phone']) if (k in b) rec[k] = str(b[k], 120);
  if ('notes' in b) rec.notes = str(b.notes, 2000);
  if ('amount' in b) rec.amount = num(b.amount);
  if ('paid' in b) rec.paid = num(b.paid);
  if ('status' in b && STATUSES.includes(b.status)) rec.status = b.status;
}

// إضافة عميل يدوياً
app.post('/api/admin/clients', requireAdmin, a(async (req, res) => {
  const b = req.body;
  const q = quote(b.package, [].concat(b.addons || []).map(String)) || { package: '', packageName: str(b.packageName, 80) || 'خدمة أخرى', addons: [], estimate: 0 };
  const rec = {
    id: crypto.randomUUID(), createdAt: new Date().toISOString(), source: 'manual', ...q,
    identity: null, identityNote: '', refs: [], refsNote: '', termsAcceptedAt: null,
    name: '', project: '', phone: '', amount: q.estimate, paid: 0, status: 'new', notes: ''
  };
  applyEdits(rec, b);
  if (!rec.name) return res.status(400).json({ error: 'اكتب اسم العميل' });
  await store.insert(rec);
  res.json(rec);
}));

app.patch('/api/admin/clients/:id', requireAdmin, a(async (req, res) => {
  const rec = (await store.list()).find(r => r.id === req.params.id);
  if (!rec) return res.status(404).json({ error: 'غير موجود' });
  applyEdits(rec, req.body);
  await store.update(rec);
  res.json(rec);
}));

app.delete('/api/admin/clients/:id', requireAdmin, a(async (req, res) => {
  const rec = (await store.list()).find(r => r.id === req.params.id);
  if (!rec) return res.status(404).json({ error: 'غير موجود' });
  await store.remove(rec.id);
  await store.deleteFiles([rec.identity, ...(rec.refs || [])].filter(Boolean).map(f => f.file));
  res.json({ ok: true });
}));

// الملفات المرفوعة متاحة للإدارة فقط
app.get('/api/admin/files/:file', requireAdmin, a(async (req, res) => {
  const name = path.basename(req.params.file);
  const rec = (await store.list()).find(r => [r.identity, ...(r.refs || [])].some(f => f && f.file === name));
  if (!rec) return res.status(404).end();
  const info = [rec.identity, ...rec.refs].find(f => f && f.file === name);
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.query.download) res.attachment(info.original);
  res.type(path.extname(name) || 'application/octet-stream');
  res.send(await store.getFile(name));
}));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'حجم الملف أكبر من 25 ميجا' : 'خطأ في رفع الملفات';
    return res.status(400).json({ error: msg });
  }
  console.error(err);
  res.status(500).json({ error: 'حدث خطأ، حاول مرة أخرى' });
});

app.listen(PORT, () => console.log(`[${store.kind}] unit portal: http://localhost:${PORT}  |  الإدارة: http://localhost:${PORT}/8880`));
