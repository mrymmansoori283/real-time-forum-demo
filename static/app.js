console.log("forum ui v7: groups tab, profile story/posts, avatars");
// ---------- helpers ----------
const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, {
    method: options.method || "GET",
    headers: { "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

function showMessage(text, type) {
  const el = $("auth-message");
  el.textContent = text;
  el.className = "message " + (type || "");
}

// ---------- friendly validation (replaces the browser's grey "Please fill out this field" bubble) ----------
$("login-form").noValidate = true;
$("register-form").noValidate = true;

function fieldLabel(el) {
  if (el.tagName === "SELECT") return el.options[0].textContent.trim().toLowerCase();
  return (el.placeholder || el.name).replace(/\s*\(.*\)/, "").toLowerCase();
}

// Returns true when every field is fine; otherwise shows the note on the cover and highlights the first bad field.
function validateForm(form) {
  form.querySelectorAll(".invalid").forEach((x) => x.classList.remove("invalid"));
  for (const el of form.elements) {
    if (!el.willValidate || el.checkValidity()) continue;
    const v = el.validity, name = fieldLabel(el);
    let msg;
    if (v.valueMissing) msg = el.tagName === "SELECT" ? `Please pick your ${name}` : `Don't forget your ${name}`;
    else if (v.typeMismatch) msg = "That e-mail doesn't look quite right";
    else if (v.tooShort) msg = `Your ${name} needs at least ${el.minLength} characters`;
    else if (v.rangeUnderflow || v.rangeOverflow) msg = `Your ${name} should be between ${el.min} and ${el.max}`;
    else msg = "Something looks off here";
    el.classList.add("invalid");
    showMessage(msg, "error");
    el.focus();
    return false;
  }
  return true;
}
document.addEventListener("input", (e) => e.target.classList && e.target.classList.remove("invalid"));

// ---------- view switching (the book opens and closes) ----------
const book = $("book");

// closed book = login/register on the cover; open book = the notebook
function showAuth() {
  book.classList.remove("open");
  book.classList.add("closed");
}

// instant = true when a saved session is restored on page load (no opening animation)
function showApp(user, instant) {
  $("current-user").textContent = user.nickname;
  if (instant) book.classList.add("instant");
  onLoggedIn(user);
  book.classList.remove("closed");
  book.classList.add("open");
  if (!instant) { setTimeout(Book.syncLeaf, 450); setTimeout(Book.syncLeaf, 1250); } // back of the last sheet = real left page
  if (instant) { void book.offsetWidth; book.classList.remove("instant"); }
}

function showTab(which) {
  const login = which === "login";
  $("login-form").classList.toggle("hidden", !login);
  $("register-form").classList.toggle("hidden", login);
  $("tab-login").classList.toggle("active", login);
  $("tab-register").classList.toggle("active", !login);
  showMessage("");
}

function onLoggedIn(user) {
  window.currentUser = user;
  Chat.start(user);
  Stories.start(user); 
  Forum.start(user);   
  Profile.start(user); 
  Groups.start(user);  
}

// ---------- events ----------
$("tab-login").addEventListener("click", () => showTab("login"));
$("tab-register").addEventListener("click", () => showTab("register"));

$("register-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;
  const body = Object.fromEntries(new FormData(form));
  body.age = parseInt(body.age, 10);
  try {
    await api("/api/register", { method: "POST", body });
    Tour.markPending(body.nickname.trim()); 
    form.reset();
    showTab("login");
    showMessage("Account created! You can log in now.", "ok");
  } catch (err) {
    showMessage(err.message, "error");
  }
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;
  const body = Object.fromEntries(new FormData(form));
  try {
    await api("/api/login", { method: "POST", body });
    form.reset();
    const user = await api("/api/me");
    showApp(user);
    Tour.maybeStart(user, 1700); 
  } catch (err) {
    showMessage(err.message, "error");
  }
});

$("logout-btn").addEventListener("click", async () => {
  Book.syncLeaf(); 
  try { await api("/api/logout", { method: "POST" }); } catch (_) {}
  Chat.stop();
  Stories.stop(); 
  Forum.stop();   
  Profile.stop();
  Groups.stop();
  window.currentUser = null;
  showTab("login");
  showAuth();
});

// ---------- startup: am I already logged in? ----------
(async function init() {
  try {
    const user = await api("/api/me");
    showApp(user, true);
    Tour.maybeStart(user, 600); 
  } catch (_) {
    showAuth();
  }
  book.classList.remove("pending"); 
})();

// ---------- notebook UI glue (sidebar nav, date, search) ----------
(function () {
  const titles = { posts: "The Daily Pages", groups: "Groups" };

 function setActive(which) {
  document.querySelectorAll("#side-nav button").forEach((b) =>
    b.classList.toggle("active",
      b.dataset.cat === undefined ? b.dataset.go === which 
      : which === "posts" && (window.matchMedia("(max-width: 960px)").matches ? b.dataset.go === "posts" : b.dataset.cat === Forum.category()))
  );

  if (titles[which]) {
    $("page-title").textContent = titles[which];
  }

  const stories = $("stories");

  if (stories) {
    stories.classList.toggle("hidden", which === "groups");
  }
}

  const small = window.matchMedia("(max-width: 960px)");
  const pageEl = () => document.querySelector("#app-view .page");
  let fromList = false; 
  function showList(on) {
    const p = pageEl();
    if (p) p.classList.toggle("show-right", !!on && small.matches);
    if (on && small.matches) setActive("messages");
  }
  function placeSearch() {
    const search = document.querySelector("#app-view label.search");
    if (!search) return;
    if (small.matches) document.querySelector("#center > .page-head").after(search);
    else $("right").prepend(search);
    if (!small.matches) { showList(false); fromList = false; }
  }
  (small.addEventListener ? small.addEventListener("change", placeSearch) : small.addListener(placeSearch));
  placeSearch();
  $("right").addEventListener("click", (e) => {
    if (e.target.closest(".chat-user, li.group-item, button[data-action=new]")) { fromList = true; showList(false); }
  });
  document.addEventListener("click", (e) => {
    if (fromList && small.matches && e.target.closest("#chat-close")) { fromList = false; showList(true); }
  });

  function goHome() { Chat.close(); Profile.close(); fromList = false; showList(false); }

  document.addEventListener("click", (e) => { if (e.target.closest(".fm-toast.click")) goHome(); }, true);

  $("side-nav").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go], button[data-cat]");
    if (!b) return;
    const go = b.dataset.go;
    if (b.dataset.cat !== undefined) { 
      goHome();
      Forum.pickCategory(b.dataset.cat);
      setActive("posts");
      return;
    }
    if (go === "messages") { 
      Groups.showTab("messages");
      showList(true);
      if (!small.matches) $("chat-users")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const target = [...document.querySelectorAll("nav.fm-nav button")].find((x) => x.textContent.toLowerCase() === go);
    if (target) target.click();
    setActive(go);
  });

  new MutationObserver(() => {
    const active = document.querySelector("nav.fm-nav button.active");
    if (active) setActive(active.textContent.toLowerCase());
  }).observe($("feed"), { subtree: true, attributes: true, attributeFilter: ["class"] });

  $("page-date").textContent = new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

  $("post-search").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll("#feed .fm-card").forEach((c) => {
      c.classList.toggle("hidden", q !== "" && !c.textContent.toLowerCase().includes(q));
    });
  });
})();

// ---- eye button inside the password boxes ----
(function () {
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5.5 19 1.5 12 1.5 12a19.5 19.5 0 0 1 4.6-5.4M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10.5 7 10.5 7a19.6 19.6 0 0 1-2.6 3.5M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M2 2l20 20"/></svg>';

  document.querySelectorAll('#auth-view input[type="password"]').forEach((input) => {
    const wrap = document.createElement("span");
    wrap.className = "pw-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pw-eye";
    btn.innerHTML = EYE;
    btn.title = "Show password";
    btn.setAttribute("aria-label", "Show password");
    btn.setAttribute("aria-pressed", "false");
    wrap.appendChild(btn);

    btn.addEventListener("mousedown", (e) => e.preventDefault()); 
    btn.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.innerHTML = show ? EYE_OFF : EYE;
      btn.title = show ? "Hide password" : "Show password";
      btn.setAttribute("aria-label", btn.title);
      btn.setAttribute("aria-pressed", String(show));
    });
    if (input.form) input.form.addEventListener("submit", () => {
      if (input.type === "text") btn.click();
    });
  });
})();