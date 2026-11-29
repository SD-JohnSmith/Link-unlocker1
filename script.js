const $ = (id) => document.getElementById(id);
const API_KEY = "link-unlocker-api";
const savedApi = localStorage.getItem(API_KEY) || "https://link-unlocker-api.dangdntn8.workers.dev";
if (!localStorage.getItem(API_KEY)) localStorage.setItem(API_KEY, savedApi);
$("apiInput").value = savedApi;
$("apiStatus").textContent = savedApi ? "Đã lưu địa chỉ máy chủ." : "Chưa cấu hình máy chủ.";

$("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("link-unlocker-theme", document.body.classList.contains("light") ? "light" : "dark");
});
if (localStorage.getItem("link-unlocker-theme") === "light") document.body.classList.add("light");

$("saveApiBtn").addEventListener("click", () => {
  const value = $("apiInput").value.trim().replace(/\/$/, "");
  if (value && !validWebUrl(value)) return setResult("apiStatus", "Địa chỉ máy chủ phải là URL HTTP/HTTPS hợp lệ.", true);
  localStorage.setItem(API_KEY, value);
  $("apiStatus").textContent = value ? "Đã lưu địa chỉ máy chủ trên thiết bị này." : "Đã xóa địa chỉ máy chủ.";
});
function validWebUrl(value) {
  try { const u = new URL(value); return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password; }
  catch { return false; }
}
function setResult(id, message, error=false, success=false) {
  const el = $(id); el.textContent = message; el.className = "result" + (error ? " error" : success ? " success" : "");
}
async function callApi(path, url, resultId, buttonId) {
  const api = localStorage.getItem(API_KEY);
  if (!api) return setResult(resultId, "Bạn cần cấu hình Worker API URL ở phần Kết nối máy chủ trước.", true);
  if (!validWebUrl(url)) return setResult(resultId, "Vui lòng nhập một URL HTTP/HTTPS hợp lệ.", true);
  const button = $(buttonId); button.disabled = true; button.textContent = "Đang kiểm tra...";
  setResult(resultId, "Đang gửi yêu cầu đến máy chủ...");
  try {
    const response = await fetch(api + path, {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({url})
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !data.ok) {
      const message = data?.error || ("Máy chủ trả về HTTP " + response.status + ".");
      const requestRef = data?.requestId ? " (Mã yêu cầu: " + data.requestId + ")" : "";
      throw new Error(message + requestRef);
    }
    const el = $(resultId); el.className = "result success"; el.replaceChildren();
    if (path === "/api/resolve") {
      const title = document.createElement("b"); title.textContent = "URL đích: ";
      const link = document.createElement("a"); link.href = data.finalUrl; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = data.finalUrl;
      el.append(title, link, document.createElement("br"), document.createTextNode("Số lần chuyển hướng: " + data.hops));
    } else {
      const title = document.createElement("b"); title.textContent = data.keys.length ? "Mã tìm thấy trong nội dung công khai:" : "Không tìm thấy mã rõ ràng trong nội dung trang.";
      el.append(title);
      data.keys.forEach(key => { const p=document.createElement("p"); p.textContent=key; el.append(p); });
      if (!data.keys.length) { const p=document.createElement("p"); p.textContent="Trang có thể không công khai mã trong HTML hoặc cần kiểm tra thủ công theo hướng dẫn của creator."; el.append(p); }
    }
  } catch (err) {
    const message = err instanceof TypeError
      ? "Không kết nối được máy chủ API. Hãy kiểm tra kết nối mạng và Worker URL."
      : (err.message || "Có lỗi khi xử lý yêu cầu. Vui lòng thử lại.");
    setResult(resultId, message, true);
  }
  finally { button.disabled = false; button.innerHTML = path === "/api/resolve" ? 'Kiểm tra liên kết <span>→</span>' : 'Tìm mã công khai <span>→</span>'; }
}
$("resolveBtn").addEventListener("click", () => callApi("/api/resolve", $("linkInput").value.trim(), "resolveResult", "resolveBtn"));
$("keyBtn").addEventListener("click", () => callApi("/api/key", $("keyInput").value.trim(), "keyResult", "keyBtn"));
