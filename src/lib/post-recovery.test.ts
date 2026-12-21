import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_RETRY_MS, shouldReloadPost } from "./post-recovery";

test("Post retries every twenty seconds", () => {
  assert.equal(POST_RETRY_MS, 20_000);
});
test("Post does not reload before two minutes", () => {
  assert.equal(shouldReloadPost(119_999, true, false), false);
});
test("Post reloads after two minutes with a connection", () => {
  assert.equal(shouldReloadPost(120_000, true, false), true);
});
test("Post waits for the connection to return", () => {
  assert.equal(shouldReloadPost(180_000, false, false), false);
});
test("Post never enters a reload loop during the same outage", () => {
  assert.equal(shouldReloadPost(180_000, true, true), false);
});