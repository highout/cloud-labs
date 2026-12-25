import { Hono } from 'hono';
import { z } from 'zod';

const PAGE_SIZE = 12;
const MAX_AGE = 30;

const app = new Hono();

let readCounter = 0;

function checkAdmin(c) {
  const token = c.env.ADMIN_TOKEN;
  if (!token) return false;
  const auth = c.req.header('authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const headerToken = (c.req.header('x-admin-token') || '').trim();
  return bearer === token || headerToken === token;
}

const meetingCreateSchema = z.object({
  book_title: z.string().trim().min(1),
  author: z.string().trim().min(1),
  meets_on: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  pages: z.coerce.number().int().min(1).max(5000),
  online: z.union([z.boolean(), z.number().int().min(0).max(1)]).transform((v) =>
    typeof v === 'boolean' ? (v ? 1 : 0) : v
  ),
  seats: z.coerce.number().int().min(0).max(10000),
});

const meetingPatchSchema = meetingCreateSchema.partial();

const reviewCreateSchema = z.object({
  score: z.coerce.number().int().min(1).max(5),
  text: z.string().trim().min(1).max(2000),
});

app.get('/health', (c) => {
  return c.json({ ok: true, service: 'lr1-book-club', variant: 'B07' });
});

app.get('/meetings', async (c) => {
  const pageRaw = Number.parseInt(c.req.query('page') || '1', 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const offset = (page - 1) * PAGE_SIZE;

  const onlineParam = c.req.query('online');
  const fromParam = c.req.query('from');
  const toParam = c.req.query('to');

  const where = [];
  const params = [];

  if (onlineParam !== undefined && onlineParam !== '') {
    if (onlineParam !== '0' && onlineParam !== '1') {
      return c.json({ error: 'Invalid online filter' }, 400);
    }
    where.push('online = ?');
    params.push(Number(onlineParam));
  }
  if (fromParam) {
    where.push('meets_on >= ?');
    params.push(fromParam);
  }
  if (toParam) {
    where.push('meets_on <= ?');
    params.push(toParam);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const totalRow = await c.env.DB
    .prepare(`SELECT COUNT(*) AS total FROM meetings ${whereSql}`)
    .bind(...params)
    .first();

  const rowsRes = await c.env.DB
    .prepare(
      `SELECT id, book_title, author, meets_on, pages, online, seats
       FROM meetings
       ${whereSql}
       ORDER BY meets_on ASC, id ASC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, PAGE_SIZE, offset)
    .all();

  readCounter += 1;
  c.header('Cache-Control', `public, max-age=${MAX_AGE}`);
  c.header('X-Read-Count', String(readCounter));

  return c.json({
    page,
    page_size: PAGE_SIZE,
    total: totalRow?.total ?? 0,
    items: rowsRes.results || [],
  });
});

app.get('/meetings/:id', async (c) => {
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const meeting = await c.env.DB
    .prepare(
      `SELECT id, book_title, author, meets_on, pages, online, seats
       FROM meetings WHERE id = ?`
    )
    .bind(id)
    .first();

  if (!meeting) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  const reviewsRes = await c.env.DB
    .prepare(
      `SELECT id, meeting_id, score, text, created_at
       FROM reviews WHERE meeting_id = ? ORDER BY id DESC`
    )
    .bind(id)
    .all();

  readCounter += 1;
  c.header('Cache-Control', `public, max-age=${MAX_AGE}`);
  c.header('X-Read-Count', String(readCounter));

  return c.json({
    ...meeting,
    reviews: reviewsRes.results || [],
  });
});

app.post('/meetings', async (c) => {
  if (!checkAdmin(c)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const parsed = meetingCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Validation error', details: parsed.error.flatten() }, 400);
  }

  const d = parsed.data;
  const info = await c.env.DB
    .prepare(
      `INSERT INTO meetings (book_title, author, meets_on, pages, online, seats)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(d.book_title, d.author, d.meets_on, d.pages, d.online, d.seats)
    .run();

  const created = await c.env.DB
    .prepare(
      `SELECT id, book_title, author, meets_on, pages, online, seats
       FROM meetings WHERE id = ?`
    )
    .bind(info.meta.last_row_id)
    .first();

  return c.json(created, 201);
});

app.patch('/meetings/:id', async (c) => {
  if (!checkAdmin(c)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const existing = await c.env.DB
    .prepare('SELECT id FROM meetings WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const parsed = meetingPatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Validation error', details: parsed.error.flatten() }, 400);
  }

  const d = parsed.data;
  const fields = [];
  const values = [];

  for (const [k, v] of Object.entries(d)) {
    if (v !== undefined) {
      fields.push(`${k} = ?`);
      values.push(v);
    }
  }

  if (fields.length > 0) {
    values.push(id);
    await c.env.DB
      .prepare(`UPDATE meetings SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run();
  }

  const updated = await c.env.DB
    .prepare(
      `SELECT id, book_title, author, meets_on, pages, online, seats
       FROM meetings WHERE id = ?`
    )
    .bind(id)
    .first();

  return c.json(updated, 200);
});

app.delete('/meetings/:id', async (c) => {
  if (!checkAdmin(c)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const existing = await c.env.DB
    .prepare('SELECT id FROM meetings WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM reviews WHERE meeting_id = ?').bind(id).run();
  await c.env.DB.prepare('DELETE FROM meetings WHERE id = ?').bind(id).run();

  return c.body(null, 204);
});

app.post('/meetings/:id/reviews', async (c) => {
  if (!checkAdmin(c)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const existing = await c.env.DB
    .prepare('SELECT id FROM meetings WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const parsed = reviewCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Validation error', details: parsed.error.flatten() }, 400);
  }

  const createdAt = new Date().toISOString();
  const info = await c.env.DB
    .prepare(
      `INSERT INTO reviews (meeting_id, score, text, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .bind(id, parsed.data.score, parsed.data.text, createdAt)
    .run();

  const created = await c.env.DB
    .prepare(
      `SELECT id, meeting_id, score, text, created_at
       FROM reviews WHERE id = ?`
    )
    .bind(info.meta.last_row_id)
    .first();

  return c.json(created, 201);
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

export default app;