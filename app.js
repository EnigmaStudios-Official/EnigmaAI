const STORAGE_KEY = "enigmaai.conversations.v1";
const MAX_MESSAGES = 40;

const elements = {
  sidebar: document.querySelector("#sidebar"),
  backdrop: document.querySelector("#sidebar-backdrop"),
  history: document.querySelector("#history-list"),
  historyCount: document.querySelector("#history-count"),
  welcome: document.querySelector("#welcome"),
  messages: document.querySelector("#messages"),
  form: document.querySelector("#chat-form"),
  input: document.querySelector("#prompt-input"),
  send: document.querySelector("#send-button"),
  charCount: document.querySelector("#char-count"),
  toast: document.querySelector("#toast"),
};

let conversations = loadConversations();
let activeConversationId = null;
let isSending = false;
let toastTimer;

function loadConversations() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved)
      ? saved.filter((item) => item && typeof item.id === "string" && typeof item.title === "string" && Array.isArray(item.messages))
      : [];
  } catch {
    return [];
  }
}

function saveConversations() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
  } catch {
    showToast("No se pudo guardar el historial en este navegador.");
  }
}

function closeSidebar() {
  elements.sidebar.classList.remove("open");
  elements.backdrop.classList.remove("visible");
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("visible"), 2600);
}

function renderHistory() {
  elements.history.replaceChildren();
  elements.historyCount.textContent = String(conversations.length);

  if (!conversations.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = "Tus conversaciones aparecerán aquí.";
    elements.history.append(empty);
    return;
  }

  [...conversations].reverse().forEach((conversation) => {
    const button = document.createElement("button");
    button.className = `history-item${conversation.id === activeConversationId ? " active" : ""}`;
    button.type = "button";
    button.setAttribute("aria-current", conversation.id === activeConversationId ? "page" : "false");

    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M8 10h8M8 14h5m-8 6 2.2-3H18a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14Z");
    icon.append(path);

    const title = document.createElement("span");
    title.className = "history-title";
    title.textContent = conversation.title;
    button.append(icon, title);
    button.addEventListener("click", () => openConversation(conversation.id));
    elements.history.append(button);
  });
}

function appendInlineMarkdown(parent, text) {
  const tokenPattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let start = 0;

  for (const match of text.matchAll(tokenPattern)) {
    if (match.index > start) parent.append(document.createTextNode(text.slice(start, match.index)));
    const token = match[0];
    const element = document.createElement(token.startsWith("`") ? "code" : "strong");
    element.textContent = token.startsWith("`") ? token.slice(1, -1) : token.slice(2, -2);
    parent.append(element);
    start = match.index + token.length;
  }

  if (start < text.length) parent.append(document.createTextNode(text.slice(start)));
}

function renderMessageContent(container, text) {
  const chunks = text.split(/```([^\n]*)\n([\s\S]*?)```/g);
  for (let index = 0; index < chunks.length; index += 1) {
    if (index % 3 === 1) {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = chunks[index + 1];
      pre.append(code);
      container.append(pre);
      index += 1;
      continue;
    }

    chunks[index].split(/\n{2,}/).filter(Boolean).forEach((paragraph) => {
      const element = document.createElement("p");
      appendInlineMarkdown(element, paragraph);
      container.append(element);
    });
  }
}

function renderMessage(message) {
  const article = document.createElement("article");
  article.className = `message ${message.role}`;

  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = message.role === "assistant" ? "E" : "T";

  const body = document.createElement("div");
  body.className = "message-body";
  const heading = document.createElement("div");
  heading.className = "message-heading";
  const name = document.createElement("span");
  name.textContent = message.role === "assistant" ? "EnigmaAI" : "Tú";
  heading.append(name);
  const content = document.createElement("div");
  content.className = "message-copy";

  if (message.pending) {
    content.setAttribute("aria-label", "EnigmaAI está pensando");
    const dots = document.createElement("div");
    dots.className = "typing-indicator";
    dots.append(document.createElement("span"), document.createElement("span"), document.createElement("span"));
    content.append(dots);
  } else {
    if (message.error) content.classList.add("message-error");
    renderMessageContent(content, message.content);
  }

  body.append(heading, content);
  article.append(avatar, body);
  elements.messages.append(article);
  return article;
}

function renderConversation() {
  elements.messages.replaceChildren();
  const conversation = conversations.find((item) => item.id === activeConversationId);
  const hasMessages = Boolean(conversation?.messages.length);
  elements.welcome.hidden = hasMessages;
  elements.messages.classList.toggle("visible", hasMessages);

  if (hasMessages) {
    conversation.messages.forEach(renderMessage);
    requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
  }
  renderHistory();
}

function openConversation(id) {
  activeConversationId = id;
  renderConversation();
  closeSidebar();
}

function startNewChat() {
  activeConversationId = null;
  renderConversation();
  closeSidebar();
  elements.input.focus();
}

function makeTitle(text) {
  const normalized = text.trim().replace(/\s+/g, " ");
  return normalized.length > 36 ? `${normalized.slice(0, 36).trimEnd()}…` : normalized;
}

function setSending(sending) {
  isSending = sending;
  elements.send.disabled = sending;
  elements.input.disabled = sending;
  elements.send.classList.toggle("loading", sending);
  elements.send.setAttribute("aria-label", sending ? "Esperando respuesta" : "Enviar mensaje");
}

async function submitMessage(text) {
  if (isSending || !text.trim()) return;

  let conversation = conversations.find((item) => item.id === activeConversationId);
  if (!conversation) {
    conversation = { id: crypto.randomUUID(), title: makeTitle(text), messages: [], updatedAt: Date.now() };
    conversations.push(conversation);
    activeConversationId = conversation.id;
  }

  conversation.messages.push({ role: "user", content: text.trim() });
  conversation.updatedAt = Date.now();
  saveConversations();
  renderConversation();
  setSending(true);
  const pending = renderMessage({ role: "assistant", content: "", pending: true });

  try {
    const history = conversation.messages.slice(-MAX_MESSAGES).map(({ role, content }) => ({ role, content }));
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "No se pudo obtener una respuesta. Inténtalo de nuevo.");
    conversation.messages.push({ role: "assistant", content: data.reply });
    conversation.updatedAt = Date.now();
    saveConversations();
    pending.remove();
    renderMessage({ role: "assistant", content: data.reply });
    renderHistory();
  } catch (error) {
    pending.remove();
    const message = error instanceof TypeError
      ? "No se pudo conectar con EnigmaAI. Comprueba tu conexión e inténtalo de nuevo."
      : error.message;
    renderMessage({ role: "assistant", content: message, error: true });
  } finally {
    setSending(false);
    elements.input.focus();
  }
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = elements.input.value.trim();
  if (!text || isSending) return;
  elements.input.value = "";
  elements.input.style.height = "auto";
  elements.charCount.textContent = "";
  await submitMessage(text);
});

elements.input.addEventListener("input", () => {
  elements.input.style.height = "auto";
  elements.input.style.height = `${Math.min(elements.input.scrollHeight, 150)}px`;
  elements.charCount.textContent = elements.input.value.length > 0 ? `${elements.input.value.length}/12000` : "";
});

elements.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    elements.form.requestSubmit();
  }
});

document.querySelector("#new-chat").addEventListener("click", startNewChat);
document.querySelector("#open-sidebar").addEventListener("click", () => {
  elements.sidebar.classList.add("open");
  elements.backdrop.classList.add("visible");
});
document.querySelector("#close-sidebar").addEventListener("click", closeSidebar);
elements.backdrop.addEventListener("click", closeSidebar);

document.querySelectorAll(".suggestion-card").forEach((button) => {
  button.addEventListener("click", () => {
    elements.input.value = button.dataset.prompt;
    elements.input.dispatchEvent(new Event("input"));
    elements.input.focus();
  });
});

document.querySelector("#share-chat").addEventListener("click", async () => {
  const conversation = conversations.find((item) => item.id === activeConversationId);
  if (!conversation?.messages.length) {
    showToast("Inicia una conversación para poder copiarla.");
    return;
  }
  const transcript = conversation.messages.map((message) => `${message.role === "assistant" ? "EnigmaAI" : "Tú"}: ${message.content}`).join("\n\n");
  try {
    await navigator.clipboard.writeText(transcript);
    showToast("Conversación copiada al portapapeles.");
  } catch {
    showToast("No se pudo acceder al portapapeles.");
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    startNewChat();
  }
  if (event.key === "Escape") closeSidebar();
});

renderConversation();