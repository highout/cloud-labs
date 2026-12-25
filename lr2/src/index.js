import { Hono } from 'hono';
import { z } from 'zod';
import { userFromRequest } from './auth.js';

const PAGE_SIZE = 12;

const app = new Hono();

let readCounter = 0;

const meetingCreateSchema = z.object({
  book_title: z.string().trim().min(1),
  author: z.string().trim().min(1),
  meets_on: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  pages: z.coerce.number().int().min(1).max(5000),
  online: z.union([z.boolean(), z.number().int().min(0).max(1)]).transform((v) =>
    typeof v === 'boolean' ? (v ? 1 : 0) : v
  ),
  seats: z.coerce.number().int().min(0).max(10000),
  owner_uid: z.string().trim().min(1).optional(),
});

const meetingPatchSchema = meetingCreateSchema
  .omit({ owner_uid: true })
  .partial();

const reviewCreateSchema = z.object({
  score: z.coerce.number().int().min(1).max(5),
  text: z.string().trim().min(1).max(2000),
});

function bumpReadHeader(c) {
  readCounter += 1;
  c.header('X-Read-Count', String(readCounter));
}

app.use('*', async (c, next) => {
  await next();
  c.res.headers.set('cache-control', 'no-store');
});

async function requireUser(c) {
  if (c.req.method === 'GET') return null;
  const user = await userFromRequest(c.req.raw, c.env);
  if (!user?.uid) {
    return c.json(
      { error: user?.error || 'Unauthorized' },
      user?.status || 401
    );
  }
  c.set('uid', user.uid);
  return null;
}

app.post('/meetings', async (c, next) => {
  const denied = await requireUser(c);
  if (denied) return denied;
  return next();
});

app.patch('/meetings/:id', async (c, next) => {
  const denied = await requireUser(c);
  if (denied) return denied;
  return next();
});

app.delete('/meetings/:id', async (c, next) => {
  const denied = await requireUser(c);
  if (denied) return denied;
  return next();
});

app.post('/meetings/:id/reviews', async (c, next) => {
  const denied = await requireUser(c);
  if (denied) return denied;
  return next();
});

app.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'lr1-book-club',
    variant: 'B07',
    auth: 'firebase',
    access: 'owner_public',
  });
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
      `SELECT id, book_title, author, meets_on, pages, online, seats, owner_uid
       FROM meetings
       ${whereSql}
       ORDER BY meets_on ASC, id ASC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, PAGE_SIZE, offset)
    .all();

  bumpReadHeader(c);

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
      `SELECT id, book_title, author, meets_on, pages, online, seats, owner_uid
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

  bumpReadHeader(c);

  return c.json({
    ...meeting,
    reviews: reviewsRes.results || [],
  });
});

app.post('/meetings', async (c) => {
  const uid = c.get('uid');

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
  if (d.owner_uid !== undefined && d.owner_uid !== uid) {
    return c.json({ error: 'owner_uid не ваш' }, 403);
  }

  const created = await c.env.DB
    .prepare(
      `INSERT INTO meetings (book_title, author, meets_on, pages, online, seats, owner_uid)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING id, book_title, author, meets_on, pages, online, seats, owner_uid`
    )
    .bind(d.book_title, d.author, d.meets_on, d.pages, d.online, d.seats, uid)
    .first();

  return c.json(created, 201);
});

app.patch('/meetings/:id', async (c) => {
  const uid = c.get('uid');
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const existing = await c.env.DB
    .prepare('SELECT id, owner_uid FROM meetings WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  if (!existing.owner_uid || existing.owner_uid !== uid) {
    return c.json({ error: 'Forbidden' }, 403);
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

  if (!fields.length) {
    return c.json({ error: 'немає полів для зміни' }, 400);
  }

  values.push(id);
  const updated = await c.env.DB
    .prepare(
      `UPDATE meetings
       SET ${fields.join(', ')}
       WHERE id = ?
       RETURNING id, book_title, author, meets_on, pages, online, seats, owner_uid`
    )
    .bind(...values)
    .first();

  return c.json(updated, 200);
});

app.delete('/meetings/:id', async (c) => {
  const uid = c.get('uid');
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id <= 0) {
    return c.json({ error: 'Invalid meeting id' }, 400);
  }

  const existing = await c.env.DB
    .prepare('SELECT id, owner_uid FROM meetings WHERE id = ?')
    .bind(id)
    .first();

  if (!existing) {
    return c.json({ error: 'Meeting not found' }, 404);
  }

  if (!existing.owner_uid || existing.owner_uid !== uid) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM reviews WHERE meeting_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM meetings WHERE id = ?').bind(id),
  ]);

  return c.body(null, 204);
});

app.post('/meetings/:id/reviews', async (c) => {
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
  const created = await c.env.DB
    .prepare(
      `INSERT INTO reviews (meeting_id, score, text, created_at)
       VALUES (?, ?, ?, ?)
       RETURNING id, meeting_id, score, text, created_at`
    )
    .bind(id, parsed.data.score, parsed.data.text, createdAt)
    .first();

  return c.json(created, 201);
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

export default app;