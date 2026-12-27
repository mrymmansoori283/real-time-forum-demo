(function () {
  "use strict";
  const { make, IMAGE_TYPES, MAX_IMAGE_BYTES } = window.UI;


  const state = {
    me: null,
    groups: [],    
    mine: [],     
    viewer: null, 
    posting: false,
  };
  const el = {};

  function buildUI() {
    const root = document.getElementById("stories");
    root.innerHTML = `
      <div id="stories-bar"></div>
      <form id="story-form" class="hidden">
        <input id="story-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp" required>
        <input id="story-caption" type="text" maxlength="200" placeholder="Caption (optional)">
        <button id="story-post" type="submit">Post story</button>
        <button id="story-cancel" type="button">Cancel</button>
        <p id="story-message"></p>
      </form>
      <div id="story-viewer" class="hidden" role="dialog" aria-modal="true" aria-label="Story viewer"></div>`;
    el.root = root;
    el.bar = document.getElementById("stories-bar");
    el.form = document.getElementById("story-form");
    el.file = document.getElementById("story-file");
    el.caption = document.getElementById("story-caption");
    el.post = document.getElementById("story-post");
    el.message = document.getElementById("story-message");
    el.viewer = document.getElementById("story-viewer");

    el.form.addEventListener("submit", onPost);
    document.getElementById("story-cancel").addEventListener("click", hideForm);

    el.bar.addEventListener("click", (e) => {
      const chip = e.target.closest(".story-chip");
      if (!chip) return;
      if (chip.dataset.kind === "add") { showForm(); return; }
      const groups = allGroups();
      const g = groups.findIndex((x) => String(x.user_id) === chip.dataset.user);
      if (g >= 0) openViewer(groups, g);
    });
    el.viewer.addEventListener("click", onViewerClick);
  }

  function allGroups() {
    const groups = [];
    if (state.mine.length) {
      groups.push({ user_id: state.me.id, nickname: "Your story", avatar: state.me.avatar, own: true, stories: state.mine });    }
    return groups.concat(state.groups);
  }

  async function load() {
    try {
      const [others, mine] = await Promise.all([api("/api/stories"), api("/api/stories/mine")]);
      state.groups = others;
      state.mine = mine;
      if (!state.viewer) renderBar(); 
      document.dispatchEvent(new Event("stories:changed")); 
    } catch (err) {
      console.error("could not load stories:", err);
    }
  }
  function ring(g) {
    const name = g.own ? state.me.nickname : g.nickname;
    const node = make("span", "story-ring", (name || "?").charAt(0).toUpperCase());
    if (g.avatar) {
      const img = make("img", "story-pic");
      img.alt = "";
      img.src = g.avatar;
      img.addEventListener("error", () => img.remove()); 
      node.appendChild(img);
    }
    return node;
  }
  function renderBar() {
    const frag = document.createDocumentFragment();

    const add = make("button", "story-chip add");
    add.type = "button";
    add.dataset.kind = "add";
    add.appendChild(make("span", "story-ring", "+"));
    add.appendChild(make("span", "story-name", "Add story"));
    frag.appendChild(add);

    for (const g of allGroups()) {
      const seen = g.own || g.all_viewed;
      const chip = make("button", "story-chip" + (seen ? " seen" : ""));
      chip.type = "button";
      chip.dataset.kind = "group";
      chip.dataset.user = g.user_id;
      chip.appendChild(ring(g));
            chip.appendChild(make("span", "story-name", g.nickname));
      frag.appendChild(chip);
    }
    el.bar.replaceChildren(frag);
  }

  function showMessage(text, isError) {
    el.message.textContent = text || "";
    el.message.className = isError ? "error" : "";
  }
  function showForm() { showMessage(""); el.form.classList.remove("hidden"); }
  function hideForm() { el.form.reset(); showMessage(""); el.form.classList.add("hidden"); }

  async function onPost(e) {
    e.preventDefault();
    if (state.posting) return;
    const file = el.file.files[0];
    if (!file) { showMessage("Choose an image first", true); return; }
    if (!IMAGE_TYPES.includes(file.type)) { showMessage("Only JPEG, PNG, GIF or WebP images are allowed", true); return; }
    if (file.size > MAX_IMAGE_BYTES) { showMessage("The image must be 5 MB or smaller", true); return; }

    const body = new FormData();
    body.append("image", file);
    body.append("caption", el.caption.value.trim());

    state.posting = true;
    el.post.disabled = true;
    showMessage("Posting…");
    try {
      const res = await fetch("/api/stories", { method: "POST", body });
      let data = {};
      try { data = await res.json(); } catch (_) {}
      if (!res.ok) throw new Error(data.error || "Could not post story");
      hideForm();
      addStory(data); 
    } catch (err) {
      showMessage(err.message, true);
    } finally {
      state.posting = false;
      el.post.disabled = false;
    }
  }

  function current() {
    const v = state.viewer;
    return v ? { group: v.groups[v.g], story: v.groups[v.g].stories[v.s] } : null;
  }

  function openViewer(groups, g, startAt) {
    let s = groups[g].stories.findIndex((x) => !x.viewed);
    if (groups[g].own || s < 0) s = 0;
    if (Number.isInteger(startAt) && startAt >= 0 && startAt < groups[g].stories.length) s = startAt;
    state.viewer = { groups, g, s };
    el.viewer.classList.remove("hidden");
    document.addEventListener("keydown", onKey);
    renderViewer();
  }

  function closeViewer() {
    state.viewer = null;
    el.viewer.classList.add("hidden");
    el.viewer.replaceChildren();
    document.removeEventListener("keydown", onKey);
    renderBar(); 
    document.dispatchEvent(new Event("stories:changed"));
  }

  function hoursLeft(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (ms <= 0) return "expired";
    const h = Math.floor(ms / 3600000);
    return h >= 1 ? `${h}h left` : `${Math.max(1, Math.ceil(ms / 60000))}m left`;
  }

  function renderViewer() {
    const { group, story } = current();
    const card = make("div", "sv-card");

    const progress = make("div", "sv-progress");
    group.stories.forEach((_, i) =>
      progress.appendChild(make("div", "sv-seg" + (i <= state.viewer.s ? " done" : ""))));

    const photo = make("div", "sv-photo");
    const img = document.createElement("img");
    img.alt = story.caption || "story";
    img.src = story.image;
    photo.appendChild(img);
    photo.appendChild(progress);
    const prev = make("button", "sv-nav prev", "‹");
    prev.type = "button"; prev.dataset.sv = "prev"; prev.setAttribute("aria-label", "Previous");
    const next = make("button", "sv-nav next", "›");
    next.type = "button"; next.dataset.sv = "next"; next.setAttribute("aria-label", "Next");
    photo.appendChild(prev);
    photo.appendChild(next);
    card.appendChild(photo);

    const info = make("div", "sv-info");

    const head = make("div", "sv-head");
    const who = make("div");
    who.appendChild(make("div", "sv-name", group.own ? "Your story" : group.nickname));
    who.appendChild(make("div", "sv-sub",
      `${new Date(story.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${hoursLeft(story.expires_at)}`));
    head.appendChild(who);
    head.appendChild(make("div", "sv-spacer"));
    const close = make("button", "", "×");
    close.type = "button";
    close.dataset.sv = "close";
    close.setAttribute("aria-label", "Close");
    head.appendChild(close);
    info.appendChild(head);

    if (story.caption) info.appendChild(make("div", "sv-caption", story.caption));

    if (group.own) {
      const foot = make("div", "sv-foot");
      const views = make("button", "", viewsLabel(story.views));
      views.type = "button";
      views.dataset.sv = "views";
      const del = make("button", "danger");
      del.append(Icon.node("delete"), "Delete story");
      del.type = "button";
      del.dataset.sv = "delete";
      foot.appendChild(views);
      foot.appendChild(del);
      info.appendChild(foot);
      info.appendChild(make("div", "sv-viewers hidden"));
    }
    card.appendChild(info);

    el.viewer.replaceChildren(card);

    if (!group.own && !story.viewed) {
      story.viewed = true;
      api(`/api/stories/${story.id}/view`, { method: "POST" }).catch(() => { story.viewed = false; });
      group.all_viewed = group.stories.every((x) => x.viewed);
    }
  }

  function viewsLabel(n) {
    n = n || 0;
    return `👁 ${n} ${n === 1 ? "view" : "views"}`;
  }

  function step(delta) {
    const v = state.viewer;
    if (!v) return;
    let g = v.g, s = v.s + delta;
    if (s >= v.groups[g].stories.length) { g++; s = 0; }        
    else if (s < 0) { g--; s = g >= 0 ? v.groups[g].stories.length - 1 : 0; } 
    if (g < 0 || g >= v.groups.length) { closeViewer(); return; }
    v.g = g; v.s = s;
    renderViewer();
  }

  function showViewers() {
    const box = el.viewer.querySelector(".sv-viewers");
    if (!box) return;
    if (!box.classList.contains("hidden")) { box.classList.add("hidden"); return; } 
    loadViewers();
  }

  async function loadViewers() {
    const cur = current();
    const box = el.viewer.querySelector(".sv-viewers");
    if (!cur || !box) return;
    const story = cur.story;
    try {
      const views = await api(`/api/stories/${story.id}/views`);
      const now = current();
      if (!now || now.story.id !== story.id) return; 
      story.views = views.length;
      const btn = el.viewer.querySelector("[data-sv=views]");
      if (btn) btn.textContent = viewsLabel(views.length);
      box.replaceChildren();
      if (views.length === 0) box.textContent = "Nobody has viewed this story yet.";
      for (const v of views) {
        box.appendChild(make("div", "", `${v.nickname} · ${new Date(v.viewed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`));
      }
      box.classList.remove("hidden");
    } catch (err) {
      box.textContent = err.message;
      box.classList.remove("hidden");
    }
  }

  async function deleteCurrent() {
    const { group, story } = current();
    if (!(await Dialog.confirm("This story will be removed for everyone.", { title: "Delete story?", okText: "Delete" }))) return;
    try {
      await api(`/api/stories/${story.id}`, { method: "DELETE" });
    } catch (err) {
      Dialog.alert(err.message);
      return;
    }
    const i = group.stories.findIndex((x) => x.id === story.id);
    group.stories.splice(i, 1);
    const v = state.viewer;
    if (group.stories.length === 0) { 
      v.groups.splice(v.g, 1);
      if (v.g >= v.groups.length) { closeViewer(); return; }
      v.s = 0;
    } else {
      v.s = Math.min(v.s, group.stories.length - 1);
    }
    renderViewer();
  }

  function onViewerClick(e) {
    const btn = e.target.closest("[data-sv]");
    if (!btn) {
      if (e.target === el.viewer) closeViewer(); 
      return;
    }
    switch (btn.dataset.sv) {
      case "close": closeViewer(); break;
      case "prev": step(-1); break;
      case "next": step(1); break;
      case "views": showViewers(); break;
      case "delete": deleteCurrent(); break;
    }
  }

  function onKey(e) {
    if (e.key === "Escape") closeViewer();
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
  }

  // ---------- live updates (WebSocket) ----------

  function changed() {
    if (!state.viewer) renderBar(); 
    document.dispatchEvent(new Event("stories:changed")); 
  }

  // someone (maybe me, in another tab) posted a story
  function addStory(story) {
    if (!state.me || !story) return;
    if (story.user_id === state.me.id) {
      if (state.mine.some((x) => x.id === story.id)) return;
      state.mine.push(story);
    } else {
      let group = state.groups.find((x) => x.user_id === story.user_id);
      if (group && group.stories.some((x) => x.id === story.id)) return;
      if (!group) { 
        group = { user_id: story.user_id, nickname: story.nickname, avatar: story.avatar, all_viewed: false, stories: [] };        state.groups.unshift(group);
      }
      group.stories.push(story);
      group.all_viewed = false;
    }
    changed();
  }

  function removeStories(ids) {
    if (!state.me) return;
    const gone = new Set(ids);
    let touched = false;
    const drop = (list) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (gone.has(list[i].id)) { list.splice(i, 1); touched = true; }
      }
    };
    drop(state.mine); 
    state.groups.forEach((g) => { drop(g.stories); g.all_viewed = g.stories.every((x) => x.viewed); });
    state.groups = state.groups.filter((g) => g.stories.length > 0);
    if (!touched) return;

    const v = state.viewer;
    if (v) { 
      const shownId = v.groups[v.g] && v.groups[v.g].stories[v.s] && v.groups[v.g].stories[v.s].id;
      v.groups = v.groups.filter((g) => g.stories.length > 0);
      if (v.groups.length === 0) { closeViewer(); return; }
      v.g = Math.min(v.g, v.groups.length - 1);
      v.s = Math.min(v.s, v.groups[v.g].stories.length - 1);
      const now = v.groups[v.g].stories[v.s];
      if (!now || now.id !== shownId) renderViewer();
    }
    changed();
  }
    
  function onAvatar(p) {
    if (!state.me || !p) return;
    if (p.user_id === state.me.id) state.me.avatar = p.avatar;
    const group = state.groups.find((x) => x.user_id === p.user_id);
    if (group) group.avatar = p.avatar;
    if (!state.viewer) renderBar();
  }

  function onStoryView(p) {
    if (!state.me || !p) return;
    const story = state.mine.find((x) => x.id === p.story_id);
    if (!story) return;
    story.views = p.views;
    const cur = current();
    if (cur && cur.story.id === story.id) {
      const btn = el.viewer.querySelector("[data-sv=views]");
      if (btn) btn.textContent = viewsLabel(story.views);
      const box = el.viewer.querySelector(".sv-viewers");
      if (box && !box.classList.contains("hidden")) loadViewers(); 
    }
    document.dispatchEvent(new Event("stories:changed"));
  }

  if (window.Chat && window.Chat.on) {
    window.Chat.on("story_new", addStory);
    window.Chat.on("story_deleted", (p) => { if (p) removeStories([p.id]); });
    window.Chat.on("story_expired", (p) => { if (p && p.ids) removeStories(p.ids); });
    window.Chat.on("story_view", onStoryView);
        window.Chat.on("avatar", onAvatar);
    window.Chat.on("open", () => { if (state.me) load(); }); 
  }

  // ---------- public API ----------
  function start(user) {
    stop();
    state.me = user;
    buildUI();
    renderBar();
    load(); 
  }

  function stop() {
    document.removeEventListener("keydown", onKey);
    Object.assign(state, { me: null, groups: [], mine: [], viewer: null, posting: false });
    const root = document.getElementById("stories");
    if (root) root.replaceChildren();
  }

  function mine() { return state.mine.slice(); }
  function refresh() { return load(); }
  function openMine(i) {
    if (!state.me || !state.mine.length) return;
    openViewer(allGroups(), 0, i); 
  }
  function add() { if (el.form) { showForm(); el.form.scrollIntoView({ block: "nearest" }); } }

  window.Stories = { start, stop, mine, refresh, openMine, add };
})();