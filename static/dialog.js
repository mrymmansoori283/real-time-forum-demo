window.Dialog = (function () {
  "use strict";
  const { make } = window.UI;

  function open({ title, message, okText, cancelText, danger, alertOnly }) {
    return new Promise((resolve) => {
      const previous = document.activeElement;

      const overlay = make("div", "dlg-overlay");
      const box = make("div", "dlg-box" + (danger ? " danger" : ""));
      box.setAttribute("role", alertOnly ? "alertdialog" : "dialog");
      box.setAttribute("aria-modal", "true");
      const titleEl = make("h3", "dlg-title", title);
      const msgEl = make("p", "dlg-message", message);
      box.setAttribute("aria-labelledby", (titleEl.id = "dlg-title"));
      box.setAttribute("aria-describedby", (msgEl.id = "dlg-message"));

      const actions = make("div", "dlg-actions");
      const cancel = make("button", "dlg-btn dlg-cancel", cancelText);
      cancel.type = "button";
      const ok = make("button", "dlg-btn dlg-ok", okText);
      ok.type = "button";
      if (!alertOnly) actions.append(cancel);
      actions.append(ok);
      box.append(titleEl, msgEl, actions);
      overlay.append(box);
      document.body.append(overlay);
      requestAnimationFrame(() => overlay.classList.add("show"));
      (alertOnly || !danger ? ok : cancel).focus();

      function close(result) {
        document.removeEventListener("keydown", onKey, true);
        overlay.classList.remove("show");
        setTimeout(() => overlay.remove(), 160);
        if (previous && previous.focus) { try { previous.focus(); } catch (_) {} }
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); }
        else if (e.key === "Tab") { 
          const items = alertOnly ? [ok] : [cancel, ok];
          const i = items.indexOf(document.activeElement);
          e.preventDefault();
          items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
        }
      }
      document.addEventListener("keydown", onKey, true);
      ok.addEventListener("click", () => close(true));
      cancel.addEventListener("click", () => close(false));
      overlay.addEventListener("mousedown", (e) => { if (e.target === overlay && !alertOnly) close(false); });
    });
  }

  return {
    confirm: (message, o = {}) => open({
      title: o.title || "Are you sure?", message, okText: o.okText || "OK", cancelText: o.cancelText || "Cancel", danger: o.danger !== false,
    }),
    alert: (message, o = {}) => open({
      title: o.title || "Oops", message, okText: o.okText || "OK", alertOnly: true, danger: false,
    }),
  };
})();