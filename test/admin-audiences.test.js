const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const core = require("../admin/core.js");

// Drive the page handlers with deferred local responses, including responses
// that arrive after abort. No request leaves the test process.
function dashboard() {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) elements.set(selector, {
      value: "", dataset: {}, style: {}, listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; },
      fire(name) { return this.listeners[name]({ preventDefault() {} }); },
      setAttribute() {},
      showModal() { this.open = true; },
      close() { this.open = false; },
    });
    return elements.get(selector);
  }
  const select = element("#audience");
  function choose(value) {
    select.value = value;
    const labels = { main: "Main subscribers", test: "Test" };
    select.selectedOptions = [{ textContent: labels[value] ?? "Santa Crawl" }];
    select.listeners.change?.();
  }
  choose("main");
  const calls = [];
  const storage = new Map();
  let keys = 0;
  const host = "mock.test";
  const context = vm.createContext({
    document: { querySelector: element }, AbortController,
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
        activeCountEndpoint: "/admin/active-count", sendMessagesEndpoint: "/admin/sendMessages",
        adminEventsEndpoint: "/admin/events", adminJobsEndpoint: "/admin/jobs", adminBroadcastHosts: [host],
        testActiveCountEndpoint: "/admin/test/active-count",
        testSendMessagesEndpoint: "/admin/test/sendMessages",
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
  element("#message-body").value = "Meet here";
  element("#message-body").fire("input");
  return { element, choose, calls };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const event = core.SANTA_CRAWL;
const eventRoute = `/admin/events/${event}`;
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
  const { calls, choose, element } = dashboard();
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
  const { calls, choose, element } = dashboard();
  choose(event);
  assert.equal(calls[0].url, "/admin/active-count");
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
  const { calls, choose, element } = dashboard();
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
  assert.equal(calls.at(-1).url, "/admin/sendMessages");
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
  const { calls, choose, element } = dashboard();
  calls[0].reply(200, { count: 100 });
  await settle();
  choose("test");
  assert.equal(element("#sync-event").hidden, true);
  assert.equal(element("#refresh-estimate").hidden, false);
  const count = calls.at(-1);
  assert.equal(count.url, "/admin/test/active-count");
  assert.equal(count.options.method ?? "GET", "GET");
  assert.equal(count.options.headers.Authorization, "test-jwt");
  element("#sync-event").fire("click");
  assert.equal(calls.length, 2);
  count.reply(200, { count: 2 });
  await settle();
  assert.equal(element("#active-count").textContent, "2");
  element("#message-form").fire("submit");
  assert.ok(element("#confirmation-dialog").open);
  assert.equal(element("#confirm-send").textContent, "Send to Test audience");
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
  assert.equal(testSend.url, "/admin/test/sendMessages");
  assert.equal(testSend.options.method, "POST");
  assert.equal(testSend.options.headers.Authorization, "test-jwt");
  assert.deepEqual(JSON.parse(testSend.options.body), { message: "Meet here", idempotencyKey: "key-1" });
  testSend.reply(202, { jobId: "test-job", status: "queued" });
  await send;
  assert.equal(calls.at(-1).url, "/admin/jobs/test-job");
});
