const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');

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
    photo TEXT
  )
`);

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/records', (req, res) => {
  const rows = db.prepare('SELECT * FROM records ORDER BY ts DESC').all();
  res.json(rows);
});

app.post('/api/records', (req, res) => {
  const b = req.body || {};
  if (!b.note || !String(b.note).trim()) {
    return res.status(400).json({ error: 'note_required' });
  }
  const record = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    item: b.item ? String(b.item).slice(0, 200) : '',
    location: b.location ? String(b.location).slice(0, 200) : '',
    note: String(b.note).slice(0, 2000),
    reporter: b.reporter ? String(b.reporter).slice(0, 100) : '',
    severity: ['minor', 'moderate', 'severe'].includes(b.severity) ? b.severity : 'minor',
    photo: b.photo ? String(b.photo).slice(0, 5_000_000) : null
  };
  db.prepare(`
    INSERT INTO records (id, ts, item, location, note, reporter, severity, photo)
    VALUES ($id, $ts, $item, $location, $note, $reporter, $severity, $photo)
  `).run({
    $id: record.id,
    $ts: record.ts,
    $item: record.item,
    $location: record.location,
    $note: record.note,
    $reporter: record.reporter,
    $severity: record.severity,
    $photo: record.photo
  });
  res.status(201).json(record);
});

app.delete('/api/records/:id', (req, res) => {
  const info = db.prepare('DELETE FROM records WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`돌보고 서버 실행 중: http://localhost:${PORT}`);
});
