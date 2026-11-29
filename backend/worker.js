const MAX_REDIRECTS = 5;
const MAX_BYTES = 800_000;
const MAX_BODY_BYTES = 4_096;
const REQUEST_TIMEOUT_MS = 10_000;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const ALLOWED_ORIGINS = new Set([
  "https://sd-johnsmith.github.io"
]);

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}
function json(data, status=200, origin=null) {
  return new Response(JSON.stringify(data), {status, headers:corsHeaders(origin)});
}
function validateUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error("URL không hợp lệ."); }
  if (!ALLOWED_PROTOCOLS.has(u.protocol)) throw new Error("Chỉ hỗ trợ HTTP và HTTPS.");
  if (u.username || u.password) throw new Error("Không chấp nhận URL chứa thông tin đăng nhập.");

  // URL.hostname is normalized by the URL parser, including many unusual IPv4 forms.
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const blockedSuffixes = [
    ".localhost", ".local", ".internal", ".test", ".invalid",
    ".example", ".onion", ".arpa", ".home", ".lan"
  ];
  if (!host || host === "localhost" || host === "metadata" ||
      host === "metadata.google.internal" || host === "169.254.169.254" ||
      blockedSuffixes.some(suffix => host.endsWith(suffix))) {
    throw new Error("Địa chỉ máy chủ nội bộ hoặc tên miền đặc biệt không được phép.");
  }

  // Reject all literal IP addresses (public or private), IPv6, and numeric host forms.
  if (host.includes(":") || /^\d+(?:\.\d+){0,3}$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host) || /^0[0-7]+$/.test(host)) {
    throw new Error("Không chấp nhận địa chỉ IP hoặc host dạng số.");
  }
  if (!host.includes(".") || host.length > 253 ||
      host.split(".").some(label => !label || label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error("Tên miền không hợp lệ.");
  }
  return u;
}
function timeoutSignal() {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}
async function getRedirectTarget(startUrl) {
  let current = validateUrl(startUrl), hops = 0;
  while (hops <= MAX_REDIRECTS) {
    let response;
    try {
      response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: timeoutSignal(),
        headers: {"User-Agent":"LinkUnlocker/1.0","Range":"bytes=0-0"}
      });
    } catch {
      throw new Error("Không thể kết nối hoặc yêu cầu đã hết thời gian chờ.");
    }
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("Location");
      await response.body?.cancel();
      if (!location) throw new Error("Máy chủ chuyển hướng nhưng không cung cấp URL đích.");
      current = validateUrl(new URL(location, current).toString());
      hops++;
      continue;
    }
    await response.body?.cancel();
    if (response.status >= 400) throw new Error("Trang đích trả về HTTP " + response.status + ".");
    return {finalUrl:current.toString(),hops};
  }
  throw new Error("Liên kết chuyển hướng quá số bước cho phép.");
}
async function readPublicPage(url) {
  const target = validateUrl(url);
  let response;
  try {
    response = await fetch(target.toString(), {
      redirect: "manual",
      signal: timeoutSignal(),
      headers: {"User-Agent":"LinkUnlocker/1.0","Accept":"text/html, text/plain;q=0.9"}
    });
  } catch {
    throw new Error("Không thể kết nối hoặc yêu cầu đã hết thời gian chờ.");
  }
  if ([301,302,303,307,308].includes(response.status)) {
    await response.body?.cancel();
    throw new Error("Nguồn chuyển hướng. Hãy dùng URL trang công khai cuối cùng; công cụ không tự vượt chuỗi bảo vệ.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Không đọc được trang nguồn (HTTP " + response.status + ").");
  }
  const type = response.headers.get("Content-Type") || "";
  if (!/^text\/(?:html|plain)(?:\s*;|$)/i.test(type)) {
    await response.body?.cancel();
    throw new Error("Nguồn không phải trang HTML hoặc văn bản công khai.");
  }
  const length = Number(response.headers.get("Content-Length") || 0);
  if (length > MAX_BYTES) {
    await response.body?.cancel();
    throw new Error("Trang nguồn vượt giới hạn dung lượng.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Không đọc được nội dung trang.");
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new Error("Trang nguồn vượt giới hạn dung lượng.");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("vượt giới hạn")) throw error;
    throw new Error("Đọc trang thất bại hoặc đã hết thời gian chờ.");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
  return new TextDecoder().decode(bytes);
}
async function readRequestBody(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) throw new Error("Dữ liệu yêu cầu quá lớn.");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new Error("Dữ liệu yêu cầu quá lớn.");
  try { return JSON.parse(text); } catch { throw new Error("JSON không hợp lệ."); }
}
function findCreatorKeys(html) {
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;|&#160;/gi," ")
    .replace(/&amp;/gi,"&")
    .replace(/&quot;/gi,'"')
    .replace(/&#39;|&apos;/gi,"'")
    .replace(/\s+/g," ");
  const found = [];
  const patterns = [
    /(?:creator\s*)?(?:key|code|password|mã|ma\s*khoá|ma\s*khoa)\s*[:：=\-]\s*([A-Za-z0-9_-]{4,64})/gi,
    /\b(?:KEY|CODE)\s+([A-Za-z0-9_-]{4,64})\b/g
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const value = match[1];
      if (value && !found.includes(value)) found.push(value);
      if (found.length >= 10) return found;
    }
  }
  return found;
}
export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response(null, {status:403, headers:{"Vary":"Origin"}});
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {status:204, headers:corsHeaders(origin)});
    }
    if (request.method !== "POST") return json({ok:false,error:"Chỉ hỗ trợ POST."},405,origin);
    const url = new URL(request.url);
    if (!["/api/resolve","/api/key"].includes(url.pathname)) {
      return json({ok:false,error:"Không tìm thấy endpoint."},404,origin);
    }
    if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
      return json({ok:false,error:"Yêu cầu phải dùng Content-Type application/json."},415,origin);
    }
    try {
      const body = await readRequestBody(request);
      if (!body || typeof body.url !== "string" || body.url.length > 2048) {
        return json({ok:false,error:"Vui lòng cung cấp URL hợp lệ (tối đa 2048 ký tự)."},400,origin);
      }
      if (url.pathname === "/api/resolve") {
        const result = await getRedirectTarget(body.url);
        return json({ok:true,...result},200,origin);
      }
      const html = await readPublicPage(body.url);
      return json({ok:true,keys:findCreatorKeys(html),source:"public-page"},200,origin);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Không thể xử lý yêu cầu.";
      const status = message === "JSON không hợp lệ." ? 400 : 400;
      return json({ok:false,error:message},status,origin);
    }
  }
};
