import { test } from "node:test";
import assert from "node:assert/strict";
import { inboxPushPayload, likePushPayload, photoPushPayload, validatePhotoPushDevice } from "./photo-push";

const device = {
  endpoint: "https://fcm.googleapis.com/fcm/send/test",
  p256dh: btoa(String.fromCharCode(4) + "x".repeat(64)),
  auth: btoa("a".repeat(16)),
};
test("accepts browser push service and actual key lengths", () => {
  assert.equal(validatePhotoPushDevice(device).endpoint, device.endpoint);
  assert.throws(() => validatePhotoPushDevice({ ...device, auth: btoa("short") }));
});
test("rejects arbitrary URLs, forged provider domains and credentials", () => {
  for (const endpoint of ["https://localhost/", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://user@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x"]) {
    assert.throws(() => validatePhotoPushDevice({ ...device, endpoint }));
  }
});
test("photo notifications open the admin ticker and remain distinct per submission", () => {
  const first = photoPushPayload({ id: "one", author: "Test", place: "Amriswil", note: "" });
  const next = photoPushPayload({ id: "two", author: "Test", place: "", note: "" });
  assert.equal(first.url, "/admin-ticker");
  assert.notEqual(first.tag, next.tag);
});
const v2 = validatePhotoPushDevice;
test("iPhone: Standard-Base64 mit + und / sowie ohne Padding wird akzeptiert", () => {
  const pk = new Uint8Array(65).fill(251); pk[0] = 4;
  const auth = new Uint8Array(16).fill(255);
  const b = (a: Uint8Array) => btoa(String.fromCharCode(...a));
  const d = v2({ endpoint: "https://api.push.apple.com/3/device/abc", p256dh: b(pk), auth: b(auth).replace(/=+$/, "") });
  assert.doesNotMatch(d.p256dh, /[+/=]/);
  assert.equal(d.auth, "_____________________w");
});

test("contact and guestbook notifications open the content inbox, stay distinct and short", () => {
  const contact = inboxPushPayload("contact", { id: "a", name: "Anna", subject: "Frage", message: "x".repeat(400) });
  const guest = inboxPushPayload("guestbook", { id: "a", name: "Anna", message: "Toll!" });
  assert.equal(contact.url, "/admin?tab=inhalte");
  assert.equal(guest.url, "/admin?tab=inhalte");
  assert.notEqual(contact.tag, guest.tag);
  assert.ok(contact.body.length <= 200);
  assert.match(contact.body, /^Von Anna · Frage/);
  assert.equal(guest.body, "Von Anna · Toll!");
});

test("likes report the liked entry with its total and replace each other per entry", () => {
  const ticker = likePushPayload("ticker", { id: "a", text: "Erste  Schauer\nim Westen", count: 1 });
  const photo = likePushPayload("gallery", { id: "a", text: "", count: 8 });
  assert.equal(ticker.title, "❤️ Neuer Like im Ticker");
  assert.equal(ticker.body, "1 Like · Erste Schauer im Westen");
  assert.equal(ticker.url, "/admin-ticker");
  assert.equal(photo.body, "8 Likes");
  assert.equal(photo.url, "/admin?tab=inhalte");
  assert.notEqual(ticker.tag, photo.tag);
  const post = likePushPayload("article", { id: "a", text: "Was ist der Jetstream?", count: 3 });
  assert.equal(post.title, "❤️ Neuer Like für einen Beitrag");
  assert.equal(post.body, "3 Likes · Was ist der Jetstream?");
  assert.equal(post.url, "/admin?tab=inhalte");
  assert.equal(likePushPayload("ticker", { id: "a", text: "x", count: 2 }).tag, ticker.tag);
  assert.ok(likePushPayload("ticker", { id: "a", text: "x".repeat(400), count: 2 }).body.length <= 200);
});
