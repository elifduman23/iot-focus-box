// @ts-check
"use strict";

const BLYNK_TOKEN = "YjI2s71px-5-2649vyRFrBa-h2lGabDY";

const BLYNK_API_BASE = "https://blynk.cloud/external/api";
const POLL_INTERVAL_MS = 1000;
const COUNTDOWN_TICK_MS = 1000;
const NETWORK_LATENCY_OFFSET_SECONDS = 1;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const INACTIVE_COUNTDOWN_TEXT = "--:--";
const REQUEST_TIMEOUT_MS = 8000;
const TOAST_DURATION_MS = 3200;

/** @type {Readonly<Record<string, string>>} */
const TURKISH_CHAR_MAP = Object.freeze({
  Ç: "c",
  ç: "c",
  Ğ: "g",
  ğ: "g",
  İ: "i",
  I: "i",
  ı: "i",
  Ö: "o",
  ö: "o",
  Ş: "s",
  ş: "s",
  Ü: "u",
  ü: "u",
});

/**
 * @typedef {"idle" | "focus" | "danger" | "celebrate"} StatusTheme
 * @typedef {"success" | "error" | "info"} ToastVariant
 *
 * @typedef {Object} StatusAppearance
 * @property {StatusTheme} theme
 * @property {string} pillLabel
 *
 * @typedef {Object} HardwareData
 * @property {number | null} targetMinutes
 * @property {string} liveMessage
 * @property {number | null} successCount
 * @property {number | null} failedCount
 *
 * @typedef {Object} DurationValidationResult
 * @property {boolean} valid
 * @property {number | null} value
 * @property {string | null} error
 *
 * @typedef {Object} DashboardElements
 * @property {HTMLElement} connectionBadge
 * @property {HTMLElement} connectionText
 * @property {HTMLElement} lastSync
 * @property {HTMLElement} liveStatusCard
 * @property {HTMLElement} liveStatusPill
 * @property {HTMLElement} liveStatusMessage
 * @property {HTMLElement} countdownBox
 * @property {HTMLElement} countdownDisplay
 * @property {HTMLElement} currentDurationValue
 * @property {HTMLElement} presetGroup
 * @property {HTMLButtonElement[]} presetButtons
 * @property {HTMLFormElement} durationForm
 * @property {HTMLInputElement} customDurationInput
 * @property {HTMLButtonElement} sendDurationBtn
 * @property {HTMLElement} durationFeedback
 * @property {HTMLElement} successCount
 * @property {HTMLElement} failedCount
 * @property {HTMLElement} toastRegion
 *
 * @typedef {Object} AppState
 * @property {boolean} isSyncInFlight
 * @property {boolean} isUpdatingDuration
 * @property {number} syncSequence
 * @property {number | null} pollTimerId
 * @property {number | null} toastTimerId
 * @property {number | null} currentTargetMinutes
 * @property {boolean} isFocusSessionActive
 * @property {number | null} remainingSeconds
 * @property {number | null} countdownTimerId
 * @property {number | null} lastSuccessCount
 * @property {number | null} lastFailedCount
 */

/** @type {AppState} */
const appState = {
  isSyncInFlight: false,
  isUpdatingDuration: false,
  syncSequence: 0,
  pollTimerId: null,
  toastTimerId: null,
  currentTargetMinutes: null,
  isFocusSessionActive: false,
  remainingSeconds: null,
  countdownTimerId: null,
  lastSuccessCount: null,
  lastFailedCount: null,
};

/**
 * Structured error for Blynk Cloud REST API failures.
 */
class BlynkApiError extends Error {
  /**
   * @param {string} message
   * @param {string} endpoint
   * @param {number | null} [statusCode=null]
   */
  constructor(message, endpoint, statusCode = null) {
    super(message);
    this.name = "BlynkApiError";
    /** @type {string} */
    this.endpoint = endpoint;
    /** @type {number | null} */
    this.statusCode = statusCode;
  }
}

/* ============================================================================
   Pure Helpers: URL Builders, Parsing, Validation & Status Theme Resolution
   ============================================================================ */

/**
 * Builds the Blynk Cloud hardware connectivity endpoint URL.
 * @returns {string}
 */
function buildConnectionUrl() {
  return `${BLYNK_API_BASE}/isHardwareConnected?token=${encodeURIComponent(BLYNK_TOKEN)}`;
}

/**
 * Builds the Blynk Cloud multi-pin GET endpoint URL for V0, V1, V2, and V3.
 * @returns {string}
 */
function buildDatastreamsUrl() {
  return `${BLYNK_API_BASE}/get?token=${encodeURIComponent(BLYNK_TOKEN)}&v0&v1&v2&v3`;
}

/**
 * Builds the Blynk Cloud update endpoint URL for target duration pin V0.
 * @param {number} minutes
 * @returns {string}
 */
function buildUpdateDurationUrl(minutes) {
  return `${BLYNK_API_BASE}/update?token=${encodeURIComponent(BLYNK_TOKEN)}&v0=${encodeURIComponent(String(minutes))}`;
}

/**
 * Normalizes Turkish characters and case to ASCII lowercase for keyword checks.
 * @param {string} rawText
 * @returns {string}
 */
function normalizeTurkishText(rawText) {
  return rawText
    .replace(/[ÇçĞğİIıÖöŞşÜü]/g, (char) => TURKISH_CHAR_MAP[char] ?? char)
    .toLowerCase()
    .replace(/\u0307/g, "");
}

/**
 * Resolves the visual theme and pill label for the V1 live status card.
 * Priority: danger ("IHLAL" / "Basarisiz") > celebrate ("Tebrikler") > focus ("Odaklaniyor") > idle.
 * @param {string} message
 * @returns {StatusAppearance}
 */
function resolveStatusTheme(message) {
  const normalized = normalizeTurkishText(message);

  if (normalized.includes("ihlal") || normalized.includes("basarisiz")) {
    return { theme: "danger", pillLabel: "İhlal / Uyarı" };
  }

  if (normalized.includes("tebrikler")) {
    return { theme: "celebrate", pillLabel: "Tebrikler!" };
  }

  if (normalized.includes("odaklaniyor")) {
    return { theme: "focus", pillLabel: "Odaklanma Aktif" };
  }

  return { theme: "idle", pillLabel: "Beklemede" };
}

/**
 * Formats remaining seconds into "MM:SS" (< 60 min) or "HH:MM:SS" (>= 60 min).
 * Clamps negative or non-finite inputs to 0.
 * @param {number} totalSeconds
 * @returns {string}
 */
function formatCountdown(totalSeconds) {
  const clamped = Number.isFinite(totalSeconds)
    ? Math.max(0, Math.trunc(totalSeconds))
    : 0;

  if (clamped >= SECONDS_PER_HOUR) {
    const hours = Math.floor(clamped / SECONDS_PER_HOUR);
    const minutes = Math.floor((clamped % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    const seconds = clamped % SECONDS_PER_MINUTE;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  const minutes = Math.floor(clamped / SECONDS_PER_MINUTE);
  const seconds = clamped % SECONDS_PER_MINUTE;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Parses a Blynk pin value into a non-negative integer, or null if absent/invalid.
 * @param {unknown} rawValue
 * @returns {number | null}
 */
function parseNonNegativeInteger(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === "") {
    return null;
  }

  const parsed = typeof rawValue === "number" ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return Math.trunc(parsed);
}

/**
 * Parses a Blynk pin value into a positive integer (>= 1), or null if absent/invalid.
 * @param {unknown} rawValue
 * @returns {number | null}
 */
function parsePositiveInteger(rawValue) {
  const parsed = parseNonNegativeInteger(rawValue);
  if (parsed === null || parsed < 1) {
    return null;
  }
  return parsed;
}

/**
 * Validates user-supplied duration minutes (positive integer >= 1, no upper limit).
 * @param {string | number} rawInput
 * @returns {DurationValidationResult}
 */
function validateDurationInput(rawInput) {
  const trimmed = String(rawInput).trim();

  if (trimmed.length === 0) {
    return {
      valid: false,
      value: null,
      error: "Lütfen en az 1 dakika olacak şekilde bir süre girin.",
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      value: null,
      error: "Süre yalnızca pozitif tam sayı (dakika) olmalıdır.",
    };
  }

  const minutes = Number(trimmed);
  if (!Number.isSafeInteger(minutes) || minutes < 1) {
    return {
      valid: false,
      value: null,
      error: "Hedef süre 1 dakika veya daha büyük bir tam sayı olmalıdır.",
    };
  }

  return { valid: true, value: minutes, error: null };
}

/**
 * Extracts a pin value from a Blynk JSON payload regardless of key casing (v0 / V0).
 * @param {Record<string, unknown>} payload
 * @param {"v0" | "v1" | "v2" | "v3"} pinKey
 * @returns {unknown}
 */
function readPinValue(payload, pinKey) {
  if (Object.prototype.hasOwnProperty.call(payload, pinKey)) {
    return payload[pinKey];
  }
  const upperKey = pinKey.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(payload, upperKey)) {
    return payload[upperKey];
  }
  return undefined;
}

/* ============================================================================
   Blynk Cloud HTTP REST API Client
   ============================================================================ */

/**
 * Executes a GET request with AbortController timeout and cache bypass.
 * @param {string} url
 * @param {string} endpointName
 * @param {number} [timeoutMs=REQUEST_TIMEOUT_MS]
 * @returns {Promise<Response>}
 * @throws {BlynkApiError}
 */
async function fetchWithTimeout(url, endpointName, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const bodyText = (await response.text()).trim();
        if (bodyText) {
          detail = `${detail}: ${bodyText}`;
        }
      } catch {
        // Ignore secondary body read failures on error responses.
      }
      throw new BlynkApiError(
        `Blynk API hatası (${endpointName}): ${detail}`,
        endpointName,
        response.status
      );
    }

    return response;
  } catch (error) {
    if (error instanceof BlynkApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new BlynkApiError(
        `Blynk API zaman aşımı (${endpointName})`,
        endpointName,
        null
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new BlynkApiError(
      `Ağ hatası (${endpointName}): ${reason}`,
      endpointName,
      null
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Fetches ESP32 live connectivity state from Blynk Cloud.
 * @returns {Promise<boolean>}
 * @throws {BlynkApiError}
 */
async function fetchHardwareConnectionStatus() {
  const response = await fetchWithTimeout(buildConnectionUrl(), "isHardwareConnected");
  const body = (await response.text()).trim().toLowerCase();

  if (body === "true") {
    return true;
  }
  if (body === "false") {
    return false;
  }

  throw new BlynkApiError(
    `Beklenmeyen bağlantı yanıtı: "${body}"`,
    "isHardwareConnected",
    response.status
  );
}

/**
 * Fetches virtual pins V0, V1, V2, and V3 from Blynk Cloud.
 * @returns {Promise<HardwareData>}
 * @throws {BlynkApiError}
 */
async function fetchDatastreams() {
  const response = await fetchWithTimeout(buildDatastreamsUrl(), "get");

  /** @type {unknown} */
  let rawPayload;
  try {
    rawPayload = await response.json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BlynkApiError(
      `Geçersiz JSON yanıtı (get): ${reason}`,
      "get",
      response.status
    );
  }

  if (typeof rawPayload !== "object" || rawPayload === null || Array.isArray(rawPayload)) {
    throw new BlynkApiError(
      "Blynk veri yanıtı beklenen nesne biçiminde değil.",
      "get",
      response.status
    );
  }

  const payload = /** @type {Record<string, unknown>} */ (rawPayload);
  const rawV1 = readPinValue(payload, "v1");
  const liveMessage =
    rawV1 === null || rawV1 === undefined ? "" : String(rawV1).trim();

  return {
    targetMinutes: parsePositiveInteger(readPinValue(payload, "v0")),
    liveMessage: liveMessage.length > 0 ? liveMessage : "Durum bilgisi yok",
    successCount: parseNonNegativeInteger(readPinValue(payload, "v2")),
    failedCount: parseNonNegativeInteger(readPinValue(payload, "v3")),
  };
}

/**
 * Sends a new target duration (minutes) to Blynk Cloud virtual pin V0.
 * @param {number} minutes
 * @returns {Promise<void>}
 * @throws {BlynkApiError}
 */
async function sendTargetDuration(minutes) {
  const validation = validateDurationInput(minutes);
  if (!validation.valid || validation.value === null) {
    throw new BlynkApiError(
      validation.error ?? "Geçersiz hedef süre değeri.",
      "update",
      null
    );
  }

  await fetchWithTimeout(buildUpdateDurationUrl(validation.value), "update");
}

/* ============================================================================
   DOM Querying & UI Rendering Layer
   ============================================================================ */

/**
 * Queries a required DOM element by ID and validates its constructor type.
 * @template {HTMLElement} T
 * @param {string} elementId
 * @param {{ new (): T }} expectedConstructor
 * @returns {T}
 * @throws {Error}
 */
function requireElement(elementId, expectedConstructor) {
  const element = document.getElementById(elementId);
  if (!(element instanceof expectedConstructor)) {
    throw new Error(`Gerekli DOM öğesi bulunamadı veya türü geçersiz: #${elementId}`);
  }
  return element;
}

/**
 * Collects and validates all required dashboard DOM elements.
 * @returns {DashboardElements}
 * @throws {Error}
 */
function getDashboardElements() {
  const presetGroup = requireElement("preset-group", HTMLElement);
  const presetButtons = Array.from(presetGroup.querySelectorAll(".preset-btn")).filter(
    (node) => node instanceof HTMLButtonElement
  );

  return {
    connectionBadge: requireElement("connection-badge", HTMLElement),
    connectionText: requireElement("connection-text", HTMLElement),
    lastSync: requireElement("last-sync", HTMLElement),
    liveStatusCard: requireElement("live-status-card", HTMLElement),
    liveStatusPill: requireElement("live-status-pill", HTMLElement),
    liveStatusMessage: requireElement("live-status-message", HTMLElement),
    countdownBox: requireElement("countdown-box", HTMLElement),
    countdownDisplay: requireElement("countdown-display", HTMLElement),
    currentDurationValue: requireElement("current-duration-value", HTMLElement),
    presetGroup,
    presetButtons,
    durationForm: requireElement("duration-form", HTMLFormElement),
    customDurationInput: requireElement("custom-duration-input", HTMLInputElement),
    sendDurationBtn: requireElement("send-duration-btn", HTMLButtonElement),
    durationFeedback: requireElement("duration-feedback", HTMLElement),
    successCount: requireElement("success-count", HTMLElement),
    failedCount: requireElement("failed-count", HTMLElement),
    toastRegion: requireElement("toast-region", HTMLElement),
  };
}

/**
 * Renders the Online / Offline badge in the header.
 * @param {DashboardElements} elements
 * @param {boolean} isOnline
 */
function renderConnectionStatus(elements, isOnline) {
  elements.connectionBadge.classList.remove(
    "status-badge--loading",
    "status-badge--online",
    "status-badge--offline"
  );
  elements.connectionBadge.classList.add(
    isOnline ? "status-badge--online" : "status-badge--offline"
  );
  elements.connectionText.textContent = isOnline ? "Online" : "Offline";
}

/**
 * Renders the V1 live status message and transitions card theme classes.
 * @param {DashboardElements} elements
 * @param {string} message
 * @returns {StatusTheme}
 */
function renderLiveStatus(elements, message) {
  const { theme, pillLabel } = resolveStatusTheme(message);

  elements.liveStatusCard.classList.remove(
    "live-status-card--idle",
    "live-status-card--focus",
    "live-status-card--danger",
    "live-status-card--celebrate"
  );
  elements.liveStatusCard.classList.add(`live-status-card--${theme}`);
  elements.liveStatusPill.textContent = pillLabel;
  elements.liveStatusMessage.textContent = message;

  return theme;
}

/**
 * Renders the countdown display and toggles active/inactive visual styling.
 * @param {DashboardElements} elements
 * @param {number | null} remainingSeconds
 * @param {boolean} isActive
 */
function renderCountdown(elements, remainingSeconds, isActive) {
  elements.countdownBox.classList.toggle("countdown-box--active", isActive);
  elements.countdownBox.classList.toggle("countdown-box--inactive", !isActive);

  if (isActive && remainingSeconds !== null) {
    const safeSeconds = Math.max(0, Math.trunc(remainingSeconds));
    elements.countdownDisplay.textContent = formatCountdown(safeSeconds);
    elements.countdownDisplay.setAttribute("datetime", `PT${safeSeconds}S`);
  } else {
    elements.countdownDisplay.textContent = INACTIVE_COUNTDOWN_TEXT;
    elements.countdownDisplay.removeAttribute("datetime");
  }
}

/**
 * Clears the active 1-second countdown interval if running.
 */
function clearCountdownInterval() {
  if (appState.countdownTimerId !== null) {
    clearInterval(appState.countdownTimerId);
    appState.countdownTimerId = null;
  }
}

/**
 * Immediately halts the active countdown timer and resets UI to inactive state.
 * @param {DashboardElements} elements
 */
function stopCountdown(elements) {
  clearCountdownInterval();
  appState.isFocusSessionActive = false;
  appState.remainingSeconds = null;
  renderCountdown(elements, null, false);
}

/**
 * Starts a fresh 1-second countdown timer from the given target duration (minutes),
 * subtracting NETWORK_LATENCY_OFFSET_SECONDS to compensate for polling/network delay
 * (clamped to at least 1 second initially). Never decrements below 0.
 * @param {DashboardElements} elements
 * @param {number} durationMinutes
 */
function startCountdown(elements, durationMinutes) {
  const rawSeconds = Number(durationMinutes) * SECONDS_PER_MINUTE;
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    stopCountdown(elements);
    return;
  }

  const initialSeconds = Math.max(
    1,
    Math.trunc(rawSeconds) - NETWORK_LATENCY_OFFSET_SECONDS
  );

  clearCountdownInterval();
  appState.isFocusSessionActive = true;
  appState.remainingSeconds = initialSeconds;
  renderCountdown(elements, appState.remainingSeconds, true);

  appState.countdownTimerId = window.setInterval(() => {
    const current = appState.remainingSeconds ?? 0;
    const nextSeconds = Math.max(0, current - 1);
    appState.remainingSeconds = nextSeconds;
    renderCountdown(elements, nextSeconds, true);

    if (nextSeconds <= 0) {
      clearCountdownInterval();
    }
  }, COUNTDOWN_TICK_MS);
}

/**
 * Coordinates countdown start/stop/restart transitions with V1 status, V0 minutes,
 * and V2/V3 session counters.
 * - Starts on transition into "focus".
 * - Restarts from current V0 when already in "focus" if V2 or V3 increased since the previous poll.
 * - Immediately stops and displays "--:--" on any non-focus status ("Hazir", "IHLAL", "Basarisiz", "Tebrikler").
 * @param {DashboardElements} elements
 * @param {StatusTheme} statusTheme
 * @param {number | null} targetMinutes
 * @param {number | null} [successCount=null]
 * @param {number | null} [failedCount=null]
 */
function syncCountdownWithStatus(
  elements,
  statusTheme,
  targetMinutes,
  successCount = null,
  failedCount = null
) {
  const hasSessionCounterIncreased =
    (appState.lastSuccessCount !== null &&
      successCount !== null &&
      successCount > appState.lastSuccessCount) ||
    (appState.lastFailedCount !== null &&
      failedCount !== null &&
      failedCount > appState.lastFailedCount);

  if (successCount !== null) {
    appState.lastSuccessCount = successCount;
  }
  if (failedCount !== null) {
    appState.lastFailedCount = failedCount;
  }

  if (statusTheme === "focus") {
    if (!appState.isFocusSessionActive || hasSessionCounterIncreased) {
      const resolvedMinutes = targetMinutes ?? appState.currentTargetMinutes;
      if (resolvedMinutes !== null && resolvedMinutes >= 1) {
        startCountdown(elements, resolvedMinutes);
      } else {
        stopCountdown(elements);
      }
    }
    return;
  }

  stopCountdown(elements);
}

/**
 * Renders the V0 target duration value and updates active preset button state.
 * @param {DashboardElements} elements
 * @param {number | null} targetMinutes
 */
function renderTargetDuration(elements, targetMinutes) {
  appState.currentTargetMinutes = targetMinutes;
  elements.currentDurationValue.textContent =
    targetMinutes === null ? "--" : String(targetMinutes);

  for (const button of elements.presetButtons) {
    const btnMinutes = Number(button.dataset.minutes);
    const isActive = targetMinutes !== null && btnMinutes === targetMinutes;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  }
}

/**
 * Renders V2 (successful) and V3 (failed) session counter values.
 * @param {DashboardElements} elements
 * @param {number | null} successCount
 * @param {number | null} failedCount
 */
function renderSessionStats(elements, successCount, failedCount) {
  elements.successCount.textContent =
    successCount === null ? "--" : String(successCount);
  elements.failedCount.textContent =
    failedCount === null ? "--" : String(failedCount);
}

/**
 * Updates the last successful synchronization timestamp in HH:MM:SS format.
 * @param {DashboardElements} elements
 * @param {Date} timestamp
 */
function renderLastSyncTime(elements, timestamp) {
  const formatted = timestamp.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  elements.lastSync.textContent = `Son güncelleme: ${formatted}`;
}

/**
 * Enables or disables duration control inputs while an update is in flight.
 * @param {DashboardElements} elements
 * @param {boolean} disabled
 */
function setDurationControlsDisabled(elements, disabled) {
  for (const button of elements.presetButtons) {
    button.disabled = disabled;
  }
  elements.customDurationInput.disabled = disabled;
  elements.sendDurationBtn.disabled = disabled;
  elements.sendDurationBtn.textContent = disabled
    ? "Gönderiliyor..."
    : "Süreyi Cihaza Gönder";
}

/**
 * Displays or clears inline validation feedback beneath the custom duration form.
 * @param {DashboardElements} elements
 * @param {string} message
 * @param {boolean} [isError=false]
 */
function setFormFeedback(elements, message, isError = false) {
  elements.durationFeedback.textContent = message;
  elements.durationFeedback.classList.toggle("form-feedback--error", isError);
}

/**
 * Displays a transient toast notification in the viewport corner.
 * @param {DashboardElements} elements
 * @param {string} message
 * @param {ToastVariant} [variant="info"]
 */
function showToast(elements, message, variant = "info") {
  if (appState.toastTimerId !== null) {
    clearTimeout(appState.toastTimerId);
    appState.toastTimerId = null;
  }

  elements.toastRegion.replaceChildren();

  const toast = document.createElement("div");
  toast.className = `toast toast--${variant}`;
  toast.textContent = message;
  elements.toastRegion.appendChild(toast);

  // Trigger CSS enter transition on the next animation frame.
  requestAnimationFrame(() => {
    toast.classList.add("is-visible");
  });

  appState.toastTimerId = window.setTimeout(() => {
    toast.classList.remove("is-visible");
    window.setTimeout(() => {
      if (toast.parentElement === elements.toastRegion) {
        toast.remove();
      }
    }, 240);
    appState.toastTimerId = null;
  }, TOAST_DURATION_MS);
}

/* ============================================================================
   Synchronization & Event Orchestration
   ============================================================================ */

/**
 * Fetches connectivity state and V0–V3 datastreams in parallel and updates UI.
 * Discards stale responses if a newer sync or duration update occurred.
 * @param {DashboardElements} elements
 * @param {boolean} [force=false]
 * @returns {Promise<void>}
 */
async function syncDashboard(elements, force = false) {
  if (appState.isSyncInFlight && !force) {
    return;
  }

  const requestSequence = ++appState.syncSequence;
  appState.isSyncInFlight = true;

  try {
    const [connectionResult, dataResult] = await Promise.allSettled([
      fetchHardwareConnectionStatus(),
      fetchDatastreams(),
    ]);

    // Drop stale response if a newer sync started after this one.
    if (requestSequence !== appState.syncSequence) {
      return;
    }

    if (connectionResult.status === "fulfilled") {
      renderConnectionStatus(elements, connectionResult.value);
    } else {
      renderConnectionStatus(elements, false);
      console.warn("[Blynk Sync] Bağlantı durumu okunamadı:", connectionResult.reason);
    }

    if (dataResult.status === "fulfilled") {
      const data = dataResult.value;
      renderTargetDuration(elements, data.targetMinutes);
      const activeTheme = renderLiveStatus(elements, data.liveMessage);
      syncCountdownWithStatus(
        elements,
        activeTheme,
        data.targetMinutes,
        data.successCount,
        data.failedCount
      );
      renderSessionStats(elements, data.successCount, data.failedCount);
      renderLastSyncTime(elements, new Date());
    } else {
      console.warn("[Blynk Sync] Sensör/pin verileri okunamadı:", dataResult.reason);
    }
  } finally {
    if (requestSequence === appState.syncSequence) {
      appState.isSyncInFlight = false;
    }
  }
}

/**
 * Sends a target duration to V0, notifies the user, and triggers immediate sync.
 * @param {DashboardElements} elements
 * @param {number} minutes
 * @param {boolean} [clearCustomInput=false]
 * @returns {Promise<void>}
 */
async function handleDurationUpdate(elements, minutes, clearCustomInput = false) {
  if (appState.isUpdatingDuration) {
    return;
  }

  const validation = validateDurationInput(minutes);
  if (!validation.valid || validation.value === null) {
    setFormFeedback(elements, validation.error ?? "Geçersiz süre değeri.", true);
    return;
  }

  appState.isUpdatingDuration = true;
  setFormFeedback(elements, "");
  setDurationControlsDisabled(elements, true);

  try {
    await sendTargetDuration(validation.value);
    // Invalidate any older in-flight polling request before refreshing immediately.
    appState.syncSequence += 1;
    appState.isSyncInFlight = false;

    if (clearCustomInput) {
      elements.customDurationInput.value = "";
    }

    showToast(elements, "Süre cihaza iletildi!", "success");
    await syncDashboard(elements, true);
  } catch (error) {
    console.error("[Blynk Update] Hedef süre gönderilemedi:", error);
    showToast(
      elements,
      "Süre gönderilemedi. İnternet veya Blynk bağlantısını kontrol edin.",
      "error"
    );
  } finally {
    appState.isUpdatingDuration = false;
    setDurationControlsDisabled(elements, false);
  }
}

/**
 * Registers UI event listeners for quick presets, custom form submission, and cleanup.
 * @param {DashboardElements} elements
 */
function bindEventListeners(elements) {
  elements.presetGroup.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const presetBtn = target.closest(".preset-btn");
    if (!(presetBtn instanceof HTMLButtonElement)) {
      return;
    }

    const minutes = Number(presetBtn.dataset.minutes);
    void handleDurationUpdate(elements, minutes, false);
  });

  elements.durationForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const validation = validateDurationInput(elements.customDurationInput.value);

    if (!validation.valid || validation.value === null) {
      setFormFeedback(elements, validation.error ?? "Geçersiz süre değeri.", true);
      elements.customDurationInput.focus();
      return;
    }

    void handleDurationUpdate(elements, validation.value, true);
  });

  elements.customDurationInput.addEventListener("input", () => {
    if (elements.durationFeedback.textContent) {
      setFormFeedback(elements, "");
    }
  });

  window.addEventListener("beforeunload", () => {
    if (appState.pollTimerId !== null) {
      clearInterval(appState.pollTimerId);
      appState.pollTimerId = null;
    }
    clearCountdownInterval();
    if (appState.toastTimerId !== null) {
      clearTimeout(appState.toastTimerId);
      appState.toastTimerId = null;
    }
  });
}

/**
 * Initializes the dashboard on page load and starts 1-second automatic polling.
 */
function initDashboard() {
  try {
    const elements = getDashboardElements();
    bindEventListeners(elements);

    void syncDashboard(elements, true);
    appState.pollTimerId = window.setInterval(() => {
      void syncDashboard(elements, false);
    }, POLL_INTERVAL_MS);
  } catch (error) {
    console.error("[Dashboard Init] Başlatma hatası:", error);
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDashboard, { once: true });
  } else {
    initDashboard();
  }
}
