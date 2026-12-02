/*
 * ResumeFiller shared utilities.
 * Loaded by content scripts, the options page, and the MV3 service worker.
 * Must not depend on `window` or DOM APIs.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'resumeFillerData';
  const REVISION_KEY = 'resumeFillerRevision';
  const SCHEMA_VERSION = 1;

  const GROUP_ORDER = [
    '基本信息',
    '教育经历',
    '工作经历',
    '项目经历',
    '求职意向',
    '常见问答',
    '附件'
  ];

  const DEGREE_OPTIONS = ['高中', '中专', '大专', '本科', '硕士', '博士', '其他'];
  const GENDER_OPTIONS = ['男', '女', '其他'];
  const POLITICS_OPTIONS = ['群众', '共青团员', '中共预备党员', '中共党员', '民主党派', '无党派人士'];
  const MARITAL_OPTIONS = ['未婚', '已婚', '离异', '其他'];
  const JOB_TYPE_OPTIONS = ['实习', '全职', '兼职', '校园招聘', '社会招聘'];
  const CURRENT_STATUS_OPTIONS = ['在校', '在职', '离职', '待业'];

  const COMPOUND_SURNAMES = [
    '欧阳', '司马', '上官', '诸葛', '东方', '皇甫', '尉迟', '公孙', '慕容', '司徒',
    '令狐', '宇文', '长孙', '夏侯', '闻人', '赫连', '澹台', '端木', '独孤', '南宫',
    '万俟', '钟离', '呼延', '羊舌', '微生', '梁丘', '左丘', '东门', '西门', '南荣', '第五'
  ];

  function defaultData() {
    return {
      version: SCHEMA_VERSION,
      profile: {
        basic: {
          name: '',
          englishName: '',
          namePinyin: '',
          nameInitials: '',
          lastName: '',
          firstName: '',
          gender: '',
          birthday: '',
          phone: '',
          email: '',
          wechat: '',
          qq: '',
          idNumber: '',
          idExpiry: '',
          nationality: '',
          country: '',
          province: '',
          city: '',
          district: '',
          address: '',
          postalCode: '',
          hometown: '',
          ethnicity: '',
          politics: '',
          maritalStatus: '',
          height: '',
          weight: '',
          currentStatus: '',
          emergencyContact: '',
          emergencyPhone: '',
          emergencyRelation: '',
          github: '',
          linkedin: '',
          website: ''
        },
        education: [],
        work: [],
        projects: [],
        intention: {
          position: '',
          city: '',
          salary: '',
          jobType: '',
          availability: '',
          industry: '',
          experienceYears: '',
          currentSalary: ''
        },
        qa: [],
        attachments: {
          resume: null
        }
      },
      settings: {
        autoOpen: true,
        showTrigger: true,
        learnMappings: true,
        skipLoginForms: true,
        debugOpenShadow: false,
        disabledDomains: []
      },
      mappings: {},
      recent: []
    };
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    if (Array.isArray(value)) return value.map(clone);
    if (isPlainObject(value)) {
      const out = {};
      for (const key of Object.keys(value)) out[key] = clone(value[key]);
      return out;
    }
    return value;
  }

  function deepMerge(base, extra) {
    if (Array.isArray(base)) {
      return Array.isArray(extra) ? clone(extra) : clone(base);
    }
    if (isPlainObject(base)) {
      const out = {};
      for (const key of Object.keys(base)) out[key] = clone(base[key]);
      if (isPlainObject(extra)) {
        for (const key of Object.keys(extra)) {
          out[key] = key in base ? deepMerge(base[key], extra[key]) : clone(extra[key]);
        }
      }
      return out;
    }
    return extra === undefined ? base : extra;
  }

  function hashText(value) {
    let hash = 2166136261;
    const text = String(value == null ? '' : value);
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function ensureExperienceIds(data) {
    const groups = [
      { key: 'education', prefix: 'edu', fields: ['school', 'degree', 'major', 'startDate'] },
      { key: 'work', prefix: 'work', fields: ['company', 'title', 'startDate'] },
      { key: 'projects', prefix: 'prj', fields: ['name', 'role', 'startDate'] }
    ];
    for (const group of groups) {
      const list = data.profile[group.key] || [];
      const used = new Set();
      list.forEach(function (item, index) {
        if (!item || typeof item !== 'object') return;
        let id = String(item.id || '').trim();
        if (!id) {
          const identity = group.fields.map(function (field) {
            return normalizeText(item[field]);
          }).filter(Boolean).join('|');
          const base = group.prefix + '_' + hashText(identity || ('empty|' + index));
          id = base;
          let suffix = 2;
          while (used.has(id)) {
            id = base + '_' + suffix;
            suffix += 1;
          }
          item.id = id;
        }
        used.add(id);
      });
    }
    return data;
  }

  function stripLegacyExperienceMappings(data) {
    if (!isPlainObject(data.mappings)) return data;
    for (const domain of Object.keys(data.mappings)) {
      const map = data.mappings[domain];
      if (!isPlainObject(map)) continue;
      for (const key of Object.keys(map)) {
        if (/^(education|work|projects)\.\d+\./.test(String(map[key] || ''))) delete map[key];
      }
    }
    return data;
  }

  function loadData(stored) {
    const data = deepMerge(defaultData(), stored || {});
    data.version = SCHEMA_VERSION;
    if (!Array.isArray(data.profile.education)) data.profile.education = [];
    if (!Array.isArray(data.profile.work)) data.profile.work = [];
    if (!Array.isArray(data.profile.projects)) data.profile.projects = [];
    if (!Array.isArray(data.profile.qa)) data.profile.qa = [];
    if (!Array.isArray(data.settings.disabledDomains)) data.settings.disabledDomains = [];
    if (!isPlainObject(data.mappings)) data.mappings = {};
    if (!Array.isArray(data.recent)) data.recent = [];
    ensureExperienceIds(data);
    stripLegacyExperienceMappings(data);
    return data;
  }

  function toHalfWidth(value) {
    return String(value == null ? '' : value)
      .replace(/[\uFF01-\uFF5E]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
      })
      .replace(/\u3000/g, ' ');
  }

  function normalizeText(value) {
    let text = toHalfWidth(value).toLowerCase();
    text = text
      .replace(/[（(]\s*(必填|选填|必选|可选|必填项|选填项)\s*[)）]/g, '')
      .replace(/^(请输入|请填写|请选择|请上传|请录入|请输入您的|请输入你的|输入您的|输入你的|你的|您的)+/g, '')
      .replace(/(必填|选填|必选|可选)$/g, '')
      .replace(/[\s\-_/\\.,，。;；:：!！?？"'“”‘’`~@#$%^&*+=|<>【】\[\]{}()（）《》]/g, '')
      .trim();
    return text;
  }

  function normalizeLoose(value) {
    return normalizeText(value)
      .replace(/(中华人民共和国|中国)/g, '')
      .replace(/(省|市|区|县|镇|乡|街道)$/g, '')
      .replace(/^(现居|现住|所在|当前|目前)/g, '');
  }

  function normalizeOptionText(value) {
    return toHalfWidth(value)
      .toLowerCase()
      .replace(/[\s\-_/\\.,，。;；:：!！?？"'“”‘’`~@#$%^&*+=|<>【】\[\]{}()（）《》]/g, '')
      .replace(/(请选择|请选择一项|不限|无要求)/g, '')
      .trim();
  }

  function debounce(fn, wait) {
    let timer = null;
    function debounced() {
      const args = arguments;
      const self = this;
      clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(self, args);
      }, wait);
    }
    debounced.cancel = function () {
      clearTimeout(timer);
      timer = null;
    };
    debounced.flush = function () {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      fn.apply(this, arguments);
    };
    return debounced;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function formatFileSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function truncate(value, max) {
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (text.length <= max) return text;
    return text.slice(0, Math.max(0, max - 1)) + '…';
  }

  function maskSensitive(value) {
    const text = String(value == null ? '' : value);
    if (text.length <= 6) return '••••••';
    if (text.length <= 12) return text.slice(0, 2) + '••••' + text.slice(-2);
    return text.slice(0, 4) + '••••••' + text.slice(-4);
  }

  function parseDateParts(value) {
    const text = String(value == null ? '' : value).trim();
    if (!text) return null;
    const match = text.match(/^(\d{4})[-/.年]?(\d{1,2})?[-/.月]?(\d{1,2})?/);
    if (!match) return null;
    return {
      year: match[1] || '',
      month: match[2] ? String(Number(match[2])) : '',
      day: match[3] ? String(Number(match[3])) : ''
    };
  }

  function ageFromBirthday(value) {
    const parts = parseDateParts(value);
    if (!parts || !parts.year) return '';
    const now = new Date();
    let age = now.getFullYear() - Number(parts.year);
    if (parts.month) {
      const month = Number(parts.month);
      const day = Number(parts.day || 1);
      if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) {
        age -= 1;
      }
    }
    return age > 0 && age < 120 ? String(age) : '';
  }

  function domainMatches(hostname, domain) {
    const host = String(hostname || '').toLowerCase();
    const target = String(domain || '').toLowerCase().replace(/^\*\./, '');
    if (!host || !target) return false;
    return host === target || host.endsWith('.' + target);
  }

  function isDomainDisabled(hostname, settings) {
    const list = settings && Array.isArray(settings.disabledDomains) ? settings.disabledDomains : [];
    return list.some(function (domain) {
      return domainMatches(hostname, domain);
    });
  }

  function safeJsonParse(text, fallback) {
    try {
      return JSON.parse(text);
    } catch (error) {
      return fallback;
    }
  }

  function splitChineseName(name) {
    const text = String(name || '').trim();
    if (!/^[\u4e00-\u9fa5]{2,6}$/.test(text)) return null;
    for (const surname of COMPOUND_SURNAMES) {
      if (text.indexOf(surname) === 0 && text.length > surname.length) {
        return { lastName: surname, firstName: text.slice(surname.length) };
      }
    }
    return { lastName: text.slice(0, 1), firstName: text.slice(1) };
  }

  function capitalizePinyin(value) {
    const text = String(value || '').toLowerCase();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
  }

  function namePinyin(name) {
    const text = String(name || '').trim();
    const split = splitChineseName(text);
    if (!split || !root.pinyinPro || typeof root.pinyinPro.pinyin !== 'function') return null;
    let syllables;
    try {
      syllables = root.pinyinPro.pinyin(text, {
        toneType: 'none',
        type: 'array',
        surname: 'all',
        nonZh: 'consecutive'
      });
    } catch (error) {
      return null;
    }
    if (!Array.isArray(syllables) || syllables.length !== text.length) return null;
    if (syllables.some(function (item) { return !/^[a-z]+$/i.test(item); })) return null;
    const surnameSyllables = syllables.slice(0, split.lastName.length);
    const givenSyllables = syllables.slice(split.lastName.length);
    const surname = capitalizePinyin(surnameSyllables.join(''));
    const given = capitalizePinyin(givenSyllables.join(''));
    return {
      pinyin: (surname + ' ' + given).trim(),
      initials: syllables.map(function (item) { return item.charAt(0).toUpperCase(); }).join(''),
      lastName: split.lastName,
      firstName: split.firstName
    };
  }

  function pinyinVariants(value) {
    const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return null;
    const spaced = parts.map(capitalizePinyin).join(' ');
    const spacedLower = spaced.toLowerCase();
    const compact = parts.map(capitalizePinyin).join('');
    const compactLower = compact.toLowerCase();
    const initials = parts.map(function (part) { return part.charAt(0).toUpperCase(); }).join('');
    return {
      spaced: spaced,
      spacedLower: spacedLower,
      compact: compact,
      compactLower: compactLower,
      initials: initials,
      initialsLower: initials.toLowerCase()
    };
  }

  const api = {
    STORAGE_KEY: STORAGE_KEY,
    REVISION_KEY: REVISION_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    GROUP_ORDER: GROUP_ORDER,
    DEGREE_OPTIONS: DEGREE_OPTIONS,
    GENDER_OPTIONS: GENDER_OPTIONS,
    POLITICS_OPTIONS: POLITICS_OPTIONS,
    MARITAL_OPTIONS: MARITAL_OPTIONS,
    JOB_TYPE_OPTIONS: JOB_TYPE_OPTIONS,
    CURRENT_STATUS_OPTIONS: CURRENT_STATUS_OPTIONS,
    defaultData: defaultData,
    deepMerge: deepMerge,
    loadData: loadData,
    clone: clone,
    isPlainObject: isPlainObject,
    toHalfWidth: toHalfWidth,
    normalizeText: normalizeText,
    normalizeLoose: normalizeLoose,
    normalizeOptionText: normalizeOptionText,
    debounce: debounce,
    clamp: clamp,
    uid: uid,
    formatFileSize: formatFileSize,
    truncate: truncate,
    maskSensitive: maskSensitive,
    parseDateParts: parseDateParts,
    ageFromBirthday: ageFromBirthday,
    domainMatches: domainMatches,
    isDomainDisabled: isDomainDisabled,
    safeJsonParse: safeJsonParse,
    splitChineseName: splitChineseName,
    namePinyin: namePinyin,
    pinyinVariants: pinyinVariants
  };

  root.RFShared = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
