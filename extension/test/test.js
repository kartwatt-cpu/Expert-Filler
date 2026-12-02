(function () {
  'use strict';

  const logNode = document.getElementById('event-log');
  const countNode = document.getElementById('event-count');
  const focusNode = document.getElementById('focus-label');
  const injectNode = document.getElementById('inject-status');
  let eventCount = 0;

  function logEvent(type, target) {
    eventCount += 1;
    if (countNode) countNode.textContent = String(eventCount);
    if (!logNode) return;
    const label = target
      ? (target.getAttribute('aria-label') || target.getAttribute('placeholder') || target.getAttribute('name') || target.id || target.tagName)
      : '';
    const item = document.createElement('div');
    item.className = 'event-item';
    const typeNode = document.createElement('b');
    typeNode.textContent = type;
    item.appendChild(typeNode);
    item.appendChild(document.createTextNode(' · ' + label + ' · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false })));
    logNode.prepend(item);
    while (logNode.children.length > 24) logNode.lastElementChild.remove();
  }

  document.addEventListener('input', function (event) {
    if (event.target && event.target.matches && event.target.matches('input,textarea,select,[contenteditable="true"]')) {
      logEvent('input', event.target);
    }
  }, true);

  document.addEventListener('change', function (event) {
    if (event.target && event.target.matches && event.target.matches('input,textarea,select')) {
      logEvent('change', event.target);
    }
  }, true);

  document.addEventListener('focusin', function (event) {
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    if (focusNode) {
      focusNode.textContent = target.getAttribute('placeholder') || target.getAttribute('name') || target.id || target.tagName;
    }
  }, true);

  const clearLog = document.getElementById('btn-clear-log');
  if (clearLog) {
    clearLog.addEventListener('click', function () {
      logNode.textContent = '';
      eventCount = 0;
      countNode.textContent = '0';
    });
  }

  function setInjectStatus() {
    if (!injectNode) return;
    const ready = document.documentElement.getAttribute('data-resume-filler-ready') === '1';
    const topNode = document.getElementById('rf-status');
    if (ready) {
      injectNode.textContent = '已注入 · 可用';
      injectNode.classList.add('is-ready');
      if (topNode) {
        topNode.textContent = '填表助手已注入 · 可以开始测试';
        topNode.classList.add('is-ready');
      }
    } else {
      injectNode.textContent = '等待注入…';
      if (topNode) topNode.textContent = '等待填表助手注入…';
    }
  }

  setInterval(setInjectStatus, 400);
  setInjectStatus();

  /* ---------- Ant Design-like custom select ---------- */
  function setupSelect(config) {
    const trigger = document.getElementById(config.trigger);
    const dropdown = document.getElementById(config.dropdown);
    const placeholder = trigger ? trigger.querySelector(config.placeholder) : null;
    if (!trigger || !dropdown) return;

    function position() {
      const rect = trigger.getBoundingClientRect();
      const width = Math.max(rect.width, 180);
      dropdown.style.minWidth = width + 'px';
      let top = rect.bottom + 5;
      const height = dropdown.getBoundingClientRect().height || 180;
      if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 5);
      let left = rect.left;
      if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
      dropdown.style.left = left + 'px';
      dropdown.style.top = top + 'px';
    }

    function open() {
      dropdown.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      position();
    }

    function close() {
      dropdown.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    }

    trigger.addEventListener('click', function (event) {
      event.preventDefault();
      if (dropdown.hidden) open();
      else close();
    });

    dropdown.addEventListener('click', function (event) {
      const option = event.target.closest('[role="option"], .ant-select-item-option, .el-select-dropdown__item');
      if (!option) return;
      const value = option.getAttribute('data-value') || option.textContent.trim();
      if (placeholder) {
        placeholder.textContent = value;
        trigger.classList.add('has-value');
      }
      trigger.setAttribute('data-value', value);
      close();
      logEvent('select', trigger);
    });

    document.addEventListener('pointerdown', function (event) {
      if (trigger.contains(event.target) || dropdown.contains(event.target)) return;
      close();
    }, true);

    window.addEventListener('resize', function () {
      if (!dropdown.hidden) position();
    });
    window.addEventListener('scroll', function () {
      if (!dropdown.hidden) position();
    }, true);
  }

  setupSelect({
    trigger: 'ant-degree',
    dropdown: 'ant-degree-dropdown',
    placeholder: '.ant-select-selection-placeholder'
  });
  setupSelect({
    trigger: 'el-city',
    dropdown: 'el-city-dropdown',
    placeholder: '.el-select__placeholder'
  });

  /* ---------- React-like controlled input ---------- */
  (function setupControlledInput() {
    const input = document.getElementById('controlled-school');
    const stateNode = document.getElementById('controlled-state');
    if (!input) return;
    const nativeDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    let tracked = nativeDescriptor.get.call(input);
    let state = tracked;

    Object.defineProperty(input, 'value', {
      configurable: true,
      get: function () {
        return nativeDescriptor.get.call(this);
      },
      set: function (value) {
        // Mirrors React's input value tracker: direct assignment updates the
        // tracker, so the synthetic onChange below does not see a change.
        tracked = String(value);
        nativeDescriptor.set.call(this, tracked);
      }
    });

    input.addEventListener('input', function () {
      const current = nativeDescriptor.get.call(input);
      if (current !== tracked) {
        tracked = current;
        state = current;
      }
      // Simulate React re-rendering the controlled value from state.
      nativeDescriptor.set.call(input, state);
      if (stateNode) stateNode.textContent = state || '（空）';
    });
  })();

  /* ---------- Shadow DOM field ---------- */
  (function setupShadow() {
    const host = document.getElementById('shadow-host');
    if (!host) return;
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .shadow-field { display: flex; flex-direction: column; gap: 5px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
        .shadow-label { font-size: 11.5px; font-weight: 600; color: #334155; }
        .shadow-input { height: 34px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 7px; font-size: 12.5px; outline: 0; }
        .shadow-input:focus { border-color: #4f46e5; box-shadow: 0 0 0 3px rgba(79,70,229,.12); }
      </style>
      <label class="shadow-field">
        <span class="shadow-label">邮箱（Shadow DOM）</span>
        <input class="shadow-input" id="shadow-email" name="shadowEmail" placeholder="Shadow DOM 内邮箱">
      </label>
    `;
  })();

  /* ---------- dynamic SPA field ---------- */
  const addFieldButton = document.getElementById('btn-add-field');
  if (addFieldButton) {
    addFieldButton.addEventListener('click', function () {
      const container = document.getElementById('dynamic-fields');
      if (!container) return;
      const index = container.children.length + 1;
      const field = document.createElement('div');
      field.className = 'form-field';
      field.innerHTML = `
        <label class="form-label" for="dynamic-industry-${index}">期望行业</label>
        <input class="control" id="dynamic-industry-${index}" name="dynamicIndustry${index}" placeholder="请输入期望行业">
      `;
      container.appendChild(field);
      const input = field.querySelector('input');
      if (input) input.focus();
    });
  }
})();
