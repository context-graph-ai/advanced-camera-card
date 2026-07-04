#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HA_URL = process.env.HA_URL ?? 'http://192.168.95.249:8123';
const HA_USERNAME = process.env.HA_USERNAME ?? 'vigil';
const HA_PASSWORD = process.env.HA_PASSWORD;
const DASHBOARD_PATH =
  process.env.VIGIL_DASHBOARD_PATH ?? '/dashboard-vigil-cams/top-gate';
const CHROME_BIN = process.env.CHROME_BIN ?? '/usr/local/bin/google-chrome';
const CHROME_USER_DATA_DIR =
  process.env.CHROME_USER_DATA_DIR ??
  path.join(os.tmpdir(), 'ha-chrome-vigil-smoke');
const CHROME_PORT = Number(process.env.CHROME_PORT ?? '9223');
const HEADLESS = process.env.CHROME_HEADLESS !== '0';
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? '';
const ENROLL_NAME = process.env.VIGIL_SMOKE_ENROLL_NAME?.trim();
if (!ENROLL_NAME) {
  throw new Error(
    'Set VIGIL_SMOKE_ENROLL_NAME for this run, for example Roshan or Max',
  );
}

const targetURL = new URL(DASHBOARD_PATH, HA_URL).toString();
const haOrigin = new URL(HA_URL).origin;
const clientID = `${haOrigin}/`;
const redirectURI = `${targetURL}?auth_callback=1`;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const requestJSON = (url, options = {}, body = undefined) =>
  new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if ((res.statusCode ?? 0) < 200 || (res.statusCode ?? 0) >= 300) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}: ${body}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });

const requestJSONBody = async (url, payload) => {
  const body = JSON.stringify(payload);
  return requestJSON(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body,
  );
};

const requestForm = async (url, payload) => {
  const body = new URLSearchParams(payload).toString();
  return requestJSON(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body,
  );
};

const exchangeHomeAssistantTokens = async () => {
  const flow = await requestJSONBody(`${haOrigin}/auth/login_flow`, {
    client_id: clientID,
    handler: ['homeassistant', null],
    redirect_uri: redirectURI,
  });
  if (!flow.flow_id) {
    throw new Error(`Home Assistant did not create a login flow: ${JSON.stringify(flow)}`);
  }

  const entry = await requestJSONBody(`${haOrigin}/auth/login_flow/${flow.flow_id}`, {
    client_id: clientID,
    username: HA_USERNAME,
    password: HA_PASSWORD,
  });
  if (entry.type !== 'create_entry' || !entry.result) {
    throw new Error(`Home Assistant login failed: ${JSON.stringify(entry)}`);
  }

  const token = await requestForm(`${haOrigin}/auth/token`, {
    grant_type: 'authorization_code',
    code: entry.result,
    client_id: clientID,
  });
  if (!token.access_token || !token.refresh_token || !token.expires_in) {
    throw new Error(`Home Assistant token exchange failed: ${JSON.stringify(token)}`);
  }

  return {
    ...token,
    hassUrl: haOrigin,
    clientId: clientID,
    expires: Date.now() + Number(token.expires_in) * 1000,
  };
};

class CDP {
  constructor(socketURL) {
    this._nextID = 1;
    this._pending = new Map();
    this._socket = new WebSocket(socketURL);
  }

  async open() {
    if (this._socket.readyState === WebSocket.OPEN) {
      return;
    }
    await new Promise((resolve, reject) => {
      this._socket.addEventListener('open', resolve, { once: true });
      this._socket.addEventListener('error', reject, { once: true });
    });
    this._socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (!message.id) {
        return;
      }
      const pending = this._pending.get(message.id);
      if (!pending) {
        return;
      }
      this._pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(JSON.stringify(message.error)));
      } else {
        pending.resolve(message.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this._nextID++;
    this._socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
    });
  }

  close() {
    this._socket.close();
  }
}

const launchChrome = async () => {
  await mkdir(CHROME_USER_DATA_DIR, { recursive: true });
  const args = [
    `--remote-debugging-port=${CHROME_PORT}`,
    `--user-data-dir=${CHROME_USER_DATA_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-dev-shm-usage',
  ];
  if (HEADLESS) {
    args.push('--headless=new');
  }
  args.push('about:blank');
  const chrome = spawn(CHROME_BIN, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  chrome.stderr.on('data', () => {});

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      await requestJSON(`http://127.0.0.1:${CHROME_PORT}/json/version`);
      return chrome;
    } catch {
      await delay(250);
    }
  }
  chrome.kill();
  throw new Error('Chrome did not expose the DevTools endpoint');
};

const openTarget = async (url = targetURL) => {
  const newURL = `http://127.0.0.1:${CHROME_PORT}/json/new?${encodeURIComponent(
    url,
  )}`;
  try {
    return await requestJSON(newURL, { method: 'PUT' });
  } catch {
    return await requestJSON(newURL);
  }
};

const pageHelpers = String.raw`
(() => {
  const all = (root = document, output = []) => {
    const children = root.querySelectorAll ? [...root.querySelectorAll('*')] : [];
    for (const element of children) {
      output.push(element);
      if (element.shadowRoot) {
        all(element.shadowRoot, output);
      }
    }
    return output;
  };
  const visible = (element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const text = (element) => (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
  const pageText = () => [
    text(document.body),
    ...all().filter(visible).map((element) => text(element)),
  ].filter(Boolean).join(' ');
  const click = (element) => {
    element.scrollIntoView({ block: 'center', inline: 'center' });
    element.click();
    return { tag: element.tagName, className: element.className, text: text(element).slice(0, 120) };
  };
  const feedItemFor = (element) => element.closest?.('.vigil-feed-strip__item') ?? element;
  const feedButtonInfo = (button) => {
    const item = feedItemFor(button);
    return {
      tag: button.tagName,
      className: button.className,
      text: text(item).slice(0, 200),
      itemText: text(item),
    };
  };
  const clickFeedButton = (button) => {
    button.scrollIntoView({ block: 'center', inline: 'center' });
    button.click();
    return feedButtonInfo(button);
  };
  const visibleImages = () => all()
    .filter((element) => element.tagName.toLowerCase() === 'img' && visible(element))
    .map((element) => {
      const box = element.getBoundingClientRect();
      return {
        area: box.width * box.height,
        element,
        source: element.currentSrc || element.src || '',
      };
    })
    .sort((a, b) => b.area - a.area);
  const redPixelCount = (image) => {
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return 0;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let offset = 0; offset < data.length; offset += 16) {
        const red = data[offset];
        const green = data[offset + 1];
        const blue = data[offset + 2];
        if (red > 160 && green < 90 && blue < 90) count += 1;
      }
      return count;
    } catch {
      return 0;
    }
  };
  window.__vigilSmoke = {
    text: () => pageText(),
    count: (selector) => all().filter((element) => element.matches?.(selector) && visible(element)).length,
    feedRows: () => all()
      .filter((element) => element.tagName.toLowerCase() === 'advanced-camera-card-vigil-feed-strip')
      .flatMap((element) => element._feed?.rows?.map((row) => row.row) ?? []),
    firstFeedRow: () => window.__vigilSmoke.feedRows()[0] ?? null,
    hassEvents: async () => {
      const host = all().find((element) => element.hass && typeof element.hass.callWS === 'function');
      if (!host) throw new Error('No Home Assistant-backed Vigil element found');
      return await host.hass.callWS({ type: 'vigil/events/list', limit: 500 });
    },
    hassEventRow: async (observationID) => {
      const rows = await window.__vigilSmoke.hassEvents();
      return rows.find((row) => row.observation_id === observationID) ?? null;
    },
    clickByText: (needle) => {
      const lower = needle.toLowerCase();
      const candidates = all().filter((element) => {
        if (!visible(element)) return false;
        const tag = element.tagName.toLowerCase();
        const role = element.getAttribute('role');
        if (!['button', 'a'].includes(tag) && role !== 'button') return false;
        return text(element).toLowerCase().includes(lower);
      });
      if (!candidates.length) return null;
      return click(candidates[0]);
    },
    clickByTextWithPrompt: (needle, promptValue) => {
      const originalPrompt = window.prompt;
      const prompts = [];
      window.prompt = (message) => {
        prompts.push(String(message ?? ''));
        return promptValue;
      };
      try {
        const lower = needle.toLowerCase();
        const candidates = all().filter((element) => {
          if (!visible(element)) return false;
          const tag = element.tagName.toLowerCase();
          const role = element.getAttribute('role');
          if (!['button', 'a'].includes(tag) && role !== 'button') return false;
          return text(element).toLowerCase().includes(lower);
        });
        if (!candidates.length) return { clicked: null, prompts };
        return { clicked: click(candidates[0]), prompts };
      } finally {
        window.prompt = originalPrompt;
      }
    },
    clickFirstDetection: () => {
      const candidates = all().filter((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') && visible(element)
      );
      if (!candidates.length) return null;
      return clickFeedButton(candidates[0]);
    },
    clickDetectionByObservationID: (observationID) => {
      const rows = window.__vigilSmoke.feedRows();
      const index = rows.findIndex((row) => row.observation_id === observationID);
      if (index < 0) return null;
      const candidates = all().filter((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') && visible(element)
      );
      if (!candidates[index]) return null;
      return clickFeedButton(candidates[index]);
    },
    firstDetectionText: () => {
      const candidate = all().find((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') && visible(element)
      );
      return candidate ? feedButtonInfo(candidate).itemText : '';
    },
    detectionTextByObservationID: (observationID) => {
      const rows = window.__vigilSmoke.feedRows();
      const index = rows.findIndex((row) => row.observation_id === observationID);
      if (index < 0) return '';
      const candidates = all().filter((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') && visible(element)
      );
      return candidates[index] ? feedButtonInfo(candidates[index]).itemText : '';
    },
    namedDetectionText: (name) => {
      const candidate = all().find((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') &&
        visible(element) &&
        text(feedItemFor(element)).includes(name)
      );
      return candidate ? feedButtonInfo(candidate).itemText : '';
    },
    snapshot: () => ({
      text: pageText(),
      primaryImageSource: visibleImages()[0]?.source || '',
      primaryImageRedPixels: redPixelCount(visibleImages()[0]?.element),
      imageSources: visibleImages().map((image) => image.source),
      videoSources: all()
        .filter((element) => element.tagName.toLowerCase() === 'video' && visible(element))
        .map((element) => element.currentSrc || element.src || ''),
      videos: all().filter((element) => element.tagName.toLowerCase() === 'video' && visible(element)).length,
      feedStrips: all().filter((element) => element.matches?.('.vigil-feed-strip') && visible(element)).length,
      whyDetails: all().filter((element) => element.matches?.('.vigil-overlay__why') && visible(element)).length,
      reviewPanels: all().filter((element) => element.matches?.('.vigil-review-panel') && visible(element)).length,
      images: all().filter((element) => element.tagName.toLowerCase() === 'img' && visible(element)).length,
    }),
  };
})();
`;

const runtime = async (cdp, expression, options = {}) => {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
    ...options,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return result.result.value;
};

const waitFor = async (cdp, label, predicate, timeoutMS = 30000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMS) {
    const value = await predicate();
    if (value) {
      return value;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const capture = async (cdp, name) => {
  if (!SCREENSHOT_DIR) {
    return;
  }
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  const image = await cdp.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(SCREENSHOT_DIR, `${name}.png`), image.data, 'base64');
};

const clickText = async (cdp, label) => {
  const clicked = await runtime(
    cdp,
    `window.__vigilSmoke.clickByText(${JSON.stringify(label)})`,
  );
  if (!clicked) {
    throw new Error(`Could not click visible button containing "${label}"`);
  }
  return clicked;
};

const assertHAMediaProxyURL = (source, label) => {
  const haOrigin = new URL(HA_URL).origin;
  const mediaURL = new URL(source, HA_URL);
  if (
    mediaURL.origin !== haOrigin ||
    !mediaURL.pathname.startsWith('/api/vigil/')
  ) {
    throw new Error(
      `${label} is not served through Home Assistant Vigil media proxy: ${source}`,
    );
  }
  return mediaURL;
};

const mediaIdentity = (mediaURL) => {
  const copy = new URL(mediaURL.toString());
  copy.searchParams.delete('authSig');
  return `${copy.pathname}?${copy.searchParams.toString()}`;
};

const main = async () => {
  const tokens = HA_PASSWORD ? await exchangeHomeAssistantTokens() : null;
  const chrome = await launchChrome();
  let cdp;
  try {
    const target = await openTarget(tokens ? 'about:blank' : targetURL);
    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (tokens) {
      await cdp.send('DOMStorage.enable');
      await cdp.send('Page.navigate', { url: haOrigin });
      await delay(1000);
      await cdp.send('DOMStorage.setDOMStorageItem', {
        storageId: {
          securityOrigin: haOrigin,
          isLocalStorage: true,
        },
        key: 'hassTokens',
        value: JSON.stringify(tokens),
      });
      const stored = await runtime(
        cdp,
        'Boolean(localStorage.getItem("hassTokens"))',
      );
      if (!stored) {
        throw new Error('Chrome did not retain Home Assistant tokens.');
      }
    }
    await cdp.send('Page.navigate', { url: targetURL });
    await waitFor(cdp, 'dashboard load', async () => {
      await runtime(cdp, pageHelpers);
      const pageText = await runtime(
        cdp,
        'window.__vigilSmoke?.text?.() ?? ""',
      );
      const state = await runtime(
        cdp,
        'window.__vigilSmoke?.snapshot?.() ?? { feedStrips: 0 }',
      );
      return (
        pageText.includes('Top Gate') ||
        pageText.includes('Vigil Cameras') ||
        state.feedStrips > 0
      );
    });

    await runtime(cdp, pageHelpers);
    await waitFor(cdp, 'live video with Vigil detection strip', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.feedStrips > 0 && state.videos > 0;
    });
    await capture(cdp, '01-live');

    await waitFor(cdp, 'detection thumbnail', async () => {
      return await runtime(cdp, 'window.__vigilSmoke.count(".vigil-feed-strip__thumb-button")');
    });
    const sourceRow = await runtime(cdp, 'window.__vigilSmoke.firstFeedRow()');
    if (!sourceRow?.observation_id) {
      throw new Error('No Vigil event row was available before enrollment');
    }
    if (sourceRow.entity_name) {
      throw new Error(
        `The smoke must start from an unknown detection, but the selected server row already had entity_name=${sourceRow.entity_name}`,
      );
    }
    const detection = await runtime(cdp, 'window.__vigilSmoke.clickFirstDetection()');
    if (!detection) {
      throw new Error('No visible Vigil detection thumbnail was available to click');
    }
    if (detection.itemText.includes(ENROLL_NAME)) {
      throw new Error(
        `The smoke must start from an unknown detection, but the selected feed row already contained ${ENROLL_NAME}: ${detection.itemText}`,
      );
    }
    await waitFor(cdp, 'snapshot review panel', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.reviewPanels > 0 && state.text.includes('Open clip');
    });
    const snapshotReviewState = await runtime(
      cdp,
      'window.__vigilSmoke.snapshot()',
    );
    const snapshotURL = assertHAMediaProxyURL(
      snapshotReviewState.primaryImageSource,
      'Detector snapshot',
    );
    await waitFor(cdp, 'detector bounding box evidence', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.primaryImageRedPixels > 20;
    });
    await capture(cdp, '02-snapshot-review');

    await clickText(cdp, 'Why');
    await waitFor(cdp, 'why detail open', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.whyDetails > 0;
    });
    await clickText(cdp, 'Why');
    await waitFor(cdp, 'why detail closed', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.whyDetails === 0;
    }, 10000);

    const enrollResult = await runtime(
      cdp,
      `window.__vigilSmoke.clickByTextWithPrompt(${JSON.stringify('Name...')}, ${JSON.stringify(ENROLL_NAME)})`,
    );
    if (!enrollResult?.clicked) {
      throw new Error('Could not click the visible Name... enrollment button');
    }
    if (!enrollResult.prompts?.some((message) => message.includes('future sightings'))) {
      throw new Error(
        `Name... did not show the expected enrollment prompt: ${JSON.stringify(enrollResult.prompts)}`,
      );
    }
    await waitFor(cdp, `${ENROLL_NAME} enrollment readback`, async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      const serverRow = await runtime(
        cdp,
        `window.__vigilSmoke.hassEventRow(${JSON.stringify(sourceRow.observation_id)})`,
      );
      const rowText = await runtime(
        cdp,
        `window.__vigilSmoke.firstDetectionText()`,
      );
      return (
        serverRow?.current_correction === 'Enroll' &&
        serverRow?.entity_name === ENROLL_NAME &&
        rowText.includes(ENROLL_NAME) &&
        !state.text.includes('Could not confirm')
      );
    }, 15000);
    await capture(cdp, '03-enrolled-readback');

    await cdp.send('Page.reload', { ignoreCache: true });
    await waitFor(cdp, `${ENROLL_NAME} survives dashboard reload`, async () => {
      await runtime(cdp, pageHelpers);
      const serverRow = await runtime(
        cdp,
        `window.__vigilSmoke.hassEventRow(${JSON.stringify(sourceRow.observation_id)})`,
      );
      const rowText = await runtime(
        cdp,
        `window.__vigilSmoke.detectionTextByObservationID(${JSON.stringify(sourceRow.observation_id)})`,
      );
      return (
        serverRow?.current_correction === 'Enroll' &&
        serverRow?.entity_name === ENROLL_NAME &&
        rowText.includes(ENROLL_NAME)
      );
    }, 30000);
    const namedDetection = await runtime(
      cdp,
      `window.__vigilSmoke.clickDetectionByObservationID(${JSON.stringify(sourceRow.observation_id)})`,
    );
    if (!namedDetection) {
      throw new Error(`Could not re-open the ${ENROLL_NAME} detection after reload`);
    }
    if (!namedDetection.itemText.includes(ENROLL_NAME)) {
      throw new Error(
        `Reload reopened a detection that was not named ${ENROLL_NAME}: ${namedDetection.itemText}`,
      );
    }
    await waitFor(cdp, `${ENROLL_NAME} review panel after reload`, async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return (
        state.reviewPanels > 0 &&
        state.text.includes('Open clip') &&
        state.text.includes(ENROLL_NAME)
      );
    });
    await capture(cdp, '04-enrolled-reload');

    await clickText(cdp, 'Open clip');
    await waitFor(cdp, 'clip video', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.videos > 0 && state.text.includes('Back to snapshot');
    });
    const clipState = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
    for (const source of clipState.videoSources) {
      assertHAMediaProxyURL(source, 'Clip video');
    }
    await capture(cdp, '05-clip-review');

    await clickText(cdp, 'Back to snapshot');
    await waitFor(cdp, 'snapshot after clip', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.reviewPanels > 0 && state.text.includes('Open clip');
    });
    const returnedSnapshotState = await runtime(
      cdp,
      'window.__vigilSmoke.snapshot()',
    );
    const returnedSnapshotURL = assertHAMediaProxyURL(
      returnedSnapshotState.primaryImageSource,
      'Returned detector snapshot',
    );
    if (mediaIdentity(returnedSnapshotURL) !== mediaIdentity(snapshotURL)) {
      throw new Error(
        `Back to snapshot returned a different detector image: ${mediaIdentity(returnedSnapshotURL)} !== ${mediaIdentity(snapshotURL)}`,
      );
    }
    await capture(cdp, '06-back-to-snapshot');

    await clickText(cdp, 'Live');
    await waitFor(cdp, 'live view', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return (
        state.feedStrips > 0 &&
        state.videos > 0 &&
        !state.text.includes('Open clip')
      );
    });
    await capture(cdp, '07-live-return');

    console.log('Vigil owner smoke passed:', targetURL);
  } finally {
    cdp?.close();
    chrome.kill();
  }
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
