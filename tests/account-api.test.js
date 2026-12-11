const assert = require("node:assert/strict");
const { test } = require("node:test");
const authHandler = require("../api/auth");
const conversationsHandler = require("../api/conversations");
const memoryHandler = require("../api/memory");
const { getConfig } = require("../supabase");

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("Supabase config accepts the publishable key environment variable", () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousAnonKey = process.env.SUPABASE_ANON_KEY;
  const previousPublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  delete process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_PUBLISHABLE_KEY = "publishable-test-key";

  try {
    assert.deepEqual(getConfig(), {
      url: "https://example.supabase.co",
      anonKey: "publishable-test-key",
    });
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousAnonKey;
    if (previousPublishableKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
    else process.env.SUPABASE_PUBLISHABLE_KEY = previousPublishableKey;
  }
});

test("login creates secure HttpOnly cookies without returning tokens to the browser", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  process.env.NODE_ENV = "production";
  let requestOptions;
  global.fetch = async (url, options) => {
    requestOptions = { url, ...options };
    return {
      ok: true,
      json: async () => ({
        access_token: "access-secret",
        refresh_token: "refresh-secret",
        expires_in: 3600,
        user: { id: "user-1", email: "test@example.com" },
      }),
    };
  };

  try {
    const response = createResponse();
    await authHandler({
      method: "POST",
      body: { action: "login", email: "test@example.com", password: "a-secure-password" },
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(requestOptions.url, "https://example.supabase.co/auth/v1/token?grant_type=password");
    assert.equal(requestOptions.headers.apikey, "public-test-key");
    assert.match(response.headers["Set-Cookie"].join(";"), /HttpOnly/);
    assert.match(response.headers["Set-Cookie"].join(";"), /Secure/);
    assert.match(response.headers["Set-Cookie"].join(";"), /SameSite=Lax/);
    assert.deepEqual(response.body, { user: { id: "user-1", email: "test@example.com" } });
    assert.equal(JSON.stringify(response.body).includes("access-secret"), false);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    global.fetch = previousFetch;
  }
});

test("conversation endpoints reject requests without an account session", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  global.fetch = () => assert.fail("unauthenticated requests must not reach Supabase");

  try {
    const response = createResponse();
    await conversationsHandler({ method: "GET", headers: {} }, response);
    assert.equal(response.statusCode, 401);
    assert.match(response.body.error, /sesión/i);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("conversation writes are bound to the verified account", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  let restRequest;
  global.fetch = async (url, options) => {
    if (url.endsWith("/auth/v1/user")) {
      return { ok: true, json: async () => ({ id: "account-owner", email: "test@example.com" }) };
    }
    restRequest = { url, ...options };
    return { ok: true, json: async () => [] };
  };

  try {
    const response = createResponse();
    await conversationsHandler({
      method: "POST",
      headers: { cookie: "enigma_access=access-secret" },
      body: {
        id: "9b2d8d27-5d1d-4c28-9a9f-186cda3d05b4",
        title: "Mi sesión",
        messages: [{ role: "user", content: "Hola" }],
        owner_id: "attacker-controlled-owner",
      },
    }, response);

    assert.equal(response.statusCode, 200);
    assert.match(restRequest.url, /on_conflict=owner_id,id/);
    assert.equal(restRequest.headers.Authorization, "Bearer access-secret");
    assert.equal(JSON.parse(restRequest.body).owner_id, "account-owner");
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("memory writes use the authenticated user and enforce the size limit", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  let restRequest;
  global.fetch = async (url, options) => {
    if (url.endsWith("/auth/v1/user")) {
      return { ok: true, json: async () => ({ id: "account-owner", email: "test@example.com" }) };
    }
    restRequest = { url, ...options };
    return { ok: true, json: async () => [] };
  };

  try {
    const headers = { cookie: "enigma_access=access-secret" };
    const response = createResponse();
    await memoryHandler({ method: "PUT", headers, body: { memory: "Prefiero respuestas breves." } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(restRequest.body).user_id, "account-owner");
    assert.equal(JSON.parse(restRequest.body).content, "Prefiero respuestas breves.");

    const oversized = createResponse();
    await memoryHandler({ method: "PUT", headers, body: { memory: "x".repeat(3001) } }, oversized);
    assert.equal(oversized.statusCode, 400);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("an expired access token is refreshed and kept in HttpOnly cookies", async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  global.fetch = async (url) => {
    if (url.endsWith("/auth/v1/user")) return { ok: false, status: 401 };
    return {
      ok: true,
      json: async () => ({
        access_token: "renewed-access",
        refresh_token: "renewed-refresh",
        expires_in: 3600,
        user: { id: "account-owner", email: "test@example.com" },
      }),
    };
  };

  try {
    const response = createResponse();
    await authHandler({
      method: "GET",
      headers: { cookie: "enigma_access=expired; enigma_refresh=refresh-secret" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { user: { id: "account-owner", email: "test@example.com" } });
    assert.match(response.headers["Set-Cookie"].join(";"), /HttpOnly/);
    assert.equal(JSON.stringify(response.body).includes("renewed-access"), false);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousKey;
    global.fetch = previousFetch;
  }
});