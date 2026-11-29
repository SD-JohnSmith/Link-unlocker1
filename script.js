const $ = (id) => document.getElementById(id);
const API_KEY = "link-unlocker-api";
const THEME_KEY = "link-unlocker-theme";
const savedApi = localStorage.getItem(API_KEY) || "https://link-unlocker-api.dangdntn8.workers.dev";
if (!localStorage.getItem(API_KEY)) localStorage.setItem(API_KEY, savedApi);
$("apiInput").value = savedApi;
$("apiStatus").textContent = savedApi ? "Đã lưu địa chỉ máy chủ." : "Chưa cấu hình máy chủ.";

function validWebUrl(value) {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}
function setResult(id, message, error = false, success = false) {
  const el = $(id);
  el.textContent = message;
  el.className = "result" + (error ? " error" : success ? " success" : "");
}
function addRequestId(container, requestId) {
  if (!requestId) return;
  const meta = document.createElement("p");
  meta.className = "result-request-id";
  meta.textContent = "Mã yêu cầu: " + requestId;
  container.append(meta);
}
function makeCopyButton(value, label = "Sao chép") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-button";
  button.textContent = label;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Đã sao chép";
      window.setTimeout(() => { button.textContent = label; }, 1600);
    } catch {
      button.textContent = "Không thể sao chép";
    }
  });
  return button;
}
function renderResolveResult(data) {
  const el = $("resolveResult");
  el.className = "result success";
  el.replaceChildren();
  const heading = document.createElement("b");
  heading.textContent = "URL đích: ";
  const link = document.createElement("a");
  link.href = data.finalUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = data.finalUrl;
  const actions = document.createElement("div");
  actions.className = "result-actions";
  actions.append(makeCopyButton(data.finalUrl, "Sao chép URL"));
  el.append(heading, link, actions);
  const hops = document.createElement("p");
  hops.textContent = "Số lần chuyển hướng: " + data.hops;
  el.append(hops);
  if (data.platform && data.platform.id === "link4m") {
    const guidance = document.createElement("section");
    guidance.className = "platform-guidance" + (data.platform.status === "manual_required" ? " manual" : " resolved");
    const title = document.createElement("b");
    title.textContent = "Nhận diện nền tảng: " + data.platform.name;
    const detail = document.createElement("p");
    detail.textContent = data.platform.message;
    guidance.append(title, detail);
    el.append(guidance);
  }
  addRequestId(el, data.requestId);
}
function renderKeyResult(data) {
  const el = $("keyResult");
  el.className = "result success";
  el.replaceChildren();

  if (data.pageTitle) {
    const page = document.createElement("p");
    page.className = "result-page-title";
    page.textContent = "Trang nguồn: " + data.pageTitle;
    el.append(page);
  }

  const matches = Array.isArray(data.matches) && data.matches.length
    ? data.matches
    : (Array.isArray(data.keys) ? data.keys.map(value => ({
        value, label: "Mã công khai", context: "", confidence: "Chưa phân loại"
      })) : []);

  if (!matches.length) {
    const heading = document.createElement("b");
    heading.textContent = "Chưa tìm thấy mã được gắn nhãn rõ ràng.";
    const note = document.createElement("p");
    note.textContent = "Trang có thể không chứa mã trong HTML/văn bản tĩnh, hoặc mã được hiển thị bằng JavaScript. Hãy kiểm tra hướng dẫn công khai của creator.";
    el.append(heading, note);
  } else {
    const heading = document.createElement("b");
    heading.textContent = "Kết quả tìm thấy trong nội dung công khai:";
    el.append(heading);
    matches.forEach(match => {
      const card = document.createElement("article");
      card.className = "key-match";
      const label = document.createElement("div");
      label.className = "key-match-label";
      label.textContent = match.label || "Mã công khai";
      const value = document.createElement("code");
      value.className = "key-match-value";
      value.textContent = match.value;
      const meta = document.createElement("div");
      meta.className = "key-match-meta";
      meta.textContent = "Mức khớp: " + (match.confidence || "Chưa phân loại");
      card.append(label, value, meta);
      if (match.context) {
        const context = document.createElement("p");
        context.className = "key-match-context";
        context.textContent = "Ngữ cảnh: " + match.context;
        card.append(context);
      }
      card.append(makeCopyButton(match.value));
      el.append(card);
    });
    const note = document.createElement("p");
    note.className = "result-disclaimer";
    note.textContent = "Kết quả là gợi ý tự động dựa trên nhãn văn bản; hãy đối chiếu với hướng dẫn của creator trước khi sử dụng.";
    el.append(note);
  }
  addRequestId(el, data.requestId);
}
async function callApi(path, url, resultId, buttonId) {
  const api = localStorage.getItem(API_KEY);
  if (!api) return setResult(resultId, "Bạn cần cấu hình Worker API URL ở phần Kết nối máy chủ trước.", true);
  if (!validWebUrl(url)) return setResult(resultId, "Vui lòng nhập một URL HTTP/HTTPS hợp lệ.", true);

  const button = $(buttonId);
  button.disabled = true;
  button.textContent = "Đang kiểm tra...";
  setResult(resultId, "Đang gửi yêu cầu đến máy chủ...");
  try {
    const response = await fetch(api + path, {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({url})
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !data.ok) {
      const message = data?.error || ("Máy chủ trả về HTTP " + response.status + ".");
      const requestRef = data?.requestId ? " (Mã yêu cầu: " + data.requestId + ")" : "";
      throw new Error(message + requestRef);
    }
    if (path === "/api/resolve") renderResolveResult(data);
    else renderKeyResult(data);
  } catch (err) {
    const message = err instanceof TypeError
      ? "Không kết nối được máy chủ API. Hãy kiểm tra kết nối mạng và Worker URL."
      : (err.message || "Có lỗi khi xử lý yêu cầu. Vui lòng thử lại.");
    setResult(resultId, message, true);
  } finally {
    button.disabled = false;
    button.innerHTML = path === "/api/resolve"
      ? 'Kiểm tra liên kết <span>→</span>'
      : 'Tìm mã công khai <span>→</span>';
  }
}
$("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem(THEME_KEY, document.body.classList.contains("light") ? "light" : "dark");
});
if (localStorage.getItem(THEME_KEY) === "light") document.body.classList.add("light");

$("saveApiBtn").addEventListener("click", () => {
  const value = $("apiInput").value.trim().replace(/\/$/, "");
  if (value && !validWebUrl(value)) {
    $("apiStatus").textContent = "Địa chỉ máy chủ phải là URL HTTP/HTTPS hợp lệ.";
    return;
  }
  localStorage.setItem(API_KEY, value);
  $("apiStatus").textContent = value ? "Đã lưu địa chỉ máy chủ trên thiết bị này." : "Đã xóa địa chỉ máy chủ.";
});
$("resolveBtn").addEventListener("click", () => callApi("/api/resolve", $("linkInput").value.trim(), "resolveResult", "resolveBtn"));
$("keyBtn").addEventListener("click", () => callApi("/api/key", $("keyInput").value.trim(), "keyResult", "keyBtn"));
