/*
 * ResumeFiller field descriptor + semantic matcher.
 * The goal is to work on unknown job sites: infer the meaning of a field from
 * its label, placeholder, name/id, autocomplete attribute and surrounding text,
 * then rank the user's profile entries against it.
 */
(function (root) {
  'use strict';

  const RF = root.RFShared;

  const CANDIDATE_SELECTOR = [
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[role="combobox"]',
    '[aria-haspopup="listbox"]',
    '.ant-select',
    '.el-select',
    '.ivu-select',
    '.arco-select',
    '.semi-select',
    '.MuiSelect-root',
    '.select2-container',
    '.chosen-container',
    '.multiselect',
    '.vs__dropdown-toggle'
  ].join(',');

  const CUSTOM_TRIGGER_SELECTOR = [
    '[role="combobox"]',
    '[aria-haspopup="listbox"]',
    '.ant-select',
    '.el-select',
    '.ivu-select',
    '.arco-select',
    '.semi-select',
    '.MuiSelect-root',
    '.select2-container',
    '.chosen-container',
    '.multiselect',
    '.vs__dropdown-toggle'
  ].join(',');

  const AUTOCOMPLETE_MAP = {
    name: ['basic.name'],
    'given-name': ['basic.firstName'],
    'additional-name': ['basic.firstName'],
    'family-name': ['basic.lastName'],
    email: ['basic.email'],
    tel: ['basic.phone', 'basic.emergencyPhone'],
    'tel-national': ['basic.phone'],
    'tel-area-code': [],
    organization: ['work.0.company', 'education.0.school'],
    'street-address': ['basic.address'],
    'address-level1': ['basic.province'],
    'address-level2': ['basic.city'],
    'address-level3': ['basic.district'],
    'postal-code': ['basic.postalCode'],
    country: ['basic.country'],
    'country-name': ['basic.country'],
    bday: ['basic.birthday'],
    sex: ['basic.gender'],
    url: ['basic.website', 'basic.github', 'basic.linkedin']
  };

  const BASIC_FIELDS = [
    {
      id: 'basic.name',
      label: '姓名',
      aliases: ['姓名', '真实姓名', '申请人姓名', '候选人姓名', '中文姓名', '名字', 'full name', 'name', 'applicant name', 'candidate name'],
      priority: 20
    },
    {
      id: 'basic.englishName',
      label: '英文名',
      aliases: ['英文名', '英文姓名', 'english name', 'preferred name'],
      priority: 8
    },
    {
      id: 'basic.namePinyin',
      label: '姓名拼音',
      aliases: ['姓名拼音', '姓名全拼', '全拼', '拼音', 'pinyin', 'name pinyin', 'full pinyin'],
      priority: 7,
      type: 'pinyin'
    },
    {
      id: 'basic.nameInitials',
      label: '姓名首字母',
      aliases: ['姓名首字母', '姓名缩写', '拼音首字母', '拼音缩写', '首字母', '缩写', 'initials', 'name initials'],
      priority: 5,
      type: 'initials'
    },
    {
      id: 'basic.lastName',
      label: '姓',
      aliases: ['姓', '姓氏', 'last name', 'family name', 'surname'],
      priority: 12
    },
    {
      id: 'basic.firstName',
      label: '名',
      aliases: ['名', '名字', 'first name', 'given name'],
      priority: 12
    },
    {
      id: 'basic.gender',
      label: '性别',
      aliases: ['性别', 'gender', 'sex'],
      priority: 16,
      type: 'choice'
    },
    {
      id: 'basic.birthday',
      label: '出生日期',
      aliases: ['出生日期', '生日', '出生年月', '出生时间', 'date of birth', 'dob', 'birthday'],
      priority: 15,
      type: 'date'
    },
    {
      id: 'derived.age',
      label: '年龄',
      aliases: ['年龄', 'age'],
      priority: 12
    },
    {
      id: 'basic.phone',
      label: '手机',
      aliases: ['手机', '手机号', '手机号码', '联系电话', '电话', '联系方式', '移动电话', 'phone', 'mobile', 'telephone', 'tel', 'cell phone'],
      priority: 20
    },
    {
      id: 'basic.email',
      label: '邮箱',
      aliases: ['邮箱', '电子邮箱', '邮件', '电子邮件', 'email', 'e-mail', 'mail'],
      priority: 19
    },
    {
      id: 'basic.wechat',
      label: '微信',
      aliases: ['微信', '微信号', 'wechat', 'weixin'],
      priority: 10
    },
    {
      id: 'basic.qq',
      label: 'QQ',
      aliases: ['qq', 'qq号', 'qq号码'],
      priority: 6
    },
    {
      id: 'basic.idNumber',
      label: '身份证号',
      aliases: ['身份证', '身份证号', '身份证号码', '证件号', '证件号码', 'id number', 'identity number', 'id card'],
      priority: 12,
      sensitive: true
    },
    {
      id: 'basic.idExpiry',
      label: '身份证有效期',
      aliases: ['身份证有效期', '证件有效期', '身份证到期日', 'id expiry'],
      priority: 5
    },
    {
      id: 'basic.nationality',
      label: '国籍',
      aliases: ['国籍', 'nationality'],
      priority: 8
    },
    {
      id: 'basic.country',
      label: '国家',
      aliases: ['国家', '国家地区', 'country', 'country region'],
      priority: 7
    },
    {
      id: 'basic.province',
      label: '省份',
      aliases: ['省', '省份', '现居省份', '所在省份', 'province', 'state'],
      priority: 10
    },
    {
      id: 'basic.city',
      label: '城市',
      aliases: ['城市', '市', '现居城市', '所在城市', '居住城市', 'city'],
      priority: 11
    },
    {
      id: 'basic.district',
      label: '区县',
      aliases: ['区', '区县', '所在区县', '居住区县', 'district'],
      priority: 8
    },
    {
      id: 'basic.address',
      label: '详细地址',
      aliases: ['地址', '详细地址', '现居住地', '现居地址', '通讯地址', '联系地址', '住址', 'address', 'current address', 'street address'],
      priority: 12
    },
    {
      id: 'derived.fullAddress',
      label: '完整地址',
      aliases: ['完整地址', '邮寄地址', '通讯地址', '联系地址', 'full address', 'mailing address'],
      priority: 8
    },
    {
      id: 'basic.postalCode',
      label: '邮编',
      aliases: ['邮编', '邮政编码', 'zip', 'zip code', 'postal code'],
      priority: 5
    },
    {
      id: 'basic.hometown',
      label: '籍贯',
      aliases: ['籍贯', '老家', '户籍所在地', '户口所在地', 'hometown'],
      priority: 8
    },
    {
      id: 'basic.ethnicity',
      label: '民族',
      aliases: ['民族', 'ethnicity', 'ethnic group'],
      priority: 7
    },
    {
      id: 'basic.politics',
      label: '政治面貌',
      aliases: ['政治面貌', '政治身份', 'political status'],
      priority: 7
    },
    {
      id: 'basic.maritalStatus',
      label: '婚姻状况',
      aliases: ['婚姻状况', '婚否', '婚姻', 'marital status'],
      priority: 7
    },
    {
      id: 'basic.height',
      label: '身高',
      aliases: ['身高', 'height'],
      priority: 4
    },
    {
      id: 'basic.weight',
      label: '体重',
      aliases: ['体重', 'weight'],
      priority: 4
    },
    {
      id: 'basic.currentStatus',
      label: '当前状态',
      aliases: ['当前状态', '求职状态', '在职状态', '目前状态', 'current status'],
      priority: 7
    },
    {
      id: 'basic.emergencyContact',
      label: '紧急联系人',
      aliases: ['紧急联系人', '紧急联系人姓名', '紧急联系', 'emergency contact'],
      priority: 5
    },
    {
      id: 'basic.emergencyPhone',
      label: '紧急联系人电话',
      aliases: ['紧急联系人电话', '紧急联系电话', '紧急号码', 'emergency phone', 'emergency contact phone'],
      priority: 5
    },
    {
      id: 'basic.emergencyRelation',
      label: '与本人关系',
      aliases: ['与本人关系', '紧急联系人关系', '关系', 'relationship'],
      priority: 3
    },
    {
      id: 'basic.github',
      label: 'GitHub',
      aliases: ['github', 'github地址', 'github链接', '代码仓库'],
      priority: 5
    },
    {
      id: 'basic.linkedin',
      label: 'LinkedIn',
      aliases: ['linkedin', '领英', 'linkedin地址'],
      priority: 4
    },
    {
      id: 'basic.website',
      label: '个人网站',
      aliases: ['个人网站', '个人主页', '作品集', '博客', 'portfolio', 'website', 'blog', '个人链接'],
      priority: 5
    }
  ];

  const DEGREE_RANK = {
    高中: 1,
    中专: 2,
    大专: 3,
    本科: 4,
    硕士: 5,
    博士: 6,
    其他: 0
  };

  function normalizeArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function cleanLabel(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .replace(/^[\s*＊]+|[\s*＊]+$/g, '')
      .replace(/[：:]\s*$/g, '')
      .replace(/[（(]\s*(必填|选填|必选|可选)\s*[)）]\s*$/g, '')
      .replace(/^(请输入|请填写|请选择|输入|填写|选择)\s*/g, '')
      .trim();
  }

  function textOf(node) {
    if (!node) return '';
    return String(node.innerText || node.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function decodeName(value) {
    return String(value == null ? '' : value)
      .replace(/\[\]/g, ' ')
      .replace(/[._\-[\]]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isFormControl(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || node.isContentEditable;
  }

  function isOurUI(node) {
    if (!node || node.nodeType !== 1) return false;
    return !!node.closest('[data-resume-filler-root]');
  }

  function isVisible(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.hidden) return false;
    if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') {
      // Some custom widgets keep aria-hidden on a hidden native input, but the
      // trigger may still be visible. Callers can pass the trigger instead.
      return false;
    }
    const rect = node.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    let style;
    try {
      style = getComputedStyle(node);
    } catch (error) {
      return false;
    }
    if (!style) return false;
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    if (Number(style.opacity) < 0.05) return false;
    return true;
  }

  function isEditableTextInput(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'email', 'tel', 'url', 'number', 'date', 'month', 'search', 'password'].indexOf(type) >= 0;
  }

  function findLabelFor(el, label) {
    if (!label) return null;
    if (label.control) return label.control;
    if (label.htmlFor) {
      try {
        const found = label.ownerDocument.getElementById(label.htmlFor);
        if (found) return found;
      } catch (error) {
        /* ignore invalid selector */
      }
    }
    return label.querySelector('input,textarea,select,[contenteditable="true"],[role="combobox"]');
  }

  function resolveAriaLabelledBy(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').trim();
    if (!ids) return '';
    const doc = el.ownerDocument || document;
    const parts = [];
    for (const id of ids.split(/\s+/)) {
      const node = doc.getElementById(id);
      const text = textOf(node);
      if (text) parts.push(text);
    }
    return parts.join(' ');
  }

  function previousText(el) {
    if (!el || !el.previousElementSibling) return '';
    let node = el.previousElementSibling;
    let guard = 0;
    while (node && guard < 4) {
      if (!isFormControl(node)) {
        const text = textOf(node);
        if (text && text.length <= 140 && !/^[\d\s.,:：;；-]+$/.test(text)) return text;
      }
      node = node.previousElementSibling;
      guard += 1;
    }
    return '';
  }

  function tableCellText(el) {
    const cell = el.closest('td,th');
    if (!cell) return '';
    let prev = cell.previousElementSibling;
    let guard = 0;
    while (prev && guard < 3) {
      const text = textOf(prev);
      if (text && text.length <= 140) return text;
      prev = prev.previousElementSibling;
      guard += 1;
    }
    return '';
  }

  function directTexts(node) {
    const parts = [];
    if (!node) return parts;
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = String(child.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) parts.push(text);
      }
    }
    return parts;
  }

  function labelledChildText(node) {
    if (!node || node.nodeType !== 1) return '';
    const children = node.children || [];
    for (const child of children) {
      if (child.tagName === 'LABEL' || child.tagName === 'LEGEND') {
        const text = textOf(child);
        if (text && text.length <= 140) return text;
      }
      const className = typeof child.className === 'string' ? child.className : '';
      if (/(^|[\s_-])(label|title|question|field-label|form-label)([\s_-]|$)/i.test(className)) {
        const text = textOf(child);
        if (text && text.length <= 140) return text;
      }
    }
    return '';
  }

  function parentTexts(el) {
    const parts = [];
    let node = el.parentElement;
    let guard = 0;
    while (node && guard < 4) {
      const tag = node.tagName;
      if (tag === 'BODY' || tag === 'HTML' || tag === 'FORM') break;
      // Do not climb into a grid/list that contains other fields: its first
      // label is likely another question, not this field's label.
      if (node !== el.parentElement) {
        let controls = 0;
        try {
          controls = node.querySelectorAll('input,textarea,select,[contenteditable="true"],[role="combobox"]').length;
        } catch (error) {
          controls = 0;
        }
        if (controls > 1) break;
      }
      const direct = directTexts(node).join(' ');
      if (direct && direct.length <= 140) parts.push(direct);
      const labelled = labelledChildText(node);
      if (labelled) parts.push(labelled);
      if (parts.length >= 2) break;
      node = node.parentElement;
      guard += 1;
    }
    return parts;
  }

  function getLabels(el) {
    const parts = [];
    if (el.labels && el.labels.length) {
      for (const label of el.labels) {
        const text = textOf(label);
        if (text) parts.push(text);
      }
    }
    const closestLabel = el.closest && el.closest('label');
    if (closestLabel) {
      const text = textOf(closestLabel);
      if (text) parts.push(text);
    }
    return parts;
  }

  function getRadioGroup(el) {
    const name = el.name;
    if (!name) return [el];
    const scope = el.form || el.ownerDocument || document;
    try {
      const nodes = Array.from(scope.querySelectorAll('input[type="radio"][name="' + CSS.escape(name) + '"]'));
      return nodes.length ? nodes : [el];
    } catch (error) {
      return [el];
    }
  }

  function commonAncestor(nodes) {
    if (!nodes.length) return null;
    let node = nodes[0].parentElement;
    while (node) {
      if (nodes.every((item) => node.contains(item))) return node;
      node = node.parentElement;
    }
    return null;
  }

  function radioGroupLabel(el) {
    const radios = getRadioGroup(el);
    const common = commonAncestor(radios);
    const candidates = [];
    const optionLabels = new Set();
    for (const radio of radios) {
      if (radio.labels && radio.labels.length) {
        for (const label of radio.labels) {
          const text = cleanLabel(textOf(label));
          if (text) optionLabels.add(RF.normalizeText(text));
        }
      }
      const closest = radio.closest && radio.closest('label');
      if (closest) {
        const text = cleanLabel(textOf(closest));
        if (text) optionLabels.add(RF.normalizeText(text));
      }
      const aria = cleanLabel(radio.getAttribute('aria-label'));
      if (aria) optionLabels.add(RF.normalizeText(aria));
    }

    if (common) {
      const legend = common.querySelector && common.querySelector('legend');
      if (legend) candidates.push(textOf(legend));
      const labelled = labelledChildText(common);
      if (labelled) candidates.push(labelled);
      const direct = directTexts(common).join(' ');
      if (direct) candidates.push(direct);
      const prev = previousText(common);
      if (prev) candidates.push(prev);
      if (common.parentElement) {
        const parentDirect = directTexts(common.parentElement).join(' ');
        if (parentDirect) candidates.push(parentDirect);
        const parentPrev = previousText(common);
        if (parentPrev) candidates.push(parentPrev);
      }
      const table = tableCellText(common);
      if (table) candidates.push(table);
    }
    const name = decodeName(el.name);
    if (name) candidates.push(name);

    function isOnlyOptionLabels(value) {
      const norm = RF.normalizeText(value);
      if (!norm) return true;
      if (optionLabels.has(norm)) return true;
      let rest = norm;
      for (const option of optionLabels) {
        if (option) rest = rest.split(option).join('');
      }
      return !rest;
    }

    return candidates
      .map(cleanLabel)
      .filter((text) => text && !isOnlyOptionLabels(text));
  }

  function collectLabelParts(el, kind) {
    const parts = [];
    const add = (value) => {
      const text = cleanLabel(value);
      if (!text) return;
      if (text.length > 160) return;
      const norm = RF.normalizeText(text);
      if (!norm) return;
      if (parts.some((item) => RF.normalizeText(item) === norm)) return;
      parts.push(text);
    };

    if (kind === 'radio') {
      for (const text of radioGroupLabel(el)) add(text);
    } else {
      for (const text of getLabels(el)) add(text);
    }

    const aria = el.getAttribute('aria-label');
    if (aria) add(aria);
    const labelledBy = resolveAriaLabelledBy(el);
    if (labelledBy) add(labelledBy);

    for (const attr of ['data-label', 'data-field-label', 'data-title']) {
      const value = el.getAttribute(attr);
      if (value) add(value);
    }

    const prev = previousText(el);
    if (prev) add(prev);
    const table = tableCellText(el);
    if (table) add(table);

    const placeholder = el.getAttribute('placeholder');
    if (placeholder) add(placeholder);

    for (const text of parentTexts(el)) add(text);

    const title = el.getAttribute('title');
    if (title) add(title);

    const name = decodeName(el.getAttribute('name'));
    if (name) add(name);
    const id = decodeName(el.getAttribute('id'));
    if (id) add(id);
    const dataName = decodeName(el.getAttribute('data-name') || el.getAttribute('data-field'));
    if (dataName) add(dataName);

    return parts;
  }

  function findCustomTrigger(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === 'INPUT' && el.list) return null;
    let trigger = null;
    try {
      trigger = el.closest(CUSTOM_TRIGGER_SELECTOR);
    } catch (error) {
      trigger = null;
    }
    if (trigger) return trigger;

    // Unknown component libraries: look for a nearby select-like wrapper, but
    // only when the input is readonly or the wrapper explicitly exposes a listbox.
    let node = el.parentElement;
    let guard = 0;
    while (node && guard < 4) {
      const className = typeof node.className === 'string' ? node.className : '';
      if (/select/i.test(className) && !/selection|selected/i.test(className)) {
        if (el.readOnly || el.getAttribute('role') === 'combobox' || node.querySelector('[role="listbox"],[aria-haspopup="listbox"]')) {
          return node;
        }
      }
      node = node.parentElement;
      guard += 1;
    }
    return null;
  }

  function getInputType(el, kind) {
    if (kind === 'select' || kind === 'textarea' || kind === 'radio' || kind === 'checkbox' || kind === 'file' || kind === 'contenteditable' || kind === 'custom-select') {
      return kind;
    }
    return (el.getAttribute('type') || 'text').toLowerCase();
  }

  function getForm(el) {
    if (el.form) return el.form;
    return el.closest ? el.closest('form') : null;
  }

  function isLoginField(el) {
    const form = getForm(el);
    if (form) {
      try {
        if (form.querySelector('input[type="password"]')) return true;
      } catch (error) {
        /* ignore */
      }
    }
    const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/current-password|new-password|username/.test(autocomplete)) return true;
    const name = (el.getAttribute('name') || '').toLowerCase();
    const id = (el.getAttribute('id') || '').toLowerCase();
    if (/^(username|user_name|login|loginname|account)$/.test(name) || /^(username|login|account)$/.test(id)) {
      const doc = el.ownerDocument || document;
      if (doc.querySelector('input[type="password"]')) return true;
    }
    return false;
  }

  function isSearchField(el, text) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'search') return true;
    const name = (el.getAttribute('name') || '').toLowerCase();
    const id = (el.getAttribute('id') || '').toLowerCase();
    const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
    if (/(^|[\s_-])(search|query|keyword|kw)([\s_-]|$)/.test(name) || /(^|[\s_-])(search|query|keyword|kw)([\s_-]|$)/.test(id)) {
      return true;
    }
    if (/^(搜索|查找|检索|search)/.test(placeholder) || /^(搜索|查找|检索|search)/.test(text)) return true;
    return false;
  }

  function isCaptchaField(text) {
    return /验证码|校验码|短信验证码|动态码|安全码|captcha|verification code|security code/i.test(text);
  }

  function elementIndex(el) {
    const doc = el.ownerDocument || document;
    const nodes = doc.querySelectorAll(CANDIDATE_SELECTOR);
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i] === el) return i;
    }
    return -1;
  }

  function getAnchor(el, kind, trigger) {
    if (kind === 'custom-select' && trigger) return trigger;
    if (kind === 'radio' || kind === 'checkbox') {
      if (el.closest && el.closest('label')) return el.closest('label');
      return el;
    }
    if (kind === 'file') {
      if (el.labels && el.labels.length) return el.labels[0];
      if (el.closest && el.closest('label')) return el.closest('label');
      return el;
    }
    return el;
  }

  function describeField(rawEl) {
    if (!rawEl || rawEl.nodeType !== 1) return null;
    if (isOurUI(rawEl)) return null;

    let el = rawEl;
    if (el.tagName === 'LABEL') {
      const control = findLabelFor(el);
      if (!control) return null;
      el = control;
    }

    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return null;

    const tag = el.tagName;
    const rawType = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'INPUT' && (rawType === 'hidden' || rawType === 'password' || rawType === 'submit' || rawType === 'button' || rawType === 'reset' || rawType === 'image')) {
      return null;
    }
    if (tag === 'BUTTON' || tag === 'A') return null;

    const trigger = findCustomTrigger(el);
    let kind;
    if (tag === 'SELECT') kind = trigger && !isVisible(el) ? 'custom-select' : 'select';
    else if (tag === 'TEXTAREA') kind = 'textarea';
    else if (tag === 'INPUT' && rawType === 'radio') kind = 'radio';
    else if (tag === 'INPUT' && rawType === 'checkbox') kind = 'checkbox';
    else if (tag === 'INPUT' && rawType === 'file') kind = 'file';
    else if (el.isContentEditable) kind = 'contenteditable';
    else if (trigger) kind = 'custom-select';
    else kind = 'text';

    if (kind === 'text' && tag !== 'INPUT') return null;

    const anchor = getAnchor(el, kind, trigger);
    if (!isVisible(anchor)) return null;

    const inputType = getInputType(el, kind);
    const labelParts = collectLabelParts(el, kind);
    let labelText = labelParts.join(' ');
    if (!labelText) labelText = decodeName(el.getAttribute('name')) || decodeName(el.getAttribute('id')) || '';
    const primaryLabel = cleanLabel(labelParts[0] || labelText || inputType);
    const normText = RF.normalizeText(labelText);
    const contextText = [
      labelText,
      el.getAttribute('name') || '',
      el.getAttribute('id') || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('autocomplete') || '',
      inputType
    ].join(' ').toLowerCase();

    const login = isLoginField(el);
    const search = isSearchField(el, labelText);
    const captcha = isCaptchaField(contextText);

    if (search || captcha) return null;

    const name = el.getAttribute('name') || '';
    const id = el.getAttribute('id') || '';
    const domain = location.hostname || location.origin || 'local';
    const labelKey = normText || RF.normalizeText(primaryLabel) || RF.normalizeText(inputType);
    const nameKey = RF.normalizeText(name || id || '');
    const baseFingerprint = [domain, labelKey, nameKey, inputType].join('::');
    const index = kind === 'radio' ? 0 : elementIndex(trigger || el);
    const fingerprint = baseFingerprint + '::' + index;

    return {
      el: el,
      tag: tag,
      kind: kind,
      inputType: inputType,
      trigger: trigger,
      anchorEl: anchor,
      labelParts: labelParts,
      labelText: labelText,
      primaryLabel: primaryLabel,
      normText: normText,
      contextText: contextText,
      name: name,
      id: id,
      placeholder: el.getAttribute('placeholder') || '',
      autocomplete: (el.getAttribute('autocomplete') || '').toLowerCase(),
      readonly: !!el.readOnly,
      isLoginField: login,
      isSearchField: search,
      isCaptchaField: captcha,
      domain: domain,
      baseFingerprint: baseFingerprint,
      fingerprint: fingerprint,
      autocompleteName: (function () {
        const parts = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
        return parts[parts.length - 1] || '';
      })(),
      isDate: inputType === 'date' || inputType === 'month'
    };
  }

  function makeEntry(id, label, value, group, aliases, options) {
    const opts = options || {};
    const textValue = String(value == null ? '' : value).trim();
    if (!textValue) return null;
    const allAliases = [label].concat(aliases || []).map((item) => String(item || '').trim()).filter(Boolean);
    const uniqueAliases = [];
    const seen = new Set();
    for (const alias of allAliases) {
      const key = RF.normalizeText(alias);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      uniqueAliases.push(alias);
    }
    return {
      id: id,
      label: label,
      value: textValue,
      group: group,
      type: opts.type || 'text',
      sensitive: !!opts.sensitive,
      priority: Number(opts.priority) || 0,
      aliases: uniqueAliases,
      normAliases: uniqueAliases.map((item) => RF.normalizeText(item)).filter(Boolean),
      file: opts.file || null,
      meta: opts.meta || null,
      searchText: RF.normalizeText([label, textValue, group].concat(uniqueAliases).join(' ')),
      rawText: [label, textValue, group].concat(uniqueAliases).join(' ').toLowerCase()
    };
  }

  function joinAddress(parts) {
    const clean = parts.map((item) => String(item || '').trim()).filter(Boolean);
    const unique = [];
    for (const item of clean) {
      if (!unique.length || !unique[unique.length - 1].endsWith(item)) unique.push(item);
    }
    return unique.join('');
  }

  function buildEntries(data) {
    const entries = [];
    const add = (entry) => {
      if (entry) entries.push(entry);
    };
    const profile = data.profile || {};
    const basic = profile.basic || {};

    for (const def of BASIC_FIELDS) {
      const key = def.id.replace(/^basic\./, '');
      let value = basic[key];
      if (def.id === 'derived.age') value = RF.ageFromBirthday(basic.birthday);
      if (def.id === 'derived.fullAddress') {
        value = joinAddress([basic.province, basic.city, basic.district, basic.address]);
      }
      add(
        makeEntry(def.id, def.label, value, '基本信息', def.aliases, {
          type: def.type,
          sensitive: def.sensitive,
          priority: def.priority
        })
      );
    }

    const birthdayParts = RF.parseDateParts(basic.birthday);
    if (birthdayParts && birthdayParts.year) {
      add(makeEntry('derived.birthYear', '出生年份', birthdayParts.year, '基本信息', ['出生年份', '出生年', 'year of birth'], {
        type: 'choice',
        priority: 5
      }));
      if (birthdayParts.month) {
        add(makeEntry('derived.birthMonth', '出生月份', birthdayParts.month, '基本信息', ['出生月份', '出生月', 'birth month'], {
          type: 'choice',
          priority: 4
        }));
      }
      if (birthdayParts.day) {
        add(makeEntry('derived.birthDay', '出生日', birthdayParts.day, '基本信息', ['出生日', '出生日期中的日', 'birth day'], {
          type: 'choice',
          priority: 4
        }));
      }
    }
    if (/^1[3-9]\d{9}$/.test(String(basic.phone || '').replace(/[\s-]/g, ''))) {
      add(makeEntry('derived.phoneCountryCode', '手机国家区号', '+86', '基本信息', ['国家代码', '国家区号', '国际区号', '手机区号', '区号', 'country code', 'phone code'], {
        type: 'choice',
        priority: 3
      }));
    }

    const education = normalizeArray(profile.education);
    education.forEach((item, index) => {
      const key = item.id || index;
      const suffix = index === 0 ? '' : '（教育经历' + (index + 1) + '）';
      const eduAliases = ['学校', '毕业学校', '毕业院校', '院校', '就读学校', 'school', 'university', 'college'];
      add(
        makeEntry('education.' + key + '.school', '毕业院校' + suffix, item.school, '教育经历', eduAliases, {
          priority: index === 0 ? 14 : 8,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.degree', '学历' + suffix, item.degree, '教育经历', ['学历', '学位', '最高学历', 'degree', 'education'], {
          type: 'choice',
          priority: index === 0 ? 15 : 7,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.major', '专业' + suffix, item.major, '教育经历', ['专业', '所学专业', '就读专业', 'major', 'field of study'], {
          priority: index === 0 ? 13 : 7,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.startDate', '入学时间' + suffix, item.startDate, '教育经历', ['入学时间', '开始时间', '就读起始时间', 'start date'], {
          type: 'date',
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.endDate', '毕业时间' + suffix, item.endDate, '教育经历', ['毕业时间', '毕业日期', '结束时间', 'graduation date', 'end date'], {
          type: 'date',
          priority: index === 0 ? 10 : 5,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.gpa', 'GPA' + suffix, item.gpa, '教育经历', ['gpa', '绩点', '平均绩点', '成绩'], {
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.ranking', '排名' + suffix, item.ranking, '教育经历', ['排名', '专业排名', '年级排名', 'ranking'], {
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('education.' + key + '.city', '学校城市' + suffix, item.city, '教育经历', ['学校城市', '院校所在地', '学校所在地'], {
          priority: 3,
          meta: { index: index }
        })
      );
    });

    if (education.length) {
      const sorted = education.slice().sort((a, b) => (DEGREE_RANK[b.degree] || 0) - (DEGREE_RANK[a.degree] || 0));
      const highest = sorted[0];
      add(
        makeEntry('derived.highestDegree', '最高学历', highest.degree, '教育经历', ['最高学历', '学历', '学位', 'degree'], {
          type: 'choice',
          priority: 16
        })
      );
      add(
        makeEntry('derived.graduationYear', '毕业年份', (RF.parseDateParts(highest.endDate) || {}).year, '教育经历', ['毕业年份', '毕业年度', 'graduation year'], {
          priority: 8
        })
      );
    }

    const work = normalizeArray(profile.work);
    work.forEach((item, index) => {
      const key = item.id || index;
      const suffix = index === 0 ? '' : '（工作经历' + (index + 1) + '）';
      const currentAliases = index === 0 ? ['当前公司', '现任公司', '最近公司', '目前公司'] : [];
      add(
        makeEntry('work.' + key + '.company', '公司' + suffix, item.company, '工作经历', ['公司', '单位', '公司名称', '工作单位', 'company', 'employer'].concat(currentAliases), {
          priority: index === 0 ? 14 : 8,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.title', '职位' + suffix, item.title, '工作经历', ['职位', '岗位', '职务', 'job title', 'position', 'title'].concat(index === 0 ? ['当前职位', '现任职位', '目前职位'] : []), {
          priority: index === 0 ? 13 : 7,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.startDate', '入职时间' + suffix, item.startDate, '工作经历', ['入职时间', '开始时间', '工作开始时间', 'start date'], {
          type: 'date',
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.endDate', '离职时间' + suffix, item.endDate, '工作经历', ['离职时间', '结束时间', '工作结束时间', 'end date'], {
          type: 'date',
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.city', '工作城市' + suffix, item.city, '工作经历', ['工作城市', '工作地点', '城市'], {
          priority: 3,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.description', '工作内容' + suffix, item.description, '工作经历', ['工作内容', '工作描述', '职责', '工作职责', 'description', 'responsibilities'], {
          type: 'textarea',
          priority: 6,
          meta: { index: index }
        })
      );
      add(
        makeEntry('work.' + key + '.leaveReason', '离职原因' + suffix, item.leaveReason, '工作经历', ['离职原因', '辞职原因', 'reason for leaving'], {
          type: 'textarea',
          priority: 3,
          meta: { index: index }
        })
      );
    });

    const projects = normalizeArray(profile.projects);
    projects.forEach((item, index) => {
      const key = item.id || index;
      const suffix = index === 0 ? '' : '（项目' + (index + 1) + '）';
      add(
        makeEntry('projects.' + key + '.name', '项目名称' + suffix, item.name, '项目经历', ['项目名称', '项目', 'project', 'project name'], {
          priority: index === 0 ? 8 : 5,
          meta: { index: index }
        })
      );
      add(
        makeEntry('projects.' + key + '.role', '项目角色' + suffix, item.role, '项目经历', ['项目角色', '担任角色', 'role'], {
          priority: 4,
          meta: { index: index }
        })
      );
      add(
        makeEntry('projects.' + key + '.startDate', '项目开始时间' + suffix, item.startDate, '项目经历', ['项目开始时间', '开始时间', 'start date'], {
          type: 'date',
          priority: 3,
          meta: { index: index }
        })
      );
      add(
        makeEntry('projects.' + key + '.endDate', '项目结束时间' + suffix, item.endDate, '项目经历', ['项目结束时间', '结束时间', 'end date'], {
          type: 'date',
          priority: 3,
          meta: { index: index }
        })
      );
      add(
        makeEntry('projects.' + key + '.link', '项目链接' + suffix, item.link, '项目经历', ['项目链接', '项目地址', 'link', 'project url'], {
          priority: 2,
          meta: { index: index }
        })
      );
      add(
        makeEntry('projects.' + key + '.description', '项目描述' + suffix, item.description, '项目经历', ['项目描述', '项目内容', '项目职责', 'description'], {
          type: 'textarea',
          priority: 4,
          meta: { index: index }
        })
      );
    });

    const intention = profile.intention || {};
    const intentionDefs = [
      {
        key: 'position',
        label: '意向岗位',
        aliases: ['意向岗位', '应聘职位', '期望职位', '目标岗位', '申请职位', '求职岗位', 'position applied', 'desired position', 'job title'],
        priority: 14
      },
      {
        key: 'city',
        label: '期望城市',
        aliases: ['期望城市', '意向城市', '工作地点', '期望工作地点', '期望地点', 'preferred location', 'desired city'],
        priority: 12
      },
      {
        key: 'salary',
        label: '期望薪资',
        aliases: ['期望薪资', '期望薪水', '薪资要求', '期望月薪', 'expected salary', 'salary expectation'],
        priority: 10
      },
      {
        key: 'jobType',
        label: '求职类型',
        aliases: ['求职类型', '工作性质', '招聘类型', 'job type', 'employment type'],
        priority: 8,
        type: 'choice'
      },
      {
        key: 'availability',
        label: '到岗时间',
        aliases: ['到岗时间', '可入职时间', '最快到岗', '入职时间', 'available date', 'availability'],
        priority: 9
      },
      {
        key: 'industry',
        label: '期望行业',
        aliases: ['期望行业', '意向行业', 'industry'],
        priority: 6
      },
      {
        key: 'experienceYears',
        label: '工作年限',
        aliases: ['工作年限', '工作经验', '经验年限', '从业年限', 'years of experience'],
        priority: 8
      },
      {
        key: 'currentSalary',
        label: '当前薪资',
        aliases: ['当前薪资', '目前薪资', '现有薪资', 'current salary'],
        priority: 5
      }
    ];
    for (const def of intentionDefs) {
      add(
        makeEntry('intention.' + def.key, def.label, intention[def.key], '求职意向', def.aliases, {
          type: def.type,
          priority: def.priority
        })
      );
    }

    for (const item of normalizeArray(profile.qa)) {
      const question = String(item.question || '').trim();
      if (!question) continue;
      const aliasList = String(item.aliases || '')
        .split(/[,，;；\n]/)
        .map((part) => part.trim())
        .filter(Boolean);
      add(
        makeEntry('qa.' + (item.id || question), question, item.answer, '常见问答', [question].concat(aliasList), {
          type: 'textarea',
          priority: 6,
          meta: { id: item.id || '' }
        })
      );
    }

    const resume = profile.attachments && profile.attachments.resume;
    if (resume && resume.dataUrl) {
      add(
        makeEntry('attachment.resume', '简历附件', resume.name || '简历文件', '附件', ['简历', '简历附件', '附件', '上传简历', 'resume', 'cv', 'attachment'], {
          type: 'file',
          file: resume,
          priority: 10
        })
      );
    }

    entries.sort((a, b) => {
      const groupDiff = RF.GROUP_ORDER.indexOf(a.group) - RF.GROUP_ORDER.indexOf(b.group);
      if (groupDiff) return groupDiff;
      return b.priority - a.priority || a.label.localeCompare(b.label, 'zh-CN');
    });
    return entries;
  }

  function bigrams(text) {
    const out = [];
    for (let i = 0; i < text.length - 1; i += 1) out.push(text.slice(i, i + 2));
    return out;
  }

  function diceSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const left = bigrams(a);
    const right = bigrams(b);
    if (!left.length || !right.length) return 0;
    const counts = new Map();
    for (const item of left) counts.set(item, (counts.get(item) || 0) + 1);
    let overlap = 0;
    for (const item of right) {
      const count = counts.get(item) || 0;
      if (count > 0) {
        overlap += 1;
        counts.set(item, count - 1);
      }
    }
    return (2 * overlap) / (left.length + right.length);
  }

  function entryIdMatches(entry, prefix) {
    return entry.id === prefix || entry.id.startsWith(prefix + '.');
  }

  function applyAdjustments(entry, score, adjustments) {
    let result = score;
    for (const key of Object.keys(adjustments)) {
      if (entryIdMatches(entry, key)) result += adjustments[key];
    }
    return result;
  }

  const CONTEXT_RULES = [
    {
      test: /验证码|校验码|短信验证|动态码|安全码|captcha|verification code/i,
      skip: true
    },
    {
      test: /密码|password/i,
      skip: true
    },
    {
      test: /紧急联系人|紧急联系|家长|父亲|母亲|监护人|推荐人|证明人/,
      adjust: {
        'basic.emergencyContact': 100,
        'basic.emergencyPhone': 100,
        'basic.emergencyRelation': 80,
        'basic.name': -90,
        'basic.phone': -90,
        'basic.email': -90
      }
    },
    {
      test: /身份证.*有效期|证件.*有效期|有效期/,
      adjust: {
        'basic.idExpiry': 110,
        'basic.idNumber': -100
      }
    },
    {
      test: /教育|学校|学历|专业|毕业|院校|就读/,
      adjust: {
        'education': 32,
        'derived.highestDegree': 30,
        'derived.graduationYear': 30,
        'work': -20
      }
    },
    {
      test: /工作|公司|单位|职位|职务|入职|离职|在职/,
      adjust: {
        'work': 32,
        'education': -15
      }
    },
    {
      test: /项目|课题/,
      adjust: {
        'projects': 40
      }
    },
    {
      test: /期望|意向|应聘|申请|目标岗位|求职/,
      adjust: {
        'intention': 35,
        'work': -12
      }
    },
    {
      test: /当前|现任|目前|最近/,
      adjust: {
        'work.0': 28
      }
    },
    {
      test: /薪资|薪酬|待遇/,
      adjust: {
        'intention.salary': 45,
        'intention.currentSalary': -20
      }
    },
    {
      test: /当前薪资|目前薪资|现有薪资/,
      adjust: {
        'intention.currentSalary': 60,
        'intention.salary': -30
      }
    },
    {
      test: /城市|地点|所在地/,
      adjust: {
        'intention.city': 15,
        'basic.city': 15
      }
    },
    {
      test: /期望城市|意向城市|工作地点|期望工作地点/,
      adjust: {
        'intention.city': 50,
        'basic.city': -20
      }
    },
    {
      test: /现居|所在城市|居住城市|当前城市/,
      adjust: {
        'basic.city': 45,
        'intention.city': -20
      }
    },
    {
      test: /应聘职位|申请职位|意向岗位|期望职位|目标岗位/,
      adjust: {
        'intention.position': 55,
        'work': -20
      }
    },
    {
      test: /当前职位|现任职位|目前职位|职务/,
      adjust: {
        'work': 30,
        'intention.position': -20
      }
    },
    {
      test: /出生年份|出生年(?!月|日)/,
      adjust: {
        'derived.birthYear': 85,
        'basic.birthday': -25
      }
    },
    {
      test: /出生月份|出生月(?!日)/,
      adjust: {
        'derived.birthMonth': 85,
        'basic.birthday': -25
      }
    },
    {
      test: /出生日(?!期)|出生几号/,
      adjust: {
        'derived.birthDay': 85,
        'basic.birthday': -25
      }
    },
    {
      test: /出生|生日/,
      adjust: {
        'basic.birthday': 50
      }
    },
    {
      test: /年龄/,
      adjust: {
        'derived.age': 60,
        'basic.birthday': -20
      }
    },
    {
      test: /籍贯|户籍|户口/,
      adjust: {
        'basic.hometown': 55,
        'basic.address': -20,
        'basic.city': -20
      }
    },
    {
      test: /政治面貌|政治身份/,
      adjust: {
        'basic.politics': 60
      }
    },
    {
      test: /婚姻|婚否/,
      adjust: {
        'basic.maritalStatus': 60
      }
    },
    {
      test: /民族/,
      adjust: {
        'basic.ethnicity': 60
      }
    },
    {
      test: /身高/,
      adjust: {
        'basic.height': 60
      }
    },
    {
      test: /体重/,
      adjust: {
        'basic.weight': 60
      }
    },
    {
      test: /身份证|证件号/,
      adjust: {
        'basic.idNumber': 65,
        'basic.idExpiry': -40
      }
    },
    {
      test: /邮箱|邮件|email|e-mail/,
      adjust: {
        'basic.email': 45
      }
    },
    {
      test: /国家代码|国家区号|国际区号|手机区号|电话区号|country code|phone code/i,
      adjust: {
        'derived.phoneCountryCode': 95,
        'basic.phone': -60
      }
    },
    {
      test: /手机|电话|联系方式|mobile|phone|tel/,
      adjust: {
        'basic.phone': 50,
        'basic.emergencyPhone': -25
      }
    },
    {
      test: /姓名拼音|拼音/,
      adjust: {
        'basic.namePinyin': 85,
        'basic.name': -40
      }
    },
    {
      test: /首字母|缩写|initials/,
      adjust: {
        'basic.nameInitials': 95,
        'basic.namePinyin': -35
      }
    },
    {
      test: /英文名|english name/i,
      adjust: {
        'basic.englishName': 85
      }
    },
    {
      test: /到岗|可入职|最快/,
      adjust: {
        'intention.availability': 60,
        'work': -20
      }
    },
    {
      test: /工作年限|工作经验|经验年限|从业年限/,
      adjust: {
        'intention.experienceYears': 60
      }
    },
    {
      test: /毕业时间|毕业年份|毕业日期/,
      adjust: {
        'education': 35,
        'derived.graduationYear': 35
      }
    },
    {
      test: /gpa|绩点|排名/i,
      adjust: {
        'education': 25
      }
    },
    {
      test: /自我介绍|自我评价|个人简介|个人优势|优势|特长|职业规划|为什么|申请理由|求职理由|离职原因/,
      adjust: {
        'qa': 35
      }
    }
  ];

  function autocompleteIdMatches(entry, id) {
    if (entry.id === id) return true;
    const entryParts = String(entry.id || '').split('.');
    const mappedParts = String(id || '').split('.');
    if (entryParts.length !== 3 || mappedParts.length !== 3) return false;
    if (entryParts[0] !== mappedParts[0] || entryParts[2] !== mappedParts[2]) return false;
    return Number(entry.meta && entry.meta.index) === Number(mappedParts[1]);
  }

  function scoreEntry(entry, field, data) {
    if (!entry || !entry.value) return -1000;
    if (entry.type === 'file' && !entry.file) return -1000;

    let score = entry.priority * 0.35;

    const domainMap = data.mappings && data.mappings[field.domain];
    let mapped = false;
    if (domainMap) {
      const mappedId = domainMap[field.fingerprint] || domainMap[field.baseFingerprint];
      if (mappedId && mappedId === entry.id) {
        score += 1000;
        mapped = true;
      }
    }

    const autocomplete = field.autocompleteName;
    if (autocomplete && AUTOCOMPLETE_MAP[autocomplete]) {
      const ids = AUTOCOMPLETE_MAP[autocomplete];
      if (ids.some(function (id) { return autocompleteIdMatches(entry, id); })) {
        score += autocomplete === 'organization' ? 45 : 140;
      } else if (ids.length) {
        score -= 25;
      }
    }

    if (field.inputType === 'email') {
      if (entry.id === 'basic.email') score += 100;
      else score -= 70;
    } else if (field.inputType === 'tel') {
      if (entry.id === 'basic.phone') score += 100;
      else if (entry.id === 'basic.emergencyPhone') score += 35;
      else score -= 60;
    } else if (field.inputType === 'url') {
      if (['basic.website', 'basic.github', 'basic.linkedin'].indexOf(entry.id) >= 0) score += 70;
      else score -= 35;
    } else if (field.inputType === 'date' || field.inputType === 'month') {
      if (entry.type === 'date') score += 65;
      else score -= 35;
    } else if (field.inputType === 'number') {
      if (['basic.height', 'basic.weight', 'intention.salary', 'intention.experienceYears', 'intention.currentSalary'].indexOf(entry.id) >= 0) {
        score += 30;
      } else {
        score -= 10;
      }
    } else if (field.kind === 'textarea' || field.kind === 'contenteditable') {
      if (entry.type === 'textarea') score += 28;
      if (entry.value.length > 60) score += 12;
      if (entry.value.length <= 6) score -= 10;
    } else if (field.kind === 'text' && entry.value.length > 160) {
      score -= 18;
    }

    let bestAliasScore = 0;
    const normText = field.normText || '';
    for (const alias of entry.normAliases) {
      let aliasScore = 0;
      if (!alias) continue;
      if (alias === normText) {
        aliasScore = 120;
      } else if (alias.length === 1) {
        if (normText.indexOf(alias) >= 0) aliasScore = 26;
      } else if (normText.indexOf(alias) >= 0) {
        aliasScore = 55 + Math.min(25, alias.length * 2);
        if (normText.length === alias.length) aliasScore += 20;
      } else if (alias.indexOf(normText) >= 0 && normText.length >= 2) {
        aliasScore = 38;
      } else {
        const similarity = diceSimilarity(alias, normText);
        if (similarity >= 0.56) aliasScore = 16 + Math.round(similarity * 18);
      }
      if (aliasScore > bestAliasScore) bestAliasScore = aliasScore;
    }
    score += bestAliasScore;

    for (const rule of CONTEXT_RULES) {
      if (!rule.test.test(field.contextText)) continue;
      if (rule.skip) return -1000;
      if (rule.adjust) score = applyAdjustments(entry, score, rule.adjust);
    }

    if (field.isLoginField || field.isSearchField || field.isCaptchaField) return -1000;
    if (data.recent && data.recent.indexOf(entry.id) >= 0) score += 4;
    if (mapped) score += 1;
    return score;
  }

  function groupRank(group) {
    const index = RF.GROUP_ORDER.indexOf(group);
    return index < 0 ? 99 : index;
  }

  function getRecommendations(entries, field, data) {
    const scored = [];
    for (const entry of entries) {
      const score = scoreEntry(entry, field, data);
      if (score > -500) scored.push({ entry: entry, score: score });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const groupDiff = groupRank(a.entry.group) - groupRank(b.entry.group);
      if (groupDiff) return groupDiff;
      return b.entry.priority - a.entry.priority || a.entry.label.localeCompare(b.entry.label, 'zh-CN');
    });
    const recommended = scored.filter((item) => item.score >= 45).slice(0, 9);
    return {
      scored: scored,
      recommended: recommended,
      hasMapping: scored.some((item) => item.score >= 1000)
    };
  }

  function searchEntries(entries, query) {
    const raw = String(query || '').trim();
    if (!raw) return entries.slice();
    const tokens = raw.toLowerCase().split(/\s+/).filter(Boolean).map((token) => RF.normalizeText(token)).filter(Boolean);
    if (!tokens.length) return entries.slice();
    return entries
      .filter((entry) => tokens.every((token) => entry.searchText.indexOf(token) >= 0 || entry.rawText.indexOf(token) >= 0))
      .sort((a, b) => {
        const groupDiff = groupRank(a.group) - groupRank(b.group);
        if (groupDiff) return groupDiff;
        return b.priority - a.priority || a.label.localeCompare(b.label, 'zh-CN');
      });
  }

  function findMapping(data, field) {
    const map = data.mappings && data.mappings[field.domain];
    if (!map) return null;
    return map[field.fingerprint] || map[field.baseFingerprint] || null;
  }

  function learnMapping(data, field, entryId) {
    if (!data.mappings) data.mappings = {};
    if (!data.mappings[field.domain]) data.mappings[field.domain] = {};
    const map = data.mappings[field.domain];
    map[field.fingerprint] = entryId;
    if (field.name || field.id) map[field.baseFingerprint] = entryId;
    const keys = Object.keys(map);
    if (keys.length > 800) {
      for (const key of keys.slice(0, keys.length - 800)) delete map[key];
    }
    if (!Array.isArray(data.recent)) data.recent = [];
    data.recent = [entryId].concat(data.recent.filter((id) => id !== entryId)).slice(0, 24);
    return data;
  }

  function getEntryById(entries, id) {
    return entries.find((entry) => entry.id === id) || null;
  }

  root.RFMatcher = {
    BASIC_FIELDS: BASIC_FIELDS,
    CONTEXT_RULES: CONTEXT_RULES,
    buildEntries: buildEntries,
    describeField: describeField,
    getRecommendations: getRecommendations,
    searchEntries: searchEntries,
    findMapping: findMapping,
    learnMapping: learnMapping,
    getEntryById: getEntryById,
    cleanLabel: cleanLabel,
    isVisible: isVisible
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
