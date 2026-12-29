const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const core = require("../admin/core.js");

// Drive the page handlers with deferred local responses, including responses
// that arrive after abort. No request leaves the test process.
const event = "santa-crawl";
const audienceList = [
  { id: "main", label: "Main subscribers", requiresSync: false },
  { id: event, label: "Santa Crawl", requiresSync: true },
  { id: "test", label: "Test", requiresSync: false },
];

async function dashboard({ audiences = audienceList } = {}) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) elements.set(selector, {
      value: "", dataset: {}, style: {}, listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; },
      fire(name) { return this.listeners[name]({ preventDefault() {} }); },
      setAttribute() {},
      replaceChildren(...options) { this.options = options; },
      showModal() { this.open = true; },
      close() { this.open = false; },
    });
    return elements.get(selector);
  }
  const select = element("#audience");
  function choose(value) {
    select.value = value;
    select.listeners.change?.();
  }
  const calls = [];
  const storage = new Map();
  let keys = 0;
  const host = "mock.test";
  const context = vm.createContext({
    document: { querySelector: element, createElement: () => ({}) }, AbortController,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    window: {
      location: { hostname: host, protocol: "https:" },
      crypto: { randomUUID: () => `key-${++keys}` },
      clearTimeout() {}, setTimeout() {},
      ThursdaySocialAdminCore: core,
      THURSDAY_SOCIAL_CONFIG: {
        adminAudiencesEndpoint: "/admin/audiences", adminJobsEndpoint: "/admin/jobs",
        adminBroadcastHosts: [host],
      },
      fetch: (url, options) => new Promise(resolve => calls.push({
        url, options, reply(status, body) {
          resolve({ status, ok: status < 300, json: async () => body });
        },
      })),
    },
  });
  vm.runInContext(readFileSync(require.resolve("../admin/admin.js"), "utf8"), context);
  vm.runInContext('showAdmin(null, "test-jwt")', context);
  const list = calls.shift();
  assert.equal(list.url, "/admin/audiences");
  assert.equal(list.options.method ?? "GET", "GET");
  assert.equal(list.options.headers.Authorization, "test-jwt");
  element("#message-body").value = "Meet here";
  element("#message-body").fire("input");
  if (audiences) {
    list.reply(200, { audiences });
    await settle();
  }
  return { element, choose, calls, list };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const eventRoute = `/admin/audiences/${event}`;
const syncResult = { synced: 42, syncedAt: "2026-12-05T15:00:00Z" };

async function syncUntilCount(element, calls) {
  element("#sync-event").fire("click");
  const sync = calls.at(-1);
  assert.equal(sync.url, `${eventRoute}/sync`);
  assert.equal(sync.options.method, "POST");
  assert.equal(sync.options.body, undefined);
  assert.equal(sync.options.headers.Authorization, "test-jwt");
  sync.reply(200, syncResult);
  await settle();
  const count = calls.at(-1);
  assert.equal(count.url, `${eventRoute}/active-count`);
  assert.equal(count.options.method ?? "GET", "GET");
  assert.equal(count.options.headers.Authorization, "test-jwt");
  assert.equal(element("#review-message").disabled, true);
  return count;
}

test("only a completed manual sync for the current selection can trigger an event count", async () => {
  const { calls, choose, element } = await dashboard();
  choose(event);
  element("#refresh-estimate").fire("click");
  assert.equal(calls.length, 1);
  for (const [status, body] of [[409, {}], [503, {}], [202, syncResult], [200, { synced: 42 }]]) {
    element("#sync-event").fire("click");
    const length = calls.length;
    calls.at(-1).reply(status, body);
    await settle();
    assert.equal(calls.length, length);
    assert.equal(element("#review-message").disabled, true);
  }
  element("#sync-event").fire("click");
  const stale = calls.at(-1);
  choose("main");
  choose(event);
  const length = calls.length;
  stale.reply(200, syncResult);
  await settle();
  assert.equal(calls.length, length);
  assert.equal(element("#review-message").disabled, true);
});

test("stale, unavailable, empty and unknown audiences cannot authorize a send", async () => {
  const { calls, choose, element } = await dashboard();
  choose(event);
  assert.equal(calls[0].url, "/admin/audiences/main/active-count");
  (await syncUntilCount(element, calls)).reply(404, {});
  calls[0].reply(200, { count: 100 });
  await settle();
  assert.equal(element("#active-count").textContent, "—");
  assert.equal(element("#estimated-cost").textContent, "—");
  assert.match(element("#count-status").textContent, /unavailable/);

  (await syncUntilCount(element, calls)).reply(200, { count: 0 });
  await settle();
  assert.equal(element("#active-count").textContent, "0");
  assert.equal(element("#review-message").disabled, true);
  element("#message-form").fire("submit");
  assert.ok(!element("#confirmation-dialog").open);
  choose("unsupported");
  await settle();
  assert.equal(element("#review-message").disabled, true);
  await element("#confirm-send").fire("click");
  assert.equal(calls.length, 5);
});

test("confirmation, uncertain retries and job progress belong to the selected audience", async () => {
  const { calls, choose, element } = await dashboard();
  const review = () => element("#message-form").fire("submit");
  const confirm = () => element("#confirm-send").fire("click");
  calls[0].reply(200, { count: 100 });
  await settle();
  review();
  assert.equal(element("#confirm-send").textContent, "Send to Main subscribers");
  choose(event);
  assert.equal(element("#estimated-cost").textContent, "—");
  assert.ok(!element("#confirmation-dialog").open);
  await confirm();
  assert.equal(calls.length, 1);
  (await syncUntilCount(element, calls)).reply(200, { count: 25 });
  await settle();
  const message = "a".repeat(152) + "^" + "b".repeat(152);
  element("#message-body").value = message;
  element("#message-body").fire("input");
  assert.equal(element("#review-message").disabled, false);
  assert.equal(element("#segment-label").textContent, "Segment 3");
  assert.equal(element("#segment-usage").textContent, "1 / 153 septets");
  assert.equal(element("#cost-segments").textContent, "3");
  assert.equal(element("#cost-total-segments").textContent, "75");
  assert.equal(element("#estimated-cost").textContent, "$0.90");
  review();
  assert.equal(element("#confirm-send").textContent, "Send to Santa Crawl");
  assert.equal(element("#confirmation-recipients").textContent, "25");
  assert.equal(element("#confirmation-message").textContent, message);
  assert.equal(element("#confirmation-segments").textContent, "3");
  assert.equal(element("#confirmation-total-segments").textContent, "75");
  assert.equal(element("#confirmation-cost").textContent, "$0.90");
  const first = confirm();
  const eventSend = calls.at(-1);
  assert.equal(eventSend.url, `${eventRoute}/sendMessages`);
  assert.equal(eventSend.options.method, "POST");
  assert.equal(eventSend.options.headers.Authorization, "test-jwt");
  assert.deepEqual(JSON.parse(eventSend.options.body), { message, idempotencyKey: "key-1" });
  eventSend.reply(503, {});
  await first;
  assert.equal(element("#review-message").disabled, true);
  assert.equal(element("#active-count").textContent, "—");

  choose("main");
  calls.at(-1).reply(200, { count: 100 });
  await settle();
  review();
  const main = confirm();
  assert.equal(calls.at(-1).url, "/admin/audiences/main/sendMessages");
  assert.equal(JSON.parse(calls.at(-1).options.body).idempotencyKey, "key-2");
  calls.at(-1).reply(202, { jobId: "main-job", status: "queued" });
  await main;
  const mainPoll = calls.at(-1);
  assert.equal(mainPoll.url, "/admin/jobs/main-job");
  choose(event);
  (await syncUntilCount(element, calls)).reply(200, { count: 25 });
  mainPoll.reply(200, { jobId: "main-job", status: "sending" });
  await settle();
  assert.equal(element("#job-panel").hidden, true);
  review();
  const retry = confirm();
  assert.equal(calls.at(-1).options.body, eventSend.options.body);
  calls.at(-1).reply(202, { jobId: "event-job", status: "queued" });
  await retry;
  assert.equal(calls.at(-1).url, "/admin/jobs/event-job");
  assert.equal(calls.at(-1).options.method ?? "GET", "GET");
  assert.equal(calls.at(-1).options.headers.Authorization, "test-jwt");
  calls.at(-1).reply(200, { jobId: "event-job", status: "completed" });
  await settle();
  assert.equal(element("#review-message").disabled, true);
  assert.equal(element("#sync-event").disabled, false);
  choose("main");
  assert.equal(calls.at(-1).url, "/admin/jobs/main-job");
});

test("the Test audience counts, confirms and sends without a sync step", async () => {
  const { calls, choose, element } = await dashboard();
  calls[0].reply(200, { count: 100 });
  await settle();
  choose("test");
  assert.equal(element("#sync-event").hidden, true);
  assert.equal(element("#refresh-estimate").hidden, false);
  const count = calls.at(-1);
  assert.equal(count.url, "/admin/audiences/test/active-count");
  assert.equal(count.options.method ?? "GET", "GET");
  assert.equal(count.options.headers.Authorization, "test-jwt");
  element("#sync-event").fire("click");
  assert.equal(calls.length, 2);
  count.reply(200, { count: 2 });
  await settle();
  assert.equal(element("#active-count").textContent, "2");
  element("#message-form").fire("submit");
  assert.ok(element("#confirmation-dialog").open);
  assert.equal(element("#confirm-send").textContent, "Send to Test");
  assert.equal(element("#confirmation-audience").textContent, "Test");
  assert.equal(element("#confirmation-recipients").textContent, "2");

  choose("main");
  assert.ok(!element("#confirmation-dialog").open);
  assert.equal(element("#active-count").textContent, "—");
  calls.at(-1).reply(200, { count: 100 });
  choose("test");
  calls.at(-1).reply(200, { count: 2 });
  await settle();
  element("#message-form").fire("submit");
  const send = element("#confirm-send").fire("click");
  const testSend = calls.at(-1);
  assert.equal(testSend.url, "/admin/audiences/test/sendMessages");
  assert.equal(testSend.options.method, "POST");
  assert.equal(testSend.options.headers.Authorization, "test-jwt");
  assert.deepEqual(JSON.parse(testSend.options.body), { message: "Meet here", idempotencyKey: "key-1" });
  testSend.reply(202, { jobId: "test-job", status: "queued" });
  await send;
  assert.equal(calls.at(-1).url, "/admin/jobs/test-job");
});

test("the dropdown comes from the audience list and failures keep sending disabled", async () => {
  const synced = [{ id: "test", label: "Staff", requiresSync: true }, ...audienceList.slice(0, 1)];
  let { calls, choose, element } = await dashboard({ audiences: synced });
  assert.deepEqual(element("#audience").options.map(o => [o.value, o.textContent]),
    [["test", "Staff"], ["main", "Main subscribers"]]);
  assert.equal(element("#audience").disabled, false);
  assert.equal(element("#audience").value, "main");
  assert.equal(calls[0].url, "/admin/audiences/main/active-count");
  choose("test");
  assert.equal(element("#sync-event").hidden, false);
  assert.equal(element("#sync-event").textContent, "Sync Staff guest list");
  assert.equal(calls.length, 1);
  element("#sync-event").fire("click");
  assert.equal(calls.at(-1).url, "/admin/audiences/test/sync");

  for (const [status, body] of [[503, {}], [200, { audiences: [] }],
    [200, { audiences: [{ id: "main", label: "Main" }] }]]) {
    const failed = await dashboard({ audiences: null });
    failed.list.reply(status, body);
    await settle();
    assert.equal(failed.element("#audience").disabled, true);
    assert.equal(failed.element("#review-message").disabled, true);
    assert.equal(failed.element("#sync-event").hidden, true);
    assert.equal(failed.calls.length, 0);
    ({ calls, element } = failed);
  }
  assert.match(element("#count-status").textContent, /could not be loaded/);
  element("#refresh-estimate").fire("click");
  assert.equal(calls.at(-1).url, "/admin/audiences");
  calls.at(-1).reply(200, { audiences: audienceList });
  await settle();
  assert.equal(element("#audience").disabled, false);
  assert.equal(calls.at(-1).url, "/admin/audiences/main/active-count");
});

test("a misconfigured audience is dropped without blocking the others", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { calls, choose, element } = await dashboard({ audiences: [
    null,
    { id: "no-sync-flag", label: "Missing sync flag" },
    { id: "twice", label: "Twice", requiresSync: true },
    { id: "twice", label: "Twice", requiresSync: false },
    ...audienceList,
  ] });
  assert.deepEqual(element("#audience").options.map(o => o.value), ["main", event, "test"]);
  assert.equal(element("#audience").value, "main");
  assert.equal(element("#audience").disabled, false);
  choose(event);
  assert.equal(element("#sync-event").hidden, false);
  assert.equal(element("#review-message").disabled, true);
  assert.equal(calls.length, 1);
});

// GitHub Pages lets browsers cache scripts for 10 minutes. A reload can pair new
// HTML with an old script, so each script URL must change with its contents.
test("admin script URLs carry the current content hash", () => {
  const page = path.join(__dirname, "../admin/index.html");
  const sources = [...readFileSync(page, "utf8").matchAll(/<script\s[^>]*?src="(\.[^"]+)"/g)]
    .map(match => match[1]);
  assert.deepEqual(sources.map(source => source.split("?")[0]),
    ["../config.js", "./core.js", "./admin.js"]);
  for (const source of sources) {
    const [file, query] = source.split("?");
    const hash = createHash("sha256")
      .update(readFileSync(path.join(path.dirname(page), file))).digest("hex").slice(0, 10);
    assert.equal(query, `v=${hash}`, `Set ${file}?v=${hash} in admin/index.html`);
  }
});
