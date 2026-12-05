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
    select.selectedOptions = [{ textContent: value === "main" ? "Main subscribers" : "Santa Crawl" }];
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

test("stale, unavailable, empty and unknown audiences cannot authorize a send", async () => {
  const { calls, choose, element } = dashboard();
  choose(event);
  assert.equal(calls[0].url, "/admin/active-count");
  assert.equal(calls[1].url, `${eventRoute}/active-count`);
  assert.equal(calls[1].options.headers.Authorization, "test-jwt");
  calls[1].reply(404, {});
  calls[0].reply(200, { count: 100 });
  await settle();
  assert.equal(element("#active-count").textContent, "—");
  assert.equal(element("#estimated-cost").textContent, "—");
  assert.match(element("#count-status").textContent, /unavailable/);

  element("#refresh-estimate").fire("click");
  calls[2].reply(200, { count: 0 });
  await settle();
  assert.equal(element("#active-count").textContent, "0");
  assert.equal(element("#review-message").disabled, true);
  element("#message-form").fire("submit");
  assert.ok(!element("#confirmation-dialog").open);
  choose("unsupported");
  await settle();
  assert.equal(element("#review-message").disabled, true);
  await element("#confirm-send").fire("click");
  assert.equal(calls.length, 3);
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
  assert.equal(calls.length, 2);
  calls[1].reply(200, { count: 25 });
  await settle();
  review();
  assert.equal(element("#confirm-send").textContent, "Send to Santa Crawl");
  assert.equal(element("#confirmation-recipients").textContent, "25");
  assert.equal(element("#confirmation-cost").textContent, "$0.30");
  const first = confirm();
  const eventSend = calls.at(-1);
  assert.equal(eventSend.url, `${eventRoute}/sendMessages`);
  assert.equal(eventSend.options.method, "POST");
  assert.equal(eventSend.options.headers.Authorization, "test-jwt");
  assert.deepEqual(JSON.parse(eventSend.options.body), { message: "Meet here", idempotencyKey: "key-1" });
  eventSend.reply(503, {});
  await first;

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
  calls.at(-1).reply(200, { count: 25 });
  mainPoll.reply(200, { jobId: "main-job", status: "sending" });
  await settle();
  assert.equal(element("#job-panel").hidden, true);
  review();
  const retry = confirm();
  assert.equal(calls.at(-1).options.body, eventSend.options.body);
  calls.at(-1).reply(202, { jobId: "event-job", status: "queued" });
  await retry;
  assert.equal(calls.at(-1).url, "/admin/jobs/event-job");
  choose("main");
  assert.equal(calls.at(-1).url, "/admin/jobs/main-job");
});
