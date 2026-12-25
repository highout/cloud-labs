import fs from 'node:fs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8787';

function loadToken() {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN.trim();
  if (fs.existsSync('.dev.vars')) {
    const raw = fs.readFileSync('.dev.vars', 'utf8');
    const line = raw.split(/\r?\n/).find((l) => l.startsWith('ADMIN_TOKEN='));
    if (line) return line.slice('ADMIN_TOKEN='.length).trim();
  }
  return '';
}

const token = loadToken();

async function show(label, path, init = {}) {
  const res = await fetch(`${BASE_URL}${path}`, init);
  const body = await res.text();
  console.log(`\n=== ${label} (${path}) -> ${res.status} ===`);
  console.log('cache-control:', res.headers.get('cache-control'));
  console.log('x-read-count:', res.headers.get('x-read-count'));
  console.log(body);
}

await show('Health', '/health');
await show('Meetings page 1', '/meetings?page=1');
await show('Meetings page 2', '/meetings?page=2');
await show('Meetings filter online=1', '/meetings?online=1&from=2026-10-01&to=2026-12-31');
await show('Meeting 1 details', '/meetings/1');
await show('Unauthorized POST', '/meetings', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ book_title: 'Test', author: 'A', meets_on: '2026-10-01', pages: 100, online: 1, seats: 10 }),
});
await show('Bad JSON POST', '/meetings', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: '{bad',
});
await show('Add review to meeting 1', '/meetings/1/reviews', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: JSON.stringify({ score: 5, text: 'Great discussion!' }),
});
await show('Meeting 1 with review', '/meetings/1');
await show('Patch meeting 1', '/meetings/1', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: JSON.stringify({ seats: 50 }),
});
await show('Delete meeting 20', '/meetings/20', {
  method: 'DELETE',
  headers: { authorization: `Bearer ${token}` },
});
await show('Missing meeting 999', '/meetings/999');