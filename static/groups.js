(function () {
  "use strict";
  const { make } = window.UI;

  const PAGE = 50; 

  const state = {
    me: null,
    groups: [],
    unread: new Map(),   
    lastAt: new Map(),   
    tab: "messages",
    seq: 0,             
  };
  const el = {};

  const $ = (id) => document.getElementById(id);

  // ---------- loading ----------
  async function load() {
    if (!state.me) return;
    const mySeq = ++state.seq;
    try {
      const all = [];
      for (let offset = 0; ; offset += PAGE) {
        const rows = await api(`/api/groups?limit=${PAGE}&offset=${offset}`);
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      if (mySeq !== state.seq || !state.me) return;
      state.groups = all;
      render();
    } catch (err) {
      console.error("could not load groups:", err);
    }
  }

  // ---------- rendering ----------
  function sorted() {
    return state.groups.slice().sort((a, b) => {
      if (a.is_member !== b.is_member) return a.is_member ? -1 : 1;
      const ta = state.lastAt.get(a.id) || 0, tb = state.lastAt.get(b.id) || 0;
      if (ta !== tb) return tb - ta;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
  }

  function groupAvatar(g) {
    return make("span", "avatar group-avatar av" + ((g.id % 6) + 1), (g.name || "?").charAt(0).toUpperCase());
  }

  function render() {
    if (!el.list) return;
    const openId = window.Forum && window.Forum.currentGroup();

    const frag = document.createDocumentFragment();
    const add = make("li", "group-new");
    const addBtn = make("button", "back-btn", "+ New group");
    addBtn.type = "button";
    addBtn.dataset.action = "new";
    add.appendChild(addBtn);
    frag.appendChild(add);

    if (!state.groups.length) frag.appendChild(make("li", "groups-empty", "No groups yet. Create the first one!"));

    for (const g of sorted()) {
      const li = make("li", "chat-user group-item" + (openId === g.id ? " active" : ""));
      li.dataset.id = g.id;
      li.appendChild(groupAvatar(g));
      const text = make("div", "chat-user-text");
      text.appendChild(make("div", "chat-user-name", g.name));
      const people = `${g.member_count} member${g.member_count === 1 ? "" : "s"}`;
      text.appendChild(make("div", "chat-user-preview", people));
      li.appendChild(text);
      const n = state.unread.get(g.id) || 0;
      if (n > 0) li.appendChild(make("span", "badge", String(n)));
      else if (!g.is_member) li.appendChild(make("span", "join-pill", "Join"));
      frag.appendChild(li);
    }
    el.list.replaceChildren(frag);

    let total = 0;
    for (const n of state.unread.values()) total += n;
    const tb = $("tab-grp-badge");
    if (tb) { tb.textContent = String(total); tb.classList.toggle("hidden", total === 0); }
  }

  // ---------- tabs ----------
  function showTab(name) {
    if (!el.tabs) return;
    state.tab = name === "groups" ? "groups" : "messages";
    el.tabs.querySelectorAll(".side-tab").forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    el.list.classList.toggle("hidden", state.tab !== "groups");
    if (state.tab === "groups") load(); 
  }

  // ---------- opening a group in the centre page ----------
  async function open(id) {
    if (window.Chat) window.Chat.close();       
    if (window.Profile) window.Profile.close(); 
    state.unread.delete(id);
    await window.Forum.openGroup(id, true);     
    render();                                   
  }

  function onListClick(e) {
    if (e.target.closest("button[data-action=new]")) {
      if (window.Chat) window.Chat.close();
      if (window.Profile) window.Profile.close();
      window.Forum.showView("groups", { create: true });
      return;
    }
    const li = e.target.closest("li.group-item");
    if (li) open(Number(li.dataset.id));
  }

  // ---------- live events ----------
  function onGroupMessage(m) {
    if (!state.me || !m) return;
    state.lastAt.set(m.group_id, Date.now());
    const viewing = window.Forum && window.Forum.currentGroup() === m.group_id;
    if (!viewing && m.sender_id !== state.me.id) {
      state.unread.set(m.group_id, (state.unread.get(m.group_id) || 0) + 1);
    }
    render();
  }

  // ---------- public API ----------
  function start(user) {
    stop();
    state.me = user;
    el.tabs = $("side-tabs");
    el.list = $("groups-list");
    if (!el.tabs || !el.list) return;
    el.tabs.addEventListener("click", (e) => {
      const b = e.target.closest(".side-tab");
      if (b) showTab(b.dataset.tab);
    });
    el.list.addEventListener("click", onListClick);
    showTab("messages");
    load(); 
  }

  function stop() {
    state.seq++;
    state.me = null;
    state.groups = [];
    state.unread.clear();
    state.lastAt.clear();
    state.tab = "messages";
    el.tabs = el.list = null;
  }

  document.addEventListener("groups:changed", load); 
  document.addEventListener("forum:view", () => { if (state.me) render(); }); 
  window.Chat.on("group_message", onGroupMessage);
  window.Chat.on("notification", (n) => {
    if (n && (n.kind === "group_added" || n.kind === "group_member")) load();
  });

  window.Groups = { start, stop, showTab };
})();