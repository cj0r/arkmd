import test from "node:test";
import assert from "node:assert/strict";
import { isFreshInstall, firstRunTheme, DARK_DEFAULT, LIGHT_DEFAULT } from "./firstrun.js";

const storage = (keys) => ({ length: keys.length, key: (i) => keys[i] });

test("a new install follows the system: dark gets the dark default, light gets the light default", () => {
  assert.equal(firstRunTheme(true), DARK_DEFAULT);
  assert.equal(firstRunTheme(false), LIGHT_DEFAULT);
});

test("an install is fresh only when none of ArkMD's keys is stored", () => {
  assert.equal(isFreshInstall(storage([])), true);
  assert.equal(isFreshInstall(storage(["something.else"])), true);
  assert.equal(isFreshInstall(storage(["ark.recent"])), false);
  assert.equal(isFreshInstall(storage(["x", "ark.theme"])), false);
});

test("unavailable storage is not treated as a fresh install", () => {
  assert.equal(isFreshInstall({ get length() { throw new Error("blocked"); }, key: () => null }), false);
  assert.equal(isFreshInstall(null), false);
});
