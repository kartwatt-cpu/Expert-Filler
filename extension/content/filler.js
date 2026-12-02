/*
 * ResumeFiller fill engine.
 * Handles native inputs/selects/radios/checkboxes/contenteditable, file inputs,
 * and the custom select widgets used by Ant Design / Element / MUI / Select2 /
 * Workday / Lever and similar component libraries.
 */
(function (root) {
  'use strict';

  const RF = root.RFShared;

  const CUSTOM_OPTION_SELECTORS = [
    '[role="option"]',
    'li[role="option"]',
    '.ant-select-item-option',
    '.ant-select-item',
    '.el-select-dropdown__item',
    '.ivu-select-item',
    '.arco-select-option',
    '.semi-select-option',
    '.MuiMenuItem-root',
    '.select2-results__option',
    '.chosen-results li',
    '.multiselect__option',
    '.vs__dropdown-option',
    '[data-automation-id="menuItem"]',
    '.dropdown-menu li',
    '[class*="select"][class*="option"]',
    '[class*="Select"][class*="Option"]',
    '[class*="dropdown"] li'
  ];

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function waitFor(fn, timeout, interval) {
    const deadline = Date.now() + timeout;
    return new Promise((resolve) => {
      function tick() {
        let result = null;
        try {
          result = fn();
        } catch (error) {
          result = null;
        }
        if (result) {
          resolve(result);
          return;
        }
        if (Date.now() >= deadline) {
          resolve(null);
          return;
        }
        setTimeout(tick, interval || 50);
      }
      tick();
    });
  }

  function dispatchInput(el, value) {
    let event;
    try {
      event = new InputEvent('input', {
        bubbles: true,
        cancelable: false,
        composed: true,
        inputType: 'insertText',
        data: value == null ? '' : String(value)
      });
    } catch (error) {
      event = new Event('input', { bubbles: true, cancelable: false, composed: true });
    }
    el.dispatchEvent(event);
  }

  function dispatchChange(el) {
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  function dispatchFocus(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (error) {
      try {
        el.focus();
      } catch (ignored) {
        /* ignore */
      }
    }
  }

  function setNativeValue(el, value) {
    const text = value == null ? '' : String(value);
    let proto;
    if (el.tagName === 'TEXTAREA') proto = HTMLTextAreaElement.prototype;
    else if (el.tagName === 'SELECT') proto = HTMLSelectElement.prototype;
    else proto = HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(el, text);
    else el.value = text;
  }

  function setInputValue(el, value) {
    dispatchFocus(el);
    setNativeValue(el, value);
    dispatchInput(el, value);
    dispatchChange(el);
  }

  function normalizeOption(value) {
    return RF.normalizeOptionText(value);
  }

  function optionScore(text, value) {
    const left = normalizeOption(text);
    const right = normalizeOption(value);
    if (!left || !right) return 0;
    if (left === right) return 100;
    const looseLeft = RF.normalizeLoose(left);
    const looseRight = RF.normalizeLoose(right);
    if (looseLeft && looseLeft === looseRight) return 95;
    if (left.indexOf(right) >= 0) return 82;
    if (right.indexOf(left) >= 0) return 66;
    return 0;
  }

  function optionText(option) {
    if (!option) return '';
    const parts = [];
    const text = String(option.innerText || option.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(text);
    for (const attr of ['aria-label', 'title', 'data-value', 'value', 'label']) {
      const value = option.getAttribute && option.getAttribute(attr);
      if (value) parts.push(value);
    }
    return parts.join(' ');
  }

  function findBestOption(options, value) {
    let best = null;
    let bestScore = 0;
    for (const option of options) {
      const text = optionText(option);
      const score = optionScore(text, value);
      if (score > bestScore) {
        bestScore = score;
        best = option;
      }
    }
    if (!best || bestScore < 50) return null;
    return { option: best, score: bestScore, text: optionText(best) };
  }

  function dispatchMouseSequence(el) {
    if (!el) return;
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch (error) {
      /* ignore */
    }
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 0,
      buttons: 1
    };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, base, { pointerId: 1, pointerType: 'mouse', isPrimary: true })));
    } catch (error) {
      /* ignore */
    }
    el.dispatchEvent(new MouseEvent('mousedown', base));
    try {
      el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, base, { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 })));
    } catch (error) {
      /* ignore */
    }
    el.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, base, { buttons: 0 })));
    el.dispatchEvent(new MouseEvent('click', Object.assign({}, base, { buttons: 0 })));
  }

  function dispatchKey(el, key) {
    const options = {
      key: key,
      code: key,
      bubbles: true,
      cancelable: true,
      composed: true
    };
    el.dispatchEvent(new KeyboardEvent('keydown', options));
    el.dispatchEvent(new KeyboardEvent('keyup', options));
  }

  function isOurUI(el) {
    return !!(el && el.closest && el.closest('[data-resume-filler-root]'));
  }

  function isOptionVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (isOurUI(el)) return false;
    const text = optionText(el);
    if (!text || text.length > 160) return false;
    if (/^(请选择|请选择一项|暂无数据|无数据|加载中|loading|no data|no options)$/i.test(text)) return false;
    return RFMatcher.isVisible(el);
  }

  function collectShadowRoots(root, out, depth) {
    if (!root || depth > 6) return;
    const nodes = root.querySelectorAll('*');
    for (const node of nodes) {
      if (node.shadowRoot) {
        out.push(node.shadowRoot);
        collectShadowRoots(node.shadowRoot, out, depth + 1);
      }
    }
  }

  function queryAllDeep(selector, root) {
    const base = root || document;
    const roots = [base];
    collectShadowRoots(base, roots, 0);
    const results = [];
    const seen = new Set();
    for (const scope of roots) {
      let nodes;
      try {
        nodes = scope.querySelectorAll(selector);
      } catch (error) {
        continue;
      }
      for (const node of nodes) {
        if (seen.has(node)) continue;
        seen.add(node);
        if (!isOurUI(node)) results.push(node);
      }
    }
    return results;
  }

  function findCustomOptions(trigger) {
    const options = [];
    const seen = new Set();
    for (const selector of CUSTOM_OPTION_SELECTORS) {
      for (const node of queryAllDeep(selector, document)) {
        if (seen.has(node)) continue;
        if (node === trigger) continue;
        if (!isOptionVisible(node)) continue;
        seen.add(node);
        options.push(node);
      }
    }
    return options;
  }

  function widgetText(trigger, input) {
    const parts = [];
    if (input && input.value) parts.push(input.value);
    if (trigger) {
      const text = String(trigger.innerText || trigger.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) parts.push(text);
    }
    return parts.join(' ');
  }

  function findWidgetInput(trigger, fieldEl) {
    if (fieldEl && fieldEl.tagName === 'INPUT' && fieldEl.type !== 'hidden' && fieldEl.type !== 'file') return fieldEl;
    if (!trigger) return null;
    return trigger.querySelector('input:not([type="hidden"]):not([type="file"])');
  }

  function isExpanded(trigger) {
    if (!trigger) return false;
    return trigger.getAttribute('aria-expanded') === 'true';
  }

  async function fillCustomSelect(field, entry) {
    const trigger = field.trigger || field.anchorEl || field.el;
    if (!trigger) return { ok: false, message: '没有找到下拉组件' };
    const input = findWidgetInput(trigger, field.el);
    const value = String(entry.value || '').trim();
    if (!value) return { ok: false, message: '这个资料没有内容' };

    // Some widgets filter their options from a searchable input.
    if (input && !input.readOnly && input.type !== 'date' && input.type !== 'month') {
      dispatchFocus(input);
      setNativeValue(input, value);
      dispatchInput(input, value);
    }

    if (!isExpanded(trigger)) {
      if (trigger.tagName === 'INPUT') {
        dispatchFocus(trigger);
        dispatchKey(trigger, 'ArrowDown');
      } else {
        dispatchFocus(trigger);
        dispatchMouseSequence(trigger);
      }
    }

    let options = findCustomOptions(trigger);
    if (!options.length) {
      options = await waitFor(() => {
        const found = findCustomOptions(trigger);
        return found.length ? found : null;
      }, 700, 50);
    }

    if (!options && (input || trigger.tagName === 'INPUT')) {
      const target = input || trigger;
      dispatchKey(target, 'ArrowDown');
      options = await waitFor(() => {
        const found = findCustomOptions(trigger);
        return found.length ? found : null;
      }, 600, 50);
    }

    if (!options) {
      dispatchMouseSequence(trigger);
      options = await waitFor(() => {
        const found = findCustomOptions(trigger);
        return found.length ? found : null;
      }, 600, 50);
    }

    if (!options || !options.length) {
      if (input) {
        setNativeValue(input, value);
        dispatchInput(input, value);
        dispatchChange(input);
      }
      dispatchKey(input || trigger, 'Escape');
      return { ok: false, message: '没有找到下拉选项，已尝试直接写入，请检查' };
    }

    const best = findBestOption(options, value);
    if (!best) {
      dispatchKey(input || trigger, 'Escape');
      return { ok: false, message: '下拉选项里没有匹配的“' + RF.truncate(value, 20) + '”' };
    }

    dispatchMouseSequence(best.option);
    await sleep(120);

    // A custom widget may close the list without updating text until React
    // re-renders. Wait a little, then verify loosely.
    await sleep(100);
    const after = widgetText(trigger, input);
    const expected = RF.normalizeOptionText(value);
    const actual = RF.normalizeOptionText(after);
    const matched = !actual || actual.indexOf(expected) >= 0 || expected.indexOf(actual) >= 0;
    if (!matched) {
      // Some widgets keep only the selected label in aria-valuetext.
      const ariaValue = trigger.getAttribute('aria-valuetext') || trigger.getAttribute('data-value') || '';
      if (!ariaValue || RF.normalizeOptionText(ariaValue).indexOf(expected) < 0) {
        return { ok: true, message: '已点击“' + RF.truncate(best.text, 24) + '”，请确认是否选中' };
      }
    }
    return { ok: true, message: '已填入：' + entry.label };
  }

  function fillNativeSelect(field, entry) {
    const select = field.el;
    if (!select || select.tagName !== 'SELECT') return { ok: false, message: '不是原生下拉框' };
    const options = Array.from(select.options || []);
    const best = findBestOption(options, entry.value);
    if (!best) return { ok: false, message: '下拉选项里没有匹配的“' + RF.truncate(entry.value, 20) + '”' };
    const previousIndex = select.selectedIndex;
    select.selectedIndex = best.option.index;
    dispatchInput(select, best.option.value);
    dispatchChange(select);
    return {
      ok: true,
      message: '已填入：' + entry.label,
      undo: { type: 'select', el: select, selectedIndex: previousIndex }
    };
  }

  function radioText(radio) {
    const parts = [];
    if (radio.labels && radio.labels.length) {
      for (const label of radio.labels) parts.push(label.innerText || label.textContent || '');
    }
    const closest = radio.closest && radio.closest('label');
    if (closest) parts.push(closest.innerText || closest.textContent || '');
    const aria = radio.getAttribute('aria-label');
    if (aria) parts.push(aria);
    const value = radio.getAttribute('value');
    if (value) parts.push(value);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function getRadioGroup(el) {
    if (el.name) {
      const scope = el.form || el.ownerDocument || document;
      try {
        const group = Array.from(scope.querySelectorAll('input[type="radio"][name="' + CSS.escape(el.name) + '"]'));
        if (group.length) return group;
      } catch (error) {
        /* ignore */
      }
    }
    const container = el.closest('fieldset, [role="radiogroup"], .radio-group, .ant-radio-group, .el-radio-group');
    if (container) return Array.from(container.querySelectorAll('input[type="radio"]'));
    return [el];
  }

  function fillRadio(field, entry) {
    const radios = getRadioGroup(field.el).filter((radio) => !radio.disabled);
    if (!radios.length) return { ok: false, message: '没有找到单选项' };
    let best = null;
    let bestScore = 0;
    for (const radio of radios) {
      const score = optionScore(radioText(radio), entry.value);
      if (score > bestScore) {
        bestScore = score;
        best = radio;
      }
    }
    if (!best || bestScore < 45) {
      return { ok: false, message: '没有找到匹配的单选项“' + RF.truncate(entry.value, 20) + '”' };
    }
    const previous = radios.find((radio) => radio.checked) || null;
    if (!best.checked) best.click();
    return {
      ok: true,
      message: '已填入：' + entry.label,
      undo: { type: 'radio', radio: previous }
    };
  }

  function fillCheckbox(field, entry) {
    const el = field.el;
    const text = RF.normalizeText(entry.value);
    const truthy = /^(是|true|1|yes|同意|已同意|服从|接受)$/i.test(text);
    const falsy = /^(否|false|0|no|不同意|不服从|不接受)$/i.test(text);
    const desired = falsy ? false : truthy ? true : true;
    const previous = el.checked;
    if (previous !== desired) el.click();
    return {
      ok: true,
      message: '已填入：' + entry.label,
      undo: { type: 'checkbox', el: el, checked: previous }
    };
  }

  function fillContentEditable(field, entry) {
    const el = field.el;
    const previousHtml = el.innerHTML;
    dispatchFocus(el);
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (error) {
      /* ignore */
    }
    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, entry.value);
    } catch (error) {
      inserted = false;
    }
    if (!inserted) {
      el.textContent = entry.value;
      try {
        el.dispatchEvent(new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: entry.value
        }));
      } catch (error) {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    dispatchChange(el);
    return {
      ok: true,
      message: '已填入：' + entry.label,
      undo: { type: 'html', el: el, html: previousHtml }
    };
  }

  function dataUrlToFile(dataUrl, name, type) {
    return fetch(dataUrl)
      .then((response) => response.blob())
      .then((blob) => new File([blob], name || 'resume.pdf', { type: type || blob.type || 'application/octet-stream' }));
  }

  async function fillFile(field, entry) {
    const el = field.el;
    if (!el || el.type !== 'file') return { ok: false, message: '这个字段不是文件上传框' };
    const fileInfo = entry.file;
    if (!fileInfo || !fileInfo.dataUrl) return { ok: false, message: '还没有在资料库里上传简历附件' };
    const file = await dataUrlToFile(fileInfo.dataUrl, fileInfo.name, fileInfo.type);
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files');
      if (descriptor && descriptor.set) descriptor.set.call(el, transfer.files);
      else el.files = transfer.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      dispatchChange(el);
    } catch (error) {
      return { ok: false, message: '浏览器拒绝了文件写入，请手动选择简历文件' };
    }
    return { ok: true, message: '已填入简历附件：' + fileInfo.name };
  }

  function sanitizePhone(value, field) {
    let text = String(value || '').trim();
    if (!/手机|电话|mobile|phone|tel/i.test(field.contextText)) return text;
    text = text.replace(/[\s\-()]/g, '');
    if (/^\+?86\d{11}$/.test(text)) text = text.replace(/^\+?86/, '');
    if (/^0086\d{11}$/.test(text)) text = text.slice(4);
    return text;
  }

  function formatPinyinForField(value, field) {
    const variants = RF.pinyinVariants(value);
    if (!variants) return value;
    const context = [field.labelText, field.placeholder, field.name, field.id].join(' ').toLowerCase();
    const compactHint = /连写|无空格|nospace|compact|不用空格/.test(context);
    const lowerHint = /小写|lower/.test(context);
    let result = variants.spaced;
    if (/首字母|缩写|initial/.test(context)) {
      result = variants.initials;
    } else if (lowerHint) {
      result = compactHint ? variants.compactLower : variants.spacedLower;
    } else if (compactHint) {
      result = variants.compact;
    }
    const maxLength = Number(field.el.getAttribute('maxlength') || 0);
    if (maxLength > 0 && result.length > maxLength) {
      if (variants.compactLower.length <= maxLength) result = variants.compactLower;
      else if (variants.initials.length <= maxLength) result = variants.initials;
    }
    return result;
  }

  function sanitizeValue(value, field) {
    let text = value == null ? '' : String(value);
    if (field.inputType === 'email') text = text.trim();
    if (field.inputType === 'tel' || /手机|电话|mobile|phone|tel/i.test(field.contextText)) text = sanitizePhone(text, field);
    if (/身份证|证件号|id number/i.test(field.contextText)) text = text.replace(/\s+/g, '').toUpperCase();
    if (field.inputType === 'number') {
      const numberMatch = text.match(/-?\d+(?:\.\d+)?/);
      if (numberMatch) text = numberMatch[0];
    }
    const maxLength = Number(field.el.getAttribute('maxlength') || 0);
    if (maxLength > 0 && text.length > maxLength) text = text.slice(0, maxLength);
    return text;
  }

  function formatDateForField(value, field) {
    const parts = RF.parseDateParts(value);
    if (!parts || !parts.year) return value;
    const year = parts.year;
    const month = parts.month ? String(parts.month).padStart(2, '0') : '';
    const day = parts.day ? String(parts.day).padStart(2, '0') : '';
    if (!month) return year;
    if (field.inputType === 'month') return year + '-' + month;
    if (field.inputType === 'date') return year + '-' + month + '-' + (day || '01');
    const hint = [field.placeholder, field.labelText, field.contextText].join(' ').toLowerCase();
    if (!day) {
      if (/(年).*(月)/.test(hint) && !/日/.test(hint)) return year + '年' + Number(month) + '月';
      if (/yyyymm/.test(hint) && !/dd/.test(hint)) return year + month;
      if (/日/.test(hint)) return year + '-' + month + '-01';
      return year + '-' + month;
    }
    if (/yyyymmdd|8位|八位/.test(hint)) return year + month + day;
    if (/(年).*(月).*(日)/.test(hint)) return year + '年' + Number(month) + '月' + Number(day) + '日';
    if (/(年).*(月)/.test(hint) && !/日/.test(hint)) return year + '年' + Number(month) + '月';
    if (hint.indexOf('/') >= 0) return year + '/' + month + '/' + day;
    if (hint.indexOf('.') >= 0) return year + '.' + month + '.' + day;
    return year + '-' + month + '-' + day;
  }

  function fillText(field, entry) {
    const el = field.el;
    let value = entry.type === 'pinyin' ? formatPinyinForField(entry.value, field) : entry.value;
    value = sanitizeValue(value, field);
    if (entry.type === 'date' || field.inputType === 'date' || field.inputType === 'month' || /出生|日期|时间|年月/.test(field.contextText)) {
      value = formatDateForField(value, field);
    }
    const previous = el.value;
    setInputValue(el, value);
    return {
      ok: true,
      message: '已填入：' + entry.label,
      undo: { type: 'value', el: el, value: previous }
    };
  }

  async function fill(field, entry) {
    if (!field || !field.el || !field.el.isConnected) {
      return { ok: false, message: '输入框已经不在页面上，请重新点击' };
    }
    try {
      if (field.kind === 'file' || entry.type === 'file') return await fillFile(field, entry);
      if (field.kind === 'select') return fillNativeSelect(field, entry);
      if (field.kind === 'radio') return fillRadio(field, entry);
      if (field.kind === 'checkbox') return fillCheckbox(field, entry);
      if (field.kind === 'contenteditable') return fillContentEditable(field, entry);
      if (field.kind === 'custom-select') return await fillCustomSelect(field, entry);
      return fillText(field, entry);
    } catch (error) {
      console.warn('[ResumeFiller] fill failed', error);
      return { ok: false, message: '填入失败：' + (error && error.message ? error.message : '未知错误') };
    }
  }

  function undo(snapshot) {
    if (!snapshot) return false;
    try {
      if (snapshot.type === 'value') {
        setInputValue(snapshot.el, snapshot.value);
        return true;
      }
      if (snapshot.type === 'select') {
        snapshot.el.selectedIndex = snapshot.selectedIndex;
        dispatchInput(snapshot.el, snapshot.el.value);
        dispatchChange(snapshot.el);
        return true;
      }
      if (snapshot.type === 'radio') {
        if (snapshot.radio && !snapshot.radio.checked) snapshot.radio.click();
        return true;
      }
      if (snapshot.type === 'checkbox') {
        if (snapshot.el.checked !== snapshot.checked) snapshot.el.click();
        return true;
      }
      if (snapshot.type === 'html') {
        snapshot.el.innerHTML = snapshot.html;
        dispatchInput(snapshot.el, '');
        dispatchChange(snapshot.el);
        return true;
      }
    } catch (error) {
      console.warn('[ResumeFiller] undo failed', error);
    }
    return false;
  }

  function listFileInputs() {
    return queryAllDeep('input[type="file"]', document).filter(function (input) {
      return input && input.type === 'file' && !input.disabled;
    });
  }

  async function attachResumeToInputs(data, inputs) {
    const resume = data.profile && data.profile.attachments && data.profile.attachments.resume;
    if (!resume || !resume.dataUrl) return { ok: false, count: 0, total: 0, failed: [], message: '还没有在资料库里上传简历附件' };
    const targets = (inputs || []).filter(function (input) {
      return input && input.type === 'file' && !input.disabled;
    });
    if (!targets.length) return { ok: false, count: 0, total: 0, failed: [], message: '没有选择文件上传框' };

    let file;
    try {
      file = await dataUrlToFile(resume.dataUrl, resume.name, resume.type);
    } catch (error) {
      return { ok: false, count: 0, total: targets.length, failed: targets.slice(), message: '附件读取失败，请重新上传简历' };
    }

    let count = 0;
    const failed = [];
    for (const input of targets) {
      try {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files');
        if (descriptor && descriptor.set) descriptor.set.call(input, transfer.files);
        else input.files = transfer.files;
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        dispatchChange(input);
        count += 1;
      } catch (error) {
        failed.push(input);
      }
    }
    return {
      ok: count > 0,
      count: count,
      total: targets.length,
      failed: failed,
      message: count
        ? '已把简历附件填入 ' + count + ' 个上传框'
        : '文件写入被浏览器拒绝，请手动选择'
    };
  }

  root.RFFiller = {
    fill: fill,
    undo: undo,
    listFileInputs: listFileInputs,
    attachResumeToInputs: attachResumeToInputs,
    setNativeValue: setNativeValue,
    dispatchInput: dispatchInput,
    dispatchChange: dispatchChange,
    dispatchMouseSequence: dispatchMouseSequence,
    dispatchKey: dispatchKey,
    optionScore: optionScore,
    findBestOption: findBestOption,
    formatDateForField: formatDateForField
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
