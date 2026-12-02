/* Resume import: PDF / DOCX / TXT -> editable preview -> explicit apply. */
(function () {
  'use strict';

  const RF = globalThis.RFShared;
  const MAX_BYTES = 10 * 1024 * 1024;
  const STATE = {
    items: [],
    groupActions: {},
    rawText: '',
    fileName: '',
    parsed: null,
    loading: false,
    requestId: 0
  };

  const SECTION_NAMES = [
    '教育经历', '教育背景', '学习经历', '教育',
    '工作经历', '实习经历', '工作经验', '职业经历', '工作',
    '项目经历', '项目经验', '项目',
    '求职意向', '求职目标',
    '自我评价', '自我介绍', '个人简介', '个人总结',
    '个人优势', '优势特长', '技能特长', '专业技能', '技能',
    '荣誉奖项', '获奖经历', '校园经历', '实践经历'
  ];

  const DATE_RANGE_RE = /((?:19|20)\d{2})\s*[年./-]\s*(\d{1,2})?\s*[-–—~至到]\s*((?:19|20)\d{2}|至今|现在)\s*[年./-]?\s*(\d{1,2})?/;
  const SCHOOL_RE = /[\u4e00-\u9fa5A-Za-z·]{2,40}(?:大学|学院|学校|University|College|Institute)/i;
  const COMPANY_RE = /公司|集团|银行|科技|工作室|实验室|医院|学校|学院|有限|Inc\.?|Ltd\.?|Corp\.?/i;
  const TITLE_CAPTURE_RE = /([^\s|｜，,]{0,24}(?:实习生|工程师|开发|经理|运营|设计|产品|助理|分析师|研究员|主管|专员|顾问|架构师|编辑|教师|负责人|全栈|算法|测试)[^\s|｜，,]{0,16})/;
  const PROJECT_HINT_RE = /项目|系统|平台|APP|App|网站|小程序|工具|引擎|中台/;

  const CITY_PROVINCE = {
    北京: '北京市', 上海: '上海市', 天津: '天津市', 重庆: '重庆市',
    深圳: '广东省', 广州: '广东省', 东莞: '广东省', 佛山: '广东省', 珠海: '广东省',
    杭州: '浙江省', 宁波: '浙江省', 南京: '江苏省', 苏州: '江苏省', 无锡: '江苏省',
    成都: '四川省', 武汉: '湖北省', 西安: '陕西省', 长沙: '湖南省',
    厦门: '福建省', 福州: '福建省', 合肥: '安徽省', 郑州: '河南省',
    济南: '山东省', 青岛: '山东省', 大连: '辽宁省', 沈阳: '辽宁省',
    长春: '吉林省', 哈尔滨: '黑龙江省', 昆明: '云南省', 贵阳: '贵州省',
    南宁: '广西壮族自治区', 海口: '海南省', 石家庄: '河北省', 太原: '山西省',
    南昌: '江西省', 兰州: '甘肃省', 乌鲁木齐: '新疆维吾尔自治区',
    呼和浩特: '内蒙古自治区', 银川: '宁夏回族自治区', 西宁: '青海省',
    拉萨: '西藏自治区', 香港: '香港特别行政区', 澳门: '澳门特别行政区'
  };

  const BASIC_DEFS = [
    ['name', '姓名', 'high'],
    ['namePinyin', '姓名拼音', 'high'],
    ['nameInitials', '姓名首字母', 'high'],
    ['lastName', '姓', 'medium'],
    ['firstName', '名', 'medium'],
    ['phone', '手机', 'high'],
    ['email', '邮箱', 'high'],
    ['gender', '性别', 'medium'],
    ['birthday', '出生日期', 'medium'],
    ['city', '城市', 'medium'],
    ['province', '省份', 'medium'],
    ['address', '详细地址', 'medium'],
    ['hometown', '籍贯', 'medium'],
    ['wechat', '微信', 'medium'],
    ['idNumber', '身份证号', 'medium'],
    ['github', 'GitHub', 'medium'],
    ['linkedin', 'LinkedIn', 'medium'],
    ['website', '个人网站', 'medium']
  ];

  const INTENTION_DEFS = [
    ['position', '意向岗位', 'high'],
    ['city', '期望城市', 'medium'],
    ['salary', '期望薪资', 'medium'],
    ['availability', '到岗时间', 'medium'],
    ['jobType', '求职类型', 'medium']
  ];

  function $(selector) {
    return document.querySelector(selector);
  }

  function app() {
    return window.RFOptionsApp || null;
  }

  function cleanLine(line) {
    return String(line == null ? '' : line)
      .replace(/\u00a0/g, ' ')
      .replace(/[•●○▪■◆◇]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanText(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function linesOf(text) {
    return cleanText(text).split('\n').map(cleanLine).filter(Boolean);
  }

  function normalizeDateParts(value) {
    const match = String(value || '').match(/((?:19|20)\d{2})\s*[年./-]?\s*(\d{1,2})?\s*[月./-]?\s*(\d{1,2})?/);
    if (!match) return null;
    return {
      year: match[1],
      month: match[2] ? String(Number(match[2])) : '',
      day: match[3] ? String(Number(match[3])) : ''
    };
  }

  function toMonth(value) {
    const parts = normalizeDateParts(value);
    if (!parts) return '';
    return parts.year + '-' + (parts.month || '01').padStart(2, '0');
  }

  function toDate(value) {
    const parts = normalizeDateParts(value);
    if (!parts) return '';
    return parts.year + '-' + (parts.month || '01').padStart(2, '0') + '-' + (parts.day || '01').padStart(2, '0');
  }

  function splitSections(lines) {
    const sections = { header: [] };
    let current = 'header';
    for (const line of lines) {
      const normalized = line.replace(/[\s:：|｜\-—_]/g, '');
      const heading = SECTION_NAMES.find(function (name) {
        return normalized === name || (normalized.indexOf(name) === 0 && normalized.length <= name.length + 5);
      });
      if (heading) {
        current = heading;
        if (!sections[current]) sections[current] = [];
        continue;
      }
      if (!sections[current]) sections[current] = [];
      sections[current].push(line);
    }
    return sections;
  }

  function sectionText(sections, names) {
    const parts = [];
    for (const name of names) {
      if (sections[name] && sections[name].length) parts.push(sections[name].join('\n'));
    }
    return parts.join('\n');
  }

  function findPhone(text) {
    const match = String(text).match(/(?:\+?86[\s-]?)?(1[3-9]\d{9})/);
    return match ? match[1] : '';
  }

  function findEmail(text) {
    const match = String(text).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0] : '';
  }

  function findName(text, sections, fileName) {
    const labeled = String(text).match(/姓\s*名[：:\s]+([\u4e00-\u9fa5·]{2,6})/);
    if (labeled) return labeled[1];
    const base = String(fileName || '')
      .replace(/\.(pdf|docx|txt|md)$/i, '')
      .replace(/简历|个人简历|resume|cv|副本|最终版|修改版|通用版|[（(]?\d{4}[）)]?/gi, ' ')
      .trim();
    const fromFile = base.match(/^[\u4e00-\u9fa5·]{2,5}/);
    if (fromFile) return fromFile[0];
    const firstLines = (sections.header || []).slice(0, 6);
    for (const line of firstLines) {
      if (/^[\u4e00-\u9fa5·]{2,5}$/.test(line) && !/简历|个人|求职|应聘|信息/.test(line)) return line;
    }
    return '';
  }

  function findCity(text) {
    const value = String(text || '');
    const keys = Object.keys(CITY_PROVINCE).sort(function (a, b) { return b.length - a.length; });
    for (const key of keys) {
      if (value.indexOf(key) >= 0) return key;
    }
    return '';
  }

  function findProvince(text, city) {
    const match = String(text || '').match(/([\u4e00-\u9fa5]{2,8}(?:省|自治区|特别行政区))/);
    if (match) return match[1];
    return city ? CITY_PROVINCE[city] || '' : '';
  }

  function extractBasic(text, sections, fileName) {
    const header = (sections.header || []).join('\n');
    const all = text;
    const name = findName(all, sections, fileName);
    const phone = findPhone(all);
    const email = findEmail(all);
    const genderMatch = all.match(/性\s*别[：:\s]*(男|女)/);
    const birthdayMatch = all.match(/(?:出生日期|出生年月|生日)[：:\s]*((?:19|20)\d{2}\s*[年./-]\s*\d{1,2}(?:\s*[月./-]\s*\d{1,2})?)/);
    const idMatch = all.match(/\b(\d{17}[\dXx])\b/);
    const wechatMatch = all.match(/微\s*信[：:\s]*([A-Za-z0-9_-]{4,})/);
    const urls = all.match(/https?:\/\/[^\s，,；;）)】\]]+/g) || [];
    const github = urls.find(function (url) { return /github\.com/i.test(url); }) || '';
    const linkedin = urls.find(function (url) { return /linkedin\.com/i.test(url); }) || '';
    const website = urls.find(function (url) { return !/github\.com|linkedin\.com/i.test(url); }) || '';
    const addressMatch = all.match(/(?:现居(?:地址|地)?|居住地址|通讯地址|联系地址)[：:\s]*([^\n|｜]{4,60})/);
    const hometownMatch = all.match(/(?:籍贯|户籍所在地|户口所在地)[：:\s]*([^\n|｜，,]{2,20})/);
    const explicitCity = all.match(/(?:现居城市|所在城市|现居住地|现居地|城市)[：:\s]*([^\n|｜，,]{2,12})/);
    const city = (explicitCity && findCity(explicitCity[1])) || findCity(header) || findCity(all);
    const province = findProvince(all, city);
    const basic = {};
    if (name) basic.name = name;
    if (phone) basic.phone = phone;
    if (email) basic.email = email;
    if (genderMatch) basic.gender = genderMatch[1];
    if (birthdayMatch) basic.birthday = toDate(birthdayMatch[1]);
    if (idMatch) basic.idNumber = idMatch[1].toUpperCase();
    if (wechatMatch) basic.wechat = wechatMatch[1];
    if (github) basic.github = github;
    if (linkedin) basic.linkedin = linkedin;
    if (website) basic.website = website;
    if (city) basic.city = city;
    if (province) basic.province = province;
    if (addressMatch) basic.address = addressMatch[1].trim();
    if (hometownMatch) basic.hometown = hometownMatch[1].trim();
    return basic;
  }

  function cleanBlockLine(line) {
    return String(line || '')
      .replace(/^[\s•●○▪■◆◇\-—–·]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitEntryBlocks(lines, startTest) {
    const blocks = [];
    let current = [];
    for (const line of lines) {
      if (current.length && startTest(line, current)) {
        blocks.push(current);
        current = [];
      }
      current.push(line);
    }
    if (current.length) blocks.push(current);
    return blocks;
  }

  function parseEducationBlock(block) {
    const text = block.join('\n');
    const schoolMatch = text.match(SCHOOL_RE);
    if (!schoolMatch) return null;
    const school = schoolMatch[0].replace(/^(教育经历|教育背景|学习经历)[：:\s]*/, '').trim();
    const degreeMatch = text.match(/(博士|硕士|本科|大专|高中|中专)/);
    const majorLabeled = text.match(/专\s*业[：:\s]*([^\s|｜，,；;]{2,30})/);
    let major = majorLabeled ? majorLabeled[1] : '';
    if (!major) {
      const majorLine = block.map(cleanBlockLine).find(function (line) {
        return /计算机|软件|电子|人工智能|数据|金融|会计|市场|设计|机械|自动化|通信|数学|统计|英语|法学|医学|新闻|管理/.test(line) &&
          !SCHOOL_RE.test(line) &&
          !/^(?:19|20)\d{2}/.test(line);
      });
      if (majorLine) {
        major = majorLine
          .replace(/^.*?专业[：:\s]*/, '')
          .replace(DATE_RANGE_RE, '')
          .replace(/(博士|硕士|本科|大专|高中|中专)/g, '')
          .replace(/[（(].*?[）)]/g, '')
          .trim();
      }
    }
    const range = text.match(DATE_RANGE_RE);
    const gpaMatch = text.match(/GPA[：:\s]*([\d.]+\s*(?:\/\s*[\d.]+)?)/i);
    const rankingMatch = text.match(/排\s*名[：:\s]*([^\s|｜，,；;]{1,20})/);
    return {
      school: school,
      degree: degreeMatch ? degreeMatch[1] : '',
      major: major,
      startDate: range ? toMonth(range[1] + '-' + (range[2] || '01')) : '',
      endDate: range ? (/至今|现在/.test(range[3]) ? '' : toMonth(range[3] + '-' + (range[4] || '01'))) : '',
      gpa: gpaMatch ? gpaMatch[1].trim() : '',
      ranking: rankingMatch ? rankingMatch[1].trim() : '',
      city: findCity(school || text)
    };
  }

  function extractEducation(sections) {
    const text = sectionText(sections, ['教育经历', '教育背景', '学习经历', '教育']) || (sections.header || []).join('\n');
    if (!text) return [];
    const lines = linesOf(text);
    const blocks = splitEntryBlocks(lines, function (line, current) {
      const date = DATE_RANGE_RE.test(line);
      const school = SCHOOL_RE.test(line);
      if (date && current.some(function (item) { return DATE_RANGE_RE.test(item); })) return true;
      if (school && current.some(function (item) { return SCHOOL_RE.test(item); })) return true;
      return false;
    });
    const results = [];
    for (const block of blocks) {
      const item = parseEducationBlock(block);
      if (!item || (!item.school && !item.degree && !item.major)) continue;
      const duplicate = results.some(function (existing) {
        return existing.school === item.school && existing.degree === item.degree && existing.major === item.major;
      });
      if (!duplicate) results.push(item);
      if (results.length >= 8) break;
    }
    return results;
  }

  function parseWorkBlock(block) {
    const text = block.join('\n');
    const range = text.match(DATE_RANGE_RE);
    const lines = block.map(cleanBlockLine)
      .map(function (line) {
        return line.replace(DATE_RANGE_RE, '').replace(/^[\s|｜·,，;；-]+/, '').replace(/[\s|｜·,，;；-]+$/, '').trim();
      })
      .filter(Boolean);
    if (!lines.length && !range) return null;
    let company = '';
    let title = '';
    let companyLine = '';
    let titleLine = '';
    const combinedLine = lines.find(function (line) {
      return TITLE_CAPTURE_RE.test(line) && COMPANY_RE.test(line);
    });
    if (combinedLine) {
      const titleMatch = combinedLine.match(TITLE_CAPTURE_RE);
      title = titleMatch ? titleMatch[1].trim() : '';
      company = titleMatch
        ? combinedLine.replace(titleMatch[0], '').replace(/^[\s|｜·,，;；-]+/, '').replace(/[\s|｜·,，;；-]+$/, '').trim()
        : combinedLine;
    } else {
      const foundTitleLine = lines.find(function (line) { return TITLE_CAPTURE_RE.test(line) && line.length <= 60; });
      if (foundTitleLine) {
        const match = foundTitleLine.match(TITLE_CAPTURE_RE);
        title = match ? match[1].trim() : foundTitleLine;
        titleLine = foundTitleLine;
      }
      const foundCompanyLine = lines.find(function (line) {
        return line !== titleLine && COMPANY_RE.test(line);
      }) || lines.find(function (line) {
        return line !== titleLine && line.length <= 50 && !/^\d/.test(line);
      });
      if (foundCompanyLine) {
        company = foundCompanyLine;
        companyLine = foundCompanyLine;
      }
    }
    if (company && title && company.indexOf(title) >= 0) {
      company = company.replace(title, '').replace(/^[\s|｜·,，;；-]+/, '').trim();
    }
    if (!company && !title) return null;
    const used = new Set([combinedLine, companyLine, titleLine, company, title].filter(Boolean));
    const description = lines.filter(function (line) {
      return !used.has(line) && !/^(?:公司|职位|岗位|工作内容|工作职责|职责)[：:]/.test(line);
    }).join('\n').slice(0, 1000);
    return {
      company: company,
      title: title,
      startDate: range ? toMonth(range[1] + '-' + (range[2] || '01')) : '',
      endDate: range ? (/至今|现在/.test(range[3]) ? '' : toMonth(range[3] + '-' + (range[4] || '01'))) : '',
      city: findCity(text),
      description: description,
      leaveReason: ''
    };
  }

  function extractWork(sections) {
    const text = sectionText(sections, ['工作经历', '实习经历', '工作经验', '职业经历', '工作']);
    if (!text) return [];
    const lines = linesOf(text);
    const blocks = splitEntryBlocks(lines, function (line, current) {
      const date = DATE_RANGE_RE.test(line);
      const company = COMPANY_RE.test(line);
      if (date && current.some(function (item) { return DATE_RANGE_RE.test(item); })) return true;
      if (company && current.some(function (item) { return COMPANY_RE.test(item); })) return true;
      return false;
    });
    const results = [];
    for (const block of blocks) {
      const item = parseWorkBlock(block);
      if (!item || (!item.company && !item.title)) continue;
      const duplicate = results.some(function (existing) {
        return existing.company === item.company && existing.title === item.title;
      });
      if (!duplicate) results.push(item);
      if (results.length >= 6) break;
    }
    return results;
  }

  function parseProjectBlock(block) {
    const text = block.join('\n');
    const range = text.match(DATE_RANGE_RE);
    const lines = block.map(cleanBlockLine)
      .map(function (line) {
        return line.replace(DATE_RANGE_RE, '').replace(/^[\s|｜·,，;；-]+/, '').replace(/[\s|｜·,，;；-]+$/, '').trim();
      })
      .filter(Boolean);
    if (!lines.length) return null;
    let name = '';
    let role = '';
    const labeled = text.match(/项目名称[：:\s]*([^\n|｜，,]{2,50})/);
    if (labeled) name = labeled[1].trim();
    const first = lines[0];
    if (!name) {
      const combined = first.match(TITLE_CAPTURE_RE);
      if (combined) {
        role = combined[1].trim();
        name = first.replace(combined[0], '').replace(/^[\s|｜·,，;；-]+/, '').trim();
      } else {
        const parts = first.split(/\s{2,}|[|｜·]/).map(function (part) { return part.trim(); }).filter(Boolean);
        name = parts[0] || first;
        role = parts[1] || '';
      }
    }
    if (!role) {
      const roleLine = lines.find(function (line) {
        return line !== first && line.length <= 50 && /角色|担任|负责|主导|参与|负责人|开发|设计|产品|算法|测试|运营/.test(line);
      });
      if (roleLine) role = roleLine.replace(/^.*?[：:]/, '').trim();
    }
    name = String(name || '').replace(/^项目(名称)?[：:\s]*/, '').trim();
    if (!name) return null;
    const links = text.match(/https?:\/\/[^\s，,；;）)】\]]+/g) || [];
    const link = links[0] || '';
    const used = new Set([first, role, link, name].filter(Boolean));
    const description = lines.filter(function (line) {
      return !used.has(line) && !/^https?:/.test(line);
    }).join('\n').slice(0, 1200);
    return {
      name: name,
      role: role,
      startDate: range ? toMonth(range[1] + '-' + (range[2] || '01')) : '',
      endDate: range ? (/至今|现在/.test(range[3]) ? '' : toMonth(range[3] + '-' + (range[4] || '01'))) : '',
      link: link,
      description: description
    };
  }

  function extractProjects(sections) {
    const text = sectionText(sections, ['项目经历', '项目经验', '项目']);
    if (!text) return [];
    const lines = linesOf(text);
    const blocks = splitEntryBlocks(lines, function (line, current) {
      const date = DATE_RANGE_RE.test(line);
      if (date && current.some(function (item) { return DATE_RANGE_RE.test(item); })) return true;
      if (PROJECT_HINT_RE.test(line) &&
        line.length < 50 &&
        !/^(负责|参与|主导|使用|主要|通过|完成|设计|开发|实现|项目描述|工作内容)/.test(line) &&
        current.some(function (item) { return PROJECT_HINT_RE.test(item); })) return true;
      return false;
    });
    const results = [];
    for (const block of blocks) {
      const item = parseProjectBlock(block);
      if (!item || !item.name) continue;
      const duplicate = results.some(function (existing) { return existing.name === item.name; });
      if (!duplicate) results.push(item);
      if (results.length >= 6) break;
    }
    return results;
  }

  function extractIntention(sections, allText) {
    const text = sectionText(sections, ['求职意向', '求职目标']) || allText;
    const result = {};
    const positionMatch = text.match(/(?:求职意向|期望岗位|应聘职位|目标岗位|意向岗位)[：:\s]*([^\n|｜，,；;]{2,36})/);
    if (positionMatch) {
      result.position = positionMatch[1].split(/\s{2,}|[|｜]/)[0].trim();
    }
    const cityMatch = text.match(/(?:期望城市|工作地点|意向城市|期望地点)[：:\s]*([^\s|｜，,；;]{2,12})/);
    result.city = cityMatch ? cityMatch[1] : findCity(text);
    const salaryMatch = text.match(/(?:期望薪资|薪资要求|期望月薪|期望薪水|待遇)[：:\s]*([^\n|｜，,；;]{2,30})/);
    if (salaryMatch) result.salary = salaryMatch[1].trim();
    const availabilityMatch = text.match(/(?:到岗时间|可入职时间|入职时间|到岗)[：:\s]*([^\n|｜，,；;]{2,24})/);
    if (availabilityMatch) result.availability = availabilityMatch[1].trim();
    if (/实习/.test(text)) result.jobType = '实习';
    else if (/全职/.test(text)) result.jobType = '全职';
    return result;
  }

  function extractQA(sections) {
    const qa = [];
    const add = function (question, aliases, text) {
      const answer = String(text || '').trim();
      if (answer.length < 8) return;
      if (qa.some(function (item) { return item.question === question; })) return;
      qa.push({ question: question, aliases: aliases, answer: answer.slice(0, 1600) });
    };
    add('自我介绍', '个人简介, 自我评价', sectionText(sections, ['自我评价', '自我介绍', '个人简介', '个人总结']));
    add('你的优势', '个人优势, 优势, 特长', sectionText(sections, ['个人优势', '优势特长', '技能特长']));
    add('职业规划', '未来规划, 职业目标', sectionText(sections, ['职业规划']));
    add('专业技能', '技能, 技术栈', sectionText(sections, ['专业技能', '技能']));
    return qa;
  }

  function parseResumeText(text, fileName) {
    const cleaned = cleanText(text);
    const lines = linesOf(cleaned);
    const sections = splitSections(lines);
    const basic = extractBasic(cleaned, sections, fileName);
    if (basic.name) {
      const generated = RF.namePinyin(basic.name);
      if (generated) {
        basic.namePinyin = generated.pinyin;
        basic.nameInitials = generated.initials;
        if (!basic.lastName) basic.lastName = generated.lastName;
        if (!basic.firstName) basic.firstName = generated.firstName;
      }
    }
    const education = extractEducation(sections);
    const work = extractWork(sections);
    const projects = extractProjects(sections);
    const intention = extractIntention(sections, cleaned);
    const qa = extractQA(sections);
    return { basic: basic, education: education, work: work, projects: projects, intention: intention, qa: qa };
  }

  function buildItems(parsed, data) {
    const items = [];
    const currentBasic = (data.profile && data.profile.basic) || {};
    const currentIntention = (data.profile && data.profile.intention) || {};
    const currentEducation = (data.profile && data.profile.education) || [];
    const currentWork = (data.profile && data.profile.work) || [];
    const currentProjects = (data.profile && data.profile.projects) || [];

    for (const def of BASIC_DEFS) {
      const value = String(parsed.basic[def[0]] || '').trim();
      if (!value) continue;
      const current = String(currentBasic[def[0]] || '').trim();
      items.push({
        id: 'basic.' + def[0],
        kind: 'basic',
        key: def[0],
        group: '基本信息',
        label: def[1],
        value: value,
        confidence: def[2],
        checked: !current || current === value,
        note: current && current !== value ? '会覆盖当前值：' + RF.truncate(current, 30) : (current === value ? '与当前值相同' : '')
      });
    }

    for (const def of INTENTION_DEFS) {
      const value = String(parsed.intention[def[0]] || '').trim();
      if (!value) continue;
      const current = String(currentIntention[def[0]] || '').trim();
      items.push({
        id: 'intention.' + def[0],
        kind: 'intention',
        key: def[0],
        group: '求职意向',
        label: def[1],
        value: value,
        confidence: def[2],
        checked: !current || current === value,
        note: current && current !== value ? '会覆盖当前值：' + RF.truncate(current, 30) : ''
      });
    }

    parsed.education.forEach(function (edu, index) {
      const group = '教育经历 ' + (index + 1);
      const duplicateIndex = currentEducation.findIndex(function (item) {
        return RF.normalizeText(item.school) === RF.normalizeText(edu.school) &&
          RF.normalizeText(item.degree) === RF.normalizeText(edu.degree) &&
          RF.normalizeText(item.major) === RF.normalizeText(edu.major);
      });
      const duplicateLabel = duplicateIndex >= 0
        ? [currentEducation[duplicateIndex].school, currentEducation[duplicateIndex].degree, currentEducation[duplicateIndex].major].filter(Boolean).join(' · ')
        : '';
      const fields = [['school', '学校'], ['degree', '学历'], ['major', '专业'], ['startDate', '入学时间'], ['endDate', '毕业时间'], ['city', '学校城市'], ['gpa', 'GPA'], ['ranking', '排名']];
      fields.forEach(function (field, fieldIndex) {
        const value = String(edu[field[0]] || '').trim();
        if (!value) return;
        items.push({
          id: 'education.' + index + '.' + field[0],
          kind: 'education',
          arrayIndex: index,
          duplicateIndex: duplicateIndex,
          duplicateLabel: duplicateLabel,
          key: field[0],
          group: group,
          label: field[1],
          value: value,
          confidence: 'medium',
          checked: true,
          note: fieldIndex === 0 ? (duplicateIndex >= 0 ? '检测到已有相同教育经历' : '将新增一条教育经历') : ''
        });
      });
    });

    parsed.work.forEach(function (work, index) {
      const group = '工作经历 ' + (index + 1);
      const duplicateIndex = currentWork.findIndex(function (item) {
        return RF.normalizeText(item.company) === RF.normalizeText(work.company) &&
          RF.normalizeText(item.title) === RF.normalizeText(work.title);
      });
      const duplicateLabel = duplicateIndex >= 0
        ? [currentWork[duplicateIndex].company, currentWork[duplicateIndex].title, currentWork[duplicateIndex].startDate].filter(Boolean).join(' · ')
        : '';
      const fields = [['company', '公司'], ['title', '职位'], ['startDate', '开始时间'], ['endDate', '结束时间'], ['city', '城市'], ['description', '工作内容']];
      fields.forEach(function (field, fieldIndex) {
        const value = String(work[field[0]] || '').trim();
        if (!value) return;
        items.push({
          id: 'work.' + index + '.' + field[0],
          kind: 'work',
          arrayIndex: index,
          duplicateIndex: duplicateIndex,
          duplicateLabel: duplicateLabel,
          key: field[0],
          group: group,
          label: field[1],
          value: value,
          confidence: 'medium',
          checked: true,
          note: fieldIndex === 0 ? (duplicateIndex >= 0 ? '检测到已有相同公司 + 职位' : '将新增一条工作经历') : ''
        });
      });
    });

    (parsed.projects || []).forEach(function (project, index) {
      const group = '项目经历 ' + (index + 1);
      const duplicateIndex = currentProjects.findIndex(function (item) {
        return RF.normalizeText(item.name) === RF.normalizeText(project.name) &&
          RF.normalizeText(item.role) === RF.normalizeText(project.role);
      });
      const duplicateLabel = duplicateIndex >= 0
        ? [currentProjects[duplicateIndex].name, currentProjects[duplicateIndex].role, currentProjects[duplicateIndex].startDate].filter(Boolean).join(' · ')
        : '';
      const fields = [['name', '项目名称'], ['role', '项目角色'], ['startDate', '开始时间'], ['endDate', '结束时间'], ['link', '项目链接'], ['description', '项目描述']];
      fields.forEach(function (field, fieldIndex) {
        const value = String(project[field[0]] || '').trim();
        if (!value) return;
        items.push({
          id: 'project.' + index + '.' + field[0],
          kind: 'project',
          arrayIndex: index,
          duplicateIndex: duplicateIndex,
          duplicateLabel: duplicateLabel,
          key: field[0],
          group: group,
          label: field[1],
          value: value,
          confidence: 'medium',
          checked: true,
          note: fieldIndex === 0 ? (duplicateIndex >= 0 ? '检测到已有相同项目 + 角色' : '将新增一条项目经历') : ''
        });
      });
    });

    parsed.qa.forEach(function (qa, index) {
      items.push({
        id: 'qa.' + index,
        kind: 'qa',
        arrayIndex: index,
        question: qa.question,
        group: '常见问答',
        label: '问答：' + qa.question,
        value: qa.answer,
        confidence: 'medium',
        checked: true,
        note: '将新增一条问答'
      });
    });

    return items;
  }

  function setModalOpen(open) {
    const modal = $('#import-modal');
    if (!modal) return;
    modal.hidden = !open;
    if (open) {
      setTimeout(function () {
        const dialog = $('.import-dialog');
        if (dialog) dialog.focus();
      }, 20);
    }
  }

  function setSubtitle(text) {
    const node = $('#import-subtitle');
    if (node) node.textContent = text;
  }

  function showLoading(message) {
    STATE.loading = true;
    setModalOpen(true);
    setSubtitle('正在本机解析，不会上传文件');
    const body = $('#import-body');
    if (!body) return;
    body.textContent = '';
    const loading = document.createElement('div');
    loading.className = 'import-loading';
    loading.textContent = message || '正在解析简历…';
    body.appendChild(loading);
    const apply = $('#btn-import-apply');
    if (apply) apply.disabled = true;
    const selected = $('#import-selected');
    if (selected) selected.textContent = '正在解析…';
  }

  function showError(message) {
    STATE.loading = false;
    setModalOpen(true);
    setSubtitle('解析失败');
    const body = $('#import-body');
    if (body) {
      body.textContent = '';
      const error = document.createElement('div');
      error.className = 'import-error';
      error.textContent = message;
      body.appendChild(error);
      if (STATE.rawText) appendRaw(body);
    }
    const apply = $('#btn-import-apply');
    if (apply) apply.disabled = true;
  }

  function appendRaw(body) {
    if (!STATE.rawText) return;
    const details = document.createElement('details');
    details.className = 'import-raw';
    const summary = document.createElement('summary');
    summary.textContent = '查看解析出的原始文本（' + STATE.rawText.length + ' 字）';
    const pre = document.createElement('pre');
    pre.textContent = STATE.rawText.slice(0, 30000);
    details.appendChild(summary);
    details.appendChild(pre);
    body.appendChild(details);
  }

  function isItemActive(item) {
    if (!item.checked) return false;
    if (item.duplicateIndex >= 0 &&
      (item.kind === 'education' || item.kind === 'work' || item.kind === 'project') &&
      (STATE.groupActions[item.group] || 'skip') === 'skip') return false;
    return true;
  }

  function updateSelectedCount() {
    const selected = STATE.items.filter(isItemActive).length;
    const node = $('#import-selected');
    const apply = $('#btn-import-apply');
    if (node) node.textContent = '已选 ' + selected + ' 项';
    if (apply) apply.disabled = selected === 0 || STATE.loading;
  }

  function renderItems() {
    const body = $('#import-body');
    if (!body) return;
    body.textContent = '';
    const summary = document.createElement('div');
    summary.className = 'import-summary';
    const file = document.createElement('span');
    file.appendChild(document.createTextNode('文件：'));
    const strong = document.createElement('b');
    strong.textContent = STATE.fileName;
    file.appendChild(strong);
    summary.appendChild(file);
    const count = document.createElement('span');
    count.appendChild(document.createTextNode('识别到 '));
    const countStrong = document.createElement('b');
    countStrong.textContent = String(STATE.items.length);
    count.appendChild(countStrong);
    count.appendChild(document.createTextNode(' 项，可逐项修改'));
    summary.appendChild(count);
    if (STATE.items.some(function (item) { return !item.checked; })) {
      const warn = document.createElement('span');
      warn.className = 'warn';
      warn.textContent = '有当前值会被覆盖的项默认未勾选';
      summary.appendChild(warn);
    }
    body.appendChild(summary);

    let currentGroup = '';
    STATE.items.forEach(function (item, index) {
      if (item.group !== currentGroup) {
        currentGroup = item.group;
        const group = document.createElement('div');
        group.className = 'import-group';
        const groupName = document.createElement('span');
        groupName.textContent = currentGroup;
        group.appendChild(groupName);
        const duplicateItem = STATE.items.find(function (candidate) {
          return candidate.group === currentGroup && candidate.duplicateIndex >= 0;
        });
        if (duplicateItem) {
          const actionGroup = currentGroup;
          const action = document.createElement('label');
          action.className = 'import-group-action';
          const hint = document.createElement('span');
          hint.textContent = '已有：' + (duplicateItem.duplicateLabel || '相同经历');
          action.appendChild(hint);
          const select = document.createElement('select');
          select.setAttribute('aria-label', actionGroup + ' 重复处理方式');
          select.innerHTML = '<option value="skip">保留原值</option><option value="update">更新已有</option><option value="append">追加一条</option>';
          select.value = STATE.groupActions[actionGroup] || 'skip';
          select.addEventListener('change', function () {
            STATE.groupActions[actionGroup] = select.value;
            updateSelectedCount();
          });
          action.appendChild(select);
          group.appendChild(action);
        }
        body.appendChild(group);
      }
      const row = document.createElement('div');
      row.className = 'import-row';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.setAttribute('aria-label', item.label);
      checkbox.checked = item.checked;
      checkbox.addEventListener('change', function () {
        item.checked = checkbox.checked;
        updateSelectedCount();
      });
      row.appendChild(checkbox);

      const main = document.createElement('div');
      main.className = 'import-row-main';
      const label = document.createElement('div');
      label.className = 'import-row-label';
      label.textContent = item.label;
      main.appendChild(label);

      const longValue = item.value.length > 80 || item.kind === 'qa' || item.kind === 'work' && item.key === 'description';
      const input = document.createElement(longValue ? 'textarea' : 'input');
      input.className = 'import-value';
      input.value = item.value;
      if (longValue) input.rows = 2;
      input.addEventListener('input', function () {
        item.value = input.value;
      });
      main.appendChild(input);

      if (item.note) {
        const note = document.createElement('div');
        note.className = 'import-row-note' + (item.confidence === 'high' ? ' muted' : '');
        note.textContent = item.note;
        main.appendChild(note);
      }
      row.appendChild(main);

      const badge = document.createElement('span');
      badge.className = 'import-badge ' + (item.confidence === 'high' ? 'high' : 'medium');
      badge.textContent = item.confidence === 'high' ? '高' : '中';
      row.appendChild(badge);
      body.appendChild(row);
    });
    appendRaw(body);
    updateSelectedCount();
  }

  function resetState() {
    STATE.items = [];
    STATE.groupActions = {};
    STATE.rawText = '';
    STATE.fileName = '';
    STATE.parsed = null;
    STATE.loading = false;
  }

  function closeModal() {
    STATE.requestId += 1;
    setModalOpen(false);
    const body = $('#import-body');
    if (body) body.textContent = '';
    resetState();
  }

  async function applySelected() {
    const targetApp = app();
    if (!targetApp) {
      showError('资料库还没有准备好，请刷新页面重试。');
      return;
    }
    const patch = { basic: {}, intention: {}, education: [], work: [], projects: [], qa: [] };
    const educationMap = new Map();
    const workMap = new Map();
    const projectMap = new Map();
    for (const item of STATE.items) {
      if (!item.checked) continue;
      const duplicateAction = STATE.groupActions[item.group] || 'skip';
      if (item.duplicateIndex >= 0 && (item.kind === 'education' || item.kind === 'work' || item.kind === 'project') && duplicateAction === 'skip') {
        continue;
      }
      const value = String(item.value || '').trim();
      if (!value) continue;
      if (item.kind === 'basic') patch.basic[item.key] = value;
      else if (item.kind === 'intention') patch.intention[item.key] = value;
      else if (item.kind === 'education') {
        if (!educationMap.has(item.arrayIndex)) educationMap.set(item.arrayIndex, {});
        educationMap.get(item.arrayIndex)[item.key] = value;
        if (item.duplicateIndex >= 0 && duplicateAction === 'update') educationMap.get(item.arrayIndex).updateIndex = item.duplicateIndex;
        if (item.duplicateIndex >= 0 && duplicateAction === 'append') educationMap.get(item.arrayIndex).appendDuplicate = true;
      } else if (item.kind === 'work') {
        if (!workMap.has(item.arrayIndex)) workMap.set(item.arrayIndex, {});
        workMap.get(item.arrayIndex)[item.key] = value;
        if (item.duplicateIndex >= 0 && duplicateAction === 'update') workMap.get(item.arrayIndex).updateIndex = item.duplicateIndex;
        if (item.duplicateIndex >= 0 && duplicateAction === 'append') workMap.get(item.arrayIndex).appendDuplicate = true;
      } else if (item.kind === 'project') {
        if (!projectMap.has(item.arrayIndex)) projectMap.set(item.arrayIndex, {});
        projectMap.get(item.arrayIndex)[item.key] = value;
        if (item.duplicateIndex >= 0 && duplicateAction === 'update') projectMap.get(item.arrayIndex).updateIndex = item.duplicateIndex;
        if (item.duplicateIndex >= 0 && duplicateAction === 'append') projectMap.get(item.arrayIndex).appendDuplicate = true;
      } else if (item.kind === 'qa') {
        patch.qa.push({ question: item.question, answer: value });
      }
    }
    patch.education = Array.from(educationMap.values());
    patch.work = Array.from(workMap.values());
    patch.projects = Array.from(projectMap.values());
    try {
      const result = await targetApp.applyImportedProfile(patch);
      if (!result || !result.ok) {
        if (targetApp.showToast) {
          targetApp.showToast(result && result.conflict
            ? '保存冲突，导入内容尚未写入。请先处理冲突再重试。'
            : '保存失败，导入内容尚未写入。请检查存储权限后重试。');
        }
        return;
      }
      closeModal();
    } catch (error) {
      console.warn('[ResumeFiller] import apply failed', error);
      if (targetApp.showToast) targetApp.showToast('写入资料库失败，导入内容尚未写入');
      else showError('写入资料库失败：' + (error && error.message ? error.message : '未知错误'));
    }
  }

  async function extractPdf(file) {
    const moduleUrl = new URL('./vendor/pdfjs/pdf.min.mjs', window.location.href).href;
    const pdfjs = await import(moduleUrl);
    pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('options/vendor/pdfjs/pdf.worker.min.mjs');
    const data = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjs.getDocument({
      data: data,
      cMapUrl: chrome.runtime.getURL('options/vendor/pdfjs/cmaps/'),
      cMapPacked: true,
      isEvalSupported: false
    });
    const pdf = await loadingTask.promise;
    const pageCount = Math.min(pdf.numPages, 20);
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const rows = [];
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        let row = rows.find(function (candidate) { return Math.abs(candidate.y - y) < 3; });
        if (!row) {
          row = { y: y, items: [] };
          rows.push(row);
        }
        row.items.push({ x: x, str: item.str });
      }
      rows.sort(function (a, b) { return b.y - a.y; });
      const pageLines = rows.map(function (row) {
        row.items.sort(function (a, b) { return a.x - b.x; });
        let line = '';
        for (const item of row.items) {
          const text = item.str;
          if (!line) {
            line = text;
            continue;
          }
          const previous = line.slice(-1);
          const next = text.charAt(0);
          const cjk = /[\u4e00-\u9fff]/.test(previous) || /[\u4e00-\u9fff]/.test(next);
          line += (cjk ? '' : ' ') + text;
        }
        return line;
      }).filter(Boolean);
      pages.push(pageLines.join('\n'));
    }
    if (pdf.destroy) await pdf.destroy();
    return pages.join('\n\n');
  }

  async function extractDocx(file) {
    if (!window.JSZip) throw new Error('Word 解析库没有加载成功，请刷新页面后重试');
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const documentEntry = zip.file('word/document.xml');
    if (!documentEntry) throw new Error('这个 DOCX 里没有 word/document.xml，可能是旧版 .doc 改后缀');
    const xml = await documentEntry.async('string');
    const xmlDoc = new DOMParser().parseFromString(xml, 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length) throw new Error('DOCX 文档结构无法解析');
    const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS('*', 'p'));
    const lines = paragraphs.map(function (paragraph) {
      const texts = Array.from(paragraph.getElementsByTagNameNS('*', 't'));
      return texts.map(function (node) { return node.textContent || ''; }).join('').trim();
    }).filter(Boolean);
    return lines.join('\n');
  }

  async function extractText(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === 'pdf') return extractPdf(file);
    if (extension === 'docx') return extractDocx(file);
    if (extension === 'txt' || extension === 'md') return file.text();
    if (extension === 'doc') throw new Error('暂不支持旧版 .doc，请另存为 .docx 或 PDF 后再试');
    throw new Error('只支持 PDF、DOCX、TXT、MD 文件');
  }

  async function processText(rawText, label, requestId) {
    if (requestId !== STATE.requestId) return;
    const text = cleanText(rawText);
    STATE.fileName = label;
    STATE.rawText = text;
    if (text.length < 10) {
      showError('没有提取到可读文本。可能是扫描版 PDF，建议复制文本保存为 TXT 后再导入。');
      return;
    }
    const data = app() && app().getData();
    if (!data) throw new Error('资料库尚未加载完成');
    STATE.parsed = parseResumeText(text, label);
    STATE.items = buildItems(STATE.parsed, data);
    STATE.groupActions = {};
    STATE.loading = false;
    setSubtitle('解析完成。请逐项核对，取消勾选可跳过；只有点击“导入选中项”才会写入资料库。');
    if (!STATE.items.length) {
      showError('没有识别到可导入字段。可以查看下方原始文本，或手动填写资料库。');
      return;
    }
    renderItems();
  }

  async function handleFile(file) {
    if (!file) return;
    const extension = file.name.split('.').pop().toLowerCase();
    if (['pdf', 'docx', 'txt', 'md'].indexOf(extension) < 0) {
      showError(extension === 'doc' ? '暂不支持旧版 .doc，请另存为 .docx 或 PDF 后再试' : '只支持 PDF、DOCX、TXT、MD 文件');
      return;
    }
    if (file.size > MAX_BYTES) {
      showError('文件超过 10MB，请压缩或换一份简历');
      return;
    }
    STATE.fileName = file.name;
    STATE.rawText = '';
    const requestId = ++STATE.requestId;
    showLoading('正在解析 ' + file.name + '…');
    try {
      const text = await extractText(file);
      if (requestId !== STATE.requestId) return;
      await processText(text, file.name, requestId);
    } catch (error) {
      if (requestId !== STATE.requestId) return;
      console.warn('[ResumeFiller] resume parse failed', error);
      showError('解析失败：' + (error && error.message ? error.message : '未知错误') + '。可以查看原始文本或改用 TXT 文件。');
    }
  }

  function openPasteModal() {
    const modal = $('#paste-modal');
    const textarea = $('#paste-text');
    if (!modal) return;
    modal.hidden = false;
    if (textarea) {
      textarea.value = '';
      setTimeout(function () { textarea.focus(); }, 30);
    }
  }

  function closePasteModal() {
    const modal = $('#paste-modal');
    if (!modal) return;
    modal.hidden = true;
    const textarea = $('#paste-text');
    if (textarea) textarea.value = '';
  }

  async function parsePastedText() {
    const textarea = $('#paste-text');
    const text = textarea ? textarea.value.trim() : '';
    if (text.length < 10) {
      if (app()) app().showToast('先粘贴一段简历文本再解析');
      return;
    }
    closePasteModal();
    const requestId = ++STATE.requestId;
    STATE.fileName = '粘贴文本';
    STATE.rawText = '';
    showLoading('正在解析粘贴文本…');
    try {
      await processText(text, '粘贴文本', requestId);
    } catch (error) {
      if (requestId !== STATE.requestId) return;
      console.warn('[ResumeFiller] pasted resume parse failed', error);
      showError('解析失败：' + (error && error.message ? error.message : '未知错误'));
    }
  }

  function bind() {
    const pick = $('#btn-parse-resume');
    const input = $('#resume-parse-file');
    if (pick && input) {
      pick.addEventListener('click', function () { input.click(); });
      input.addEventListener('change', function (event) {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (file) handleFile(file);
      });
    }
    const pasteButton = $('#btn-paste-resume');
    if (pasteButton) pasteButton.addEventListener('click', openPasteModal);
    const pasteClose = $('#btn-paste-close');
    if (pasteClose) pasteClose.addEventListener('click', closePasteModal);
    const pasteCancel = $('#btn-paste-cancel');
    if (pasteCancel) pasteCancel.addEventListener('click', closePasteModal);
    const pasteBackdrop = $('#paste-backdrop');
    if (pasteBackdrop) pasteBackdrop.addEventListener('click', closePasteModal);
    const pasteParse = $('#btn-paste-parse');
    if (pasteParse) pasteParse.addEventListener('click', parsePastedText);
    const close = $('#btn-import-close');
    if (close) close.addEventListener('click', closeModal);
    const backdrop = $('#import-backdrop');
    if (backdrop) backdrop.addEventListener('click', closeModal);
    const cancel = $('#btn-import-cancel');
    if (cancel) cancel.addEventListener('click', closeModal);
    const apply = $('#btn-import-apply');
    if (apply) apply.addEventListener('click', applySelected);
    const selectAll = $('#btn-import-select-all');
    if (selectAll) {
      selectAll.addEventListener('click', function () {
        const allSelected = STATE.items.every(function (item) { return item.checked; });
        STATE.items.forEach(function (item) { item.checked = !allSelected; });
        renderItems();
      });
    }
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      const pasteModal = $('#paste-modal');
      if (pasteModal && !pasteModal.hidden) {
        event.preventDefault();
        closePasteModal();
        return;
      }
      const modal = $('#import-modal');
      if (modal && !modal.hidden) {
        event.preventDefault();
        closeModal();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
