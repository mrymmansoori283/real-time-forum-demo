window.Theme = (function () {
  "use strict";

  const KEY = "dailypages.theme";
  const root = document.documentElement;

  const DARK = { bg: "#171F3D", cover: "#929DBD", page: "#171F3D", ink: "#F2E5D0", accent: "#E6B49F" };
  const DARK_BUBBLES = ["#354366", "#929DBD", "#E6B49F", "#F2E5D0"];

  const FIELDS = [
    ["bg",     "Background", "behind the book"],
    ["cover",  "Cover",      "book cover and frame"],
    ["page",   "Pages",      "the paper"],
    ["ink",    "Text",       "writing and icons"],
    ["accent", "Accent",     "buttons and highlights"],
  ];

  const supported = !!(window.CSS && CSS.supports && CSS.supports("color", "color-mix(in srgb, red 50%, blue)"));

  let state = load();
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && ["original", "dark", "custom"].includes(s.mode)) {
        const custom = Object.assign({}, DARK);
        for (const [k] of FIELDS) if (s.custom && /^#[0-9a-f]{6}$/i.test(s.custom[k])) custom[k] = s.custom[k];
        return { mode: s.mode, custom };
      }
    } catch (_) {}
    return { mode: "original", custom: Object.assign({}, DARK) };
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {} }

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function lum(h) {
    const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const onAccent = (c) => (contrast(c.accent, c.bg) >= contrast(c.accent, c.ink) ? c.bg : c.ink);

  const VARS = ["bg", "cover", "page", "ink", "accent", "on-accent"];
  function apply(animate) {
    if (!supported) return;
    if (animate) {
      root.classList.add("theme-anim");
      clearTimeout(apply.t);
      apply.t = setTimeout(() => root.classList.remove("theme-anim"), 500);
    }
    VARS.forEach((v) => root.style.removeProperty("--t-" + v));
    if (state.mode === "original") {
      root.removeAttribute("data-themed");
      root.removeAttribute("data-scheme");
    } else {
      root.setAttribute("data-themed", "");
      if (state.mode === "custom") {
        const c = state.custom;
        for (const [k] of FIELDS) root.style.setProperty("--t-" + k, c[k]);
        root.style.setProperty("--t-on-accent", onAccent(c));
        root.setAttribute("data-scheme", lum(c.page) > 0.4 ? "light" : "dark");
      } else {
        root.removeAttribute("data-scheme");
      }
    }
    root.setAttribute("data-theme", state.mode);
    window.dispatchEvent(new CustomEvent("themechange", { detail: { mode: state.mode } }));
  }

  function bubbleColors() {
    if (state.mode === "dark") return DARK_BUBBLES;
    if (state.mode === "custom") return [state.custom.cover, state.custom.accent, state.custom.ink];
    return null;
  }

  function setMode(mode) { state.mode = mode; save(); apply(true); sync(); }
  function setColor(key, value) { state.custom[key] = value; save(); if (state.mode === "custom") apply(false); sync(); }

  apply(false); 

  let ui = null;
  function build() {
    const gear = document.createElement("button");
    gear.id = "theme-btn"; gear.type = "button";
    gear.title = "Settings"; gear.setAttribute("aria-label", "Open settings");
    gear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

    const ov = document.createElement("div");
    ov.className = "th-overlay hidden";
    ov.innerHTML = `
      <div class="th-modal" role="dialog" aria-modal="true" aria-labelledby="th-title">
        <div class="th-head"><h2 id="th-title">Settings</h2><button type="button" class="th-x" aria-label="Close settings">✕</button></div>
        <p class="th-sub">Appearance: pick a theme or choose your own colors. It is saved on this device.</p>
        <div class="th-grid">
          <div>
            <h3>Theme</h3>
            <div class="th-options">
              <label class="th-opt"><input type="radio" name="th-mode" value="original">
                <span class="th-sw"><i style="background:#b8c5e0"></i><i style="background:#fcf1f0"></i><i style="background:#d9879f"></i><i style="background:#5a4a63"></i></span>
                <span><b>Original</b><small>The soft pink and blue notebook</small></span></label>
              <label class="th-opt"><input type="radio" name="th-mode" value="dark">
                <span class="th-sw"><i style="background:#171F3D"></i><i style="background:#354366"></i><i style="background:#E6B49F"></i><i style="background:#F2E5D0"></i></span>
                <span><b>Dark Mode</b><small>Midnight navy, dusty blue, ivory and blush</small></span></label>
              <label class="th-opt"><input type="radio" name="th-mode" value="custom">
                <span class="th-sw" id="th-sw-custom"></span>
                <span><b>Custom</b><small>Choose your own colors</small></span></label>
            </div>
            <div class="th-custom" id="th-custom" hidden>
              <div class="th-pickers"></div>
              <div class="th-actions"><button type="button" class="th-btn" id="th-reset">Reset to Dark Mode colors</button></div>
            </div>
          </div>
        </div>
        <div class="th-foot"><p id="th-note"></p><button type="button" class="th-btn primary" id="th-done">Done</button></div>
      </div>`;

    document.body.append(gear, ov);

    const pickers = ov.querySelector(".th-pickers");
    for (const [k, name, hint] of FIELDS) {
      const l = document.createElement("label");
      l.className = "th-pick";
      l.innerHTML = `<input type="color" data-k="${k}" aria-label="${name} color"><span>${name}<small>${hint}</small></span>`;
      pickers.appendChild(l);
    }

    ui = { gear, ov, custom: ov.querySelector("#th-custom"), note: ov.querySelector("#th-note"), swCustom: ov.querySelector("#th-sw-custom") };

    ov.querySelectorAll('input[name="th-mode"]').forEach((r) => r.addEventListener("change", () => setMode(r.value)));
    pickers.addEventListener("input", (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      if (!k) return;
      if (state.mode !== "custom") { state.mode = "custom"; apply(true); }
      setColor(k, e.target.value);
    });
    ov.querySelector("#th-reset").addEventListener("click", () => {
      state.custom = Object.assign({}, DARK); save();
      if (state.mode === "custom") apply(false);
      sync();
    });
    gear.addEventListener("click", open);
    ov.querySelector(".th-x").addEventListener("click", close);
    ov.querySelector("#th-done").addEventListener("click", close);
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !ov.classList.contains("hidden")) close(); });
    sync();
  }

  function sync() {
    if (!ui) return;
    ui.ov.querySelectorAll('input[name="th-mode"]').forEach((r) => { r.checked = r.value === state.mode; });
    ui.custom.hidden = state.mode !== "custom";
    ui.ov.querySelectorAll('.th-pick input[type="color"]').forEach((i) => { i.value = state.custom[i.dataset.k]; });
    const c = state.custom;
    ui.swCustom.innerHTML = [c.cover, c.page, c.accent, c.ink].map((x) => `<i style="background:${x}"></i>`).join("");
    ui.note.textContent = supported ? "" : "Your browser is too old for themes, so the Original theme is used.";
  }

  let lastFocus = null;
  function open() { lastFocus = document.activeElement; sync(); ui.ov.classList.remove("hidden"); const r = ui.ov.querySelector('input[name="th-mode"]:checked'); (r || ui.ov.querySelector(".th-x")).focus(); }
  function close() { ui.ov.classList.add("hidden"); if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();

  return { bubbleColors, get mode() { return state.mode; } };
})();