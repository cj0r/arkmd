import test from "node:test";
import assert from "node:assert/strict";
import { searchFolders, snippetAround, queryWords, LIMITS } from "./foldersearch.js";

// a small folder tree: /notes/{alpha.md, sub/{beta.md, deep/gamma.md}, image.png, .hidden is never listed}
const tree = {
  "": [{ name: "sub", is_dir: true }, { name: "alpha.md", is_dir: false }, { name: "image.png", is_dir: false }],
  "sub": [{ name: "deep", is_dir: true }, { name: "beta.md", is_dir: false }],
  "sub/deep": [{ name: "gamma.md", is_dir: false }],
};
const texts = { "/notes/alpha.md": "# Alpha\nTomatoes in the south bed.", "/notes/sub/beta.md": "Shopping list: compost and cedar boards", "/notes/sub/deep/gamma.md": "Nothing about plants." };
const folder = { path: "/notes", name: "notes" };
const list = async (f, rel) => ({ entries: tree[rel] ?? [], truncated: false });
const read = async (p) => { if (!(p in texts)) throw new Error("not text"); return texts[p]; };
const run = async (query, extra = {}) => {
  const hits = [];
  const state = await searchFolders({ folders: [folder], query, list, read, onHit: (h) => hits.push(h), ...extra });
  return { hits, state };
};

test("a name or folder match is found without reading the file", async () => {
  let reads = 0;
  const { hits } = await run("beta", { read: async (p) => { reads++; return texts[p]; } });
  assert.deepEqual(hits.map((h) => [h.name, h.kind, h.rel]), [["beta.md", "name", "sub"]]);
  assert.equal(reads, 2, "the other two files were read, the matching one was not");
});

test("text deep in the folders is found, with the folder path and a snippet", async () => {
  const { hits } = await run("cedar boards");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].name, "beta.md"); assert.equal(hits[0].kind, "text"); assert.equal(hits[0].rel, "sub");
  assert.equal(hits[0].path, "/notes/sub/beta.md");
  assert.match(hits[0].snippet, /cedar boards/);
});

test("every word must appear; the folder path counts as text of the file", async () => {
  assert.equal((await run("tomatoes bed")).hits.length, 1);
  assert.equal((await run("tomatoes cedar")).hits.length, 0);
  assert.equal((await run("deep gamma")).hits.length, 1);      // "deep" is in the folder path, "gamma" in the name
});

test("files that are not Markdown are never read, and unreadable files are skipped", async () => {
  const seen = [];
  await run("zzz", { read: async (p) => { seen.push(p); throw new Error("not text"); } });
  assert.deepEqual(seen.sort(), ["/notes/alpha.md", "/notes/sub/beta.md", "/notes/sub/deep/gamma.md"]);
});

test("a folder that cannot be listed is skipped", async () => {
  const { hits, state } = await run("alpha", { list: async (f, rel) => { if (rel === "sub") throw new Error("gone"); return list(f, rel); } });
  assert.equal(hits.length, 1); assert.equal(state.truncated, false);
});

test("an Android entry carries its own address, which is what is read and returned", async () => {
  const hits = [];
  await searchFolders({
    folders: [folder], query: "doc", list: async () => ({ entries: [{ name: "a.md", is_dir: false, ref: "content://x/document/1" }] }),
    read: async (loc) => { assert.equal(loc, "content://x/document/1"); return "a doc"; }, onHit: (h) => hits.push(h),
  });
  assert.equal(hits[0].ref, "content://x/document/1");
});

test("a newer search stops the old one", async () => {
  let stale = false, reads = 0;
  await searchFolders({ folders: [folder], query: "zzzz", list, read: async (p) => { reads++; stale = true; return texts[p]; }, onHit() {}, stale: () => stale });
  assert.equal(reads, 1);
});

test("the limits stop a search and say so", async () => {
  const big = { "": Array.from({ length: 50 }, (_, i) => ({ name: `n${i}.md`, is_dir: false })) };
  const state = await searchFolders({ folders: [folder], query: "zz", list: async (f, rel) => ({ entries: big[rel] ?? [] }), read: async () => "x", onHit() {}, limits: { ...LIMITS, maxFiles: 10 } });
  assert.equal(state.searched, 10); assert.equal(state.truncated, true);
  const deep = await searchFolders({ folders: [folder], query: "zz", list: async (f, rel) => ({ entries: [{ name: "d", is_dir: true }] }), read: async () => "", onHit() {}, limits: { ...LIMITS, maxDepth: 2 } });
  assert.equal(deep.truncated, true);
});

test("snippetAround shows context around the first match on one line", () => {
  const text = "x".repeat(200) + "\nthe needle is here\n" + "y".repeat(200);
  const s = snippetAround(text, queryWords("needle"), 60);
  assert.match(s, /needle/); assert.ok(!s.includes("\n")); assert.ok(s.startsWith("…") && s.endsWith("…"));
  assert.equal(snippetAround("nothing", ["zzz"]), "");
});
