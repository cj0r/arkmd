// Search inside the folders added to the recent files pane. Nothing is indexed or kept: a search lists the added folders level by
// level and reads the Markdown files it finds, on request, and drops what it read. It checks every word of the query against the
// file's name, its folder path and its text, and stops at the limits below so a very large folder cannot hang the app.
import * as FL from "./folders.js";

export const LIMITS = {
  maxFolders: 600,          // directories listed per search
  maxFiles: 1500,           // Markdown files looked at per search
  maxDepth: 8,              // levels below an added folder
  maxReadChars: 40_000_000, // text read per search (about 40 MB)
  maxHits: 60,              // results kept
  snippet: 110,             // characters of context around the first match
};

export const queryWords = (q) => String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);

/** A short piece of `text` around the first query word that occurs in it, on one line. "" when no word occurs. */
export function snippetAround(text, words, width = LIMITS.snippet) {
  const lower = text.toLowerCase();
  let at = -1;
  for (const w of words) { const i = lower.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return "";
  const from = Math.max(0, at - Math.floor(width / 3));
  const to = Math.min(text.length, from + width);
  const piece = text.slice(from, to).replace(/\s+/g, " ").trim();
  return (from > 0 ? "…" : "") + piece + (to < text.length ? "…" : "");
}

/**
 * Search the folders. `list(folder, rel)` gives { entries: [{ name, is_dir, ref? }], truncated } like the pane's listing; `read(location)`
 * gives a file's text or throws (a file that is not text is skipped); `stale()` turns true when a newer search has started.
 * `onHit(hit)` is called for each result as it is found: { name, rel, path, ref, kind: "name" | "text", snippet }.
 * Resolves { searched, truncated } (truncated: a limit was reached, so there may be more).
 */
export async function searchFolders({ folders, query, list, read, onHit, onProgress = () => {}, stale = () => false, limits = LIMITS }) {
  const words = queryWords(query);
  const state = { searched: 0, truncated: false };
  if (!words.length) return state;
  let listed = 0, hits = 0, chars = 0;
  for (const folder of folders) {
    const queue = [{ rel: "", depth: 0 }];
    while (queue.length) {
      if (stale()) return state;
      if (listed >= limits.maxFolders) { state.truncated = true; return state; }
      const { rel, depth } = queue.shift();
      let listing;
      try { listing = await list(folder, rel); } catch { continue; }   // a folder that cannot be read is skipped
      listed++;
      if (listing?.truncated) state.truncated = true;
      for (const entry of FL.sortEntries(listing?.entries ?? [])) {
        if (stale()) return state;
        if (entry.is_dir) {
          const childRel = FL.joinRel(rel, entry.name);
          if (childRel !== null && depth + 1 <= limits.maxDepth) queue.push({ rel: childRel, depth: depth + 1 });
          else if (childRel !== null) state.truncated = true;
          continue;
        }
        if (!FL.isMarkdownFile(entry.name)) continue;
        if (state.searched >= limits.maxFiles || hits >= limits.maxHits || chars >= limits.maxReadChars) { state.truncated = true; return state; }
        state.searched++;
        const path = FL.joinPath(folder.path, rel, entry.name);
        const ref = typeof entry.ref === "string" && entry.ref ? entry.ref : null;
        const location = ref || path;
        if (!location) continue;
        const where = `${entry.name}\n${rel}`.toLowerCase();
        let hit = null;
        if (words.every((w) => where.includes(w))) {
          hit = { kind: "name", snippet: "" };
        } else {
          let text;
          try { text = await read(location); } catch { text = null; }
          if (typeof text === "string") {
            chars += text.length;
            const hay = `${where}\n${text}`.toLowerCase();
            if (words.every((w) => hay.includes(w))) hit = { kind: "text", snippet: snippetAround(text, words) };
          }
        }
        if (hit) { hits++; onHit({ name: entry.name, rel, path, ref, folder: folder.name || FL.folderName(folder.path), ...hit }); }
        if (state.searched % 25 === 0) onProgress(state);
      }
    }
  }
  return state;
}
