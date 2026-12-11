const { requireAccount, restRequest } = require("../supabase");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_MESSAGES = 100;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_TOTAL_LENGTH = 250000;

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

function validConversation(body) {
  return body &&
    UUID_PATTERN.test(body.id) &&
    typeof body.title === "string" &&
    body.title.trim().length > 0 &&
    body.title.length <= 120 &&
    Array.isArray(body.messages) &&
    body.messages.length > 0 &&
    body.messages.length <= MAX_MESSAGES &&
    body.messages.every((message) =>
      message &&
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string" &&
      message.content.trim().length > 0 &&
      message.content.length <= MAX_MESSAGE_LENGTH,
    ) && body.messages.reduce((total, message) => total + message.content.length, 0) <= MAX_TOTAL_LENGTH;
}

module.exports = async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const account = await requireAccount(req, res);
  if (!account) return;

  try {
    if (req.method === "GET") {
      const upstream = await restRequest(
        account.config,
        account.accessToken,
        "conversations?select=id,title,messages,updated_at&order=updated_at.desc&limit=100",
      );
      if (!upstream.ok) return res.status(502).json({ error: "No se pudo cargar el historial de la cuenta." });
      return res.status(200).json({ conversations: await upstream.json() });
    }

    const body = readBody(req);
    if (!validConversation(body)) {
      return res.status(400).json({ error: "La conversación no es válida o supera el límite permitido." });
    }

    const upstream = await restRequest(
      account.config,
      account.accessToken,
      "conversations?on_conflict=owner_id,id",
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          owner_id: account.user.id,
          id: body.id,
          title: body.title.trim(),
          messages: body.messages,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (!upstream.ok) return res.status(502).json({ error: "No se pudo guardar la conversación." });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ error: "No se pudo conectar con el historial de la cuenta." });
  }
};