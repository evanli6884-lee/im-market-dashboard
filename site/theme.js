"use strict";

const deskTheme = (() => {
  const root = document.documentElement;
  const controls = document.querySelectorAll("#theme-picker button[data-theme]");
  const types = new Set(["light", "dark", "white"]);
  const storageKey = "im-desk-theme";
  const colorNames = [
    "text", "dim", "blue", "amber", "up", "down", "iv", "prior", "forward", "oi-call", "oi-put",
    "grid-line", "cursor", "cursor-bg", "cursor-text", "axis-zero", "guide", "basis-a", "basis-b",
    "basis-c", "basis-d", "tag-text", "gex-call", "gex-put", "gex-flip"
  ];
  let palette;

  function apply(value, persist = false) {
    const mode = value === "fog" ? "white" : types.has(value) ? value : "dark";
    root.dataset.theme = mode;
    const style = getComputedStyle(root);
    palette = Object.fromEntries(colorNames.map(name => [name, style.getPropertyValue("--" + name).trim()]));
    for (const button of controls) button.setAttribute("aria-pressed", button.dataset.theme === mode);
    if (persist) {
      try { localStorage.setItem(storageKey, mode); } catch {}
    }
    window.dispatchEvent(new Event("desk-themechange"));
  }

  let preferred;
  try { preferred = localStorage.getItem(storageKey); } catch {}
  apply(preferred);
  for (const button of controls) button.addEventListener("click", () => apply(button.dataset.theme, true));
  window.addEventListener("storage", event => {
    if (event.key === storageKey) apply(event.newValue);
  });
  return {color: name => palette[name]};
})();
