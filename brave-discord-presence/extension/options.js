import {
  DEFAULT_SETTINGS,
  formatCustomNamesText,
  getSettings,
  parseCustomNamesText,
  parseDomainListText,
  sanitizeIdleTimeout,
  sanitizePort
} from "./shared.js";

const els = {
  enabled: document.getElementById("enabled"),
  showTitle: document.getElementById("showTitle"),
  resetTimerOnDomainChange: document.getElementById("resetTimerOnDomainChange"),
  ignoreIncognito: document.getElementById("ignoreIncognito"),
  clearOnIdle: document.getElementById("clearOnIdle"),
  idleTimeoutField: document.getElementById("idleTimeoutField"),
  idleTimeoutSeconds: document.getElementById("idleTimeoutSeconds"),
  port: document.getElementById("port"),
  clientId: document.getElementById("clientId"),
  filterMode: document.getElementById("filterMode"),
  blocklist: document.getElementById("blocklist"),
  allowlist: document.getElementById("allowlist"),
  allowlistField: document.getElementById("allowlistField"),
  customNames: document.getElementById("customNames"),
  saveStatus: document.getElementById("saveStatus"),
  testBtn: document.getElementById("testBtn"),
  testResult: document.getElementById("testResult"),
  resetBtn: document.getElementById("resetBtn")
};

let saveDebounce = null;
let savedHideTimer = null;

function showSaved() {
  els.saveStatus.classList.remove("hidden");
  clearTimeout(savedHideTimer);
  savedHideTimer = setTimeout(() => els.saveStatus.classList.add("hidden"), 1500);
}

function updateAllowlistStyle() {
  const isAllowlist = els.filterMode.value === "allowlist";
  els.allowlistField.classList.toggle("muted-box", !isAllowlist);
}

function updateIdleTimeoutStyle() {
  const enabled = els.clearOnIdle.checked;
  els.idleTimeoutField.classList.toggle("muted-box", !enabled);
  els.idleTimeoutSeconds.disabled = !enabled;
}

function populateForm(settings) {
  els.enabled.checked = settings.enabled;
  els.showTitle.checked = settings.showTitle;
  els.resetTimerOnDomainChange.checked = settings.resetTimerOnDomainChange;
  els.ignoreIncognito.checked = settings.ignoreIncognito;
  els.clearOnIdle.checked = settings.clearOnIdle;
  els.idleTimeoutSeconds.value = settings.idleTimeoutSeconds;
  els.port.value = settings.port;
  els.clientId.value = settings.clientId || "";
  els.filterMode.value = settings.filterMode;
  els.blocklist.value = settings.blocklist.join("\n");
  els.allowlist.value = settings.allowlist.join("\n");
  els.customNames.value = formatCustomNamesText(settings.customNames);
  updateAllowlistStyle();
  updateIdleTimeoutStyle();
}

async function saveFromForm() {
  const next = {
    enabled: els.enabled.checked,
    showTitle: els.showTitle.checked,
    resetTimerOnDomainChange: els.resetTimerOnDomainChange.checked,
    ignoreIncognito: els.ignoreIncognito.checked,
    clearOnIdle: els.clearOnIdle.checked,
    idleTimeoutSeconds: sanitizeIdleTimeout(els.idleTimeoutSeconds.value),
    port: sanitizePort(els.port.value),
    clientId: els.clientId.value.trim(),
    filterMode: els.filterMode.value === "allowlist" ? "allowlist" : "blocklist",
    blocklist: parseDomainListText(els.blocklist.value),
    allowlist: parseDomainListText(els.allowlist.value),
    customNames: parseCustomNamesText(els.customNames.value)
  };

  await chrome.storage.sync.set(next);
  showSaved();
}

function scheduleSave(delayMs = 250) {
  clearTimeout(saveDebounce);
  saveDebounce = setTimeout(saveFromForm, delayMs);
}

for (const input of [
  els.enabled,
  els.showTitle,
  els.resetTimerOnDomainChange,
  els.ignoreIncognito,
  els.clearOnIdle,
  els.filterMode
]) {
  input.addEventListener("change", () => {
    updateAllowlistStyle();
    updateIdleTimeoutStyle();
    saveFromForm();
  });
}

for (const input of [
  els.idleTimeoutSeconds,
  els.port,
  els.clientId,
  els.blocklist,
  els.allowlist,
  els.customNames
]) {
  input.addEventListener("input", () => scheduleSave(300));
  input.addEventListener("blur", () => scheduleSave(0));
}

els.testBtn.addEventListener("click", async () => {
  await saveFromForm();
  const port = sanitizePort(els.port.value);
  const clientId = els.clientId.value.trim();
  const headers = {};
  if (/^\d{17,20}$/.test(clientId)) {
    headers["X-Client-Id"] = clientId;
  }

  els.testResult.textContent = "Checking...";
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      headers,
      signal: AbortSignal.timeout(2000)
    });
    const data = await res.json();
    if (!res.ok) {
      els.testResult.textContent = `Companion returned HTTP ${res.status}.`;
    } else if (!data.hasClientId) {
      els.testResult.textContent = "Companion reachable, but Discord Client ID is not set.";
    } else if (!data.rpcConnected) {
      els.testResult.textContent = "Companion reachable; waiting for Discord desktop app.";
    } else {
      els.testResult.textContent = "Success — companion and Discord RPC are connected.";
    }
  } catch {
    els.testResult.textContent = `Could not reach http://127.0.0.1:${port}. Is start.bat running?`;
  }
});

els.resetBtn.addEventListener("click", async () => {
  await chrome.storage.sync.set(DEFAULT_SETTINGS);
  populateForm(DEFAULT_SETTINGS);
  showSaved();
});

chrome.storage.onChanged.addListener((_changes, areaName) => {
  if (areaName === "sync" && document.visibilityState === "hidden") {
    getSettings().then(populateForm);
  }
});

getSettings().then(populateForm);
