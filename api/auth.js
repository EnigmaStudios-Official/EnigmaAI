const {
  authRequest,
  clearSessionCookies,
  getConfig,
  publicUser,
  requireAccount,
  setSessionCookies,
} = require("../supabase");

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

function authError(data, action) {
  const message = data?.msg || data?.message || data?.error_description || "";
  if (/invalid login credentials/i.test(message)) return "Correo o contraseña incorrectos.";
  if (/email not confirmed/i.test(message)) return "Confirma tu correo antes de iniciar sesión.";
  return action === "signup"
    ? "No se pudo crear la cuenta. Si ya tienes una, inicia sesión."
    : "No se pudo iniciar sesión. Comprueba los datos e inténtalo de nuevo.";
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    const account = await requireAccount(req, res);
    if (!account) return;
    return res.status(200).json({ user: publicUser(account.user) });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const body = readBody(req);
  if (body?.action === "logout") {
    clearSessionCookies(res);
    try {
      const config = getConfig();
      const accessToken = req.headers?.cookie?.match(/(?:^|;\s*)enigma_access=([^;]+)/)?.[1];
      if (accessToken) {
        await authRequest(config, "logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${decodeURIComponent(accessToken)}` },
        });
      }
    } catch {
      // La sesión del navegador se invalida aunque Supabase no esté disponible.
    }
    return res.status(200).json({ ok: true });
  }

  const action = body?.action;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!["login", "signup"].includes(action)) {
    return res.status(400).json({ error: "La operación de cuenta no es válida." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Introduce un correo válido y una contraseña de entre 8 y 128 caracteres." });
  }

  let config;
  try {
    config = getConfig();
  } catch {
    return res.status(503).json({ error: "Las cuentas aún no están configuradas. Añade SUPABASE_URL y SUPABASE_ANON_KEY o SUPABASE_PUBLISHABLE_KEY." });
  }

  try {
    const path = action === "signup" ? "signup" : "token?grant_type=password";
    const upstream = await authRequest(config, path, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status === 429 ? 429 : upstream.status >= 500 ? 502 : 400)
        .json({ error: authError(data, action) });
    }

    const session = data.access_token && data.refresh_token ? data : data.session;
    if (!session?.access_token || !session?.refresh_token || !data.user) {
      if (action === "signup") {
        return res.status(200).json({ confirmationRequired: true });
      }
      return res.status(502).json({ error: "No se recibió una sesión válida del proveedor." });
    }

    setSessionCookies(res, session);
    return res.status(200).json({ user: publicUser(data.user) });
  } catch {
    return res.status(502).json({ error: "No se pudo conectar con el servicio de cuentas." });
  }
};