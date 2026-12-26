// A damaged cookie (Dec 26, 2026): a cookie value with a stray "%" used to make every page answer "Something went
// wrong" for that browser. Now it's ignored and the site carries on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text } from "./helpers.mjs";
import { cookies } from "../src/auth.js";

test("a cookie that isn't properly encoded is read as it is, and the others still work", () => {
  const got = cookies(new Request("https://glrhub.app/", { headers: { cookie: "junk=%E0%A4%A; glr_mode=dark; half=100%; ok=a%20b" } }));
  assert.deepEqual(got, { junk: "%E0%A4%A", glr_mode: "dark", half: "100%", ok: "a b" });
});

test("pages open with a damaged cookie, signed out and signed in", async () => {
  const s = makeSite();
  s.cookie = "junk=%E0%A4%A";
  let r = await s.page("/");
  assert.equal(r.status, 200);
  assert.doesNotMatch(text(r.html), /Something went wrong/);
  await s.signIn();
  s.cookie += "; junk=%E0%A4%A";
  r = await s.page("/");
  assert.equal(r.status, 200);
  assert.match(text(r.html), /Test Admin/);                                           // still signed in
  assert.doesNotMatch(text(r.html), /Something went wrong/);
});
