const MAX_REDIRECTS = 5;
const MAX_BYTES = 800_000;
const MAX_REQUEST_BYTES = 4_096;
const REQUEST_TIMEOUT_MS = 10_000;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const ALLOWED_ORIGINS = new Set(["https://sd-johnsmith.github.io"]);

class AppError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function json(data, status = 200, origin = null, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin), ...extraHeaders }
  });
}

function validateUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2_048) {
    throw new AppError("URL không hợp lệ hoặc vượt quá 2048 ký tự.", 400, "INVALID_URL");
  }

  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new AppError("URL không hợp lệ.", 400, "INVALID_URL");
  }

  if (!ALLOWED_PROTOCOLS.has(u.protocol)) {
    throw new AppError("Chỉ hỗ trợ HTTP và HTTPS.", 400, "INVALID_SCHEME");
  }
  if (u.username || u.password) {
    throw new AppError("Không chấp nhận URL chứa thông tin đăng nhập.", 400, "URL_CREDENTIALS");
  }

  // Only standard web ports are accepted. URL normalizes default ports to an empty string.
  if (u.port && !((u.protocol === "http:" && u.port === "80") ||
                  (u.protocol === "https:" && u.port === "443"))) {
    throw new AppError("Không hỗ trợ cổng kết nối tùy chỉnh.", 400, "UNSUPPORTED_PORT");
  }

  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const blockedSuffixes = [
    ".localhost", ".local", ".internal", ".test", ".invalid",
    ".example", ".onion", ".arpa", ".home", ".lan"
  ];

  if (!host || host === "localhost" || host === "metadata" ||
      host === "metadata.google.internal" || host === "169.254.169.254" ||
      blockedSuffixes.some(suffix => host.endsWith(suffix))) {
    throw new AppError("Địa chỉ máy chủ nội bộ hoặc tên miền đặc biệt không được phép.", 400, "BLOCKED_HOST");
  }

  // Reject literal IP addresses and numeric host forms; this is not DNS pinning.
  if ( host.includes(":") ||
       /^\d+(?:\.\d+){0,3}$/.test(host) ||
       /^0x[0-9a-f]+$/i.test(host) ||
       /^0[0-7]+$/.test(host)) {
    throw new AppError("Không chấp nhận địa chỉ IP hoặc host dạng số.", 400, "IP_LITERAL");
  }

  if (!host.includes(".") || host.length > 253 ||
      host.split(".").some(label => !label || label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new AppError("Tên miền không hợp lệ.", 400, "INVALID_HOST");
  }

  return u;
}

function timeoutSignal() {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

function timeoutError() {
  return new AppError("Máy chủ nguồn phản hồi quá thời gian cho phép.", 504, "UPSTREAM_TIMEOUT");
}

async function fetchWithTimeout(url, options) {
  try {
    return await fetch(url, { ...options, signal: timeoutSignal() });
  } catch (error) {
    if (error && error.name === "TimeoutError") throw timeoutError();
    throw new AppError("Không thể kết nối đến máy chủ nguồn.", 502, "UPSTREAM_CONNECTION");
  }
}

async function getRedirectTarget(startUrl) {
  let current = validateUrl(startUrl);
  let hops = 0;

  while (hops <= MAX_REDIRECTS) {
    const response = await fetchWithTimeout(current.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "LinkUnlocker/1.2",
        "Range": "bytes=0-0"
      }
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("Location");
      await response.body?.cancel();

      if (!location) {
        throw new AppError("Máy chủ chuyển hướng nhưng không cung cấp URL đích.", 502, "REDIRECT_WITHOUT_LOCATION");
      }

      let next;
      try {
        next = new URL(location, current).toString();
      } catch {
        throw new AppError("Máy chủ cung cấp URL chuyển hướng không hợp lệ.", 502, "INVALID_REDIRECT");
      }

      // Every redirect target is revalidated before the next fetch.
      current = validateUrl(next);
      hops++;
      continue;
    }

    await response.body?.cancel();

    if (response.status >= 400) {
      throw new AppError("Trang đích trả về HTTP " + response.status + ".", 502, "UPSTREAM_HTTP_ERROR");
    }

    return { finalUrl: current.toString(), hops };
  }

  throw new AppError("Liên kết chuyển hướng quá số bước cho phép.", 400, "REDIRECT_LIMIT");
}

async function readRequestBody(request) {
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength && Number(declaredLength) > MAX_REQUEST_BYTES) {
    throw new AppError("Dữ liệu yêu cầu quá lớn.", 413, "REQUEST_TOO_LARGE");
  }

  if (!request.body) {
    throw new AppError("JSON không hợp lệ.", 400, "INVALID_JSON");
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new AppError("Dữ liệu yêu cầu quá lớn.", 413, "REQUEST_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new AppError("JSON không hợp lệ.", 400, "INVALID_JSON");
  }
}

async function readPublicPage(url) {
  const target = validateUrl(url);
  const response = await fetchWithTimeout(target.toString(), {
    redirect: "manual",
    headers: {
      "User-Agent": "LinkUnlocker/1.2",
      "Accept": "text/html, text/plain;q=0.9"
    }
  });

  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    throw new AppError(
      "Nguồn chuyển hướng. Hãy dùng URL trang công khai cuối cùng; công cụ không tự vượt chuỗi bảo vệ.",
      400,
      "SOURCE_REDIRECT"
    );
  }

  if (!response.ok) {
    const status = response.status;
    await response.body?.cancel();
    throw new AppError("Không đọc được trang nguồn (HTTP " + status + ").", 502, "UPSTREAM_HTTP_ERROR");
  }

  const type = response.headers.get("Content-Type") || "";
  if (!/^text\/(?:html|plain)(?:\s*;|$)/i.test(type)) {
    await response.body?.cancel();
    throw new AppError("Nguồn không phải trang HTML hoặc văn bản công khai.", 415, "UNSUPPORTED_SOURCE_TYPE");
  }

  const length = Number(response.headers.get("Content-Length") || 0);
  if (length > MAX_BYTES) {
    await response.body?.cancel();
    throw new AppError("Trang nguồn vượt giới hạn dung lượng.", 413, "SOURCE_TOO_LARGE");
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new AppError("Không đọc được nội dung trang.", 502, "EMPTY_SOURCE");
  }

  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new AppError("Trang nguồn vượt giới hạn dung lượng.", 413, "SOURCE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error && error.name === "TimeoutError") throw timeoutError();
    throw new AppError("Đọc trang thất bại hoặc đã hết thời gian chờ.", 502, "SOURCE_READ_FAILED");
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code) => {
      const number = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      if (!Number.isFinite(number) || number < 0 || number > 0x10ffff || (number >= 0xd800 && number <= 0xdfff)) return " ";
      try { return String.fromCodePoint(number); } catch { return " "; }
    });
}

function extractPageTitle(html) {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) : "";
}

function findCreatorKeys(html) {
  const visibleText = decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/section|\/article|\/h[1-6]|\/tr|\/td|\/th)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  ).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();

  const label = "\\b(creator\\s+key|access\\s+code|passcode|password|voucher\\s+code|coupon\\s+code|mã(?:\\s+(?:truy\\s+cập|mở\\s+khóa|mở\\s+khoá|khóa|khoá))?|key|code)\\b";
  const token = "([A-Za-z0-9][A-Za-z0-9_-]{3,63})";
  const patterns = [
    { regex: new RegExp(label + "\\s*(?::|：|=|–|-)\\s*" + token, "gi") },
    { regex: new RegExp(label + "\\s+(?:is|là)\\s+" + token, "gi") },
    { regex: new RegExp(label + "\\s*\\n\\s*" + token, "gi") }
  ];

  const matches = [];
  const seen = new Set();
  for (const pattern of patterns) {
    for (const match of visibleText.matchAll(pattern.regex)) {
      const labelText = (match[1] || "").replace(/\s+/g, " ").trim();
      const code = (match[2] || "").trim();
      if (!code || seen.has(code.toLowerCase())) continue;
      const numericOnly = /^\d+$/.test(code);
      const isYear = numericOnly && /^(?:19|20)\d{2}$/.test(code);
      const specificLabel = /creator\s+key|access\s+code|passcode|password|voucher\s+code|coupon\s+code|mã/i.test(labelText);
      if (isYear || (numericOnly && code.length >= 5 && !specificLabel)) continue;
      seen.add(code.toLowerCase());
      const from = Math.max(0, match.index - 42);
      const to = Math.min(visibleText.length, match.index + match[0].length + 48);
      matches.push({
        value: code,
        label: labelText,
        context: visibleText.slice(from, to).replace(/\s+/g, " ").trim(),
        confidence: specificLabel ? "Cao" : "Trung bình",
        extractionMethod: "Nhãn công khai trong HTML tĩnh"
      });
      if (matches.length >= 10) return matches;
    }
  }
  return matches;
}

function extractFlowLinks(html, pageUrl) {
  const links = [];
  const seen = new Set();
  const anchorPattern = /<a\b([^>]*?)>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchorPattern)) {
    const attrs = match[1] || "";
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!hrefMatch) continue;
    const rawHref = decodeHtmlEntities(hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || "").trim();
    if (!rawHref || /^(?:javascript|data|mailto|tel):/i.test(rawHref)) continue;
    let target;
    try { target = new URL(rawHref, pageUrl); } catch { continue; }
    if (!ALLOWED_PROTOCOLS.has(target.protocol) || target.username || target.password) continue;
    target.hash = "";
    const href = target.toString();
    if (seen.has(href)) continue;
    seen.add(href);
    const label = decodeHtmlEntities((match[2] || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120);
    const platformRole = isLink4mCodeInputPage(href) ? "code_input" : (isLink4mHost(target.hostname) ? "link4m_platform" : null);
    links.push({
      href,
      label: label || "Liên kết không có nhãn",
      platformRole,
      role: platformRole === "code_input" ? "destination_code_input" : platformRole === "link4m_platform" ? "destination_platform_unknown" : "destination",
      roleLabel: platformRole === "code_input" ? "Đích có khả năng là trang nhập mã" : platformRole === "link4m_platform" ? "Đích thuộc Link4m, chưa rõ vai trò" : "Liên kết đích"
    });
    if (links.length >= 30) break;
  }
  return links;
}

function analyzePublicFlowPage(html, pageUrl) {
  const title = extractPageTitle(html);
  const visibleText = decodeHtmlEntities(
    html.replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/section|\/article|\/h[1-6])\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  ).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();

  const timers = [];
  const timerPattern = /(?:\b(\d{1,3})\s*(?:seconds?|secs?|giây|s)\b|\b(?:wait|waiting|đợi|chờ)\s*(?:for\s*)?(\d{1,3})\s*(?:seconds?|secs?|giây|s)\b)/gi;
  for (const match of visibleText.matchAll(timerPattern)) {
    const seconds = Number(match[1] || match[2]);
    if (seconds > 0 && seconds <= 3600 && !timers.includes(seconds)) timers.push(seconds);
    if (timers.length >= 8) break;
  }

  const signals = [];
  const checks = [
    ["captcha", /captcha|recaptcha|hcaptcha|verify you are human|xác minh bạn là người/i],
    ["ad_or_task", /mandatory ad|complete the task|visit a website|click any link|quảng cáo bắt buộc|hoàn thành nhiệm vụ|bấm vào link bất kỳ/i],
    ["login_or_access", /sign in|log in|login|password required|đăng nhập|mật khẩu|access denied/i],
    ["scroll_instruction", /scroll (?:up|down)|keep scrolling|cuộn (?:lên|xuống)|kéo (?:lên|xuống)/i]
  ];
  for (const [id, pattern] of checks) if (pattern.test(visibleText) || (id === "captcha" && /captcha|recaptcha|hcaptcha/i.test(html))) signals.push(id);

  const buttons = [];
  const buttonPattern = /<(?:button|input)\b([^>]*)>(?:([\s\S]*?)<\/button>)?/gi;
  for (const match of html.matchAll(buttonPattern)) {
    const attrs = match[1] || "";
    const value = (attrs.match(/\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []);
    const label = decodeHtmlEntities((match[2] || value[1] || value[2] || value[3] || attrs.match(/\baria-label\s*=\s*(?:"([^"]*)"|'([^']*)')/i)?.[1] || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (label && !buttons.includes(label)) buttons.push(label.slice(0, 100));
    if (buttons.length >= 20) break;
  }

  const keys = findCreatorKeys(html);
  const sourceUrl = new URL(pageUrl);
  const sourcePlatform = isLink4mHost(sourceUrl.hostname) ? {
      id: "link4m",
      name: "Link4m",
      role: isLink4mCodeInputPage(pageUrl, html, visibleText) ? "code_input" : "platform_page",
      roleLabel: isLink4mCodeInputPage(pageUrl, html, visibleText) ? "Trang có khả năng yêu cầu mã" : "Trang thuộc nền tảng Link4m",
      path: new URL(pageUrl).pathname,
      message: isLink4mCodeInputPage(pageUrl, html, visibleText)
        ? "Trang nguồn này có dấu hiệu công khai của trang nhập mã. Đây chỉ là phân loại heuristic, không xác nhận mã hợp lệ."
        : "Đã nhận diện tên miền thuộc nền tảng Link4m, nhưng chưa đủ bằng chứng để kết luận đây là trang nhập mã. Trang chủ, đăng nhập/đăng ký và trang thông tin không bị gắn nhãn nhập mã."
    } : null;
  const flowGuidance = [];
  if (signals.includes("captcha")) flowGuidance.push({
    signal: "captcha",
    instruction: "Nếu trang chính thức yêu cầu CAPTCHA/xác minh, hãy tự thực hiện trực tiếp trên trang đó. Công cụ không giải hoặc thay thế bước xác minh."
  });
  if (signals.includes("ad_or_task")) flowGuidance.push({
    signal: "ad_or_task",
    instruction: "Nếu trang yêu cầu quảng cáo hoặc nhiệm vụ, hãy đọc điều kiện và tự quyết định có tiếp tục trên trang chính thức hay không."
  });
  if (signals.includes("login_or_access")) flowGuidance.push({
    signal: "login_or_access",
    instruction: "Nếu cần đăng nhập, chỉ đăng nhập trên đúng tên miền chính thức mà bạn tin cậy; không gửi mật khẩu hoặc mã xác minh cho công cụ."
  });
  if (signals.includes("scroll_instruction")) flowGuidance.push({
    signal: "scroll_instruction",
    instruction: "Nếu trang hướng dẫn cuộn, bạn có thể tự cuộn trang rồi gửi URL/trang tiếp theo để phân tích."
  });
  return {
    pageTitle: title,
    pageUrl,
    sourcePage: {
      url: pageUrl,
      title,
      role: "source_page",
      roleLabel: "Trang nguồn",
      platform: sourcePlatform
    },
    platform: sourcePlatform,
    flowGuidance,
    links: extractFlowLinks(html, pageUrl),
    buttons,
    timers,
    signals,
    matches: keys,
    textPreview: visibleText.slice(0, 700)
  };
}

function isLink4mHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return /^(?:[a-z0-9-]+\.)*link4m\.[a-z]{2,}(?:\.[a-z]{2,})?$/.test(host);
}

// A Link4m hostname identifies the platform, not automatically the page's role.
// Code-input classification needs a likely /go/ route or explicit public form/text evidence.
function isLink4mCodeInputPage(pageUrl, html = "", visibleText = "") {
  let page;
  try { page = new URL(pageUrl); } catch { return false; }
  if (!isLink4mHost(page.hostname)) return false;

  const path = page.pathname.toLowerCase();
  if (/^\/(?:auth(?:\/|$)|payout-rates(?:\.html)?$|contact(?:\.html)?$|about(?:\.html)?$|privacy(?:\.html)?$|terms(?:\.html)?$|faq(?:\.html)?$|help(?:\.html)?$)/i.test(path)) {
    return false;
  }

  if (/^\/go\/(?:[^/]+)?$/i.test(path) && path !== "/go/") return true;

  const formFields = /<(?:input|textarea)\b[^>]*(?:name|id|placeholder|aria-label)\s*=\s*["'][^"']*(?:code|key|access|password|voucher|coupon|mã|ma)[^"']*["'][^>]*>/i.test(html);
  const codePrompt = /(?:enter|paste|submit)\s+(?:the\s+)?(?:access\s+)?(?:code|key)|(?:nhập|dán)\s+(?:mã|code|key)|mã\s+(?:truy cập|mở khóa)|access\s+code|unlock\s+(?:the\s+)?(?:page|content)/i.test(visibleText);
  return formFields || codePrompt;
}

function getPlatformGuidance(inputUrl, finalUrl, hops) {
  const input = new URL(inputUrl);
  if (!isLink4mHost(input.hostname)) return null;

  const final = new URL(finalUrl);
  const stillOnLink4m = isLink4mHost(final.hostname);
  const likelyCodeInput = stillOnLink4m && isLink4mCodeInputPage(finalUrl);
  return {
    id: "link4m",
    name: "Link4m",
    status: stillOnLink4m ? (likelyCodeInput ? "manual_required" : "platform_page") : "public_redirect_resolved",
    role: stillOnLink4m ? (likelyCodeInput ? "code_input" : "platform_page") : null,
    roleLabel: stillOnLink4m ? (likelyCodeInput ? "Trang có khả năng yêu cầu mã" : "Trang thuộc nền tảng Link4m") : null,
    message: stillOnLink4m
      ? (likelyCodeInput
        ? "Đã nhận diện trang Link4m có khả năng yêu cầu nhập mã. Công cụ chỉ phân loại theo đường dẫn công khai; không bỏ qua CAPTCHA, quảng cáo bắt buộc hoặc điều kiện truy cập."
        : "Đã nhận diện tên miền thuộc nền tảng Link4m, nhưng chưa đủ bằng chứng để kết luận đây là trang nhập mã.")
      : "Đã nhận diện Link4m và đọc được URL chuyển hướng công khai. Điều này chỉ xác nhận đích chuyển hướng, không xác nhận đã lấy được mã truy cập.",
    redirects: hops
  };
}

async function enforceRateLimit(request, env, pathname) {
  if (!env.LINK_UNLOCKER_LIMITER) {
    throw new AppError("Rate limiter chưa được cấu hình.", 503, "RATE_LIMIT_NOT_CONFIGURED");
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const result = await env.LINK_UNLOCKER_LIMITER.limit({
    key: clientIp + ":" + pathname
  });

  if (!result.success) {
    throw new AppError(
      "Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi khoảng một phút rồi thử lại.",
      429,
      "RATE_LIMITED"
    );
  }
}

export default {
  async fetch(request, env) {
    const startedAt = performance.now();
    const requestId = crypto.randomUUID();
    const origin = request.headers.get("Origin");
    const url = new URL(request.url);
    let response;

    try {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        throw new AppError("Nguồn yêu cầu không được phép.", 403, "ORIGIN_NOT_ALLOWED");
      }

      if (request.method === "OPTIONS") {
        response = new Response(null, { status: 204, headers: corsHeaders(origin) });
      } else if (request.method !== "POST") {
        throw new AppError("Chỉ hỗ trợ POST.", 405, "METHOD_NOT_ALLOWED");
      } else if (!["/api/resolve", "/api/key", "/api/analyze"].includes(url.pathname)) {
        throw new AppError("Không tìm thấy endpoint.", 404, "NOT_FOUND");
      } else if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
        throw new AppError("Yêu cầu phải dùng Content-Type application/json.", 415, "UNSUPPORTED_MEDIA_TYPE");
      } else {
        await enforceRateLimit(request, env, url.pathname);
        const body = await readRequestBody(request);

        if (!body || typeof body.url !== "string" || body.url.length > 2_048) {
          throw new AppError("Vui lòng cung cấp URL hợp lệ (tối đa 2048 ký tự).", 400, "INVALID_URL");
        }

        if (url.pathname === "/api/resolve") {
          const result = await getRedirectTarget(body.url);
          const platform = getPlatformGuidance(body.url, result.finalUrl, result.hops);
          response = json({ ok: true, ...result, platform, requestId }, 200, origin);
        } else if (url.pathname === "/api/key") {
          const html = await readPublicPage(body.url);
          const matches = findCreatorKeys(html);
          response = json({
            ok: true,
            keys: matches.map(match => match.value),
            matches,
            pageTitle: extractPageTitle(html),
            source: "public-page",
            requestId
          }, 200, origin);
        } else {
          const html = await readPublicPage(body.url);
          const analysis = analyzePublicFlowPage(html, body.url);
          response = json({
            ok: true,
            analysis,
            source: "public-static-html",
            limitation: "Chỉ phân tích HTML/văn bản công khai; không chạy JavaScript, không hoàn thành bộ đếm, CAPTCHA, quảng cáo hoặc điều kiện truy cập.",
            requestId
          }, 200, origin);
        }
      }
    } catch (error) {
      const appError = error instanceof AppError
        ? error
        : new AppError("Máy chủ gặp lỗi khi xử lý yêu cầu.", 500, "INTERNAL_ERROR");

      if (appError.status >= 500) {
        console.error(JSON.stringify({
          event: "link_unlocker_error",
          requestId,
          path: url.pathname,
          code: appError.code
        }));
      }

      response = json({
        ok: false,
        error: appError.message,
        code: appError.code,
        requestId
      }, appError.status, origin);
    }

    console.log(JSON.stringify({
      event: "link_unlocker_request",
      requestId,
      method: request.method,
      path: url.pathname,
      status: response.status,
      durationMs: Math.round(performance.now() - startedAt)
    }));

    return response;
  }
};