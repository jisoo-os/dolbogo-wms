const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const crypto = require('crypto');
const ExcelJS = require('exceljs');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  console.warn('경고: ADMIN_PASSWORD 환경변수가 설정되지 않았습니다. 관리자 기능이 비활성화됩니다.');
}
if (!process.env.DATABASE_URL) {
  console.warn('경고: DATABASE_URL 환경변수가 설정되지 않았습니다.');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false }
});

async function initDb() {
  await pool.query(`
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
      status TEXT NOT NULL DEFAULT 'pending',
      event_date TEXT,
      reflected BOOLEAN NOT NULL DEFAULT false
    )
  `);
  await pool.query('ALTER TABLE records ADD COLUMN IF NOT EXISTS event_date TEXT');
  await pool.query('ALTER TABLE records ADD COLUMN IF NOT EXISTS reflected BOOLEAN NOT NULL DEFAULT false');
}

function requireAdmin(req, res, next) {
  const key = req.get('x-admin-key');
  if (key && ADMIN_PASSWORD && key === ADMIN_PASSWORD) return next();
  res.status(401).json({ error: 'unauthorized' });
}

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/records', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM records WHERE status <> 'deleted' ORDER BY ts DESC");
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.get('/api/summary', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT item, COUNT(*) AS count, SUM(qty) AS "totalQty"
      FROM records
      WHERE item IS NOT NULL AND TRIM(item) <> '' AND status <> 'deleted'
      GROUP BY item
      ORDER BY "totalQty" DESC
    `);
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.post('/api/records', async (req, res) => {
  const b = req.body || {};
  if (!b.item || !String(b.item).trim()) {
    return res.status(400).json({ error: 'item_required' });
  }
  const qty = Number.isFinite(Number(b.qty)) && Number(b.qty) > 0 ? Math.floor(Number(b.qty)) : 1;
  const nowIso = new Date().toISOString();
  const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(b.eventDate || '') ? b.eventDate : nowIso.slice(0, 10);
  const record = {
    id: crypto.randomUUID(),
    ts: nowIso,
    item: b.item ? String(b.item).slice(0, 200) : '',
    location: b.location ? String(b.location).slice(0, 200) : '',
    note: b.note ? String(b.note).slice(0, 2000) : '',
    reporter: b.reporter ? String(b.reporter).slice(0, 100) : '',
    severity: ['minor', 'moderate', 'severe'].includes(b.severity) ? b.severity : 'minor',
    photo: b.photo ? String(b.photo).slice(0, 5_000_000) : null,
    qty: qty,
    status: 'pending',
    event_date: eventDate
  };
  try {
    await pool.query(
      `INSERT INTO records (id, ts, item, location, note, reporter, severity, photo, qty, status, event_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [record.id, record.ts, record.item, record.location, record.note, record.reporter, record.severity, record.photo, record.qty, record.status, record.event_date]
    );
    res.status(201).json(record);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.post('/api/login', (req, res) => {
  const key = (req.body || {}).password;
  if (key && ADMIN_PASSWORD && key === ADMIN_PASSWORD) return res.json({ ok: true });
  res.status(401).json({ error: 'invalid_password' });
});

app.post('/api/records/:id/approve', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("UPDATE records SET status = 'approved' WHERE id = $1", [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, status: 'approved' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.post('/api/records/:id/reject', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("UPDATE records SET status = 'rejected' WHERE id = $1", [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, status: 'rejected' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.post('/api/records/:id/reflect', requireAdmin, async (req, res) => {
  const reflected = !!(req.body || {}).reflected;
  try {
    const result = await pool.query('UPDATE records SET reflected = $1 WHERE id = $2', [reflected, req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, reflected: reflected });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.get('/api/export.xlsx', (req, res, next) => {
  const key = req.get('x-admin-key') || req.query.key;
  if (key && ADMIN_PASSWORD && key === ADMIN_PASSWORD) return next();
  res.status(401).json({ error: 'unauthorized' });
}, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM records WHERE status <> 'deleted' ORDER BY ts DESC");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('돌보고 기록');
    ws.columns = [
      { header: '발생일', key: 'event_date', width: 12 },
      { header: '품목', key: 'item', width: 24 },
      { header: '수량', key: 'qty', width: 8 },
      { header: '위치', key: 'location', width: 16 },
      { header: '심각도', key: 'severity', width: 10 },
      { header: '상태', key: 'status', width: 10 },
      { header: '반영여부', key: 'reflected', width: 10 },
      { header: '작성자', key: 'reporter', width: 10 },
      { header: '메모', key: 'note', width: 30 },
      { header: '등록시각', key: 'ts', width: 20 }
    ];
    ws.getRow(1).font = { bold: true };
    const severityLabel = { minor: '경미', moderate: '보통', severe: '심각' };
    const statusLabel = { pending: '대기', approved: '승인', rejected: '반려' };
    rows.forEach((r) => {
      ws.addRow({
        event_date: r.event_date || '',
        item: r.item || '',
        qty: r.qty,
        location: r.location || '',
        severity: severityLabel[r.severity] || r.severity,
        status: statusLabel[r.status] || r.status,
        reflected: r.reflected ? '반영' : '미반영',
        reporter: r.reporter || '',
        note: r.note || '',
        ts: r.ts
      });
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="dolbogo-export.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

app.delete('/api/records/:id', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("UPDATE records SET status = 'deleted' WHERE id = $1", [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, status: 'deleted' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db_error' });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`돌보고 서버 실행 중: http://localhost:${PORT}`);
    });
  })
  .catch((e) => {
    console.error('DB 초기화 실패:', e);
    process.exit(1);
  });
