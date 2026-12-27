(function () {
  "use strict";
  const { make } = window.UI;

  const $ = (id) => document.getElementById(id);
  const key = (name) => "forum-tour:" + String(name || "").toLowerCase();
  const store = {
    get(name) { try { return localStorage.getItem(key(name)); } catch (_) { return null; } },
    set(name, value) { try { localStorage.setItem(key(name), value); } catch (_) {} },
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function visibleRect(el) {
    const b = el.getBoundingClientRect();
    if (!b.width && !b.height) return null; 
    let r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
            if (cs.display === "contents") continue; 
      if (!/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) continue;
      const pb = p.getBoundingClientRect();
      r = { left: Math.max(r.left, pb.left), top: Math.max(r.top, pb.top), right: Math.min(r.right, pb.right), bottom: Math.min(r.bottom, pb.bottom) };
    }
    return r.right > r.left && r.bottom > r.top ? r : null;
  }

  function unionRect(els) {
    let r = null;
    for (const el of els) {
      if (!el) continue;
      const b = visibleRect(el);
      if (!b) continue;
      r = r
        ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) }
        : b;
    }
    return r;
  }

  const visible = (el) => (el && el.getBoundingClientRect().width > 0 ? el : null);

  async function showMainPage() {
    if (window.Chat) window.Chat.close();
    if (window.Profile) window.Profile.close();
    if (!document.querySelector("#feed .fm-newpost") && window.Forum) window.Forum.showView("posts");  }

    const ALL_STEPS = [
    { welcome: true },
    {
      title: "Browse by category",
      text: "Each bookmark is a category. Click one to see only its posts, and click The Daily Pages to see everything again.",
      side: "right",
      desktopOnly: true, 
      prepare: showMainPage,
      els: () => [$("side-nav")],
    },
    {
      title: "Make a post",
      text: "Press + New post and a card opens. Give it a title, write a few lines, pick a category (or two), add pictures if you like, then press Publish.",
      side: "bottom",
      prepare: showMainPage,
      els: () => [document.querySelector("#feed .fm-newpost")],
    },
    {
      title: "Share a story",
      text: "Post a photo that disappears after 24 hours. Tap the + to add yours, and tap a circle to watch what everyone else shared.",
      side: "bottom",
      prepare: showMainPage,
      els: () => [$("stories-bar")],
    },
    {
      title: "Message someone",
      text: "Pick anyone in this list to start a private chat. The faces at the top are people online right now. Groups are in the tab next to Messages.",
      side: "left",
      prepare: async () => { if (window.Groups) window.Groups.showTab("messages"); },
      els: () => [$("activity"), $("side-tabs"), visible($("chat-users")), visible($("groups-list"))],
      fallback: () => [document.querySelector('#side-nav [data-go="messages"]')], // phones: the Messages tab
    },
    {
      title: "Check your profile",
      text: "Click your picture to see your details, your own posts and your story. You can add a profile photo there too.",
      side: "right",
      els: () => [$("profile-open")],
    },
    {
      title: "Make it yours",
      text: "This gear opens Settings. Switch to Dark Mode, or choose Custom to pick your own colours for the book, the pages, the text and the buttons.",
      side: "left",
      els: () => [$("theme-btn")],
    },
  ];
  let STEPS = ALL_STEPS; 

  let ui = null;
  const state = { i: 0, name: "", raf: 0, token: 0 };

  function stepRect(step) {
    if (!step.els) return null;
    return unionRect(step.els()) || (step.fallback ? unionRect(step.fallback()) : null);
  }

  async function waitRect(step) {
    for (let tries = 0; tries < 20; tries++) { 
      const r = stepRect(step);
      if (r) return r;
      await wait(100);
    }
    return null;
  }

  function build() {
    const root = make("div");
    root.id = "tour";
    const shield = make("div", "tour-shield");  
    const spot = make("div", "tour-spot");      
    const card = make("div", "tour-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-live", "polite");
    card.setAttribute("aria-label", "Quick tour");
    const arrow = make("i", "tour-arrow");
    card.append(arrow);
    const body = make("div", "tour-body");
    card.append(body);
    root.append(shield, spot, card);
    document.body.append(root);
    return { root, spot, card, arrow, body };
  }

  function bannerMode(rect) {
    const { card, arrow } = ui;
    const vh = window.innerHeight;
    card.classList.remove("center");
    card.classList.add("sheet");
    card.style.left = card.style.top = "";
    if (!rect) { card.classList.remove("top"); card.removeAttribute("data-side"); return; }
    const above = rect.top > vh - rect.bottom;      
    card.classList.toggle("top", above);
    card.dataset.side = above ? "top" : "bottom";    
    const cx = (rect.left + rect.right) / 2;
    arrow.style.top = "";
    arrow.style.left = Math.max(22, Math.min(cx - 12, card.offsetWidth - 22)) + "px";
  }

  function placeCard(rect, side) {
    const { card, arrow } = ui;
    const vw = window.innerWidth, vh = window.innerHeight, M = 14, GAP = 18;

    if (vw <= 700) return bannerMode(rect);
    if (!rect) { 
      card.classList.remove("sheet", "top");
      card.classList.add("center");
      card.removeAttribute("data-side");
      card.style.left = card.style.top = "";
      return;
    }
    card.classList.remove("sheet", "center", "top");

    const cw = card.offsetWidth, ch = card.offsetHeight;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
    const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
    const opposite = { right: "left", left: "right", bottom: "top", top: "bottom" }[side];

    const PAD = 10;
    const covered = (l, t) => {
      const w = Math.min(l + cw, rect.right + PAD) - Math.max(l, rect.left - PAD);
      const h = Math.min(t + ch, rect.bottom + PAD) - Math.max(t, rect.top - PAD);
      return w > 0 && h > 0 ? w * h : 0;
    };

    let found = null;
    for (const s of [...new Set([side, opposite, "bottom", "top", "right", "left"])]) {
      let l, t;
      if (s === "right") { l = rect.right + GAP; t = cy - ch / 2; }
      else if (s === "left") { l = rect.left - GAP - cw; t = cy - ch / 2; }
      else if (s === "bottom") { l = cx - cw / 2; t = rect.bottom + GAP; }
      else { l = cx - cw / 2; t = rect.top - GAP - ch; }
      l = clamp(l, M, vw - cw - M);
      t = clamp(t, M, vh - ch - M);
      if (covered(l, t) === 0) { found = { s, l, t }; break; }
    }
    if (!found) return bannerMode(rect); 

    card.style.left = found.l + "px";
    card.style.top = found.t + "px";
    card.dataset.side = found.s;
    arrow.style.left = arrow.style.top = ""; 
    if (found.s === "left" || found.s === "right") arrow.style.top = clamp(cy - found.t, 22, ch - 22) + "px";
    else arrow.style.left = clamp(cx - found.l, 22, cw - 22) + "px";
  }

  function layout() {
    if (!ui) return;
    const step = STEPS[state.i];
    const rect = stepRect(step);
    ui.root.classList.toggle("nospot", !rect);
    if (rect) {
      const PAD = 8;
      Object.assign(ui.spot.style, {
        left: rect.left - PAD + "px", top: rect.top - PAD + "px",
        width: rect.right - rect.left + PAD * 2 + "px", height: rect.bottom - rect.top + PAD * 2 + "px",
        opacity: "1",
      });
    } else {
      ui.spot.style.opacity = "0";
    }
    placeCard(rect, step.side || "bottom");
  }

  function scheduleLayout() {
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(layout);
  }

  function renderCard(step, i) {
    const { body } = ui;
    const nodes = [];

    if (step.welcome) {
      const who = (window.currentUser && window.currentUser.nickname) || "";
      nodes.push(make("h3", "tour-title", who ? `Welcome, ${who}!` : "Welcome!"));
      nodes.push(make("p", "tour-text", "Your account is ready. Let me show you around: posts, stories, messages, your profile, and where to change the colours. It takes less than a minute."));    } else {
      nodes.push(make("p", "tour-step", `Step ${i} of ${STEPS.length - 1}`));      nodes.push(make("h3", "tour-title", step.title));
      nodes.push(make("p", "tour-text", step.text));
    }

    const dots = make("div", "tour-dots");
    for (let n = 0; n < STEPS.length; n++) dots.append(make("i", n === i ? "on" : ""));

    const actions = make("div", "tour-actions");
    const skip = make("button", "tour-skip", i === STEPS.length - 1 ? "" : "Skip");
    skip.type = "button";
    skip.addEventListener("click", () => finish());
    if (i !== STEPS.length - 1) actions.append(skip);

    const right = make("div", "tour-nav");
    if (i > 1) {
      const back = make("button", "tour-btn ghost", "Back");
      back.type = "button";
      back.addEventListener("click", () => go(i - 1));
      right.append(back);
    }
    const last = i === STEPS.length - 1;
    const next = make("button", "tour-btn", step.welcome ? "Show me around" : last ? "Got it!" : "Next");
    next.type = "button";
    next.addEventListener("click", () => (last ? finish() : go(i + 1)));
    right.append(next);
    actions.append(right);

    body.replaceChildren(...nodes, dots, actions);
    return next;
  }

  async function go(i) {
    if (!ui) return;
    const token = ++state.token;      
    state.i = i;
    const step = STEPS[i];

    if (step.prepare) await step.prepare();
    if (step.els) {
      await waitRect(step);
      const first = step.els().find(Boolean) || (step.fallback ? step.fallback().find(Boolean) : null);
      if (first && first.scrollIntoView) first.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (!ui || token !== state.token) return;

    const next = renderCard(step, i);
    layout();
    next.focus({ preventScroll: true });
  }

  function onKey(e) {
    if (!ui) return;
    if (e.key === "Escape") { e.preventDefault(); finish(); }
    else if (e.key === "ArrowRight" && state.i < STEPS.length - 1) { e.preventDefault(); go(state.i + 1); }
    else if (e.key === "ArrowLeft" && state.i > 1) { e.preventDefault(); go(state.i - 1); }
  }

  function finish() {
    if (!ui) return;
    store.set(state.name, "done");
    cancelAnimationFrame(state.raf);
    window.removeEventListener("resize", scheduleLayout);
    window.removeEventListener("scroll", scheduleLayout, true);
    document.removeEventListener("keydown", onKey, true);
    ui.root.remove();
    ui = null;
    state.token++;
  }

  function start() {
    if (ui || !window.currentUser) return;
    state.name = window.currentUser.nickname;
        const small = window.matchMedia("(max-width: 960px)").matches;
    STEPS = ALL_STEPS.filter((s) => !(small && s.desktopOnly));
    ui = build();
    window.addEventListener("resize", scheduleLayout);
    window.addEventListener("scroll", scheduleLayout, true);
    document.addEventListener("keydown", onKey, true);
    go(0);
  }

  function markPending(nickname) { if (nickname) store.set(nickname, "pending"); }

  function maybeStart(user, delay) {
    if (!user || store.get(user.nickname) !== "pending") return;
    setTimeout(() => {
      if (window.currentUser && window.currentUser.nickname === user.nickname) start();
    }, delay || 0);
  }

  const replay = $("tour-btn");
  if (replay) replay.addEventListener("click", start);

  window.Tour = { markPending, maybeStart };
})();