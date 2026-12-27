(function () {
  "use strict";
  const { make, uploadImage, IMAGE_TYPES, MAX_IMAGE_BYTES } = window.UI;

  const PAGE_SIZE = 10;
  const PAGE_TITLE = document.title;

  const MAX_IMAGES = 4;
  const REACTIONS = Emoji.LIST;

  const state = {
    me: null,
    ws: null,
    users: [],       
    current: null,    
    loaded: 0,        
    loading: false,
    done: false,      
    retries: 0,
    reconnectTimer: null,
    stopped: true,
    pending: [],       
    sending: false,
    pinBottom: true,      
    msgData: new Map(),   
  };
  const el = {};

  function throttle(fn, wait) {
    let last = 0, timer = null;
    return function (...args) {
      const remaining = wait - (Date.now() - last);
      if (remaining <= 0) {
        last = Date.now();
        fn.apply(this, args);
      } else if (!timer) {
        timer = setTimeout(() => {
          last = Date.now();
          timer = null;
          fn.apply(this, args);
        }, remaining);
      }
    };
  }

  function avatarEl(user, withPip) {
    const a = make("span", "avatar av" + ((user.id % 6) + 1), (user.nickname || "?").charAt(0).toUpperCase());
    if (user.avatar) {
      const img = document.createElement("img");
      img.className = "avatar-img";
      img.alt = "";
      img.src = user.avatar;
      img.addEventListener("error", () => img.remove()); 
      a.appendChild(img);
    }
    if (withPip) a.appendChild(make("i", "pip " + (user.online ? "online" : "offline")));
    return a;
  }

  function setStatus(text) {
    el.status.textContent = text || "";
  }

  function buildUI() {
    const root = document.getElementById("chat");
    root.innerHTML = `
      <section id="activity">
        <h3 id="activity-title"><i class="live"></i>Active now</h3>
        <div id="activity-bar"></div>
      </section>
      <div id="side-tabs" role="tablist">
        <button type="button" role="tab" class="side-tab active" data-tab="messages" aria-selected="true">Messages <span id="tab-msg-badge" class="badge hidden"></span></button>
        <button type="button" role="tab" class="side-tab" data-tab="groups" aria-selected="false">Groups <span id="tab-grp-badge" class="badge hidden"></span></button>
      </div>
      <ul id="groups-list" class="hidden"></ul>
      <ul id="chat-users"></ul>`;

    const center = document.getElementById("center");
    const old = document.getElementById("chat-box");
    if (old) old.remove();                       
    const box = document.createElement("section");
    box.id = "chat-box";
    box.className = "hidden";
    box.innerHTML = `
      <div class="chat-head">
        <button id="chat-close" class="back-btn" type="button" aria-label="Back to the main page">&larr; Back</button>
        <div class="chat-who">
          <strong id="chat-with"></strong>
          <span id="chat-presence" class="presence"></span>
        </div>
        <span id="chat-date" class="page-date"></span>
      </div>
      <div id="chat-messages"></div>
      <p id="chat-status"></p>
      <div id="chat-preview" class="hidden"></div>
      <form id="chat-form">
        <button id="chat-attach" type="button" aria-label="Attach images" title="Attach images">📎</button>
        <input id="chat-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden>
        <input id="chat-input" autocomplete="off" maxlength="1000" placeholder="Write a line...">
        <button id="chat-send" type="submit" aria-label="Send">&rarr;</button>
      </form>`;
    center.appendChild(box);
    el.root = root;
    el.users = document.getElementById("chat-users");
    el.activity = document.getElementById("activity-bar");
    el.center = center;
    el.box = document.getElementById("chat-box");
    el.with = document.getElementById("chat-with");
    el.presence = document.getElementById("chat-presence");
    el.date = document.getElementById("chat-date");
    el.messages = document.getElementById("chat-messages");
    el.status = document.getElementById("chat-status");
    el.form = document.getElementById("chat-form");
    el.input = document.getElementById("chat-input");
    el.preview = document.getElementById("chat-preview"); 
    el.file = document.getElementById("chat-file");
    el.attach = document.getElementById("chat-attach");
    el.send = document.getElementById("chat-send");

    el.users.addEventListener("click", (e) => {
      const li = e.target.closest("li[data-id]");
      if (!li) return;
      const user = state.users.find((u) => u.id === Number(li.dataset.id));
      if (user) openConversation(user);
    });
    el.activity.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-id]");
      if (!b) return;
      const user = state.users.find((u) => u.id === Number(b.dataset.id));
      if (user) openConversation(user);
    });
    document.getElementById("chat-close").addEventListener("click", () => closeConversation());
    el.form.addEventListener("submit", onSend);
    el.attach.addEventListener("click", () => el.file.click());
    el.file.addEventListener("change", () => {
      addFiles(Array.from(el.file.files));
      el.file.value = "";
    });
    el.preview.addEventListener("click", onPreviewClick);
    el.messages.addEventListener("click", onMessagesClick);
    el.messages.addEventListener(
      "scroll",
      () => {
        const b = el.messages;
        state.pinBottom = b.scrollHeight - b.scrollTop - b.clientHeight < 60;
      },
      { passive: true }
    );
    el.messages.addEventListener(
      "scroll",
      throttle(() => {
        if (el.messages.scrollTop < 40) loadMore(false);
      }, 300)
    );
  }

  // ---------- WebSocket ----------
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    state.ws = ws;

    ws.onopen = () => {
      const wasReconnect = state.retries > 0;
      state.retries = 0;
      setStatus("");
      loadUsers();
      if (wasReconnect && state.current) openConversation(state.current);
      if (wasReconnect) (extraHandlers.open || []).forEach((fn) => fn()); 
    };

    ws.onmessage = (e) => {
      let ev;
      try { ev = JSON.parse(e.data); } catch (_) { return; }
      const handler = eventHandlers[ev.type];
      if (handler) handler(ev.payload);
      (extraHandlers[ev.type] || []).forEach((fn) => fn(ev.payload));
    };

    ws.onclose = () => {
      if (state.stopped || state.ws !== ws) return;
      setStatus("Disconnected. Reconnecting…");
      scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    const delay = Math.min(30000, 1000 * 2 ** state.retries) + Math.random() * 300;
    state.retries++;
    state.reconnectTimer = setTimeout(connect, delay);
  }

  const extraHandlers = {};
  function on(type, fn) { (extraHandlers[type] = extraHandlers[type] || []).push(fn); }
  function send(type, payload) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
    state.ws.send(JSON.stringify({ type, payload }));
    return true;
  }
  function current() { return state.current; }

  const eventHandlers = {
    message: onIncomingMessage,
    status: onStatus,
    error: (p) => setStatus(p && p.message),
    delete: onDeleteEvent,     
    reaction: onReactionEvent, 
    read: onRead,              
    avatar: onAvatar,          
  };

  // ---------- user list ----------
  async function loadUsers() {
    try {
      const users = await api("/api/users");
      state.users = users.map((u) => ({ ...u, unread: state.current && state.current.id === u.id ? 0 : u.unread }));
      if (state.current) {
        state.current = state.users.find((u) => u.id === state.current.id) || state.current;
      }
      sortUsers();
      renderUsers();
    } catch (err) {
      console.error("could not load users:", err);
    }
  }

  function sortUsers() {
    state.users.sort((a, b) => {
      if (a.last_message_id && b.last_message_id) return b.last_message_id - a.last_message_id;
      if (a.last_message_id) return -1;
      if (b.last_message_id) return 1;
      return a.nickname.localeCompare(b.nickname, undefined, { sensitivity: "base" });
    });
  }

  function renderUsers() {
    const frag = document.createDocumentFragment(); 
    for (const u of state.users) {
      const li = make("li", "chat-user" + (state.current && state.current.id === u.id ? " active" : ""));
      li.dataset.id = u.id;
      li.appendChild(avatarEl(u, true));
      const text = make("div", "chat-user-text");
      text.appendChild(make("div", "chat-user-name", u.nickname));
      if (u.last_message) text.appendChild(make("div", "chat-user-preview", u.last_message));
      li.appendChild(text);
      if (u.unread > 0) li.appendChild(make("span", "badge", String(u.unread)));
      frag.appendChild(li);
    }
    el.users.replaceChildren(frag);
    renderActivity();
    const total = state.users.reduce((n, u) => n + (u.unread || 0), 0);
    const sb = document.getElementById("side-badge");
    if (sb) { sb.textContent = String(total); sb.classList.toggle("hidden", total === 0); }
    const tb = document.getElementById("tab-msg-badge"); 
    if (tb) { tb.textContent = String(total); tb.classList.toggle("hidden", total === 0); }
    document.title = (total ? `(${total}) ` : "") + PAGE_TITLE;
  }

  function renderActivity() {
    const frag = document.createDocumentFragment();
    for (const u of state.users) {
      if (!u.online) continue;
      const b = make("button", "activity-item" + (state.current && state.current.id === u.id ? " active" : ""));
      b.type = "button";
      b.dataset.id = u.id;
      b.title = u.nickname;
      b.setAttribute("aria-label", "Chat with " + u.nickname);
      b.appendChild(avatarEl(u, true));
      if (u.unread > 0) b.appendChild(make("span", "activity-dot"));
      frag.appendChild(b);
    }
    if (!frag.childNodes.length) frag.appendChild(make("p", "activity-empty", "No one is around right now"));
    el.activity.replaceChildren(frag);
  }

  function updatePresence() {
    if (!state.current || !el.presence) return;
    const on = !!state.current.online;
    el.presence.textContent = on ? "online" : "offline";
    el.presence.className = "presence " + (on ? "online" : "offline");
  }

  function onAvatar(p) {
    if (!p) return;
    const user = state.users.find((u) => u.id === p.user_id);
    if (!user) return;       
    user.avatar = p.avatar || "";
    renderUsers();          
  }

  function onStatus(p) {
    const user = state.users.find((u) => u.id === p.user_id);
    if (!user) {
      if (p.user_id !== state.me.id) loadUsers();
      return;
    }
    user.online = p.online;
    renderUsers();
    if (state.current && state.current.id === user.id) updatePresence();
  }

  // ---------- unread messages ----------
  function markRead(user) {
    user.unread = 0;
    send("read", { peer_id: user.id });
  }
  function onRead(p) {
    const user = p && state.users.find((u) => u.id === p.peer_id);
    if (!user || !user.unread) return;
    user.unread = 0;
    renderUsers();
  }
  function chatChanged() { (extraHandlers.chat_changed || []).forEach((fn) => fn()); }

  // ---------- conversation ----------
  async function openConversation(user) {
    state.current = user;
    state.loaded = 0;
    state.done = false;
    state.loading = false;
    markRead(user);
    state.msgData.clear(); 
    clearPending();
    state.pinBottom = true;
    renderUsers();

    el.box.classList.remove("hidden");
    el.center.dataset.view = "chat";               
    el.with.textContent = user.nickname;
    el.date.textContent = new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
    updatePresence();
    chatChanged();
    el.messages.replaceChildren();
    setStatus("");
    await loadMore(true);
    el.input.focus();
  }

  function closeConversation() {
    if (!el.box) return;
    state.current = null;
    clearPending(); 
    el.box.classList.add("hidden");
    if (el.center.dataset.view === "chat") el.center.dataset.view = "home";
    renderUsers();
    chatChanged();
  }

  async function loadMore(initial) {
    if (state.loading || state.done || !state.current) return;
    state.loading = true;
    const peer = state.current;
    const box = el.messages;

    // Show "Loading older messages…" at the top while older messages load.
    let loader = null;
    if (!initial) {
      loader = make("div", "chat-loader", "Loading older messages…");
      box.prepend(loader);
    }
    try {
      const request = api(`/api/messages/${peer.id}?offset=${state.loaded}&limit=${PAGE_SIZE}`);
      // Keep the loader up for at least 400 ms so it is visible even on a fast server.
      const [msgs] = await Promise.all([
        request,
        initial ? null : new Promise((r) => setTimeout(r, 400)),
      ]);
      if (loader) { loader.remove(); loader = null; }
      if (state.current !== peer) return;
      if (msgs.length < PAGE_SIZE) state.done = true;
      state.loaded += msgs.length;

      const frag = document.createDocumentFragment();
      msgs.reverse().forEach((m) => frag.appendChild(renderMessage(m)));
      // Mark the top once the whole conversation has been loaded.
      if (state.done && state.loaded > 0) frag.prepend(make("div", "chat-loader chat-start", "Start of conversation"));

      const oldHeight = box.scrollHeight;
      const oldTop = box.scrollTop;
      box.prepend(frag);
      box.scrollTop = initial ? box.scrollHeight : box.scrollHeight - oldHeight + oldTop;
    } catch (err) {
      setStatus("Could not load messages");
      console.error(err);
    } finally {
      if (loader) loader.remove();
      if (state.current === peer) state.loading = false;
    }
  }

  function renderMessage(m) {
    m.images = m.images || [];
    m.reactions = m.reactions || {};
    state.msgData.set(m.id, m);

    const mine = m.sender_id === state.me.id;
    const item = make("div", "msg" + (mine ? " mine" : "") + (m.deleted ? " deleted" : ""));
    item.dataset.id = m.id;

    const meta = make("div", "msg-meta");
    meta.appendChild(make("span", "msg-who", m.sender));
    meta.appendChild(make("time", "msg-when", new Date(m.created_at).toLocaleString()));
    const menuBtn = make("button", "msg-menu-btn", "⋯");
    menuBtn.type = "button";
    menuBtn.dataset.action = "menu";
    menuBtn.setAttribute("aria-label", "Message options");
    meta.appendChild(menuBtn);
    item.appendChild(meta);

    if (m.deleted) {
      item.appendChild(make("div", "msg-body msg-deleted-text", "This message was deleted"));
    } else {
      if (m.content) item.appendChild(make("div", "msg-body", m.content));
      if (m.images.length) {
        const wrap = make("div", "msg-images");
        for (const url of m.images) {
          const link = make("a", "msg-img");
          link.href = url;
          link.target = "_blank";
          link.rel = "noopener";
          const img = document.createElement("img");
          img.loading = "lazy";
          img.alt = "image";
          img.src = url;
          img.addEventListener("load", () => {
            if (state.pinBottom) el.messages.scrollTop = el.messages.scrollHeight;
          });
          link.appendChild(img);
          wrap.appendChild(link);
        }
        item.appendChild(wrap);
      }
    }

    item.appendChild(make("div", "msg-reactions"));
    renderReactions(item, m);
    item.appendChild(buildMenu(m, mine));
    return item;
  }

  function buildMenu(m, mine) {
    const menu = make("div", "msg-menu hidden");
    if (!m.deleted) {
      const picker = make("div", "msg-picker");
      for (const emoji of REACTIONS) {
        const b = make("button", "msg-emoji" + (m.my_reaction === emoji ? " active" : ""));
        b.appendChild(Emoji.node(emoji));
        b.title = Emoji.label(emoji);
        b.setAttribute("aria-label", Emoji.label(emoji));
        b.type = "button";
        b.dataset.action = "react";
        b.dataset.emoji = emoji;
        picker.appendChild(b);
      }
      menu.appendChild(picker);
    }
    const delMe = make("button", "msg-menu-item");
    delMe.append(Icon.node("delete"), "Delete for me");
    delMe.type = "button";
    delMe.dataset.action = "delete-me";
    menu.appendChild(delMe);
    if (mine && !m.deleted) {
      const delAll = make("button", "msg-menu-item danger");
      delAll.append(Icon.node("delete"), "Delete for everyone");
      delAll.type = "button";
      delAll.dataset.action = "delete-all";
      menu.appendChild(delAll);
    }
    return menu;
  }

  function renderReactions(item, m) {
    const box = item.querySelector(".msg-reactions");
    if (!box) return;
    const frag = document.createDocumentFragment();
    for (const [emoji, count] of Object.entries(m.reactions || {})) {
      if (!count) continue;
      const chip = make("button", "reaction-chip" + (m.my_reaction === emoji ? " mine" : ""));
      chip.append(Emoji.node(emoji), make("span", "reaction-count", String(count)));
      chip.setAttribute("aria-label", `${Emoji.label(emoji)} ${count}`);
      chip.type = "button";
      chip.dataset.action = "react";
      chip.dataset.emoji = emoji;
      frag.appendChild(chip);
    }
    box.replaceChildren(frag);
  }

  function appendMessage(m) {
    if (el.messages.querySelector(`[data-id="${m.id}"]`)) return; 
    const box = el.messages;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.appendChild(renderMessage(m));
    state.loaded++; 
    if (nearBottom || m.sender_id === state.me.id) {
      box.scrollTop = box.scrollHeight;
      state.pinBottom = true;
    }
  }

  function addFiles(files) {
    for (const file of files) {
      if (state.pending.length >= MAX_IMAGES) {
        setStatus(`You can attach up to ${MAX_IMAGES} images`);
        break;
      }
      if (!IMAGE_TYPES.includes(file.type)) {
        setStatus("Only JPEG, PNG, GIF or WebP images are allowed");
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setStatus("Each image must be 5 MB or smaller");
        continue;
      }
      setStatus("");
      state.pending.push({ file, url: URL.createObjectURL(file) });
    }
    renderPreview();
  }

  function renderPreview() {
    const frag = document.createDocumentFragment();
    state.pending.forEach((p, i) => {
      const box = make("div", "preview-item");
      const img = document.createElement("img");
      img.src = p.url;
      img.alt = p.file.name;
      box.appendChild(img);
      const x = make("button", "preview-remove", "×");
      x.type = "button";
      x.dataset.index = i;
      x.setAttribute("aria-label", "Remove image");
      box.appendChild(x);
      frag.appendChild(box);
    });
    el.preview.replaceChildren(frag);
    el.preview.classList.toggle("hidden", state.pending.length === 0);
  }

  function onPreviewClick(e) {
    const btn = e.target.closest(".preview-remove");
    if (!btn) return;
    const [removed] = state.pending.splice(Number(btn.dataset.index), 1);
    if (removed) URL.revokeObjectURL(removed.url);
    renderPreview();
  }

  function clearPending() {
    state.pending.forEach((p) => URL.revokeObjectURL(p.url)); 
    state.pending = [];
    if (el.preview) renderPreview();
  }

  async function onSend(e) {
    e.preventDefault();
    if (state.sending) return;
    const content = el.input.value.trim();
    const files = state.pending.map((p) => p.file);
    const peer = state.current;
    if ((!content && files.length === 0) || !peer) return; 
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      setStatus("Not connected. Trying to reconnect…");
      return;
    }
    state.sending = true;
    el.send.disabled = true;
    try {
      const images = await Promise.all(files.map(uploadImage));
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) throw new Error("Connection lost, please try again");
      state.ws.send(JSON.stringify({ type: "message", payload: { to: peer.id, content, images } }));
      el.input.value = "";
      clearPending();
      setStatus("");
    } catch (err) {
      setStatus(err.message);
    } finally {
      state.sending = false;
      if (el.send) el.send.disabled = false;
    }
  }

  function closeMenus() {
    el.messages.querySelectorAll(".msg-menu:not(.hidden)").forEach((m) => m.classList.add("hidden"));
  }

  function onMessagesClick(e) {
    const btn = e.target.closest("[data-action]");
    if (!btn) { closeMenus(); return; }
    const item = btn.closest(".msg");
    const id = Number(item.dataset.id);

    switch (btn.dataset.action) {
      case "menu": {
        const menu = item.querySelector(".msg-menu");
        const wasHidden = menu.classList.contains("hidden");
        closeMenus();
        menu.classList.toggle("hidden", !wasHidden);
        break;
      }
      case "react":
        closeMenus();
        toggleReaction(id, btn.dataset.emoji);
        break;
      case "delete-me":
        closeMenus();
        deleteMessage(id, "me");
        break;
      case "delete-all":
        closeMenus();
        Dialog.confirm("This message will disappear for everyone in the chat.", { title: "Delete message?", okText: "Delete" })
          .then((ok) => { if (ok) deleteMessage(id, "all"); });
        break;
    }
  }

  async function toggleReaction(id, emoji) {
    const m = state.msgData.get(id);
    if (!m || m.deleted) return;
    try {
      const same = m.my_reaction === emoji;
      const res = await api(`/api/messages/${id}/reactions`, same
        ? { method: "DELETE" }
        : { method: "POST", body: { emoji } });
      applyReaction(id, state.me.id, res.my_reaction, res.reactions);
    } catch (err) {
      setStatus(err.message);
    }
  }

  async function deleteMessage(id, scope) {
    try {
      await api(`/api/messages/${id}?scope=${scope}`, { method: "DELETE" });
      applyDelete(id, scope); 
    } catch (err) {
      setStatus(err.message);
    }
  }

  function applyReaction(id, userId, emoji, counts) {
    const m = state.msgData.get(id);
    if (!m) return;
    m.reactions = counts || {};
    if (userId === state.me.id) m.my_reaction = emoji;
    const item = el.messages.querySelector(`[data-id="${id}"]`);
    if (!item) return;
    renderReactions(item, m);
    item.querySelectorAll(".msg-emoji").forEach((b) =>
      b.classList.toggle("active", m.my_reaction === b.dataset.emoji));
  }

  function applyDelete(id, scope) {
    const item = el.messages.querySelector(`[data-id="${id}"]`);
    const m = state.msgData.get(id);
    if (scope === "me") {
      if (item) {
        item.remove();
        state.loaded = Math.max(0, state.loaded - 1); 
      }
      state.msgData.delete(id);
    } else if (m && !m.deleted) {
      Object.assign(m, { deleted: true, content: "", images: [], reactions: {}, my_reaction: "" });
      if (item) item.replaceWith(renderMessage(m));
    }
    loadUsers();
  }

  function onDeleteEvent(p) { if (p) applyDelete(p.message_id, p.scope); }
  function onReactionEvent(p) { if (p) applyReaction(p.message_id, p.user_id, p.emoji, p.reactions); }

  function onIncomingMessage(m) {
    const peerId = m.sender_id === state.me.id ? m.receiver_id : m.sender_id;
    const user = state.users.find((u) => u.id === peerId);
    if (!user) { loadUsers(); return; }

    user.last_message_id = m.id;
    user.last_message = m.content || (m.images && m.images.length ? "📷 Photo" : ""); 
    user.last_message_at = m.created_at;

    if (state.current && state.current.id === peerId) {
      appendMessage(m);
      if (m.sender_id === peerId) markRead(user);
    } else if (m.sender_id !== state.me.id) {
      user.unread = (user.unread || 0) + 1;
    }
    sortUsers();    
    renderUsers();
  }

  // ---------- public API ----------
  function start(user) {
    stop();
    state.me = user;
    state.stopped = false;
    buildUI();
    connect();
  }

  function stop() {
    state.stopped = true;
    document.title = PAGE_TITLE;
    clearTimeout(state.reconnectTimer);
    clearPending(); 
    const c = document.getElementById("center"); 
    if (c) c.dataset.view = "home";
    const oldBox = document.getElementById("chat-box");
    if (oldBox) oldBox.remove();
    if (state.ws) state.ws.close();
    Object.assign(state, {
      me: null, ws: null, users: [], current: null,
      loaded: 0, loading: false, done: false, retries: 0,
      pending: [], sending: false, pinBottom: true, msgData: new Map(), 
    });
  }

  function open(id) {
    const user = state.users.find((u) => u.id === id);
    if (user) openConversation(user);
  }

  window.Chat = { start, stop, on, send, current, open, close: closeConversation, avatar: avatarEl };
})();