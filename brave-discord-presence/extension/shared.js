export const DEFAULT_PORT = 45721;

export const DEFAULT_SETTINGS = {
  enabled: true,
  clientId: "",
  port: DEFAULT_PORT,
  showTitle: true,
  resetTimerOnDomainChange: false,
  ignoreIncognito: true,
  clearOnIdle: true,
  idleTimeoutSeconds: 30,
  filterMode: "blocklist",
  blocklist: [
    "mail.google.com",
    "outlook.live.com",
    "chase.com",
    "bankofamerica.com",
    "wellsfargo.com"
  ],
  allowlist: [],
  customNames: {
    "chess.com": "Chess.com",
    "rumble.com": "Rumble",
    "youtube.com": "YouTube",
    "github.com": "GitHub",
    "reddit.com": "Reddit",
    "twitch.tv": "Twitch"
  }
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    port: sanitizePort(stored.port),
    clearOnIdle: stored.clearOnIdle !== false,
    idleTimeoutSeconds: sanitizeIdleTimeout(stored.idleTimeoutSeconds),
    blocklist: Array.isArray(stored.blocklist) ? stored.blocklist : DEFAULT_SETTINGS.blocklist,
    allowlist: Array.isArray(stored.allowlist) ? stored.allowlist : DEFAULT_SETTINGS.allowlist,
    customNames:
      stored.customNames && typeof stored.customNames === "object"
        ? stored.customNames
        : DEFAULT_SETTINGS.customNames
  };
}

export function sanitizePort(value) {
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : DEFAULT_PORT;
}

export function sanitizeIdleTimeout(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 && num <= 3600 ? Math.round(num) : 30;
}

export function normalizeDomainRule(raw) {
  if (typeof raw !== "string") return "";
  let text = raw.trim().toLowerCase();
  if (!text || text.startsWith("#")) return "";
  text = text.replace(/^[a-z]+:\/\//i, "");
  text = text.split(/[/?#]/)[0];
  text = text.replace(/:\d+$/, "");
  text = text.replace(/^\*\./, "");
  text = text.replace(/^www\./, "");
  text = text.replace(/\.+$/, "");
  return text;
}

export function parseDomainListText(text) {
  const seen = new Set();
  for (const line of String(text || "").split(/\r?\n/)) {
    const domain = normalizeDomainRule(line);
    if (domain) seen.add(domain);
  }
  return Array.from(seen);
}

export function parseCustomNamesText(text) {
  const result = {};
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(\S+?)\s*(?:->|=|:\s)\s*(.+)$/);
    if (!match) continue;
    const domain = normalizeDomainRule(match[1]);
    const label = match[2].trim();
    if (domain && label) {
      result[domain] = label;
    }
  }
  return result;
}

export function formatCustomNamesText(map) {
  return Object.entries(map || {})
    .map(([domain, name]) => `${domain} = ${name}`)
    .join("\n");
}

export function isDomainMatch(domain, rules) {
  if (!domain || !Array.isArray(rules)) return false;
  return rules.some((rule) => {
    const cleanRule = normalizeDomainRule(rule);
    return cleanRule && (domain === cleanRule || domain.endsWith(`.${cleanRule}`));
  });
}

export function resolveCustomName(domain, customNames) {
  if (!domain || !customNames) return "";
  const parts = domain.split(".");
  for (let i = 0; i < parts.length; i++) {
    const candidate = parts.slice(i).join(".");
    if (typeof customNames[candidate] === "string" && customNames[candidate].trim()) {
      return customNames[candidate].trim();
    }
  }
  return "";
}

export function formatDefaultSiteName(domain) {
  if (!domain) return "Browsing";
  if (domain === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) {
    return domain;
  }
  return domain.charAt(0).toUpperCase() + domain.slice(1);
}

function isPublicHostname(hostname) {
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return false;
  return hostname.includes(".");
}

export function resolveFaviconUrl(domain, tabFavIconUrl) {
  if (isPublicHostname(domain)) {
    const googleUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
    if (googleUrl.length <= 256) return googleUrl;
  }
  if (
    typeof tabFavIconUrl === "string" &&
    /^https?:\/\/.+/i.test(tabFavIconUrl) &&
    tabFavIconUrl.length <= 256
  ) {
    return tabFavIconUrl;
  }
  return "";
}

export function evaluateTab(tab, settings) {
  if (!settings.enabled) {
    return { active: false, reason: "Paused" };
  }
  if (!tab) {
    return { active: false, reason: "No active tab" };
  }
  if (settings.ignoreIncognito && tab.incognito) {
    return { active: false, reason: "Private window ignored" };
  }

  const rawUrl = tab.url || tab.pendingUrl || "";
  if (!rawUrl) {
    return { active: false, reason: "New tab or empty page" };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { active: false, reason: "Unsupported page" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { active: false, reason: "Internal or local page" };
  }

  const domain = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (!domain) {
    return { active: false, reason: "Unsupported page" };
  }

  if (isDomainMatch(domain, settings.blocklist)) {
    return { active: false, domain, reason: "Blocked domain" };
  }

  if (settings.filterMode === "allowlist" && !isDomainMatch(domain, settings.allowlist)) {
    return { active: false, domain, reason: "Not in allowlist" };
  }

  const siteName = resolveCustomName(domain, settings.customNames) || formatDefaultSiteName(domain);
  const rawTitle = typeof tab.title === "string" ? tab.title.replace(/\s+/g, " ").trim() : "";
  const title = settings.showTitle && rawTitle !== rawUrl ? rawTitle : "";
  const faviconUrl = resolveFaviconUrl(domain, tab.favIconUrl);

  return {
    active: true,
    domain,
    siteName,
    title,
    faviconUrl
  };
}
