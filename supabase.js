const ACCESS_COOKIE = "enigma_access";
const REFRESH_COOKIE = "enigma_refresh";

function getConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) throw new Error("Supabase no está configurado.");
  return { url, anonKey };
}

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers?.cookie || "")
      .split(";")
      .map((cookie) => cookie.trim().split(/=(.*)/s).slice(0, 2))
      .filter(([name, value]) => name && value !== undefined)
      .map(([name, value]) => {
        try {
          return [name, decodeURIComponent(value)];
        } catch {
          return [name, value];
        }
      }),
  );
}

function cookieOptions(maxAge) {
  const secure = process.env.NODE_ENV === "production" || ["production", "preview"].includes(process.env.VERCEL_ENV);
  return `Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

function setSessionCookies(res, session) {
  const accessAge = Math.max(60, Math.min(Number(session.expires_in) || 3600, 3600));
  res.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; ${cookieOptions(accessAge)}`,
    `${REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; ${cookieOptions(60 * 60 * 24 * 30)}`,
  ]);
}

function clearSessionCookies(res) {
  res.setHeader("Set-Cookie", [
    `${ACCESS_COOKIE}=; ${cookieOptions(0)}`,
    `${REFRESH_COOKIE}=; ${cookieOptions(0)}`,
  ]);
}

async function authRequest(config, path, options = {}) {
  return fetch(`${config.url}/auth/v1/${path}`, {
    ...options,
    headers: {
      apikey: config.anonKey,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

async function restRequest(config, accessToken, path, options = {}) {
  return fetch(`${config.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

async function requireAccount(req, res) {
  res.setHeader("Cache-Control", "no-store");
  let config;
  try {
    config = getConfig();
  } catch {
    res.status(503).json({ error: "Las cuentas aún no están configuradas. Añade SUPABASE_URL y SUPABASE_ANON_KEY o SUPABASE_PUBLISHABLE_KEY." });
    return null;
  }

  const cookies = parseCookies(req);
  if (!cookies[ACCESS_COOKIE]) {
    res.status(401).json({ error: "Inicia sesión para continuar." });
    return null;
  }

  try {
    let response = await authRequest(config, "user", {
      headers: { Authorization: `Bearer ${cookies[ACCESS_COOKIE]}` },
    });
    let user;
    let accessToken = cookies[ACCESS_COOKIE];

    if (response.ok) {
      user = await response.json();
    } else if (response.status === 401 || response.status === 403) {
      if (!cookies[REFRESH_COOKIE]) {
        clearSessionCookies(res);
        res.status(401).json({ error: "Tu sesión ha caducado. Inicia sesión de nuevo." });
        return null;
      }
      response = await authRequest(config, "token?grant_type=refresh_token", {
        method: "POST",
        body: JSON.stringify({ refresh_token: cookies[REFRESH_COOKIE] }),
      });
      const session = response.ok ? await response.json() : null;
      if (session?.access_token && session?.refresh_token && session.user) {
        setSessionCookies(res, session);
        user = session.user;
        accessToken = session.access_token;
      }
    } else {
      res.status(502).json({ error: "No se pudo verificar la sesión. Inténtalo de nuevo." });
      return null;
    }

    if (!user?.id) {
      clearSessionCookies(res);
      res.status(401).json({ error: "Tu sesión ha caducado. Inicia sesión de nuevo." });
      return null;
    }

    return { config, user, accessToken };
  } catch {
    res.status(502).json({ error: "No se pudo verificar la sesión. Inténtalo de nuevo." });
    return null;
  }
}

function publicUser(user) {
  return { id: user.id, email: user.email };
}

module.exports = {
  authRequest,
  clearSessionCookies,
  getConfig,
  parseCookies,
  publicUser,
  requireAccount,
  restRequest,
  setSessionCookies,
};