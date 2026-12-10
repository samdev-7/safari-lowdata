const $ = (id) => document.getElementById(id);
const send = (msg) => browser.runtime.sendMessage(msg);

const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
let domain = null;
try {
  const url = new URL(tab.url);
  if (/^https?:$/.test(url.protocol)) domain = url.hostname.replace(/^www\./, '');
} catch {}

const NAMES = { small: 'Small images', fonts: 'Web fonts', all: 'Everything' };
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const when = (e) => (e.until ? `until ${time(e.until)}` : 'always');
const covers = (e, host) => host === e.domain || host.endsWith('.' + e.domain);

let current = [];

async function render() {
  let status;
  try {
    status = await Promise.race([
      send({ type: 'status' }),
      new Promise((_, no) => setTimeout(() => no(new Error('no answer after 5 s')), 5000)),
    ]);
    if (!status?.network) throw new Error('empty answer');
  } catch (err) {
    $('state').textContent = 'Not running';
    $('network').textContent = `Low Data's background script isn't answering (${err.message}). Quit and reopen Safari.`;
    return;
  }
  const { network, settings } = status;
  $('network').textContent = !network.known
    ? "Couldn't check the network, so images, video and web fonts are blocked."
    : network.expensive
      ? `On ${network.cellular ? 'cellular' : 'an expensive network'}: images, video and web fonts are blocked.`
      : 'On Wi-Fi: nothing is blocked.';

  const here = domain ? settings.filter((e) => covers(e, domain)) : [];
  const blocking = !network.known || network.expensive;
  const state = !blocking || here.some((e) => e.what === 'all') ? 'inactive'
    : here.length ? 'partial' : 'active';
  $('dot').className = `dot ${state}`;
  $('state').textContent = { active: 'Active', partial: 'Partially active', inactive: 'Inactive' }[state];

  if (domain) {
    current = settings.filter((e) => e.domain === domain);
    $('site').hidden = false;
    $('site-status').textContent = here.length
      ? `Loading on ${domain}: ` + here.map((e) => `${NAMES[e.what].toLowerCase()} ${when(e)}`
          + (e.domain === domain ? '' : ` (from ${e.domain})`)).join(', ') + '.'
      : `${domain}: blocked normally.`;
    for (const b of document.querySelectorAll('[data-what]')) {
      const e = current.find((c) => c.what === b.dataset.what);
      b.classList.toggle('on', !!e && (b.dataset.minutes ? !!e.until : !e.until));
    }
    $('clear').hidden = !current.length;
  }

  const sorted = [...settings].sort((a, b) =>
    a.domain.localeCompare(b.domain) || a.what.localeCompare(b.what));
  $('list-section').hidden = !sorted.length;
  $('list').replaceChildren(...sorted.map((e) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.append(e.domain, document.createElement('br'));
    const detail = document.createElement('small');
    detail.textContent = `${NAMES[e.what]}, ${when(e)}`;
    label.append(detail);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.onclick = async () => {
      await send({ type: 'clear-site', domain: e.domain, what: e.what });
      render();
    };
    li.append(label, remove);
    return li;
  }));
}

const done = () => { browser.tabs.reload(tab.id); window.close(); };

for (const b of document.querySelectorAll('[data-what]')) {
  b.onclick = async () => {
    const { what } = b.dataset;
    if (b.classList.contains('on')) {
      await send({ type: 'clear-site', domain, what });
    } else {
      await send({ type: 'set-site', domain, what, minutes: b.dataset.minutes ? +b.dataset.minutes : null });
    }
    done();
  };
}
$('clear').onclick = async () => {
  await send({ type: 'clear-site', domain });
  done();
};

render();
