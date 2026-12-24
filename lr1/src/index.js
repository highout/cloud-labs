export default {
  async fetch(request, env) {
    const row = await env.DB
      .prepare("SELECT COUNT(*) AS tables FROM sqlite_master WHERE type='table'")
      .first();
    return Response.json({ ok: true, tables: row.tables });
  },
};