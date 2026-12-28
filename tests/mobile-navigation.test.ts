import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript") as typeof import("typescript");
const source = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
const start = source.indexOf("  useEffect(() => {", source.indexOf("// While the mobile menu is open:"));
const endMarker = "  }, [mobileMenuOpen, tab]);";
const end = source.indexOf(endMarker, start);
assert.ok(start >= 0 && end >= 0, "mobile navigation effect must exist");
const effect = ts.transpileModule(source.slice(start, end + endMarker.length), {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;

function setup(options: { disabled?: number[]; hidden?: number[]; current?: number } = {}) {
  const listeners: Record<string, (event: any) => void> = {};
  const mediaListeners: Record<string, () => void> = {};
  const media = {
    matches: true,
    addEventListener: (name: string, handler: () => void) => { mediaListeners[name] = handler; },
    removeEventListener: (name: string) => { delete mediaListeners[name]; },
  };
  const body = {};
  const document: any = {
    body,
    activeElement: body,
    addEventListener: (name: string, handler: (event: any) => void) => { listeners[name] = handler; },
    removeEventListener: (name: string) => { delete listeners[name]; },
    getElementById: (id: string) => id === "mobile-nav-menu" ? menu : id === "tab-live" ? desktopTab : null,
  };
  const makeElement = () => ({
    tabIndex: 0,
    disabled: false,
    hidden: false,
    visibility: "visible",
    inert: false,
    current: false,
    focus() { document.activeElement = this; },
    matches(selector: string) { return selector === ":disabled" && this.disabled; },
    closest(selector: string) { return selector === "[inert]" && this.inert ? this : null; },
    getClientRects() { return this.hidden ? [] : [{}]; },
    getAttribute(name: string) { return name === "aria-current" && this.current ? "page" : null; },
  });
  const items = Array.from({ length: 3 }, makeElement);
  for (const index of options.disabled ?? []) items[index].disabled = true;
  for (const index of options.hidden ?? []) items[index].visibility = "hidden";
  if (options.current !== undefined) items[options.current].current = true;
  const menu = { focus() { document.activeElement = this; }, querySelectorAll: () => items };
  const toggle = makeElement();
  const desktopTab = makeElement();
  let open = true;
  let cleanup: (() => void) | undefined;
  runInNewContext(effect, {
    useEffect: (callback: () => () => void) => { cleanup = callback(); },
    mobileMenuOpen: true,
    tab: "live",
    document,
    window: { getComputedStyle: (el: typeof items[number]) => ({ visibility: el.visibility }), matchMedia: () => media },
    mobileNavRef: { current: { contains: (el: unknown) => el === menu || el === toggle || items.includes(el as typeof items[number]) } },
    mobileMenuButtonRef: { current: toggle },
    setMobileMenuOpen: (value: boolean) => { open = value; },
  });
  const key = (name: string, shiftKey = false) => {
    let prevented = false;
    listeners.keydown({ key: name, shiftKey, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  return { document, items, menu, toggle, desktopTab, media, mediaListeners, listeners, key, cleanup, isOpen: () => open };
}

test("initial focus and Tab wrap use currently visible and enabled elements", () => {
  const s = setup({ disabled: [0], current: 0 });
  assert.equal(s.document.activeElement, s.items[1]);
  s.items[2].visibility = "hidden";
  assert.equal(s.key("Tab"), true);
  assert.equal(s.document.activeElement, s.items[1]);
  assert.equal(s.key("Tab", true), true);
  assert.equal(s.document.activeElement, s.items[1]);
  s.items[2].visibility = "visible";
  s.items[1].inert = true;
  assert.equal(s.key("Tab"), true);
  assert.equal(s.document.activeElement, s.items[2]);
});

test("an empty dialog retains focus and recovers when an item becomes available", () => {
  const s = setup({ disabled: [0, 1, 2] });
  assert.equal(s.document.activeElement, s.menu);
  assert.equal(s.key("Tab"), true);
  assert.equal(s.document.activeElement, s.menu);
  s.items[1].disabled = false;
  assert.equal(s.key("Tab", true), true);
  assert.equal(s.document.activeElement, s.items[1]);
});

test("Escape restores the toggle; desktop closes and focuses the selected tab without stealing unrelated focus", () => {
  const escape = setup();
  assert.equal(escape.key("Escape"), true);
  assert.equal(escape.isOpen(), false);
  assert.equal(escape.document.activeElement, escape.toggle);
  escape.cleanup?.();
  assert.equal(escape.listeners.keydown, undefined);
  assert.equal(escape.mediaListeners.change, undefined);

  const desktop = setup();
  desktop.media.matches = false;
  desktop.mediaListeners.change();
  assert.equal(desktop.isOpen(), false);
  assert.equal(desktop.document.activeElement, desktop.desktopTab);

  const outside = setup();
  const other = {};
  outside.document.activeElement = other;
  outside.media.matches = false;
  outside.mediaListeners.change();
  assert.equal(outside.document.activeElement, other);
});
