import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { readUpdates } from "./updates-feed.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { JSDOM } = require("jsdom");
const read = (file) => readFile(new URL(file, import.meta.url), "utf8");
const markup = await read("./dist/whats-new/index.html");
const dom = new JSDOM(markup, { url: "https://sales.zodo.ca/whats-new", runScripts: "outside-only", pretendToBeVisual: true });
const { window } = dom;
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const calls = [];
let successful = true;
window.fetch = async (url, options) => {
  calls.push({ url, payload: JSON.parse(options.body) });
  return { ok: successful };
};
window.eval(await read("./site-runtime.js"));
const document = window.document;
assert.equal(document.querySelector(".wn-btn-secondary").getAttribute("href"), "/zodo-site/assets/updates.xml");
const form = document.querySelector(".wn-subscription-form");
const email = form.querySelector('[name="email"]');
const consent = form.querySelector('[name="consent"]');
const submit = form.querySelector('button[type="submit"]');
const send = () => form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
const settle = () => new Promise((resolve) => setImmediate(resolve));

for (const link of document.querySelectorAll("[data-updates-subscribe]")) {
  link.click();
  assert.equal(document.activeElement, email, "Both subscribe actions must focus the email form");
}
email.value = "invalid";
consent.checked = true;
send();
assert.equal(calls.length, 0, "Invalid email must not be transmitted");
email.value = "qa@example.invalid";
consent.checked = false;
send();
assert.equal(calls.length, 0, "No subscription request without explicit consent");
consent.checked = true;
send();
assert.equal(submit.disabled, true);
send();
assert.equal(calls.length, 1, "A pending request must not be duplicated");
await settle();
assert.equal(calls[0].url, "https://api.zodo.ca/api/v1/public/contact");
assert.equal(calls[0].payload.email, "qa@example.invalid");
assert.equal(calls[0].payload.consent, true);
assert.match(calls[0].payload.message, /withdraw consent/);
assert.match(form.textContent, /team will confirm/);
assert.equal(email.value, "");
assert.equal(submit.disabled, false);
successful = false;
email.value = "qa@example.invalid";
consent.checked = true;
send();
await settle();
assert.match(form.textContent, /could not send/);
assert.equal(email.value, "qa@example.invalid", "Failed request must preserve email for retry");
assert.equal(submit.disabled, false);

const feed = new JSDOM(await read("./dist/assets/updates.xml"), { contentType: "text/xml" });
assert.equal(feed.window.document.querySelector("parsererror"), null);
const published = readUpdates(await read("./reference/pages/whats-new.html"));
const items = [...feed.window.document.querySelectorAll("item")];
assert.equal(items.length, published.length);
assert.equal(items.length, 7);
for (const [index, item] of items.entries()) {
  assert.equal(item.querySelector("title").textContent, published[index].title);
  assert.ok(document.getElementById(published[index].id), "Every RSS release must have a matching page anchor");
}

const contact = new JSDOM(await read("./dist/contact/index.html")).window.document;
assert.equal(contact.querySelector(".cp-view-all").getAttribute("href"), "/pricing#faq");
assert.match(contact.querySelector(".cp-map-card-link").href, /Surrey/);
assert.doesNotMatch(contact.body.textContent, /100 University|647\) 123|hello@yoursoftdigital\.com/);
const pricing = new JSDOM(await read("./dist/pricing/index.html")).window.document;
assert.ok(pricing.getElementById("faq"));
assert.deepEqual([...pricing.querySelectorAll(".pricing-footer-link")].map((link) => link.getAttribute("href")), ["/signup", "/signup", "/signup", "/contact?intent=sales"]);

dom.window.close();
feed.window.close();
console.log("PASS: subscription focus, validation, consent, duplicate prevention, success and retry (mocked; no messages sent).");
console.log("PASS: RSS XML contains all 7 published releases with working anchors; contact and pricing destinations are valid.");
