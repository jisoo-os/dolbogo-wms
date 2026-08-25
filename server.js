const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  console.warn('경고: ADMIN_PASSWORD 환경변수가 설정되지 않았습니다. 관리자 기능이 비활성화됩니다.');
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    ts TEXT NOT NULL,
    item TEXT,
    location TEXT,
    note TEXT,
    reporter TEXT,
    severity TEXT NOT NULL,
    photo TEXT,
    qty INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending'
  )
`);

// 기존 배포에 컬럼이 없을 수 있으므로 안전하게 추가
try { db.exec('ALTER TABLE records ADD COLUMN qty INTEGER NOT NULL DEFAULT 1'); } catch (e) {}
try { db.exec("ALTER TABLE records ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'"); } catch (e) {}

function requireAdmin(req, res, next) {
  const key = req.get('x-admin-key');
  if (key && key === ADMIN_PASSWORD) return next();
  res.status(401).json({ error: 'unauthorized' });
}

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/records', (req, res) => {
  const rows = db.prepare('SELECT * FROM records ORDER BY ts DESC').all();
  res.json(rows);
});

app.get('/api/summary', (req, res) => {
  const rows = db.prepare(`
    SELECT item, COUNT(*) AS count, SUM(qty) AS totalQty
    FROM records
    WHERE item IS NOT NULL AND TRIM(item) <> ''
    GROUP BY item
    ORDER BY totalQty DESC
  `).all();
  res.json(rows);
});

app.post('/api/records', (req, res) => {
  const b = req.body || {};
  if (!b.note || !String(b.note).trim()) {
    return res.status(400).json({ error: 'note_required' });
  }
  const qty = Number.isFinite(Number(b.qty)) && Number(b.qty) > 0 ? Math.floor(Number(b.qty)) : 1;
  const record = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    item: b.item ? String(b.item).slice(0, 200) : '',
    location: b.location ? String(b.location).slice(0, 200) : '',
    note: String(b.note).slice(0, 2000),
    reporter: b.reporter ? String(b.reporter).slice(0, 100) : '',
    severity: ['minor', 'moderate', 'severe'].includes(b.severity) ? b.severity : 'minor',
    photo: b.photo ? String(b.photo).slice(0, 5_000_000) : null,
    qty: qty,
    status: 'pending'
  };
  db.prepare(`
    INSERT INTO records (id, ts, item, location, note, reporter, severity, photo, qty, status)
    VALUES ($id, $ts, $item, $location, $note, $reporter, $severity, $photo, $qty, $status)
  `).run({
    $id: record.id,
    $ts: record.ts,
    $item: record.item,
    $location: record.location,
    $note: record.note,
    $reporter: record.reporter,
    $severity: record.severity,
    $photo: record.photo,
    $qty: record.qty,
    $status: record.status
  });
  res.status(201).json(record);
});

app.post('/api/login', (req, res) => {
  const key = (req.body || {}).password;
  if (key && key === ADMIN_PASSWORD) return res.json({ ok: true });
  res.status(401).json({ error: 'invalid_password' });
});

app.post('/api/records/:id/approve', requireAdmin, (req, res) => {
  const info = db.prepare("UPDATE records SET status = 'approved' WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true, status: 'approved' });
});

app.post('/api/records/:id/reject', requireAdmin, (req, res) => {
  const info = db.prepare("UPDATE records SET status = 'rejected' WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true, status: 'rejected' });
});

app.delete('/api/records/:id', requireAdmin, (req, res) => {
  const info = db.prepare("UPDATE records SET status = 'deleted' WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true, status: 'deleted' });
});

app.listen(PORT, () => {
  console.log(`돌보고 서버 실행 중: http://localhost:${PORT}`);
});
