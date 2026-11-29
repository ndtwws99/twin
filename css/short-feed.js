/* Twin — chế độ đăng ngắn: Video · Tin chữ · Tin ảnh (thay cho bài viết kiểu Facebook) */
import { STORY_BACKGROUNDS, getStoryBgCss } from "./firebase-service.js";

const ICON = {
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="13" height="14" rx="4"/><path d="m16 10 5-3v10l-5-3"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 7V5h14v2M12 5v14M9 19h6"/></svg>',
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="5"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-9 9"/></svg>'
};
const MODES = {
  video: { label: "Video", max: 160, ph: "Mô tả ngắn cho video…" },
  text: { label: "Tin chữ", max: 280, ph: "Viết tin ngắn…" },
  photo: { label: "Tin ảnh", max: 160, ph: "Thêm chú thích ngắn…" }
};
const state = (window.__twinShort = { mode: "text", textBg: "" });

const card = document.getElementById("twin-composer-card");
const area = document.getElementById("post-content");
const imgInput = document.getElementById("post-image-file");
const vidInput = document.getElementById("post-video-file");
const publishBtn = document.getElementById("btn-publish-post");

if (card && area && imgInput && vidInput) {
  imgInput.multiple = false;
  imgInput.addEventListener("change", () => { if (state.mode !== "photo") setMode("photo"); });
  vidInput.addEventListener("change", () => { if (state.mode !== "video") setMode("video"); });

  const bar = document.createElement("div");
  bar.className = "a17-modes";
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", "Kiểu đăng");
  bar.innerHTML = ["video", "text", "photo"]
    .map((k) => `<button type="button" role="tab" class="a17-mode" data-mode="${k}">${ICON[k]}<span>${MODES[k].label}</span></button>`)
    .join("");
  card.prepend(bar);

  const sw = document.createElement("div");
  sw.className = "a17-swatches";
  sw.innerHTML =
    `<button type="button" class="a17-swatch none" data-bg="" aria-label="Không nền màu" aria-pressed="true"></button>` +
    STORY_BACKGROUNDS.map((b) => `<button type="button" class="a17-swatch" data-bg="${b.id}" style="--sw:${b.css}" aria-label="${b.label}" aria-pressed="false"></button>`).join("");
  card.querySelector(".twin-composer-top")?.after(sw);

  const count = document.createElement("span");
  count.className = "a17-count";
  publishBtn?.before(count);
  if (publishBtn) publishBtn.textContent = "Đăng";

  function updateCount() {
    const max = MODES[state.mode].max;
    count.textContent = `${area.value.length}/${max}`;
    count.classList.toggle("warn", area.value.length >= max);
  }

  function setMode(mode, { pick = false } = {}) {
    if (!MODES[mode]) return;
    const changed = state.mode !== mode;
    state.mode = mode;
    card.dataset.mode = mode;
    area.maxLength = MODES[mode].max;
    area.placeholder = MODES[mode].ph;
    bar.querySelectorAll(".a17-mode").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
    if (changed) {
      document.getElementById("post-album-clear-btn")?.click();
      document.getElementById("post-preview-remove")?.click();
      if (mode !== "text") setBg("");
    }
    if (pick && mode === "photo") imgInput.click();
    if (pick && mode === "video") vidInput.click();
    updateCount();
  }

  function setBg(id) {
    state.textBg = id;
    card.classList.toggle("has-bg", Boolean(id));
    if (id) card.style.setProperty("--short-bg", getStoryBgCss(id));
    sw.querySelectorAll(".a17-swatch").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.bg === id)));
  }

  bar.addEventListener("click", (e) => {
    const b = e.target.closest(".a17-mode");
    if (b) { e.stopPropagation(); setMode(b.dataset.mode, { pick: true }); }
  });
  sw.addEventListener("click", (e) => {
    const b = e.target.closest(".a17-swatch");
    if (b) { e.stopPropagation(); setBg(b.dataset.bg); }
  });
  area.addEventListener("input", updateCount);
  setInterval(updateCount, 500); // cập nhật bộ đếm sau khi đăng xong (ô nhập bị xóa bằng code)

  window.addEventListener("twin-open-composer", (e) => setMode(e.detail?.mode || state.mode, { pick: true }));

  setMode("text");
  const want = new URLSearchParams(location.search).get("compose");
  if (MODES[want]) {
    setMode(want);
    card.classList.add("expanded");
    card.scrollIntoView({ block: "center" });
  }
}
