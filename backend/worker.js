const MAX_REDIRECTS = 5;
const MAX_BYTES = 800_000;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function json(data, status=200) {
  return new Response(JSON.stringify(data), {status, headers:corsHeaders()});
}
function isPrivateIPv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a=m.slice(1).map(Number);
  if (a.some(n=>n>255)) return true;
  return a[0]===0 || a[0]===10 || a[0]===127 || a[0]>=224 ||
    (a[0]===169&&a[1]===254) || (a[0]===172&&a[1]>=16&&a[1]<=31) ||
    (a[0]===192&&a[1]===168) || (a[0]===100&&a[1]>=64&&a[1]<=127);
}
function validateUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error("URL không hợp lệ."); }
  if (!ALLOWED_PROTOCOLS.has(u.protocol)) throw new Error("Chỉ hỗ trợ HTTP và HTTPS.");
  if (u.username || u.password) throw new Error("Không chấp nhận URL chứa thông tin đăng nhập.");
  const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,"");
  if (!host || host==="localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".test") || host==="metadata.google.internal" ||
      host==="169.254.169.254" || host==="metadata") {
    throw new Error("Địa chỉ máy chủ nội bộ không được phép.");
  }
  if (host.includes(":") || isPrivateIPv4(host) || /^\d+$/.test(host)) {
    throw new Error("Không chấp nhận địa chỉ IP hoặc host dạng số.");
  }
  return u;
}
async function getRedirectTarget(startUrl) {
  let current=validateUrl(startUrl), hops=0;
  while (hops <= MAX_REDIRECTS) {
    const response=await fetch(current.toString(), {
      method:"GET", redirect:"manual",
      headers:{"User-Agent":"LinkUnlocker/1.0","Range":"bytes=0-0"}
    });
    if ([301,302,303,307,308].includes(response.status)) {
      const location=response.headers.get("Location");
      if (!location) throw new Error("Máy chủ chuyển hướng nhưng không cung cấp URL đích.");
      await response.body?.cancel();
      current=validateUrl(new URL(location,current).toString());
      hops++;
      continue;
    }
    await response.body?.cancel();
    if (response.status>=400) throw new Error("Trang đích trả về HTTP " + response.status + ".");
    return {finalUrl:current.toString(),hops};
  }
  throw new Error("Liên kết chuyển hướng quá số bước cho phép.");
}
async function readPublicPage(url) {
  const target=validateUrl(url);
  const response=await fetch(target.toString(), {
    redirect:"manual",
    headers:{"User-Agent":"LinkUnlocker/1.0","Accept":"text/html, text/plain;q=0.9"}
  });
  if ([301,302,303,307,308].includes(response.status)) {
    await response.body?.cancel();
    throw new Error("Nguồn chuyển hướng. Hãy dùng URL trang công khai cuối cùng; công cụ không tự vượt chuỗi bảo vệ.");
  }
  if (!response.ok) { await response.body?.cancel(); throw new Error("Không đọc được trang nguồn (HTTP " + response.status + ")."); }
  const type=response.headers.get("Content-Type")||"";
  if (!/text\/html|text\/plain/i.test(type)) { await response.body?.cancel(); throw new Error("Nguồn không phải trang HTML hoặc văn bản công khai."); }
  const reader=response.body?.getReader();
  if (!reader) throw new Error("Không đọc được nội dung trang.");
  const chunks=[]; let total=0;
  try {
    while (true) {
      const {done,value}=await reader.read(); if(done) break;
      total+=value.byteLength;
      if(total>MAX_BYTES) { await reader.cancel(); throw new Error("Trang nguồn vượt giới hạn dung lượng."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(total); let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return new TextDecoder().decode(bytes);
}
function findCreatorKeys(html) {
  const text=html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;|&#160;/gi," ")
    .replace(/&amp;/gi,"&")
    .replace(/&quot;/gi,'"')
    .replace(/&#39;|&apos;/gi,"'")
    .replace(/\s+/g," ");
  const found=[];
  const patterns=[
    /(?:creator\s*)?(?:key|code|password|mã|ma\s*khoá|ma\s*khoa)\s*[:：=\-]\s*([A-Za-z0-9_-]{4,64})/gi,
    /\b(?:KEY|CODE)\s+([A-Za-z0-9_-]{4,64})\b/g
  ];
  for(const pattern of patterns){
    for(const match of text.matchAll(pattern)){
      const value=match[1];
      if(value && !found.includes(value)) found.push(value);
      if(found.length>=10) return found;
    }
  }
  return found;
}
export default {
  async fetch(request) {
    if(request.method==="OPTIONS") return new Response(null,{status:204,headers:corsHeaders()});
    if(request.method!=="POST") return json({ok:false,error:"Chỉ hỗ trợ POST."},405);
    const url=new URL(request.url);
    if(!["/api/resolve","/api/key"].includes(url.pathname)) return json({ok:false,error:"Không tìm thấy endpoint."},404);
    let body;
    try { body=await request.json(); } catch { return json({ok:false,error:"JSON không hợp lệ."},400); }
    if(typeof body.url!=="string" || body.url.length>2048) return json({ok:false,error:"Vui lòng cung cấp URL hợp lệ (tối đa 2048 ký tự)."},400);
    try {
      if(url.pathname==="/api/resolve"){
        const result=await getRedirectTarget(body.url);
        return json({ok:true,...result});
      }
      const html=await readPublicPage(body.url);
      return json({ok:true,keys:findCreatorKeys(html),source:"public-page"});
    } catch(error) {
      return json({ok:false,error:error.message||"Không thể xử lý yêu cầu."},400);
    }
  }
};
