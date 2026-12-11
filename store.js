// التخزين: Supabase إذا وُجدت SUPABASE_URL و SUPABASE_KEY، وإلا ملفات محلية في مجلد data
const fs = require('fs');
const path = require('path');

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'uploads';

function local(dataDir) {
  const UPLOAD_DIR = path.join(dataDir, 'uploads');
  const DB_FILE = path.join(dataDir, 'clients.json');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const load = () => { try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return []; } };
  const save = list => { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(list, null, 2)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); };
  return {
    kind: 'local',
    async list() { return load(); },
    async insert(rec) { const l = load(); l.unshift(rec); save(l); },
    async update(rec) { const l = load(); const i = l.findIndex(r => r.id === rec.id); if (i >= 0) { l[i] = rec; save(l); } },
    async remove(id) { save(load().filter(r => r.id !== id)); },
    async putFile(name, buf) { await fs.promises.writeFile(path.join(UPLOAD_DIR, name), buf); },
    async getFile(name) { return fs.promises.readFile(path.join(UPLOAD_DIR, path.basename(name))); },
    async deleteFiles(names) { await Promise.all(names.map(n => fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(n))).catch(() => {}))); }
  };
}

function supabase() {
  // المفاتيح القديمة (JWT) تُرسل أيضاً في Authorization، والجديدة (sb_secret_) في apikey فقط
  const auth = { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + KEY } : {}) };
  async function call(p, opts = {}) {
    const r = await fetch(URL_ + p, { ...opts, headers: { ...auth, ...(opts.headers || {}) } });
    if (!r.ok) throw new Error(`Supabase ${opts.method || 'GET'} ${p.split('?')[0]} -> ${r.status} ${await r.text()}`);
    return r;
  }
  const json = { 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  const enc = encodeURIComponent;
  return {
    kind: 'supabase',
    async list() {
      const r = await call('/rest/v1/clients?select=data&order=created_at.desc');
      return (await r.json()).map(x => x.data);
    },
    async insert(rec) {
      await call('/rest/v1/clients', { method: 'POST', headers: json, body: JSON.stringify({ id: rec.id, created_at: rec.createdAt, data: rec }) });
    },
    async update(rec) {
      await call('/rest/v1/clients?id=eq.' + enc(rec.id), { method: 'PATCH', headers: json, body: JSON.stringify({ data: rec }) });
    },
    async remove(id) {
      await call('/rest/v1/clients?id=eq.' + enc(id), { method: 'DELETE' });
    },
    async putFile(name, buf, mime) {
      await call(`/storage/v1/object/${BUCKET}/${enc(name)}`, { method: 'POST', headers: { 'Content-Type': mime || 'application/octet-stream', 'x-upsert': 'true' }, body: buf });
    },
    async getFile(name) {
      const r = await call(`/storage/v1/object/${BUCKET}/${enc(path.basename(name))}`);
      return Buffer.from(await r.arrayBuffer());
    },
    async deleteFiles(names) {
      if (!names.length) return;
      await call(`/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: names }) }).catch(e => console.error(e.message));
    }
  };
}

module.exports = dataDir => (URL_ && KEY ? supabase() : local(dataDir));
