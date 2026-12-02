/*
 * ResumeFiller end-to-end test using the Chrome DevTools Protocol.
 * No npm dependencies: Node 22+ has fetch and WebSocket built in.
 *
 * Usage:
 *   node scripts/test.mjs
 * Environment:
 *   CDP_HTTP  default http://127.0.0.1:9225
 *   TEST_URL default http://127.0.0.1:8765/test/form.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CDP_HTTP = process.env.CDP_HTTP || 'http://127.0.0.1:9225';
const TEST_URL = process.env.TEST_URL || 'http://127.0.0.1:18765/test/form.html';

const results = [];
const pageErrors = [];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
  results.push({ ok: true, message });
  console.log('  ok  ' + message);
}

function recordFail(message) {
  results.push({ ok: false, message });
  console.error('  FAIL ' + message);
}

class CDP {
  constructor(url, label) {
    this.url = url;
    this.label = label;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connect timeout: ' + url)), 10000);
      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      this.ws.addEventListener('error', (event) => {
        clearTimeout(timer);
        reject(new Error('CDP socket error: ' + (event && event.message ? event.message : url)));
      });
    });
    this.ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch (error) {
        return;
      }
      if (message.id && this.pending.has(message.id)) {
        const handler = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) handler.reject(new Error(message.error.message || JSON.stringify(message.error)));
        else handler.resolve(message.result);
        return;
      }
      if (message.method) {
        const callbacks = this.listeners.get(message.method) || [];
        for (const callback of callbacks.slice()) callback(message.params || {});
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error('CDP command timeout: ' + method));
      }, 15000);
    });
  }

  on(method, callback) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(callback);
  }

  close() {
    try {
      this.ws.close();
    } catch (error) {
      /* ignore */
    }
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    const description = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
    throw new Error(description || result.exceptionDetails.text || 'Runtime.evaluate failed');
  }
  return result.result ? result.result.value : undefined;
}

async function waitFor(fn, timeout = 7000, interval = 100) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw lastError || new Error('waitFor timeout');
}

async function getTargets() {
  const response = await fetch(CDP_HTTP + '/json/list');
  return response.json();
}

async function waitForTarget(predicate, timeout = 10000) {
  return waitFor(async () => {
    const targets = await getTargets();
    return targets.find(predicate) || null;
  }, timeout, 200);
}

async function waitForExtensionServiceWorker(timeout = 10000) {
  const expectedName = '简历填表助手 · ResumeFiller';
  return waitFor(async () => {
    const targets = await getTargets();
    const serviceWorkers = targets.filter((target) =>
      target.type === 'service_worker' && /\/background\.js$/.test(target.url)
    );

    for (const target of serviceWorkers) {
      const worker = new CDP(target.webSocketDebuggerUrl, 'service-worker-candidate');
      try {
        await worker.ready;
        await worker.send('Runtime.enable');
        const name = await evaluate(worker, 'chrome.runtime.getManifest().name');
        if (name === expectedName) return target;
      } catch {
        // Browser-provided extensions may expose background workers with the same filename.
      } finally {
        worker.close();
      }
    }

    return null;
  }, timeout, 200);
}

async function newPage(url) {
  const response = await fetch(CDP_HTTP + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
  if (!response.ok) throw new Error('failed to create target: ' + response.status);
  return response.json();
}

async function setFileInput(cdp, selector, filePath) {
  await cdp.send('DOM.enable');
  const documentNode = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const found = await cdp.send('DOM.querySelector', {
    nodeId: documentNode.root.nodeId,
    selector: selector
  });
  if (!found || !found.nodeId) throw new Error('file input not found: ' + selector);
  await cdp.send('DOM.setFileInputFiles', {
    files: [filePath],
    nodeId: found.nodeId
  });
}

function pageEval(cdp, expression) {
  return evaluate(cdp, expression);
}

const FIELD_EXPR = (selector) => {
  const q = JSON.stringify(selector);
  return `(function(){
    const el = document.querySelector(${q});
    if (!el) return null;
    el.scrollIntoView({block:'center'});
    el.focus({preventScroll:true});
    const opts = {bubbles:true, cancelable:true, composed:true, view:window, button:0, buttons:1, pointerId:1, pointerType:'mouse', isPrimary:true};
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new MouseEvent('click', Object.assign({}, opts, {buttons:0})));
    return true;
  })()`;
};

const FOCUS_FIELD_EXPR = (selector) => {
  const q = JSON.stringify(selector);
  return `(function(){
    const el = document.querySelector(${q});
    if (!el) return null;
    el.scrollIntoView({block:'center'});
    el.focus({preventScroll:true});
    const opts = {bubbles:true, cancelable:true, composed:true, view:window, button:0, buttons:1, pointerId:1, pointerType:'mouse', isPrimary:true};
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    return true;
  })()`;
};

const SHADOW_FIELD_EXPR = (hostSelector) => {
  const q = JSON.stringify(hostSelector);
  return `(function(){
    const host = document.querySelector(${q});
    if (!host || !host.shadowRoot) return null;
    const el = host.shadowRoot.querySelector('input');
    if (!el) return null;
    el.scrollIntoView({block:'center'});
    el.focus({preventScroll:true});
    const opts = {bubbles:true, cancelable:true, composed:true, view:window, button:0, buttons:1, pointerId:1, pointerType:'mouse', isPrimary:true};
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new MouseEvent('click', Object.assign({}, opts, {buttons:0})));
    return true;
  })()`;
};

const IFRAME_FIELD_EXPR = (selector) => {
  const q = JSON.stringify(selector);
  return `(function(){
    const frame = document.querySelector('iframe.frame');
    if (!frame || !frame.contentDocument) return null;
    const el = frame.contentDocument.querySelector(${q});
    if (!el) return null;
    el.focus({preventScroll:true});
    const opts = {bubbles:true, cancelable:true, composed:true, view:frame.contentWindow, button:0, buttons:1, pointerId:1, pointerType:'mouse', isPrimary:true};
    el.dispatchEvent(new frame.contentWindow.PointerEvent('pointerdown', opts));
    el.dispatchEvent(new frame.contentWindow.MouseEvent('mousedown', opts));
    el.dispatchEvent(new frame.contentWindow.PointerEvent('pointerup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new frame.contentWindow.MouseEvent('mouseup', Object.assign({}, opts, {buttons:0})));
    el.dispatchEvent(new frame.contentWindow.MouseEvent('click', Object.assign({}, opts, {buttons:0})));
    return true;
  })()`;
};

const PANEL_STATE_EXPR = `(function(){
  const host = document.querySelector('#resume-filler-root');
  if (!host || !host.shadowRoot) return { exists: false };
  const shadow = host.shadowRoot;
  const panel = shadow.querySelector('.rf-panel');
  const trigger = shadow.querySelector('.rf-trigger');
  const items = Array.from(shadow.querySelectorAll('.rf-item')).map((item) => ({
    label: (item.querySelector('.rf-item-label') || {}).textContent || '',
    value: (item.querySelector('.rf-item-value') || {}).textContent || ''
  }));
  return {
    exists: true,
    open: !!panel && !panel.hidden,
    triggerVisible: !!trigger && !trigger.hidden && trigger.classList.contains('is-visible'),
    items
  };
})()`;

const IFRAME_PANEL_STATE_EXPR = `(function(){
  const frame = document.querySelector('iframe.frame');
  if (!frame || !frame.contentDocument) return { exists: false };
  const host = frame.contentDocument.querySelector('#resume-filler-root');
  if (!host || !host.shadowRoot) return { exists: false };
  const shadow = host.shadowRoot;
  const panel = shadow.querySelector('.rf-panel');
  const trigger = shadow.querySelector('.rf-trigger');
  const items = Array.from(shadow.querySelectorAll('.rf-item')).map((item) => ({
    label: (item.querySelector('.rf-item-label') || {}).textContent || '',
    value: (item.querySelector('.rf-item-value') || {}).textContent || ''
  }));
  return { exists: true, open: !!panel && !panel.hidden, triggerVisible: !!trigger && !trigger.hidden && trigger.classList.contains('is-visible'), items };
})()`;

const MODAL_STATE_EXPR = `(function(){
  const host = document.querySelector('#resume-filler-root');
  if (!host || !host.shadowRoot) return { exists: false };
  const shadow = host.shadowRoot;
  const modal = shadow.querySelector('.rf-modal');
  const rows = Array.from(shadow.querySelectorAll('.rf-modal-row')).map((row) => ({
    label: (row.querySelector('.rf-modal-row-label') || {}).textContent || '',
    value: (row.querySelector('.rf-modal-row-value') || {}).textContent || '',
    checked: !!(row.querySelector('input[type="checkbox"]') || {}).checked,
    badge: (row.querySelector('.rf-modal-badge') || {}).textContent || ''
  }));
  const buttons = Array.from(shadow.querySelectorAll('.rf-modal-btn')).map((button) => ({
    label: button.textContent || '',
    primary: button.classList.contains('is-primary'),
    disabled: !!button.disabled
  }));
  const stats = Array.from(shadow.querySelectorAll('.rf-result-stat strong')).map((node) => node.textContent || '');
  return {
    exists: true,
    open: !!modal && !modal.hidden,
    title: (shadow.querySelector('.rf-modal-title') || {}).textContent || '',
    subtitle: (shadow.querySelector('.rf-modal-subtitle') || {}).textContent || '',
    rows,
    buttons,
    stats
  };
})()`;

function clickModalButtonExpr(labelSubstring) {
  const q = JSON.stringify(labelSubstring);
  return `(function(){
    const host = document.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return { ok: false, error: 'no modal host' };
    const buttons = Array.from(host.shadowRoot.querySelectorAll('.rf-modal-btn'));
    const button = buttons.find((candidate) => (candidate.textContent || '').includes(${q}));
    if (!button) return { ok: false, error: 'button not found', labels: buttons.map((candidate) => candidate.textContent) };
    button.click();
    return { ok: true, label: button.textContent };
  })()`;
}

function toggleModalRowExpr(labelSubstring, checked) {
  const q = JSON.stringify(labelSubstring);
  return `(function(){
    const host = document.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return { ok: false, error: 'no modal host' };
    const rows = Array.from(host.shadowRoot.querySelectorAll('.rf-modal-row'));
    const row = rows.find((candidate) => ((candidate.querySelector('.rf-modal-row-label') || {}).textContent || '').includes(${q}));
    if (!row) return { ok: false, error: 'row not found' };
    const checkbox = row.querySelector('input[type="checkbox"]');
    if (checkbox) {
      checkbox.checked = ${checked ? 'true' : 'false'};
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: true, label: (row.querySelector('.rf-modal-row-label') || {}).textContent };
  })()`;
}

function clickPanelItemExpr(labelSubstring) {
  const q = JSON.stringify(labelSubstring);
  return `(function(){
    const host = document.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return { ok: false, error: 'no panel host' };
    const items = Array.from(host.shadowRoot.querySelectorAll('.rf-item'));
    const item = items.find((candidate) => ((candidate.querySelector('.rf-item-label') || {}).textContent || '').includes(${q}));
    if (!item) return { ok: false, error: 'item not found', labels: items.map((i) => (i.querySelector('.rf-item-label') || {}).textContent) };
    item.click();
    return { ok: true, label: (item.querySelector('.rf-item-label') || {}).textContent };
  })()`;
}

function clickIframePanelItemExpr(labelSubstring) {
  const q = JSON.stringify(labelSubstring);
  return `(function(){
    const frame = document.querySelector('iframe.frame');
    if (!frame || !frame.contentDocument) return { ok: false, error: 'no frame' };
    const host = frame.contentDocument.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return { ok: false, error: 'no panel host' };
    const items = Array.from(host.shadowRoot.querySelectorAll('.rf-item'));
    const item = items.find((candidate) => ((candidate.querySelector('.rf-item-label') || {}).textContent || '').includes(${q}));
    if (!item) return { ok: false, error: 'item not found', labels: items.map((i) => (i.querySelector('.rf-item-label') || {}).textContent) };
    item.click();
    return { ok: true, label: (item.querySelector('.rf-item-label') || {}).textContent };
  })()`;
}

function clickTriggerExpr() {
  return `(function(){
    const host = document.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return false;
    const trigger = host.shadowRoot.querySelector('.rf-trigger');
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`;
}

async function waitReady(cdp, expression, timeout) {
  return waitFor(async () => pageEval(cdp, expression), timeout || 9000, 120);
}

async function openPanelForField(cdp, selector, options = {}) {
  if (options.shadowHost) {
    await pageEval(cdp, SHADOW_FIELD_EXPR(selector));
  } else if (options.iframe) {
    await pageEval(cdp, IFRAME_FIELD_EXPR(selector));
  } else if (options.focusOnly) {
    await pageEval(cdp, FOCUS_FIELD_EXPR(selector));
  } else {
    await pageEval(cdp, FIELD_EXPR(selector));
  }
  await sleep(320);
  const state = await pageEval(cdp, options.iframe ? IFRAME_PANEL_STATE_EXPR : PANEL_STATE_EXPR);
  if (state && state.open) return state;
  // For widgets where the pointer sequence did not open the panel, click the
  // floating trigger. This is also the real fallback UX.
  const triggerReady = await waitFor(async () => {
    const current = await pageEval(cdp, options.iframe ? IFRAME_PANEL_STATE_EXPR : PANEL_STATE_EXPR);
    return current && current.triggerVisible ? current : null;
  }, 2500, 100).catch(() => null);
  if (!triggerReady) return state;
  if (options.iframe) {
    await pageEval(cdp, `(function(){
      const frame = document.querySelector('iframe.frame');
      const host = frame && frame.contentDocument && frame.contentDocument.querySelector('#resume-filler-root');
      if (!host || !host.shadowRoot) return false;
      const trigger = host.shadowRoot.querySelector('.rf-trigger');
      if (!trigger) return false;
      trigger.click();
      return true;
    })()`);
  } else {
    await pageEval(cdp, clickTriggerExpr());
  }
  await sleep(320);
  return pageEval(cdp, options.iframe ? IFRAME_PANEL_STATE_EXPR : PANEL_STATE_EXPR);
}

async function clickPanel(cdp, label, options = {}) {
  const result = await pageEval(cdp, options.iframe ? clickIframePanelItemExpr(label) : clickPanelItemExpr(label));
  if (!result || !result.ok) {
    throw new Error('panel item "' + label + '" not found: ' + JSON.stringify(result));
  }
  await sleep(320);
  return result;
}

async function valueOf(cdp, selector) {
  return pageEval(cdp, `document.querySelector(${JSON.stringify(selector)}).value`);
}

function buildData() {
  return {
    version: 1,
    profile: {
      basic: {
        name: '张三',
        englishName: 'San Zhang',
        namePinyin: 'Zhang San',
        nameInitials: 'ZS',
        lastName: '张',
        firstName: '三',
        gender: '男',
        birthday: '2002-05-18',
        phone: '13800138000',
        email: 'zhangsan@example.com',
        wechat: 'zhangsan_demo',
        qq: '100000000',
        idNumber: '440300200205180000',
        idExpiry: '2035-12-31',
        nationality: '中国',
        country: '中国',
        province: '广东省',
        city: '深圳市',
        district: '南山区',
        address: '科技园路 1 号',
        postalCode: '518000',
        hometown: '湖南长沙',
        ethnicity: '汉族',
        politics: '共青团员',
        maritalStatus: '未婚',
        height: '175cm',
        weight: '65kg',
        currentStatus: '在校',
        emergencyContact: '张爸爸',
        emergencyPhone: '13900139000',
        emergencyRelation: '父亲',
        github: 'https://github.com/example',
        linkedin: '',
        website: 'https://example.com'
      },
      education: [
        {
          school: '深圳大学',
          degree: '本科',
          major: '计算机科学与技术',
          startDate: '2021-09',
          endDate: '2025-06',
          gpa: '3.6/4.0',
          ranking: '前 15%',
          city: '深圳'
        }
      ],
      work: [
        {
          company: '示例科技有限公司',
          title: '后端开发实习生',
          startDate: '2024-07',
          endDate: '2024-12',
          city: '深圳',
          description: '参与内部管理系统开发，负责接口设计与数据处理。',
          leaveReason: '实习结束'
        }
      ],
      projects: [
        {
          name: '校园二手交易平台',
          role: '后端负责人',
          startDate: '2023-09',
          endDate: '2024-01',
          link: 'https://github.com/example/campus-market',
          description: '负责用户、商品和订单模块的接口与数据库设计。'
        }
      ],
      intention: {
        position: '后端开发实习生',
        city: '深圳',
        salary: '200-300 元/天',
        jobType: '实习',
        availability: '随时到岗',
        industry: '互联网',
        experienceYears: '应届生',
        currentSalary: ''
      },
      qa: [
        {
          id: 'qa_demo_1',
          question: '自我介绍',
          aliases: '个人简介, 自我评价',
          answer: '计算机科学与技术本科在读，熟悉 Python 和 Java，有后端接口开发实习经历。'
        },
        {
          id: 'qa_demo_2',
          question: '你的优势',
          aliases: '个人优势, 特长, 优点, strengths',
          answer: '学习能力强，能快速阅读文档和定位问题；有完整的项目开发经验。'
        }
      ],
      attachments: {
        resume: {
          name: 'resume.pdf',
          type: 'application/pdf',
          size: 5,
          dataUrl: 'data:application/pdf;base64,SGVsbG8='
        }
      }
    },
    settings: {
      autoOpen: true,
      showTrigger: true,
      learnMappings: true,
      skipLoginForms: true,
      debugOpenShadow: true,
      disabledDomains: []
    },
    mappings: {},
    recent: []
  };
}

async function seedStorage(swCdp) {
  const data = buildData();
  const expression = `new Promise((resolve) => chrome.storage.local.set({resumeFillerData: ${JSON.stringify(data)}}, () => resolve(true)))`;
  return evaluate(swCdp, expression);
}

async function capture(cdp, filename) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const docs = path.join(ROOT, 'docs');
  fs.mkdirSync(docs, { recursive: true });
  const file = path.join(docs, filename);
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log('  screenshot: ' + file);
  return file;
}

async function testOptionsPage(extensionId) {
  console.log('\n[options page]');
  const url = `chrome-extension://${extensionId}/options/options.html`;
  const existing = (await getTargets()).find((target) => target.url === url);
  let target = existing;
  if (!target) target = await newPage(url);
  const cdp = new CDP(target.webSocketDebuggerUrl, 'options');
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  cdp.on('Runtime.exceptionThrown', (params) => {
    pageErrors.push('options exception: ' + JSON.stringify(params.exceptionDetails));
  });
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor(async () => pageEval(cdp, `document.readyState === 'complete' && !!document.querySelector('[data-path="basic.name"]')`), 8000);
  await sleep(500);

  const name = await pageEval(cdp, `document.querySelector('[data-path="basic.name"]').value`);
  assert(name === '张三', 'options page loads seeded basic profile (name = 张三)');

  const navCount = await pageEval(cdp, `document.querySelectorAll('.nav-item').length`);
  assert(navCount === 8, 'options page has 8 navigation sections');

  const completion = await pageEval(cdp, `document.querySelector('#completion-value').textContent`);
  assert(/%$/.test(completion) && completion !== '0%', 'completion indicator is calculated (got ' + completion + ')');
  const completionDetail = await pageEval(cdp, `document.querySelector('#completion-detail').textContent`);
  assert(/已填写 \d+\/18 项常用资料/.test(completionDetail), 'completion detail shows filled / total fields');

  const pinyinButton = await pageEval(cdp, `!!document.querySelector('#btn-gen-pinyin')`);
  assert(pinyinButton, 'name pinyin has a regenerate control');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '王梓健';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(350);
  const generatedName = await pageEval(cdp, `(function(){
    return {
      pinyin: document.querySelector('[data-path="basic.namePinyin"]').value,
      initials: document.querySelector('[data-path="basic.nameInitials"]').value,
      last: document.querySelector('[data-path="basic.lastName"]').value,
      first: document.querySelector('[data-path="basic.firstName"]').value
    };
  })()`);
  assert(generatedName.pinyin === 'Wang Zijian', 'options page auto-generates 姓名拼音');
  assert(generatedName.initials === 'WZJ', 'options page auto-generates 姓名首字母');
  assert(generatedName.last === '王' && generatedName.first === '梓健', 'options page auto-splits 姓 / 名');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '张三';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(350);
  const restoredName = await pageEval(cdp, `(function(){
    return {
      pinyin: document.querySelector('[data-path="basic.namePinyin"]').value,
      initials: document.querySelector('[data-path="basic.nameInitials"]').value,
      last: document.querySelector('[data-path="basic.lastName"]').value,
      first: document.querySelector('[data-path="basic.firstName"]').value
    };
  })()`);
  assert(restoredName.pinyin === 'Zhang San' && restoredName.initials === 'ZS', 'auto pinyin updates when name changes again');
  assert(restoredName.last === '张' && restoredName.first === '三', 'auto name split updates when name changes again');

  await capture(cdp, 'options-basic.png');

  // Auto-save a basic edit, verify it reached chrome.storage.local, then restore.
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '李四';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const nameSaveStarted = Date.now();
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);
  console.log('  name save completed in ' + (Date.now() - nameSaveStarted) + 'ms');
  const storedName = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.name)))`);
  assert(storedName === '李四', 'options page auto-saves edits to chrome.storage.local');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '张三';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(500);

  // Toggle a setting and verify it persists.
  const beforeAutoOpen = await pageEval(cdp, `document.querySelector('[data-setting="autoOpen"]').checked`);
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-setting="autoOpen"]');
    el.checked = ${beforeAutoOpen ? 'false' : 'true'};
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const toggleStarted = Date.now();
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);
  console.log('  toggle save completed in ' + (Date.now() - toggleStarted) + 'ms');
  const storedAutoOpen = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.settings.autoOpen)))`);
  assert(storedAutoOpen === !beforeAutoOpen, 'options page persists setting toggles');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-setting="autoOpen"]');
    el.checked = ${beforeAutoOpen ? 'true' : 'false'};
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(500);

  console.log('\n[concurrent edit conflict]');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '冲突测试';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    chrome.storage.local.get(['resumeFillerData', 'resumeFillerRevision'], function (stored) {
      const data = stored.resumeFillerData;
      data.profile.basic.phone = '13900001111';
      chrome.storage.local.set({
        resumeFillerData: data,
        resumeFillerRevision: Number(stored.resumeFillerRevision || 0) + 1
      });
    });
    return true;
  })()`);
  await waitFor(async () => pageEval(cdp, `document.querySelector('#conflict-banner').hidden === false`), 4000, 100);
  const conflictVisible = await pageEval(cdp, `document.querySelector('#conflict-banner').hidden === false`);
  assert(conflictVisible, 'concurrent edit shows a save conflict banner');
  await capture(cdp, 'options-conflict.png');
  const conflictName = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.name)))`);
  assert(conflictName === '张三', 'concurrent edit does not overwrite stored data');
  await pageEval(cdp, `document.querySelector('#btn-conflict-reload').click()`);
  await waitFor(async () => pageEval(cdp, `(function(){
    const input = document.querySelector('[data-path="basic.name"]');
    return document.querySelector('#conflict-banner').hidden === true && input.value === '张三';
  })()`), 4000, 100);
  const reloadedPhone = await pageEval(cdp, `document.querySelector('[data-path="basic.phone"]').value`);
  assert(reloadedPhone === '13900001111', 'reload latest adopts the other page change');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.phone"]');
    el.value = '13800138000';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);

  console.log('\n[save failure handling]');
  const saveFailure = await pageEval(cdp, `(async function(){
    const originalSend = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = function (message) {
      if (message && message.type === 'RF_STORAGE_SAVE') return Promise.reject(new Error('simulated-write-failure'));
      return originalSend.apply(null, arguments);
    };
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '保存失败测试';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const status = document.querySelector('#save-status').textContent;
    const stored = await new Promise((resolve) => {
      chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.name));
    });
    chrome.runtime.sendMessage = originalSend;
    return { status: status, stored: stored };
  })()`);
  assert(saveFailure.status === '保存失败', 'save failure is reported instead of false success');
  assert(saveFailure.stored === '张三', 'save failure does not overwrite stored data');
  await pageEval(cdp, `(function(){
    const el = document.querySelector('[data-path="basic.name"]');
    el.value = '张三';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);

  console.log('\n[JSON import failure]');
  await pageEval(cdp, `(function(){
    window.__rfOriginalConfirm = window.confirm;
    window.confirm = function () { return true; };
    const originalSend = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.__rfOriginalSendMessage = originalSend;
    chrome.runtime.sendMessage = function (message) {
      if (message && message.type === 'RF_STORAGE_SAVE') return Promise.reject(new Error('simulated-json-import-failure'));
      return originalSend.apply(null, arguments);
    };
    return true;
  })()`);
  await setFileInput(cdp, '#import-file', path.join(ROOT, 'test', 'fixtures', 'import-profile.json'));
  await pageEval(cdp, `document.querySelector('#import-file').dispatchEvent(new Event('change', { bubbles: true }))`);
  await sleep(1200);
  const jsonImportFailure = await pageEval(cdp, `(function(){
    const toast = document.querySelector('#toast');
    return {
      name: document.querySelector('[data-path="basic.name"]').value,
      toast: toast ? toast.textContent : ''
    };
  })()`);
  await pageEval(cdp, `(function(){
    chrome.runtime.sendMessage = window.__rfOriginalSendMessage;
    window.confirm = window.__rfOriginalConfirm;
    return true;
  })()`);
  assert(jsonImportFailure.name === '张三', 'failed JSON import restores the previous profile');
  assert(jsonImportFailure.toast.includes('保存失败'), 'failed JSON import reports an error instead of success');

  await pageEval(cdp, `document.querySelector('[data-section="education"]').click()`);
  await sleep(150);
  const educationActive = await pageEval(cdp, `document.querySelector('#section-education').classList.contains('is-active')`);
  const educationCards = await pageEval(cdp, `document.querySelectorAll('#education-list .repeat-card').length`);
  assert(educationActive && educationCards === 1, 'education section renders one seeded card');

  await capture(cdp, 'options-page.png');

  await pageEval(cdp, `document.querySelector('[data-section="settings"]').click()`);
  await sleep(150);
  const toggleCount = await pageEval(cdp, `document.querySelectorAll('[data-setting]').length`);
  assert(toggleCount === 4, 'settings section renders four toggles');
  await capture(cdp, 'options-settings.png');

  await pageEval(cdp, `document.querySelector('[data-section="attachments"]').click()`);
  await sleep(150);
  const resumeName = await pageEval(cdp, `document.querySelector('#resume-name') ? document.querySelector('#resume-name').textContent : ''`);
  assert(resumeName === 'resume.pdf', 'attachments section shows the saved resume');
  await capture(cdp, 'options-attachments.png');

  console.log('\n[resume import paste text]');
  await pageEval(cdp, `document.querySelector('#btn-paste-resume').click()`);
  await waitFor(async () => pageEval(cdp, `document.querySelector('#paste-modal').hidden === false`), 3000, 100);
  await pageEval(cdp, `(function(){
    document.querySelector('#paste-text').value = '韩梅梅\\n姓名：韩梅梅\\n手机：13700137000\\n邮箱：hanmeimei@example.com\\n求职意向：产品经理实习生\\n教育经历\\n2017.09-2021.06 浙江大学 工商管理 本科\\n自我评价\\n有完整的产品设计和项目推进经验。';
    document.querySelector('#btn-paste-parse').click();
    return true;
  })()`);
  await waitFor(async () => pageEval(cdp, `(function(){
    const modal = document.querySelector('#import-modal');
    return !!modal && !modal.hidden && document.querySelectorAll('.import-row').length > 0;
  })()`), 8000, 150);
  const pasteName = await pageEval(cdp, `(function(){
    const rows = Array.from(document.querySelectorAll('.import-row'));
    const row = rows.find((candidate) => ((candidate.querySelector('.import-row-label') || {}).textContent || '') === '姓名');
    return row ? (row.querySelector('.import-value') || {}).value : '';
  })()`);
  assert(pasteName === '韩梅梅', 'pasted resume text parses into the preview');
  await pageEval(cdp, `document.querySelector('#btn-import-cancel').click()`);
  await waitFor(async () => pageEval(cdp, `document.querySelector('#import-modal').hidden === true`), 3000, 100);

  console.log('\n[resume import PDF]');
  const pdfFixture = path.join(ROOT, 'test', 'fixtures', 'import-resume.pdf');
  assert(fs.existsSync(pdfFixture), 'PDF import fixture exists');
  await setFileInput(cdp, '#resume-parse-file', pdfFixture);
  await pageEval(cdp, `document.querySelector('#resume-parse-file').dispatchEvent(new Event('change', { bubbles: true }))`);
  await waitFor(async () => {
    return pageEval(cdp, `(function(){
      const modal = document.querySelector('#import-modal');
      return !!modal && !modal.hidden && document.querySelectorAll('.import-row').length > 0;
    })()`);
  }, 20000, 150);
  const pdfImport = await pageEval(cdp, `(function(){
    const rows = Array.from(document.querySelectorAll('.import-row')).map((row) => ({
      label: (row.querySelector('.import-row-label') || {}).textContent || '',
      value: (row.querySelector('.import-value') || {}).value || ''
    }));
    return rows;
  })()`);
  assert(pdfImport.some((row) => row.label.includes('姓名') && row.value === '韩梅梅'), 'PDF import extracts 姓名');
  assert(pdfImport.some((row) => row.label.includes('手机') && row.value === '13700137000'), 'PDF import extracts 手机');
  assert(pdfImport.some((row) => row.label.includes('项目名称')), 'PDF import extracts project experience');
  await pageEval(cdp, `document.querySelector('#btn-import-cancel').click()`);
  await waitFor(async () => pageEval(cdp, `document.querySelector('#import-modal').hidden === true`), 3000, 100);

  console.log('\n[resume import DOCX]');
  const fixture = path.join(ROOT, 'test', 'fixtures', 'import-resume.docx');
  assert(fs.existsSync(fixture), 'DOCX import fixture exists');
  await setFileInput(cdp, '#resume-parse-file', fixture);
  await pageEval(cdp, `document.querySelector('#resume-parse-file').dispatchEvent(new Event('change', { bubbles: true }))`);
  await waitFor(async () => {
    return pageEval(cdp, `(function(){
      const modal = document.querySelector('#import-modal');
      return !!modal && !modal.hidden && document.querySelectorAll('.import-row').length > 0;
    })()`);
  }, 12000, 150);
  const importLabels = await pageEval(cdp, `Array.from(document.querySelectorAll('.import-row .import-row-label')).map((node) => node.textContent)`);
  assert(importLabels.some((label) => label.includes('姓名')), 'import preview lists 姓名');
  assert(importLabels.some((label) => label.includes('手机')), 'import preview lists 手机');
  assert(importLabels.some((label) => label.includes('学校')), 'import preview lists 学校');
  assert(importLabels.some((label) => label.includes('公司')), 'import preview lists 公司');
  assert(importLabels.some((label) => label.includes('项目名称')), 'import preview lists 项目名称');
  assert(importLabels.some((label) => label.includes('问答')), 'import preview lists 常见问答');
  await pageEval(cdp, `(function(){
    const group = Array.from(document.querySelectorAll('.import-group')).find((node) => (node.textContent || '').includes('项目经历'));
    if (group) group.scrollIntoView({ block: 'start' });
    return true;
  })()`);
  await sleep(120);
  await capture(cdp, 'options-import-projects.png');

  const nameOverwrite = await pageEval(cdp, `(function(){
    const rows = Array.from(document.querySelectorAll('.import-row'));
    const row = rows.find((candidate) => ((candidate.querySelector('.import-row-label') || {}).textContent || '').includes('姓名'));
    if (!row) return null;
    const checkbox = row.querySelector('input[type="checkbox"]');
    const input = row.querySelector('.import-value');
    const note = row.querySelector('.import-row-note');
    return { checked: checkbox.checked, value: input.value, note: note ? note.textContent : '' };
  })()`);
  assert(nameOverwrite && nameOverwrite.value === '李雷' && nameOverwrite.checked === false, 'existing 姓名 is not overwritten by default');
  assert(nameOverwrite.note.includes('会覆盖'), 'preview warns that 姓名 will be overwritten');
  await capture(cdp, 'options-import.png');

  await pageEval(cdp, `(function(){
    const rows = Array.from(document.querySelectorAll('.import-row'));
    const row = rows.find((candidate) => ((candidate.querySelector('.import-row-label') || {}).textContent || '').includes('姓名'));
    const checkbox = row.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);

  const duplicateAction = await pageEval(cdp, `(function(){
    const group = Array.from(document.querySelectorAll('.import-group')).find((node) => (node.textContent || '').includes('项目经历 1'));
    const select = group && group.querySelector('select');
    if (!select) return '';
    select.value = 'update';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value;
  })()`);
  assert(duplicateAction === 'update', 'duplicate project experience can be updated instead of skipped');

  console.log('\n[import save failure]');
  const importFailure = await pageEval(cdp, `(async function(){
    const originalSend = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = function (message) {
      if (message && message.type === 'RF_STORAGE_SAVE') return Promise.reject(new Error('simulated-import-write-failure'));
      return originalSend.apply(null, arguments);
    };
    document.querySelector('#btn-import-apply').click();
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const modalOpen = document.querySelector('#import-modal').hidden === false;
    const storedName = await new Promise((resolve) => {
      chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.name));
    });
    chrome.runtime.sendMessage = originalSend;
    return { modalOpen: modalOpen, storedName: storedName };
  })()`);
  assert(importFailure.modalOpen, 'import preview stays open when the save fails');
  assert(importFailure.storedName === '张三', 'failed import does not write partial data');
  await pageEval(cdp, `document.querySelector('#btn-import-apply').click()`);
  await waitFor(async () => {
    return pageEval(cdp, `document.querySelector('#import-modal').hidden === true`);
  }, 6000, 150);
  await sleep(700);
  const importedName = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.name)))`);
  assert(importedName === '李雷', 'confirmed import writes the selected 姓名');
  const importedPinyin = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => resolve(result.resumeFillerData.profile.basic.namePinyin)))`);
  assert(importedPinyin === 'Li Lei', 'import updates pinyin when the name changes');
  const importedCollections = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => {
    const profile = result.resumeFillerData.profile;
    resolve({
      education: profile.education.length,
      work: profile.work.length,
      projects: profile.projects.length,
      projectNames: profile.projects.map((item) => item.name),
      educationIds: profile.education.map((item) => item.id),
      workIds: profile.work.map((item) => item.id),
      projectIds: profile.projects.map((item) => item.id)
    });
  }))`);
  assert(importedCollections.education >= 2, 'import appends multiple education entries');
  assert(importedCollections.work >= 3, 'import appends multiple work entries');
  assert(importedCollections.projects >= 2 && importedCollections.projectNames.includes('智能客服系统'), 'import appends multiple project entries');
  assert(importedCollections.educationIds.every((id) => /^edu_/.test(id)), 'education entries persist stable ids');
  assert(importedCollections.workIds.every((id) => /^work_/.test(id)), 'work entries persist stable ids');
  assert(importedCollections.projectIds.every((id) => /^prj_/.test(id)), 'project entries persist stable ids');
  const updatedProjectDescription = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => {
    const project = result.resumeFillerData.profile.projects.find((item) => item.name === '校园二手交易平台');
    resolve(project ? project.description : '');
  }))`);
  assert(String(updatedProjectDescription || '').includes('FastAPI'), 'duplicate project experience updates existing fields');

  console.log('\n[add experience id stability]');
  await pageEval(cdp, `document.querySelector('#btn-add-education').click()`);
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);
  await sleep(200);
  const addedEducation = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => {
    const list = result.resumeFillerData.profile.education;
    const item = list[list.length - 1];
    resolve({ id: item.id, school: item.school, count: list.length });
  }))`);
  assert(/^edu_/.test(addedEducation.id), 'new education gets an id in the options page state');
  await pageEval(cdp, `(function(){
    const cards = Array.from(document.querySelectorAll('#education-list .repeat-card'));
    const input = cards[cards.length - 1].querySelector('input[data-path$=".school"]');
    input.value = 'ID稳定性大学';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await waitFor(async () => (await pageEval(cdp, `document.querySelector('#save-status').textContent`)) === '已保存', 6000, 100);
  const editedEducation = await pageEval(cdp, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => {
    const list = result.resumeFillerData.profile.education;
    const item = list[list.length - 1];
    resolve({ id: item.id, school: item.school, count: list.length });
  }))`);
  assert(editedEducation.id === addedEducation.id && editedEducation.school === 'ID稳定性大学', 'editing identity fields keeps the new experience id stable');

  cdp.close();
}

async function testReadFailure(extensionId) {
  console.log('\n[read failure read-only]');
  const target = await newPage('about:blank');
  const cdp = new CDP(target.webSocketDebuggerUrl, 'read-failure');
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(function(){
      try {
        const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
        let failed = false;
        chrome.storage.local.get = function (keys, callback) {
          if (!failed) {
            failed = true;
            return Promise.reject(new Error('simulated-read-failure'));
          }
          return originalGet(keys, callback);
        };
      } catch (error) {}
    })();`
  });
  await cdp.send('Page.navigate', { url: `chrome-extension://${extensionId}/options/options.html` });
  await waitReady(cdp, `document.readyState === 'complete' && !!document.querySelector('#storage-error')`, 10000);
  await sleep(300);
  const overlayVisible = await pageEval(cdp, `document.querySelector('#storage-error').hidden === false`);
  assert(overlayVisible, 'read failure shows a read-only storage error');
  const errorStatus = await pageEval(cdp, `document.querySelector('#save-status').textContent`);
  assert(errorStatus.includes('无法读取'), 'read failure blocks the saved status');
  await pageEval(cdp, `document.querySelector('#btn-retry-load').click()`);
  await waitReady(cdp, `document.querySelector('#storage-error').hidden === true`, 6000);
  const recoveredName = await pageEval(cdp, `document.querySelector('[data-path="basic.name"]').value`);
  assert(recoveredName === '李雷', 'retry load recovers editable data');
  cdp.close();
}

async function testPopupPage(extensionId) {
  console.log('\n[popup page]');
  const url = `chrome-extension://${extensionId}/popup/popup.html`;
  const target = await newPage(url);
  const cdp = new CDP(target.webSocketDebuggerUrl, 'popup');
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  cdp.on('Runtime.exceptionThrown', (params) => {
    pageErrors.push('popup exception: ' + JSON.stringify(params.exceptionDetails));
  });
  await waitFor(async () => pageEval(cdp, `document.readyState === 'complete' && !!document.querySelector('.popup')`), 8000);
  await sleep(350);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 640,
    deviceScaleFactor: 1,
    mobile: false
  });
  await sleep(100);
  const popupState = await pageEval(cdp, `(function(){
    return {
      header: (document.querySelector('.popup-brand strong') || {}).textContent || '',
      site: (document.querySelector('#site-host') || {}).textContent || '',
      text: document.body.innerText
    };
  })()`);
  assert(popupState.header === '简历填表助手' && popupState.site.length > 0, 'popup renders its header and current-site card');
  assert(popupState.text.includes('已填写') && popupState.text.includes('当前页'), 'popup shows filled-field and page-match summary');
  const actionCount = await pageEval(cdp, `document.querySelectorAll('.action').length`);
  assert(actionCount === 3, 'popup renders three actions');
  const popupToggleOff = await pageEval(cdp, `chrome.runtime.sendMessage({ type: 'RF_STORAGE_TOGGLE_DOMAIN', domain: 'popup-test.example', enabled: false })`);
  assert(popupToggleOff && popupToggleOff.ok, 'popup uses the serialized storage API to disable a site');
  const popupToggleOn = await pageEval(cdp, `chrome.runtime.sendMessage({ type: 'RF_STORAGE_TOGGLE_DOMAIN', domain: 'popup-test.example', enabled: true })`);
  assert(popupToggleOn && popupToggleOn.ok && popupToggleOn.revision > popupToggleOff.revision, 'popup toggle increments the shared revision');
  await capture(cdp, 'popup.png');
  cdp.close();
}

async function main() {
  console.log('ResumeFiller E2E test');
  console.log('CDP: ' + CDP_HTTP);
  console.log('URL: ' + TEST_URL);

  const swTarget = await waitForExtensionServiceWorker(12000);
  const extensionId = new URL(swTarget.url).hostname;
  console.log('extension id: ' + extensionId);
  assert(!!extensionId, 'extension service worker is running');

  const sw = new CDP(swTarget.webSocketDebuggerUrl, 'service-worker');
  await sw.ready;
  await sw.send('Runtime.enable');
  await seedStorage(sw);
  assert(true, 'seeded test profile into chrome.storage.local');
  sw.close();

  const pageTarget = await newPage(TEST_URL);
  const page = new CDP(pageTarget.webSocketDebuggerUrl, 'test-page');
  await page.ready;
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  page.on('Runtime.exceptionThrown', (params) => {
    pageErrors.push('page exception: ' + JSON.stringify(params.exceptionDetails));
  });
  page.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') pageErrors.push('console.error: ' + JSON.stringify(params.args));
  });

  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page, `document.readyState === 'complete' && document.documentElement.getAttribute('data-resume-filler-ready') === '1'`, 10000);
  assert(true, 'content script loaded on test page');

  // 1. Auto-open on an empty text field, choose 姓名.
  console.log('\n[auto-open + text fill]');
  await pageEval(page, FIELD_EXPR('#name'));
  await sleep(430);
  let panel = await pageEval(page, PANEL_STATE_EXPR);
  assert(panel && panel.open, 'clicking empty 姓名 field auto-opens the panel');
  assert(panel.items.some((item) => item.label.includes('姓名')), 'panel recommends 姓名');
  await capture(page, 'panel-name.png');
  await clickPanel(page, '姓名');
  assert((await valueOf(page, '#name')) === '张三', '姓名 fills into a native input');

  // 2. Auto pinyin variants.
  console.log('\n[pinyin variants]');
  await openPanelForField(page, '#name-pinyin');
  await clickPanel(page, '姓名拼音');
  assert((await valueOf(page, '#name-pinyin')) === 'Zhang San', '姓名拼音 fills the spaced form');
  await openPanelForField(page, '#name-pinyin-compact');
  await clickPanel(page, '姓名拼音');
  assert((await valueOf(page, '#name-pinyin-compact')) === 'zhangsan', '姓名拼音 adapts to a lowercase compact field');
  await openPanelForField(page, '#name-initials');
  await clickPanel(page, '姓名首字母');
  assert((await valueOf(page, '#name-initials')) === 'ZS', '姓名首字母 fills the initials field');

  // 3. React-like controlled input.
  console.log('\n[controlled input]');
  await openPanelForField(page, '#controlled-school');
  await clickPanel(page, '毕业院校');
  assert((await valueOf(page, '#controlled-school')) === '深圳大学', 'React-like controlled input keeps the filled value');
  assert((await pageEval(page, `document.querySelector('#controlled-state').textContent`)) === '深圳大学', 'controlled state updated to 深圳大学');

  // 3. Date and month inputs.
  console.log('\n[date fields]');
  await openPanelForField(page, '#birthday');
  await clickPanel(page, '出生日期');
  assert((await valueOf(page, '#birthday')) === '2002-05-18', 'date input fills YYYY-MM-DD');
  await openPanelForField(page, '#graduation');
  await clickPanel(page, '毕业时间');
  assert((await valueOf(page, '#graduation')) === '2025-06', 'month input fills YYYY-MM');
  await openPanelForField(page, '#birth-year');
  await clickPanel(page, '出生年份');
  assert((await valueOf(page, '#birth-year')) === '2002', 'derived 出生年份 fills split date fields');
  await openPanelForField(page, '#phone-code', { focusOnly: true });
  await clickPanel(page, '手机国家区号');
  assert((await valueOf(page, '#phone-code')) === '+86', 'derived 手机国家区号 fills country-code selects');

  // 4. Native select via floating trigger.
  console.log('\n[native select]');
  await openPanelForField(page, '#degree', { focusOnly: true });
  await clickPanel(page, '最高学历');
  assert((await valueOf(page, '#degree')) === '本科', 'native select chooses 本科');

  // 4. Ant Design-like custom select.
  console.log('\n[Ant Design-like custom select]');
  await openPanelForField(page, '#ant-degree', { focusOnly: true });
  await clickPanel(page, '最高学历');
  await sleep(450);
  const antText = await pageEval(page, `document.querySelector('#ant-degree .ant-select-selection-placeholder').textContent`);
  assert(antText === '本科', 'AntD-like custom select chooses 本科');

  // 5. Element-like custom select.
  console.log('\n[Element-like custom select]');
  await openPanelForField(page, '#el-city', { focusOnly: true });
  await clickPanel(page, '期望城市');
  await sleep(450);
  const elText = await pageEval(page, `document.querySelector('#el-city .el-select__placeholder').textContent`);
  assert(elText === '深圳', 'Element-like custom select chooses 深圳');

  // 6. File input.
  console.log('\n[file input]');
  await openPanelForField(page, '#resume', { focusOnly: true });
  const resumePanel = await pageEval(page, PANEL_STATE_EXPR);
  assert(resumePanel.items.length === 1 && resumePanel.items[0].label.includes('简历附件'), 'file field shows only the resume attachment');
  await clickPanel(page, '简历附件');
  await sleep(500);
  const fileName = await pageEval(page, `document.querySelector('#resume').files[0] && document.querySelector('#resume').files[0].name`);
  assert(fileName === 'resume.pdf', 'resume file is attached to the file input');

  // 7. Shadow DOM field.
  console.log('\n[shadow DOM]');
  await openPanelForField(page, '#shadow-host', { shadowHost: true });
  await clickPanel(page, '邮箱');
  const shadowEmail = await pageEval(page, `document.querySelector('#shadow-host').shadowRoot.querySelector('input').value`);
  assert(shadowEmail === 'zhangsan@example.com', 'Shadow DOM input fills from the panel');

  // 8. contenteditable.
  console.log('\n[contenteditable]');
  await openPanelForField(page, '#strengths');
  await clickPanel(page, '你的优势');
  const editorText = await pageEval(page, `document.querySelector('#strengths').textContent`);
  assert(editorText.includes('学习能力强'), 'contenteditable editor receives the answer');

  // 9. Dynamic SPA field.
  console.log('\n[dynamic field]');
  await pageEval(page, `document.querySelector('#btn-add-field').click()`);
  await sleep(250);
  await openPanelForField(page, '#dynamic-industry-1');
  await clickPanel(page, '期望行业');
  assert((await valueOf(page, '#dynamic-industry-1')) === '互联网', 'dynamic SPA field fills correctly');

  // 10. iframe (same-origin).
  console.log('\n[iframe]');
  await waitFor(async () => {
    return pageEval(page, `(function(){const f=document.querySelector('iframe.frame');return !!(f && f.contentDocument && f.contentDocument.documentElement.getAttribute('data-resume-filler-ready')==='1');})()`);
  }, 10000, 200);
  await openPanelForField(page, '#frame-name', { iframe: true });
  const iframePanel = await pageEval(page, IFRAME_PANEL_STATE_EXPR);
  assert(iframePanel.open, 'panel opens inside same-origin iframe');
  await clickPanel(page, '姓名', { iframe: true });
  const frameName = await pageEval(page, `document.querySelector('iframe.frame').contentDocument.querySelector('#frame-name').value`);
  assert(frameName === '张三', 'iframe field fills correctly');

  // Final visual state: form filled, open name panel for a clean screenshot.
  await pageEval(page, `window.scrollTo(0, 0)`);
  await openPanelForField(page, '#email');
  const emailPanel = await pageEval(page, PANEL_STATE_EXPR);
  assert(emailPanel.items[0] && emailPanel.items[0].label === '邮箱', 'email field recommends 邮箱 first');
  await capture(page, 'panel-email.png');

  // 11. Per-site learning persists after a reload.
  console.log('\n[learning]');
  await sleep(700);
  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page, `document.readyState === 'complete' && document.documentElement.getAttribute('data-resume-filler-ready') === '1'`, 10000);
  await openPanelForField(page, '#name');
  const learnedBadge = await pageEval(page, `(function(){
    const host = document.querySelector('#resume-filler-root');
    if (!host || !host.shadowRoot) return null;
    const item = Array.from(host.shadowRoot.querySelectorAll('.rf-item')).find((candidate) => ((candidate.querySelector('.rf-item-label') || {}).textContent || '').includes('姓名'));
    return item ? ((item.querySelector('.rf-badge') || {}).textContent || '') : null;
  })()`);
  assert(learnedBadge === '已记住', 'learned field mapping shows 已记住 after reload');

  // 12. Fill-page shortcut (Alt+Shift+G).
  console.log('\n[fill page preview + undo]');
  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page, `document.readyState === 'complete' && document.documentElement.getAttribute('data-resume-filler-ready') === '1'`, 10000);
  await pageEval(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'G', code: 'KeyG', altKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
  await waitFor(async () => {
    const modal = await pageEval(page, MODAL_STATE_EXPR);
    return modal.open ? modal : null;
  }, 4000, 100);
  const fillPreview = await pageEval(page, MODAL_STATE_EXPR);
  assert(fillPreview.open, 'fill-page shortcut opens a preview instead of filling immediately');
  assert(fillPreview.rows.some((row) => row.label.includes('姓名')), 'fill preview lists 姓名');
  assert(fillPreview.rows.some((row) => row.label.includes('手机')), 'fill preview lists 手机');
  assert(fillPreview.rows.some((row) => row.label.includes('邮箱')), 'fill preview lists 邮箱');
  assert(fillPreview.rows.some((row) => row.checked), 'high-confidence preview rows are checked by default');
  assert((await valueOf(page, '#name')) === '', 'preview does not fill before confirmation');
  await capture(page, 'fill-preview.png');
  await pageEval(page, clickModalButtonExpr('填入选中项'));
  await waitFor(async () => {
    const modal = await pageEval(page, MODAL_STATE_EXPR);
    return modal.open && modal.stats.length ? modal : null;
  }, 6000, 120);
  const fillResult = await pageEval(page, MODAL_STATE_EXPR);
  assert(fillResult.stats[0] && Number(fillResult.stats[0]) > 0, 'fill result reports filled fields');
  assert(fillResult.stats.length === 3, 'fill result reports filled / manual / skipped summary');
  await capture(page, 'fill-result.png');
  assert((await valueOf(page, '#name')) === '张三', 'confirmed preview fills 姓名');
  assert((await valueOf(page, '#phone')) === '13800138000', 'confirmed preview fills 手机');
  assert((await valueOf(page, '#email')) === 'zhangsan@example.com', 'confirmed preview fills 邮箱');
  await pageEval(page, clickModalButtonExpr('撤销全部'));
  await sleep(500);
  assert((await valueOf(page, '#name')) === '', 'undo all clears the filled 姓名');
  assert((await pageEval(page, `document.querySelector('#resume-filler-root').shadowRoot.querySelector('.rf-modal').hidden`)) === true, 'undo all closes the result modal');

  // 13. Attachment picker: only the resume upload should be preselected.
  console.log('\n[attachment picker]');
  await pageEval(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', code: 'KeyA', altKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
  await waitFor(async () => {
    const modal = await pageEval(page, MODAL_STATE_EXPR);
    return modal.open ? modal : null;
  }, 4000, 100);
  const attachPreview = await pageEval(page, MODAL_STATE_EXPR);
  assert(attachPreview.open, 'attachment shortcut opens a target picker');
  const resumeRow = attachPreview.rows.find((row) => row.label.includes('简历附件'));
  const avatarRow = attachPreview.rows.find((row) => row.label.includes('头像'));
  const portfolioRow = attachPreview.rows.find((row) => row.label.includes('作品集'));
  assert(!!resumeRow && resumeRow.checked, 'resume upload target is preselected');
  assert(!!avatarRow && !avatarRow.checked, 'avatar upload target is not preselected');
  assert(!!portfolioRow && !portfolioRow.checked, 'portfolio upload target is not preselected');
  await pageEval(page, clickModalButtonExpr('填入选中框'));
  await waitFor(async () => {
    const modal = await pageEval(page, MODAL_STATE_EXPR);
    return modal.open && modal.stats.length ? modal : null;
  }, 5000, 120);
  const resumeName = await pageEval(page, `document.querySelector('#resume').files[0] && document.querySelector('#resume').files[0].name`);
  const avatarCount = await pageEval(page, `document.querySelector('#avatar').files.length`);
  const portfolioCount = await pageEval(page, `document.querySelector('#portfolio').files.length`);
  assert(resumeName === 'resume.pdf', 'attachment picker writes the resume to the resume input');
  assert(avatarCount === 0, 'attachment picker does not write to the avatar input');
  assert(portfolioCount === 0, 'attachment picker does not write to the portfolio input');
  await pageEval(page, clickModalButtonExpr('关闭'));

  // 14. Site disable / enable through storage (the same path the popup uses).
  console.log('\n[site toggle]');
  const workerTarget = await waitForExtensionServiceWorker(10000);
  const toggleWorker = new CDP(workerTarget.webSocketDebuggerUrl, 'toggle-worker');
  await toggleWorker.ready;
  await toggleWorker.send('Runtime.enable');
  async function setSiteEnabled(enabled) {
    return evaluate(toggleWorker, `toggleDomain({ domain: '127.0.0.1', enabled: ${enabled ? 'true' : 'false'} })`);
  }
  const disableResult = await setSiteEnabled(false);
  assert(disableResult && disableResult.ok, 'site toggle uses the serialized storage API');
  await waitFor(async () => (await pageEval(page, `document.documentElement.getAttribute('data-resume-filler-enabled')`)) === '0', 5000, 100);
  assert(true, 'disabling a site unmounts the panel host');
  await setSiteEnabled(true);
  await waitFor(async () => (await pageEval(page, `document.documentElement.getAttribute('data-resume-filler-enabled')`)) === '1', 5000, 100);
  assert(!!(await pageEval(page, `!!document.querySelector('#resume-filler-root')`)), 're-enabling a site mounts the panel host again');
  toggleWorker.close();

  console.log('\n[mapping delta after reset]');
  const mappingWorkerTarget = await waitForExtensionServiceWorker(10000);
  const mappingWorker = new CDP(mappingWorkerTarget.webSocketDebuggerUrl, 'mapping-worker');
  await mappingWorker.ready;
  await mappingWorker.send('Runtime.enable');
  const hadEmailMapping = await evaluate(mappingWorker, `(async function () {
    const stored = await chrome.storage.local.get('resumeFillerData');
    const maps = stored.resumeFillerData.mappings || {};
    return Object.keys(maps).some((domain) => Object.values(maps[domain] || {}).indexOf('basic.email') >= 0);
  })()`);
  assert(hadEmailMapping, 'field memory contains the learned email mapping before reset');
  const resetResult = await evaluate(mappingWorker, `(async function () {
    const stored = await chrome.storage.local.get(['resumeFillerData', 'resumeFillerRevision']);
    const data = RFShared.loadData(stored.resumeFillerData);
    data.mappings = {};
    data.recent = [];
    return saveFull({ data: data, expectedRevision: Number(stored.resumeFillerRevision || 0), force: true });
  })()`);
  assert(resetResult && resetResult.ok, 'mapping reset writes through the storage queue');
  await openPanelForField(page, '#city');
  await clickPanel(page, '城市');
  await sleep(1200);
  const mappingAfterReset = await evaluate(mappingWorker, `(async function () {
    const stored = await chrome.storage.local.get('resumeFillerData');
    const maps = stored.resumeFillerData.mappings || {};
    const values = [];
    for (const domain of Object.keys(maps)) values.push.apply(values, Object.values(maps[domain] || {}));
    return values;
  })()`);
  assert(mappingAfterReset.indexOf('basic.city') >= 0, 'new field memory is merged after reset');
  assert(mappingAfterReset.indexOf('basic.email') < 0, 'stale content page cannot resurrect cleared mappings');
  mappingWorker.close();

  // Options page.
  await testOptionsPage(extensionId);

  // Read failure should be read-only, then recover on retry.
  await testReadFailure(extensionId);

  // Popup page.
  await testPopupPage(extensionId);

  // Closed shadow root smoke test (the default production mode).
  console.log('\n[closed shadow root]');
  const closedWorkerTarget = await waitForExtensionServiceWorker(10000);
  const closedWorker = new CDP(closedWorkerTarget.webSocketDebuggerUrl, 'closed-worker');
  await closedWorker.ready;
  await closedWorker.send('Runtime.enable');
  await evaluate(closedWorker, `new Promise((resolve) => chrome.storage.local.get('resumeFillerData', (result) => {
    const data = result.resumeFillerData;
    data.settings.debugOpenShadow = false;
    data.settings.autoOpen = true;
    chrome.storage.local.set({resumeFillerData: data}, () => resolve(true));
  }))`);
  closedWorker.close();
  // The test page was backgrounded by the options/popup targets; activate it
  // again so the renderer paints the closed-shadow panel for the screenshot.
  await fetch(CDP_HTTP + '/json/activate/' + encodeURIComponent(pageTarget.id));
  await sleep(150);
  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page, `document.readyState === 'complete' && document.documentElement.getAttribute('data-resume-filler-ready') === '1'`, 10000);
  await pageEval(page, FIELD_EXPR('#name'));
  await sleep(500);
  const closedInfo = await pageEval(page, `(function(){
    const host = document.querySelector('#resume-filler-root');
    return { exists: !!host, shadowRoot: host ? host.shadowRoot : 'missing' };
  })()`);
  assert(closedInfo.exists && closedInfo.shadowRoot === null, 'default mode uses a closed shadow root (panel DOM is not exposed)');
  await capture(page, 'panel-closed-shadow.png');

  if (pageErrors.length) {
    console.log('\nPage/runtime errors observed:');
    for (const error of pageErrors) console.log(' - ' + error);
    recordFail('page/runtime errors observed (' + pageErrors.length + ')');
  } else {
    assert(true, 'no page/runtime errors observed');
  }

  const failed = results.filter((item) => !item.ok);
  console.log('\nResult: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed');
  if (failed.length) {
    for (const item of failed) console.error('FAIL: ' + item.message);
  }
  page.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('\nFATAL: ' + error.stack);
  process.exit(1);
});
