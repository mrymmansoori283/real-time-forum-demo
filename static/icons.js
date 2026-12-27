window.Icon = (function () {
  "use strict";
  const BASE = "/static/icons/";
  const FILES = { edit: "edit.svg", delete: "delete.svg" };
  const LABELS = { edit: "Edit", delete: "Delete" };

  function node(name, extraClass) {
    const img = document.createElement("img");
    img.className = "icon icon-" + name + (extraClass ? " " + extraClass : "");
    img.src = BASE + FILES[name] + "?v=2";   
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
    img.width = 30;
    img.height = 30;
    img.draggable = false;
    img.decoding = "async";
    return img;
  }
  return { node, label: (name) => LABELS[name] || name };
})();