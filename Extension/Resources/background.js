const dnr = browser.declarativeNetRequest;
const RECHECK_MINUTES = 2;
const FRESH_MS = 5000;
const CHEAP_RULE = 1;
const CHEAP_PRIORITY = 100;
const TAP_PRIORITY = 3;
const FONT_PRIORITY = 4;
const ALL_PRIORITY = 10;
const WHATS = ['small', 'fonts', 'all'];

let network = { expensive: true, cellular: false, constrained: false, known: false, at: 0 };
let syncing = null;

const setBlocking = (on) => dnr.updateSessionRules(on
  ? { removeRuleIds: [CHEAP_RULE] }
  : { removeRuleIds: [CHEAP_RULE], addRules: [{
      id: CHEAP_RULE, priority: CHEAP_PRIORITY, action: { type: 'allow' },
      condition: { resourceTypes: ['image', 'font', 'media', 'xmlhttprequest', 'other'] } }] });

function sync() {
  syncing ??= (async () => {
    try {
      const r = await Promise.race([
        browser.runtime.sendNativeMessage('app', {}),
        new Promise((_, no) => setTimeout(() => no(new Error('native timeout')), 3000)),
      ]);
      network = { ...r, expensive: !!(r.expensive || r.constrained), known: true, at: Date.now(), checked: Date.now() };
    } catch {
      const recent = network.known && Date.now() - network.checked < RECHECK_MINUTES * 60000;
      network = recent ? { ...network, at: Date.now() } : { ...network, expensive: true, known: false, at: Date.now() };
    }
    await setBlocking(network.expensive);
    browser.alarms.create('recheck', { delayInMinutes: RECHECK_MINUTES });
    return network;
  })().finally(() => { syncing = null; });
  return syncing;
}

const currentNetwork = () =>
  syncing ?? (Date.now() - network.at < FRESH_MS ? Promise.resolve(network) : sync());

let lastId = CHEAP_RULE;
const seeded = Promise.all([dnr.getSessionRules(), dnr.getDynamicRules()]).then(([session, dynamic]) => {
  lastId = Math.max(CHEAP_RULE, ...[...session, ...dynamic].map((r) => r.id));
});
const newId = () => seeded.then(() => ++lastId);

async function allowOnce(url) {
  let real;
  try { real = new URL(url); } catch { return null; }
  real.hash = '';
  if (!/^https?:$/.test(real.protocol) || /[|^*]/.test(real.href)) return null;
  const id = await newId();
  await dnr.updateSessionRules({ addRules: [{ id, priority: TAP_PRIORITY, action: { type: 'allow' },
    condition: { urlFilter: `|${real.href}|`, resourceTypes: ['image'] } }] });
  return { url: real.href, id };
}

async function dropTapRules() {
  const removeRuleIds = (await dnr.getSessionRules())
    .filter((r) => r.priority === TAP_PRIORITY).map((r) => r.id);
  if (removeRuleIds.length) await dnr.updateSessionRules({ removeRuleIds });
}

const keyOf = (domain, what) => `${domain} ${what}`;

async function getSettings() {
  const { settings = {} } = await browser.storage.local.get('settings');
  return settings;
}

function ruleFor(id, domain, what) {
  if (what === 'fonts') return { id, priority: FONT_PRIORITY, action: { type: 'allow' },
    condition: { domains: [domain], resourceTypes: ['font'] } };
  if (what === 'all') return { id, priority: ALL_PRIORITY, action: { type: 'allowAllRequests' },
    condition: { requestDomains: [domain], resourceTypes: ['main_frame', 'sub_frame'] } };
  return null;
}

async function setSite(domain, what, minutes) {
  if (!domain || !WHATS.includes(what)) return null;
  await clearSite(domain, what);
  const entry = { domain, what, until: minutes ? Date.now() + minutes * 60 * 1000 : null };
  const id = await newId();
  const rule = ruleFor(id, domain, what);
  if (rule) {
    entry.id = id;
    await dnr.updateDynamicRules({ addRules: [rule] });
  }
  const settings = await getSettings();
  settings[keyOf(domain, what)] = entry;
  await browser.storage.local.set({ settings });
  if (entry.until) browser.alarms.create(`site:${keyOf(domain, what)}`, { when: entry.until });
  return entry;
}

async function clearSite(domain, what) {
  const settings = await getSettings();
  const gone = Object.entries(settings)
    .filter(([, e]) => e.domain === domain && (!what || e.what === what));
  if (!gone.length) return;
  const removeRuleIds = gone.map(([, e]) => e.id).filter(Boolean);
  if (removeRuleIds.length) await dnr.updateDynamicRules({ removeRuleIds });
  for (const [key] of gone) {
    delete settings[key];
    browser.alarms.clear(`site:${key}`);
  }
  await browser.storage.local.set({ settings });
}

async function expireSites() {
  const now = Date.now();
  for (const e of Object.values(await getSettings())) {
    if (e.until && e.until <= now) await clearSite(e.domain, e.what);
  }
}

browser.webNavigation.onBeforeNavigate.addListener(({ frameId }) => {
  if (frameId !== 0) return;
  sync();
  dropTapRules();
  expireSites();
});
browser.tabs.onActivated.addListener(() => sync());
browser.runtime.onStartup.addListener(() => {
  sync();
  expireSites();
});
browser.runtime.onInstalled.addListener(() => sync());

browser.alarms.onAlarm.addListener(({ name }) => {
  if (name === 'recheck') sync();
  else if (name.startsWith('site:')) expireSites();
});

browser.runtime.onMessage.addListener((msg) => {
  switch (msg?.type) {
    case 'network': return currentNetwork();
    case 'load-image': return allowOnce(msg.url);
    case 'image-done': return dnr.updateSessionRules({ removeRuleIds: [msg.id] }).then(() => ({}));
    case 'status': return (async () => {
      await expireSites();
      const [net, settings] = await Promise.all([currentNetwork(), getSettings()]);
      return { network: net, settings: Object.values(settings) };
    })();
    case 'set-site': return setSite(msg.domain, msg.what, msg.minutes);
    case 'clear-site': return clearSite(msg.domain, msg.what).then(() => ({}));
  }
});
