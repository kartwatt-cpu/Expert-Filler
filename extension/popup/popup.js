/* ResumeFiller popup */
(function () {
  'use strict';

  const RF = globalThis.RFShared;
  const STATE = {
    tab: null,
    data: null,
    hostname: '',
    supported: false,
    enabled: false,
    status: null,
    busy: false
  };

  function $(selector) {
    return document.querySelector(selector);
  }

  function showMessage(text) {
    const node = $('#message');
    if (!node) return;
    if (!text) {
      node.hidden = true;
      node.textContent = '';
      return;
    }
    node.hidden = false;
    node.textContent = text;
  }

  function sendToTab(message) {
    return new Promise(function (resolve, reject) {
      if (!STATE.tab || !STATE.tab.id) {
        reject(new Error('no active tab'));
        return;
      }
      chrome.tabs.sendMessage(STATE.tab.id, message, function (response) {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function countProfileEntries() {
    if (!STATE.data) return 0;
    const profile = STATE.data.profile || {};
    const basic = profile.basic || {};
    let count = 0;
    const basicKeys = ['name', 'phone', 'email', 'gender', 'birthday', 'city', 'province', 'address', 'idNumber', 'wechat', 'github', 'website'];
    for (const key of basicKeys) {
      if (String(basic[key] || '').trim()) count += 1;
    }
    for (const raw of profile.education || []) {
      const item = raw || {};
      for (const key of ['school', 'degree', 'major', 'startDate', 'endDate']) {
        if (String(item[key] || '').trim()) count += 1;
      }
    }
    for (const raw of profile.work || []) {
      const item = raw || {};
      for (const key of ['company', 'title', 'startDate', 'endDate', 'description']) {
        if (String(item[key] || '').trim()) count += 1;
      }
    }
    for (const raw of profile.projects || []) {
      const item = raw || {};
      for (const key of ['name', 'role', 'description']) {
        if (String(item[key] || '').trim()) count += 1;
      }
    }
    const intention = profile.intention || {};
    for (const key of Object.keys(intention)) {
      if (String(intention[key] || '').trim()) count += 1;
    }
    for (const raw of profile.qa || []) {
      const item = raw || {};
      if (String(item.answer || '').trim()) count += 1;
    }
    if (profile.attachments && profile.attachments.resume) count += 1;
    return count;
  }

  function hasResume() {
    return !!(STATE.data && STATE.data.profile && STATE.data.profile.attachments && STATE.data.profile.attachments.resume);
  }

  function render() {
    const host = $('#site-host');
    const status = $('#site-status');
    const toggle = $('#toggle-site');
    const count = $('#entry-count');
    const resume = $('#resume-state');
    const pageMatch = $('#page-match');
    if (!host || !status || !toggle) return;

    host.textContent = STATE.hostname || '当前页面';
    status.classList.remove('is-on', 'is-off');

    if (!STATE.supported) {
      status.textContent = '此页面不支持填表';
      toggle.checked = false;
      toggle.disabled = true;
    } else if (STATE.enabled) {
      status.textContent = '已在此站点启用';
      status.classList.add('is-on');
      toggle.checked = true;
      toggle.disabled = false;
    } else {
      status.textContent = '已在此站点关闭';
      status.classList.add('is-off');
      toggle.checked = false;
      toggle.disabled = false;
    }

    const total = STATE.status && typeof STATE.status.entryCount === 'number'
      ? STATE.status.entryCount
      : countProfileEntries();
    if (count) count.textContent = String(total);
    if (pageMatch) {
      if (!STATE.supported) pageMatch.textContent = '当前页不可用';
      else if (STATE.status && typeof STATE.status.pageMatchCount === 'number') {
        pageMatch.textContent = '当前页可匹配 ' + STATE.status.pageMatchCount + ' 项';
      } else {
        pageMatch.textContent = '当前页匹配待检测';
      }
    }
    if (resume) {
      const ready = STATE.status ? STATE.status.hasResume : hasResume();
      resume.textContent = ready ? '简历附件已就绪' : '暂无简历附件';
    }

    const disabled = !STATE.supported || !STATE.enabled;
    $('#btn-open-panel').disabled = disabled;
    $('#btn-fill-page').disabled = disabled;
    $('#btn-attach-resume').disabled = disabled || !(STATE.status ? STATE.status.hasResume : hasResume());

    const missing = STATE.status && Array.isArray(STATE.status.missingKeyFields)
      ? STATE.status.missingKeyFields
      : [];
    if (!STATE.supported) {
      showMessage('Chrome 内部页面、扩展商店和新标签页无法运行填表助手，请在普通招聘网页中使用。');
    } else if (!total) {
      showMessage('资料库还是空的，先打开资料库填写姓名、手机、邮箱等信息。');
    } else if (missing.length) {
      showMessage('还缺常用资料：' + missing.join('、') + '。补齐后匹配会更准。');
    } else if (STATE.status && STATE.status.pageMatchCount === 0) {
      showMessage('当前页没有待填的空白字段，或没有识别到可匹配项；也可以直接点击输入框手动选择。');
    } else {
      showMessage('');
    }
  }

  async function refreshStatus() {
    if (!STATE.supported) {
      STATE.status = null;
      return;
    }
    try {
      const result = await sendToTab({ type: 'RF_GET_STATUS' });
      if (result && result.ok) STATE.status = result;
    } catch (error) {
      STATE.status = null;
    }
  }

  async function toggleSite(checked) {
    if (!STATE.supported || STATE.busy) return;
    STATE.busy = true;
    const hostname = STATE.hostname;
    try {
      const result = await chrome.runtime.sendMessage({
        type: 'RF_STORAGE_TOGGLE_DOMAIN',
        domain: hostname,
        enabled: checked
      });
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : 'storage-toggle-failed');
      if (STATE.data && STATE.data.settings && Array.isArray(result.disabledDomains)) {
        STATE.data.settings.disabledDomains = result.disabledDomains;
      }
      STATE.enabled = checked;
      await sendToTab({ type: 'RF_RELOAD' });
      showMessage('');
    } catch (error) {
      showMessage('设置未保存，请确认扩展仍有存储权限');
    } finally {
      STATE.busy = false;
      render();
    }
  }

  async function openPanel() {
    showMessage('');
    try {
      const result = await sendToTab({ type: 'RF_OPEN_PANEL' });
      if (result && result.ok) {
        window.close();
      } else {
        showMessage('请先在页面里点击一个输入框，再打开资料面板。');
      }
    } catch (error) {
      showMessage('当前页面还没有加载填表助手，请刷新页面后重试。');
    }
  }

  async function fillPage() {
    showMessage('');
    const button = $('#btn-fill-page');
    if (button) button.disabled = true;
    try {
      const result = await sendToTab({ type: 'RF_FILL_PAGE' });
      if (result && result.ok) {
        window.close();
      } else {
        showMessage((result && result.message) || '没有找到可填充的字段。');
      }
    } catch (error) {
      showMessage('当前页面还没有加载填表助手，请刷新页面后重试。');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function attachResume() {
    showMessage('');
    try {
      const result = await sendToTab({ type: 'RF_ATTACH_RESUME' });
      if (result && result.ok) {
        window.close();
      } else {
        showMessage((result && result.message) || '没有找到文件上传框。');
      }
    } catch (error) {
      showMessage('当前页面还没有加载填表助手，请刷新页面后重试。');
    }
  }

  function openOptions() {
    chrome.runtime.openOptionsPage();
    window.close();
  }

  function bindEvents() {
    $('#toggle-site').addEventListener('change', function (event) {
      toggleSite(event.target.checked);
    });
    $('#btn-open-panel').addEventListener('click', openPanel);
    $('#btn-fill-page').addEventListener('click', fillPage);
    $('#btn-attach-resume').addEventListener('click', attachResume);
    $('#btn-options').addEventListener('click', openOptions);
    $('#btn-options-2').addEventListener('click', openOptions);
  }

  async function init() {
    bindEvents();
    try {
      const manifest = chrome.runtime.getManifest();
      const version = $('#version-label');
      if (version) version.textContent = 'v' + manifest.version;
    } catch (error) {
      /* ignore */
    }

    try {
      const stored = await chrome.storage.local.get(RF.STORAGE_KEY);
      STATE.data = RF.loadData(stored[RF.STORAGE_KEY]);
    } catch (error) {
      STATE.data = RF.defaultData();
    }

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      STATE.tab = tabs && tabs[0] ? tabs[0] : null;
      const url = STATE.tab && STATE.tab.url ? STATE.tab.url : '';
      if (url) {
        const parsed = new URL(url);
        STATE.hostname = parsed.hostname;
        STATE.supported = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      }
    } catch (error) {
      STATE.supported = false;
    }

    STATE.enabled = STATE.supported && !RF.isDomainDisabled(STATE.hostname, STATE.data.settings);
    await refreshStatus();
    render();
  }

  init();
})();
