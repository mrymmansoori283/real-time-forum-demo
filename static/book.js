function labelPath(w, h, b, r, s, hx, hy, ox = 0, oy = 0) {
  const cx = w / 2, cy = h / 2, k = 0.55 * r;  
  const seg = [
    ["M", b + r, b],
    ["L", cx - hx - s, b], ["C", cx - hx - s / 2, b, cx - hx - s / 2, 0, cx - hx, 0],
    ["L", cx + hx, 0],     ["C", cx + hx + s / 2, 0, cx + hx + s / 2, b, cx + hx + s, b],
    ["L", w - b - r, b],   ["C", w - b - r + k, b, w - b, b + r - k, w - b, b + r],
    ["L", w - b, cy - hy - s], ["C", w - b, cy - hy - s / 2, w, cy - hy - s / 2, w, cy - hy],
    ["L", w, cy + hy],     ["C", w, cy + hy + s / 2, w - b, cy + hy + s / 2, w - b, cy + hy + s],
    ["L", w - b, h - b - r], ["C", w - b, h - b - r + k, w - b - r + k, h - b, w - b - r, h - b],
    ["L", cx + hx + s, h - b], ["C", cx + hx + s / 2, h - b, cx + hx + s / 2, h, cx + hx, h],
    ["L", cx - hx, h],     ["C", cx - hx - s / 2, h, cx - hx - s / 2, h - b, cx - hx - s, h - b],
    ["L", b + r, h - b],   ["C", b + r - k, h - b, b, h - b - r + k, b, h - b - r],
    ["L", b, cy + hy + s], ["C", b, cy + hy + s / 2, 0, cy + hy + s / 2, 0, cy + hy],
    ["L", 0, cy - hy],     ["C", 0, cy - hy - s / 2, b, cy - hy - s / 2, b, cy - hy - s],
    ["L", b, b + r],       ["C", b, b + r - k, b + r - k, b, b + r, b],
  ];
  const f = (n) => Math.round((n) * 10) / 10;
  return seg.map(([c, ...n]) => c + n.map((v, i) => f(v + (i % 2 === 0 ? ox : oy))).join(" ")).join(" ") + " Z";
}

function fitLabel(el) {
  const svg = el.querySelector(".label-art");
  const w = el.clientWidth, h = el.clientHeight;
  if (!svg || !w || !h) return;
  const b = 14, r = 34, s = 30, hx = Math.min(w * 0.22, 110), hy = Math.min(h * 0.14, 60);
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.querySelector(".l-fill").setAttribute("d", labelPath(w, h, b, r, s, hx, hy));
  [[".l1", 11], [".l2", 16]].forEach(([sel, i]) =>
    svg.querySelector(sel).setAttribute("d", labelPath(w - 2 * i, h - 2 * i, b, r, s, hx, hy, i, i)));
}
if (window.ResizeObserver) {
  const ro = new ResizeObserver((entries) => entries.forEach((e) => fitLabel(e.target)));
  document.querySelectorAll(".label").forEach((el) => { fitLabel(el); ro.observe(el); });
}

const Book = (() => {
  let last = "";
  function syncLeaf() {
    const page = document.querySelector("#app-view .page");
    const back = document.querySelector(".leaf.last .sheet-back");
    if (!page || !back || !page.offsetWidth) return;
    if (page.innerHTML === last) return;          
    last = page.innerHTML;
    const copy = page.cloneNode(true);            
    copy.classList.add("page-clone");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.style.width = page.offsetWidth + "px";
    copy.style.height = page.offsetHeight + "px";
    back.replaceChildren(copy);
  }
  return { syncLeaf };
})();

(() => {
  const timers = new WeakMap();
  document.addEventListener("scroll", (e) => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    el.classList.add("is-scrolling");
    clearTimeout(timers.get(el));
    timers.set(el, setTimeout(() => el.classList.remove("is-scrolling"), 700));
  }, true);                                    
})();