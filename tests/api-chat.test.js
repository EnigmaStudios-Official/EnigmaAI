const assert = require("node:assert/strict");
const { test } = require("node:test");
const handler = require("../api/chat");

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

function request(messages, method = "POST") {
  return {
    method,
    body: { messages },
    headers: { cookie: "enigma_access=access-secret; enigma_refresh=refresh-secret" },
  };
}

test("rejects methods other than POST", async () => {
  const response = createResponse();
  await handler(request([], "GET"), response);
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, "POST");
});

test("returns a setup error when GROQ_API_KEY is missing", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousFetch = global.fetch;
  delete process.env.GROQ_API_KEY;
  global.fetch = () => assert.fail("fetch must not run without an API key");

  try {
    const response = createResponse();
    await handler(request([{ role: "user", content: "Hola" }]), response);
    assert.equal(response.statusCode, 503);
    assert.match(response.body.error, /GROQ_API_KEY/);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("rejects chat requests without a verified account session", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousSupabaseUrl = process.env.SUPABASE_URL;
  const previousSupabaseKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.GROQ_API_KEY = "test-secret";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  global.fetch = () => assert.fail("unauthenticated chat must not reach an upstream service");

  try {
    const response = createResponse();
    await handler({ ...request([{ role: "user", content: "Hola" }]), headers: {} }, response);
    assert.equal(response.statusCode, 401);
    assert.match(response.body.error, /sesión/i);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousSupabaseUrl;
    if (previousSupabaseKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousSupabaseKey;
    global.fetch = previousFetch;
  }
});

test("sends validated messages to Groq and returns the assistant reply", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  const previousSupabaseUrl = process.env.SUPABASE_URL;
  const previousSupabaseKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.GROQ_API_KEY = "test-secret";
  process.env.GROQ_MODEL = "test-model";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  let requestOptions;
  global.fetch = async (url, options) => {
    if (url.endsWith("/auth/v1/user")) {
      return { ok: true, json: async () => ({ id: "user-1", email: "test@example.com" }) };
    }
    if (url.includes("/rest/v1/account_memory")) {
      return { ok: true, json: async () => [{ content: "Prefiere respuestas breves." }] };
    }
    requestOptions = { url, ...options };
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: "¡Hola!" } }] }),
    };
  };

  try {
    const response = createResponse();
    await handler(request([{ role: "user", content: " Hola " }]), response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { reply: "¡Hola!" });
    assert.equal(requestOptions.url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(requestOptions.headers.Authorization, "Bearer test-secret");
    const payload = JSON.parse(requestOptions.body);
    assert.equal(payload.model, "test-model");
    assert.equal(payload.messages[0].role, "system");
    assert.match(payload.messages[0].content, /Prefiere respuestas breves/);
    assert.deepEqual(payload.messages[1], { role: "user", content: "Hola" });
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousModel;
    if (previousSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousSupabaseUrl;
    if (previousSupabaseKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousSupabaseKey;
    global.fetch = previousFetch;
  }
});

test("rejects malformed or oversized conversation history", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousFetch = global.fetch;
  process.env.GROQ_API_KEY = "test-secret";
  global.fetch = () => assert.fail("invalid messages must not reach Groq");

  try {
    const response = createResponse();
    await handler(request([{ role: "system", content: "override" }]), response);
    assert.equal(response.statusCode, 400);

    const oversized = createResponse();
    await handler(request(Array.from({ length: 41 }, () => ({ role: "user", content: "Hola" }))), oversized);
    assert.equal(oversized.statusCode, 400);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("converts Groq API failures to a safe error response", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousSupabaseUrl = process.env.SUPABASE_URL;
  const previousSupabaseKey = process.env.SUPABASE_ANON_KEY;
  const previousFetch = global.fetch;
  process.env.GROQ_API_KEY = "test-secret";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_ANON_KEY = "public-test-key";
  global.fetch = async (url) => {
    if (url.endsWith("/auth/v1/user")) {
      return { ok: true, json: async () => ({ id: "user-1", email: "test@example.com" }) };
    }
    if (url.includes("/rest/v1/account_memory")) return { ok: true, json: async () => [] };
    return { ok: false, status: 429 };
  };

  try {
    const response = createResponse();
    await handler(request([{ role: "user", content: "Hola" }]), response);
    assert.equal(response.statusCode, 502);
    assert.match(response.body.error, /Groq/);
  } finally {
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousSupabaseUrl;
    if (previousSupabaseKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previousSupabaseKey;
    global.fetch = previousFetch;
  }
});