(function () {
  "use strict";
  const { uploadImage } = window.UI;
  const PAGE = 10;
  const S = { me: null, cats: [], gid: null, gc: null, rr: null, cand: null, view: "posts", category: "", reload: null, feed: null };
  let root = null, mainEl = null;

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => c != null && e.append(c instanceof Node ? c : String(c)));
    return e;
  };
  const btn = (text, onclick, cls) => h("button", { type: "button", class: cls || "", onclick }, text);
  const iconBtn = (name, onclick, cls) => h("button", { type: "button", class: "icon-btn " + (cls || ""), title: Icon.label(name), "aria-label": Icon.label(name), onclick }, Icon.node(name));
  const when = (d) => new Date(d).toLocaleString();
  const myId = () => S.me && (S.me.id ?? S.me.user_id);

  async function api(path, method = "GET", body) {
    const res = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    checkIdentity(res);
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    if (method !== "GET" && path.startsWith("/api/groups")) document.dispatchEvent(new CustomEvent("groups:changed"));
    return data;
  }

  let reloading = false;
  function checkIdentity(res) {
    const id = Number(res.headers.get("X-User-ID"));
    if (reloading || !S.me || !id || id === Number(myId())) return;
    reloading = true;
    toast("Another account signed in from this browser. Reloading…", null, true);
    setTimeout(() => location.reload(), 1200);
  }
  window.addEventListener("focus", () => {
    if (S.me && !reloading) fetch("/api/me", { cache: "no-store" }).then((res) => {
      if (res.status === 401 && !reloading) { reloading = true; location.reload(); } else checkIdentity(res);
    }).catch(() => {});
  });
  async function guard(fn) {
    try { return await fn(); } catch (e) { toast(e.message, null, true); return null; }
  }

  function toast(text, onClick, isError) {
    let box = $("fm-toasts");
    if (!box) { box = h("div", { id: "fm-toasts" }); document.body.append(box); }
    const t = h("div", { class: "fm-toast" + (isError ? " err" : "") }, text);
    if (onClick) { t.classList.add("click"); t.addEventListener("click", () => { onClick(); t.remove(); }); }
    box.append(t);
    (document.querySelector("dialog[open]") || document.body).append(box); 
    setTimeout(() => t.remove(), 6000);
  }

  function start(user) {
    stop();
    S.me = user; reloading = false;
    root = $("feed");
    mainEl = h("div", { id: "fm-main" });
    root.replaceChildren(
      h("nav", { class: "fm-nav" }, btn("Posts", () => showView("posts"))),
      mainEl
    );
    guard(async () => { S.cats = await api("/api/categories"); }).then(() => { drawCategories(); showView("posts"); });
  }

  function registry() {
    const map = new Map();
    const all = (id) => (map.get(id) || []).filter((x) => x.node.isConnected);
    return { all, add: (id, entry) => map.set(id, [...all(id), entry]), clear: () => map.clear() };
  }
  const livePosts = registry(), liveComments = registry(), liveBars = registry();
  const deletedByMe = new Set(); 
  function stop() {
    livePosts.clear(); liveComments.clear(); liveBars.clear(); clearTypers(); deletedByMe.clear(); newPics.clear(); S.feed = null;
    const ng = $("gp-newgroup"); if (ng) ng.remove();
    S.me = null; S.gid = null; S.gc = null; S.cand = null;
    const center = $("center"); if (center) delete center.dataset.section;
    if (root) root.replaceChildren();
    const t = $("fm-toasts"); if (t) t.remove();
    root = mainEl = null;
  }

  const TAB_COLOURS = ["--blue", "--pink-soft", "--peach", "--mint", "--butter"];
  const tabColour = (i) => {
    const base = `var(${TAB_COLOURS[i % TAB_COLOURS.length]})`, round = Math.floor(i / TAB_COLOURS.length);
    return round === 0 ? base : `color-mix(in srgb, ${base} ${Math.max(55, 100 - round * 15)}%, var(--pink))`;
  };
  function drawCategories() {
    $("side-cats").replaceChildren(...S.cats.map((c, i) =>
      h("button", { type: "button", "data-cat": c.id, style: `--tab: ${tabColour(i)}` }, c.name)));
  }
  function pickCategory(id) {
    S.category = id;
    if (window.Chat) window.Chat.close();
    if (window.Profile) window.Profile.close();
    if (S.view !== "posts") showView("posts");
    else if (S.reload) S.reload(); 
  }

  function markSection(v) {
    const c = $("center");
    if (c) { c.dataset.section = v === "posts" ? "posts" : "groups"; c.classList.toggle("in-group", v === "group"); }
    const sc = $("side-cats"); if (sc) sc.classList.toggle("hidden", v !== "posts");
    document.dispatchEvent(new CustomEvent("forum:view", { detail: { view: v, group: S.gid } }));
  }
  function showView(v, opts) {
    const create = v === "groups" && opts && opts.create;
    if (v === "groups") v = "posts"; 
    S.gid = null; S.gc = null; S.rr = null; S.cand = null; S.det = null; S.view = v;
    if (root) root.classList.remove("gc-feed"); 
    markSection(v);
    document.querySelectorAll(".fm-nav button").forEach((b) => b.classList.toggle("active", b.textContent.toLowerCase() === (v === "posts" ? "posts" : "groups")));
    postsView();
    if (create) newGroupDialog();
  }

  function postsView() {
    let loaded = 0, latest = 0; 
    const list = h("div");
    const more = btn("Load more posts", () => load(false), "hidden");
    const picks = h("div", { class: "fm-cats" }, S.cats.map((c) =>
      h("label", {}, h("input", { type: "checkbox", value: c.id }), " " + c.name)));
    const MAX_IMAGES = 4;
    let files = [];
    const previews = h("div", { class: "fm-previews" });
    const fileInput = h("input", { type: "file", accept: "image/jpeg,image/png,image/gif,image/webp", multiple: true, class: "hidden",
      onchange: () => {
        for (const f of fileInput.files) {
          if (files.length >= MAX_IMAGES) { toast(`At most ${MAX_IMAGES} images per post`, null, true); break; }
          if (f.size > 5 << 20) { toast(`${f.name} is larger than 5 MB`, null, true); continue; }
          files.push(f);
        }
        fileInput.value = "";
        renderPreviews();
      } });
    function renderPreviews() {
      previews.replaceChildren(...files.map((f, i) => {
        const url = URL.createObjectURL(f);
        return h("div", { class: "fm-preview" },
          h("img", { src: url, alt: f.name, onload: () => URL.revokeObjectURL(url) }),
          h("button", { type: "button", class: "x", title: "Remove", onclick: () => { files.splice(i, 1); renderPreviews(); } }, "×"));
      }));
    }
    const submitBtn = h("button", { type: "submit" }, "Publish");
    const form = h("form", { class: "fm-form fm-col fm-new-post", onsubmit: async (e) => {
      e.preventDefault();
      const categories = [...picks.querySelectorAll("input:checked")].map((i) => Number(i.value));
      submitBtn.disabled = true;
      const post = await guard(async () => {
        const images = await Promise.all(files.map(uploadImage));
        return api("/api/posts", "POST", {
          title: form.elements.title.value.trim(), content: form.elements.content.value.trim(), categories, images });
      });
      submitBtn.disabled = false;
      if (!post) return;
      form.reset(); files = []; renderPreviews();
      dlg.close();
      toast("Post published");
      const empty = list.querySelector(":scope > p.fm-meta"); if (empty) empty.remove(); 
      if (!S.category || (post.categories || []).some((c) => String(c.id) === String(S.category))) { list.prepend(postCard(post)); loaded++; }
    } },
      h("div", { class: "fm-compose-head" },
        h("h3", {}, "New post"),
        h("button", { type: "button", class: "x", title: "Close", "aria-label": "Close", onclick: () => dlg.close() }, "×")),
      h("input", { name: "title", placeholder: "Title", required: true, maxlength: "120" }),
      h("textarea", { name: "content", placeholder: "What's on your mind?", required: true, rows: "3" }),
      picks,
      h("div", { class: "fm-attach" }, btn("📎 Add images", () => fileInput.click()), fileInput),
      previews, submitBtn);
    const dlg = h("dialog", { class: "fm-compose fm-post-dialog", "aria-label": "New post",
      onclick: (e) => { if (e.target === dlg) dlg.close(); }, 
      onclose: () => { const box = $("fm-toasts"); if (box) document.body.append(box); } }, form);

    async function load(reset) {
      if (reset) { latest++; loaded = 0; list.replaceChildren(); more.classList.add("hidden"); }
      const request = latest;
      const q = `limit=${PAGE}&offset=${loaded}` + (S.category ? `&category=${encodeURIComponent(S.category)}` : "");
      const rows = await guard(() => api("/api/posts?" + q));
      if (!rows || request !== latest) return;
      rows.forEach((p) => list.append(postCard(p)));
      loaded += rows.length;
      more.classList.toggle("hidden", rows.length < PAGE);
      if (reset && !rows.length) list.append(h("p", { class: "fm-meta" }, "No posts yet."));
    }
    S.feed = (post) => {
      if (S.category && !(post.categories || []).some((c) => String(c.id) === String(S.category))) return;
      if (list.querySelector(`[data-post-id="${post.id}"]`)) return;
      const empty = list.querySelector(":scope > p.fm-meta"); if (empty) empty.remove(); 
      const card = postCard(post);
      card.classList.add("fm-new");
      list.prepend(card); loaded++;
    };
    S.reload = () => load(true); 
    mainEl.replaceChildren(
      h("div", { class: "fm-bar" }, h("h3", {}, "Posts"), btn("+ New post", newPost, "gp-btn gp-primary fm-newpost")),
      list, more, dlg);
    load(true);
  }

  const REACTIONS = Emoji.LIST;

  function reactionBar(item, url) {
    const bar = h("div", { class: "fm-reactions" });
    let picking = false, busy = false;
    async function react(emoji) {
      if (busy) return;
      busy = true;
      const same = item.my_reaction === emoji; 
      const res = await guard(() => api(url, same ? "DELETE" : "POST", same ? undefined : { emoji }));
      busy = false;
      if (!res) return;
      item.reactions = res.reactions || {};
      item.my_reaction = res.my_reaction || "";
      picking = false;
      draw();
    }
    function draw() {
      const chips = Object.entries(item.reactions || {}).filter(([, n]) => n > 0).map(([emoji, n]) =>
        h("button", { type: "button", class: "fm-react" + (item.my_reaction === emoji ? " mine" : ""),
          title: item.my_reaction === emoji ? "Remove your reaction" : "React with " + Emoji.label(emoji), "aria-label": `${Emoji.label(emoji)} ${n}`,
          onclick: () => react(emoji) }, Emoji.node(emoji), h("span", { class: "reaction-count" }, n)));
      const add = h("button", { type: "button", class: "fm-react add", title: "Add a reaction", "aria-label": "Add a reaction",
        "aria-expanded": String(picking), onclick: () => { picking = !picking; draw(); } }, Emoji.node("😮"), "+");
      const picker = picking
        ? h("span", { class: "fm-picker" }, REACTIONS.map((e) =>
            h("button", { type: "button", class: "fm-react" + (item.my_reaction === e ? " mine" : ""), title: Emoji.label(e),
              "aria-label": Emoji.label(e), onclick: () => react(e) }, Emoji.node(e))))
        : null;
      bar.replaceChildren(...[...chips, add, picker].filter(Boolean));
    }
    draw();
    liveBars.add((url.includes("/comments/") ? "comment:" : "post:") + item.id, { node: bar, item, draw: () => { picking = false; draw(); } });
    return bar;
  }

  const newPics = new Map(); 
  function pfp(item) {     
    const url = newPics.has(item.user_id) ? newPics.get(item.user_id) : item.avatar;
    const pic = window.Chat.avatar({ id: item.user_id, nickname: item.nickname, avatar: url }, false); 
    pic.classList.add("fm-pfp");
    pic.dataset.user = item.user_id;
    pic.dataset.name = item.nickname;
    pic.setAttribute("aria-hidden", "true"); 
    return pic;
  }
  function onAvatar(p) {
    newPics.set(p.user_id, p.avatar || "");
    document.querySelectorAll(`.fm-pfp[data-user="${Number(p.user_id)}"]`).forEach((old) =>
      old.replaceWith(pfp({ user_id: p.user_id, nickname: old.dataset.name })));
  }

  function postCard(p) {
    const card = h("article", { class: "fm-card" });
    const live = {
      node: card, p, label: () => label(),
      comments: null,
      patch(fields) { Object.assign(p, fields); if (!card.querySelector(":scope > .fm-edit")) draw(); },
    };
    const box = h("div", { class: "fm-comments hidden" });
    const toggle = btn("", () => {
      box.classList.toggle("hidden");
      if (!box.dataset.ready) { box.dataset.ready = "1"; box.append(commentsBox(p, label, live)); }
    }, "link");
    const label = () => { toggle.textContent = `Comments (${p.comment_count || 0})`; };
    label();

    function draw() {
      const mine = p.user_id === myId();
      card.replaceChildren(
        h("div", { class: "fm-author" }, pfp(p),
          h("div", {},
            h("strong", {}, p.nickname),
            h("div", { class: "fm-meta" }, when(p.created_at),
              p.edited_at ? h("em", { class: "fm-edited", title: `Edited ${when(p.edited_at)}` }, " (edited)") : null))),
        h("h4", {}, p.title),
        h("div", { class: "fm-meta" }, (p.categories || []).map((c) => h("span", { class: "fm-chip" }, c.name))),
        h("p", { class: "fm-body" }, p.content),
        (p.images || []).length
          ? h("div", { class: "fm-images" }, p.images.map((u) => h("img", { src: u, alt: "Post image", loading: "lazy" })))
          : "",
        h("div", { class: "fm-item-actions" },
          reactionBar(p, `/api/posts/${p.id}/reactions`),
          mine ? h("span", { class: "fm-owner-actions" }, iconBtn("edit", edit, "link"), iconBtn("delete", remove, "link danger")) : null),
        toggle, box);
    }

    function edit() {
      const title = h("input", { name: "title", value: p.title, required: true, maxlength: "150", placeholder: "Title" });
      const content = h("textarea", { name: "content", rows: "4", required: true, maxlength: "5000", placeholder: "What's on your mind?" }, p.content);
      const save = h("button", { type: "submit" }, "Save");
      const form = h("form", { class: "fm-form fm-col fm-edit", onsubmit: async (e) => {
        e.preventDefault();
        save.disabled = true;
        const u = await guard(() => api(`/api/posts/${p.id}`, "PUT", { title: title.value.trim(), content: content.value.trim() }));
        save.disabled = false;
        if (!u) return;
        Object.assign(p, { title: u.title, content: u.content, edited_at: u.edited_at });
        draw();
      } }, title, content, h("div", { class: "fm-edit-actions" }, btn("Cancel", draw, "link"), save));
      card.replaceChildren(form, toggle, box);
      title.focus();
    }

    async function remove() {
      if (!(await Dialog.confirm("Its comments and reactions will be deleted too.", { title: "Delete post?", okText: "Delete" }))) return;
      deletedByMe.add("post:" + p.id);
      if (await guard(() => api(`/api/posts/${p.id}`, "DELETE"))) { card.remove(); toast("Post deleted"); }
      else deletedByMe.delete("post:" + p.id);
    }

    draw();
    card.dataset.postId = p.id;
    card.addEventListener("click", (e) => {
      if (e.target.closest("a, button, form, .fm-images, .fm-comments, .fm-item-actions") || String(window.getSelection())) return;
      toggle.click();
    });
    livePosts.add(p.id, live);
    return card;
  }

  function commentEl(c, onDeleted) {
    const el = h("div", { class: "fm-comment" });

    function draw() {
      const mine = c.user_id === myId();
      el.replaceChildren(pfp(c), h("div", { class: "fm-comment-main" },
        h("strong", {}, c.nickname), " ",
        h("span", { class: "fm-meta" }, when(c.created_at), c.edited_at ? h("em", { class: "fm-edited", title: `Edited ${when(c.edited_at)}` }, " · edited") : null),
        h("p", {}, c.content),
        h("div", { class: "fm-item-actions" },
          reactionBar(c, `/api/comments/${c.id}/reactions`),
          mine ? h("span", { class: "fm-owner-actions" }, iconBtn("edit", edit, "link"), iconBtn("delete", remove, "link danger")) : null)));
    }

    function edit() {
      const input = h("input", { name: "content", value: c.content, required: true, maxlength: "1000" });
      const save = h("button", { type: "submit" }, "Save");
      const form = h("form", { class: "fm-form fm-edit", onsubmit: async (e) => {
        e.preventDefault();
        const content = input.value.trim();
        if (!content) return;
        save.disabled = true;
        const u = await guard(() => api(`/api/comments/${c.id}`, "PUT", { content }));
        save.disabled = false;
        if (!u) return;
        Object.assign(c, { content: u.content, edited_at: u.edited_at });
        draw();
      } }, input, save, btn("Cancel", draw, "link"));
      el.replaceChildren(pfp(c), h("div", { class: "fm-comment-main" }, h("strong", {}, c.nickname), form));
      input.focus();
    }

    async function remove() {
      if (!(await Dialog.confirm("This comment will be removed.", { title: "Delete comment?", okText: "Delete" }))) return;
      deletedByMe.add("comment:" + c.id);
      if (await guard(() => api(`/api/comments/${c.id}`, "DELETE"))) { el.remove(); onDeleted(); }
      else deletedByMe.delete("comment:" + c.id);
    }

    draw();
    el.dataset.commentId = c.id;
    liveComments.add(c.id, {
      node: el,
      patch(fields) { Object.assign(c, fields); if (!el.querySelector(".fm-edit")) draw(); },
    });
    return el;
  }

  function commentsBox(p, relabel, live) {
    let loaded = 0;
    const list = h("div");
    const more = btn("Load more comments", load, "hidden");
    const find = (id) => list.querySelector(`[data-comment-id="${Number(id)}"]`);
    const gone = () => { p.comment_count = Math.max(0, (p.comment_count || 0) - 1); loaded = Math.max(0, loaded - 1); relabel(); };
    const form = h("form", { class: "fm-form", onsubmit: async (e) => {
      e.preventDefault();
      const content = form.elements.content.value.trim();
      if (!content) return;
      const c = await guard(() => api(`/api/posts/${p.id}/comments`, "POST", { content }));
      if (!c) return;
      form.reset();
      p.comment_count = (p.comment_count || 0) + 1; relabel();
      if (more.classList.contains("hidden")) { list.append(commentEl(c, gone)); loaded++; }
      else toast("Comment added");
    } },
      h("input", { name: "content", placeholder: "Write a comment", required: true, maxlength: "1000" }),
      h("button", { type: "submit" }, "Comment"));
    async function load() {
      const rows = await guard(() => api(`/api/posts/${p.id}/comments?limit=${PAGE}&offset=${loaded}`));
      if (!rows) return;
      rows.forEach((c) => { if (!find(c.id)) list.append(commentEl(c, gone)); }); 
      loaded += rows.length;
      more.classList.toggle("hidden", rows.length < PAGE);
    }
    load();
    live.comments = {
      add(c) {
        if (!more.classList.contains("hidden") || find(c.id)) return;
        list.append(commentEl({ ...c }, gone)); loaded++;
      },
      remove(id) { const el = find(id); if (el) { el.remove(); gone(); } return !!el; },
    };
    return h("div", {}, list, more, form);
  }

  // ---------- groups ----------
  const initial = (s) => (s || "?").trim().charAt(0).toUpperCase();
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const shortTime = (d) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const shortDay = (d) => new Date(d).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const msgTime = (d) => {
    const t = new Date(d);
    return t.toDateString() === new Date().toDateString() ? shortTime(t) : `${shortDay(t)}, ${shortTime(t)}`;
  };
  const emptyState = (icon, title, text) => h("div", { class: "gp-empty" },
    h("div", { class: "gp-empty-icon", "aria-hidden": "true" }, icon), h("strong", {}, title), text ? h("span", {}, text) : null);

  function newGroupDialog() {
    let dlg = $("gp-newgroup");
    if (!dlg) {
      const createBtn = h("button", { type: "submit" }, "Create group");
      const form = h("form", { class: "fm-form fm-col", onsubmit: async (e) => {
        e.preventDefault();
        const name = form.elements.name.value.trim();
        if (!name) return;
        createBtn.disabled = true; 
        const g = await guard(() => api("/api/groups", "POST", { name, description: form.elements.description.value.trim() }));
        createBtn.disabled = false;
        if (!g) return;
        dlg.close();
        openGroup(g.id);
      } },
        h("div", { class: "fm-compose-head" },
          h("h3", {}, "New group"),
          h("button", { type: "button", class: "x", title: "Close", "aria-label": "Close", onclick: () => dlg.close() }, "×")),
        h("input", { name: "name", placeholder: "Group name", required: true, maxlength: "50" }),
        h("input", { name: "description", placeholder: "What is this group about? (optional)", maxlength: "200" }),
        h("div", { class: "gp-form-actions" }, btn("Cancel", () => dlg.close(), "link"), createBtn));
      dlg = h("dialog", { id: "gp-newgroup", class: "fm-compose gp-compose" }, form);
      dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); 
      dlg.addEventListener("close", () => form.reset());
      document.body.append(dlg);
    }
    if (!dlg.open) dlg.showModal();
    dlg.querySelector("input[name=name]").focus();
  }

  function joinControl(g, refresh) {
    if (g.has_requested) {
      return h("span", { class: "fm-pending" },
        h("span", { class: "gp-badge wait" }, "Request sent"),
        btn("Cancel", async () => {
          if (await guard(() => api(`/api/groups/${g.id}/join`, "DELETE"))) refresh();
        }, "link"));
    }
    return btn("Request to join", async () => {
      if (await guard(() => api(`/api/groups/${g.id}/join`, "POST"))) {
        toast("Request sent. The admin has to approve it.");
        refresh();
      }
    }, "gp-btn gp-primary");
  }

  async function openGroup(id) {
    const g = await guard(() => api(`/api/groups/${id}`));
    if (!g) return;
    S.gid = id; S.gc = null; S.rr = null; S.cand = null; S.view = "group";
    if (root) root.classList.remove("gc-feed");
    markSection("group");
    const admin = g.role === "admin";
    const back = btn("← Back", () => showView("posts"), "link gp-back");

    const badges = h("div", { class: "gp-badges" },
      admin ? h("span", { class: "gp-badge admin" }, "★ Admin") : g.is_member ? h("span", { class: "gp-badge member" }, "Member") : null,
      h("span", { class: "gp-stat" }, plural(g.member_count, "member")),
      g.admin ? h("span", { class: "gp-stat" }, `Admin: ${g.admin}`) : null,
      g.created_at ? h("span", { class: "gp-stat" }, `Created ${shortDay(g.created_at)}`) : null);
    const title = h("div", { class: "gp-hero-text" }, h("h3", {}, g.name),
      h("p", { class: "gp-desc" + (g.description ? "" : " none") }, g.description || "No description yet."), badges);
    const actions = h("div", { class: "gp-hero-actions" });
    const hero = h("header", { class: "gp-hero" }, title, actions);

    if (!g.is_member) {
      const pending = g.has_requested;
      const top = h("div", { class: "profile-top" }, btn("← Back", () => showView("posts"), "back-btn"),
        h("span", { class: "page-date" }, g.created_at ? `Created ${shortDay(g.created_at)}` : ""));
      const heroCard = h("div", { class: "profile-hero" },
        h("div", { class: "profile-pic-wrap" }, h("span", { class: "profile-pic" },
          h("span", { class: `avatar big av${(id % 6) + 1}`, "aria-hidden": "true" }, initial(g.name)))),
        h("div", { class: "profile-who" },
          h("h2", { class: "profile-name" }, g.name),
          h("span", { class: "gd-chips" },
            h("span", { class: "gp-badge " + (pending ? "wait" : "") + (pending ? "" : "gd-guest") }, pending ? "Request sent" : "Not a member"),
            h("span", { class: "gp-stat" }, plural(g.member_count, "member"))),
          h("p", { class: "profile-full" }, g.description || "No description yet."),
          h("div", { class: "profile-actions" }, joinControl(g, () => openGroup(id)))));
      const about = [
        ["who we are", [["group", g.name], ["admin", g.admin || "-"], ["created", g.created_at ? shortDay(g.created_at) : "-"]]],
        ["the basics", [["members", g.member_count], ["your role", pending ? "Waiting for approval" : "Not a member yet"], ["chat", "members only"]]],
      ];
      const card = h("section", { class: "profile-me" },
        h("div", { class: "me-head" }, h("span", { class: "me-spark" }, "✦"), h("h3", { class: "me-title" }, "a little bit about this group ♥"), h("span", { class: "me-spark" }, "✦")),
        h("div", { class: "me-grid" },
          about.map(([title, items], i) => h("div", { class: "me-sec s" + (i + 1) }, h("h4", { class: "me-h" }, title),
            h("ul", { class: "me-list" }, items.map(([k, v]) => h("li", {}, h("span", { class: "me-k" }, k + ": "), h("span", { class: "me-v" }, String(v))))))),
          h("div", { class: "me-sec s3" }, h("h4", { class: "me-h" }, "what we're about"),
            h("ul", { class: "me-list" }, h("li", {}, h("span", { class: "me-v" }, g.description || "no description yet"))))),
        h("span", { class: "me-doodle d1" }, "♡"), h("span", { class: "me-doodle d2" }, "✦"), h("span", { class: "me-doodle d3" }, "✿"));
      const locked = h("section", { class: "profile-section gd-section" },
        h("h3", { class: "profile-h" }, "Members & chat"),
        h("div", { class: "gd-card gd-locked" },
          h("span", { class: "gd-lock", "aria-hidden": "true" }, "🔒"),
          h("strong", {}, "Members only"),
          h("span", { class: "fm-meta" }, pending
            ? "Your request is waiting for the admin. You'll see the members and the chat once it is approved."
            : "Send a request to join. Once the admin approves it you can see the members and write in the group chat.")));
      mainEl.replaceChildren(h("div", { class: "gd-page" }, top, h("h2", { class: "profile-title" }, "Group Details"), heroCard, card, locked));
      return;
    }

    const editForm = h("form", { class: "fm-form fm-col gp-form hidden", onsubmit: async (e) => {
      e.preventDefault();
      const name = editForm.elements.name.value.trim();
      if (!name) return;
      if (await guard(() => api(`/api/groups/${id}`, "PUT", { name, description: editForm.elements.description.value.trim() }))) openGroup(id);
    } },
      h("h3", {}, "Edit group"),
      h("input", { name: "name", value: g.name, placeholder: "Group name", required: true, maxlength: "50" }),
      h("input", { name: "description", value: g.description || "", placeholder: "Description", maxlength: "200" }),
      h("div", { class: "gp-form-actions" },
        btn("Cancel", () => editForm.classList.add("hidden"), "link"),
        h("button", { type: "submit" }, "Save changes")));

    const detailsBtn = btn("Details", () => setDetails(details.classList.contains("hidden")), "gp-btn gc-details-btn");

    const members = h("section", { class: "profile-section gd-section" },
      h("h3", { class: "profile-h" }, "Members ", h("span", { class: "gp-count" }, String((g.members || []).length))),
      h("div", { class: "gd-members" }, (g.members || []).map((m) =>
        h("div", { class: "gd-member" + (m.role === "admin" ? " is-admin" : "") },
          pfp(m),
          h("span", { class: "gd-member-who" },
            h("strong", {}, m.nickname, m.user_id === myId() ? h("em", {}, " (you)") : null),
            h("span", { class: "fm-meta" }, m.role === "admin" ? "★ group admin" : m.joined_at ? `joined ${shortDay(m.joined_at)}` : "member")),
          admin && m.user_id !== myId() ? btn("×", async () => {
            if ((await Dialog.confirm(`${m.nickname} will be removed from the group.`, { title: "Remove member?", okText: "Remove" })) && await guard(() => api(`/api/groups/${id}/members/${m.user_id}`, "DELETE"))) openGroup(id);
          }, "x") : null))));

    const reqBox = h("section", { class: "profile-section gd-section gd-requests hidden" });
    async function loadRequests() {
      const rows = await guard(() => api(`/api/groups/${id}/requests`));
      if (!rows || S.gid !== id) return;
      reqBox.classList.toggle("hidden", !rows.length);
      detailsBtn.classList.toggle("has-req", rows.length > 0);
      if (!rows.length) { reqBox.replaceChildren(); return; }
      reqBox.replaceChildren(h("h3", { class: "profile-h" }, "Join requests ", h("span", { class: "gp-count alert" }, String(rows.length))), ...rows.map((r) =>
        h("div", { class: "gp-request gd-request" },
          pfp(r),
          h("span", { class: "gp-request-who" }, h("strong", {}, r.nickname), h("span", { class: "fm-meta" }, `asked ${when(r.created_at)}`)),
          h("span", { class: "fm-actions" },
            btn("Approve", async () => {
              if (await guard(() => api(`/api/groups/${id}/requests/${r.user_id}/approve`, "POST"))) openGroup(id);
            }, "gp-btn gp-primary"),
            btn("Reject", async () => {
              if (await guard(() => api(`/api/groups/${id}/requests/${r.user_id}`, "DELETE"))) loadRequests();
            }, "gp-btn danger")))));
    }

    const addBox = h("section", { class: "profile-section gd-section fm-add" });
    if (admin) {
      const c = S.cand = { groupId: id, users: [], selected: null, open: false, hi: 0,
        inGroup: new Set((g.members || []).map((m) => m.user_id)) };
      c.input = h("input", { type: "text", class: "fm-search", placeholder: "Search or pick a user…", autocomplete: "off",
        role: "combobox", "aria-expanded": "false", "aria-label": "Search users to add",
        onfocus: () => { c.open = true; renderCandidates(); },
        onclick: () => { if (!c.open) { c.open = true; renderCandidates(); } },
        oninput: () => { c.selected = null; c.open = true; c.hi = 0; renderCandidates(); },
        onkeydown: (e) => {
          const items = candFiltered();
          if (e.key === "ArrowDown") { e.preventDefault(); c.open = true; c.hi = Math.min(c.hi + 1, items.length - 1); renderCandidates(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); c.hi = Math.max(c.hi - 1, 0); renderCandidates(); }
          else if (e.key === "Escape") { c.open = false; renderCandidates(); }
          else if (e.key === "Enter") {
            e.preventDefault();
            if (c.open && items[c.hi]) pickCandidate(items[c.hi].id);
            else addSelected();
          }
        } });
      c.list = h("div", { class: "fm-dropdown hidden", role: "listbox" });
      const caret = btn("▾", () => { c.open = !c.open; if (c.open) c.input.focus(); renderCandidates(); }, "link fm-caret");
      caret.setAttribute("aria-label", "Show all users");
      c.wrap = h("div", { class: "fm-combo" }, c.input, caret, c.list);
      const addBtn = btn("Add to group", addSelected, "gp-btn gp-primary");
      addBox.append(h("h3", { class: "profile-h" }, "Add people"), h("div", { class: "gd-card" }, h("div", { class: "fm-addrow" }, c.wrap, addBtn)));
      renderCandidates();
      requestCandidates();
      S.rr = loadRequests;
      loadRequests();
    }

    let chatHead;
    const body = h("div", { class: "gc-pane" });
    const gdTop = h("div", { class: "profile-top" }, btn("← Back to chat", () => setDetails(false), "back-btn"),
      h("span", { class: "page-date" }, g.created_at ? `Created ${shortDay(g.created_at)}` : ""));
    const gdActions = h("div", { class: "profile-actions" },
      admin ? btn("Edit group", () => { editForm.classList.toggle("hidden"); if (!editForm.classList.contains("hidden")) editForm.elements.name.focus(); }, "back-btn") : null,
      admin ? btn("Delete group", async () => {
          if ((await Dialog.confirm("The group, its members and its chat will be deleted for everyone.", { title: "Delete group?", okText: "Delete" })) && await guard(() => api(`/api/groups/${id}`, "DELETE"))) showView("posts");
        }, "back-btn danger")
        : btn("Leave group", async () => {
          if ((await Dialog.confirm("You will have to ask the admin again to rejoin.", { title: "Leave group?", okText: "Leave" })) && await guard(() => api(`/api/groups/${id}/leave`, "POST"))) showView("posts");
        }, "back-btn danger"));
    const gdHero = h("div", { class: "profile-hero" },
      h("div", { class: "profile-pic-wrap" }, h("span", { class: "profile-pic" },
        h("span", { class: `avatar big av${(id % 6) + 1}`, "aria-hidden": "true" }, initial(g.name)))),
      h("div", { class: "profile-who" },
        h("h2", { class: "profile-name" }, g.name),
        h("span", { class: "gd-chips" },
          h("span", { class: "gp-badge " + (admin ? "admin" : "member") }, admin ? "★ Admin" : "Member"),
          h("span", { class: "gp-stat" }, plural(g.member_count, "member"))),
        h("p", { class: "profile-full" }, g.description || "No description yet."),
        gdActions));
    const journal = [
      ["who we are", [["group", g.name], ["admin", g.admin || "-"], ["created", g.created_at ? shortDay(g.created_at) : "-"]]],
      ["the basics", [["members", g.member_count], ["your role", admin ? "Admin" : "Member"], ["chat", "open to all members"]]],
    ];
    const gdMe = h("section", { class: "profile-me" },
      h("div", { class: "me-head" }, h("span", { class: "me-spark" }, "✦"), h("h3", { class: "me-title" }, "a little bit about this group ♥"), h("span", { class: "me-spark" }, "✦")),
      h("div", { class: "me-grid" },
        journal.map(([title, items], i) => h("div", { class: "me-sec s" + (i + 1) }, h("h4", { class: "me-h" }, title),
          h("ul", { class: "me-list" }, items.map(([k, v]) => h("li", {}, h("span", { class: "me-k" }, k + ": "), h("span", { class: "me-v" }, String(v))))))),
        h("div", { class: "me-sec s3" }, h("h4", { class: "me-h" }, "what we're about"),
          h("ul", { class: "me-list" }, h("li", {}, h("span", { class: "me-v" }, g.description || "no description yet"))))),
      h("span", { class: "me-doodle d1" }, "♡"), h("span", { class: "me-doodle d2" }, "✦"), h("span", { class: "me-doodle d3" }, "✿"));
    const details = h("div", { class: "gc-details gd-page hidden" }, gdTop, h("h2", { class: "profile-title" }, "Group Details"),
      gdHero, editForm, gdMe, reqBox, members, admin ? addBox : null);
    mainEl.replaceChildren(
      chatHead = h("div", { class: "chat-head" },
        btn("←", () => showView("posts"), "gp-btn gc-arrow"),
        h("div", { class: "chat-who" }, h("strong", {}, g.name), h("span", { class: "gc-sub" }, plural(g.member_count, "member"))),
        detailsBtn),
      body, details);
    root.classList.add("gc-feed");
    function setDetails(show) {
      S.det = show ? id : null;
      details.classList.toggle("hidden", !show);
      body.classList.toggle("hidden", show);
      detailsBtn.textContent = show ? "Chat" : "Details";
      chatHead.classList.toggle("hidden", show); 
    }
    setDetails(S.det === id); 
    S.gc = null;
    groupChat(id, body);
  }

  function groupChat(id, body) {
    const log = h("div", { class: "gc-messages" });
    const older = btn("Load older messages", loadOlder, "link gp-older hidden");
    const gc = S.gc = { groupId: id, log, loaded: 0 };
    const input = h("input", { name: "content", placeholder: "Write a line...", maxlength: "1000", autocomplete: "off", required: true });
    const form = h("form", { class: "gc-form", onsubmit: (e) => {
      e.preventDefault();
      const content = input.value.trim();
      if (!content) return;
      if (!window.Chat.send("group_message", { group_id: id, content })) return toast("Connection lost, try again", null, true);
      input.value = "";
    } }, input, h("button", { type: "submit", "aria-label": "Send" }, "→"));
    const clearEmpty = () => { const e = log.querySelector(".gp-empty"); if (e) e.remove(); };
    const msgEl = (m) => {
      const mine = m.sender_id === myId();
      return h("div", { class: "msg" + (mine ? " mine" : "") },
        pfp({ user_id: m.sender_id, nickname: m.sender, avatar: m.avatar }),
        h("div", { class: "msg-meta" }, h("span", { class: "msg-who" }, m.sender), h("time", {}, msgTime(m.created_at))),
        h("div", { class: "msg-body" }, m.content));
    };
    gc.ids = new Set(); 
    gc.add = (m) => { 
      if (gc.ids.has(m.id)) return;
      clearEmpty();
      gc.ids.add(m.id); gc.loaded = gc.ids.size;
      log.append(msgEl(m)); log.scrollTop = log.scrollHeight;
    };
    let loading = false;
    async function loadOlder(first) { 
      if (loading) return;
      loading = true;
      try { await loadPage(first); } finally { loading = false; }
    }
    async function loadPage(first) {
      const rows = await guard(() => api(`/api/groups/${id}/messages?limit=${PAGE * 3}&offset=${gc.ids.size}`));
      if (!rows || S.gc !== gc) return;
      const prev = log.scrollHeight;
      rows.forEach((m) => {
        if (gc.ids.has(m.id)) return;
        clearEmpty();
        gc.ids.add(m.id);
        log.prepend(msgEl(m));
      });
      gc.loaded = gc.ids.size;
      if (!gc.ids.size && !log.querySelector(".gp-empty")) log.append(emptyState("✉", "No messages yet", "Say hi to start the conversation."));
      older.classList.toggle("hidden", rows.length < PAGE * 3);
      log.scrollTop = first === true ? log.scrollHeight : log.scrollHeight - prev;
    }
    log.addEventListener("scroll", () => { 
      if (log.scrollTop < 40 && !older.classList.contains("hidden")) loadOlder(false);
    }, { passive: true });
    body.replaceChildren(older, log, form);
    loadOlder(true);
  }

  // ---------- real-time posts / comments / reactions (via chat.js socket) ----------
  function liveEvents() {
    if (!window.Chat || !window.Chat.on || liveEvents.done) return;
    liveEvents.done = true;
    const on = (type, fn) => window.Chat.on(type, (p) => { if (S.me && p) { try { fn(p); } catch (e) { console.error("live " + type, e); } } });

    on("post_new", (post) => {
      if (post.user_id === myId() || !S.feed || S.view !== "posts") return; 
      post.reactions = post.reactions || {}; post.images = post.images || []; post.categories = post.categories || [];
      S.feed(post);
    });
    on("avatar", onAvatar);
    on("post_updated", (d) => livePosts.all(d.id).forEach((l) => l.patch({ title: d.title, content: d.content, edited_at: d.edited_at })));
    on("post_deleted", (d) => {
      deletedByMe.delete("post:" + d.id);
      livePosts.all(d.id).forEach((l) => l.node.remove());
    });
    on("comment_new", (c) => {
      if (c.user_id === myId()) return;
      c.reactions = c.reactions || {};
      livePosts.all(c.post_id).forEach((l) => {
        l.p.comment_count = (l.p.comment_count || 0) + 1; l.label();
        if (l.comments) l.comments.add(c);
      });
    });
    on("comment_updated", (d) => liveComments.all(d.id).forEach((l) => l.patch({ content: d.content, edited_at: d.edited_at })));
    on("comment_deleted", (d) => {
      if (deletedByMe.delete("comment:" + d.id)) return;
      livePosts.all(d.post_id).forEach((l) => {
        if (l.comments && l.comments.remove(d.id)) return; 
        l.p.comment_count = Math.max(0, (l.p.comment_count || 0) - 1); l.label();
      });
    });
    on("item_reactions", (d) => {
      if (d.actor_id === myId()) return;
      liveBars.all(d.kind + ":" + d.id).forEach((b) => {
        b.item.reactions = d.reactions || {}; 
        b.draw();
      });
    });
    window.Chat.on("open", () => { newPics.clear(); if (S.me && S.view === "posts" && S.reload) S.reload(); });
  }

  // ---------- real-time events (via chat.js socket) ----------
  function onNotification(n) {
    if (!S.me || !n || n.actor_id === myId()) return;
    if (n.kind === "new_post") {
      toast(`${n.nickname} published "${n.title}"`, () => showView("posts"));
    } else if (n.kind === "group_added") { 
      toast(`${n.nickname} added you to ${n.group_name}`, () => openGroup(n.group_id));
      refreshGroupScreen(n.group_id);
    } else if (n.kind === "join_request") {
      toast(`${n.nickname} asked to join ${n.group_name}`, () => openGroup(n.group_id));
      if (S.gid === n.group_id && S.rr) S.rr();
      else refreshGroupScreen(n.group_id);
    } else if (n.kind === "join_rejected") { 
      toast(`${n.nickname} declined your request to join ${n.group_name}`);
      refreshGroupScreen(n.group_id);
    } else if (n.kind === "group_member") {
      if (!(S.cand && S.cand.groupId === n.group_id)) { 
        toast(`${n.nickname} joined ${n.group_name}`, () => openGroup(n.group_id));
      }
      if (S.gid === n.group_id) openGroup(n.group_id); else refreshGroupScreen(n.group_id);
    }
  }
  // ---------- "add people" dropdown (WebSocket) ----------
  function requestCandidates(tries = 6) {
    const c = S.cand;
    if (!c) return;
    if (!window.Chat.send("group_candidates", { group_id: c.groupId }) && tries > 0) {
      setTimeout(() => { if (S.cand === c) requestCandidates(tries - 1); }, 600);
    }
  }
  function candFiltered() {
    const c = S.cand;
    const q = c.selected != null ? "" : c.input.value.trim().toLowerCase();
    return c.users.filter((u) => !q || u.nickname.toLowerCase().includes(q));
  }
  function renderCandidates() {
    const c = S.cand;
    if (!c) return;
    if (c.selected != null && !c.users.some((u) => u.id === c.selected)) { 
      c.selected = null; c.input.value = "";
    }
    const items = candFiltered();
    c.hi = Math.max(0, Math.min(c.hi, items.length - 1));
    c.input.setAttribute("aria-expanded", String(c.open));
    c.list.classList.toggle("hidden", !c.open);
    c.list.replaceChildren(...(items.length
      ? items.map((u, i) => h("div", { class: "fm-opt" + (i === c.hi ? " hi" : "") + (u.id === c.selected ? " picked" : ""), role: "option",
          onmousedown: (e) => { e.preventDefault(); pickCandidate(u.id); } },
          h("span", { class: "gp-opt-who" }, pfp({ user_id: u.id, nickname: u.nickname, avatar: u.avatar }),
            h("span", {}, u.nickname), h("i", { class: "gp-dot" + (u.online ? " on" : ""), title: u.online ? "Online" : "Offline" })),
          u.requested ? h("span", { class: "gp-badge wait" }, "asked to join") : null))
      : [h("div", { class: "fm-opt empty" }, c.users.length ? "No users match" : "Everyone is already in this group")]));
    const hi = c.list.querySelector(".hi");
    if (c.open && hi && hi.scrollIntoView) hi.scrollIntoView({ block: "nearest" });
  }
  function pickCandidate(userId) {
    const c = S.cand;
    const u = c && c.users.find((x) => x.id === userId);
    if (!u) return;
    c.selected = u.id; c.input.value = u.nickname; c.open = false;
    renderCandidates();
  }
  function addSelected() {
    const c = S.cand;
    if (!c) return;
    let userId = c.selected;
    if (userId == null) { 
      const items = candFiltered();
      if (c.input.value.trim() && items.length === 1) userId = items[0].id;
    }
    if (userId == null) return toast("Pick a user from the list first", null, true);
    if (!window.Chat.send("group_add_member", { group_id: c.groupId, user_id: userId })) {
      toast("Connection lost, try again", null, true);
    }
  }
  function onCandidates(p) {
    if (!S.cand || !p || p.group_id !== S.cand.groupId) return;
    S.cand.users = p.users || [];
    renderCandidates();
  }
  function onMemberAdded(p) {
    if (p) toast(`${p.nickname} was added to the group`);
  }
  function onUserStatus(p) {
    const c = S.cand;
    if (!c || !p || p.user_id === myId()) return;
    const u = c.users.find((x) => x.id === p.user_id);
    if (u) { u.online = p.online; renderCandidates(); }
    else if (!c.inGroup.has(p.user_id)) requestCandidates();
  }

  function refreshGroupScreen(groupId) {
    if (S.view === "group" && S.gid === groupId) openGroup(groupId);
  }
  function onGroupMessage(m) {
    if (!S.me || !m) return;
    if (S.gc && S.gc.groupId === m.group_id) S.gc.add(m);
    else if (m.sender_id !== myId()) toast(`${m.sender} (group): ${m.content.slice(0, 60)}`, () => openGroup(m.group_id));
  }

  // ---------- private message pop-up ----------
  function onPrivateMessage(m) {
    if (!S.me || !m || m.sender_id === myId()) return;
    endTyping(m.sender_id); 
    const cur = window.Chat.current();
    if (cur && cur.id === m.sender_id) return; 
    toast(`✉ ${m.sender}: ${m.content ? m.content.slice(0, 60) : "📷 Photo"}`, () => window.Chat.open(m.sender_id));
  }

  // ---------- typing indicator (private chat) ----------
  const typers = new Map();
  let idleTimer = null, lastSent = 0, sentOn = null;
  function typingEl() {
    let t = $("fm-typing");
    if (!t && $("chat-status")) {
      t = h("p", { id: "fm-typing", class: "fm-typing" },
        h("span", { class: "fm-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), h("span", { class: "fm-typing-name" }));
      $("chat-status").before(t);
    }
    return t;
  }
  function drawTyping() {
    const t = typingEl();
    if (!t) return;
    const cur = window.Chat.current();
    const who = cur && typers.get(cur.id);
    t.classList.toggle("on", !!who); 
    if (who) t.querySelector(".fm-typing-name").textContent = `${who.name} is typing…`;
  }
  function endTyping(id) {
    const who = typers.get(id);
    if (!who) return;
    clearTimeout(who.timer);
    typers.delete(id);
    drawTyping();
  }
  function clearTypers() { typers.forEach((w) => clearTimeout(w.timer)); typers.clear(); }
  function onTyping(p) {
    if (!S.me || !p) return;
    if (!p.typing) return endTyping(p.from);
    const old = typers.get(p.from);
    if (old) clearTimeout(old.timer);
    typers.set(p.from, { name: p.nickname, timer: setTimeout(() => endTyping(p.from), 5000) });
    drawTyping();
  }
  function stopTyping() {
    clearTimeout(idleTimer);
    if (sentOn != null) { window.Chat.send("typing", { to: sentOn, typing: false }); sentOn = null; }
  }
  document.addEventListener("input", (e) => {
    if (!e.target || e.target.id !== "chat-input") return;
    const cur = window.Chat.current();
    if (!cur) return;
    if (sentOn !== cur.id || Date.now() - lastSent > 2200)  {
      if (sentOn !== null && sentOn !== cur.id) stopTyping();
      window.Chat.send("typing", { to: cur.id, typing: true });
      sentOn = cur.id; lastSent = Date.now();
    }
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stopTyping, 1500);
  });
  document.addEventListener("submit", (e) => { if (e.target && e.target.id === "chat-form") stopTyping(); }, true);

  document.addEventListener("mousedown", (e) => {
    const c = S.cand;
    if (c && c.open && !c.wrap.contains(e.target)) { c.open = false; renderCandidates(); }
  });

  window.Chat.on("notification", onNotification);
  liveEvents();
  window.Chat.on("group_candidates", onCandidates);
  window.Chat.on("group_member_added", onMemberAdded);
  window.Chat.on("status", onUserStatus);
  window.Chat.on("group_message", onGroupMessage);
  window.Chat.on("typing", onTyping);
  window.Chat.on("message", onPrivateMessage);
  window.Chat.on("chat_changed", drawTyping); 
  window.Chat.on("status", (p) => { if (p && !p.online) endTyping(p.user_id); }); 
  window.Chat.on("error", (p) => { if (S.me && p && p.message) toast(p.message, null, true); });

  function newPost() {
    if (!mainEl.querySelector(".fm-post-dialog")) showView("posts"); 
    const dlg = mainEl.querySelector(".fm-post-dialog");
    if (!dlg.open) dlg.showModal();
    dlg.querySelector("input[name=title]").focus();
  }

  window.Forum = { newPost, start, stop, pickCategory, category: () => S.category, postCard, showView, openGroup, currentGroup: () => S.gid };
})();