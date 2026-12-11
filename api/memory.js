const { requireAccount, restRequest } = require("../supabase");

const MAX_MEMORY_LENGTH = 3000;

function readBody(req) {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

module.exports = async function handler(req, res) {
  if (!["GET", "PUT"].includes(req.method)) {
    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const account = await requireAccount(req, res);
  if (!account) return;

  try {
    if (req.method === "GET") {
      const upstream = await restRequest(
        account.config,
        account.accessToken,
        `account_memory?select=content&user_id=eq.${encodeURIComponent(account.user.id)}&limit=1`,
      );
      if (!upstream.ok) return res.status(502).json({ error: "No se pudo cargar la memoria de la cuenta." });
      const rows = await upstream.json();
      return res.status(200).json({ memory: rows[0]?.content || "" });
    }

    const body = readBody(req);
    if (typeof body?.memory !== "string" || body.memory.length > MAX_MEMORY_LENGTH) {
      return res.status(400).json({ error: `La memoria debe ser texto de hasta ${MAX_MEMORY_LENGTH} caracteres.` });
    }

    const upstream = await restRequest(
      account.config,
      account.accessToken,
      "account_memory?on_conflict=user_id",
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ user_id: account.user.id, content: body.memory.trim(), updated_at: new Date().toISOString() }),
      },
    );
    if (!upstream.ok) return res.status(502).json({ error: "No se pudo guardar la memoria de la cuenta." });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ error: "No se pudo conectar con la memoria de la cuenta." });
  }
};