window.Emoji = (function () {
  "use strict";

  const BASE = "/static/emojis/";

  const MAP = {
    "👍": { file: "like.svg",  label: "Like" },
    "❤️": { file: "love.svg",  label: "Love" },
    "😂": { file: "laugh.svg", label: "Haha" },
    "🥰": { file: "blush.svg", label: "Sweet" },
    "😢": { file: "cry.svg",   label: "Sad" },
    "😡": { file: "angry.svg", label: "Angry" },
    "😮": { file: "blush.svg", label: "Sweet" },  
    "🔥": { file: "fire.svg",  label: "Fire" },
  };

  const LIST = ["👍", "❤️", "😂", "🥰", "😢", "😡", "🔥"];

  function key(e) { return e === "❤" ? "❤️" : e; }

  function node(e, cls) {
    const info = MAP[key(e)];
    if (!info) {
      const s = document.createElement("span");
      s.className = "emoji emoji-text" + (cls ? " " + cls : "");
      s.textContent = e;
      return s;
    }
    const img = document.createElement("img");
    img.className = "emoji" + (cls ? " " + cls : "");
    img.src = BASE + info.file;
    img.alt = e;
    img.title = info.label;
    img.width = 24;
    img.height = 24;
    img.draggable = false;
    img.decoding = "async";
    return img;
  }

  function label(e) { return (MAP[key(e)] || {}).label || e; }

  return { LIST, node, label };
})();