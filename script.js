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
      const source = document.createElement("div");
      source.className = "key-match-meta";
      source.textContent = "Nguồn: " + (match.extractionMethod || "Nhãn văn bản công khai");
      card.append(label, value, meta, source);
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


function renderFlowResult(data) {
  const el = $("flowResult");
  el.className = "result success";
  el.replaceChildren();
  const a = data.analysis || {};
  const title = document.createElement("b");
  title.textContent = "Trang đã phân tích: " + (a.pageTitle || "Không có tiêu đề");
  el.append(title);

  const summary = document.createElement("p");
  summary.textContent = "Đã phân tích HTML tĩnh công khai. Vai trò trang nguồn được tách riêng với vai trò của các liên kết đích; không thực thi mã JavaScript của trang.";
  el.append(summary);

  const source = document.createElement("section");
  source.className = "platform-guidance";
  const sourceHeading = document.createElement("b");
  sourceHeading.textContent = "Vai trò trang nguồn: Trang nguồn";
  const sourceDetail = document.createElement("p");
  sourceDetail.textContent = (a.pageUrl || a.sourcePage?.url || "") + (a.pageTitle ? " · " + a.pageTitle : "");
  source.append(sourceHeading, sourceDetail);
  if (a.platform && a.platform.id === "link4m") {
    const platformDetail = document.createElement("p");
    platformDetail.textContent = "Nền tảng của chính trang nguồn: " + (a.platform.roleLabel || "Link4m") + ". " + a.platform.message;
    source.append(platformDetail);
  }
  el.append(source);

  if (Array.isArray(a.flowGuidance) && a.flowGuidance.length) {
    const guidanceTitle = document.createElement("h3");
    guidanceTitle.className = "flow-section-title";
    guidanceTitle.textContent = "Bước tiếp theo trên trang chính thức";
    el.append(guidanceTitle);
    const guidanceList = document.createElement("ul");
    guidanceList.className = "flow-list";
    a.flowGuidance.forEach(step => {
      const li = document.createElement("li");
      li.textContent = step.instruction;
      guidanceList.append(li);
    });
    el.append(guidanceList);
  }

  if (a.platform && a.platform.id === "link4m") {
    const platformNote = document.createElement("p");
    platformNote.className = "result-disclaimer";
    platformNote.textContent = (a.platform.roleLabel ? a.platform.roleLabel + ": " : "") + a.platform.message;
    el.append(platformNote);
  }

  const addSection = (headingText, items, formatter) => {
    if (!items || !items.length) return;
    const h = document.createElement("h3");
    h.className = "flow-section-title";
    h.textContent = headingText;
    el.append(h);
    const list = document.createElement("ul");
    list.className = "flow-list";
    items.forEach(item => {
      const li = document.createElement("li");
      formatter(li, item);
      list.append(li);
    });
    el.append(list);
  };

  addSection("Mã có thể nhận diện", a.matches, (li, item) => {
    const label = document.createElement("b");
    label.textContent = (item.label || "Mã công khai") + ": ";
    const code = document.createElement("code");
    code.textContent = item.value;
    li.append(label, code);
    const confidence = document.createElement("small");
    confidence.textContent = " — Độ tin cậy: " + (item.confidence || "Chưa phân loại") + " · Nguồn: " + (item.extractionMethod || "Nhãn văn bản công khai");
    li.append(confidence);
    if (item.context) {
      const context = document.createElement("small");
      context.textContent = " — " + item.context;
      li.append(context);
    }
    li.append(makeCopyButton(item.value));
  });
  addSection("Bộ đếm được phát hiện", a.timers, (li, seconds) => {
    li.textContent = seconds + " giây (nhận diện từ văn bản; không xác nhận trạng thái bộ đếm thực tế)";
  });
  addSection("Dấu hiệu quy trình", a.signals, (li, signal) => {
    const names = {
      captcha: "Có dấu hiệu CAPTCHA/xác minh",
      ad_or_task: "Có dấu hiệu quảng cáo hoặc nhiệm vụ",
      login_or_access: "Có dấu hiệu đăng nhập/kiểm soát truy cập",
      scroll_instruction: "Có hướng dẫn cuộn trang"
    };
    li.textContent = names[signal] || signal;
  });
  addSection("Nút hoặc điều khiển được nhận diện", a.buttons, (li, label) => { li.textContent = label; });
  addSection("Liên kết đích được phát hiện (phân loại riêng)", a.links, (li, item) => {
    const link = document.createElement("a");
    link.href = item.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.label + " — " + (item.roleLabel || (item.platformRole === "code_input" ? "Đích có khả năng là trang nhập mã" : item.platformRole === "link4m_platform" ? "Đích thuộc Link4m, chưa rõ vai trò" : "Liên kết đích")) + " — " + item.href;
    li.append(link);
    li.append(makeCopyButton(item.href, "Sao chép URL"));
  });

  if ((!a.matches || !a.matches.length) && (!a.links || !a.links.length)) {
    const note = document.createElement("p");
    note.textContent = "Chưa tìm thấy mã hoặc liên kết đích phù hợp trong HTML tĩnh. Nội dung có thể được tạo động hoặc chỉ xuất hiện sau bước chính thức trên trang.";
    el.append(note);
  }
  if (a.textPreview) {
    const preview = document.createElement("details");
    const summaryText = document.createElement("summary");
    summaryText.textContent = "Xem trích đoạn văn bản công khai";
    const pre = document.createElement("p");
    pre.textContent = a.textPreview;
    preview.append(summaryText, pre);
    el.append(preview);
  }
  const notice = document.createElement("p");
  notice.className = "result-disclaimer";
  notice.textContent = data.limitation || "Phân tích chỉ dựa trên nội dung tĩnh công khai.";
  el.append(notice);
  addRequestId(el, data.requestId);
}
async function analyzeFlowPage() {
  const url = $("flowInput").value.trim();
  const api = localStorage.getItem(API_KEY);
  if (!api) return setResult("flowResult", "Bạn cần cấu hình Worker API URL trước.", true);
  if (!validWebUrl(url)) return setResult("flowResult", "Vui lòng nhập URL HTTP/HTTPS hợp lệ.", true);
  const button = $("flowBtn");
  button.disabled = true;
  button.textContent = "Đang phân tích...";
  setResult("flowResult", "Đang đọc HTML công khai của trang...");
  try {
    const response = await fetch(api + "/api/analyze", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({url})
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !data.ok) {
      throw new Error(data?.error || ("Máy chủ trả về HTTP " + response.status + "."));
    }
    renderFlowResult(data);
  } catch (err) {
    setResult("flowResult", err instanceof TypeError
      ? "Không kết nối được máy chủ API. Hãy kiểm tra mạng và Worker URL."
      : (err.message || "Không thể phân tích trang."), true);
  } finally {
    button.disabled = false;
    button.innerHTML = 'Phân tích trang <span>→</span>';
  }
}

$("flowBtn").addEventListener("click", analyzeFlowPage);
