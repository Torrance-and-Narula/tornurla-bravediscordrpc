import { getSettings, isDomainMatch } from "./shared.js";

const enabledToggle = document.getElementById("enabledToggle");
const subtitleText = document.getElementById("subtitleText");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const previewBox = document.getElementById("previewBox");
const previewIcon = document.getElementById("previewIcon");
const previewSite = document.getElementById("previewSite");
const previewTitle = document.getElementById("previewTitle");
const previewTimer = document.getElementById("previewTimer");
const emptyBox = document.getElementById("emptyBox");
const blockBtn = document.getElementById("blockBtn");
const optionsBtn = document.getElementById("optionsBtn");

let timerInterval = null;
let activeDomainForBlock = null;

function formatElapsed(startMs) {
  const totalSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)} elapsed` : `${pad(mins)}:${pad(secs)} elapsed`;
}

async function checkCompanionHealth(settings) {
  try {
    const headers = {};
    if (settings.clientId && /^\d{17,20}$/.test(settings.clientId.trim())) {
      headers["X-Client-Id"] = settings.clientId.trim();
    }
    const res = await fetch(`http://127.0.0.1:${settings.port}/health`, {
      headers,
      signal: AbortSignal.timeout(1500)
    });
    if (!res.ok) return { online: false, rpcConnected: false, hasClientId: false };
    const data = await res.json();
    return {
      online: true,
      rpcConnected: Boolean(data.rpcConnected),
      hasClientId: Boolean(data.hasClientId)
    };
  } catch {
    return { online: false, rpcConnected: false, hasClientId: false };
  }
}

function renderStatus(health, runtime, settings) {
  enabledToggle.checked = settings.enabled;
  subtitleText.textContent = settings.enabled ? "Sharing active tab" : "Paused";

  statusDot.className = "dot";
  if (!health.online) {
    statusDot.classList.add("err");
    statusText.textContent = `Companion offline (port ${settings.port})`;
  } else if (!health.hasClientId) {
    statusDot.classList.add("warn");
    statusText.textContent = "Set Discord Client ID in config or Settings";
  } else if (!health.rpcConnected) {
    statusDot.classList.add("warn");
    statusText.textContent = "Companion ready — waiting for Discord";
  } else {
    statusDot.classList.add("ok");
    statusText.textContent = "Connected to Discord";
  }

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  const preview = runtime && !runtime.isCleared ? runtime.currentPreview : null;
  if (preview && settings.enabled) {
    previewBox.classList.remove("hidden");
    emptyBox.classList.add("hidden");

    previewSite.textContent = preview.siteName;
    previewTitle.textContent = preview.title || "";
    previewTitle.classList.toggle("hidden", !preview.title);

    previewIcon.onerror = () => {
      previewIcon.src = "icons/icon48.png";
    };
    previewIcon.src = preview.faviconUrl || "icons/icon48.png";

    const updateTimer = () => {
      previewTimer.textContent = formatElapsed(preview.startTimestamp);
    };
    updateTimer();
    timerInterval = setInterval(updateTimer, 1000);

    activeDomainForBlock = preview.domain;
    if (activeDomainForBlock && !isDomainMatch(activeDomainForBlock, settings.blocklist)) {
      blockBtn.textContent = `Block ${activeDomainForBlock}`;
      blockBtn.classList.remove("hidden");
    } else {
      blockBtn.classList.add("hidden");
    }
  } else {
    previewBox.classList.add("hidden");
    emptyBox.classList.remove("hidden");
    emptyBox.textContent = runtime?.statusReason
      ? `Hidden: ${runtime.statusReason}`
      : "No active site displayed.";
    blockBtn.classList.add("hidden");
    activeDomainForBlock = null;
  }
}

async function refresh() {
  const settings = await getSettings();
  const [health, statusResp] = await Promise.all([
    checkCompanionHealth(settings),
    chrome.runtime.sendMessage({ type: "GET_STATUS" }).catch(() => null)
  ]);

  let runtime = statusResp?.runtime || null;
  if (health.online && settings.enabled && (!runtime || runtime.companionOnline === false)) {
    const syncResp = await chrome.runtime.sendMessage({ type: "FORCE_SYNC" }).catch(() => null);
    if (syncResp?.runtime) runtime = syncResp.runtime;
  }
  renderStatus(health, runtime, settings);
}

enabledToggle.addEventListener("change", async () => {
  await chrome.storage.sync.set({ enabled: enabledToggle.checked });
  setTimeout(refresh, 150);
});

blockBtn.addEventListener("click", async () => {
  if (!activeDomainForBlock) return;
  const settings = await getSettings();
  const nextBlocklist = Array.from(new Set([...settings.blocklist, activeDomainForBlock]));
  await chrome.storage.sync.set({ blocklist: nextBlocklist });
  setTimeout(refresh, 150);
});

optionsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refresh();
