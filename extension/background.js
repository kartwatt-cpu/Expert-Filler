/* ResumeFiller service worker */
importScripts('content/shared.js');

const RF = globalThis.RFShared;

let storageQueue = Promise.resolve();

function queueStorage(task) {
  const run = storageQueue.then(task, task);
  storageQueue = run.catch(function () {});
  return run;
}

async function readStore() {
  const stored = await chrome.storage.local.get([RF.STORAGE_KEY, RF.REVISION_KEY]);
  return {
    hasData: Object.prototype.hasOwnProperty.call(stored, RF.STORAGE_KEY),
    data: RF.loadData(stored[RF.STORAGE_KEY]),
    revision: Number(stored[RF.REVISION_KEY] || 0)
  };
}

async function writeStore(data, revision) {
  await chrome.storage.local.set({
    [RF.STORAGE_KEY]: data,
    [RF.REVISION_KEY]: revision
  });
}

async function ensureStorage() {
  return queueStorage(async function () {
    const current = await readStore();
    const revision = current.revision || 1;
    const updates = {};
    if (!current.hasData) updates[RF.STORAGE_KEY] = current.data;
    if (!current.revision) updates[RF.REVISION_KEY] = revision;
    if (Object.keys(updates).length) await chrome.storage.local.set(updates);
    return { ok: true, revision: revision };
  });
}

async function saveFull(message) {
  if (!message.data || typeof message.data !== 'object' || !message.data.profile) {
    return { ok: false, error: 'invalid-data' };
  }
  return queueStorage(async function () {
    const current = await readStore();
    const expected = Number(message.expectedRevision || 0);
    if (!message.force && expected !== current.revision) {
      return { ok: false, conflict: true, revision: current.revision };
    }
    const data = RF.loadData(message.data);
    const nextRevision = Math.max(current.revision, expected) + 1;
    await writeStore(data, nextRevision);
    return { ok: true, revision: nextRevision };
  });
}

async function mergeMappings(message) {
  return queueStorage(async function () {
    const current = await readStore();
    const data = current.data;
    const incoming = message.mappings && typeof message.mappings === 'object' ? message.mappings : {};
    for (const domain of Object.keys(incoming)) {
      if (!incoming[domain] || typeof incoming[domain] !== 'object') continue;
      if (!data.mappings[domain]) data.mappings[domain] = {};
      Object.assign(data.mappings[domain], incoming[domain]);
      const keys = Object.keys(data.mappings[domain]);
      if (keys.length > 1200) {
        for (const key of keys.slice(0, keys.length - 1200)) delete data.mappings[domain][key];
      }
    }
    const incomingRecent = Array.isArray(message.recent) ? message.recent : [];
    data.recent = Array.from(new Set(incomingRecent.concat(data.recent || []))).slice(0, 24);
    const nextRevision = current.revision + 1;
    await writeStore(data, nextRevision);
    return { ok: true, revision: nextRevision };
  });
}

async function toggleDomain(message) {
  return queueStorage(async function () {
    const current = await readStore();
    const data = current.data;
    const domain = String(message.domain || '').trim();
    if (!domain) return { ok: false, error: 'missing-domain' };
    const domains = data.settings.disabledDomains || [];
    let nextDomains;
    if (message.enabled) {
      nextDomains = domains.filter(function (item) { return !RF.domainMatches(domain, item); });
    } else {
      const exists = domains.some(function (item) { return RF.domainMatches(domain, item); });
      nextDomains = exists ? domains : domains.concat(domain);
    }
    data.settings.disabledDomains = nextDomains;
    const nextRevision = current.revision + 1;
    await writeStore(data, nextRevision);
    return { ok: true, revision: nextRevision, disabledDomains: nextDomains };
  });
}

function respondAsync(promise, sendResponse) {
  promise.then(function (result) {
    sendResponse(result);
  }).catch(function (error) {
    console.warn('[ResumeFiller] storage operation failed', error);
    sendResponse({ ok: false, error: error && error.message ? error.message : 'storage-error' });
  });
  return true;
}

chrome.runtime.onInstalled.addListener((details) => {
  ensureStorage().then(() => {
    if (details.reason === 'install') {
      chrome.runtime.openOptionsPage();
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  ensureStorage();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'RF_OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'RF_GET_INFO') {
    const manifest = chrome.runtime.getManifest();
    sendResponse({
      ok: true,
      version: manifest.version,
      name: manifest.name
    });
    return false;
  }

  if (message.type === 'RF_STORAGE_ENSURE') {
    return respondAsync(ensureStorage(), sendResponse);
  }

  if (message.type === 'RF_STORAGE_SAVE') {
    return respondAsync(saveFull(message), sendResponse);
  }

  if (message.type === 'RF_STORAGE_MERGE_MAPPINGS') {
    return respondAsync(mergeMappings(message), sendResponse);
  }

  if (message.type === 'RF_STORAGE_TOGGLE_DOMAIN') {
    return respondAsync(toggleDomain(message), sendResponse);
  }

  return false;
});
