(function () {
  "use strict";
  const { make, IMAGE_TYPES, MAX_IMAGE_BYTES } = window.UI;


  const PAGE = 10;      

  let view = null;      
  let picBtn = null;   
  let postsBox = null, postsList = null, postsMore = null, postsEmpty = null; 
  const posts = { loaded: 0, loading: false };
  let busy = false;     
  let noteState = { text: "", error: false };
  let noteTimer = null;

  const center = () => document.getElementById("center");
  const me = () => window.currentUser;

  function cap(text) { return text ? text.charAt(0).toUpperCase() + text.slice(1) : "-"; }

  function applyNote() {
    for (const id of ["avatar-msg", "profile-note"]) {
      const n = document.getElementById(id);
      if (!n) continue;
      n.textContent = noteState.text;
      n.classList.toggle("error", noteState.error);
    }
  }
  function note(text, error) {
    noteState = { text, error: !!error };
    applyNote();
    clearTimeout(noteTimer);
    if (text && !/Uploading/.test(text)) noteTimer = setTimeout(() => { noteState = { text: "", error: false }; applyNote(); }, 4500);
  }

  function paintPolaroid() {
    const photo = document.querySelector("#profile-open .polaroid-photo");
    if (!photo) return;
    let img = photo.querySelector("#polaroid-img");
    const url = me() && me().avatar;
    if (!url) {
      if (img) img.remove();
      photo.classList.remove("has-photo");
      return;
    }
    if (!img) {
      img = document.createElement("img");
      img.id = "polaroid-img";
      img.alt = "";
      img.addEventListener("error", () => { img.remove(); photo.classList.remove("has-photo"); });
      photo.insertBefore(img, photo.firstChild);
    }
    if (img.getAttribute("src") !== url) img.src = url;
    photo.classList.add("has-photo");
  }

  function setAvatar(url) {
    if (!me()) return;
    me().avatar = url || "";
    paintPolaroid();
    if (view && center().dataset.view === "profile") render();
  }

  function pick() {
    if (busy) return;
    const input = document.getElementById("avatar-file");
    if (input) input.click();
  }

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = ""; 
    if (!file || busy) return;
    if (!IMAGE_TYPES.includes(file.type)) return note("Only JPEG, PNG, GIF or WebP images are allowed", true);
    if (file.size > MAX_IMAGE_BYTES) return note("The picture must be 5 MB or smaller", true);

    busy = true;
    note("Uploading\u2026");
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await fetch("/api/me/avatar", { method: "POST", body: form });
      let data = {};
      try { data = await res.json(); } catch (_) {}
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setAvatar(data.avatar);
      note("Profile picture updated");
    } catch (err) {
      note(err.message, true);
    } finally {
      busy = false;
    }
  }

  async function removeAvatar() {
    if (busy) return;
    busy = true;
    try {
      await api("/api/me/avatar", { method: "DELETE" });
      setAvatar("");
      note("Profile picture removed");
    } catch (err) {
      note(err.message, true);
    } finally {
      busy = false;
    }
  }

  function build() {
    const old = document.getElementById("profile-view");
    if (old) old.remove();
    view = make("section");
    view.id = "profile-view";
    center().appendChild(view);

    postsBox = make("section", "profile-section");
    postsList = make("div", "profile-posts");
    postsEmpty = make("p", "profile-empty hidden", "You haven't posted anything yet.");
    postsMore = make("button", "back-btn hidden", "Load more posts");
    postsMore.type = "button";
    postsMore.addEventListener("click", () => loadPosts(false));
    postsBox.append(make("h3", "profile-h", "My posts"), postsEmpty, postsList, postsMore);
  }

  function paintStory() {
    if (!picBtn) return;
    const has = !!(window.Stories && window.Stories.mine().length);
    picBtn.classList.toggle("has-story", has);
    picBtn.title = has ? "View your story" : "";
    picBtn.setAttribute("aria-label", has ? "View your story" : "Profile picture");
    picBtn.disabled = !has;
  }

  async function loadPosts(reset) {
    if (posts.loading || !postsList) return;
    posts.loading = true;
    if (reset) { posts.loaded = 0; postsList.replaceChildren(); }
    try {
      const rows = await api(`/api/posts?mine=1&limit=${PAGE}&offset=${posts.loaded}`);
      if (!postsList) return; 
      rows.forEach((p) => postsList.append(window.Forum.postCard(p))); 
      posts.loaded += rows.length;
      postsMore.classList.toggle("hidden", rows.length < PAGE);
      postsEmpty.textContent = "You haven't posted anything yet.";
      postsEmpty.classList.toggle("hidden", posts.loaded > 0);
    } catch (err) {
      postsEmpty.textContent = err.message;
      postsEmpty.classList.remove("hidden");
    } finally {
      posts.loading = false;
    }
  }

  function render() {
    const u = me();
    if (!view || !u) return;
    const top = make("div", "profile-top");
    const back = make("button", "back-btn", "\u2190 Back");
    back.type = "button";
    back.setAttribute("aria-label", "Back to the main page");
    back.addEventListener("click", close);
    top.append(back, make("span", "page-date", new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })));

    const pic = window.Chat.avatar(u, false); 
    pic.classList.add("big");
    picBtn = make("button", "profile-pic");     
    picBtn.type = "button";
    picBtn.append(pic);
    picBtn.addEventListener("click", () => { if (window.Stories && window.Stories.mine().length) window.Stories.openMine(0); });

    const plus = make("button", "profile-avatar-add", "+");
    plus.type = "button";
    plus.title = "Change profile picture";
    plus.setAttribute("aria-label", "Change profile picture");
    plus.addEventListener("click", pick);
    const picWrap = make("div", "profile-pic-wrap");
    picWrap.append(picBtn, plus);

    const actions = make("div", "profile-actions");
    const addStory = make("button", "back-btn", "Add story");
    addStory.type = "button";
    addStory.addEventListener("click", () => {
      close();
      if (window.Forum) window.Forum.showView("posts"); 
      if (window.Stories) window.Stories.add();
    });
    const addPost = make("button", "back-btn", "Add post");
    addPost.type = "button";
    addPost.addEventListener("click", () => {
      close();
      if (window.Forum) window.Forum.newPost(); 
    });
    actions.append(addStory, addPost);
    if (u.avatar) {
      const rm = make("button", "back-btn danger", "Remove");
      rm.type = "button";
      rm.addEventListener("click", removeAvatar);
      actions.append(rm);
    }
    const msg = make("p", "profile-note");
    msg.id = "profile-note";
    msg.setAttribute("role", "status");

    const who = make("div", "profile-who");
    who.append(make("h2", "profile-name", u.nickname), make("span", "presence online", "online"),
      make("p", "profile-full", `${u.first_name} ${u.last_name}`), actions, msg);
    const hero = make("div", "profile-hero");
    hero.append(picWrap, who);

    const sections = [
      ["who i am", [["nickname", u.nickname], ["first name", u.first_name], ["last name", u.last_name]]],
      ["the basics", [["age", u.age], ["gender", cap(u.gender)]]],
      ["say hi", [["e-mail", u.email]]],
    ];
    const card = make("section", "profile-me");
    const mh = make("div", "me-head");
    mh.append(make("span", "me-spark", "\u2726"), make("h3", "me-title", "a little bit about me \u2665"), make("span", "me-spark", "\u2726"));
    card.append(mh);
    const grid = make("div", "me-grid");
    sections.forEach(([title, items], i) => {
      const sec = make("div", "me-sec s" + (i + 1));
      sec.append(make("h4", "me-h", title));
      const ul = make("ul", "me-list");
      for (const [label, value] of items) {
        const li = make("li");
        li.append(make("span", "me-k", label + ": "), make("span", "me-v", value === undefined || value === "" ? "-" : String(value)));
        ul.append(li);
      }
      sec.append(ul);
      grid.append(sec);
    });
    card.append(grid, make("span", "me-doodle d1", "\u2661"), make("span", "me-doodle d2", "\u2726"), make("span", "me-doodle d3", "\u2740"));

    view.replaceChildren(top, make("h2", "profile-title", "My Profile"), hero, card, postsBox);
    paintStory();
    applyNote(); 
  }

  async function open() {
    if (!view || !me()) return;
    if (window.Chat) window.Chat.close();     
    render();                                  
    center().dataset.view = "profile";
    if (window.Stories) window.Stories.refresh();
    loadPosts(true);                             
    try {                                     
      const fresh = await api("/api/me");
      if (view && me()) { window.currentUser = fresh; paintPolaroid(); if (center().dataset.view === "profile") render(); }
    } catch (_) { }
  }

  function close() {
    const c = center();
    if (c && c.dataset.view === "profile") c.dataset.view = "home";
  }

  function start(user) {
    build();
    const pic = document.getElementById("profile-open");
    if (pic && !pic.dataset.bound) {
      pic.dataset.bound = "1";
      pic.addEventListener("click", open);
      pic.addEventListener("keydown", (e) => {
        if (e.target === pic && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); }
      });
      const add = document.getElementById("avatar-add");
      if (add) add.addEventListener("click", (e) => { e.stopPropagation(); pick(); }); 
      const file = document.getElementById("avatar-file");
      if (file) file.addEventListener("change", onFile);
    }
    const letter = document.getElementById("polaroid-initial");
    if (letter) letter.textContent = (user.nickname || "?").charAt(0).toUpperCase();
    noteState = { text: "", error: false };
    applyNote();
    paintPolaroid();
  }

  function stop() {
    const old = document.getElementById("profile-view");
    if (old) old.remove();
    view = null;
    const photo = document.querySelector("#profile-open .polaroid-photo");
    if (photo) { const img = photo.querySelector("#polaroid-img"); if (img) img.remove(); photo.classList.remove("has-photo"); }
    picBtn = postsBox = postsList = postsMore = postsEmpty = null;
    posts.loaded = 0; posts.loading = false;
    const c = center();
    if (c && c.dataset.view === "profile") c.dataset.view = "home";
  }

  document.addEventListener("stories:changed", () => { if (view) paintStory(); });

  if (window.Chat) {
    window.Chat.on("avatar", (p) => { if (p && me() && p.user_id === me().id) setAvatar(p.avatar); });
  }

  window.Profile = { start, stop, close };
})();