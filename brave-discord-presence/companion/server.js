"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("@xhayper/discord-rpc");

const CONFIG_PATH = path.join(__dirname, "config.json");
const DEFAULT_PORT = 45721;
const RECONNECT_DELAY_MS = 5000;
const MAX_BODY_BYTES = 16 * 1024;
const FAVICON_CACHE_LIMIT = 250;
const DEFAULT_BRAVE_ICON = "https://www.google.com/s2/favicons?domain=brave.com&sz=128";

const config = loadConfig();
const faviconCache = new Map();

let activeClientId = normalizeClientId(config.clientId);
let rpcClient = null;
let rpcReady = false;
let connecting = false;
let reconnectTimer = null;
let loggedWaitNotice = false;

let currentActivity = null;
let lastAppliedPayloadKey = null;
let syncRunning = false;
let syncQueued = false;

function loadConfig() {
  const defaults = {
    clientId: "",
    port: DEFAULT_PORT,
    smallImageKey: DEFAULT_BRAVE_ICON,
    smallImageText: "Brave Browser"
  };

  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    const port = Number(parsed.port);
    return {
      clientId: typeof parsed.clientId === "string" ? parsed.clientId.trim() : "",
      port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_PORT,
      smallImageKey:
        typeof parsed.smallImageKey === "string" && parsed.smallImageKey.trim()
          ? parsed.smallImageKey.trim().slice(0, 256)
          : DEFAULT_BRAVE_ICON,
      smallImageText: formatText(parsed.smallImageText || "Brave Browser", 128)
    };
  } catch (err) {
    console.warn(`[Config] Could not read config.json (${err.message}); using defaults.`);
    return defaults;
  }
}

function normalizeClientId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return /^\d{17,20}$/.test(trimmed) ? trimmed : "";
}

// Discord rejects 1-char strings and strings > 128 chars in activity fields.
function formatText(value, maxLen = 128) {
  if (typeof value !== "string") return "";
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length === 1) return `${clean}\u200B`;
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

function isHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\/.+/i.test(url) && url.length <= 256;
}

// Resolves Google's 301 favicon redirect to the direct gstatic PNG URL when reachable.
async function resolveFaviconUrl(rawUrl) {
  if (!isHttpUrl(rawUrl)) return "";
  if (!rawUrl.startsWith("https://www.google.com/s2/favicons")) {
    return rawUrl;
  }
  if (faviconCache.has(rawUrl)) {
    return faviconCache.get(rawUrl);
  }

  let resolved = rawUrl;
  try {
    const res = await fetch(rawUrl, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(1500)
    });
    if (res.status === 404) {
      resolved = "";
    } else if (res.ok && isHttpUrl(res.url)) {
      resolved = res.url;
    }
    // Drain body so underlying socket closes cleanly.
    await res.arrayBuffer().catch(() => {});
  } catch {
    resolved = rawUrl;
  }

  if (faviconCache.size >= FAVICON_CACHE_LIMIT) {
    const oldestKey = faviconCache.keys().next().value;
    faviconCache.delete(oldestKey);
  }
  faviconCache.set(rawUrl, resolved);
  return resolved;
}

function scheduleReconnect(delayMs = RECONNECT_DELAY_MS) {
  if (reconnectTimer || !activeClientId) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectRpc();
  }, delayMs);
}

async function destroyRpc() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const client = rpcClient;
  rpcClient = null;
  rpcReady = false;
  connecting = false;
  lastAppliedPayloadKey = null;
  if (client) {
    await client.destroy().catch(() => {});
  }
}

async function connectRpc() {
  if (!activeClientId || connecting || rpcReady) return;
  connecting = true;

  const client = new Client({ clientId: activeClientId });
  rpcClient = client;

  client.on("ready", () => {
    if (rpcClient !== client) return;
    rpcReady = true;
    connecting = false;
    loggedWaitNotice = false;

    if (client.transport && client.transport.socket) {
      client.transport.socket.on("error", (err) => {
        console.warn(`[RPC] IPC socket error: ${err.message}`);
      });
    }

    console.log(`[RPC] Connected to Discord (Client ID: ${activeClientId})`);
    syncActivity();
  });

  client.on("disconnected", () => {
    if (rpcClient !== client) return;
    const wasReady = rpcReady;
    rpcReady = false;
    connecting = false;
    lastAppliedPayloadKey = null;
    if (wasReady) {
      console.log("[RPC] Discord closed or disconnected. Waiting to reconnect...");
    }
    scheduleReconnect(RECONNECT_DELAY_MS);
  });

  try {
    await client.login();
  } catch (err) {
    if (rpcClient === client) {
      rpcReady = false;
      connecting = false;
      rpcClient = null;
      if (!loggedWaitNotice) {
        console.log(`[RPC] Waiting for Discord desktop app (${err.message})...`);
        loggedWaitNotice = true;
      }
      scheduleReconnect(RECONNECT_DELAY_MS);
    }
    await client.destroy().catch(() => {});
  }
}

async function syncActivity() {
  if (syncRunning) {
    syncQueued = true;
    return;
  }
  syncRunning = true;

  try {
    do {
      syncQueued = false;
      if (!rpcReady || !rpcClient || !rpcClient.user) continue;

      if (!currentActivity) {
        if (lastAppliedPayloadKey !== null) {
          await rpcClient.user.clearActivity(process.pid);
          lastAppliedPayloadKey = null;
          console.log("[Presence] Cleared");
        }
        continue;
      }

      const largeImageKey =
        (await resolveFaviconUrl(currentActivity.faviconUrl)) || config.smallImageKey;

      const activity = {
        type: 0,
        details: currentActivity.details,
        startTimestamp: currentActivity.startTimestamp,
        largeImageKey,
        largeImageText: currentActivity.largeImageText,
        smallImageKey: config.smallImageKey,
        smallImageText: config.smallImageText
      };

      if (currentActivity.state) {
        activity.state = currentActivity.state;
      }

      const signature = JSON.stringify(activity);
      if (signature === lastAppliedPayloadKey) continue;

      await rpcClient.user.setActivity(activity, process.pid);
      lastAppliedPayloadKey = signature;
      console.log(
        `[Presence] ${activity.details}${activity.state ? ` — ${activity.state}` : ""}`
      );
    } while (syncQueued);
  } catch (err) {
    console.warn(`[RPC] Activity update failed: ${err.message}`);
  } finally {
    syncRunning = false;
  }
}

function buildActivity(payload) {
  const domain = formatText(payload.domain || "", 128);
  const details = formatText(payload.siteName || domain || "Browsing", 128);
  const state = formatText(payload.title || "", 128);
  const rawTs = Number(payload.startTimestamp);
  const startTimestamp =
    Number.isFinite(rawTs) && rawTs > 0
      ? rawTs < 1e12
        ? Math.floor(rawTs * 1000)
        : Math.floor(rawTs)
      : Date.now();

  return {
    details,
    state,
    faviconUrl: typeof payload.faviconUrl === "string" ? payload.faviconUrl.trim() : "",
    largeImageText: formatText(payload.siteName || domain || "Brave Browser", 128),
    startTimestamp
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

async function handleClientIdHeader(req) {
  const headerId = normalizeClientId(req.headers["x-client-id"]);
  if (!headerId || headerId === activeClientId) return;
  console.log(`[Config] Switching Discord Client ID to ${headerId}`);
  activeClientId = headerId;
  await destroyRpc();
  connectRpc();
}

const server = http.createServer(async (req, res) => {
  const pathname = (req.url || "/").split("?")[0];

  if (req.method === "GET" && pathname === "/health") {
    await handleClientIdHeader(req);
    sendJson(res, 200, {
      ok: true,
      rpcConnected: rpcReady,
      hasClientId: Boolean(activeClientId),
      hasActivity: Boolean(currentActivity)
    });
    return;
  }

  if (req.method === "POST" && pathname === "/clear") {
    await handleClientIdHeader(req);
    await readJsonBody(req).catch(() => ({}));
    currentActivity = null;
    syncActivity();
    sendJson(res, 200, { ok: true, cleared: true, rpcConnected: rpcReady });
    return;
  }

  if (req.method === "POST" && pathname === "/presence") {
    await handleClientIdHeader(req);
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
      return;
    }

    if (body && body.clear === true) {
      currentActivity = null;
      syncActivity();
      sendJson(res, 200, { ok: true, cleared: true, rpcConnected: rpcReady });
      return;
    }

    if (!body || (!body.siteName && !body.domain)) {
      sendJson(res, 400, { ok: false, error: "Missing siteName or domain" });
      return;
    }

    currentActivity = buildActivity(body);
    syncActivity();
    sendJson(res, 200, { ok: true, rpcConnected: rpcReady });
    return;
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.on("error", (err) => {
  console.error(`[HTTP] Server error: ${err.message}`);
  process.exit(1);
});

server.listen(config.port, "127.0.0.1", () => {
  console.log(`[HTTP] Listening on http://127.0.0.1:${config.port}`);
  if (!activeClientId) {
    console.warn(
      "[Config] No valid Discord Client ID in config.json. Set it in config.json or extension Options."
    );
  } else {
    connectRpc();
  }
});

async function shutdown() {
  console.log("\n[App] Shutting down...");
  if (rpcReady && rpcClient && rpcClient.user && lastAppliedPayloadKey !== null) {
    await rpcClient.user.clearActivity(process.pid).catch(() => {});
  }
  await destroyRpc();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
