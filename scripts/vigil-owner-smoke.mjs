#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HA_URL = process.env.HA_URL ?? 'http://192.168.95.249:8123';
const DASHBOARD_PATH =
  process.env.VIGIL_DASHBOARD_PATH ?? '/dashboard-vigil-cams/top-gate';
const CHROME_BIN = process.env.CHROME_BIN ?? '/usr/local/bin/google-chrome';
const CHROME_USER_DATA_DIR =
  process.env.CHROME_USER_DATA_DIR ??
  path.join(os.tmpdir(), 'ha-chrome-vigil-smoke');
const CHROME_PORT = Number(process.env.CHROME_PORT ?? '9223');
const HEADLESS = process.env.CHROME_HEADLESS !== '0';
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? '';

const targetURL = new URL(DASHBOARD_PATH, HA_URL).toString();

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const requestJSON = (url, options = {}) =>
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
    req.end();
  });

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

const openTarget = async () => {
  const newURL = `http://127.0.0.1:${CHROME_PORT}/json/new?${encodeURIComponent(
    targetURL,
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
    clickFirstDetection: () => {
      const candidates = all().filter((element) =>
        element.matches?.('.vigil-feed-strip__thumb-button') && visible(element)
      );
      if (!candidates.length) return null;
      return click(candidates[0]);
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
  const chrome = await launchChrome();
  let cdp;
  try {
    const target = await openTarget();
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
    await cdp.send('Page.navigate', { url: targetURL });
    await waitFor(cdp, 'dashboard load', async () => {
      await runtime(cdp, pageHelpers);
      const pageText = await runtime(cdp, 'window.__vigilSmoke.text()');
      return pageText.includes('Top Gate') || pageText.includes('Vigil Cameras');
    });

    await runtime(cdp, pageHelpers);
    await waitFor(cdp, 'Vigil detection strip', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.feedStrips > 0;
    });
    await capture(cdp, '01-live');

    await waitFor(cdp, 'detection thumbnail', async () => {
      return await runtime(cdp, 'window.__vigilSmoke.count(".vigil-feed-strip__thumb-button")');
    });
    const detection = await runtime(cdp, 'window.__vigilSmoke.clickFirstDetection()');
    if (!detection) {
      throw new Error('No visible Vigil detection thumbnail was available to click');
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

    await clickText(cdp, 'Looks right');
    await waitFor(cdp, 'confirmed badge', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.text.includes('Confirmed') && state.text.includes('saved locally');
    }, 10000);

    await clickText(cdp, 'Open clip');
    await waitFor(cdp, 'clip video', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.videos > 0 && state.text.includes('Back to snapshot');
    });
    const clipState = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
    for (const source of clipState.videoSources) {
      assertHAMediaProxyURL(source, 'Clip video');
    }
    await capture(cdp, '03-clip-review');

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
    await capture(cdp, '04-back-to-snapshot');

    await clickText(cdp, 'Live');
    await waitFor(cdp, 'live view', async () => {
      const state = await runtime(cdp, 'window.__vigilSmoke.snapshot()');
      return state.feedStrips > 0 && !state.text.includes('Open clip');
    });
    await capture(cdp, '05-live-return');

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
