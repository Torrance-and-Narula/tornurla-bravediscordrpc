import { DEFAULT_SETTINGS, evaluateTab, getSettings } from "./shared.js";

const DEBOUNCE_MS = 1000;
const IDLE_ALARM_NAME = "idle-clear";

const DEFAULT_RUNTIME = {
  activeDomain: null,
  startTimestamp: null,
  lastSentSignature: null,
  isCleared: true,
  clearAt: null,
  companionOnline: null,
  rpcConnected: false,
  statusReason: "Starting",
  currentPreview: null
};

let debounceTimer = null;
let idleTimer = null;
let evalSequence = 0;

async function getRuntime() {
  const data = await chrome.storage.session.get(DEFAULT_RUNTIME);
  return { ...DEFAULT_RUNTIME, ...data };
}

async function setRuntime(patch) {
  await chrome.storage.session.set(patch);
}

function getHeaders(settings) {
  const headers = { "Content-Type": "application/json" };
  const clientId = typeof settings.clientId === "string" ? settings.clientId.trim() : "";
  if (/^\d{17,20}$/.test(clientId)) {
    headers["X-Client-Id"] = clientId;
  }
  return headers;
}

async function postToCompanion(endpoint, body, settings, keepalive = false) {
  const url = `http://127.0.0.1:${settings.port}${endpoint}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: getHeaders(settings),
      body: JSON.stringify(body),
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(3000)
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      rpcConnected: Boolean(data.rpcConnected),
      error: res.ok ? null : data.error || `HTTP ${res.status}`
    };
  } catch (err) {
    return {
      ok: false,
      rpcConnected: false,
      error: err.message || "Companion unreachable"
    };
  }
}

async function clearPresence(settings, reason, keepalive = false, resetTimer = false) {
  const runtime = await getRuntime();
  await cancelIdleClearTimer();

  const nextStartTimestamp = resetTimer ? null : runtime.startTimestamp;

  if (runtime.isCleared && runtime.lastSentSignature === null) {
    await setRuntime({
      startTimestamp: nextStartTimestamp,
      statusReason: reason,
      currentPreview: null
    });
    return;
  }

  const res = await postToCompanion("/clear", {}, settings, keepalive);
  await setRuntime({
    activeDomain: null,
    startTimestamp: res.ok ? nextStartTimestamp : runtime.startTimestamp,
    lastSentSignature: res.ok ? null : runtime.lastSentSignature,
    isCleared: true,
    clearAt: null,
    companionOnline: res.ok,
    rpcConnected: res.rpcConnected,
    statusReason: reason,
    currentPreview: null
  });
}

async function cancelIdleClearTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  await chrome.alarms.clear(IDLE_ALARM_NAME).catch(() => {});
  await setRuntime({ clearAt: null });
}

async function startIdleClearTimer(settings) {
  if (!settings.clearOnIdle) {
    await cancelIdleClearTimer();
    return;
  }

  const seconds = settings.idleTimeoutSeconds;
  if (seconds <= 0) {
    await clearPresence(settings, "Browser unfocused", false, true);
    return;
  }

  if (idleTimer) clearTimeout(idleTimer);
  const clearAt = Date.now() + seconds * 1000;
  await setRuntime({ clearAt });

  // Local timer covers short timeouts (<30s); alarm backs up longer timeouts if SW sleeps.
  idleTimer = setTimeout(async () => {
    idleTimer = null;
    const latestSettings = await getSettings();
    const lastWin = await chrome.windows.getLastFocused().catch(() => null);
    if (!lastWin || !lastWin.focused || (latestSettings.ignoreIncognito && lastWin.incognito)) {
      await clearPresence(latestSettings, "Idle timeout", false, true);
    }
  }, seconds * 1000);

  await chrome.alarms.create(IDLE_ALARM_NAME, { when: clearAt }).catch(() => {});
}

async function evaluateActiveTab(forceSend = false) {
  const seq = ++evalSequence;
  const settings = await getSettings();

  if (!settings.enabled) {
    await clearPresence(settings, "Paused", false, true);
    return;
  }

  const win = await chrome.windows.getLastFocused({ populate: false }).catch(() => null);
  if (seq !== evalSequence) return;

  if (!win || !win.focused) {
    if (!settings.clearOnIdle) return;
    const runtime = await getRuntime();
    if (!runtime.isCleared && !runtime.clearAt) {
      await startIdleClearTimer(settings);
    }
    return;
  }

  if (settings.ignoreIncognito && win.incognito) {
    await clearPresence(settings, "Private window ignored");
    return;
  }

  const tabs = await chrome.tabs.query({ active: true, windowId: win.id }).catch(() => []);
  if (seq !== evalSequence) return;

  const tab = tabs[0];
  const evaluation = evaluateTab(tab, settings);

  if (!evaluation.active) {
    await clearPresence(settings, evaluation.reason);
    return;
  }

  await cancelIdleClearTimer();
  const runtime = await getRuntime();

  const shouldResetTimer =
    !runtime.startTimestamp ||
    (settings.resetTimerOnDomainChange && (runtime.activeDomain !== evaluation.domain || runtime.isCleared));
  const startTimestamp = shouldResetTimer ? Date.now() : runtime.startTimestamp;

  const payload = {
    siteName: evaluation.siteName,
    domain: evaluation.domain,
    title: evaluation.title,
    faviconUrl: evaluation.faviconUrl,
    startTimestamp
  };

  const signature = JSON.stringify({
    siteName: payload.siteName,
    domain: payload.domain,
    title: payload.title,
    faviconUrl: payload.faviconUrl
  });

  if (!forceSend && !runtime.isCleared && runtime.lastSentSignature === signature) {
    await setRuntime({
      statusReason: "Active",
      currentPreview: payload
    });
    return;
  }

  const res = await postToCompanion("/presence", payload, settings);
  if (seq !== evalSequence) return;

  await setRuntime({
    activeDomain: evaluation.domain,
    startTimestamp,
    lastSentSignature: res.ok ? signature : null,
    isCleared: false,
    clearAt: null,
    companionOnline: res.ok,
    rpcConnected: res.rpcConnected,
    statusReason: res.ok ? "Active" : res.error || "Companion unreachable",
    currentPreview: payload
  });
}

function scheduleUpdate(delayMs = DEBOUNCE_MS, forceSend = false) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    evaluateActiveTab(forceSend);
  }, delayMs);
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) missing[key] = value;
  }
  if (Object.keys(missing).length > 0) {
    await chrome.storage.sync.set(missing);
  }
  evaluateActiveTab(true);
});

chrome.runtime.onStartup.addListener(() => {
  evaluateActiveTab(true);
});

chrome.tabs.onActivated.addListener(() => {
  scheduleUpdate(DEBOUNCE_MS);
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!tab || !tab.active) return;
  if (
    changeInfo.url !== undefined ||
    changeInfo.title !== undefined ||
    changeInfo.favIconUrl !== undefined ||
    changeInfo.status === "complete"
  ) {
    scheduleUpdate(DEBOUNCE_MS);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const [settings, runtime] = await Promise.all([getSettings(), getRuntime()]);
    if (settings.clearOnIdle && !runtime.isCleared) {
      await startIdleClearTimer(settings);
    }
    return;
  }

  await cancelIdleClearTimer();
  const win = await chrome.windows.get(windowId).catch(() => null);
  const settings = await getSettings();
  if (!win || (settings.ignoreIncognito && win.incognito)) {
    await clearPresence(settings, "Private window ignored");
    return;
  }
  scheduleUpdate(DEBOUNCE_MS);
});

chrome.windows.onRemoved.addListener(async () => {
  const windows = await chrome.windows.getAll().catch(() => []);
  if (windows.length === 0) {
    const settings = await getSettings();
    await clearPresence(settings, "Browser closed", true, true);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== IDLE_ALARM_NAME) return;
  const settings = await getSettings();
  if (!settings.clearOnIdle) {
    await setRuntime({ clearAt: null });
    return;
  }
  const runtime = await getRuntime();
  const lastWin = await chrome.windows.getLastFocused().catch(() => null);
  if (lastWin && lastWin.focused && !(settings.ignoreIncognito && lastWin.incognito)) {
    await setRuntime({ clearAt: null });
    return;
  }
  if (runtime.clearAt && Date.now() >= runtime.clearAt - 500) {
    await clearPresence(settings, "Idle timeout", false, true);
  }
});

chrome.storage.onChanged.addListener((_changes, areaName) => {
  if (areaName === "sync") {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    evaluateActiveTab(true);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "GET_STATUS") {
    Promise.all([getSettings(), getRuntime()]).then(([settings, runtime]) => {
      sendResponse({ settings, runtime });
    });
    return true;
  }

  if (message.type === "FORCE_SYNC") {
    evaluateActiveTab(true).then(async () => {
      sendResponse({ runtime: await getRuntime() });
    });
    return true;
  }

  return false;
});
