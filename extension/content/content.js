/*
 * ResumeFiller content orchestrator.
 * Runs in every frame (all_frames: true) and coordinates field discovery,
 * matching, UI, filling and per-site learning.
 */
(function () {
  'use strict';

  const RF = globalThis.RFShared;
  const Matcher = globalThis.RFMatcher;
  const Filler = globalThis.RFFiller;
  const UI = globalThis.RFUI;

  if (!RF || !Matcher || !Filler || !UI) return;

  const STATE = {
    data: null,
    entries: [],
    enabled: false,
    loaded: false,
    lastField: null,
    panelField: null,
    autoOpenTimer: null,
    autoOpenAttempted: new WeakSet(),
    dismissedField: null,
    triggerTimer: null,
    lastPointerAt: 0,
    pageListenersAttached: false
  };

  let mappingBaseline = { mappings: {}, recent: [] };

  function setMappingBaseline(data) {
    mappingBaseline = {
      mappings: RF.clone((data && data.mappings) || {}),
      recent: ((data && data.recent) || []).slice()
    };
  }

  function collectMappingDelta() {
    const mappings = STATE.data && STATE.data.mappings ? STATE.data.mappings : {};
    const delta = {};
    let count = 0;
    for (const domain of Object.keys(mappings)) {
      const current = mappings[domain] || {};
      const baseline = (mappingBaseline.mappings && mappingBaseline.mappings[domain]) || {};
      for (const key of Object.keys(current)) {
        if (current[key] !== baseline[key]) {
          if (!delta[domain]) delta[domain] = {};
          delta[domain][key] = current[key];
          count += 1;
        }
      }
    }
    const recent = ((STATE.data && STATE.data.recent) || []).filter(function (id) {
      return mappingBaseline.recent.indexOf(id) < 0;
    });
    if (!count && !recent.length) return null;
    return { mappings: delta, recent: recent };
  }

  const persistData = RF.debounce(async function () {
    if (!STATE.data) return;
    const delta = collectMappingDelta();
    if (!delta) return;
    try {
      // All writes go through the service worker's serialized storage queue.
      // Send only the mappings/recent entries learned since the last sync, so
      // a stale tab cannot resurrect mappings cleared by another page.
      const result = await chrome.runtime.sendMessage({
        type: 'RF_STORAGE_MERGE_MAPPINGS',
        mappings: delta.mappings,
        recent: delta.recent
      });
      if (!result || !result.ok) throw new Error(result && result.error ? result.error : 'storage-merge-failed');
      const stored = await chrome.storage.local.get(RF.STORAGE_KEY);
      const latest = RF.loadData(stored[RF.STORAGE_KEY]);
      STATE.data = latest;
      STATE.entries = Matcher.buildEntries(latest);
      setMappingBaseline(latest);
    } catch (error) {
      console.warn('[ResumeFiller] failed to persist learned mappings', error);
    }
  }, 350);

  function isSupportedPage() {
    const protocol = location.protocol;
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    const type = String(document.contentType || '').toLowerCase();
    if (type && type.indexOf('html') < 0 && type.indexOf('xml') < 0 && type.indexOf('text/plain') < 0) {
      return false;
    }
    return true;
  }

  function isEventFromUI(event) {
    const path = event.composedPath ? event.composedPath() : [];
    return path.some(function (node) {
      return node && node.nodeType === 1 && node.hasAttribute && node.hasAttribute('data-resume-filler-root');
    });
  }

  function deepActiveElement() {
    let active = document.activeElement;
    let guard = 0;
    while (active && active.shadowRoot && active.shadowRoot.activeElement && guard < 8) {
      active = active.shadowRoot.activeElement;
      guard += 1;
    }
    return active;
  }

  function resolveFieldFromEvent(event) {
    const path = event.composedPath ? event.composedPath() : [event.target];
    for (const node of path) {
      if (!node || node.nodeType !== 1) continue;
      if (node.hasAttribute && node.hasAttribute('data-resume-filler-root')) return null;
      if (node === document.documentElement || node === document.body) continue;
      const tag = node.tagName;
      if (tag === 'OPTION') {
        const select = node.closest('select');
        if (select) {
          const field = Matcher.describeField(select);
          if (field) return field;
        }
        continue;
      }
      if (tag === 'LABEL') {
        const field = Matcher.describeField(node);
        if (field) return field;
      }
      const label = node.closest && node.closest('label');
      if (label) {
        const field = Matcher.describeField(label);
        if (field) return field;
      }
      const custom = node.closest && node.closest('[role="combobox"],[aria-haspopup="listbox"],.ant-select,.el-select,.ivu-select,.arco-select,.semi-select,.MuiSelect-root,.select2-container,.chosen-container,.multiselect,.vs__dropdown-toggle');
      if (custom) {
        const field = Matcher.describeField(custom);
        if (field) return field;
      }
      const field = Matcher.describeField(node);
      if (field) return field;
    }
    return null;
  }

  function resolveActiveField() {
    const active = deepActiveElement();
    if (active && active !== document.body && active !== document.documentElement) {
      if (active.hasAttribute && active.hasAttribute('data-resume-filler-root')) {
        return STATE.panelField || STATE.lastField;
      }
      const field = Matcher.describeField(active);
      if (field) return field;
    }
    if (STATE.lastField && STATE.lastField.el && STATE.lastField.el.isConnected) return STATE.lastField;
    return null;
  }

  function isFieldEmpty(field) {
    if (!field || !field.el) return true;
    if (field.kind === 'contenteditable') {
      return !String(field.el.textContent || '').trim();
    }
    if (field.kind === 'text' || field.kind === 'textarea') {
      return !String(field.el.value || '').trim();
    }
    return false;
  }

  function shouldAutoOpen(field) {
    if (!STATE.enabled || !STATE.data) return false;
    if (!field || !field.el || !field.el.isConnected) return false;
    if (!STATE.data.settings.autoOpen) return false;
    if (field.isLoginField || field.isSearchField || field.isCaptchaField) return false;
    if (field.readonly) return false;
    if (field.kind !== 'text' && field.kind !== 'textarea' && field.kind !== 'contenteditable') return false;
    if (!isFieldEmpty(field)) return false;
    if (STATE.autoOpenAttempted.has(field.el)) return false;
    if (STATE.dismissedField === field.el) return false;
    return true;
  }

  function clearAutoOpenTimer() {
    if (STATE.autoOpenTimer) {
      clearTimeout(STATE.autoOpenTimer);
      STATE.autoOpenTimer = null;
    }
  }

  function scheduleAutoOpen(field) {
    if (!shouldAutoOpen(field)) return;
    clearAutoOpenTimer();
    STATE.autoOpenTimer = setTimeout(function () {
      STATE.autoOpenTimer = null;
      if (!STATE.enabled || UI.isPanelOpen()) return;
      if (!field.el || !field.el.isConnected) return;
      if (!isFieldEmpty(field)) return;
      const active = deepActiveElement();
      if (active !== field.el && !(field.el.contains && field.el.contains(active))) return;
      STATE.autoOpenAttempted.add(field.el);
      openPanelForField(field, false);
    }, 190);
  }

  function showTriggerFor(field) {
    if (!STATE.enabled || !STATE.data) return;
    if (!STATE.data.settings.showTrigger) {
      UI.hideTrigger();
      return;
    }
    if (field.isLoginField && STATE.data.settings.skipLoginForms) {
      UI.hideTrigger();
      return;
    }
    UI.showTrigger(field, function () {
      openPanelForField(field, true);
    });
  }

  function considerField(field, options) {
    if (!STATE.enabled || !field) return;
    const opts = options || {};
    STATE.lastField = field;
    if (STATE.dismissedField && STATE.dismissedField !== field.el) STATE.dismissedField = null;
    if (UI.isPanelOpen()) {
      const openField = UI.getOpenField();
      if (openField && openField.el !== field.el) {
        UI.closePanel({ restoreFocus: false });
      }
    }
    showTriggerFor(field);
    if (opts.autoOpen) scheduleAutoOpen(field);
  }

  function onPointerDown(event) {
    if (!STATE.enabled) return;
    if (isEventFromUI(event)) return;
    STATE.lastPointerAt = Date.now();
    const field = resolveFieldFromEvent(event);
    if (UI.isPanelOpen()) {
      const openField = UI.getOpenField();
      if (openField && field && openField.el === field.el) {
        return;
      }
      if (openField) {
        const target = event.target;
        const withinField = (openField.el && openField.el.contains(target)) ||
          (openField.anchorEl && openField.anchorEl.contains && openField.anchorEl.contains(target));
        if (!withinField) UI.closePanel({ restoreFocus: false });
      }
    }
    if (!field) return;
    considerField(field, { autoOpen: true });
  }

  function onFocusIn(event) {
    if (!STATE.enabled) return;
    if (isEventFromUI(event)) return;
    const field = resolveFieldFromEvent(event);
    if (!field) return;
    considerField(field, { autoOpen: false });
  }

  function onClick(event) {
    if (!STATE.enabled) return;
    if (isEventFromUI(event)) return;
    const field = resolveFieldFromEvent(event);
    if (!field) {
      if (UI.isPanelOpen() && !UI.isFocusInside()) UI.closePanel({ restoreFocus: false });
      return;
    }
    if (!UI.isPanelOpen()) showTriggerFor(field);
  }

  function onInput(event) {
    if (!STATE.enabled) return;
    if (isEventFromUI(event)) return;
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    if (STATE.autoOpenTimer) {
      const field = STATE.lastField;
      if (!field || field.el === target || (field.el.contains && field.el.contains(target))) clearAutoOpenTimer();
    }
    if (UI.isPanelOpen()) {
      const field = UI.getOpenField();
      if (field && (field.el === target || (field.el.contains && field.el.contains(target)))) {
        UI.closePanel({ restoreFocus: false });
      }
    }
  }

  function onKeyDown(event) {
    if (!STATE.enabled) return;
    if (isEventFromUI(event)) return;
    const isShortcut = event.altKey && event.shiftKey && (event.code === 'KeyF' || event.key === 'F' || event.key === 'f');
    if (isShortcut) {
      event.preventDefault();
      event.stopPropagation();
      const field = resolveActiveField();
      if (field) {
        openPanelForField(field, true);
      } else {
        UI.mount();
        UI.showToast('请先点击一个输入框，再按 Alt+Shift+F');
      }
      return;
    }
    const isFillPageShortcut = event.altKey && event.shiftKey && (event.code === 'KeyG' || event.key === 'G' || event.key === 'g');
    if (isFillPageShortcut) {
      event.preventDefault();
      event.stopPropagation();
      previewFillPage().catch(function (error) {
        UI.showToast('填充失败：' + (error && error.message ? error.message : '未知错误'));
      });
      return;
    }
    const isAttachShortcut = event.altKey && event.shiftKey && (event.code === 'KeyA' || event.key === 'A' || event.key === 'a');
    if (isAttachShortcut) {
      event.preventDefault();
      event.stopPropagation();
      previewAttachResume().catch(function (error) {
        UI.showToast('附件填入失败：' + (error && error.message ? error.message : '未知错误'));
      });
      return;
    }
    if (UI.isPanelOpen() && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const field = UI.getOpenField();
      if (field && field.el) STATE.dismissedField = field.el;
      UI.closePanel({ restoreFocus: true });
      if (field) showTriggerFor(field);
    }
  }

  function onFocusOut() {
    if (!STATE.enabled) return;
    setTimeout(function () {
      if (!STATE.enabled) return;
      if (UI.isFocusInside()) return;
      const active = deepActiveElement();
      const field = STATE.lastField;
      if (field && field.el && (field.el === active || (field.el.contains && field.el.contains(active)))) return;
      if (UI.isPanelOpen() && !UI.isFocusInside()) UI.closePanel({ restoreFocus: false });
      UI.hideTrigger();
    }, 170);
  }

  function onScrollOrResize() {
    if (!STATE.enabled) return;
    UI.reposition();
  }

  function openOptions() {
    try {
      chrome.runtime.sendMessage({ type: 'RF_OPEN_OPTIONS' });
    } catch (error) {
      UI.showToast('请点击浏览器工具栏里的扩展图标，再打开资料库');
    }
  }

  function openPanelForField(field, focusSearch) {
    if (!STATE.enabled || !STATE.data || !field) return;
    if (!field.el || !field.el.isConnected) return;
    STATE.panelField = field;
    clearAutoOpenTimer();

    let entries = STATE.entries;
    if (field.kind === 'file') {
      entries = entries.filter(function (entry) {
        return entry.type === 'file';
      });
    }
    const recommendations = Matcher.getRecommendations(entries, field, STATE.data);
    const mappedId = Matcher.findMapping(STATE.data, field);

    UI.openPanel({
      field: field,
      entries: entries,
      recommended: recommendations.recommended,
      mappedId: mappedId,
      searchFn: function (query) {
        return Matcher.searchEntries(entries, query);
      },
      focusSearch: !!focusSearch,
      onPick: function (entry, pickedField) {
        handlePick(entry, pickedField || field);
      },
      onOpenOptions: openOptions,
      onClose: function () {
        STATE.panelField = null;
      }
    });
  }

  async function handlePick(entry, field) {
    if (!entry || !field) return;
    const result = await Filler.fill(field, entry);
    if (result.ok) {
      UI.flash(field.anchorEl || field.el);
      if (STATE.data.settings.learnMappings) {
        Matcher.learnMapping(STATE.data, field, entry.id);
        persistData();
      }
      UI.showToast(result.message, result.undo ? {
        undo: function () {
          Filler.undo(result.undo);
          UI.showToast('已撤销填入');
        }
      } : undefined);
    } else {
      UI.showToast(result.message || '填入失败，请手动填写');
    }
  }

  function countFilledEntries() {
    const ignored = new Set(['basic.country', 'basic.nationality']);
    return STATE.entries.filter(function (entry) {
      return entry.value && !ignored.has(entry.id) && (entry.type !== 'file' || entry.file);
    }).length;
  }

  function getStatus() {
    const missingKeyFields = [];
    if (STATE.data && STATE.data.profile) {
      const basic = STATE.data.profile.basic || {};
      const resume = STATE.data.profile.attachments && STATE.data.profile.attachments.resume;
      if (!String(basic.name || '').trim()) missingKeyFields.push('姓名');
      if (!String(basic.phone || '').trim()) missingKeyFields.push('手机');
      if (!String(basic.email || '').trim()) missingKeyFields.push('邮箱');
      if (!resume) missingKeyFields.push('简历附件');
    }
    let pageMatchCount = 0;
    try {
      if (STATE.enabled && STATE.data) pageMatchCount = buildFillPlan().items.length;
    } catch (error) {
      pageMatchCount = 0;
    }
    return {
      ok: true,
      enabled: STATE.enabled,
      hostname: location.hostname,
      entryCount: countFilledEntries(),
      pageMatchCount: pageMatchCount,
      missingKeyFields: missingKeyFields,
      hasResume: !!(STATE.data && STATE.data.profile && STATE.data.profile.attachments && STATE.data.profile.attachments.resume)
    };
  }

  function fieldIsEmptyForFill(field) {
    if (field.kind === 'select') {
      return field.el.selectedIndex <= 0 && !String(field.el.value || '').trim();
    }
    return isFieldEmpty(field);
  }

  function buildFillPlan() {
    const nodes = Array.from(document.querySelectorAll('input,textarea,select,[contenteditable="true"]')).slice(0, 300);
    const items = [];
    const unmatched = [];
    let index = 0;
    for (const node of nodes) {
      const field = Matcher.describeField(node);
      if (!field) continue;
      if (field.isLoginField || field.isSearchField || field.isCaptchaField) continue;
      if (field.kind !== 'text' && field.kind !== 'textarea' && field.kind !== 'select') continue;
      if (!fieldIsEmptyForFill(field)) continue;
      const label = field.primaryLabel || field.labelText || ('字段 ' + (index + 1));
      const recommendations = Matcher.getRecommendations(STATE.entries, field, STATE.data);
      const top = recommendations.recommended[0];
      if (!top || top.score < 60) {
        if (label && unmatched.indexOf(label) < 0) unmatched.push(label);
        continue;
      }
      const high = top.score >= 80;
      items.push({
        id: 'fill_' + index,
        label: label,
        value: top.entry.sensitive ? RF.maskSensitive(top.entry.value) : RF.truncate(top.entry.value, 140),
        note: top.entry.sensitive ? '敏感信息已打码，填入的是真实值' : (high ? '匹配度较高' : '匹配度一般，建议核对'),
        badge: high ? '推荐' : '请确认',
        badgeTone: high ? 'good' : 'warn',
        checked: high,
        group: field.kind === 'select' ? '下拉字段' : '文本字段',
        field: field,
        entry: top.entry,
        score: top.score
      });
      index += 1;
    }
    return { items: items, unmatched: unmatched.slice(0, 30) };
  }

  async function previewFillPage() {
    if (!STATE.enabled || !STATE.data) return { ok: false, message: '扩展尚未加载完成' };
    if (UI.isPanelOpen()) UI.closePanel({ restoreFocus: false });
    UI.hideTrigger();
    const plan = buildFillPlan();
    if (!plan.items.length) {
      UI.showToast('没有找到足够确定的空白字段，可以点击输入框手动选择');
      UI.openFillResult({
        title: '没有可自动填充的字段',
        subtitle: '可以点击输入框手动选择，或先在资料库补充常用资料。',
        filled: 0,
        failed: [],
        unmatched: plan.unmatched,
        filledLabel: '已填入字段',
        manualLabel: '需手动检查'
      });
      return { ok: false, message: '没有找到足够确定的空白字段' };
    }
    UI.openFillPreview({
      title: '确认整页填充',
      subtitle: '找到 ' + plan.items.length + ' 个可填字段。取消勾选可跳过，填入后仍可整体撤销。',
      items: plan.items,
      onApply: function (chosen) {
        applyFillPlan(chosen, plan.unmatched, plan.items.length - chosen.length).catch(function (error) {
          UI.showToast('整页填充失败：' + (error && error.message ? error.message : '未知错误'));
        });
      },
      onCancel: function () {
        UI.showToast('已取消整页填充');
      }
    });
    return { ok: true, preview: true, count: plan.items.length };
  }

  async function applyFillPlan(chosen, unmatched, skipped) {
    let filled = 0;
    let learned = false;
    const failed = [];
    const snapshots = [];
    for (const item of chosen) {
      if (!item.field || !item.field.el || !item.field.el.isConnected) {
        failed.push(item.label + '：页面已经变化');
        continue;
      }
      const result = await Filler.fill(item.field, item.entry);
      if (result.ok) {
        filled += 1;
        if (result.undo) snapshots.push(result.undo);
        UI.flash(item.field.anchorEl || item.field.el);
        if (STATE.data.settings.learnMappings) {
          Matcher.learnMapping(STATE.data, item.field, item.entry.id);
          learned = true;
        }
        await new Promise(function (resolve) { setTimeout(resolve, 25); });
      } else {
        failed.push(item.label + '：' + (result.message || '填入失败'));
      }
    }
    if (learned) persistData();
    const undoAll = snapshots.length > 0 ? function () {
      for (let i = snapshots.length - 1; i >= 0; i -= 1) Filler.undo(snapshots[i]);
      UI.showToast('已撤销本次整页填充');
    } : null;
    UI.openFillResult({
      title: '填充完成，请检查',
      subtitle: '扩展只负责写入，最终提交仍由你本人确认。',
      filled: filled,
      failed: failed,
      unmatched: unmatched,
      skipped: skipped || 0,
      filledLabel: '已填入字段',
      manualLabel: '需手动检查',
      onUndo: undoAll
    });
    return { ok: true, filled: filled, failed: failed.length };
  }

  function fileTargetLabel(input, index, total) {
    const field = Matcher.describeField(input);
    let label = field ? (field.primaryLabel || field.labelText || '') : '';
    if (!label) {
      let labelNode = null;
      if (input.id) {
        try {
          labelNode = (input.getRootNode ? input.getRootNode() : document).querySelector('label[for="' + CSS.escape(input.id) + '"]');
        } catch (error) {
          labelNode = null;
        }
      }
      if (!labelNode && input.closest) labelNode = input.closest('label');
      if (labelNode) label = labelNode.innerText || labelNode.textContent || '';
    }
    if (!label) label = input.getAttribute('aria-label') || input.getAttribute('title') || '';
    if (!label) {
      const container = input.closest ? input.closest('.form-field, .form-item, .field, td, li') : null;
      if (container) label = container.innerText || container.textContent || '';
    }
    if (!label) label = input.getAttribute('name') || input.id || '';
    label = String(label || '').replace(/\s+/g, ' ').trim();
    const hadLabel = !!label;
    if (!label) label = total === 1 ? '页面唯一文件上传框' : '未命名上传框 ' + (index + 1);
    const current = input.files && input.files[0] ? input.files[0].name : '';
    const resumeWords = /简历|resume|curriculum|cv|附件|attachment/i;
    const otherWords = /头像|照片|证件|身份证|护照|签证|作品集|portfolio|cover.?letter|求职信|证书|成绩单|学历|学位|photo|avatar|id.?card/i;
    const context = [label, input.getAttribute('name'), input.id, input.getAttribute('accept')].join(' ');
    let recommended = resumeWords.test(context) && !otherWords.test(context);
    let note = '';
    if (recommended) {
      note = '识别为简历上传框';
    } else if (otherWords.test(context)) {
      note = '看起来是头像 / 证件 / 作品集，不建议放简历';
    } else if (total === 1 && !hadLabel) {
      recommended = true;
      note = '页面只有一个上传框，默认勾选，请确认用途';
    } else {
      note = '无法识别用途，请手动确认';
    }
    return { label: RF.truncate(label, 50), current: current, recommended: recommended, note: note };
  }

  function listFileTargets() {
    const inputs = Filler.listFileInputs();
    return inputs.map(function (input, index) {
      const info = fileTargetLabel(input, index, inputs.length);
      return {
        id: 'file_' + index,
        input: input,
        label: info.label,
        current: info.current,
        recommended: info.recommended,
        note: info.note
      };
    });
  }

  async function previewAttachResume() {
    if (!STATE.data) return { ok: false, message: '资料尚未加载' };
    const resume = STATE.data.profile && STATE.data.profile.attachments && STATE.data.profile.attachments.resume;
    if (!resume || !resume.dataUrl) {
      UI.showToast('还没有在资料库里上传简历附件');
      return { ok: false, message: '还没有在资料库里上传简历附件' };
    }
    if (UI.isPanelOpen()) UI.closePanel({ restoreFocus: false });
    UI.hideTrigger();
    const targets = listFileTargets();
    if (!targets.length) {
      UI.showToast('当前页面没有文件上传框');
      return { ok: false, message: '当前页面没有文件上传框' };
    }
    UI.openAttachmentPicker({
      title: '选择简历附件的目标上传框',
      subtitle: '共找到 ' + targets.length + ' 个上传框。只勾选确实需要放简历的，避免误传到头像、证件或作品集字段。',
      items: targets.map(function (target) {
        return {
          id: target.id,
          group: '页面文件上传框',
          label: target.label,
          value: target.current ? '当前已有：' + target.current + '（会替换）' : '将填入：' + resume.name,
          note: target.note,
          badge: target.recommended ? '简历' : '请确认',
          badgeTone: target.recommended ? 'good' : 'warn',
          checked: target.recommended,
          input: target.input
        };
      }),
      onApply: function (chosen) {
        attachSelectedInputs(chosen).catch(function (error) {
          UI.showToast('附件填入失败：' + (error && error.message ? error.message : '未知错误'));
        });
      },
      onCancel: function () {
        UI.showToast('已取消附件填入');
      }
    });
    return { ok: true, preview: true, count: targets.length };
  }

  async function attachSelectedInputs(chosen) {
    const inputs = chosen.map(function (item) { return item.input; }).filter(Boolean);
    const result = await Filler.attachResumeToInputs(STATE.data, inputs);
    const failedLabels = (result.failed || []).map(function (input) {
      const item = chosen.find(function (candidate) { return candidate.input === input; });
      return (item ? item.label : '文件上传框') + '：写入失败，请手动选择文件';
    });
    UI.openFillResult({
      title: result.ok ? '附件填入完成，请检查' : '附件填入失败',
      subtitle: '请确认每个上传框里放的是正确文件，最终提交仍由你本人完成。',
      filled: result.count || 0,
      failed: failedLabels,
      unmatched: [],
      filledLabel: '已填入上传框',
      manualLabel: '需手动检查',
      onClose: function () {
        if (!result.ok) UI.showToast(result.message);
      }
    });
    return result;
  }

  async function loadData() {
    try {
      const stored = await chrome.storage.local.get(RF.STORAGE_KEY);
      STATE.data = RF.loadData(stored[RF.STORAGE_KEY]);
      setMappingBaseline(STATE.data);
      STATE.entries = Matcher.buildEntries(STATE.data);
      STATE.enabled = !RF.isDomainDisabled(location.hostname, STATE.data.settings);
      STATE.loaded = true;
      if (!STATE.enabled) {
        clearAutoOpenTimer();
        if (UI.isPanelOpen()) UI.closePanel({ restoreFocus: false });
        UI.unmount();
      } else {
        UI.ensureMode(!!STATE.data.settings.debugOpenShadow);
      }
      document.documentElement.setAttribute('data-resume-filler-ready', '1');
      document.documentElement.setAttribute('data-resume-filler-enabled', STATE.enabled ? '1' : '0');
    } catch (error) {
      console.warn('[ResumeFiller] failed to load data', error);
    }
  }

  function onStorageChanged(changes, areaName) {
    if (areaName !== 'local') return;
    if (!changes[RF.STORAGE_KEY]) return;
    if (UI.isPanelOpen()) UI.closePanel({ restoreFocus: false });
    loadData();
  }

  function onRuntimeMessage(message, sender, sendResponse) {
    if (!message || !message.type) return false;
    if (message.type === 'RF_OPEN_PANEL') {
      const field = resolveActiveField();
      if (field && STATE.enabled) {
        openPanelForField(field, true);
        sendResponse({ ok: true });
      } else {
        UI.mount();
        UI.showToast('请先点击一个输入框，再打开填表面板');
        sendResponse({ ok: false, message: 'no focused field' });
      }
      return false;
    }
    if (message.type === 'RF_FILL_PAGE') {
      previewFillPage().then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, message: error && error.message ? error.message : '填充失败' });
      });
      return true;
    }
    if (message.type === 'RF_ATTACH_RESUME') {
      previewAttachResume().then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, message: error && error.message ? error.message : '附件填入失败' });
      });
      return true;
    }
    if (message.type === 'RF_GET_STATUS') {
      sendResponse(getStatus());
      return false;
    }
    if (message.type === 'RF_RELOAD') {
      loadData().then(function () {
        sendResponse(getStatus());
      });
      return true;
    }
    return false;
  }

  function attachPageListeners() {
    if (STATE.pageListenersAttached) return;
    STATE.pageListenersAttached = true;
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize, true);
    window.addEventListener('popstate', function () {
      UI.closePanel({ restoreFocus: false });
      UI.hideTrigger();
    });
    window.addEventListener('hashchange', function () {
      UI.closePanel({ restoreFocus: false });
      UI.hideTrigger();
    });
  }

  function init() {
    if (!isSupportedPage()) return;
    attachPageListeners();
    try {
      chrome.storage.onChanged.addListener(onStorageChanged);
      chrome.runtime.onMessage.addListener(onRuntimeMessage);
    } catch (error) {
      console.warn('[ResumeFiller] runtime listeners unavailable', error);
    }
    loadData();
  }

  init();
})();
