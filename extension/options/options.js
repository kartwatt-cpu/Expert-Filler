/* ResumeFiller options page */
(function () {
  'use strict';

  const RF = globalThis.RFShared;
  const STATE = {
    data: null,
    section: 'basic',
    saveTimer: null,
    toastTimer: null,
    saving: false,
    pendingSave: false,
    lastNameValue: '',
    saveChain: Promise.resolve(),
    baseRevision: 0,
    dirty: false,
    conflict: false,
    readOnly: false,
    externalRevision: 0,
    selfWriting: false
  };

  const MAX_RESUME_BYTES = 10 * 1024 * 1024;

  const SECTION_META = {
    basic: { title: '基本信息', desc: '姓名、联系方式、证件和现居地址，是最常被招聘表单问到的内容。' },
    education: { title: '教育经历', desc: '从最高学历开始填写。多段经历会自动生成带编号的候选资料。' },
    work: { title: '工作经历', desc: '按最近一份工作开始填写；结束时间留空表示“至今”。' },
    projects: { title: '项目经历', desc: '项目名称、角色和描述，适合技术岗、产品岗和实习申请。' },
    intention: { title: '求职意向', desc: '期望岗位、城市、薪资和到岗时间，用于“求职意向”类字段。' },
    qa: { title: '常见问答', desc: '把反复出现的开放题答案存下来，之后在弹层里一键填入。' },
    attachments: { title: '简历附件', desc: '上传一份简历文件，之后可以一键填入网申的文件上传框。' },
    settings: { title: '设置与数据', desc: '调整填写行为、管理站点、导入导出和清理本地数据。' }
  };

  const QA_TEMPLATES = [
    { question: '自我介绍', aliases: '个人简介, 自我评价, 介绍一下自己, self introduction' },
    { question: '你的优势', aliases: '个人优势, 特长, 优点, strengths' },
    { question: '职业规划', aliases: '未来规划, 职业目标, career plan' },
    { question: '为什么申请这个岗位', aliases: '求职理由, 申请理由, 为什么选择我们, why apply' },
    { question: '期望薪资', aliases: '薪资要求, 期望薪水, expected salary' },
    { question: '最快到岗时间', aliases: '到岗时间, 可入职时间, available date' },
    { question: '离职原因', aliases: '辞职原因, reason for leaving' }
  ];

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $all(selector, root) {
    return Array.from((root || document).querySelectorAll(selector));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getByPath(object, path) {
    const parts = path.split('.');
    let node = object;
    for (const part of parts) {
      if (node == null) return '';
      node = node[part];
    }
    return node == null ? '' : node;
  }

  function setByPath(object, path, value) {
    const parts = path.split('.');
    let node = object;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const key = parts[i];
      if (node[key] == null || typeof node[key] !== 'object') {
        node[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      }
      node = node[key];
    }
    node[parts[parts.length - 1]] = value;
  }

  function selectedAttr(value, option) {
    return String(value || '') === String(option) ? ' selected' : '';
  }

  function optionsHtml(options, value, placeholder) {
    const first = '<option value="">' + esc(placeholder || '未选择') + '</option>';
    return first + options.map(function (option) {
      return '<option value="' + esc(option) + '"' + selectedAttr(value, option) + '>' + esc(option) + '</option>';
    }).join('');
  }

  function status(text, kind) {
    const node = $('#save-status');
    if (!node) return;
    node.classList.toggle('is-saving', kind === 'saving');
    node.classList.toggle('is-error', kind === 'error');
    node.innerHTML = '<span class="status-dot"></span>' + esc(text);
  }

  function showToast(message) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    if (STATE.toastTimer) clearTimeout(STATE.toastTimer);
    STATE.toastTimer = setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 3200);
  }

  function scheduleSave() {
    if (!STATE.data) return;
    if (STATE.readOnly) {
      status('只读：无法保存', 'error');
      return;
    }
    markDirty();
    if (STATE.conflict) {
      status('保存冲突', 'error');
      showConflictBanner();
      return;
    }
    status('保存中…', 'saving');
    if (STATE.saveTimer) clearTimeout(STATE.saveTimer);
    STATE.saveTimer = setTimeout(function () { void saveNow(); }, 320);
  }

  function markDirty() {
    STATE.dirty = true;
  }

  async function readStorageState() {
    const stored = await chrome.storage.local.get([RF.STORAGE_KEY, RF.REVISION_KEY]);
    const rawRevision = Number(stored[RF.REVISION_KEY] || 0);
    return {
      stored: stored,
      revision: Number.isFinite(rawRevision) ? rawRevision : 0
    };
  }

  async function initializeStorage() {
    let current = await readStorageState();
    if (!current.stored[RF.STORAGE_KEY] || !current.revision) {
      const ensured = await chrome.runtime.sendMessage({ type: 'RF_STORAGE_ENSURE' });
      if (!ensured || !ensured.ok) throw new Error('storage-ensure-failed');
      current = await readStorageState();
    }
    const data = RF.loadData(current.stored[RF.STORAGE_KEY]);
    STATE.data = data;
    STATE.baseRevision = current.revision;
    STATE.dirty = false;
    STATE.conflict = false;
    STATE.readOnly = false;
    hideStorageError();
    hideConflictBanner();
    return { data: data, revision: current.revision };
  }

  function showConflictBanner() {
    const banner = $('#conflict-banner');
    if (banner) banner.hidden = false;
  }

  function hideConflictBanner() {
    const banner = $('#conflict-banner');
    if (banner) banner.hidden = true;
  }

  function enterConflict(revision) {
    STATE.conflict = true;
    STATE.externalRevision = Number(revision || 0);
    showConflictBanner();
    window.scrollTo({ top: 0, behavior: 'auto' });
    status('保存冲突', 'error');
  }

  async function reloadLatest() {
    try {
      const current = await readStorageState();
      if (!current.stored[RF.STORAGE_KEY]) throw new Error('stored data missing');
      STATE.data = RF.loadData(current.stored[RF.STORAGE_KEY]);
      STATE.baseRevision = current.revision;
      STATE.dirty = false;
      STATE.conflict = false;
      STATE.externalRevision = 0;
      hideConflictBanner();
      renderAll();
      status('已加载最新资料', 'saved');
      showToast('已加载另一个页面的最新资料，本页未保存的修改已放弃');
    } catch (error) {
      console.warn('[ResumeFiller] reload latest failed', error);
      showToast('加载最新资料失败，请刷新页面后重试');
    }
  }

  async function forceOverwrite() {
    const result = await saveNow({ force: true });
    if (result && result.ok) {
      hideConflictBanner();
      showToast('已用本页资料覆盖最新版本');
    } else {
      showToast('覆盖失败，请检查存储权限后重试');
    }
  }

  function showStorageError() {
    const overlay = $('#storage-error');
    if (overlay) overlay.hidden = false;
    status('无法读取资料', 'error');
  }

  function hideStorageError() {
    const overlay = $('#storage-error');
    if (overlay) overlay.hidden = true;
  }

  async function doSave(options) {
    const opts = options || {};
    if (!STATE.data) return { ok: false, error: 'no-data' };
    if (STATE.readOnly) return { ok: false, error: 'read-only' };
    if (STATE.conflict && !opts.force) return { ok: false, conflict: true };
    if (STATE.saveTimer) {
      clearTimeout(STATE.saveTimer);
      STATE.saveTimer = null;
    }
    STATE.saving = true;
    status('保存中…', 'saving');
    try {
      STATE.selfWriting = true;
      const result = await chrome.runtime.sendMessage({
        type: 'RF_STORAGE_SAVE',
        data: STATE.data,
        expectedRevision: STATE.baseRevision,
        force: !!opts.force
      });
      if (!result) throw new Error('storage-response-missing');
      if (!result.ok) {
        if (result.conflict) {
          enterConflict(result.revision);
          return { ok: false, conflict: true, revision: result.revision };
        }
        throw new Error(result.error || 'storage-write-failed');
      }
      STATE.baseRevision = result.revision;
      STATE.dirty = false;
      STATE.conflict = false;
      STATE.externalRevision = 0;
      hideConflictBanner();
      status('已保存', 'saved');
      return result;
    } catch (error) {
      console.warn('[ResumeFiller] save failed', error);
      status('保存失败', 'error');
      showToast('保存失败，资料尚未写入。请检查扩展存储权限后重试。');
      return { ok: false, error: error && error.message ? error.message : 'storage-error' };
    } finally {
      STATE.selfWriting = false;
      STATE.saving = false;
    }
  }

  function saveNow(options) {
    const opts = options || {};
    if (STATE.readOnly) return Promise.resolve({ ok: false, error: 'read-only' });
    if (STATE.conflict && !opts.force) return Promise.resolve({ ok: false, conflict: true });
    markDirty();
    const run = function () { return doSave(opts); };
    STATE.saveChain = STATE.saveChain.then(run, run);
    return STATE.saveChain;
  }

  async function syncExternalChange() {
    try {
      const current = await readStorageState();
      if (!current.stored[RF.STORAGE_KEY]) return;
      STATE.data = RF.loadData(current.stored[RF.STORAGE_KEY]);
      STATE.baseRevision = current.revision;
      STATE.dirty = false;
      STATE.conflict = false;
      STATE.externalRevision = 0;
      hideConflictBanner();
      renderAll();
      status('已同步另一页面的修改', 'saved');
    } catch (error) {
      console.warn('[ResumeFiller] sync external change failed', error);
    }
  }

  function showSection(name) {
    const meta = SECTION_META[name] || SECTION_META.basic;
    STATE.section = name;
    $all('.nav-item').forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-section') === name);
    });
    $all('.section').forEach(function (section) {
      section.classList.toggle('is-active', section.id === 'section-' + name);
    });
    const title = $('#section-title');
    const desc = $('#section-desc');
    if (title) title.textContent = meta.title;
    if (desc) desc.textContent = meta.desc;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function updateAge() {
    const birthday = getByPath(STATE.data, 'profile.basic.birthday');
    const age = RF.ageFromBirthday(birthday);
    const display = $('#age-display');
    if (display) {
      display.value = age ? age + ' 岁' : '';
      display.placeholder = age ? '' : '根据出生日期自动计算';
    }
  }

  function fieldByPath(path) {
    return document.querySelector('[data-path="' + path + '"]');
  }

  function setBasicField(path, value, autoKind) {
    const key = path.replace(/^basic\./, '');
    STATE.data.profile.basic[key] = value;
    const input = fieldByPath(path);
    if (input) {
      input.value = value;
      if (autoKind) input.dataset.auto = autoKind;
    }
  }

  function autoFillNameFields(options) {
    const opts = options || {};
    const basic = STATE.data.profile.basic;
    const name = String(basic.name || '').trim();
    if (!name) {
      if (opts.force) showToast('先填写中文姓名，再生成拼音');
      return false;
    }
    const generated = RF.namePinyin(name);
    if (!generated) {
      if (opts.force) showToast('暂时无法生成拼音，请手动填写');
      return false;
    }
    const pinyinInput = fieldByPath('basic.namePinyin');
    const initialsInput = fieldByPath('basic.nameInitials');
    const lastInput = fieldByPath('basic.lastName');
    const firstInput = fieldByPath('basic.firstName');
    let changed = false;

    const pinyinAuto = opts.force || !String(basic.namePinyin || '').trim() || (pinyinInput && pinyinInput.dataset.auto === '1');
    if (pinyinAuto) {
      setBasicField('basic.namePinyin', generated.pinyin, '1');
      changed = true;
    }
    const initialsAuto = opts.force || !String(basic.nameInitials || '').trim() || (initialsInput && initialsInput.dataset.auto === '1');
    if (initialsAuto) {
      setBasicField('basic.nameInitials', generated.initials, '1');
      changed = true;
    }
    const lastAuto = opts.force || !String(basic.lastName || '').trim() || (lastInput && lastInput.dataset.auto === '1');
    const firstAuto = opts.force || !String(basic.firstName || '').trim() || (firstInput && firstInput.dataset.auto === '1');
    if (lastAuto && firstAuto) {
      setBasicField('basic.lastName', generated.lastName, '1');
      setBasicField('basic.firstName', generated.firstName, '1');
      changed = true;
    }
    if (changed) {
      updateCompletion();
      scheduleSave();
    }
    return changed;
  }

  function handleNameChanged(name) {
    const previousName = STATE.lastNameValue;
    STATE.lastNameValue = String(name || '').trim();
    const basic = STATE.data.profile.basic;
    const previousPinyin = previousName ? RF.namePinyin(previousName) : null;
    const generated = STATE.lastNameValue ? RF.namePinyin(STATE.lastNameValue) : null;
    const pinyinInput = fieldByPath('basic.namePinyin');
    const initialsInput = fieldByPath('basic.nameInitials');
    const lastInput = fieldByPath('basic.lastName');
    const firstInput = fieldByPath('basic.firstName');
    let changed = false;

    const pinyinAuto = pinyinInput && (
      !String(pinyinInput.value || '').trim() ||
      pinyinInput.dataset.auto === '1' ||
      (previousPinyin && pinyinInput.value === previousPinyin.pinyin)
    );
    const initialsAuto = initialsInput && (
      !String(initialsInput.value || '').trim() ||
      initialsInput.dataset.auto === '1' ||
      (previousPinyin && initialsInput.value === previousPinyin.initials)
    );
    const lastAuto = lastInput && (
      !String(lastInput.value || '').trim() ||
      lastInput.dataset.auto === '1' ||
      (previousPinyin && lastInput.value === previousPinyin.lastName)
    );
    const firstAuto = firstInput && (
      !String(firstInput.value || '').trim() ||
      firstInput.dataset.auto === '1' ||
      (previousPinyin && firstInput.value === previousPinyin.firstName)
    );

    if (generated) {
      if (pinyinAuto) { setBasicField('basic.namePinyin', generated.pinyin, '1'); changed = true; }
      if (initialsAuto) { setBasicField('basic.nameInitials', generated.initials, '1'); changed = true; }
      if (lastAuto && firstAuto) {
        setBasicField('basic.lastName', generated.lastName, '1');
        setBasicField('basic.firstName', generated.firstName, '1');
        changed = true;
      }
    } else if (!STATE.lastNameValue) {
      if (pinyinAuto) { setBasicField('basic.namePinyin', '', '1'); changed = true; }
      if (initialsAuto) { setBasicField('basic.nameInitials', '', '1'); changed = true; }
      if (lastAuto && firstAuto) {
        setBasicField('basic.lastName', '', '1');
        setBasicField('basic.firstName', '', '1');
        changed = true;
      }
    }
    if (changed) {
      updateCompletion();
      scheduleSave();
    }
  }

  function updateCompletion() {
    const data = STATE.data;
    if (!data) return;
    const basic = data.profile.basic || {};
    const education = data.profile.education || [];
    const work = data.profile.work || [];
    const intention = data.profile.intention || {};
    const qa = data.profile.qa || [];
    const resume = data.profile.attachments && data.profile.attachments.resume;
    const checks = [
      { label: '姓名', ok: !!String(basic.name || '').trim() },
      { label: '手机', ok: !!String(basic.phone || '').trim() },
      { label: '邮箱', ok: !!String(basic.email || '').trim() },
      { label: '性别', ok: !!String(basic.gender || '').trim() },
      { label: '出生日期', ok: !!String(basic.birthday || '').trim() },
      { label: '城市', ok: !!String(basic.city || '').trim() },
      { label: '省份', ok: !!String(basic.province || '').trim() },
      { label: '地址', ok: !!String(basic.address || '').trim() },
      { label: '学校', ok: education.some(function (item) { return String(item.school || '').trim(); }) },
      { label: '学历', ok: education.some(function (item) { return String(item.degree || '').trim(); }) },
      { label: '专业', ok: education.some(function (item) { return String(item.major || '').trim(); }) },
      { label: '公司', ok: work.some(function (item) { return String(item.company || '').trim(); }) },
      { label: '职位', ok: work.some(function (item) { return String(item.title || '').trim(); }) },
      { label: '意向岗位', ok: !!String(intention.position || '').trim() },
      { label: '期望城市', ok: !!String(intention.city || '').trim() },
      { label: '期望薪资', ok: !!String(intention.salary || '').trim() },
      { label: '常见问答', ok: qa.some(function (item) { return String(item.answer || '').trim(); }) },
      { label: '简历附件', ok: !!resume }
    ];
    const filled = checks.filter(function (item) { return item.ok; }).length;
    const missing = checks.filter(function (item) { return !item.ok; }).map(function (item) { return item.label; });
    const percent = Math.round((filled / checks.length) * 100);
    const value = $('#completion-value');
    const fill = $('#completion-fill');
    const detail = $('#completion-detail');
    const missingNode = $('#completion-missing');
    if (value) value.textContent = percent + '%';
    if (fill) fill.style.width = percent + '%';
    if (detail) detail.textContent = '已填写 ' + filled + '/' + checks.length + ' 项常用资料';
    if (missingNode) {
      if (!missing.length) {
        missingNode.textContent = '常用资料已齐全';
        missingNode.style.color = '#047857';
      } else {
        missingNode.textContent = '缺：' + missing.slice(0, 4).join('、') + (missing.length > 4 ? ' 等' : '');
        missingNode.style.color = '';
      }
    }
  }

  function hydrateStatic() {
    const data = STATE.data;
    $all('#section-basic [data-path], #section-intention [data-path]').forEach(function (el) {
      const path = el.getAttribute('data-path');
      const value = getByPath(data, 'profile.' + path);
      if (el.tagName === 'SELECT') {
        el.value = String(value || '');
      } else {
        el.value = value == null ? '' : String(value);
      }
    });
    STATE.lastNameValue = String(getByPath(data, 'profile.basic.name') || '').trim();
    updateAge();
  }

  function renderEducation() {
    const list = $('#education-list');
    if (!list) return;
    const items = STATE.data.profile.education || [];
    const count = $('#education-count');
    if (count) count.textContent = items.length ? items.length + ' 条经历' : '还没有经历';
    if (!items.length) {
      list.innerHTML = '<div class="empty-state"><strong>还没有教育经历</strong><p>添加一条教育经历后，学校、专业、学历等字段就能被自动匹配。</p></div>';
      return;
    }
    list.innerHTML = items.map(function (item, index) {
      item = item || {};
      const title = String(item.school || '').trim() || '未填写学校';
      return `
        <div class="repeat-card">
          <div class="repeat-head">
            <span class="repeat-index">${String(index + 1).padStart(2, '0')}</span>
            <span class="repeat-title">教育经历 ${index + 1}</span>
            <span class="repeat-sub">${esc(title)}</span>
            <button type="button" class="repeat-remove" data-remove="education" data-index="${index}">删除</button>
          </div>
          <div class="field-grid">
            <label class="field">
              <span class="field-label">学校</span>
              <input class="input" data-path="education.${index}.school" value="${esc(item.school)}" placeholder="例如：深圳大学" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">学历</span>
              <select class="input" data-path="education.${index}.degree">${optionsHtml(RF.DEGREE_OPTIONS, item.degree)}</select>
            </label>
            <label class="field">
              <span class="field-label">专业</span>
              <input class="input" data-path="education.${index}.major" value="${esc(item.major)}" placeholder="例如：计算机科学与技术" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">学校所在城市</span>
              <input class="input" data-path="education.${index}.city" value="${esc(item.city)}" placeholder="例如：深圳" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">入学时间</span>
              <input class="input" type="month" data-path="education.${index}.startDate" value="${esc(item.startDate)}">
            </label>
            <label class="field">
              <span class="field-label">毕业时间</span>
              <input class="input" type="month" data-path="education.${index}.endDate" value="${esc(item.endDate)}">
            </label>
            <label class="field">
              <span class="field-label">GPA / 绩点</span>
              <input class="input" data-path="education.${index}.gpa" value="${esc(item.gpa)}" placeholder="例如：3.6/4.0" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">排名</span>
              <input class="input" data-path="education.${index}.ranking" value="${esc(item.ranking)}" placeholder="例如：前 10%" autocomplete="off">
            </label>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderWork() {
    const list = $('#work-list');
    if (!list) return;
    const items = STATE.data.profile.work || [];
    const count = $('#work-count');
    if (count) count.textContent = items.length ? items.length + ' 条经历' : '还没有经历';
    if (!items.length) {
      list.innerHTML = '<div class="empty-state"><strong>还没有工作经历</strong><p>实习、全职都可以填；没有也可以跳过，不影响基本信息匹配。</p></div>';
      return;
    }
    list.innerHTML = items.map(function (item, index) {
      item = item || {};
      const title = [item.company, item.title].filter(Boolean).join(' · ') || '未填写公司';
      return `
        <div class="repeat-card">
          <div class="repeat-head">
            <span class="repeat-index">${String(index + 1).padStart(2, '0')}</span>
            <span class="repeat-title">工作经历 ${index + 1}</span>
            <span class="repeat-sub">${esc(title)}</span>
            <button type="button" class="repeat-remove" data-remove="work" data-index="${index}">删除</button>
          </div>
          <div class="field-grid">
            <label class="field">
              <span class="field-label">公司</span>
              <input class="input" data-path="work.${index}.company" value="${esc(item.company)}" placeholder="例如：某某科技有限公司" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">职位</span>
              <input class="input" data-path="work.${index}.title" value="${esc(item.title)}" placeholder="例如：后端开发实习生" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">入职时间</span>
              <input class="input" type="month" data-path="work.${index}.startDate" value="${esc(item.startDate)}">
            </label>
            <label class="field">
              <span class="field-label">离职时间</span>
              <input class="input" type="month" data-path="work.${index}.endDate" value="${esc(item.endDate)}">
              <span class="field-hint">留空表示“至今”</span>
            </label>
            <label class="field">
              <span class="field-label">工作城市</span>
              <input class="input" data-path="work.${index}.city" value="${esc(item.city)}" placeholder="例如：深圳" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">离职原因</span>
              <input class="input" data-path="work.${index}.leaveReason" value="${esc(item.leaveReason)}" placeholder="可选，用于开放题" autocomplete="off">
            </label>
            <label class="field field-full">
              <span class="field-label">工作内容 / 职责</span>
              <textarea class="input" data-path="work.${index}.description" placeholder="用 2-4 条描述主要工作、技术栈和成果">${esc(item.description)}</textarea>
            </label>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderProjects() {
    const list = $('#project-list');
    if (!list) return;
    const items = STATE.data.profile.projects || [];
    const count = $('#project-count');
    if (count) count.textContent = items.length ? items.length + ' 个项目' : '还没有项目';
    if (!items.length) {
      list.innerHTML = '<div class="empty-state"><strong>还没有项目经历</strong><p>有项目就填，没有可以跳过；项目名称和描述也会成为候选资料。</p></div>';
      return;
    }
    list.innerHTML = items.map(function (item, index) {
      item = item || {};
      const title = String(item.name || '').trim() || '未填写项目';
      return `
        <div class="repeat-card">
          <div class="repeat-head">
            <span class="repeat-index">${String(index + 1).padStart(2, '0')}</span>
            <span class="repeat-title">项目经历 ${index + 1}</span>
            <span class="repeat-sub">${esc(title)}</span>
            <button type="button" class="repeat-remove" data-remove="projects" data-index="${index}">删除</button>
          </div>
          <div class="field-grid">
            <label class="field">
              <span class="field-label">项目名称</span>
              <input class="input" data-path="projects.${index}.name" value="${esc(item.name)}" placeholder="例如：校园二手交易平台" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">担任角色</span>
              <input class="input" data-path="projects.${index}.role" value="${esc(item.role)}" placeholder="例如：后端负责人" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">开始时间</span>
              <input class="input" type="month" data-path="projects.${index}.startDate" value="${esc(item.startDate)}">
            </label>
            <label class="field">
              <span class="field-label">结束时间</span>
              <input class="input" type="month" data-path="projects.${index}.endDate" value="${esc(item.endDate)}">
            </label>
            <label class="field field-full">
              <span class="field-label">项目链接</span>
              <input class="input" data-path="projects.${index}.link" value="${esc(item.link)}" placeholder="GitHub / 在线演示地址" autocomplete="off">
            </label>
            <label class="field field-full">
              <span class="field-label">项目描述</span>
              <textarea class="input" data-path="projects.${index}.description" placeholder="项目背景、你的工作、技术栈和结果">${esc(item.description)}</textarea>
            </label>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderQA() {
    const list = $('#qa-list');
    if (!list) return;
    const items = STATE.data.profile.qa || [];
    const count = $('#qa-count');
    if (count) count.textContent = items.length ? items.length + ' 条问答' : '还没有问答';
    if (!items.length) {
      list.innerHTML = '<div class="empty-state"><strong>还没有常见问答</strong><p>把“自我介绍”“你的优势”这类反复出现的开放题存下来，之后一键填入。</p></div>';
      return;
    }
    list.innerHTML = items.map(function (item, index) {
      item = item || {};
      const title = String(item.question || '').trim() || '未填写问题';
      return `
        <div class="repeat-card qa-card">
          <div class="repeat-head">
            <span class="repeat-index">${String(index + 1).padStart(2, '0')}</span>
            <span class="repeat-title">问答 ${index + 1}</span>
            <span class="repeat-sub">${esc(title)}</span>
            <button type="button" class="repeat-remove" data-remove="qa" data-index="${index}">删除</button>
          </div>
          <div class="field-grid">
            <label class="field">
              <span class="field-label">问题</span>
              <input class="input" data-path="qa.${index}.question" value="${esc(item.question)}" placeholder="例如：自我介绍" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">同义问法</span>
              <input class="input" data-path="qa.${index}.aliases" value="${esc(item.aliases)}" placeholder="用逗号分隔，可选" autocomplete="off">
            </label>
            <label class="field qa-answer-field">
              <span class="field-label">回答</span>
              <textarea class="input qa-answer" data-path="qa.${index}.answer" placeholder="把答案写在这里，填表时可直接选择">${esc(item.answer)}</textarea>
            </label>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderAttachment() {
    const resume = STATE.data.profile.attachments && STATE.data.profile.attachments.resume;
    const info = $('#resume-info');
    if (!info) return;
    if (!resume) {
      info.hidden = true;
      return;
    }
    info.hidden = false;
    const name = resume.name || 'resume.pdf';
    const ext = name.split('.').pop().toLowerCase();
    const icon = ext === 'doc' || ext === 'docx' ? 'DOC' : ext === 'pdf' ? 'PDF' : 'IMG';
    const iconNode = $('.file-icon', info);
    if (iconNode) iconNode.textContent = icon;
    const nameNode = $('#resume-name');
    const metaNode = $('#resume-meta');
    if (nameNode) nameNode.textContent = name;
    if (metaNode) {
      metaNode.textContent = RF.formatFileSize(resume.size) + (resume.type ? ' · ' + resume.type : '');
    }
  }

  function renderSettings() {
    const settings = STATE.data.settings || {};
    $all('[data-setting]').forEach(function (input) {
      input.checked = !!settings[input.getAttribute('data-setting')];
    });
    const container = $('#disabled-domains');
    if (!container) return;
    const domains = settings.disabledDomains || [];
    if (!domains.length) {
      container.innerHTML = '<span class="domain-empty">没有关闭的站点。需要在某个网站隐藏填表按钮时，点扩展图标即可关闭。</span>';
      return;
    }
    container.innerHTML = domains.map(function (domain) {
      return '<span class="domain-chip">' + esc(domain) + '<button type="button" data-remove-domain="' + esc(domain) + '" title="恢复该站点">×</button></span>';
    }).join('');
  }

  function renderAll() {
    hydrateStatic();
    renderEducation();
    renderWork();
    renderProjects();
    renderQA();
    renderAttachment();
    renderSettings();
    updateCompletion();
  }

  function addEducation() {
    STATE.data.profile.education.push({
      id: RF.uid('edu'),
      school: '',
      degree: '',
      major: '',
      startDate: '',
      endDate: '',
      gpa: '',
      ranking: '',
      city: ''
    });
    saveNow();
    renderEducation();
    updateCompletion();
    showSection('education');
    setTimeout(function () {
      const cards = $all('#education-list .repeat-card');
      const last = cards[cards.length - 1];
      const input = last && $('input[data-path$=".school"]', last);
      if (input) input.focus();
    }, 30);
  }

  function addWork() {
    STATE.data.profile.work.push({
      id: RF.uid('work'),
      company: '',
      title: '',
      startDate: '',
      endDate: '',
      city: '',
      description: '',
      leaveReason: ''
    });
    saveNow();
    renderWork();
    updateCompletion();
    showSection('work');
    setTimeout(function () {
      const cards = $all('#work-list .repeat-card');
      const last = cards[cards.length - 1];
      const input = last && $('input[data-path$=".company"]', last);
      if (input) input.focus();
    }, 30);
  }

  function addProject() {
    STATE.data.profile.projects.push({
      id: RF.uid('prj'),
      name: '',
      role: '',
      startDate: '',
      endDate: '',
      link: '',
      description: ''
    });
    saveNow();
    renderProjects();
    updateCompletion();
    showSection('projects');
    setTimeout(function () {
      const cards = $all('#project-list .repeat-card');
      const last = cards[cards.length - 1];
      const input = last && $('input[data-path$=".name"]', last);
      if (input) input.focus();
    }, 30);
  }

  function addQA(question, aliases) {
    STATE.data.profile.qa.push({
      id: RF.uid('qa'),
      question: question || '',
      aliases: aliases || '',
      answer: ''
    });
    saveNow();
    renderQA();
    updateCompletion();
    showSection('qa');
    setTimeout(function () {
      const cards = $all('#qa-list .repeat-card');
      const last = cards[cards.length - 1];
      const input = last && $('textarea[data-path$=".answer"]', last);
      if (input) input.focus();
    }, 30);
  }

  function addQATemplates() {
    const existing = new Set((STATE.data.profile.qa || []).map(function (item) {
      return RF.normalizeText(item.question);
    }));
    let added = 0;
    for (const template of QA_TEMPLATES) {
      if (existing.has(RF.normalizeText(template.question))) continue;
      STATE.data.profile.qa.push({
        id: RF.uid('qa'),
        question: template.question,
        aliases: template.aliases,
        answer: ''
      });
      added += 1;
    }
    if (!added) {
      showToast('常用的问答题都已经在列表里了');
      return;
    }
    saveNow();
    renderQA();
    updateCompletion();
    showToast('已添加 ' + added + ' 个常用问题，补充答案后即可使用');
  }

  function removeItem(collection, index) {
    const list = STATE.data.profile[collection];
    if (!Array.isArray(list) || index < 0 || index >= list.length) return;
    const labels = { education: '教育经历', work: '工作经历', projects: '项目经历', qa: '问答' };
    if (!window.confirm('确定删除这条' + (labels[collection] || '记录') + '吗？')) return;
    const removed = list[index];
    list.splice(index, 1);
    const prefix = removed && removed.id ? collection + '.' + removed.id + '.' : collection + '.';
    for (const domain of Object.keys(STATE.data.mappings || {})) {
      const map = STATE.data.mappings[domain];
      for (const key of Object.keys(map || {})) {
        if (String(map[key] || '').indexOf(prefix) === 0) delete map[key];
      }
    }
    saveNow();
    if (collection === 'education') renderEducation();
    if (collection === 'work') renderWork();
    if (collection === 'projects') renderProjects();
    if (collection === 'qa') renderQA();
    updateCompletion();
    showToast('已删除');
  }

  function handleFile(file) {
    if (!file) return;
    if (file.size > MAX_RESUME_BYTES) {
      showToast('文件超过 10MB，请压缩或换一份简历');
      return;
    }
    const allowed = /\.(pdf|doc|docx|png|jpe?g)$/i.test(file.name);
    if (!allowed) {
      showToast('只支持 PDF、Word、PNG、JPG 文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      STATE.data.profile.attachments.resume = {
        name: file.name,
        type: file.type || '',
        size: file.size,
        dataUrl: String(reader.result || ''),
        updatedAt: Date.now()
      };
      saveNow();
      renderAttachment();
      updateCompletion();
      showToast('简历附件已保存');
    };
    reader.onerror = function () {
      showToast('读取文件失败，请重试');
    };
    reader.readAsDataURL(file);
  }

  function exportData() {
    if (!STATE.data) return;
    const blob = new Blob([JSON.stringify(STATE.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const date = new Date();
    const stamp = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    link.href = url;
    link.download = '简历填表资料-' + stamp + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('已导出。文件包含个人信息，请妥善保管');
  }

  async function importData(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.profile) {
        showToast('不是有效的资料文件');
        return;
      }
      if (!window.confirm('导入会覆盖当前资料库，确定继续吗？')) return;
      const previousData = STATE.data;
      const previousDirty = STATE.dirty;
      STATE.data = RF.loadData(parsed);
      markDirty();
      const saved = await saveNow();
      if (!saved || !saved.ok) {
        STATE.data = previousData;
        STATE.dirty = previousDirty;
        renderAll();
        showToast(saved && saved.conflict ? '保存冲突，资料未导入' : '保存失败，资料未导入');
        return;
      }
      renderAll();
      showSection('basic');
      showToast('资料已导入');
    } catch (error) {
      console.warn('[ResumeFiller] import failed', error);
      showToast('导入失败：JSON 文件无法解析');
    }
  }

  function demoProfile() {
    return {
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
          description: '参与内部管理系统开发，负责接口设计与数据处理；使用 Python / FastAPI / MySQL，接口平均响应时间降低 30%。',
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
          description: '负责用户、商品和订单模块的接口与数据库设计，支持 1000+ 日活用户。'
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
          answer: '计算机科学与技术本科在读，熟悉 Python 和 Java，有后端接口开发和数据处理实习经历，习惯用测试和文档保证交付质量。'
        },
        {
          id: 'qa_demo_2',
          question: '你的优势',
          aliases: '个人优势, 特长',
          answer: '学习能力强，能快速阅读文档和定位问题；有完整的项目开发经验；沟通配合主动，能承担从需求到上线的完整流程。'
        }
      ]
    };
  }

  function fillEmpty(target, source) {
    if (!target || !source) return;
    for (const key of Object.keys(source)) {
      const value = source[key];
      if (Array.isArray(value)) {
        if (!Array.isArray(target[key]) || target[key].length === 0) target[key] = RF.clone(value);
        continue;
      }
      if (value && typeof value === 'object') {
        if (!target[key] || typeof target[key] !== 'object') target[key] = {};
        fillEmpty(target[key], value);
        continue;
      }
      if (target[key] == null || String(target[key]).trim() === '') target[key] = value;
    }
  }

  function loadDemo() {
    if (!window.confirm('将填入“张三”等假数据，仅用于测试扩展效果。请勿用这些假数据投递；测试后请清空并录入真实资料。继续吗？')) return;
    fillEmpty(STATE.data.profile, demoProfile());
    saveNow();
    renderAll();
    showToast('已填入测试假数据，请勿直接投递；测试后请清空并填真实资料');
  }

  function resetMappings() {
    if (!window.confirm('清除所有“字段 → 资料”的记忆？已填写的资料不会受影响。')) return;
    STATE.data.mappings = {};
    STATE.data.recent = [];
    saveNow();
    showToast('字段记忆已清除');
  }

  function clearAll() {
    if (!window.confirm('确定清空全部资料？包括基本信息、经历、问答和简历附件，此操作不可恢复。')) return;
    STATE.data = RF.defaultData();
    saveNow();
    renderAll();
    showSection('basic');
    showToast('资料已清空');
  }

  function processPathInput(target) {
    const path = target.getAttribute('data-path');
    setByPath(STATE.data.profile, path, target.value);
    if (path === 'basic.name') {
      handleNameChanged(target.value);
    } else if (path === 'basic.namePinyin' || path === 'basic.nameInitials' || path === 'basic.lastName' || path === 'basic.firstName') {
      target.dataset.auto = '0';
    }
    if (path === 'basic.birthday') updateAge();
    updateCompletion();
    scheduleSave();
  }

  function bindEvents() {
    $all('.nav-item').forEach(function (button) {
      button.addEventListener('click', function () {
        showSection(button.getAttribute('data-section'));
      });
    });

    document.addEventListener('input', function (event) {
      const target = event.target;
      if (!target || !target.matches) return;
      if (target.matches('[data-path]')) {
        processPathInput(target);
      } else if (target.matches('[data-setting]')) {
        STATE.data.settings[target.getAttribute('data-setting')] = target.checked;
        scheduleSave();
      }
    });

    document.addEventListener('change', function (event) {
      const target = event.target;
      if (!target || !target.matches) return;
      if (target.matches('[data-path]')) {
        processPathInput(target);
      } else if (target.matches('[data-setting]')) {
        STATE.data.settings[target.getAttribute('data-setting')] = target.checked;
        scheduleSave();
      }
    });

    document.addEventListener('click', function (event) {
      const remove = event.target.closest && event.target.closest('[data-remove]');
      if (remove) {
        removeItem(remove.getAttribute('data-remove'), Number(remove.getAttribute('data-index')));
        return;
      }
      const domainButton = event.target.closest && event.target.closest('[data-remove-domain]');
      if (domainButton) {
        const domain = domainButton.getAttribute('data-remove-domain');
        STATE.data.settings.disabledDomains = (STATE.data.settings.disabledDomains || []).filter(function (item) {
          return item !== domain;
        });
        saveNow();
        renderSettings();
        showToast('已恢复 ' + domain);
      }
    });

    $('#btn-add-education').addEventListener('click', addEducation);
    $('#btn-add-work').addEventListener('click', addWork);
    $('#btn-add-project').addEventListener('click', addProject);
    $('#btn-add-qa').addEventListener('click', function () { addQA('', ''); });
    $('#btn-add-qa-templates').addEventListener('click', addQATemplates);
    const generatePinyin = $('#btn-gen-pinyin');
    if (generatePinyin) {
      generatePinyin.addEventListener('click', function (event) {
        event.preventDefault();
        if (autoFillNameFields({ force: true })) showToast('已根据姓名重新生成拼音');
      });
    }
    const generateEnglish = $('#btn-gen-english');
    if (generateEnglish) {
      generateEnglish.addEventListener('click', function (event) {
        event.preventDefault();
        const generated = RF.namePinyin(STATE.data.profile.basic.name);
        if (!generated) {
          showToast('先填写中文姓名，再生成英文名');
          return;
        }
        const parts = generated.pinyin.split(/\s+/).filter(Boolean);
        const english = parts.length > 1 ? parts.slice(1).join(' ') + ' ' + parts[0] : parts[0] || '';
        setBasicField('basic.englishName', english);
        scheduleSave();
        showToast('已按拼音生成英文名：' + english);
      });
    }

    $('#btn-export').addEventListener('click', exportData);
    $('#btn-export-2').addEventListener('click', exportData);
    $('#btn-import').addEventListener('click', function () { $('#import-file').click(); });
    $('#btn-import-2').addEventListener('click', function () { $('#import-file').click(); });
    const conflictReload = $('#btn-conflict-reload');
    if (conflictReload) conflictReload.addEventListener('click', reloadLatest);
    const conflictOverwrite = $('#btn-conflict-overwrite');
    if (conflictOverwrite) conflictOverwrite.addEventListener('click', forceOverwrite);
    const retryLoadButton = $('#btn-retry-load');
    if (retryLoadButton) retryLoadButton.addEventListener('click', retryLoad);
    $('#import-file').addEventListener('change', function (event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      importData(file);
    });

    $('#btn-demo').addEventListener('click', loadDemo);
    $('#btn-reset-mappings').addEventListener('click', resetMappings);
    $('#btn-clear-all').addEventListener('click', clearAll);
    $('#btn-clear-domains').addEventListener('click', function () {
      STATE.data.settings.disabledDomains = [];
      saveNow();
      renderSettings();
      showToast('所有站点已恢复');
    });

    const resumeFile = $('#resume-file');
    const choose = $('#btn-choose-resume');
    const drop = $('#resume-drop');
    if (choose) choose.addEventListener('click', function () { resumeFile.click(); });
    if (drop) {
      drop.addEventListener('click', function (event) {
        if (event.target.closest('#btn-choose-resume')) return;
        resumeFile.click();
      });
      drop.addEventListener('dragover', function (event) {
        event.preventDefault();
        drop.classList.add('is-dragover');
      });
      drop.addEventListener('dragleave', function () {
        drop.classList.remove('is-dragover');
      });
      drop.addEventListener('drop', function (event) {
        event.preventDefault();
        drop.classList.remove('is-dragover');
        const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) handleFile(file);
      });
    }
    if (resumeFile) {
      resumeFile.addEventListener('change', function (event) {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (file) handleFile(file);
      });
    }
    $('#btn-remove-resume').addEventListener('click', function () {
      if (!window.confirm('移除已保存的简历附件？')) return;
      STATE.data.profile.attachments.resume = null;
      saveNow();
      renderAttachment();
      updateCompletion();
      showToast('简历附件已移除');
    });

    window.addEventListener('beforeunload', function () {
      if (STATE.saveTimer) {
        clearTimeout(STATE.saveTimer);
        STATE.saveTimer = null;
      }
      if (STATE.dirty && !STATE.readOnly && !STATE.conflict && STATE.data) {
        // Best effort: the async revision check may not finish during unload,
        // but avoiding a blind full write is safer than overwriting another tab.
        void saveNow();
      }
    });
  }

  async function applyImportedProfile(patch) {
    if (!patch || !STATE.data) return { ok: false, error: 'no-data', count: 0 };
    if (STATE.readOnly) {
      return { ok: false, error: 'read-only', count: 0 };
    }
    const profile = STATE.data.profile;
    const beforeProfile = RF.clone(profile);
    const previousName = String(profile.basic.name || '').trim();
    let count = 0;

    for (const key of Object.keys(patch.basic || {})) {
      const value = String(patch.basic[key] || '').trim();
      if (!value) continue;
      profile.basic[key] = value;
      count += 1;
    }
    if (String(profile.basic.name || '').trim() !== previousName && !patch.basic.namePinyin) {
      const generated = RF.namePinyin(profile.basic.name);
      if (generated) {
        profile.basic.namePinyin = generated.pinyin;
        profile.basic.nameInitials = generated.initials;
        if (!patch.basic.lastName) profile.basic.lastName = generated.lastName;
        if (!patch.basic.firstName) profile.basic.firstName = generated.firstName;
      }
    }
    for (const key of Object.keys(patch.intention || {})) {
      const value = String(patch.intention[key] || '').trim();
      if (!value) continue;
      profile.intention[key] = value;
      count += 1;
    }

    for (const candidate of patch.education || []) {
      if (!candidate) continue;
      const updateIndex = Number.isInteger(candidate.updateIndex) ? candidate.updateIndex : -1;
      if (!candidate.school && !candidate.degree && !candidate.major && updateIndex < 0) continue;
      const clean = RF.clone(candidate);
      delete clean.updateIndex;
      delete clean.appendDuplicate;
      if (updateIndex >= 0 && profile.education[updateIndex]) {
        const existing = profile.education[updateIndex];
        if ((!clean.school || RF.normalizeText(existing.school) === RF.normalizeText(clean.school)) &&
          (!clean.degree || RF.normalizeText(existing.degree) === RF.normalizeText(clean.degree)) &&
          (!clean.major || RF.normalizeText(existing.major) === RF.normalizeText(clean.major))) {
          Object.assign(existing, clean);
          count += 1;
          continue;
        }
      }
      const duplicate = (profile.education || []).some(function (item) {
        return RF.normalizeText(item.school) === RF.normalizeText(clean.school) &&
          RF.normalizeText(item.degree) === RF.normalizeText(clean.degree) &&
          RF.normalizeText(item.major) === RF.normalizeText(clean.major);
      });
      if (duplicate && !candidate.appendDuplicate) continue;
      clean.id = clean.id || RF.uid('edu');
      profile.education.push(clean);
      count += 1;
    }

    for (const candidate of patch.work || []) {
      if (!candidate) continue;
      const updateIndex = Number.isInteger(candidate.updateIndex) ? candidate.updateIndex : -1;
      if (!candidate.company && !candidate.title && updateIndex < 0) continue;
      const clean = RF.clone(candidate);
      delete clean.updateIndex;
      delete clean.appendDuplicate;
      if (updateIndex >= 0 && profile.work[updateIndex]) {
        const existing = profile.work[updateIndex];
        if ((!clean.company || RF.normalizeText(existing.company) === RF.normalizeText(clean.company)) &&
          (!clean.title || RF.normalizeText(existing.title) === RF.normalizeText(clean.title))) {
          Object.assign(existing, clean);
          count += 1;
          continue;
        }
      }
      const duplicate = (profile.work || []).some(function (item) {
        return RF.normalizeText(item.company) === RF.normalizeText(clean.company) &&
          RF.normalizeText(item.title) === RF.normalizeText(clean.title);
      });
      if (duplicate && !candidate.appendDuplicate) continue;
      clean.id = clean.id || RF.uid('work');
      profile.work.push(clean);
      count += 1;
    }

    for (const candidate of patch.projects || []) {
      if (!candidate) continue;
      const updateIndex = Number.isInteger(candidate.updateIndex) ? candidate.updateIndex : -1;
      if (!String(candidate.name || '').trim() && updateIndex < 0) continue;
      const clean = RF.clone(candidate);
      delete clean.updateIndex;
      delete clean.appendDuplicate;
      if (updateIndex >= 0 && profile.projects[updateIndex]) {
        const existing = profile.projects[updateIndex];
        if ((!clean.name || RF.normalizeText(existing.name) === RF.normalizeText(clean.name)) &&
          (!clean.role || RF.normalizeText(existing.role) === RF.normalizeText(clean.role))) {
          Object.assign(existing, clean);
          count += 1;
          continue;
        }
      }
      const duplicate = (profile.projects || []).some(function (item) {
        return RF.normalizeText(item.name) === RF.normalizeText(clean.name) &&
          RF.normalizeText(item.role) === RF.normalizeText(clean.role);
      });
      if (duplicate && !candidate.appendDuplicate) continue;
      clean.id = clean.id || RF.uid('prj');
      profile.projects.push(clean);
      count += 1;
    }

    for (const candidate of patch.qa || []) {
      const question = String(candidate.question || '').trim();
      const answer = String(candidate.answer || '').trim();
      if (!question || !answer) continue;
      const existing = (profile.qa || []).find(function (item) {
        return RF.normalizeText(item.question) === RF.normalizeText(question);
      });
      if (existing) {
        if (!String(existing.answer || '').trim()) {
          existing.answer = answer;
          count += 1;
        }
      } else {
        profile.qa.push({ id: RF.uid('qa'), question: question, aliases: '', answer: answer });
        count += 1;
      }
    }

    autoFillNameFields({});
    const saved = await saveNow();
    if (!saved || !saved.ok) {
      STATE.data.profile = beforeProfile;
      renderAll();
      return { ok: false, count: 0, error: saved && saved.error, conflict: !!(saved && saved.conflict) };
    }
    renderAll();
    showSection('basic');
    showToast(count ? '已导入 ' + count + ' 项资料，请逐项检查' : '没有新的资料可导入');
    return { ok: true, count: count };
  }

  window.RFOptionsApp = {
    getData: function () { return STATE.data; },
    applyImportedProfile: applyImportedProfile,
    renderAll: renderAll,
    showSection: showSection,
    showToast: showToast,
    saveNow: saveNow
  };

  async function retryLoad() {
    const button = $('#btn-retry-load');
    if (button) button.disabled = true;
    try {
      await initializeStorage();
      renderAll();
      showSection('basic');
      const basic = STATE.data.profile.basic || {};
      STATE.lastNameValue = String(basic.name || '').trim();
      if (basic.name && (!basic.namePinyin || !basic.nameInitials || !basic.lastName || !basic.firstName)) {
        autoFillNameFields({});
      }
      status('已保存', 'saved');
      showToast('已重新读取资料库');
    } catch (error) {
      console.warn('[ResumeFiller] retry load failed', error);
      STATE.readOnly = true;
      showStorageError();
      showToast('仍然无法读取资料，请检查扩展存储权限后刷新页面');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function handleStorageChange(changes, area) {
    if (area !== 'local' || !changes[RF.REVISION_KEY]) return;
    const newRevision = Number(changes[RF.REVISION_KEY].newValue || 0);
    if (!newRevision || newRevision === STATE.baseRevision || STATE.selfWriting || STATE.readOnly) return;
    if (STATE.dirty || STATE.conflict) {
      if (!STATE.conflict) enterConflict(newRevision);
      return;
    }
    void syncExternalChange();
  }

  async function init() {
    bindEvents();
    try {
      await initializeStorage();
      renderAll();
      showSection('basic');
      const initialBasic = STATE.data.profile.basic || {};
      STATE.lastNameValue = String(initialBasic.name || '').trim();
      if (initialBasic.name && (!initialBasic.namePinyin || !initialBasic.nameInitials || !initialBasic.lastName || !initialBasic.firstName)) {
        autoFillNameFields({});
      }
      status('已保存', 'saved');
    } catch (error) {
      console.warn('[ResumeFiller] options load failed', error);
      STATE.readOnly = true;
      STATE.data = RF.defaultData();
      renderAll();
      showSection('basic');
      showStorageError();
    }
    try {
      const manifest = chrome.runtime.getManifest();
      const label = $('#version-label');
      if (label) label.textContent = 'v' + manifest.version;
    } catch (error) {
      /* ignore */
    }
    chrome.storage.onChanged.addListener(handleStorageChange);
  }

  init();
})();
