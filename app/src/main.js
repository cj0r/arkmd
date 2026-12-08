// ArkMD UI, shared by desktop and Android (and iOS later). The reader is the shared viewer.html in an
// iframe; the editor is CodeMirror 6. Files, dialogs and the window go through platform.js.
import { createEditor } from "./editor.js";
import { platform, baseName, isMac, keyLabel } from "./platform.js";
import * as F from "./format.js";
import { svg } from "./icons.js";
import { createTabs } from "./tabs.js";
import { docText } from "./eol.js";
import { isFreshInstall, firstRunTheme } from "./firstrun.js";
import { shouldAutoCheck, summarizeNotes, describeDownload, restorePending } from "./updates.js";
import { AUTOSAVE_DELAYS, AUTOSAVE_DEFAULT, normalizeDelay, autosaveWaitMs, delayLabel } from "./autosave.js";
import { parseThemeCss, newThemeId } from "./usertheme.js";
import { SHORTCUTS, KEY } from "./shortcuts.js";
import { outline as parseOutline, currentIndex } from "./outline.js";
import { stats, formatStats } from "./stats.js";
import * as R from "./recent.js";
import * as FL from "./folders.js";
import { searchFolders } from "./foldersearch.js";
import { swipeDirection } from "./swipe.js";
import { NotTextError } from "./encoding.js";
import { parseLink, wikilinkTarget, imageType } from "./links.js";
import { extensionForType, isImagePath, pastedStem, altFromPath, pastesAsImage } from "./images.js";
import { findMatches, buildPattern, expandReplacement, nextIndex } from "./find.js";
import { newFileName, fileNameProblem } from "./filename.js";
import { fileKey, formatWhen, formatSize, lineDelta, draftsToOffer, pushClosed } from "./history.js";
import * as hdb from "./historydb.js";

const $ = (id) => document.getElementById(id);

// Same set and order as the Android app (app/src/main/java/app/arkmd/Fonts.kt).
const FONTS = [
  { id: "system", name: "System", dir: null, note: "Platform default" },
  { id: "firasans", name: "Fira Sans", dir: "firasans", note: "Humanist sans-serif, easy reading" },
  { id: "atkinsonhyperlegible", name: "Atkinson Hyperlegible", dir: "atkinsonhyperlegible", note: "Designed for maximum legibility" },
  { id: "sourceserif4", name: "Source Serif 4", dir: "sourceserif4", note: "Classic serif for long reading" },
  { id: "lora", name: "Lora", dir: "lora", note: "Warm contemporary serif", kind: "variable" },
  { id: "quattro", name: "iA Writer Quattro", dir: "quattro", note: "The iA Writer writing font" },
  { id: "jetbrainsmono", name: "JetBrains Mono", dir: "jetbrainsmono", note: "Modern coding monospace", kind: "mono" },
  { id: "meslo", name: "Meslo LG", dir: "meslo", note: "Classic terminal monospace (Menlo)", kind: "mono" },
];
const fontById = (id) => FONTS.find((f) => f.id === id) || FONTS[0];

// ------------------------------------------------------------------ settings (per-device, local)
const store = {
  get(k, d) { try { const v = localStorage.getItem("ark." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ark." + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

// ------------------------------------------------------------------ state
let themes = {};
let theme = null;
let readerReady = false;
const tabs = createTabs();
const cur = () => tabs.active;
const mode = () => cur()?.mode ?? "home";

const editor = createEditor($("editor"), {
  onCursor() { scheduleStatus(); },
  onChange(text) { const t = cur(); if (t) { setDirty(t, text !== t.saved); scheduleDraft(); scheduleAutosave(); } updateUndoButtons(); refreshFindSoon(); },
  extraKeys: [
    { key: "Mod-b", run: () => (format((t, s, e) => F.wrap(t, s, e, "**")), true) },
    { key: "Mod-i", run: () => (format((t, s, e) => F.wrap(t, s, e, "*")), true) },
    { key: "Mod-k", run: () => (format(F.link), true) },
    { key: "Mod-Shift-x", run: () => (format((t, s, e) => F.wrap(t, s, e, "~~")), true) },
    { key: "Mod-Shift-h", run: () => (format((t, s, e) => F.wrap(t, s, e, "==")), true) },
    { key: "Mod-`", run: () => (format((t, s, e) => F.wrap(t, s, e, "`")), true) },
    { key: "Mod-Shift-8", run: () => (format((t, s, e) => F.list(t, s, e, "bullet")), true) },
    { key: "Mod-Shift-7", run: () => (format((t, s, e) => F.list(t, s, e, "numbered")), true) },
    { key: "Mod-Shift-9", run: () => (format((t, s, e) => F.list(t, s, e, "task")), true) },
    { key: "Mod-Shift-q", run: () => (format(F.quote), true) },
    { key: "Mod-Shift-k", run: () => (format(F.codeBlock), true) },
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ key: `Mod-${n}`, run: () => (format((t, s, e) => F.toggleHeading(t, s, e, n)), true) })),
    { key: "Mod-0", run: () => (format((t, s, e) => F.heading(t, s, e, 0)), true) },
    { key: "Enter", run: () => { const [s, e] = editor.selection(); const ed = F.endEmptyTask(editor.docString(), s, e); if (!ed) return false; editor.applyEdit(ed); return true; } },
    // Tab on a heading goes one level deeper and on a list item nests it; anywhere else it indents as usual.
    { key: "Tab", run: () => tabEdit(1) },
    { key: "Shift-Tab", run: () => tabEdit(-1) },
  ],
});

// ------------------------------------------------------------------ theme + fonts
function cssVars(t, size) {
  const map = { bg: "bg", "bg-alt": "bgAlt", surface: "surface", fg: "fg", "fg-muted": "fgMuted", accent: "accent",
    link: "link", selection: "selection", h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6", bold: "bold",
    italic: "italic", "code-fg": "codeFg", "quote-border": "quoteBorder", checkbox: "checkbox", tag: "tag", red: "red",
    orange: "orange", yellow: "yellow", green: "green", cyan: "cyan", purple: "purple" };
  const v = {};
  for (const [css, key] of Object.entries(map)) v[css] = t[key];
  for (const [k, c] of Object.entries(t.hljs)) v["hl-" + k] = c;
  if (t.soft) v["fg-soft"] = t.soft;
  v["font-size"] = size + "px";
  v["content-width"] = widthCss(contentWidth());
  return v;
}

function fontFaces(family, f) {
  if (!f.dir) return "";
  const face = (file, weight, style) =>
    `@font-face{font-family:${family};src:url('/fonts/${f.dir}/${file}.ttf');font-weight:${weight};font-style:${style};}`;
  if (f.kind === "variable") return face("regular", "400 700", "normal") + face("italic", "400 700", "italic");
  return face("regular", 400, "normal") + face("bold", 700, "normal") +
    (f.kind === "mono" ? "" : face("italic", 400, "italic") + face("bolditalic", 700, "italic"));
}

/** The theme as displayed: official colours, plus WCAG AA adjustments unless contrast mode is off. */
function effective(t) {
  if (!store.get("contrastAA", true) || !t.aa) return t;
  const { hljs, ...rest } = t.aa;
  return { ...t, ...rest, hljs: { ...t.hljs, ...(hljs || {}) } };
}

/** The theme to show now. With "Match system light/dark" on, the OS decides between the chosen dark and light themes. */
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
function activeThemeKey() {
  const fixed = store.get("theme", DEFAULT_THEME);
  if (!store.get("autoTheme", false)) return fixed;
  return systemDark.matches ? store.get("themeDark", themes[fixed]?.dark ? fixed : "basic-dark") : store.get("themeLight", !themes[fixed]?.dark ? fixed : "basic-light");
}
function useActiveTheme() { theme = themes[activeThemeKey()] || themes[DEFAULT_THEME]; }

const DEFAULT_THEME = "one-dark-pro";       // the most widely installed editor theme; only new installs use it
const WIDTHS = [
  { key: "narrow", label: "Narrow", sub: "A narrow column, about 760 px", px: 760 },
  { key: "medium", label: "Medium", sub: "About 960 px", px: 960 },
  { key: "wide", label: "Wide", sub: "About 1200 px", px: 1200 },
  { key: "wider", label: "Wider", sub: "About 1500 px", px: 1500 },
  { key: "full", label: "Full width", sub: "Fills the window", px: null },
];
const contentWidth = () => WIDTHS.find((w) => w.key === store.get("contentWidth", "wide")) || WIDTHS[2];
const widthCss = (w) => (w.px ? `${w.px}px` : "100%");
const SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28];
const textSize = () => store.get("fontSize", platform.mobile ? 18 : 16);

function applyLook() {
  editor.setTyping(store.get("spellcheck", true));
  editor.setLineNumbers(store.get("lineNumbers", false));
  editor.setAutoClose(store.get("autoClose", true));
  editor.setTagClose(store.get("autoCloseTags", true));
  const t = effective(theme);
  const size = textSize();
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries({ bg: t.bg, "bg-alt": t.bgAlt, surface: t.surface, fg: t.fg, "fg-muted": t.fgMuted, accent: t.accent, h1: t.h1 }))
    root.setProperty("--" + k, v);
  root.setProperty("--content-width", widthCss(contentWidth()));
  document.documentElement.style.colorScheme = t.dark ? "dark" : "light";
  platform.setChrome(t.bg, t.dark);

  const editFont = fontById(store.get("editFont", "system"));
  $("fontfaces").textContent =
    fontFaces("ArkEdit", editFont) +
    fontFaces("ArkMono", { dir: "jetbrainsmono", kind: "mono" }) +
    FONTS.filter((f) => f.dir).map((f) => fontFaces("ArkPrev-" + f.id, { ...f, kind: f.kind === "variable" ? "variable" : "mono" })).join("");
  editor.setLook(t, editFont.dir ? "ArkEdit, var(--font-ui)" : "var(--font-ui)", size);

  if (readerReady) {
    const w = $("reader").contentWindow;
    w.applyTheme(cssVars(t, size));
    const rf = fontById(store.get("readFont", "system"));
    w.setFont(rf.dir, rf.kind || "static");
    w.setImagePolicy?.(store.get("remoteImages", "ask"));
  }
}

// ------------------------------------------------------------------ tabs and documents
function setDirty(t, d) {
  if (t.dirty === d) return;
  t.dirty = d;
  updateChrome();
}

const textOf = (t) => (t === cur() ? editor.getText() : docText(t.state));

// The room left for the document: with a phone on its side and the keyboard open there is little, and the layout shrinks to fit.
// It measures the page itself (window minus the bars the system and keyboard take), not #content, which changes when the
// status bar is hidden and would flip the class back and forth.
new ResizeObserver((entries) => document.body.classList.toggle("short", entries[0].contentRect.height < 250)).observe(document.body);

// ---- Status bar: line, column, words, characters and size of the open document ----------------------------
let statusTimer = null;
function scheduleStatus() {
  if (statusTimer || !store.get("statusBar", false)) return;
  statusTimer = setTimeout(() => { statusTimer = null; updateStatus(); }, 150);
}
function updateStatus() {
  const bar = $("statusbar");
  const on = store.get("statusBar", false) && !!cur();
  bar.hidden = !on;
  document.body.classList.toggle("has-statusbar", on);     // the outline's own counts would repeat the bar's
  if (!on) return;
  const text = editor.getText();
  const info = mode() === "edit" ? editor.cursorInfo() : null;
  const part = info?.selected ? stats(info.selected) : stats(text);
  const n = (v, one, many) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;
  const bytes = new TextEncoder().encode(text).length;
  const size = bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  const items = [];
  if (info) items.push(`Line ${info.line}, column ${info.column}`);
  const sel = info?.selected ? " selected" : "";
  items.push(n(part.words, "word", "words") + sel, n(part.characters, "character", "characters") + sel, size);
  if (!info?.selected && part.minutes) items.push(`${part.minutes} min read`);
  bar.replaceChildren(...items.map((t) => { const s = document.createElement("span"); s.textContent = t; return s; }));
}

function updateChrome() {
  refreshDockedPane();
  const t = cur();
  const open = !!t;
  platform.setTitle(open ? `${t.dirty ? "• " : ""}${t.name} — ${appTitle}` : appTitle);
  $("btn-save").hidden = !(open && t.dirty);
  $("btn-format").hidden = mode() !== "edit";
  $("btn-outline").hidden = !open;
  $("btn-find").hidden = !open;
  if (!open) closeFind();
  $("find-more").hidden = mode() !== "edit";
  if (!open) closeOutline();
  for (const id of ["btn-undo", "btn-redo"]) $(id).hidden = mode() !== "edit";
  updateUndoButtons();
  $("btn-format").classList.toggle("on", store.get("formatBar", true));
  $("btn-format").setAttribute("aria-pressed", String(store.get("formatBar", true)));
  $("home").hidden = open;
  $("reader").hidden = mode() !== "read";
  $("editor").hidden = mode() !== "edit";
  $("toggle").hidden = !open;
  const showBar = mode() === "edit" && store.get("formatBar", true);
  $("formatbar").hidden = !showBar;
  $("toggle").classList.toggle("raised", showBar);
  $("toggle").innerHTML = svg(mode() === "edit" ? "view" : "edit");
  $("toggle").title = mode() === "edit" ? "Read (Ctrl+E)" : "Edit (Ctrl+E)";
  $("toggle").setAttribute("aria-label", mode() === "edit" ? "Switch to reading" : "Switch to editing");
  renderTabs();
  updateStatus();
}

let tabDragged = false;      // true just after a drag, so the click that ends it doesn't also switch tabs

/** Drag a tab sideways to reorder it (mouse and pen; touch keeps scrolling the strip). */
function startTabDrag(e, t) {
  if (e.button !== 0 || e.pointerType === "touch" || tabs.count < 2) return;
  const strip = $("tabs");
  const startX = e.clientX;
  let dragging = false, target = tabs.all.indexOf(t);
  const mark = (to) => strip.querySelectorAll(".tab").forEach((el, i) => {
    el.classList.toggle("drop-before", dragging && i === to && to <= tabs.all.indexOf(t));
    el.classList.toggle("drop-after", dragging && i === to && to > tabs.all.indexOf(t));
  });
  const move = (ev) => {
    if (!dragging && Math.abs(ev.clientX - startX) < 6) return;
    dragging = true;
    strip.classList.add("reordering");
    const els = [...strip.querySelectorAll(".tab")];
    target = els.findIndex((el) => ev.clientX < el.getBoundingClientRect().right);
    if (target < 0) target = els.length - 1;
    mark(target);
  };
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    strip.classList.remove("reordering");
    if (!dragging) return;
    tabDragged = true; setTimeout(() => { tabDragged = false; }, 0);
    tabs.move(t.id, target);
    renderTabs();
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
}

/** Move the active tab one place left (-1) or right (+1). */
function moveTab(dir) {
  const t = cur();
  if (!t) return;
  const to = tabs.all.indexOf(t) + dir;
  if (to < 0 || to >= tabs.count) return;
  tabs.move(t.id, to);
  renderTabs();
}

/** The tab strip: one button per open file with a close (x) button; rebuilt on every change. */
function renderTabs() {
  const strip = $("tabs");
  const hadFocus = strip.contains(document.activeElement);
  const active = cur();
  const pinnedNow = recents();
  strip.replaceChildren(...tabs.all.map((t) => {
    const el = document.createElement("div");
    el.className = "tab" + (t === active ? " active" : "");
    el.title = platform.mobile ? t.name : t.ref || t.name;
    const main = document.createElement("button");
    main.className = "tab-main"; main.dataset.tab = t.id;
    if (t === active) main.setAttribute("aria-current", "true");
    if (t.dirty) {
      const dot = document.createElement("span"); dot.className = "dot"; dot.setAttribute("aria-hidden", "true"); dot.textContent = "●";
      main.append(dot);
    }
    if (t.ref && recentOn() && R.isPinned(pinnedNow, t.ref)) {
      const star = document.createElement("span"); star.className = "pin-mark"; star.setAttribute("aria-hidden", "true"); star.textContent = "★";
      main.append(star);
    }
    main.append(t.name);
    if (t.ref && recentOn() && R.isPinned(pinnedNow, t.ref)) { const sr = document.createElement("span"); sr.className = "sr-only"; sr.textContent = " (pinned)"; main.append(sr); }
    if (t.dirty) { const sr = document.createElement("span"); sr.className = "sr-only"; sr.textContent = " (unsaved changes)"; main.append(sr); }
    main.onclick = () => { if (!tabDragged) activateTab(t.id); };
    main.onpointerdown = (e) => startTabDrag(e, t);
    main.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } };
    main.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };   // no middle-click autoscroll
    main.onkeydown = (e) => {
      const i = tabs.all.indexOf(t);
      const go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.count - 1 }[e.key];
      if (go !== undefined && tabs.all[go]) { e.preventDefault(); activateTab(tabs.all[go].id); }
      if (e.key === "Delete") { e.preventDefault(); closeTab(t.id); }
    };
    const x = document.createElement("button");
    x.className = "tab-x"; x.innerHTML = svg("close"); x.title = "Close"; x.setAttribute("aria-label", `Close ${t.name}`);
    x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    el.append(main, x);
    return el;
  }));
  const activeMain = strip.querySelector(".tab.active .tab-main");
  activeMain?.scrollIntoView({ inline: "nearest", block: "nearest" });
  if (hadFocus) activeMain?.focus({ preventScroll: true });
}

const imageBlobs = new Map();
let imageUrls = [];      // temporary addresses of the images shown in the reader, released on the next render

/** Open a file linked from the document (a relative link or a [[wikilink]]), then jump to its heading if one was given. */
async function openLinkedFile(path, fragment = "") {
  const t = cur();
  if (!t?.ref || !platform.openLinked) { toast("Linked files open on desktop only, from a saved file."); return; }
  try {
    let abs;
    try {
      abs = await platform.openLinked(t.ref, path);
    } catch (e) {
      const outside = String(e?.message || e).match(/^outside:(.+)$/s)?.[1];
      if (!outside) throw e;
      const choice = await ask("Open a file outside this folder?", `This link points to a file outside the document's folder: ${outside}`, ["Open it", "Cancel"]);
      if (choice !== 0) return;
      abs = await platform.openLinked(t.ref, path, true);
    }
    await openRef(abs, baseName(abs));
    if (fragment && cur()?.mode === "read" && readerReady) setTimeout(() => $("reader").contentWindow.scrollToAnchor(fragment), 150);
  } catch (e) {
    logError("Open linked file", e);
    toast(`Could not open ${path}: ${e.message || e}`);
  }
}

function render(scroll = 0) {
  imageUrls.forEach((u) => URL.revokeObjectURL(u)); imageUrls = []; imageBlobs.clear();
  if (readerReady && cur()) { $("reader").contentWindow.render(editor.getText(), scroll); refreshFindSoon(); }
}

/** Store the visible editor/reader view in the active tab before leaving it. */
function snapshot() {
  const t = cur();
  if (!t) return;
  t.state = editor.getState();
  t.scroll = t.mode === "edit" ? editor.scrollFraction() : readerReady ? $("reader").contentWindow.scrollFraction() : 0;
}

/** Make the active tab visible: load its state into the editor and render or focus it. */
/** Let go of what the hidden reader holds: the temporary picture addresses and, for a large document, its rendered page. */
function releaseReader() {
  imageUrls.forEach((u) => URL.revokeObjectURL(u)); imageUrls = []; imageBlobs.clear();
  if (readerReady) $("reader").contentWindow.releaseDocument?.();
}

function show() {
  const t = cur();
  if (!t) { editor.setText(""); releaseReader(); renderRecents(); updateChrome(); return; }
  editor.setState(t.state);
  updateChrome();
  revealFileInTree(t.ref);
  if (t.mode === "read") render(t.scroll);
  else { releaseReader(); editor.scrollToFraction(t.scroll); editor.view.focus(); refreshFindSoon(); }
}

function openTab(props) {
  snapshot();
  const text = props.text ?? "";
  const saved = props.saved ?? text;     // a recovered draft opens with its unsaved text and the text it was based on
  tabs.add({ ...props, saved, dirty: text !== saved, draftKey: props.draftKey || newDraftKey(), state: editor.newState(text) });
  claimFile(props.ref, props.name);
  show();
}

// Windows and Linux: with several ArkMD windows allowed, tell the user when another window has the same file open.
const claimedRefs = new Set();
function claimFile(ref, name) {
  if (!ref || !platform.claimFile || claimedRefs.has(ref)) return;
  claimedRefs.add(ref);
  platform.claimFile(ref).then((free) => {
    if (free === false) toast(`${name} is also open in another ArkMD window. Saving from both can overwrite each other's changes: ArkMD asks before it saves over changes made elsewhere.`);
  }).catch(() => {});
}
function releaseFile(ref) {
  if (!ref || !claimedRefs.has(ref) || tabs.all.some((t) => t.ref === ref)) return;
  claimedRefs.delete(ref);
  platform.releaseFile?.(ref).catch(() => {});
}

function activateTab(id) {
  if (cur()?.id === id) { updateChrome(); return; }
  snapshot();
  tabs.activate(id);
  show();
  checkExternal();
}

function cycleTab(dir) {
  if (tabs.count < 2) return;
  snapshot();
  tabs.cycle(dir);
  show();
}

async function closeTab(id = cur()?.id) {
  const t = tabs.find(id);
  if (!t) return;
  if (t.dirty && !(await platform.confirm(`"${t.name}" has unsaved changes. Discard them?`, "Unsaved changes"))) return;
  const wasActive = t === cur();
  if (wasActive) snapshot();
  if (t.ref || t.saved || t.dirty) closed = pushClosed(closed, { ref: t.ref, name: t.name, saved: t.saved, dirty: t.dirty, mode: t.mode, scroll: t.scroll, state: t.state, draftKey: t.draftKey, chars: (t.saved?.length ?? 0) + (t.state?.doc?.length ?? 0) });
  hdb.deleteDraft(t.draftKey);
  tabs.close(id);
  releaseFile(t.ref);
  if (historyTabId === id && !$("dialog-backdrop").hidden) closeDialog();       // its history dialog has nothing left to act on
  if (wasActive) show(); else updateChrome();
}

// ------------------------------------------------------------------ undo, history and recovery
let closed = [];                                   // recently closed tabs, kept for this session: "Reopen closed tab"
const newDraftKey = () => (crypto.randomUUID ? crypto.randomUUID() : `d${Date.now()}${Math.random()}`);
const historyOn = () => store.get("history", true);
const recoverOn = () => store.get("recover", true);
const withTimeout = (p, ms = 1500) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

function updateUndoButtons() {
  if (mode() !== "edit") return;
  $("btn-undo").disabled = !editor.canUndo();
  $("btn-redo").disabled = !editor.canRedo();
  $("fb-undo").disabled = $("btn-undo").disabled; $("fb-redo").disabled = $("btn-redo").disabled;
}

function reopenClosed() {
  const popped = closed.pop();
  if (!popped) { toast("No closed tabs to reopen"); return; }
  const { chars, ...c } = popped;
  const open = tabs.findByRef(c.ref);
  if (open) { activateTab(open.id); return; }
  snapshot();
  tabs.add({ ...c });
  show();
}

let draftTimer = null;
function scheduleDraft() {
  if (!recoverOn()) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDrafts, 2500);
}
/** Write a draft for every tab with unsaved changes (and drop the drafts of tabs that are clean). */
function flushDrafts() {
  clearTimeout(draftTimer);
  if (!recoverOn()) return;
  for (const t of tabs.all) {
    if (t.dirty) { hdb.putDraft({ key: t.draftKey, ref: t.ref, name: t.name, text: textOf(t), saved: t.saved, t: Date.now() }); t.hasDraft = true; }
    else if (t.hasDraft) { hdb.deleteDraft(t.draftKey); t.hasDraft = false; }
  }
}

async function offerRecovery() {
  const all = await hdb.allDrafts();
  const drafts = draftsToOffer(all);
  for (const d of all) if (!drafts.includes(d)) hdb.deleteDraft(d.key);
  if (!drafts.length || !recoverOn()) return;
  const d = $("dialog");
  dialogReturn = document.activeElement;
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = "Recover unsaved work?";
  const p = document.createElement("p"); p.className = "about";
  p.textContent = `ArkMD closed with unsaved changes in ${drafts.length === 1 ? "this file" : `these ${drafts.length} files`}. Restoring opens each with its unsaved text; saving writes it over the file.`;
  const rows = drafts.map((x) => { const r = document.createElement("div"); r.className = "keyrow"; r.innerHTML = `<span class="what"></span><span class="keys"></span>`; r.querySelector(".what").textContent = x.name; r.querySelector(".keys").textContent = formatWhen(x.t, Date.now()); return r; });
  const button = (label, fn) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = label; b.onclick = fn; return b; };
  const restore = button(drafts.length === 1 ? "Restore" : "Restore all", () => {
    closeDialog();
    for (const x of drafts) openTab({ ref: x.ref, name: x.name, text: x.text, saved: x.saved, draftKey: x.key, mode: "edit" });
    toast("Unsaved work restored");
  });
  const discard = button("Discard", async () => { closeDialog(); await hdb.clearDrafts(); });
  d.className = "settings";
  d.replaceChildren(h, p, ...rows, restore, discard);
  showDialog();
  restore.focus({ preventScroll: true });
}

/** The history dialog for the current file: earlier versions kept each time it was saved. */
let historyTabId = null;                           // the tab whose history dialog is open
async function showHistory() {
  const t = cur();
  if (!t) return;
  const d = $("dialog");
  historyTabId = t.id;
  dialogReturn = document.activeElement;
  d.className = "settings";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = `History: ${t.name}`;
  const msg = (text) => { const p = document.createElement("p"); p.className = "about"; p.textContent = text; return p; };
  const close = document.createElement("button"); close.className = "opt done"; close.textContent = "Close"; close.onclick = closeDialog;
  const nodes = [h];
  let versions = [];
  if (!t.ref) nodes.push(msg("This file hasn't been saved yet. Once it has, ArkMD keeps the earlier text each time you save."));
  else if (!historyOn()) nodes.push(msg("File history is off. Turn it on in Settings."));
  else {
    versions = await hdb.versionsFor(fileKey(t.ref));
    if (!versions.length) nodes.push(msg("No earlier versions yet. ArkMD keeps the previous text each time you save."));
    else nodes.push(msg("Earlier versions of this file, kept on this device each time you saved. Choose one to preview it."));
  }
  for (const v of versions) {
    const b = document.createElement("button"); b.className = "opt row";
    b.innerHTML = `<span class="label"></span><span class="value"></span>`;
    b.querySelector(".label").textContent = formatWhen(v.t, Date.now());
    b.querySelector(".value").textContent = formatSize(v.size) + "  ›";
    b.onclick = () => showVersion(t, v);
    nodes.push(b);
  }
  nodes.push(close);
  d.replaceChildren(...nodes);
  showDialog();
  d.querySelector(".opt")?.focus({ preventScroll: true });
}

async function showVersion(t, v) {
  historyTabId = t.id;
  const rec = await hdb.getVersion(v.id);
  if (!rec) { toast("That version is no longer available"); return showHistory(); }
  const d = $("dialog");
  d.className = "settings";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = formatWhen(v.t, Date.now());
  const { added, removed } = lineDelta(rec.text, t === cur() ? editor.getText() : docText(t.state));
  const p = document.createElement("p"); p.className = "about";
  p.textContent = added || removed ? `Compared with the text now open: ${added} ${added === 1 ? "line differs" : "lines differ"} here, ${removed} in the open text.` : "The same as the text now open.";
  const pre = document.createElement("pre"); pre.className = "preview"; pre.textContent = rec.text; pre.tabIndex = 0; pre.setAttribute("aria-label", "Version text");
  const button = (label, fn) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = label; b.onclick = fn; return b; };
  const restore = button("Restore into the editor", () => {
    closeDialog();
    if (!tabs.find(t.id)) { toast("That file was closed, so nothing was restored."); return; }
    if (t !== cur()) activateTab(t.id);
    if (t.mode === "read") toggleMode();
    editor.replaceAll(rec.text);
    toast("Restored. Undo goes back; Save keeps it.");
  });
  const asTab = button("Open as a new tab", () => {
    closeDialog();
    openTab({ ref: null, name: t.name.replace(/\.[^.]*$/, "") + " (earlier version).md", text: rec.text, mode: "read" });
  });
  const back = button("Back to the list", showHistory);
  d.replaceChildren(h, p, pre, restore, asTab, back);
  dialogBack = showHistory;
  restore.focus({ preventScroll: true });
}

/** Used when the whole window closes: one question covering every file with unsaved changes. */
async function confirmQuit() {
  const dirty = tabs.dirty();
  if (!dirty.length) return true;
  return platform.confirm(
    dirty.length === 1 ? `"${dirty[0].name}" has unsaved changes. Discard them?` : `${dirty.length} files have unsaved changes. Discard them?`,
    "Unsaved changes");
}

const ENCODING_NAMES = { "windows-1252": "Windows-1252 (an older Western encoding)", "utf-16le": "UTF-16", "utf-16be": "UTF-16" };

/** A file in another encoding can't be edited in place: saving it as UTF-8 would change its characters. Open a copy instead. */
async function offerConvertedCopy(name, decoded) {
  const choice = await ask("Not a UTF-8 file",
    `${name} is encoded as ${ENCODING_NAMES[decoded.encoding] || decoded.encoding}. ArkMD saves UTF-8, so it can't edit this file in place without changing its characters. It can open a copy of the text instead: use Save as to keep it. The original file is not changed.`,
    ["Open a copy", "Cancel"]);
  if (choice !== 0) return;
  const stem = String(name).replace(/\.(md|markdown|mdown|mkd|txt)$/i, "");
  openTab({ ref: null, name: `${stem} (copy).md`, text: decoded.text.replace(/^\uFEFF/, ""), mode: "read" });
}

/** Characters above which a file opens in the editor instead of the reading view. */
const LARGE_FILE = 8_000_000;
const opening = new Set();
async function openRef(ref, name) {
  const existing = tabs.findByRef(ref);
  if (existing) { activateTab(existing.id); addRecent(ref, name); return; }   // already open: switch to it
  if (opening.has(ref)) return;
  opening.add(ref);
  try {
    const text = (await platform.readFile(ref)).replace(/^\uFEFF/, "");
    const same = tabs.findSame(name, text);
    if (same) { activateTab(same.id); addRecent(ref, name); return; }   // same file via another reference
    // Drawing a very large document in the reader takes many seconds, while the editor opens it at once
    const large = text.length > LARGE_FILE;
    openTab({ ref, name, text, mode: large ? "edit" : "read" });
    if (large) toast("Large file: opened in the editor. The reading view can take a while to draw.");
    addRecent(ref, name, text);
  } catch (e) {
    if (e.notUtf8) { await offerConvertedCopy(name, e.notUtf8); return; }
    logError("Open file", e);
    toast(`Could not open ${name}: ${e.message || e}`);
    if (!(e instanceof NotTextError)) { removeRecent(ref); renderRecents(); }   // a file that exists but isn't text stays in the list
  } finally {
    opening.delete(ref);
  }
}

async function openFile() {
  const picked = await platform.openFile().catch((e) => (toast(String(e.message || e)), null));
  if (picked) await openRef(picked.ref, picked.name);
}

/** The built-in welcome document, opened as a new tab with no file behind it: Save as keeps a copy; closing it changes nothing. */
async function openWelcome() {
  const name = "Welcome.md";
  const open = tabs.all.find((t) => !t.ref && t.name === name);
  if (open) { activateTab(open.id); return; }
  try {
    const res = await fetch("/welcome.md");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    openTab({ ref: null, name, text: await res.text(), mode: "read" });
  } catch (e) {
    logError("Open welcome tour", e);
    toast(`Could not open the welcome tour: ${e.message || e}`);
  }
}

function newFile() {
  openTab({ ref: null, name: tabs.untitledName(), text: "", mode: "edit" });
}

const readDisk = async (t) => (await platform.readFile(t.ref)).replace(/^\uFEFF/, "");

/** Whether the file now holds something other than what ArkMD loaded or last wrote (another program changed it). */
async function changedOnDisk(t) {
  if (!t.ref) return false;
  try { return (await readDisk(t)) !== t.saved; } catch { return false; }      // unreadable or gone: nothing to compare
}

async function save(as = false, quiet = false) {
  const t = cur();
  if (!t) return;
  if (t.ref && !as && !quiet && await changedOnDisk(t)) {
    const choice = await ask("File changed on disk", `${t.name} was changed by another program after ArkMD opened it. Saving replaces those changes with yours.`,
      ["Save anyway", "Save as a copy…", "Cancel"]);
    if (choice === 1) return save(true);
    if (choice !== 0) return;
    t.warnedDisk = false;
  }
  const text = editor.getText();
  t.saving = true;
  try {
    if (!t.ref || as) {
      const r = await platform.saveAs(t.name.includes(".") ? t.name : t.name + ".md", text, undefined, !t.ref && platform.pickFolder ? store.get("newFolder", "") : "");
      if (!r) return;
      const oldRef = t.ref;
      t.ref = r.ref; t.name = r.name;
      releaseFile(oldRef); claimFile(t.ref, t.name);
    } else {
      // Keep the text being replaced as a version first; a history problem never blocks the save.
      // An autosave keeps a version at most every few minutes, so history isn't filled by every pause in typing.
      if (historyOn() && (!quiet || Date.now() - (t.versionAt || 0) > 5 * 60 * 1000)) {
        t.versionAt = Date.now();
        await withTimeout(hdb.addVersion(fileKey(t.ref), t.name, t.saved)).catch(() => {});
      }
      await platform.writeFile(t.ref, text);
    }
    t.saved = text;
    t.autoSince = 0;                         // the autosave cap counts from the next unsaved change
    t.dirty = textOf(t) !== text;            // typing may have continued while a dialog was open
    addRecent(t.ref, t.name, text);
    if (!t.dirty) { hdb.deleteDraft(t.draftKey); t.hasDraft = false; }
    updateChrome();
    if (!quiet) toast("Saved");
  } catch (e) {
    logError("Save", e);
    toast(`Could not save: ${e.message || e}`);
  } finally {
    t.saving = false;
  }
}

/** When the window or a tab comes back into view: reload an unchanged tab whose file changed, or warn about a changed one. */
async function checkExternal(t = cur()) {
  if (!t || !t.ref || t.checking || t.saving) return;
  t.checking = true;
  try {
    let disk;
    try { disk = await readDisk(t); } catch { return; }
    if (disk === t.saved) { t.warnedDisk = false; return; }
    if (!t.dirty) {
      t.saved = disk;
      t.state = editor.newState(disk);
      if (cur() === t) {
        const f = t.mode === "edit" ? editor.scrollFraction() : readerReady ? $("reader").contentWindow.scrollFraction() : 0;
        editor.setState(t.state);
        if (t.mode === "read") render(f); else editor.scrollToFraction(f);
        updateChrome();
      }
      toast(`${t.name} changed on disk and was reloaded`);
    } else if (!t.warnedDisk) {
      t.warnedDisk = true;
      toast(`${t.name} changed on disk. Saving will ask before replacing it.`);
    }
  } finally { t.checking = false; }
}

let autosaveTimer;
const autosaveSeconds = () => normalizeDelay(store.get("autosaveDelay", AUTOSAVE_DEFAULT));
/** Wait for a pause in typing (the delay chosen in Settings), but never let continuous typing go unsaved for more than
 *  a couple of minutes. A save also happens when the window is left (see autosaveNow). */
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  const t = cur();
  if (!t || !t.ref || !t.dirty || !store.get("autosave", false)) return;
  if (!t.autoSince) t.autoSince = Date.now();         // when it first became unsaved: the cap counts from here
  autosaveTimer = setTimeout(() => autosaveNow(t), autosaveWaitMs(autosaveSeconds(), t.autoSince, Date.now()));
}

/** Save the active tab now if autosave is on and it has unsaved changes (a pause in typing, or the window was left). */
async function autosaveNow(t = cur()) {
  clearTimeout(autosaveTimer);
  if (!t || cur() !== t || !t.ref || !t.dirty || t.saving || !store.get("autosave", false)) return;
  if (await changedOnDisk(t)) { if (!t.warnedDisk) { t.warnedDisk = true; toast(`${t.name} changed on disk, so it wasn't autosaved. Save to choose what to keep.`); } return; }
  if (cur() !== t || !t.dirty) return;
  await save(false, true);
}

function toggleMode() {
  const t = cur();
  if (!t) return;
  if (t.mode === "read") {
    const f = readerReady ? $("reader").contentWindow.scrollFraction() : 0;
    t.mode = "edit";
    releaseReader();
    updateChrome();
    editor.scrollToFraction(f);
    editor.view.focus();
    refreshFindSoon();
  } else {
    const f = editor.scrollFraction();
    t.mode = "read";
    render(f);
    updateChrome();
  }
}

// ------------------------------------------------------------------ recents
/** The remembered files, newest first. Each has { ref, name, t, title, preview, words, pinned }. */
function recents() { return R.normalize(store.get("recent", [])); }
const recentOn = () => store.get("recentOn", true);
/** Remember a file as just opened or saved. With `text`, also remember its title and a short preview. */
function addRecent(ref, name, text) {
  if (!recentOn()) return;
  const summary = typeof text === "string" ? R.summarize(text) : {};
  store.set("recent", R.touch(recents(), { ref, name, t: Date.now(), ...summary }, undefined, !!platform.mobile));
  if (!$("files").hidden) renderFilesList();
}
function removeRecent(ref) { store.set("recent", R.remove(recents(), ref)); }

/** The home screen's short list: the newest few files. The full list is in the Recent files flyout. */
function renderRecents() {
  const all = recentOn() ? recents() : [];
  const pins = R.pinned(all).slice(0, 8);
  const rest = all.filter((r) => !r.pinned);
  const fill = (list, files) => {
    list.replaceChildren();
    for (const r of files) {
      const li = document.createElement("li");
      const b = document.createElement("button"); b.className = "recent-item";
      const name = document.createElement("span"); name.className = "name"; name.textContent = R.displayName(r);
      const where = document.createElement("span"); where.className = "path";
      where.textContent = [r.title ? r.name : "", platform.mobile ? "" : R.folderOf(r.ref), R.ago(r.t)].filter(Boolean).join(" · ");
      b.append(name, where);
      b.onclick = () => openRef(r.ref, r.name);
      li.append(b);
      list.append(li);
    }
  };
  fill($("pinned"), pins);
  $("pinned-head").hidden = pins.length === 0;
  fill($("recent"), rest.slice(0, 6));
  $("no-recent").hidden = all.length > 0;
  $("clear-recent").hidden = all.length === 0;
  $("see-all").hidden = all.length <= pins.length + 6;
}

/** Pin or unpin the file in the active tab (only a saved file can be pinned). */
function togglePinCurrent() {
  const t = cur();
  if (!t) return;
  if (!t.ref) { toast("Save the file first: only saved files can be pinned."); return; }
  togglePinRef(t.ref, t.name, textOf(t));
}

/** Pin or unpin a saved file by address; a file that isn't in the recent files list yet is added first. */
function togglePinRef(ref, name, text) {
  if (!recentOn()) { toast("Turn on Remember recent files in Settings to pin files."); return; }
  if (!recents().some((r) => r.ref === ref)) addRecent(ref, name, text);
  const now = !R.isPinned(recents(), ref);
  store.set("recent", R.setPinned(recents(), ref, now));
  toast(now ? `Pinned ${name}` : `Unpinned ${name}`);
  renderRecents(); renderTabs();
  if (!$("files").hidden) renderFilesList();
}

// ---- Recent files flyout: get back to past notes without a file picker -------------------------------------
// A list of the files opened or saved before, with titles and previews, newest first, pinnable and searchable.
// It remembers file addresses and a short preview on this device only; Settings can switch it off.
let filesQuery = "";
let filesPinnedOnly = store.get("filesPinnedOnly", false);
const filesFailed = new Set();       // files that couldn't be read for a preview this session
const folderLoaded = new Map();      // folderKey -> { entries?, truncated?, loading?, error? }
const folderLoadSeq = new Map();     // folderKey -> monotonic counter guarding against stale async reads

// Search inside the added folders: file names, folder paths and text, level by level on request; nothing is indexed or kept.
let folderHits = [];
let folderSearch = { running: false, searched: 0, truncated: false, query: "" };
let folderSearchSeq = 0, folderSearchTimer = 0;

function scheduleFolderSearch() {
  clearTimeout(folderSearchTimer);
  const seq = ++folderSearchSeq;                      // a search that is running sees this and stops
  const q = filesQuery.trim();
  folderHits = []; folderSearch = { running: false, searched: 0, truncated: false, query: q };
  if (q && platform.listFolder && savedFolders().length) {
    folderSearch.running = true;
    folderSearchTimer = setTimeout(() => runFolderSearch(q, seq), 300);
  }
  renderFolderHits();
}

async function runFolderSearch(q, seq) {
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (seq === folderSearchSeq) renderFolderHits(); }); } };
  try {
    const state = await searchFolders({
      folders: savedFolders(), query: q,
      list: (f, rel) => platform.listFolder(f.path, rel),
      read: (location) => platform.readFile(location),
      onHit: (h) => { if (seq !== folderSearchSeq) return; folderHits.push(h); folderHits.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "name" ? -1 : 1)); later(); },
      onProgress: (s) => { if (seq === folderSearchSeq) { folderSearch.searched = s.searched; later(); } },
      stale: () => seq !== folderSearchSeq || $("files").hidden,
    });
    if (seq !== folderSearchSeq) return;
    folderSearch = { running: false, searched: state.searched, truncated: state.truncated, query: q };
  } catch (e) {
    if (seq !== folderSearchSeq) return;
    logError("Search folders", e);
    folderSearch = { running: false, searched: folderSearch.searched, truncated: false, query: q, failed: true };
  }
  renderFolderHits();
}

function renderFolderHits() {
  const box = $("files-hits");
  box.replaceChildren();
  const q = folderSearch.query;
  if (!q || !(platform.listFolder && savedFolders().length)) return;
  const head = document.createElement("div"); head.className = "files-group"; head.setAttribute("role", "presentation"); head.textContent = "In your folders";
  box.append(head);
  const note = (text) => { const p = document.createElement("p"); p.className = "files-note"; p.textContent = text; box.append(p); };
  const list = document.createElement("div"); list.setAttribute("role", "list");
  for (const h of folderHits) {
    const row = document.createElement("div"); row.className = "file-row"; row.setAttribute("role", "listitem");
    const main = document.createElement("button"); main.className = "file-main";
    const title = document.createElement("span"); title.className = "file-title"; title.textContent = h.name.replace(/\.(md|markdown|mdown|mkd|txt)$/i, "");
    main.append(title);
    const where = document.createElement("span"); where.className = "file-name"; where.textContent = [h.folder, h.rel].filter(Boolean).join(" / "); main.append(where);
    if (h.snippet) { const p = document.createElement("span"); p.className = "file-preview"; p.textContent = h.snippet; main.append(p); }
    main.onclick = () => { closeFiles(); openRef(h.ref || h.path, h.name); };
    row.append(main); list.append(row);
  }
  box.append(list);
  if (folderSearch.running) note(folderSearch.searched ? `Searching your folders… ${folderSearch.searched.toLocaleString("en-US")} files so far.` : "Searching your folders…");
  else if (folderSearch.failed) note("The folders could not be searched.");
  else if (!folderHits.length) note(`No file in your folders matches "${q}". Searched ${folderSearch.searched.toLocaleString("en-US")} Markdown files.`);
  else if (folderSearch.truncated) note("Showing the first results; the search stopped at its limits. Add a word to narrow it down.");
}
let treeRows = [];                   // flat list of visible rows rendered in #folders-tree
let treeActiveKey = null;            // active treeitem key for roving tabindex

function savedFolders() { return FL.normalizeFolders(store.get("folders", [])); }
function savedExpanded(folders = savedFolders()) { return FL.pruneExpanded(store.get("foldersExpanded", []), folders); }
function saveExpanded(keys, folders = savedFolders()) {
  const pruned = FL.pruneExpanded(keys, folders);
  store.set("foldersExpanded", pruned);
  return pruned;
}

function setActiveTreeItem(key) {
  treeActiveKey = key;
  for (const el of $("folders-tree").querySelectorAll('[role="treeitem"]')) {
    el.tabIndex = el.dataset.key === key ? 0 : -1;
  }
}

function focusTreeKey(key, preventScroll = false) {
  setActiveTreeItem(key);
  for (const el of $("folders-tree").querySelectorAll('[role="treeitem"]')) {
    if (el.dataset.key === key) { el.focus({ preventScroll }); return true; }
  }
  return false;
}

/** Align sibling remove buttons with their root rows (kept outside role="tree" to satisfy ARIA tree rules). */
function positionFolderActions() {
  const tree = $("folders-tree");
  const actions = $("folders-actions");
  if (!tree || !actions || $("files").hidden) return;
  const rootsByKey = new Map();
  for (const el of tree.querySelectorAll(".tree-root")) rootsByKey.set(el.dataset.key, el);
  for (const btn of actions.querySelectorAll(".folder-remove")) {
    const el = rootsByKey.get(btn.dataset.key);
    if (!el) continue;
    btn.style.top = `${el.offsetTop + el.offsetHeight / 2}px`;
  }
}

async function loadFolder(folder, rel = "", cascade = true) {
  if (!platform.listFolder) return;
  const cleanRel = FL.normalizeRel(rel);
  if (cleanRel === null) return;
  const key = FL.folderKey(folder.path, cleanRel);
  if (!key) return;
  const seq = (folderLoadSeq.get(key) || 0) + 1;
  folderLoadSeq.set(key, seq);

  const prev = folderLoaded.get(key);
  // Keep previous children visible while re-reading so expanding does not flicker.
  folderLoaded.set(key, prev && Array.isArray(prev.entries) ? { ...prev, loading: true } : { loading: true });

  try {
    const listing = await platform.listFolder(folder.path, cleanRel);
    if (folderLoadSeq.get(key) !== seq) return;
    if (!savedFolders().some((f) => FL.samePath(f.path, folder.path))) return;
    const entries = FL.sortEntries(listing?.entries ?? []);
    folderLoaded.set(key, { entries, truncated: !!listing?.truncated, loading: false });
    if (!$("files").hidden) renderFoldersSection();
    if (cascade && !$("files").hidden) {
      const expSet = new Set(savedExpanded());
      if (expSet.has(key)) {
        for (const entry of entries) {
          if (!entry.is_dir) continue;
          const childRel = FL.joinRel(cleanRel, entry.name);
          const childKey = childRel !== null ? FL.folderKey(folder.path, childRel) : null;
          if (childKey && expSet.has(childKey)) loadFolder(folder, childRel, true);
        }
      }
    }
  } catch (e) {
    if (folderLoadSeq.get(key) !== seq) return;
    if (!savedFolders().some((f) => FL.samePath(f.path, folder.path))) return;
    logError("List folder", e);
    folderLoaded.set(key, {
      error: "This folder could not be opened. It may have been moved or removed.",
      loading: false,
    });
    if (!$("files").hidden) renderFoldersSection();
  }
}

function expandFolder(row) {
  if (!row || row.kind !== "folder") return;
  const folders = savedFolders();
  const folder = folders.find((f) => FL.samePath(f.path, row.rootPath));
  if (!folder) return;
  treeActiveKey = row.key;
  saveExpanded(FL.setFolderExpanded(savedExpanded(folders), row.key, true), folders);
  loadFolder(folder, row.rel, true);
  renderFoldersSection();
}

function collapseFolder(row) {
  if (!row || row.kind !== "folder") return;
  const folders = savedFolders();
  folderLoadSeq.set(row.key, (folderLoadSeq.get(row.key) || 0) + 1);
  treeActiveKey = row.key;
  saveExpanded(FL.setFolderExpanded(savedExpanded(folders), row.key, false), folders);
  renderFoldersSection();
}

function refreshExpandedRoots() {
  if (!platform.listFolder) return;
  const folders = savedFolders();
  const expSet = new Set(savedExpanded(folders));
  for (const folder of folders) {
    const key = FL.folderKey(folder.path, "");
    if (key && expSet.has(key)) loadFolder(folder, "", true);
  }
}

/** The open file's place in the added folders: expand the tree down to it, load each level and bring its row into view. */
let revealSeq = 0;
async function revealFileInTree(ref) {
  if (!store.get("revealInTree", true) || !ref || $("files").hidden) return;      // (a search in the box does not stop it: the tree is there when the search is cleared)
  const folders = savedFolders();
  const at = FL.locateFile(folders, ref);
  if (!at) return;
  const seq = ++revealSeq;
  let keys = FL.setFolderExpanded(savedExpanded(folders), FL.folderKey(at.folder.path, ""), true);
  const levels = [""];
  let rel = "";
  for (const part of at.rel ? at.rel.split("/") : []) {
    rel = FL.joinRel(rel, part);
    if (rel === null) return;
    keys = FL.setFolderExpanded(keys, FL.folderKey(at.folder.path, rel), true);
    levels.push(rel);
  }
  saveExpanded(keys, folders);
  renderFoldersSection();
  for (const level of levels) {
    await loadFolder(at.folder, level, false);
    if (seq !== revealSeq || $("files").hidden) return;     // another file was opened, or the pane closed, meanwhile
  }
  renderFoldersSection();
  $("folders-tree").querySelector(".tree-file.current")?.scrollIntoView({ block: "nearest" });
}

function treeRowElement(row, activeRef, isTabStop) {
  const el = document.createElement("div");
  el.setAttribute("role", "treeitem");
  el.setAttribute("aria-level", String(row.level));
  el.tabIndex = isTabStop ? 0 : -1;
  el.dataset.key = row.key;
  el.style.setProperty("--level", String(row.level));

  if (row.kind === "folder") {
    el.className = "tree-row tree-folder" + (row.isRoot ? " tree-root" : "");
    el.setAttribute("aria-expanded", String(!!row.expanded));
    el.title = row.path;
    const chev = document.createElement("span");
    chev.className = "tree-chevron"; chev.setAttribute("aria-hidden", "true");
    chev.innerHTML = svg("chevronRight");
    const label = document.createElement("span");
    label.className = "tree-label"; label.textContent = row.name;
    el.append(chev, label);
    el.onclick = () => {
      treeActiveKey = row.key;
      if (row.expanded) collapseFolder(row);
      else expandFolder(row);
      focusTreeKey(row.key, true);
    };
  } else if (row.kind === "file") {
    const isCurrent = !!activeRef && (FL.samePath(row.path, activeRef) || (!!row.ref && row.ref === activeRef));
    el.className = "tree-row tree-file" + (isCurrent ? " current is-open" : "");
    if (isCurrent) el.setAttribute("aria-current", "true");
    el.title = row.path;
    const spacer = document.createElement("span");
    spacer.className = "tree-spacer"; spacer.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "tree-label"; label.textContent = row.name;
    el.append(spacer, label);
    if (platform.trashFile) {
      const del = document.createElement("button");
      del.className = "tree-del"; del.tabIndex = -1;       // the Delete key does this from the keyboard
      del.innerHTML = svg("trash"); del.setAttribute("aria-label", `Move ${row.name} to the ${binName()}`); del.title = `Move the file to the ${binName()}`;
      del.onclick = (e) => { e.stopPropagation(); deleteFile(row.ref || row.path, row.name); };
      el.append(del);
    }
    el.onclick = () => {
      treeActiveKey = row.key;
      closeFiles();
      openRef(row.ref || row.path, row.name);
    };
  } else {
    el.className = `tree-row tree-msg tree-msg-${row.messageKind || "info"}`;
    el.title = row.text;
    const label = document.createElement("span");
    label.className = "tree-label"; label.textContent = row.text;
    el.append(label);
  }

  el.onfocus = () => setActiveTreeItem(row.key);
  return el;
}

function renderFoldersSection() {
  const section = $("files-folders");
  if (!platform.listFolder) { section.hidden = true; return; }
  const tree = $("folders-tree");
  const actions = $("folders-actions");
  const wrap = $("folders-tree-wrap");
  const scroller = $("files-body");
  const keepScroll = scroller.scrollTop;
  const hadFocus = tree.contains(document.activeElement);
  const focusedKey = hadFocus ? document.activeElement.dataset.key : null;

  const list = savedFolders();
  const q = filesQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = q.length ? list.filter((f) => q.every((w) => `${f.name}\n${f.path}`.toLowerCase().includes(w))) : list;
  // While searching recent files, hide the Folders section if no added folder matches the query.
  section.hidden = q.length > 0 && visible.length === 0;

  const expanded = savedExpanded(list);
  treeRows = FL.buildTreeRows(visible, expanded, folderLoaded);
  if (!treeRows.some((r) => r.key === treeActiveKey)) treeActiveKey = treeRows[0]?.key ?? null;

  tree.replaceChildren();
  actions.replaceChildren();
  wrap.hidden = treeRows.length === 0;

  if (treeRows.length) {
    const activeRef = cur()?.ref ?? null;
    const stack = [{ level: 1, el: tree }];
    for (const row of treeRows) {
      while (stack.length > 1 && stack[stack.length - 1].level > row.level) stack.pop();
      while (stack[stack.length - 1].level < row.level) {
        const grp = document.createElement("div");
        grp.className = "tree-group";
        grp.setAttribute("role", "group");
        stack[stack.length - 1].el.append(grp);
        stack.push({ level: stack[stack.length - 1].level + 1, el: grp });
      }
      stack[stack.length - 1].el.append(treeRowElement(row, activeRef, row.key === treeActiveKey));

      if (row.isRoot) {
        const x = document.createElement("button");
        x.className = "file-act file-x folder-remove";
        x.dataset.key = row.key;
        x.innerHTML = svg("close");
        x.setAttribute("aria-label", `Remove folder ${row.name} from the list`);
        x.title = "Remove from the list (the folder isn't touched)";
        x.onclick = () => removeAddedFolder(row.rootPath);
        actions.append(x);
      }
    }
    positionFolderActions();
  }

  scroller.scrollTop = keepScroll;
  if (hadFocus && treeRows.length) {
    const target = focusedKey && treeRows.some((r) => r.key === focusedKey) ? focusedKey : treeActiveKey;
    if (target) focusTreeKey(target, true);
  }
}

async function addUserFolder() {
  if (!(platform.pickTree || platform.pickFolder) || !platform.listFolder) return;
  const picked = await (platform.pickTree ? platform.pickTree() : platform.pickFolder(true)).catch((e) => (toast(String(e.message || e)), null));
  if (!picked) return;
  const res = FL.addFolder(savedFolders(), picked);
  if (res.status === "duplicate") return;
  if (res.status === "limit") { toast(`You can add up to ${FL.MAX_FOLDERS} folders. Remove one to add another.`); return; }
  if (res.status === "added") { store.set("folders", res.list); renderFoldersSection(); }
}

function removeAddedFolder(path) {
  const actionsHadFocus = $("folders-actions").contains(document.activeElement);
  if (platform.forgetFolder) platform.forgetFolder(path).catch(() => {});   // Android: give back the saved access
  const nextFolders = FL.removeFolder(savedFolders(), path);
  store.set("folders", nextFolders);
  saveExpanded(savedExpanded(nextFolders), nextFolders);
  const rk = FL.pathKey(path);
  for (const k of [...folderLoaded.keys()]) {
    if (k === `${rk}|` || k.startsWith(`${rk}|`)) folderLoaded.delete(k);
  }
  for (const k of [...folderLoadSeq.keys()]) {
    if (k === `${rk}|` || k.startsWith(`${rk}|`)) folderLoadSeq.set(k, (folderLoadSeq.get(k) || 0) + 1);
  }
  renderFoldersSection();
  if (actionsHadFocus) {
    ($("folders-actions").querySelector(".folder-remove") || $("folders-tree").querySelector('[tabindex="0"]') || $("files-add-folder")).focus({ preventScroll: true });
  }
}

function fileRow(r, isOpen) {
  const row = document.createElement("div");
  row.className = "file-row"; row.setAttribute("role", "listitem");
  row.dataset.ref = r.ref; row.dataset.name = r.name;
  const main = document.createElement("button"); main.className = "file-main";
  const title = document.createElement("span"); title.className = "file-title"; title.textContent = R.displayName(r);
  main.append(title);
  const where = [r.name, platform.mobile ? "" : R.folderOf(r.ref)].filter(Boolean).join(" · ");
  if (where && where !== title.textContent) { const w = document.createElement("span"); w.className = "file-name"; w.textContent = where; main.append(w); }
  if (r.preview) { const p = document.createElement("span"); p.className = "file-preview"; p.textContent = r.preview; main.append(p); }
  const meta = document.createElement("span"); meta.className = "file-meta";
  meta.textContent = [R.ago(r.t), r.words ? `${r.words.toLocaleString("en-US")} words` : "", isOpen ? "Open" : ""].filter(Boolean).join(" · ");
  main.append(meta);
  main.onclick = () => { closeFiles(); openRef(r.ref, r.name); };
  const pin = document.createElement("button"); pin.className = "file-act file-pin";
  pin.innerHTML = svg(r.pinned ? "star" : "starOutline");
  pin.setAttribute("aria-pressed", String(!!r.pinned)); pin.setAttribute("aria-label", `${r.pinned ? "Unpin" : "Pin"} ${r.name}`); pin.title = r.pinned ? "Unpin" : "Pin to the top";
  pin.onclick = () => { store.set("recent", R.setPinned(recents(), r.ref, !r.pinned)); renderFilesList(); renderRecents(); renderTabs(); };
  const x = document.createElement("button"); x.className = "file-act file-x";
  x.innerHTML = svg("close"); x.setAttribute("aria-label", `Remove ${r.name} from the list`); x.title = "Remove from the list (the file isn't touched)";
  x.onclick = () => { removeRecent(r.ref); renderFilesList(); };
  if (canDeleteFile(r.ref)) {
    row.classList.add("has-del");
    const del = document.createElement("button"); del.className = "file-act file-del";
    del.innerHTML = svg("trash"); del.setAttribute("aria-label", `Move ${r.name} to the ${binName()}`); del.title = `Move the file to the ${binName()}`;
    del.onclick = () => deleteFile(r.ref, r.name);
    row.append(main, del, pin, x);
  } else row.append(main, pin, x);
  return row;
}

const binName = () => (/Windows/i.test(navigator.userAgent) ? "Recycle Bin" : "Trash");
const canDeleteFile = (ref) => !!platform.trashFile && (platform.canDelete ? platform.canDelete(ref) : true);
const deleteLabel = () => (platform.deletesForever ? "Delete file…" : `Move to ${binName()}…`);

/** Move a file to the Recycle Bin or Trash after asking (Windows and Linux). The file is never erased: if the system
 *  can't move it, nothing happens. An open tab for it is closed, and the lists are refreshed. */
async function deleteFile(ref, name) {
  if (!platform.trashFile) return;
  const forever = !!platform.deletesForever;            // Android has no trash: the file is erased
  const bin = binName();
  const tab = tabs.findByRef(ref);
  const note = tab ? (tab.dirty ? " The open tab has unsaved changes, which will be lost." : " Its open tab will be closed.") : "";
  const asked = forever ? await platform.confirm(`Delete "${name}"? Android has no trash, so this can't be undone.${note}`, "Delete file", "Delete")
    : await platform.confirm(`Move "${name}" to the ${bin}? You can restore it from there.${note}`, `Move to ${bin}`, `Move to ${bin}`);
  if (!asked) return;
  try {
    await platform.trashFile(ref);
  } catch (e) {
    logError("Delete file", e);
    toast(forever ? `Could not delete ${name}, so it is still there: ${e.message || e}` : `Could not move ${name} to the ${bin}, so it was not deleted: ${e.message || e}`);
    return;
  }
  if (tab) { tab.dirty = false; await closeTab(tab.id); }
  removeRecent(ref);
  renderFilesList(); renderRecents(); renderTabs();
  refreshExpandedRoots();
  toast(forever ? `Deleted ${name}` : `Moved ${name} to the ${bin}`);
}

function renderFilesList() {
  const box = $("files-list");
  const scroller = $("files-body");
  const keep = scroller.scrollTop;
  box.replaceChildren();
  box.removeAttribute("role");        // a list only while it holds rows: an empty one with a note is not a list
  const note = (text) => { const p = document.createElement("p"); p.className = "files-note"; p.textContent = text; box.append(p); };
  if (!recentOn()) { note("The recent files list is switched off in Settings."); $("files-clear").hidden = true; return; }
  const all = recents();
  $("files-pinned").textContent = R.pinned(all).length ? `Pinned (${R.pinned(all).length})` : "Pinned";
  $("files-all").setAttribute("aria-pressed", String(!filesPinnedOnly)); $("files-all").classList.toggle("on", !filesPinnedOnly);
  $("files-pinned").setAttribute("aria-pressed", String(filesPinnedOnly)); $("files-pinned").classList.toggle("on", filesPinnedOnly);
  $("files-clear").hidden = all.length === 0;
  if (!all.length) { note("Files you open or save appear here, so you can get back to them in one tap."); return; }
  let found = R.search(all, filesQuery);
  if (filesPinnedOnly) found = found.filter((r) => r.pinned);
  if (!found.length) {
    note(filesPinnedOnly && !R.pinned(all).length ? "No pinned files yet. Tap the star on a file to pin the notes you use most."
      : filesPinnedOnly ? `No pinned file matches "${filesQuery.trim()}".` : `No recent file matches "${filesQuery.trim()}".`);
    return;
  }
  box.setAttribute("role", "list");
  const open = new Set(tabs.all.filter((t) => t.ref).map((t) => t.ref));
  for (const g of R.group(found)) {
    const head = document.createElement("div"); head.className = "files-group"; head.setAttribute("role", "presentation"); head.textContent = g.label;
    box.append(head);
    for (const r of g.items) box.append(fileRow(r, open.has(r.ref)));
  }
  scroller.scrollTop = keep;
}

/** Older entries have no title or preview: read a few of those files in the background to fill them in. */
async function backfillRecents() {
  if (!recentOn()) return;
  const todo = recents().filter((r) => !r.title && !r.preview && !filesFailed.has(r.ref)).slice(0, 10);
  for (const r of todo) {
    try {
      const summary = R.summarize((await platform.readFile(r.ref)).replace(/^\uFEFF/, ""));
      store.set("recent", recents().map((e) => (e.ref === r.ref ? { ...e, ...summary } : e)));
    } catch { filesFailed.add(r.ref); }
  }
  if (todo.length && !$("files").hidden) renderFilesList();
}

// Windows and Linux: the pane can be pinned, so it stays open beside the document instead of closing after each use.
// Under 760 px there is no room beside the document, so a pinned pane then overlays it and closes as usual.
const DOCK_MIN_WIDTH = 760;
const dockOn = () => !platform.mobile && !!store.get("filesDock", false);
const dockActive = () => dockOn() && window.innerWidth >= DOCK_MIN_WIDTH;
function applyDock() {
  const on = dockActive() && !$("files").hidden;
  $("content").classList.toggle("docked", on);
  $("files").classList.toggle("docked", on);
  const pinned = dockOn();
  $("files-dock").setAttribute("aria-pressed", String(pinned)); $("files-dock").classList.toggle("on", pinned);
  const label = pinned ? "Stop keeping this pane open" : "Keep this pane open";
  $("files-dock").title = label; $("files-dock").setAttribute("aria-label", label);
}
let dockRefresh = 0;
/** A pinned pane stays on screen while documents change: redraw its lists (not the folder listings) after a switch. */
function refreshDockedPane() {
  if (!dockActive() || $("files").hidden || dockRefresh) return;
  dockRefresh = requestAnimationFrame(() => { dockRefresh = 0; renderFoldersSection(); renderFilesList(); });
}

function openFiles(focus = true) {
  closeMenu(); closeOutline();
  filesQuery = ""; $("files-q").value = ""; scheduleFolderSearch();
  renderFoldersSection();
  renderFilesList();
  $("files").hidden = false;
  applyDock();
  positionFolderActions();
  refreshExpandedRoots();
  revealFileInTree(cur()?.ref);
  $("btn-files").setAttribute("aria-expanded", "true"); $("btn-files").classList.add("on");
  if (!focus) { /* opened at startup: leave the focus where it is */ }
  else if (platform.mobile) $("files-list").querySelector(".file-main")?.focus({ preventScroll: true });
  else $("files-q").focus();
  backfillRecents();
}

/** Closes the pane, unless it is pinned: only the pane's own button (force) closes a pinned one. */
function closeFiles(restoreFocus = false, force = false) {
  if ($("files").hidden) return;
  if (dockActive() && !force) return;
  $("files").hidden = true;
  applyDock();
  $("btn-files").setAttribute("aria-expanded", "false"); $("btn-files").classList.remove("on");
  if (restoreFocus) $("btn-files").focus({ preventScroll: true });
}

function toggleFiles() { if ($("files").hidden) openFiles(); else closeFiles(true, true); }

function wireFiles() {
  $("btn-files").innerHTML = svg("history");
  $("btn-files").onclick = toggleFiles;
  if (!platform.mobile) {
    $("files-dock").hidden = false; $("files-dock").innerHTML = svg("pin");
    $("files-dock").onclick = () => { store.set("filesDock", !dockOn()); applyDock(); };
    window.addEventListener("resize", () => applyDock());
    if (dockOn()) openFiles(false);                  // a pinned pane is open from the start
  } else {
    const list = recents(), merged = R.mergeAliases(list);   // entries for one file under two addresses, from earlier versions
    if (merged !== list) store.set("recent", merged);
  }
  const filter = (pinnedOnly) => { filesPinnedOnly = pinnedOnly; store.set("filesPinnedOnly", pinnedOnly); renderFilesList(); };
  $("files-all").onclick = () => filter(false);
  $("files-pinned").onclick = () => filter(true);
  $("files-q").oninput = () => { filesQuery = $("files-q").value; renderFoldersSection(); renderFilesList(); scheduleFolderSearch(); };
  $("files-open").onclick = () => { closeFiles(); openFile(); };
  $("files-new").onclick = () => { closeFiles(); newFile(); };
  $("files-add-folder").onclick = addUserFolder;
  $("files-clear").onclick = async () => {
    if ((await ask("Clear recent files", "Remove every file from the recent list? Your files aren't touched.", ["Clear the list", "Cancel"])) !== 0) return;
    store.set("recent", []); renderFilesList(); renderRecents();
  };
  $("see-all").onclick = openFiles;
  new ResizeObserver(() => positionFolderActions()).observe($("folders-tree"));
  $("folders-tree").addEventListener("keydown", (e) => {
    const item = e.target.closest?.('[role="treeitem"]');
    if (!item || !$("folders-tree").contains(item)) return;
    const idx = treeRows.findIndex((r) => r.key === item.dataset.key);
    if (idx < 0) return;
    const row = treeRows[idx];
    if (e.key === "Delete" && row.kind === "file" && platform.trashFile) {
      e.preventDefault(); e.stopPropagation();
      deleteFile(row.ref || row.path, row.name);
    } else if (e.key === "ArrowDown") {
      e.preventDefault(); e.stopPropagation();
      if (idx < treeRows.length - 1) focusTreeKey(treeRows[idx + 1].key);
    } else if (e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation();
      if (idx > 0) focusTreeKey(treeRows[idx - 1].key);
    } else if (e.key === "Home") {
      e.preventDefault(); e.stopPropagation();
      if (treeRows.length) focusTreeKey(treeRows[0].key);
    } else if (e.key === "End") {
      e.preventDefault(); e.stopPropagation();
      if (treeRows.length) focusTreeKey(treeRows[treeRows.length - 1].key);
    } else if (e.key === "ArrowRight") {
      e.preventDefault(); e.stopPropagation();
      if (row.kind === "folder") {
        if (!row.expanded) {
          expandFolder(row);
          focusTreeKey(row.key, true);
        } else {
          const childIdx = FL.firstChildRowIndex(treeRows, idx);
          if (childIdx >= 0) focusTreeKey(treeRows[childIdx].key);
        }
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault(); e.stopPropagation();
      if (row.kind === "folder" && row.expanded) {
        collapseFolder(row);
        focusTreeKey(row.key, true);
      } else {
        const parentIdx = FL.parentRowIndex(treeRows, idx);
        if (parentIdx >= 0) focusTreeKey(treeRows[parentIdx].key);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault(); e.stopPropagation();
      if (row.kind === "folder") {
        if (row.expanded) collapseFolder(row);
        else expandFolder(row);
        focusTreeKey(row.key, true);
      } else if (row.kind === "file") {
        closeFiles();
        openRef(row.path, row.name);
      }
    }
  });
  $("files").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFiles(true); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if ($("folders-tree").contains(document.activeElement)) return;
    const stops = [$("files-q"), ...$("files-list").querySelectorAll(".file-main")];
    const at = stops.indexOf(document.activeElement);
    if (at < 0) return;
    const next = stops[Math.min(stops.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next !== document.activeElement) { e.preventDefault(); next.focus(); }
  });
}

// ------------------------------------------------------------------ formatting panel
function tabEdit(dir) {
  const [s, e] = editor.selection();
  const text = editor.docString();
  const edit = F.shiftHeading(text, s, e, dir) || F.indentList(text, s, e, dir) || (text.slice(s, e).includes("\n") ? null : F.tableTab(text, dir > 0 ? e : s, dir > 0 ? e : s, dir));
  if (!edit) return false;
  editor.applyEdit(edit);
  return true;
}

function format(op) {
  const [s, e] = editor.selection();
  editor.applyEdit(op(editor.docString(), s, e));   // docString: the same character positions as the selection, also in CRLF files
}

// ---- Inserting pictures (Windows and Linux) -------------------------------------------------------------
// A picture chosen, pasted or dropped is copied into an "images" folder next to the document and linked from it.

/** Copy one or more pictures next to the open file (`importers` each resolve a relative path) and link them at the cursor. */
async function placeImages(importers) {
  const t = cur();
  if (!platform.importImage || !t) return;
  if (t.mode !== "edit") { toast("Switch to the editor to insert pictures."); return; }
  if (!t.ref) { toast("Save the file first, so its pictures can be stored next to it."); return; }
  try {
    const paths = [];
    for (const run of importers) { const p = await run(t.ref); if (p) paths.push(p); }     // an importer resolves null when there was nothing to add
    if (!paths.length) return;
    const [s, e] = editor.selection();
    const doc = editor.docString();
    if (paths.length === 1) { editor.applyEdit(F.image(doc, s, e, paths[0], altFromPath(paths[0]))); return; }
    const alts = paths.map(altFromPath);
    const text = paths.map((p, i) => `![${alts[i]}](${p})`).join("\n\n");
    editor.applyEdit({ start: s, end: e, text, selStart: s + 2, selEnd: s + 2 + alts[0].length });
    toast(`Inserted ${paths.length} pictures`);
  } catch (err) {
    logError("Insert image", err);
    toast(`Could not insert the picture: ${err.message || err}`);
  }
}

async function insertImageFromPicker() {
  const t = cur();
  if (!platform.pickImage || !t || t.mode !== "edit") return;
  if (!t.ref) { toast("Save the file first, so its pictures can be stored next to it."); return; }
  const pick = await platform.pickImage().catch((e) => (toast(String(e.message || e)), null));
  if (pick) await placeImages([(base) => platform.importImage(base, pick.ref)]);
}

/** Files dropped on the window: Markdown files open as tabs, pictures are inserted into the editor. */
function handleDrop({ type, paths }) {
  $("drop").hidden = type !== "enter";
  if (type !== "drop") return;
  const md = paths.filter((p) => /\.(md|markdown|mdown|mkd|txt)$/i.test(p));
  const pictures = paths.filter(isImagePath);
  md.forEach((p) => openRef(p, baseName(p)));
  if (pictures.length) placeImages(pictures.map((p) => (base) => platform.importImage(base, p)));
}

function buildFormatBar() {
  const bar = $("formatbar");
  const items = [
    ["heading", "Heading (Ctrl+1 to 6)", (b) => menu(b, [1, 2, 3, 4, 5, 6].map((n) => [`Heading ${n}`, () => format((t, s, e) => F.heading(t, s, e, n))])
      .concat([["Normal text", () => format((t, s, e) => F.heading(t, s, e, 0))]]))],
    ["bold", "Bold (Ctrl+B)", () => format((t, s, e) => F.wrap(t, s, e, "**"))],
    ["italic", "Italic (Ctrl+I)", () => format((t, s, e) => F.wrap(t, s, e, "*"))],
    ["strike", "Strikethrough (Ctrl+Shift+X)", () => format((t, s, e) => F.wrap(t, s, e, "~~"))],
    ["highlight", "Highlight (Ctrl+Shift+H)", () => format((t, s, e) => F.wrap(t, s, e, "=="))],
    ["code", "Inline code (Ctrl+`)", () => format((t, s, e) => F.wrap(t, s, e, "`"))],
    ["link", "Link (Ctrl+K)", () => format(F.link)],
    ["bullets", "Bulleted list (Ctrl+Shift+8)", () => format((t, s, e) => F.list(t, s, e, "bullet"))],
    ["numbers", "Numbered list (Ctrl+Shift+7)", () => format((t, s, e) => F.list(t, s, e, "numbered"))],
    ["task", "Task (Ctrl+Shift+9)", () => format((t, s, e) => F.list(t, s, e, "task"))],
    ["quote", "Quote (Ctrl+Shift+Q)", () => format(F.quote)],
    ["callout", "Callout", (b) => menu(b, F.CALLOUTS.map((c) => [c[0].toUpperCase() + c.slice(1), () => format((t, s, e) => F.callout(t, s, e, c))]))],
    ["codeblock", "Code block (Ctrl+Shift+K)", () => format(F.codeBlock)],
    ...(platform.importImage ? [["image", "Image (Ctrl+Shift+I)", insertImageFromPicker]] : []),
    ["table", "Table", () => format((t, s, e) => F.block(t, s, e, F.TABLE))],
    ["rule", "Divider", () => format((t, s, e) => F.block(t, s, e, F.RULE))],
  ];
  // On a phone the top bar is kept to tabs, "+", Save and More, so Undo and Redo live here, at the start of the bar.
  for (const [id, icon, label, run] of [["fb-undo", "undo", "Undo", () => editor.undo()], ["fb-redo", "redo", "Redo", () => editor.redo()]]) {
    const b = document.createElement("button");
    b.id = id; b.className = "compact-only"; b.innerHTML = svg(icon); b.title = label; b.setAttribute("aria-label", label);
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = run;
    bar.append(b);
  }
  for (const [icon, label, run] of items) {
    const b = document.createElement("button");
    b.innerHTML = svg(icon); b.title = label; b.setAttribute("aria-label", label);
    b.onmousedown = (e) => e.preventDefault();          // keep the editor selection
    b.onclick = () => run(b);
    bar.append(b);
  }
}

// ------------------------------------------------------------------ menus and dialogs
function menu(anchor, entries, at = null) {
  const m = $("menu");
  menuReturn = anchor;
  m.replaceChildren(...entries.map(([label, fn, cls, keys]) => {
    if (fn === null) { const h = document.createElement("div"); h.className = "menu-head"; h.setAttribute("role", "presentation"); h.textContent = label; return h; }
    const b = document.createElement("button"); b.setAttribute("role", "menuitem");
    if (keys && !platform.mobile) {            // the shortcut sits at the right, muted, the same way in every menu
      b.className = "has-keys" + (cls ? ` ${cls}` : "");
      const name = document.createElement("span"); name.textContent = label;
      const hint = document.createElement("span"); hint.className = "menu-keys"; hint.textContent = keyLabel(keys);
      b.append(name, hint);
    } else {
      b.textContent = label;
      if (cls) b.className = cls;
    }
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => { m.hidden = true; fn(); };
    return b;
  }));
  m.hidden = false;
  m.style.maxHeight = Math.max(80, innerHeight - 16) + "px";     // a short window (a phone on its side) scrolls the menu
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  const fit = (top) => Math.max(8, Math.min(top, innerHeight - h - 8));   // never above or below the screen
  if (at) {                                   // a right-click menu opens at the pointer
    m.style.left = Math.max(8, Math.min(at.x, innerWidth - w - 8)) + "px";
    m.style.top = fit(at.y) + "px";
  } else {
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    m.style.top = fit(r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + "px";
  }
  m.querySelector("button")?.focus({ preventScroll: true });
}
let menuReturn = null;
function closeMenu() { if ($("menu").hidden) return; $("menu").hidden = true; menuReturn?.focus?.({ preventScroll: true }); }

const HOLD = Symbol("hold");   // an onPick that opens another dialog returns this so `after` doesn't run yet

/** A list dialog. `after` runs once a choice has been applied (the Settings dialog uses it to come back). */
function choose(title, sections, selected, onPick, after) {
  const d = $("dialog");
  const h = document.createElement("h2"); h.textContent = title; h.id = "dialog-title";
  dialogReturn = document.activeElement;
  const nodes = [h];
  for (const [header, items] of sections) {
    if (header) { const s = document.createElement("div"); s.className = "section"; s.textContent = header; nodes.push(s); }
    for (const it of items) {
      const b = document.createElement("button");
      if (it.action) {
        b.className = "opt act";
        b.innerHTML = `<span><div class="label"></div></span>`;
      } else {
        b.className = "opt" + (it.key === selected ? " sel" : "");
        b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(it.key === selected));
        b.innerHTML = `<span class="dot"></span><span><div class="label"></div>${it.sub ? '<div class="sub"></div>' : ""}</span>`;
      }
      b.querySelector(".label").textContent = it.label;
      if (it.font) b.querySelector(".label").style.fontFamily = it.font;
      if (it.sub) b.querySelector(".sub").textContent = it.sub;
      if (it.swatch) {
        const sw = document.createElement("span"); sw.className = "swatch";
        sw.innerHTML = it.swatch.map((c) => `<i style="background:${c}"></i>`).join("");
        b.append(sw);
      }
      b.onclick = async () => { closeDialog(); const r = await onPick(it.key); if (r !== HOLD) after?.(); };
      nodes.push(b);
    }
  }
  d.replaceChildren(...nodes);
  showDialog(after);
  const sel = d.querySelector(".sel") || d.querySelector(".opt");
  sel?.scrollIntoView({ block: "center" });
  sel?.focus({ preventScroll: true });
}
let dialogReturn = null;
let pendingAsk = null;
/**
 * Where Esc (and Android's Back) goes from the dialog on screen: a page reached from another one (Keyboard shortcuts from
 * Settings, a picker, a version's text from the history list) returns to where it came from, and only a top-level dialog
 * closes. Closing everything is the Close or Done button, or a tap outside.
 */
let dialogBack = null;

/** Show the dialog that has just been filled. `back` is the page Esc returns to, if there is one. */
function showDialog(back = null) {
  dialogBack = typeof back === "function" ? back : null;
  $("dialog-backdrop").hidden = false;
}

/** Esc or Back: one step back if the dialog was reached from another page, otherwise close it. */
function dismissDialog() {
  if ($("dialog-backdrop").hidden) return;
  const back = pendingAsk ? null : dialogBack;       // a question is answered "no", never skipped
  closeDialog();
  if (back) back();
}

function closeDialog() {
  dialogBack = null;
  historyTabId = null;
  if (pendingAsk) { const r = pendingAsk; pendingAsk = null; r(-1); }
  if ($("dialog-backdrop").hidden) return;
  $("dialog-backdrop").hidden = true;
  $("dialog").className = "";
  dialogReturn?.focus?.({ preventScroll: true });
}

/** A message with a few buttons; resolves with the index of the one chosen, or -1 for Esc or a click outside. */
function ask(title, message, buttons) {
  const d = $("dialog");
  dialogReturn = document.activeElement;
  d.className = "";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = title;
  const p = document.createElement("p"); p.className = "about"; p.textContent = message;
  return new Promise((resolve) => {
    pendingAsk = resolve;
    const items = buttons.map((label, i) => {
      const b = document.createElement("button"); b.className = "opt"; b.textContent = label;
      b.onclick = () => { pendingAsk = null; closeDialog(); resolve(i); };
      return b;
    });
    d.replaceChildren(h, p, ...items);
    showDialog();
    items[0].focus({ preventScroll: true });
  });
}

/** A question answered with a line of text; resolves with the text, or null for Cancel, Esc or a click outside. */
function askText(title, message, initial, confirmLabel = "OK", check = () => null) {
  const d = $("dialog");
  dialogReturn = document.activeElement;
  d.className = "";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = title;
  const p = document.createElement("p"); p.className = "about"; p.textContent = message;
  const input = document.createElement("input"); input.type = "text"; input.className = "dialog-input"; input.value = initial;
  input.setAttribute("aria-label", title); input.autocomplete = "off"; input.spellcheck = false;
  const problem = document.createElement("p"); problem.className = "about dialog-problem"; problem.setAttribute("role", "alert");
  return new Promise((resolve) => {
    pendingAsk = (v) => resolve(v === -1 ? null : v);
    const finish = (value) => { pendingAsk = null; closeDialog(); resolve(value); };
    const submit = () => {
      const why = check(input.value);
      if (why) { problem.textContent = why; input.focus(); return; }
      finish(input.value);
    };
    const ok = document.createElement("button"); ok.className = "opt primary"; ok.textContent = confirmLabel; ok.onclick = submit;
    const cancel = document.createElement("button"); cancel.className = "opt"; cancel.textContent = "Cancel"; cancel.onclick = () => finish(null);
    input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } };
    d.replaceChildren(h, p, input, problem, ok, cancel);
    showDialog();
    input.focus({ preventScroll: true });
    const dot = initial.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : initial.length);       // select the name, not the extension
  });
}

// Custom themes: the CSS files the user imported, kept as text in settings and read again at start.
const userKeys = () => Object.keys(themes).filter((k) => k.startsWith("user:"));
const swatchOf = (raw) => { const t = effective(raw); return { label: t.name, swatch: [t.bg, t.h1, t.h2, t.h3, t.h4] }; };

function loadUserThemes() {
  for (const { id, css, file } of store.get("userThemes", [])) {
    try { themes[id] = parseThemeCss(css, themes, file).theme; } catch { /* a stored file that no longer reads is skipped */ }
  }
}

async function importTheme() {   // resolves when done, or when the picker was cancelled
  const file = await platform.openThemeFile();
  if (!file) return;
  try {
    const css = await platform.readFile(file.ref);
    const { theme: t, ignored } = parseThemeCss(css, themes, file.name);
    const saved = store.get("userThemes", []);
    const id = newThemeId(t.name, saved.map((s) => s.id));
    store.set("userThemes", [...saved, { id, css, file: file.name }]);
    themes[id] = t;
    store.set("theme", id); theme = t; applyLook();
    toast(`Theme "${t.name}" added` + (ignored.length ? ` (${ignored.length} unsupported ${ignored.length === 1 ? "setting" : "settings"} ignored)` : ""));
  } catch (e) {
    toast(`Couldn't use that file: ${e.message || e}`);
  }
}

function removeTheme(after) {
  const items = userKeys().map((key) => ({ key, ...swatchOf(themes[key]) }));
  choose("Remove a custom theme", [[null, items]], null, async (key) => {
    if (!(await platform.confirm(`Remove the theme "${themes[key].name}"?`, "Remove theme"))) return;
    store.set("userThemes", store.get("userThemes", []).filter((s) => s.id !== key));
    delete themes[key];
    if (store.get("theme", DEFAULT_THEME) === key) store.set("theme", DEFAULT_THEME);
    for (const slot of ["themeDark", "themeLight"]) if (store.get(slot, null) === key) store.set(slot, null);
    useActiveTheme(); applyLook();
    toast("Theme removed");
  }, after);
}

function pickTheme(after) {
  const builtin = (dark) => Object.entries(themes).filter(([k, t]) => !k.startsWith("user:") && !!t.dark === dark)
    .map(([key, raw]) => ({ key, ...swatchOf(raw) })).sort((a, b) => a.label.localeCompare(b.label));
  const custom = userKeys().map((key) => ({ key, ...swatchOf(themes[key]) }));
  const actions = [{ key: "__import", label: "Add a theme from a CSS file…", action: true }];
  if (custom.length) actions.push({ key: "__remove", label: "Remove a custom theme…", action: true });
  const sections = [["Dark", builtin(true)], ["Light", builtin(false)]];
  if (custom.length) sections.push(["Custom", custom]);
  sections.push([null, actions]);
  choose("Theme", sections, activeThemeKey(), (key) => {
    if (key === "__import") return importTheme();
    if (key === "__remove") { removeTheme(after); return HOLD; }
    if (store.get("autoTheme", false)) store.set(themes[key]?.dark ? "themeDark" : "themeLight", key);
    else store.set("theme", key);
    useActiveTheme(); applyLook();
  }, after);
}

function pickFont(title, setting, after) {
  const ordered = [...FONTS].sort((a, b) => (a.id === "system" ? -1 : b.id === "system" ? 1 : a.name.localeCompare(b.name)));   // System first, then A to Z
  const items = ordered.map((f) => ({ key: f.id, label: f.name, sub: f.note, font: f.dir ? `ArkPrev-${f.id}, var(--font-ui)` : "var(--font-ui)" }));
  choose(title, [[null, items]], store.get(setting, "system"), (id) => { store.set(setting, id); applyLook(); }, after);
}

function pickWidth(after) {
  choose("Content width", [[null, WIDTHS.map((w) => ({ key: w.key, label: w.key === "wide" ? "Wide (default)" : w.label, sub: w.sub }))]], contentWidth().key, (key) => {
    store.set("contentWidth", key); applyLook();
  }, after);
}

const IMAGE_POLICIES = [["ask", "Ask first (default)", "Hidden until you tap Load images"], ["always", "Always load", "Shows web pictures at once"], ["never", "Never load", "Web pictures stay hidden"]];
function pickImages(after) {
  choose("Remote images", [[null, IMAGE_POLICIES.map(([key, label, sub]) => ({ key, label, sub }))]], store.get("remoteImages", "ask"), (key) => {
    store.set("remoteImages", key); applyLook(); if (readerReady && cur()) render(cur().scroll);
  }, after);
}

/** Settings > Folder for new files (desktop): where the Save dialog starts for a file that hasn't been saved yet. */
async function pickNewFolder(after) {
  const dir = store.get("newFolder", "");
  const choice = await ask("Folder for new files",
    dir ? `New files are saved to ${dir} unless you pick another place in the Save dialog.` : "The Save dialog for a new file starts in the folder you choose here. Until you choose one, it starts where it last was.",
    dir ? ["Choose a folder…", "Use the last folder again", "Cancel"] : ["Choose a folder…", "Cancel"]);
  if (choice === 0) { const f = await platform.pickFolder(); if (f) store.set("newFolder", f); }
  else if (dir && choice === 1) store.set("newFolder", "");
  after();
}

function pickSize(after) {
  const def = platform.mobile ? 18 : 16;
  choose("Text size", [[null, SIZES.map((s) => ({ key: s, label: s === def ? `${s} (default)` : `${s}` }))]], textSize(), (s) => {
    store.set("fontSize", s); applyLook();
  }, after);
}

function pickAutosaveDelay(after) {
  choose("Autosave delay", [[null, AUTOSAVE_DELAYS.map((n) => ({ key: n, label: n === AUTOSAVE_DEFAULT ? `${delayLabel(n)} (default)` : delayLabel(n) }))]],
    autosaveSeconds(), (n) => { store.set("autosaveDelay", n); scheduleAutosave(); }, after);
}

function addMenu() {
  const entries = [["New file", newFile, "", KEY.new], ["Open file…", openFile, "", KEY.open]];
  const all = recentOn() ? recents() : [];
  const pins = R.pinned(all).slice(0, 5), rec = all.filter((r) => !r.pinned).slice(0, 5);
  if (pins.length) { entries.push(["Pinned", null]); for (const r of pins) entries.push([R.displayName(r), () => openRef(r.ref, r.name)]); }
  if (rec.length) { entries.push(["Recent", null]); for (const r of rec) entries.push([R.displayName(r), () => openRef(r.ref, r.name)]); }
  if (all.length) entries.push(["All recent files…", openFiles, "", KEY.recent]);
  if (closed.length) entries.push(["Reopen closed tab", reopenClosed, "", KEY.reopen]);
  menu($("btn-add"), entries);
}

const REPO_URL = "https://github.com/cj0r/arkmd";

// ------------------------------------------------------------------ updates
let pendingUpdate = null;      // { version, notes } found by a check and not yet installed
let checking = false;

function updateBadge() {
  const more = $("btn-more");
  more.classList.toggle("badge", !!pendingUpdate);
  more.setAttribute("aria-label", pendingUpdate ? `More (update ${pendingUpdate.version} available)` : "More");
  // The home screen carries a banner, so an update can't be missed by someone who never opens the menu.
  const banner = $("update-banner");
  banner.replaceChildren();
  banner.hidden = !(platform.update && pendingUpdate);
  if (!banner.hidden) {
    const text = document.createElement("span"); text.textContent = `ArkMD ${pendingUpdate.version} is available`;
    const b = document.createElement("button"); b.className = "primary"; b.textContent = "Update"; b.onclick = showUpdate;
    banner.append(text, b);
  }
}

/**
 * The update control shown in Settings, Support and About, built from one place so they all behave alike: a highlighted
 * card with an Update button when a newer version has been found, otherwise a Check for updates button.
 * `close` runs first, to close the dialog the control sits in.
 */
function updateNodes(close = closeDialog) {
  if (!platform.update) return [];
  if (pendingUpdate) {
    const card = document.createElement("div"); card.className = "update-callout";
    const title = document.createElement("strong"); title.textContent = `ArkMD ${pendingUpdate.version} is available`;
    const b = document.createElement("button"); b.className = "opt primary"; b.textContent = "Update";
    b.onclick = () => { close(); showUpdate(); };
    card.append(title, b);
    return [card];
  }
  const b = document.createElement("button"); b.className = "opt"; b.textContent = "Check for updates";
  b.onclick = () => { close(); checkForUpdates(); };
  return [b];
}

/** Ask the platform for a newer release. A quiet check (the automatic one) only marks the More button. */
async function checkForUpdates(quiet = false) {
  if (!platform.update || checking) return;
  checking = true;
  if (!quiet) toast("Checking for updates…");
  try {
    const found = await platform.update.check({ beta: !!store.get("betaUpdates", false) });
    store.set("updateChecked", Date.now());
    pendingUpdate = found;
    store.set("pendingUpdate", found);          // remembered, so a restart doesn't forget that an update is waiting
    updateBadge();
    if (!found) { if (!quiet) toast(`ArkMD ${await platform.version()} is up to date`); return; }
    if (!quiet) showUpdate();
  } catch (e) {
    logError("Update check", e);
    if (!quiet) toast(`Could not check for updates: ${e.message || e}`);
  } finally {
    checking = false;
  }
}

let updateDialogId = 0;
async function showUpdate() {
  if (!pendingUpdate) return;
  const d = $("dialog");
  dialogReturn = document.activeElement;
  const mine = ++updateDialogId;
  // Android: the app store or updater app that installed ArkMD (F-Droid, Obtainium...) can install the update itself.
  const store = platform.update.source ? await platform.update.source() : null;
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = `ArkMD ${pendingUpdate.version} is available`;
  const para = (text, cls = "about") => { const p = document.createElement("p"); p.className = cls; p.textContent = text; return p; };
  const notes = para(summarizeNotes(pendingUpdate.notes), "about notes");
  const status = para("", "about"); status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
  const button = (label, fn) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = label; b.onclick = fn; return b; };
  const later = button("Later", closeDialog);
  const notesBtn = button("Release notes", () => openWeb(`${REPO_URL}/releases/tag/v${pendingUpdate.version}`));
  const intro = para(`You have ${shownVersion}.`);

  if (platform.update.install) {                      // Windows and Linux: ArkMD installs the update and restarts
    const now = button("Update now", () => installUpdate(status, [now, later, notesBtn]));
    now.classList.add("primary");
    d.replaceChildren(h, intro, notes, status, now, later, notesBtn);
    showDialog();
    now.focus({ preventScroll: true });
    return;
  }

  // Android: ArkMD installs nothing itself. Either the store app does it, or the file is downloaded for the user to open.
  const nodes = [h, intro, notes];
  const openDownloads = button("Open Downloads", () => platform.update.openDownloads());
  const download = button(store ? "Download the file here instead" : "Download the update", async () => {
    download.disabled = true;
    try {
      const id = await platform.update.download(pendingUpdate.downloadUrl, `ArkMD-${pendingUpdate.version}-android-arm64.apk`);
      const started = Date.now();
      for (;;) {
        if (mine !== updateDialogId || $("dialog-backdrop").hidden) return;       // the dialog was closed
        const info = describeDownload(await platform.update.downloadStatus(id));
        status.textContent = info.text;
        if (info.state === "done") {
          // The download can finish before anyone looks at the dialog, so replace it with what to do next, and open Downloads.
          h.textContent = "Download complete";
          const file = `ArkMD-${pendingUpdate.version}-android-arm64.apk`;
          d.replaceChildren(h, para("One more step: Android needs you to start the install."),
            para(`1. In Downloads, tap ${file}`), para("2. Tap Install when Android asks"), status, openDownloads, later);
          status.textContent = "Opening Downloads…";
          openDownloads.focus({ preventScroll: true });
          setTimeout(() => { if (mine === updateDialogId && !$("dialog-backdrop").hidden) { platform.update.openDownloads(); status.textContent = "Downloads is open. If you came back here, tap Open Downloads."; } }, 900);
          return;
        }
        if (info.state === "failed" || Date.now() - started > 20 * 60 * 1000) { download.disabled = false; return; }
        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch (e) {
      logError("Update download", e);
      status.textContent = `Could not start the download: ${e.message || e}`;
      download.disabled = false;
    }
  });
  if (store) {
    const primary = button(`Update in ${store.name}`, async () => {
      try {
        if (!(await platform.update.openStore())) throw new Error(`${store.name} could not be opened`);
        status.textContent = `${store.name} is open at ArkMD. Tap its Update or Install button.`;
      } catch (e) {
        logError("Open store", e);
        status.textContent = `${e.message || e}. Use the download below instead.`;
      }
    });
    primary.classList.add("primary");
    nodes.push(para(`ArkMD was installed from ${store.name}, which can install the update for you.`), status, primary, download);
  } else {
    download.classList.add("primary");
    nodes.push(status, download);
  }
  // Less common choices sit behind one line, so the one action that matters stands out.
  const other = document.createElement("details"); other.className = "other-ways";
  const summary = document.createElement("summary"); summary.textContent = "Other ways to update";
  other.append(summary, openDownloads, button("Open the download in the browser", () => openWeb(pendingUpdate.downloadUrl)));
  if (pendingUpdate.sha256) other.append(para(`SHA-256 of the file: ${pendingUpdate.sha256}`, "about notes"));
  nodes.push(other, later, notesBtn);
  d.replaceChildren(...nodes);
  showDialog();
  (nodes.find((n) => n.tagName === "BUTTON"))?.focus({ preventScroll: true });
}

let shownVersion = "";
let appTitle = "ArkMD";                 // "ArkMD 0.25.5" once the version is known
async function installUpdate(status, buttons) {
  const dirty = tabs.dirty();
  if (dirty.length && !(await platform.confirm(
    `${dirty.length === 1 ? `"${dirty[0].name}" has` : `${dirty.length} files have`} unsaved changes, and ArkMD restarts to finish the update. Discard them and update?`, "Unsaved changes"))) return;
  buttons.forEach((b) => (b.disabled = true));
  status.textContent = "Downloading…";
  try {
    const result = await platform.update.install((done, total) => {
      status.textContent = total ? `Downloading… ${Math.min(100, Math.round((done / total) * 100))}%` : `Downloading… ${(done / 1048576).toFixed(1)} MB`;
    }, { beta: !!store.get("betaUpdates", false) });
    if (result.needsPermission) {
      status.textContent = "Allow ArkMD to install updates in the settings that just opened, then choose Update now again.";
      buttons.forEach((b) => (b.disabled = false));
      return;
    }
    status.textContent = "Installing…";
  } catch (e) {
    logError("Update install", e);
    status.textContent = `The update failed: ${e.message || e}`;
    buttons.forEach((b) => (b.disabled = false));
  }
}

/** The bundled third-party notices, opened as a tab. */
async function openNotices() {
  const name = "Third-party notices.md";
  const open = tabs.all.find((t) => t.name === name && !t.ref);
  if (open) { activateTab(open.id); return; }
  try {
    const text = await (await fetch("/third-party-notices.md")).text();
    openTab({ ref: null, name, text, mode: "read" });
  } catch (e) {
    toast(`Could not open the notices: ${e.message || e}`);
  }
}

/** The bundled "Contribute to ArkMD" page (how to support and contribute), opened as a tab. */
async function openContribute() {
  const name = "Contribute.md";
  const open = tabs.all.find((t) => t.name === name && !t.ref);
  if (open) { activateTab(open.id); return; }
  try {
    const res = await fetch("/contribute.md");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    openTab({ ref: null, name, text: await res.text(), mode: "read" });
  } catch (e) {
    logError("Open contribute page", e);
    toast(`Could not open the page: ${e.message || e}`);
  }
}

const KOFI_URL = "https://ko-fi.com/cj000r";
const COFFEE_URL = "https://www.buymeacoffee.com/cj0r";

/** Support: help with a problem, and ways to support or contribute to the project. */
function openSupport(back = null) {
  const d = $("dialog");
  dialogReturn = document.activeElement;
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = "Support";
  const heading = (text) => { const s = document.createElement("div"); s.className = "section"; s.textContent = text; return s; };
  const button = (label, fn) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = label; b.onclick = fn; return b; };
  const web = (url) => () => openWeb(url);
  d.replaceChildren(h,
    ...(pendingUpdate ? updateNodes() : []),
    heading("Troubleshooting"),
    ...(pendingUpdate ? [] : updateNodes()),
    button("Copy diagnostic information", () => { closeDialog(); copyDiagnostics(); }),
    ...(platform.openLogFolder ? [button("Open the log folder", () => platform.openLogFolder().catch((e) => failed("open the log folder", e)))] : []),
    button("User guide", web(`${REPO_URL}/tree/main/docs`)),
    button("Report a bug or suggest a feature", web(`${REPO_URL}/issues/new/choose`)),
    heading("Support the project"),
    button("Support on Ko-fi", web(KOFI_URL)),
    button("Buy Me a Coffee", web(COFFEE_URL)),
    button("Contribute on GitHub", () => { closeDialog(); openContribute(); }),
    ...(back ? [button("Back", () => { closeDialog(); back(); })] : []),
    button("Close", closeDialog));
  showDialog(back);
  d.querySelector(".opt")?.focus({ preventScroll: true });
}

async function about(back = null) {
  const d = $("dialog");
  dialogReturn = document.activeElement;
  const v = await platform.version();
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = "ArkMD";
  const line = (text) => { const p = document.createElement("p"); p.className = "about"; p.textContent = text; return p; };
  const button = (label, fn) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = label; b.onclick = fn; return b; };
  shownVersion = v;
  const update = updateNodes();
  d.replaceChildren(h, line(v ? `Version ${v}` : "Version unknown"), line("A lightweight Markdown viewer and editor."),
    line("Released under the GNU General Public License v3.0."),
    ...(pendingUpdate ? update : []),            // a waiting update comes first; the quiet Check for updates button stays with the links
    button("Support and contributing", () => { closeDialog(); openSupport(() => about(back)); }),
    button("Project page", () => openWeb(REPO_URL)),
    button("Third-party notices", () => { closeDialog(); openNotices(); }),
    ...(pendingUpdate ? [] : update),
    ...(back ? [button("Back", () => { closeDialog(); back(); })] : []),
    button("Close", closeDialog));
  showDialog(back);
  d.querySelector(".opt")?.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ settings
let settingsComeback = null;   // the row that opened a page, so coming back puts focus on it rather than on the first row

/** The Settings dialog: appearance, updates and About in one place. Rows that pick from a list come back here. */
function openSettings() {
  const d = $("dialog");
  dialogReturn = dialogReturn && !$("dialog-backdrop").hidden ? dialogReturn : document.activeElement;
  d.className = "settings";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = "Settings";
  const nodes = [h, ...(pendingUpdate ? updateNodes() : [])];
  const section = (t) => { const s = document.createElement("div"); s.className = "section"; s.textContent = t; nodes.push(s); };
  const row = (label, value, fn) => {
    const b = document.createElement("button"); b.className = "opt row";
    b.innerHTML = `<span class="label"></span><span class="value"></span>`;
    b.querySelector(".label").textContent = label;
    b.querySelector(".value").textContent = value ? value + "  ›" : "›";
    b.dataset.label = label;
    b.onclick = () => { settingsComeback = label; closeDialog(); fn(); };
    nodes.push(b);
  };
  const toggle = (label, sub, key, dflt, apply) => {
    const b = document.createElement("button"); b.className = "opt row"; b.setAttribute("role", "switch");
    b.innerHTML = `<span><div class="label"></div><div class="sub"></div></span><span class="switch"></span>`;
    b.querySelector(".label").textContent = label; b.querySelector(".sub").textContent = sub;
    const show = () => b.setAttribute("aria-checked", String(!!store.get(key, dflt)));
    show();
    b.onclick = () => { store.set(key, !store.get(key, dflt)); show(); apply?.(store.get(key, dflt)); };
    nodes.push(b);
  };
  const back = () => openSettings();

  section("Appearance");
  row("Theme", effective(theme).name, () => pickTheme(back));
  toggle("Match system light/dark", "Switches between a dark and a light theme with the device setting. Choose each one with Theme; the one you pick sets the dark or the light slot.", "autoTheme", false, () => { useActiveTheme(); applyLook(); });
  row("Text size", String(textSize()), () => pickSize(back));
  row("Content width", contentWidth().label, () => pickWidth(back));
  row("Reading font", fontById(store.get("readFont", "system")).name, () => pickFont("Reading font", "readFont", back));
  toggle("Contrast (WCAG AA)", "Adjust text colors that fall below 4.5:1 contrast. Off shows the official colors.", "contrastAA", true, () => applyLook());

  toggle("Status bar", "Shows the line and column, word and character counts and the size of the document along the bottom. Selecting text counts the selection.", "statusBar", false, () => updateStatus());

  section("Editing and saving");
  row("Editing font", fontById(store.get("editFont", "system")).name, () => pickFont("Editing font", "editFont", back));
  toggle("Line numbers", "Shows the line number beside each line in the editor.", "lineNumbers", false, (on) => editor.setLineNumbers(on));
  toggle("Close brackets in code", "Typing ( [ { or a quote inside a code block with a language, such as ```js, adds the closing one. Ordinary text is not affected.", "autoClose", true, (on) => editor.setAutoClose(on));
  toggle("Close tags in code", "Typing <div> or </ inside a code block with a language, such as ```html, adds or completes the closing tag. Ordinary text is not affected.", "autoCloseTags", true, (on) => editor.setTagClose(on));
  toggle("Spell check and suggestions", "Underlines misspelled words and lets the keyboard suggest and capitalize while you type in the editor. Off gives plain text entry, which suits code.", "spellcheck", true, (on) => editor.setTyping(on));
  toggle("Autosave", "Saves a file after you pause typing (see Autosave delay), when you leave the window, and at least every two minutes of continuous typing. Off by default. Earlier versions are still kept.", "autosave", false,
    (on) => { if (on) scheduleAutosave(); });
  row("Autosave delay", delayLabel(autosaveSeconds()), () => pickAutosaveDelay(back));


  section("Files");
  if (platform.pickFolder) {
    const dir = store.get("newFolder", "");
    row("Folder for new files", dir ? baseName(dir) : "Ask each time", () => pickNewFolder(back));
  }
  if (platform.setMultipleInstances) {
    toggle("Allow multiple windows", "Off, opening a file while ArkMD is running adds a tab to the open window. On, each launch opens its own window. Takes effect the next time ArkMD starts.", "multiWindow", false,
      (on) => platform.setMultipleInstances(on).catch((err) => toast("Couldn't save this setting: " + (err?.message || err))));
  }
  toggle("Remember recent files", "Keeps the names, titles and a short preview of files you open, on this device only, for the Recent files list.", "recentOn", true,
    (on) => { if (!on) { store.set("recent", []); renderRecents(); } });
  toggle("Show the open file in its folder", "When you open a file that is inside a folder you added, the Recent files pane opens that folder's tree down to the file and marks it. Off leaves the tree as you left it. On by default.", "revealInTree", true,
    (on) => { if (on) revealFileInTree(cur()?.ref); });

  section("Privacy and history");
  row("Remote images", (IMAGE_POLICIES.find((p) => p[0] === store.get("remoteImages", "ask")) || IMAGE_POLICIES[0])[1].replace(" (default)", ""), () => pickImages(back));
  toggle("Keep file history", "Keeps the previous text each time you save, on this device only.", "history", true);
  toggle("Recover unsaved work", "Saves a draft of unsaved changes every few seconds, so a crash doesn't lose them.", "recover", true,
    (on) => { if (on) flushDrafts(); else hdb.clearDrafts(); });
  row("Clear history and drafts", "", async () => {
    if (await platform.confirm("Delete every saved version and unsaved-work draft kept by ArkMD? Your files aren't touched.", "Clear history")) {
      await hdb.clearVersions(); await hdb.clearDrafts(); for (const t of tabs.all) t.hasDraft = false; toast("History cleared");
    }
  });


  if (!platform.mobile) {
    section("Recent files");
    toggle("Keep the recent files pane open", "Pins the pane beside the document, so files and folders are always one click away. You can also use the pin button in the pane. Off by default.", "filesDock", false,
      (on) => { if (on && $("files").hidden) openFiles(false); applyDock(); });
  }

  if (platform.update) {
    section("Updates");
    toggle("Check for updates automatically", "Once a day, a few seconds after ArkMD starts. Off by default.", "autoUpdate", false);
    toggle("Include beta versions", "Also offer test versions before they are released. A beta can have bugs, and on Android it can't be replaced by an older version without uninstalling ArkMD. Off by default.", "betaUpdates", false);
    row("Check for updates now", shownVersion ? `Version ${shownVersion}` : "", () => checkForUpdates());
  }

  if (!platform.mobile) { section("Keyboard"); row("Keyboard shortcuts", "F1", showShortcuts); }

  section("About");
  row("About ArkMD", "", () => about(openSettings));

  const done = document.createElement("button"); done.className = "opt done"; done.textContent = "Done"; done.onclick = closeDialog;
  nodes.push(done);
  d.replaceChildren(...nodes);
  showDialog();
  const target = settingsComeback && nodes.find((n) => n.dataset?.label === settingsComeback);
  settingsComeback = null;
  (target || d.querySelector(".opt"))?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center" });
}

function showShortcuts() {
  const d = $("dialog");
  dialogReturn = document.activeElement;
  d.className = "settings";
  const h = document.createElement("h2"); h.id = "dialog-title"; h.textContent = "Keyboard shortcuts";
  const nodes = [h];
  for (const [title, rows] of SHORTCUTS) {
    const s = document.createElement("div"); s.className = "section"; s.textContent = title; nodes.push(s);
    for (const [keys, what] of rows) {
      const r = document.createElement("div"); r.className = "keyrow";
      r.innerHTML = `<span class="what"></span><span class="keys"></span>`;
      r.querySelector(".what").textContent = what;
      r.querySelector(".keys").textContent = keyLabel(keys);
      nodes.push(r);
    }
  }
  const back = document.createElement("button"); back.className = "opt done"; back.textContent = "Back to settings"; back.onclick = () => { closeDialog(); openSettings(); };
  const close = document.createElement("button"); close.className = "opt done"; close.textContent = "Close"; close.onclick = closeDialog;
  nodes.push(back, close);
  d.replaceChildren(...nodes);
  showDialog(openSettings);
  back.focus({ preventScroll: true });
}

/** The rendered document, ready to print or export: switch to reading mode and wait for the render. */
async function readerForOutput() {
  const t = cur();
  if (!t || !readerReady) return null;
  if (t.mode === "edit") toggleMode(); else render(readerScrollFraction());
  await new Promise((r) => setTimeout(r, 250));
  await $("reader").contentWindow.renderAllDiagrams?.();      // diagrams are drawn on demand; print and export need them all
  return $("reader").contentWindow;
}
const readerScrollFraction = () => ($("reader").contentWindow.scrollFraction?.() ?? 0);

async function printDoc() {
  const w = await readerForOutput();
  if (!w) return;
  try {
    // Android has no print call in the page: the finished HTML goes to the system print dialog instead
    if (platform.printHtml) await platform.printHtml(await w.exportHtml(cur().name), cur().name);
    else { w.focus(); w.print(); }
  } catch (e) { logError("Print", e); toast(`Could not print: ${e.message || e}`); }
}

async function exportHtml() {
  const t = cur();
  const w = await readerForOutput();
  if (!w) return;
  try {
    const name = t.name.replace(/\.(md|markdown|mdown|mkd|txt)$/i, "") + ".html";
    const r = await platform.saveAs(name, await w.exportHtml(t.name), [{ name: "HTML page", extensions: ["html"] }]);
    if (r) toast(`Exported ${r.name}`);
  } catch (e) { logError("Export", e); toast(`Could not export: ${e.message || e}`); }
}

/** Send the document's text to another app through the system share sheet. */
async function shareDoc() {
  const t = cur();
  if (!t) return;
  try { await platform.shareText(t.name, editor.getText()); } catch (e) { failed("share the document", e); }
}

/** Give the open file a new name in its own folder. Its history, recent-list entry and tab follow it. */
/** Rename a file: the current tab's by default, or any file by address (a file in the recent files pane). */
async function renameFile(ref = cur()?.ref, oldName = cur()?.name) {
  if (!ref || !platform.renameFile) return;
  const t = tabs.findByRef(ref);                       // the open tab for it, if there is one
  const typed = await askText("Rename file", "The file keeps its folder. Its extension stays unless you type another.", oldName, "Rename",
    (v) => { const n = newFileName(v, oldName); return fileNameProblem(n) || (n === oldName ? "That is the current name." : null); });
  if (typed === null) return;
  const name = newFileName(typed, oldName);
  const old = ref;
  try {
    const r = await platform.renameFile(old, name);
    if (r.access === false) {
      // Renamed, but the storage app gave the file an address ArkMD may not use. Keep the text open as an unsaved copy.
      store.set("recent", R.remove(recents(), old));
      if (t) { t.ref = null; t.name = r.name; t.saved = ""; t.dirty = true; }
      if (!$("files").hidden) renderFilesList();
      updateChrome();
      toast(t ? `Renamed to ${r.name}. This storage app no longer lets ArkMD save to it, so the text is open as an unsaved copy; use Save as, or open the file again.`
        : `Renamed to ${r.name}. This storage app no longer lets ArkMD open it from here; use Open to find it again.`);
      return;
    }
    await withTimeout(hdb.moveVersions(fileKey(old), fileKey(r.ref), r.name)).catch(() => {});
    if (t) { t.ref = r.ref; t.name = r.name; }
    releaseFile(old); if (t) claimFile(t.ref, t.name);
    store.set("recent", R.rename(recents(), old, r.ref, r.name));
    if (!$("files").hidden) renderFilesList();
    refreshExpandedRoots();                            // a folder tree shows the new name
    renderRecents(); renderTabs();
    updateChrome();
    toast(`Renamed to ${r.name}`);
  } catch (e) { failed("rename the file", e); }
}

/** "Show in File Explorer", "Reveal in Finder" or "Open file location" depending on the system. */
function revealLabel() {
  const p = `${navigator.userAgent} ${navigator.platform}`;
  if (/Win/i.test(p)) return "Show in File Explorer";
  if (/Mac/i.test(p)) return "Reveal in Finder";
  return "Open file location";
}

/** A phone or a very narrow window: the top bar keeps only the essentials and the rest moves into More. */
const compactQuery = window.matchMedia("(max-width: 560px)");
const compact = () => platform.mobile || compactQuery.matches;
function applyCompact() { document.body.classList.toggle("compact", compact()); }

// ------------------------------------------------------------------ right-click menus (desktop)
/** Close every tab except `keep` (or only those to its right), stopping if one of them is kept open at an unsaved-changes prompt. */
async function closeTabsExcept(keep, rightOnly = false) {
  const list = tabs.all, at = list.findIndex((t) => t.id === keep);
  for (const t of [...list]) {
    if (t.id === keep || (rightOnly && list.indexOf(t) < at)) continue;
    await closeTab(t.id);
    if (tabs.find(t.id)) return;
  }
}

async function editorCopy(cut) {
  const [s, e] = editor.selection();
  if (s === e) return;
  try { await platform.copyText(editor.docString().slice(s, e)); } catch (err) { failed("copy", err); return; }
  if (cut) editor.view.dispatch({ changes: { from: s, to: e, insert: "" }, userEvent: "delete.cut" });
  editor.view.focus();
}
/** The text selected where the keyboard is: in a text field, in the editor, or in the reader. */
function selectedTextHere() {
  const a = document.activeElement;
  if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && typeof a.selectionStart === "number") return a.value.slice(a.selectionStart, a.selectionEnd);
  if (a && $("editor").contains(a)) return editor.selectedText();
  return document.getSelection()?.toString() || $("reader").contentWindow?.getSelection?.()?.toString() || "";
}
/** Ctrl+Shift+V: the web view pastes text as plain text and, on Windows, a picture too. The Linux web view fires no paste event
 *  for a picture alone, so when no paste event arrives shortly after the key, the system clipboard is asked for a picture. */
let lastPasteEvent = 0;
function pastePictureIfNothingPasted() {
  const started = performance.now();
  setTimeout(() => {
    if (lastPasteEvent >= started || !cur()?.ref || mode() !== "edit") return;
    placeImages([(base) => platform.pasteClipboardImage(base, pastedStem())]);
  }, 250);
}

/** Ctrl+Shift+C: copy like Ctrl+C. (Ctrl+Shift+V is the web view's own paste as plain text; see pastePictureIfNothingPasted.) */
function copySelection() {
  const text = selectedTextHere();
  if (text) platform.copyText(text).catch((err) => failed("copy", err));
}
async function editorPaste() {
  try {
    const text = await navigator.clipboard.readText();
    editor.view.dispatch(editor.view.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
    editor.view.focus();
  } catch { toast("Paste with Ctrl+V"); }
}

/** The app-level entries, shared by the title bar menu and the empty parts of the window. */
function appEntries() {
  const entries = [["New file", newFile, "", KEY.new], ["Open file…", openFile, "", KEY.open], ["Recent files…", openFiles, "", KEY.recent]];
  if (closed.length) entries.push(["Reopen closed tab", reopenClosed, "", KEY.reopen]);
  entries.push(["Settings", openSettings, "", KEY.settings], ["Keyboard shortcuts", showShortcuts], ["About", about]);
  return entries;
}

function tabEntries(t) {
  const i = tabs.all.indexOf(t);
  const entries = [["Close", () => closeTab(t.id), "", KEY.close]];
  if (tabs.count > 1) entries.push(["Close other tabs", () => closeTabsExcept(t.id)]);
  if (i < tabs.count - 1) entries.push(["Close tabs to the right", () => closeTabsExcept(t.id, true)]);
  entries.push(["Save as…", () => { activateTab(t.id); save(true); }, "", KEY.saveAs]);
  if (t.ref && recentOn()) entries.push([R.isPinned(recents(), t.ref) ? "Unpin from recent files" : "Pin to recent files", () => { activateTab(t.id); togglePinCurrent(); }, "", KEY.pin]);
  if (t.ref) entries.push(["Copy file path", () => platform.copyText(t.ref).then(() => toast("Path copied"), (e) => failed("copy the path", e))]);
  if (t.ref && platform.revealFile) entries.push([revealLabel(), () => platform.revealFile(t.ref).catch((e) => failed("open the file location", e))]);
  if (t.ref && platform.renameFile) entries.push(["Rename file…", () => { activateTab(t.id); renameFile(); }]);
  if (t.ref && canDeleteFile(t.ref)) entries.push([deleteLabel(), () => deleteFile(t.ref, t.name)]);
  if (closed.length) entries.push(["Reopen closed tab", reopenClosed, "", KEY.reopen]);
  return entries;
}

/** The right-click menu of a file in the recent files pane (the recent list or a folder tree). It offers what a tab's
 *  menu does for a saved file, in the same order and words, plus Open and (in the recent list) Remove from the list. */
function paneFileEntries(ref, name, inRecents) {
  const entries = [["Open", () => { closeFiles(); openRef(ref, name); }]];
  if (recentOn()) entries.push([R.isPinned(recents(), ref) ? "Unpin from recent files" : "Pin to recent files", () => togglePinRef(ref, name)]);
  entries.push(["Copy file path", () => platform.copyText(ref).then(() => toast("Path copied"), (e) => failed("copy the path", e))]);
  if (platform.revealFile) entries.push([revealLabel(), () => platform.revealFile(ref).catch((e) => failed("open the file location", e))]);
  if (platform.renameFile) entries.push(["Rename file…", () => renameFile(ref, name)]);
  if (canDeleteFile(ref)) entries.push([deleteLabel(), () => deleteFile(ref, name)]);
  if (inRecents) entries.push(["Remove from recent files", () => { removeRecent(ref); renderFilesList(); renderRecents(); }]);
  return entries;
}

function editorEntries(at) {
  const f = (op) => () => format(op);
  const sub = (title, items) => () => menu($("btn-more"), [[title, null], ...items, ["Back", () => contextMenuAt(at)]], at);
  return [
    ["Document", null],
    ...(cur()?.dirty ? [["Save", () => save(), "", KEY.save]] : []),
    ["Find and replace…", () => openFind(true), "", "Ctrl+H"], ["Outline", toggleOutline, "", KEY.outline],
    ["Switch to reading", toggleMode, "", "Ctrl+E"],
    ["Undo", () => editor.undo(), "", "Ctrl+Z"], ["Redo", () => editor.redo(), "", "Ctrl+Y"],
    ["Cut", () => editorCopy(true), "", "Ctrl+X"], ["Copy", () => editorCopy(false), "", "Ctrl+C"], ["Paste", editorPaste, "", "Ctrl+V"],
    ["Select all", () => { editor.view.dispatch({ selection: { anchor: 0, head: editor.view.state.doc.length } }); editor.view.focus(); }, "", "Ctrl+A"],
    ["Format", null],
    ["Bold", f((t, s, e) => F.wrap(t, s, e, "**")), "", "Ctrl+B"], ["Italic", f((t, s, e) => F.wrap(t, s, e, "*")), "", "Ctrl+I"],
    ["Strikethrough", f((t, s, e) => F.wrap(t, s, e, "~~")), "", "Ctrl+Shift+X"], ["Highlight", f((t, s, e) => F.wrap(t, s, e, "==")), "", "Ctrl+Shift+H"],
    ["Inline code", f((t, s, e) => F.wrap(t, s, e, "`")), "", "Ctrl+`"], ["Link", f(F.link), "", "Ctrl+K"],
    ["Paragraph", null],
    ["Heading…", sub("Heading", [1, 2, 3, 4, 5, 6].map((n) => [`Heading ${n}`, f((t, s, e) => F.heading(t, s, e, n))]).concat([["Normal text", f((t, s, e) => F.heading(t, s, e, 0))]]))],
    ["Bulleted list", f((t, s, e) => F.list(t, s, e, "bullet")), "", "Ctrl+Shift+8"], ["Numbered list", f((t, s, e) => F.list(t, s, e, "numbered")), "", "Ctrl+Shift+7"],
    ["Task list", f((t, s, e) => F.list(t, s, e, "task")), "", "Ctrl+Shift+9"], ["Quote", f(F.quote), "", "Ctrl+Shift+Q"],
    ["Callout…", sub("Callout", F.CALLOUTS.map((c) => [c[0].toUpperCase() + c.slice(1), f((t, s, e) => F.callout(t, s, e, c))]))],
    ["Insert", null],
    ["Code block", f(F.codeBlock), "", "Ctrl+Shift+K"], ["Table", f((t, s, e) => F.block(t, s, e, F.TABLE))], ["Divider", f((t, s, e) => F.block(t, s, e, F.RULE))],
    ...(platform.importImage ? [["Image…", insertImageFromPicker, "", "Ctrl+Shift+I"]] : []),
  ];
}

function readerEntries(selected) {
  const entries = [];
  if (selected) entries.push(["Copy", () => platform.copyText(selected).catch((e) => failed("copy", e)), "", "Ctrl+C"]);
  entries.push(["Select all", () => $("reader").contentWindow.getSelection().selectAllChildren($("reader").contentDocument.body), "", "Ctrl+A"],
    ["Edit this document", toggleMode, "", "Ctrl+E"], ["Find…", () => openFind(), "", KEY.find], ["Outline", toggleOutline, "", KEY.outline]);
  if (platform.mobile ? platform.printHtml : true) entries.push(["Print…", printDoc, "", KEY.print]);
  entries.push(["Export as HTML…", exportHtml]);
  return entries;
}

let lastContext = null;
function contextMenuAt(at) {
  const c = lastContext;
  if (!c) return;
  menu(c.anchor, c.entries(at), at);
}

/** Replace the web engine's own right-click menu (Reload, Inspect …) with ArkMD's: tabs, the title bar, the editor and the reader. */
function onContextMenu(e, fromReader = false) {
  if (platform.mobile) return;
  const target = e.target;
  if (target.closest?.("input, textarea, select, #dialog, #findbar")) return;     // text fields keep the native menu
  e.preventDefault();
  closeMenu();
  const frame = fromReader ? $("reader").getBoundingClientRect() : { left: 0, top: 0 };
  let at = { x: e.clientX + frame.left, y: e.clientY + frame.top };
  const anchor = fromReader ? $("reader") : (target.closest?.('button, .tab, #bar, #editor, #folders-tree [role="treeitem"], #files-list .file-row') || document.body);
  if (e.clientX === 0 && e.clientY === 0 && !fromReader) { const r = anchor.getBoundingClientRect(); at = { x: r.left + 12, y: r.bottom - 4 }; }
  const tabEl = target.closest?.(".tab");
  const treeFileEl = !fromReader && target.closest?.('#folders-tree [role="treeitem"].tree-file');
  const recentEl = !fromReader && target.closest?.("#files-list .file-row");
  let entries;
  if (treeFileEl) {
    const row = treeRows.find((r) => r.key === treeFileEl.dataset.key);
    if (!row) return;
    entries = () => paneFileEntries(row.ref || row.path, row.name, false);
  } else if (recentEl) {
    entries = () => paneFileEntries(recentEl.dataset.ref, recentEl.dataset.name, true);
  } else if (tabEl) {
    const tabId = tabEl.querySelector(".tab-main")?.dataset.tab, t = tabs.all.find((x) => String(x.id) === tabId);
    if (!t) return;
    entries = () => tabEntries(t);
  } else if (cur() && !fromReader && $("editor").contains(target) && mode() === "edit") entries = (pos) => editorEntries(pos);
  else if (cur() && fromReader && mode() === "read") {
    const sel = $("reader").contentWindow.getSelection().toString();
    entries = () => readerEntries(sel);
  } else entries = () => appEntries();
  lastContext = { anchor: anchor === document.body ? $("bar") : anchor, entries };
  menu(lastContext.anchor, entries(at), at);
}

function moreMenu() {
  const open = !!cur();
  const entries = [];
  if (compact()) {
    if (tabs.all.length > 1) {
      entries.push([`Open tabs (${tabs.all.length})`, null]);
      for (const t of tabs.all) entries.push([`${t === cur() ? "▸ " : ""}${t.dirty ? "• " : ""}${t.name}`, () => activateTab(t.id)]);
    }
    if (open) entries.push(["Find and replace", toggleFind, "", KEY.find], ["Outline", toggleOutline, "", KEY.outline]);
    if (mode() === "edit") entries.push([store.get("formatBar", true) ? "Hide formatting bar" : "Show formatting bar", toggleFormatBar]);
    entries.push(["Theme…", () => pickTheme()]);
  }
  if (open) entries.push(["Save as…", () => save(true), "", KEY.saveAs]);
  if (open) entries.push(["Close file", () => closeTab(), "", KEY.close]);
  if (open) entries.push(["File history…", showHistory]);
  if (open && cur().ref && recentOn()) entries.push([R.isPinned(recents(), cur().ref) ? "Unpin from recent files" : "Pin to recent files", togglePinCurrent, "", KEY.pin]);
  if (open && cur().ref && platform.revealFile) entries.push([revealLabel(), () => platform.revealFile(cur().ref).catch((e) => failed("open the file location", e))]);
  if (open && cur().ref && platform.renameFile) entries.push(["Rename file…", renameFile]);
  if (open && platform.shareText) entries.push(["Share…", shareDoc]);
  if (open && (!platform.mobile || platform.printHtml)) entries.push([platform.mobile ? "Print or save as PDF…" : "Print…", printDoc, "", platform.mobile ? undefined : KEY.print]);
  if (open && !platform.mobile) entries.push(["Export as HTML…", exportHtml]);
  if (platform.update && pendingUpdate) entries.push([`Update to ${pendingUpdate.version}…`, showUpdate, "accent"]);
  entries.push(["Welcome tour", openWelcome], ["Settings", openSettings, "", KEY.settings], ["Support", openSupport], ["About", about]);
  menu($("btn-more"), entries);
}

/** Report something that failed, the same way everywhere: into the log, and as a message saying what could not be done. */
function failed(what, error) {
  logError(what, error);
  toast(`Could not ${what}: ${error?.message || error}`);
}

/** Open a web or mail address in the system's browser or mail program. */
function openWeb(url) { platform.openUrl(url).catch((e) => failed("open the link", e)); }

function toggleFind() { if (find.open) closeFind(true); else openFind(); }
function toggleFormatBar() { store.set("formatBar", !store.get("formatBar", true)); updateChrome(); }

/** Record a failure in the troubleshooting log: what was being done and the error, never document text. */
function logError(context, error, where = "") {
  const text = error instanceof Error ? `${error.message}${error.stack ? "\n" + error.stack.split("\n").slice(0, 4).join("\n") : ""}` : String(error);
  platform.logEvent("error", `${context}: ${text}${where ? " @ " + where : ""}`);
}

/** App version, platform, settings and the end of the log, as text to paste into a bug report. No document text or file paths. */
async function copyDiagnostics() {
  const lines = [
    `ArkMD ${await platform.version()} (${platform.name})`,
    `System: ${navigator.userAgent}`,
    `Window: ${innerWidth}x${innerHeight} at ${devicePixelRatio}x`,
    `Theme: ${effective(theme).name}; text size ${textSize()}; content width ${contentWidth().key}; contrast ${store.get("contrastAA", true) ? "on" : "off"}`,
    `Autosave: ${store.get("autosave", false) ? "on" : "off"}; history: ${historyOn() ? "on" : "off"}; open tabs: ${tabs.count}`,
  ];
  const tail = await platform.logTail();
  const text = lines.join("\n") + (tail ? "\n\nRecent log:\n" + tail : "");
  try { await platform.copyText(text); toast("Diagnostic information copied"); }
  catch (e) { logError("Copy diagnostic information", e); toast("Could not copy to the clipboard"); }
}

let toastTimer;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

// ------------------------------------------------------------------ wiring
function wire() {
  $("btn-add").innerHTML = svg("add");
  $("btn-add").onclick = addMenu;
  $("home-open").onclick = openFile;
  $("home-new").onclick = newFile;
  $("home-tour").onclick = openWelcome;
  $("btn-save").onclick = () => save();
  $("btn-undo").onclick = () => editor.undo();
  $("btn-redo").onclick = () => editor.redo();
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { flushDrafts(); autosaveNow(); } });
  platform.window?.onFocusChanged?.((focused) => { if (!focused) autosaveNow(); }).catch?.(() => {});     // desktop: another window took the focus
  addEventListener("pagehide", flushDrafts);
  addEventListener("focus", () => checkExternal());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkExternal(); });
  $("btn-theme").onclick = () => pickTheme();   // not pickTheme itself: it would receive the click event as its `after` callback
  $("btn-more").onclick = moreMenu;
  $("btn-outline").innerHTML = svg("outline");
  $("btn-outline").onclick = toggleOutline;
  wireFind();
  wireFiles();
  if (platform.mobile) attachSwipe(document);
  applyCompact(); compactQuery.addEventListener?.("change", applyCompact);
  // Pasting a picture (and no text) saves it next to the document and links it. Some web views (WebKitGTK on Linux)
  // send a paste event with no data for a picture, so when the event is empty the clipboard is asked directly.
  $("editor").addEventListener("paste", (e) => {
    lastPasteEvent = performance.now();
    if (!platform.savePastedImage) return;
    const data = e.clipboardData;
    const file = pastesAsImage(data?.items) ? Array.from(data.files).find((f) => extensionForType(f.type)) : null;
    if (file) {
      e.preventDefault(); e.stopPropagation();
      placeImages([async (base) => platform.savePastedImage(base, extensionForType(file.type), pastedStem(), await file.arrayBuffer())]);
    } else if (platform.pasteClipboardImage && (!data || data.items.length === 0 || (data.files.length === 0 && !data.getData("text/plain")))) {   // Linux sends an empty text item for Ctrl+Shift+V
      platform.logEvent("info", "paste event without data; asking the system clipboard for a picture");
      placeImages([(base) => platform.pasteClipboardImage(base, pastedStem())]);
    }
  }, true);
  platform.onFileDrop(handleDrop);
  $("outline").addEventListener("keydown", outlineKey);
  $("btn-format").onclick = toggleFormatBar;
  $("toggle").onclick = toggleMode;
  $("clear-recent").onclick = () => { store.set("recent", []); renderRecents(); };
  $("dialog-backdrop").onclick = (e) => { if (e.target.id === "dialog-backdrop") closeDialog(); };
  // Close the menu on any tap or click outside it (pointerdown works for touch and mouse).
  document.addEventListener("pointerdown", (e) => { if (!$("menu").contains(e.target)) $("menu").hidden = true; });
  // The outline closes on a tap or click outside it (the toggle button handles its own click).
  document.addEventListener("pointerdown", (e) => { if (!$("outline").contains(e.target) && !$("btn-outline").contains(e.target)) closeOutline(); });
  document.addEventListener("pointerdown", (e) => { if (!$("files").contains(e.target) && !$("btn-files").contains(e.target) && !$("menu").contains(e.target)) closeFiles(); });   // a choice in a right-click menu of the pane is not a click outside it

  document.addEventListener("keydown", onKey);
  document.addEventListener("contextmenu", (e) => onContextMenu(e));

  // Links in the reader open in the system browser (viewer.html calls this when embedded).
  window.arkToggleTask = (line, checked) => editor.setTask(line, checked);
  window.arkOpenLink = (href) => {
    const link = parseLink(href);
    if (link?.kind === "external") openWeb(link.url);
    else if (link?.kind === "file") openLinkedFile(link.path, link.fragment);
  };
  window.arkOpenWikilink = (text) => { const w = wikilinkTarget(text); if (w) openLinkedFile(w.path, w.fragment); };
  // Images next to the document: read by the app (desktop only) and shown from a temporary address.
  // the reader's copy button on a code block hands its text to the app, which puts it on the clipboard like every other copy
  window.arkCopyText = async (text) => { try { await platform.copyText(text); } catch (e) { failed("copy", e); throw e; } };
  window.arkLoadImage = async (src) => {
    const t = cur();
    const link = parseLink(src);
    const type = link?.kind === "file" && imageType(link.path);
    if (!t?.ref || !platform.readLinkedImage || !type) throw new Error("not available");
    const bytes = await platform.readLinkedImage(t.ref, link.path);
    const blob = new Blob([bytes], { type });
    const url = URL.createObjectURL(blob);
    imageUrls.push(url); imageBlobs.set(url, blob);
    return url;
  };
  // For Export as HTML: an image shown from a temporary address, as a data: address that works in the saved file.
  window.arkImageData = (url) => new Promise((resolve, reject) => {
    const blob = imageBlobs.get(url);
    if (!blob) return reject(new Error("unknown image"));
    const r = new FileReader();
    r.onload = () => resolve(r.result); r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

  // The reader may finish loading before this runs, so check as well as listen.
  $("reader").addEventListener("load", onReaderLoad);
  if ($("reader").contentDocument?.readyState === "complete" && $("reader").contentWindow?.render) onReaderLoad();

  platform.onCloseRequested(async () => {
    const ok = await confirmQuit();
    if (ok) await withTimeout(hdb.clearDrafts());      // quitting on purpose: nothing to recover next time
    return ok;
  });
  // Android back button: close menus/dialogs, then the current tab; with no tabs, let the system handle it.
  platform.onBack(() => {
    if (!$("menu").hidden) { $("menu").hidden = true; return true; }
    if (!$("dialog-backdrop").hidden) { dismissDialog(); return true; }
    if (tabs.count) { closeTab(); return true; }
    return false;
  });
  // A second launch of the app (file manager "Open with") adds its file here as a tab.
  platform.onOpenRequest((path) => openRef(path, path.split(/[\\/]/).pop()));
}

function onKey(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === "Escape") { const menuWasOpen = !$("menu").hidden; closeMenu(); dismissDialog(); closeOutline(); if (!menuWasOpen) closeFiles(); }   // Escape in a right-click menu of the pane closes the menu only
  // Arrow keys move between menu items / dialog options.
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (!$("menu").hidden || !$("dialog-backdrop").hidden)) {
    const items = [...(!$("menu").hidden ? $("menu") : $("dialog")).querySelectorAll("button")];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    e.preventDefault();
  }
  // A modal dialog keeps keyboard focus: Tab and Shift+Tab go round its controls and never reach the page behind it.
  if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey && !$("dialog-backdrop").hidden) {
    const items = [...$("dialog").querySelectorAll("button, input, select, textarea, summary, a[href]")].filter((n) => !n.disabled && n.offsetParent !== null);
    const first = items[0], last = items[items.length - 1], now = document.activeElement;
    if (!first) e.preventDefault();
    else if (!$("dialog").contains(now)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && now === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
  }
  if (e.key === "F1") { e.preventDefault(); showShortcuts(); return; }
  if (e.key === "F3" && find.open) { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); return; }
  // The web engine's own page keys (reload, view source, back/forward) would drop the open document's view; they do nothing here.
  const k = e.key.toLowerCase();
  if (e.key === "F5" || ((e.altKey && !mod) && (e.key === "ArrowLeft" || e.key === "ArrowRight")) || (mod && !e.shiftKey && !e.altKey && (k === "r" || k === "u" || k === "l" || k === "g"))) { e.preventDefault(); return; }
  if (!mod) return;
  if (e.shiftKey && (e.key === "PageDown" || e.key === "PageUp")) { e.preventDefault(); moveTab(e.key === "PageUp" ? -1 : 1); return; }
  if (e.shiftKey && !e.altKey && k === "c") { e.preventDefault(); copySelection(); return; }
  if (e.shiftKey && !e.altKey && k === "v" && platform.pasteClipboardImage && $("editor").contains(document.activeElement)) pastePictureIfNothingPasted();
  if (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp") {
    e.preventDefault(); cycleTab(e.key === "PageUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1); return;
  }
  if (e.shiftKey && e.key.toLowerCase() === "t") { e.preventDefault(); reopenClosed(); return; }
  if (e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); toggleOutline(); return; }
  if (e.shiftKey && e.key.toLowerCase() === "r") { e.preventDefault(); toggleFiles(); return; }
  if (e.shiftKey && e.key.toLowerCase() === "i" && platform.pickImage) { e.preventDefault(); insertImageFromPicker(); return; }
  if (!e.shiftKey && !e.altKey && (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "h")) {
    e.preventDefault(); if (cur()) openFind(e.key.toLowerCase() === "h"); return;
  }
  const act = { o: openFile, d: togglePinCurrent, p: () => { if (!platform.mobile && cur()) printDoc(); }, n: newFile, t: newFile, w: () => closeTab(), e: toggleMode, s: () => save(e.shiftKey), ",": openSettings }[e.key.toLowerCase()];
  if (act) { e.preventDefault(); act(); }
}

// ---- Find and replace --------------------------------------------------------------------------------------
// One bar for both modes. While editing, matches are drawn in the editor and can be replaced; while reading,
// matches are highlighted in the page (find only; the replace row appears in the editor).
const find = { open: false, replace: false, q: "", r: "", opts: store.get("findOpts", {}), matches: [], count: 0, idx: -1, error: null };
let findTimer;

function findPattern() { return buildPattern(find.q, find.opts); }

function updateFindUi() {
  const label = $("find-count");
  const empty = !find.q;
  label.textContent = empty ? "" : find.error ? "Invalid pattern" : find.count ? `${find.idx + 1} of ${find.count}` : "No results";
  label.title = find.error || "";
  $("find-q").classList.toggle("bad", !!find.error);
  const edit = mode() === "edit";
  $("find-replace-row").hidden = !(find.replace && edit);
  $("find-more").hidden = !edit;
  $("find-more").setAttribute("aria-expanded", String(find.replace && edit));
  $("find-replace-one").disabled = !find.count;
  $("find-replace-all").disabled = !find.count;
  for (const [id, key] of [["find-case", "caseSensitive"], ["find-word", "wholeWord"], ["find-regex", "regex"]]) $(id).setAttribute("aria-pressed", String(!!find.opts[key]));
}

/** Search again. `from`: a position to start from, "keep" to stay on the current match, or null to start at the cursor. */
function runFind(from = null) {
  if (!find.open || !cur()) return;
  if (mode() === "edit") {
    const r = findMatches(editor.docString(), find.q, find.opts);
    find.matches = r.matches; find.error = r.error; find.count = r.matches.length;
    if (from === "keep") find.idx = find.count ? Math.min(Math.max(find.idx, 0), find.count - 1) : -1;
    else find.idx = nextIndex(find.matches, from ?? editor.selection()[0]);
    editor.setFind(find.matches, find.idx, from !== "keep");
  } else if (readerReady) {
    const w = $("reader").contentWindow;
    const p = findPattern();
    find.error = p.error || null; find.matches = [];
    find.count = p.source ? w.findAll(p.source, p.flags) : (w.findClear(), 0);
    find.idx = find.count ? (from === "keep" ? Math.min(Math.max(find.idx, 0), find.count - 1) : 0) : -1;
    if (find.count) w.findStep(find.idx);
  }
  updateFindUi();
}

function findStep(dir) {
  if (!find.count) return;
  find.idx = (find.idx + dir + find.count) % find.count;
  if (mode() === "edit") editor.setFind(find.matches, find.idx, true);
  else $("reader").contentWindow.findStep(find.idx);
  updateFindUi();
}

function selectedText() {
  let s = "";
  if (mode() === "edit") { const [a, b] = editor.selection(); s = editor.docString().slice(a, b); }
  else if (readerReady) s = $("reader").contentWindow.getSelection()?.toString() ?? "";
  return /^[^\n\r]{1,120}$/.test(s) ? s : "";
}

function openFind(withReplace = false) {
  if (!cur()) return;
  closeMenu(); closeOutline();
  if (withReplace && mode() === "read") toggleMode();      // replacing needs the editor
  const seed = selectedText();
  if (seed) { find.q = seed; $("find-q").value = seed; }
  find.open = true;
  find.replace = withReplace || (find.replace && mode() === "edit");
  $("findbar").hidden = false;
  $("btn-find").setAttribute("aria-expanded", "true"); $("btn-find").classList.add("on");
  runFind();
  const input = withReplace && find.q ? $("find-r") : $("find-q");
  input.focus(); input.select();
}

function closeFind(restoreFocus = false) {
  if (!find.open) return;
  find.open = false;
  clearTimeout(findTimer);
  $("findbar").hidden = true;
  $("btn-find").setAttribute("aria-expanded", "false"); $("btn-find").classList.remove("on");
  if (cur()) {
    if (mode() === "edit") { editor.setFind([], -1); if (restoreFocus) editor.view.focus(); }
    else if (readerReady) $("reader").contentWindow.findClear();
  }
}

/** Re-run the search shortly after the document or the view changed. */
function refreshFindSoon() {
  if (!find.open) return;
  clearTimeout(findTimer);
  findTimer = setTimeout(() => { updateFindUi(); runFind("keep"); }, 120);
}

function replaceOne() {
  if (mode() !== "edit" || !find.count) return;
  if (find.idx < 0) find.idx = 0;
  const m = find.matches[find.idx];
  const insert = expandReplacement(m, find.r, find.opts);
  editor.replaceRanges([{ from: m.from, to: m.to, insert }]);
  runFind(m.from + insert.length);
}

function replaceAllMatches() {
  if (mode() !== "edit" || !find.count) return;
  const n = find.count;
  editor.replaceRanges(find.matches.map((m) => ({ from: m.from, to: m.to, insert: expandReplacement(m, find.r, find.opts) })));
  runFind("keep");
  toast(`Replaced ${n} ${n === 1 ? "match" : "matches"}`);
}

function wireFind() {
  $("btn-find").innerHTML = svg("search");
  $("btn-find").onclick = toggleFind;
  $("find-q").value = find.q;
  $("find-q").oninput = () => { find.q = $("find-q").value; runFind(); };
  $("find-r").oninput = () => { find.r = $("find-r").value; };
  $("find-next").onclick = () => findStep(1);
  $("find-prev").onclick = () => findStep(-1);
  $("find-close").onclick = () => closeFind(true);
  $("find-more").onclick = () => {
    if (mode() !== "edit") return;
    find.replace = !find.replace; updateFindUi();
    if (find.replace) $("find-r").focus();
  };
  $("find-replace-one").onclick = replaceOne;
  $("find-replace-all").onclick = replaceAllMatches;
  for (const [id, key] of [["find-case", "caseSensitive"], ["find-word", "wholeWord"], ["find-regex", "regex"]]) {
    $(id).onclick = () => { find.opts = { ...find.opts, [key]: !find.opts[key] }; store.set("findOpts", find.opts); runFind(); };
  }
  $("findbar").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFind(true); }
    else if (e.key === "Enter" && e.target.id === "find-q") { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
    else if (e.key === "Enter" && e.target.id === "find-r") { e.preventDefault(); if (e.ctrlKey || e.metaKey) replaceAllMatches(); else replaceOne(); }
  });
}

// ---- Outline flyout: the document's headings, to jump to a section ----------------------------------------

/** The headings of the open file: from the text while editing, from the rendered page while reading. */
function outlineItems() {
  if (mode() === "edit") return parseOutline(editor.getText());
  return readerReady ? $("reader").contentWindow.headings() : [];
}

function outlineCurrent(items) {
  if (mode() === "edit") return currentIndex(items, editor.cursorLine());
  return readerReady ? $("reader").contentWindow.currentHeading() : -1;
}

function openOutline() {
  if (!cur()) return;
  closeMenu(); closeFiles();
  const panel = $("outline");
  const items = outlineItems();
  const at = outlineCurrent(items);
  panel.replaceChildren();
  const head = document.createElement("div");
  head.className = "outline-head";
  head.textContent = "Outline";
  panel.append(head);
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "muted outline-empty";
    p.textContent = "No headings yet. Start a line with # to add one.";
    panel.append(p);
  }
  const base = items.length ? Math.min(...items.map((h) => h.level)) : 1;   // indent from the shallowest level used
  items.forEach((h, i) => {
    const b = document.createElement("button");
    b.className = "outline-item" + (i === at ? " current" : "");
    b.style.paddingLeft = `${14 + (h.level - base) * 14}px`;
    b.textContent = h.text || "(empty heading)";
    b.title = h.text;
    b.dataset.level = h.level;
    if (i === at) b.setAttribute("aria-current", "location");
    b.onclick = () => { goToHeading(i, items); };
    panel.append(b);
  });
  const foot = document.createElement("div");
  foot.className = "outline-foot";
  foot.textContent = formatStats(stats(editor.getText()));
  panel.append(foot);
  panel.hidden = false;
  $("btn-outline").setAttribute("aria-expanded", "true");
  $("btn-outline").classList.add("on");
  (panel.querySelector(".current") || panel.querySelector(".outline-item"))?.focus({ preventScroll: false });
  panel.querySelector(".current")?.scrollIntoView({ block: "center" });
}

function closeOutline(restoreFocus = false) {
  const panel = $("outline");
  if (panel.hidden) return;
  panel.hidden = true;
  $("btn-outline").setAttribute("aria-expanded", "false");
  $("btn-outline").classList.remove("on");
  if (restoreFocus) $("btn-outline").focus({ preventScroll: true });
}

function toggleOutline() { if ($("outline").hidden) openOutline(); else closeOutline(true); }

function goToHeading(i, items) {
  closeOutline();
  if (mode() === "edit") editor.goToLine(items[i].line);
  else $("reader").contentWindow.scrollToHeading(i);
}

/** Arrow keys, Home and End move through the list; Escape closes it. */
function outlineKey(e) {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeOutline(true); return; }
  const list = [...$("outline").querySelectorAll(".outline-item")];
  const i = list.indexOf(document.activeElement);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
  if (to === undefined || !list.length) return;
  e.preventDefault();
  list[(to + list.length) % list.length].focus();
}

// ---- Swipes (phone): right opens Recent files, left opens the Outline; the opposite swipe closes the open one -----
/** Whether the touch began inside something that scrolls sideways (a wide table, code, the tab strip), where a swipe means scroll. */
function scrollsSideways(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

function onSwipe(direction) {
  if (!$("dialog-backdrop").hidden || !$("menu").hidden) return;
  if (direction === "right") {
    if (!$("outline").hidden) closeOutline();
    else if ($("files").hidden) openFiles();
  } else if (!$("files").hidden) closeFiles();
  else if (cur() && $("outline").hidden) openOutline();
}

function attachSwipe(doc) {
  let start = null;
  doc.addEventListener("touchstart", (e) => {
    start = e.touches.length === 1 && !scrollsSideways(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  doc.addEventListener("touchcancel", () => { start = null; }, { passive: true });
  doc.addEventListener("touchend", (e) => {
    if (!start || e.changedTouches.length !== 1) { start = null; return; }
    const end = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY, t: Date.now() };
    const direction = swipeDirection(start, end);
    start = null;
    if (direction) onSwipe(direction);
  }, { passive: true });
}

function onReaderLoad() {
  if (readerReady) return;
  readerReady = true;
  // Shortcuts keep working after clicking into the reader (its keys go to the iframe document).
  $("reader").contentDocument.addEventListener("keydown", onKey);
  $("reader").contentDocument.addEventListener("contextmenu", (e) => onContextMenu(e, true));
  if (platform.mobile) attachSwipe($("reader").contentDocument);
  // Taps inside the reader land in the iframe document, so close the menu from there too.
  $("reader").contentDocument.addEventListener("pointerdown", () => { $("menu").hidden = true; closeOutline(); closeFiles(); });
  applyLook();
  if (cur()) render(cur().scroll);
}

// Never fail silently: surface unexpected errors to the user.
window.addEventListener("error", (e) => { if (/ResizeObserver loop/.test(e.message || "")) return; logError("Unhandled error", e.error || e.message, `${e.filename || ""}:${e.lineno || 0}`); toast(`Error: ${e.message}`); });
window.addEventListener("unhandledrejection", (e) => { logError("Unhandled promise rejection", e.reason); toast(`Error: ${e.reason?.message || e.reason}`); });

async function init() {
  if (isFreshInstall(window.localStorage)) store.set("theme", firstRunTheme(systemDark.matches));   // a new install starts light or dark with the system
  if (platform.update && platform.isSandboxed && await platform.isSandboxed()) platform.update = null;   // Flatpak: updates come from Flatpak
  const style = document.createElement("style"); style.id = "fontfaces"; document.head.append(style);
  themes = await (await fetch("/themes.json")).json();
  const renamed = { "tokyo-night-day": "tokyo-night-light" };   // keys from earlier versions
  loadUserThemes();
  const saved = store.get("theme", DEFAULT_THEME);
  if (renamed[saved]) store.set("theme", renamed[saved]);
  theme = themes[renamed[saved] || saved] || themes[DEFAULT_THEME];
  useActiveTheme();
  systemDark.addEventListener?.("change", () => { if (store.get("autoTheme", false)) { useActiveTheme(); applyLook(); } });
  platform.ready();
  buildFormatBar();
  wire();
  applyLook();
  renderRecents();
  updateChrome();
  setupWindowControls();
  await openLaunch();
  platform.onLaunch(openLaunch);
  // A fresh install (no files opened yet, nothing launched) starts with the welcome tour, once.
  if (!tabs.count && recents().length === 0 && !store.get("welcomed", false)) await openWelcome();
  store.set("welcomed", true);
  shownVersion = await platform.version();
  if (shownVersion) { appTitle = `ArkMD ${shownVersion}`; updateChrome(); }
  offerRecovery();
  if (isMac) {                       // tooltips are written with Ctrl; show Cmd, including tooltips set later
    const fix = (n) => { const t = n.getAttribute?.("title"); if (t?.includes("Ctrl")) n.setAttribute("title", keyLabel(t)); };
    document.querySelectorAll("[title]").forEach(fix);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "attributes") fix(m.target);
        else m.addedNodes.forEach((n) => { if (n.nodeType === 1) { fix(n); n.querySelectorAll?.("[title]").forEach(fix); } });
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
  }
  // An update found earlier is shown again at once, without a network request; it is dropped once the app is that version.
  if (platform.update) {
    pendingUpdate = restorePending(store.get("pendingUpdate", null), await platform.version());
    if (!pendingUpdate) store.set("pendingUpdate", null);
    updateBadge();
  }
  // The automatic check is off unless the user turned it on; it runs once a day, a few seconds after start, and again
  // when the app is brought back to the front after a day (a phone app is rarely restarted).
  const autoCheck = () => {
    if (platform.update && shouldAutoCheck(store.get("autoUpdate", false), store.get("updateChecked", 0), Date.now())) checkForUpdates(true);
  };
  setTimeout(autoCheck, 4000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") autoCheck(); });
}

/** Minimize / maximize / close for windows without a native frame, plus edge handles to resize them. */
async function setupWindowControls() {
  const w = platform.window;
  if (!w || (await w.isDecorated().catch(() => true))) return;
  document.body.classList.add("frameless");
  $("winctl").hidden = false;
  $("win-min").innerHTML = svg("minimize");
  $("win-close").innerHTML = svg("close");
  $("win-min").onclick = () => w.minimize();
  $("win-max").onclick = () => w.toggleMaximize();
  $("win-close").onclick = () => w.close();
  const sync = async () => {
    const max = await w.isMaximized().catch(() => false);
    document.body.classList.toggle("maximized", max);
    $("win-max").innerHTML = svg(max ? "restore" : "maximize");
    $("win-max").title = max ? "Restore" : "Maximize";
    $("win-max").setAttribute("aria-label", max ? "Restore" : "Maximize");
  };
  w.onResized(sync); sync();
  for (const dir of ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"]) {
    const h = document.createElement("div");
    h.className = "resize"; h.dataset.dir = dir; h.setAttribute("aria-hidden", "true");
    h.onpointerdown = (e) => { e.preventDefault(); w.startResize(dir); };
    document.body.append(h);
  }
}

/** Document the app was opened with (file association, Open with, Share). */
async function openLaunch() {
  const l = await platform.launchFile().catch((e) => (toast(`Could not open file: ${e.message || e}`), null));
  if (!l) return;
  const known = tabs.findByRef(l.ref);
  if (known) { activateTab(known.id); return; }
  if (l.notUtf8) { await offerConvertedCopy(l.name, { text: l.text, encoding: l.notUtf8 }); return; }
  openTab({ ref: l.ref, name: l.ref ? l.name : tabs.untitledName(), text: l.text.replace(/^\uFEFF/, ""), mode: "read" });
  if (l.ref) addRecent(l.ref, l.name, l.text);
}

init();
