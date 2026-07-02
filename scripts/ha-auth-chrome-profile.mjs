#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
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
  process.env.HA_AUTH_PROFILE_PATH ??
  path.join(os.tmpdir(), 'ha-chrome-vigil-smoke-auth');
const CHROME_PORT = Number(process.env.CHROME_PORT ?? '9337');
const HEADLESS = process.env.CHROME_HEADLESS !== '0';

if (!HA_PASSWORD) {
  throw new Error('Set HA_PASSWORD to the Home Assistant test user password.');
}

const haOrigin = new URL(HA_URL).origin;
const clientID = `${haOrigin}/`;
const dashboardURL = new URL(DASHBOARD_PATH, haOrigin).toString();
const redirectURI = `${dashboardURL}?auth_callback=1`;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const request = (url, options = {}, body = undefined) =>
  new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request(parsed, options, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        responseBody += chunk;
      });
      res.on('end', () => {
        if ((res.statusCode ?? 0) < 200 || (res.statusCode ?? 0) >= 300) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}: ${responseBody}`));
          return;
        }
        resolve(responseBody);
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });

const requestJSON = async (url, payload) => {
  const body = JSON.stringify(payload);
  const response = await request(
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
  return JSON.parse(response);
};

const requestForm = async (url, payload) => {
  const body = new URLSearchParams(payload).toString();
  const response = await request(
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
  return JSON.parse(response);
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

const exchangeHomeAssistantTokens = async () => {
  const flow = await requestJSON(`${haOrigin}/auth/login_flow`, {
    client_id: clientID,
    handler: ['homeassistant', null],
    redirect_uri: redirectURI,
  });
  if (!flow.flow_id) {
    throw new Error(`Home Assistant did not create a login flow: ${JSON.stringify(flow)}`);
  }

  const entry = await requestJSON(`${haOrigin}/auth/login_flow/${flow.flow_id}`, {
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
      await request(`http://127.0.0.1:${CHROME_PORT}/json/version`);
      return chrome;
    } catch {
      await delay(250);
    }
  }
  chrome.kill();
  throw new Error('Chrome did not expose the DevTools endpoint');
};

const openTarget = async (url) => {
  const newURL = `http://127.0.0.1:${CHROME_PORT}/json/new?${encodeURIComponent(url)}`;
  try {
    return JSON.parse(await request(newURL, { method: 'PUT' }));
  } catch {
    return JSON.parse(await request(newURL));
  }
};

const runtime = async (cdp, expression) => {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return result.result.value;
};

const main = async () => {
  const tokens = await exchangeHomeAssistantTokens();
  const chrome = await launchChrome();
  let cdp;
  try {
    const target = await openTarget('about:blank');
    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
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
      `Boolean(localStorage.getItem('hassTokens'))`,
    );
    if (!stored) {
      throw new Error('Chrome profile did not retain Home Assistant tokens.');
    }
    await cdp.send('Page.navigate', { url: dashboardURL });
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const href = await runtime(cdp, 'location.href');
      if (href === dashboardURL || href === `${dashboardURL}/`) {
        break;
      }
      if (href.includes('/auth/') && attempt > 20) {
        throw new Error(`Home Assistant still redirected to login: ${href}`);
      }
      await delay(500);
    }
    console.log(`Home Assistant browser profile authenticated: ${CHROME_USER_DATA_DIR}`);
    console.log(`Opened: ${dashboardURL}`);
  } finally {
    cdp?.close();
    chrome.kill();
  }
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
