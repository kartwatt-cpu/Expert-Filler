/*
 * ResumeFiller floating UI: trigger chip, searchable suggestion panel, toast.
 * All UI lives in an open shadow root so page CSS cannot break it.
 */
(function (root) {
  'use strict';

  const RF = root.RFShared;

  const ICONS = {
    logo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7.2L19 8.55V19.5A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5v-14A1.75 1.75 0 0 1 6.75 3.75H7Z" fill="currentColor" opacity=".18"/><path d="M7 3.75h7.2L19 8.55V19.5A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5v-14A1.75 1.75 0 0 1 6.75 3.75H7Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3.9v4.9h4.7M8.5 13h7M8.5 16.5h4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="m15.1 17.4 1.4 1.4 2.8-2.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M19 13.2v-2.4l-2-.6a6.7 6.7 0 0 0-.7-1.6l1-1.8-1.7-1.7-1.8 1a6.7 6.7 0 0 0-1.6-.7l-.6-2H9.2l-.6 2a6.7 6.7 0 0 0-1.6.7l-1.8-1-1.7 1.7 1 1.8a6.7 6.7 0 0 0-.7 1.6l-2 .6v2.4l2 .6c.2.6.4 1.1.7 1.6l-1 1.8 1.7 1.7 1.8-1c.5.3 1 .5 1.6.7l.6 2h2.4l.6-2c.6-.2 1.1-.4 1.6-.7l1.8 1 1.7-1.7-1-1.8c.3-.5.5-1 .7-1.6l2-.6Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="10" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M6 16H5.5A1.5 1.5 0 0 1 4 14.5v-9A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  const CSS = `
    :host {
      all: initial;
      --rf-accent: #4f46e5;
      --rf-accent-2: #2563eb;
      --rf-bg: #ffffff;
      --rf-bg-soft: #f8fafc;
      --rf-text: #0f172a;
      --rf-muted: #64748b;
      --rf-border: #e2e8f0;
      --rf-hover: #f1f5f9;
      --rf-active: #eef2ff;
      --rf-shadow: 0 18px 50px rgba(15, 23, 42, .18), 0 4px 14px rgba(15, 23, 42, .08);
      --rf-radius: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
      color-scheme: light;
    }
    :host([data-theme="dark"]) {
      --rf-bg: #111827;
      --rf-bg-soft: #0b1220;
      --rf-text: #f1f5f9;
      --rf-muted: #94a3b8;
      --rf-border: #273449;
      --rf-hover: #1a2537;
      --rf-active: #1e2a44;
      --rf-shadow: 0 20px 60px rgba(0, 0, 0, .55), 0 4px 16px rgba(0, 0, 0, .35);
      color-scheme: dark;
    }
    *, *::before, *::after { box-sizing: border-box; }
    button, input { font: inherit; }
    .rf-layer {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
    }
    .rf-trigger {
      position: fixed;
      width: 27px;
      height: 27px;
      border: 1px solid var(--rf-border);
      border-radius: 9px;
      background: var(--rf-bg);
      color: var(--rf-accent);
      box-shadow: 0 4px 14px rgba(15, 23, 42, .16);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
      pointer-events: auto;
      opacity: 0;
      transform: translateY(2px) scale(.96);
      transition: opacity .12s ease, transform .12s ease, box-shadow .12s ease;
    }
    .rf-trigger[hidden] { display: none; }
    .rf-trigger.is-visible { opacity: 1; transform: none; }
    .rf-trigger:hover { box-shadow: 0 7px 20px rgba(79, 70, 229, .28); }
    .rf-trigger svg { width: 17px; height: 17px; display: block; }
    .rf-panel {
      position: fixed;
      width: 366px;
      max-width: calc(100vw - 16px);
      max-height: min(440px, calc(100vh - 16px));
      display: flex;
      flex-direction: column;
      background: var(--rf-bg);
      color: var(--rf-text);
      border: 1px solid var(--rf-border);
      border-radius: var(--rf-radius);
      box-shadow: var(--rf-shadow);
      overflow: hidden;
      pointer-events: auto;
      opacity: 0;
      transform: translateY(-4px) scale(.985);
      transform-origin: top left;
      transition: opacity .13s ease, transform .13s ease;
    }
    .rf-panel[hidden] { display: none; }
    .rf-panel.is-open { opacity: 1; transform: none; }
    .rf-header {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 11px 8px 13px;
      border-bottom: 1px solid var(--rf-border);
      background: linear-gradient(180deg, var(--rf-bg-soft), var(--rf-bg));
    }
    .rf-brand {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      font-size: 13px;
      font-weight: 650;
      letter-spacing: .2px;
      white-space: nowrap;
    }
    .rf-brand-icon {
      width: 22px;
      height: 22px;
      border-radius: 7px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #fff;
      background: linear-gradient(135deg, var(--rf-accent), var(--rf-accent-2));
      box-shadow: 0 3px 8px rgba(79, 70, 229, .28);
      flex: 0 0 auto;
    }
    .rf-brand-icon svg { width: 15px; height: 15px; }
    .rf-brand-text { overflow: hidden; text-overflow: ellipsis; }
    .rf-header-actions { margin-left: auto; display: flex; align-items: center; gap: 2px; }
    .rf-icon-btn {
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--rf-muted);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
    }
    .rf-icon-btn:hover { background: var(--rf-hover); color: var(--rf-text); }
    .rf-icon-btn svg { width: 16px; height: 16px; }
    .rf-search-wrap {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 9px 11px 8px;
      padding: 0 9px;
      min-height: 34px;
      border: 1px solid var(--rf-border);
      border-radius: 9px;
      background: var(--rf-bg-soft);
      color: var(--rf-muted);
    }
    .rf-search-wrap:focus-within {
      border-color: color-mix(in srgb, var(--rf-accent) 55%, var(--rf-border));
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--rf-accent) 12%, transparent);
      background: var(--rf-bg);
    }
    .rf-search-wrap svg { width: 15px; height: 15px; flex: 0 0 auto; }
    .rf-search {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--rf-text);
      font-size: 12.5px;
      line-height: 32px;
      padding: 0;
    }
    .rf-search::placeholder { color: var(--rf-muted); opacity: .82; }
    .rf-kbd {
      flex: 0 0 auto;
      border: 1px solid var(--rf-border);
      border-bottom-width: 2px;
      border-radius: 4px;
      padding: 1px 4px;
      font-size: 9px;
      line-height: 12px;
      color: var(--rf-muted);
      background: var(--rf-bg);
    }
    .rf-body {
      flex: 1;
      min-height: 56px;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 0 6px 6px;
      scrollbar-width: thin;
      scrollbar-color: var(--rf-border) transparent;
    }
    .rf-body::-webkit-scrollbar { width: 8px; }
    .rf-body::-webkit-scrollbar-thumb { background: var(--rf-border); border-radius: 8px; border: 2px solid var(--rf-bg); }
    .rf-group-title {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 9px 7px 5px;
      font-size: 10.5px;
      font-weight: 650;
      letter-spacing: .35px;
      color: var(--rf-muted);
      text-transform: uppercase;
      position: sticky;
      top: 0;
      z-index: 1;
      background: linear-gradient(180deg, var(--rf-bg) 70%, transparent);
    }
    .rf-group-title::after {
      content: "";
      height: 1px;
      flex: 1;
      background: var(--rf-border);
      opacity: .7;
    }
    .rf-group-count {
      font-weight: 500;
      letter-spacing: 0;
      text-transform: none;
      color: var(--rf-muted);
      opacity: .8;
    }
    .rf-item {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 43px;
      padding: 7px 7px 7px 9px;
      border-radius: 8px;
      cursor: pointer;
      outline: none;
      position: relative;
    }
    .rf-item:hover, .rf-item.is-active { background: var(--rf-hover); }
    .rf-item.is-active { background: var(--rf-active); }
    .rf-item-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .rf-item-label {
      font-size: 12.5px;
      font-weight: 600;
      line-height: 16px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rf-item-value {
      font-size: 11.5px;
      line-height: 15px;
      color: var(--rf-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .rf-item-file .rf-item-value { color: var(--rf-accent); }
    .rf-item-side { display: flex; align-items: center; gap: 3px; flex: 0 0 auto; }
    .rf-badge {
      font-size: 9.5px;
      line-height: 16px;
      color: var(--rf-accent);
      background: color-mix(in srgb, var(--rf-accent) 10%, transparent);
      border: 1px solid color-mix(in srgb, var(--rf-accent) 25%, transparent);
      border-radius: 5px;
      padding: 0 5px;
      white-space: nowrap;
    }
    .rf-copy {
      width: 25px;
      height: 25px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--rf-muted);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
      opacity: 0;
      transition: opacity .1s ease, background .1s ease;
    }
    .rf-item:hover .rf-copy, .rf-item.is-active .rf-copy, .rf-copy:focus-visible { opacity: 1; }
    .rf-copy:hover { background: var(--rf-bg); color: var(--rf-text); }
    .rf-copy svg { width: 14px; height: 14px; }
    .rf-empty {
      padding: 24px 18px 26px;
      text-align: center;
      color: var(--rf-muted);
    }
    .rf-empty-title { font-size: 13px; font-weight: 600; color: var(--rf-text); margin-bottom: 5px; }
    .rf-empty-desc { font-size: 11.5px; line-height: 18px; }
    .rf-empty-actions { display: flex; justify-content: center; gap: 8px; margin-top: 13px; flex-wrap: wrap; }
    .rf-btn {
      border: 1px solid var(--rf-border);
      border-radius: 7px;
      background: var(--rf-bg);
      color: var(--rf-text);
      font-size: 11.5px;
      line-height: 28px;
      padding: 0 11px;
      cursor: pointer;
    }
    .rf-btn:hover { background: var(--rf-hover); }
    .rf-btn-primary {
      color: #fff;
      border-color: transparent;
      background: linear-gradient(135deg, var(--rf-accent), var(--rf-accent-2));
    }
    .rf-btn-primary:hover { filter: brightness(1.05); }
    .rf-footer {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 11px;
      border-top: 1px solid var(--rf-border);
      background: var(--rf-bg-soft);
      color: var(--rf-muted);
      font-size: 10.5px;
      line-height: 15px;
    }
    .rf-hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rf-footer .rf-kbd { font-size: 8.5px; padding: 0 3px; }
    .rf-manage {
      margin-left: auto;
      border: 0;
      background: transparent;
      color: var(--rf-accent);
      font-size: 10.5px;
      cursor: pointer;
      padding: 2px 0 2px 6px;
      white-space: nowrap;
    }
    .rf-manage:hover { text-decoration: underline; }
    .rf-toast {
      position: fixed;
      left: 50%;
      bottom: 22px;
      transform: translate(-50%, 8px);
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: min(440px, calc(100vw - 24px));
      padding: 9px 12px;
      border-radius: 10px;
      background: #111827;
      color: #f8fafc;
      box-shadow: 0 12px 30px rgba(15, 23, 42, .35);
      font-size: 12px;
      line-height: 17px;
      pointer-events: auto;
      opacity: 0;
      visibility: hidden;
      transition: opacity .14s ease, transform .14s ease, visibility .14s;
      z-index: 2;
    }
    .rf-toast.is-visible { opacity: 1; visibility: visible; transform: translate(-50%, 0); }
    .rf-toast-message { min-width: 0; }
    .rf-toast-undo {
      flex: 0 0 auto;
      border: 1px solid rgba(255, 255, 255, .28);
      border-radius: 6px;
      background: transparent;
      color: #fff;
      font-size: 11px;
      line-height: 22px;
      padding: 0 7px;
      cursor: pointer;
    }
    .rf-toast-undo:hover { background: rgba(255, 255, 255, .12); }

    .rf-modal {
      position: fixed;
      inset: 0;
      z-index: 3;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      pointer-events: auto;
    }
    .rf-modal[hidden] { display: none; }
    .rf-modal-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(15, 23, 42, .46);
      backdrop-filter: blur(2px);
    }
    .rf-modal-card {
      position: relative;
      width: min(540px, calc(100vw - 24px));
      max-height: calc(100vh - 32px);
      display: flex;
      flex-direction: column;
      background: var(--rf-bg);
      color: var(--rf-text);
      border: 1px solid var(--rf-border);
      border-radius: 15px;
      box-shadow: 0 30px 80px rgba(15, 23, 42, .35);
      overflow: hidden;
      outline: none;
    }
    .rf-modal-head {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 15px 16px 11px;
      border-bottom: 1px solid var(--rf-border);
      background: linear-gradient(180deg, var(--rf-bg-soft), var(--rf-bg));
    }
    .rf-modal-heading { min-width: 0; flex: 1; }
    .rf-modal-title { margin: 0; font-size: 15px; line-height: 21px; letter-spacing: -.1px; }
    .rf-modal-subtitle { margin: 3px 0 0; font-size: 11px; line-height: 16px; color: var(--rf-muted); }
    .rf-modal-body {
      flex: 1;
      min-height: 80px;
      overflow-y: auto;
      padding: 8px 10px 10px;
      scrollbar-width: thin;
      scrollbar-color: var(--rf-border) transparent;
    }
    .rf-modal-body::-webkit-scrollbar { width: 8px; }
    .rf-modal-body::-webkit-scrollbar-thumb { background: var(--rf-border); border-radius: 8px; border: 2px solid var(--rf-bg); }
    .rf-modal-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 5px 7px 7px;
      font-size: 10.5px;
      color: var(--rf-muted);
    }
    .rf-check-label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
    .rf-check-label input { accent-color: var(--rf-accent); }
    .rf-selected-count { margin-left: auto; }
    .rf-modal-group {
      padding: 9px 8px 4px;
      font-size: 10px;
      font-weight: 650;
      letter-spacing: .35px;
      color: var(--rf-muted);
      text-transform: uppercase;
      position: sticky;
      top: 0;
      z-index: 1;
      background: linear-gradient(180deg, var(--rf-bg) 70%, transparent);
    }
    .rf-modal-row {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      padding: 8px 8px;
      border-radius: 8px;
    }
    .rf-modal-row:hover { background: var(--rf-hover); }
    .rf-modal-row > input[type="checkbox"] { margin-top: 3px; flex: 0 0 auto; accent-color: var(--rf-accent); }
    .rf-modal-row-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .rf-modal-row-label { font-size: 12px; font-weight: 600; line-height: 17px; }
    .rf-modal-row-value { font-size: 11px; line-height: 16px; color: var(--rf-muted); word-break: break-word; white-space: pre-wrap; }
    .rf-modal-row-note { font-size: 10px; line-height: 15px; color: #b45309; }
    .rf-modal-badge {
      flex: 0 0 auto;
      margin-top: 2px;
      font-size: 9px;
      line-height: 15px;
      padding: 0 5px;
      border-radius: 4px;
      border: 1px solid var(--rf-border);
      color: var(--rf-muted);
      background: var(--rf-bg-soft);
      white-space: nowrap;
    }
    .rf-modal-badge.is-warn { color: #b45309; border-color: #fde68a; background: #fffbeb; }
    .rf-modal-badge.is-good { color: #047857; border-color: #a7f3d0; background: #ecfdf5; }
    .rf-modal-empty { padding: 24px 14px; text-align: center; color: var(--rf-muted); font-size: 11.5px; line-height: 18px; }
    .rf-modal-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 11px 14px;
      border-top: 1px solid var(--rf-border);
      background: var(--rf-bg-soft);
    }
    .rf-modal-btn {
      height: 31px;
      padding: 0 12px;
      border: 1px solid var(--rf-border);
      border-radius: 7px;
      background: var(--rf-bg);
      color: var(--rf-text);
      font-size: 11.5px;
      line-height: 29px;
      cursor: pointer;
    }
    .rf-modal-btn:hover { background: var(--rf-hover); }
    .rf-modal-btn.is-primary {
      color: #fff;
      border-color: transparent;
      background: linear-gradient(135deg, var(--rf-accent), var(--rf-accent-2));
    }
    .rf-modal-btn.is-primary:hover { filter: brightness(1.04); }
    .rf-modal-btn.is-danger { color: #b91c1c; border-color: #fecaca; background: #fff; }
    .rf-modal-btn.is-danger:hover { background: #fef2f2; }
    .rf-modal-btn:disabled { opacity: .48; cursor: not-allowed; }
    .rf-result-stats { display: flex; gap: 8px; padding: 8px 8px 11px; }
    .rf-result-stat {
      flex: 1;
      padding: 10px 11px;
      border: 1px solid var(--rf-border);
      border-radius: 9px;
      background: var(--rf-bg-soft);
    }
    .rf-result-stat strong { display: block; font-size: 20px; line-height: 25px; letter-spacing: -.5px; }
    .rf-result-stat span { display: block; margin-top: 2px; font-size: 10px; color: var(--rf-muted); }
    .rf-result-section { padding: 8px 8px 0; }
    .rf-result-section h3 { margin: 0 0 5px; font-size: 11px; line-height: 16px; color: var(--rf-muted); font-weight: 650; }
    .rf-result-list { margin: 0; padding: 0 0 0 16px; color: var(--rf-text); font-size: 11px; line-height: 19px; }
    .rf-result-list li { padding-left: 1px; }
    .rf-result-list li span { color: var(--rf-muted); }
    @media (max-width: 520px) {
      .rf-modal { padding: 8px; }
      .rf-modal-card { max-height: calc(100vh - 16px); }
      .rf-modal-head { padding: 12px 12px 10px; }
      .rf-modal-body { padding-left: 6px; padding-right: 6px; }
      .rf-modal-foot { padding: 9px 10px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .rf-panel, .rf-trigger, .rf-toast { transition: none !important; }
    }
  `;

  const STATE = {
    host: null,
    shadow: null,
    shadowMode: null,
    trigger: null,
    panel: null,
    search: null,
    body: null,
    footerHint: null,
    toast: null,
    modal: null,
    modalCard: null,
    modalTitle: null,
    modalSubtitle: null,
    modalBody: null,
    modalFoot: null,
    modalOnCancel: null,
    modalItems: [],
    modalSelected: null,
    toastTimer: null,
    field: null,
    entries: [],
    recommended: [],
    searchFn: null,
    onPick: null,
    onOpenOptions: null,
    onClose: null,
    mappedId: null,
    query: '',
    items: [],
    activeIndex: -1,
    picking: false,
    triggerField: null,
    triggerHandler: null,
    flashTimers: new WeakMap()
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function detectTheme() {
    function parseColor(value) {
      const match = String(value || '').match(/rgba?\(([^)]+)\)/i);
      if (!match) return null;
      const parts = match[1].split(',').map((part) => Number(part.trim()));
      if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
      if (parts.length >= 4 && parts[3] === 0) return null;
      return { r: parts[0], g: parts[1], b: parts[2] };
    }
    let color = null;
    try {
      color = parseColor(getComputedStyle(document.body).backgroundColor);
      if (!color) color = parseColor(getComputedStyle(document.documentElement).backgroundColor);
    } catch (error) {
      color = null;
    }
    if (!color) return 'light';
    const luminance = (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
    return luminance < 0.34 ? 'dark' : 'light';
  }

  function mount(options) {
    if (STATE.host && STATE.host.isConnected) return;
    const openShadow = !!(options && options.openShadow);
    const host = document.createElement('div');
    host.id = 'resume-filler-root';
    host.setAttribute('data-resume-filler-root', '');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: openShadow ? 'open' : 'closed' });
    STATE.shadowMode = openShadow ? 'open' : 'closed';
    let constructableSheet = null;
    try {
      constructableSheet = new CSSStyleSheet();
      constructableSheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [constructableSheet];
    } catch (error) {
      constructableSheet = null;
    }
    shadow.innerHTML = `
      <div class="rf-layer" part="layer">
        <button class="rf-trigger" type="button" hidden aria-label="打开简历填表助手" title="打开简历填表助手">${ICONS.logo}</button>
        <section class="rf-panel" role="dialog" aria-label="简历填表助手" hidden>
          <header class="rf-header">
            <div class="rf-brand">
              <span class="rf-brand-icon">${ICONS.logo}</span>
              <span class="rf-brand-text">简历填表</span>
            </div>
            <div class="rf-header-actions">
              <button class="rf-icon-btn rf-settings" type="button" title="管理资料" aria-label="管理资料">${ICONS.settings}</button>
              <button class="rf-icon-btn rf-close" type="button" title="关闭" aria-label="关闭">${ICONS.close}</button>
            </div>
          </header>
          <div class="rf-search-wrap">
            ${ICONS.search}
            <input class="rf-search" type="text" autocomplete="off" spellcheck="false" placeholder="搜索资料，如：手机、学校、自我介绍" aria-label="搜索资料">
            <kbd class="rf-kbd">Esc</kbd>
          </div>
          <div class="rf-body" role="listbox" aria-label="资料选项"></div>
          <footer class="rf-footer">
            <span class="rf-hint"><kbd class="rf-kbd">↑</kbd><kbd class="rf-kbd">↓</kbd> 选择 · <kbd class="rf-kbd">Enter</kbd> 填入</span>
            <button class="rf-manage" type="button">管理资料</button>
          </footer>
        </section>
        <div class="rf-toast" role="status" aria-live="polite"><span class="rf-toast-message"></span><button class="rf-toast-undo" type="button" hidden>撤销</button></div>
        <div class="rf-modal" hidden>
          <div class="rf-modal-backdrop"></div>
          <div class="rf-modal-card" role="dialog" aria-modal="true" aria-labelledby="rf-modal-title" tabindex="-1">
            <header class="rf-modal-head">
              <div class="rf-modal-heading">
                <h2 class="rf-modal-title" id="rf-modal-title">确认填入</h2>
                <p class="rf-modal-subtitle"></p>
              </div>
              <button class="rf-icon-btn rf-modal-close" type="button" title="关闭" aria-label="关闭">${ICONS.close}</button>
            </header>
            <div class="rf-modal-body"></div>
            <footer class="rf-modal-foot"></footer>
          </div>
        </div>
      </div>
    `;
    if (!constructableSheet) {
      const style = document.createElement('style');
      style.textContent = CSS;
      shadow.prepend(style);
    }
    (document.documentElement || document.body).appendChild(host);

    STATE.host = host;
    STATE.shadow = shadow;
    STATE.trigger = shadow.querySelector('.rf-trigger');
    STATE.panel = shadow.querySelector('.rf-panel');
    STATE.search = shadow.querySelector('.rf-search');
    STATE.body = shadow.querySelector('.rf-body');
    STATE.footerHint = shadow.querySelector('.rf-hint');
    STATE.toast = shadow.querySelector('.rf-toast');
    STATE.modal = shadow.querySelector('.rf-modal');
    STATE.modalCard = shadow.querySelector('.rf-modal-card');
    STATE.modalTitle = shadow.querySelector('.rf-modal-title');
    STATE.modalSubtitle = shadow.querySelector('.rf-modal-subtitle');
    STATE.modalBody = shadow.querySelector('.rf-modal-body');
    STATE.modalFoot = shadow.querySelector('.rf-modal-foot');

    shadow.querySelector('.rf-modal-close').addEventListener('click', (event) => {
      event.preventDefault();
      closeModal({ cancel: true });
    });
    shadow.querySelector('.rf-modal-backdrop').addEventListener('click', (event) => {
      event.preventDefault();
      closeModal({ cancel: true });
    });
    STATE.modal.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal({ cancel: true });
      }
    });

    STATE.trigger.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    STATE.trigger.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    STATE.trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (STATE.triggerHandler) STATE.triggerHandler();
    });

    shadow.querySelector('.rf-close').addEventListener('click', (event) => {
      event.preventDefault();
      closePanel({ restoreFocus: true });
    });
    shadow.querySelector('.rf-settings').addEventListener('click', (event) => {
      event.preventDefault();
      openOptions();
    });
    shadow.querySelector('.rf-manage').addEventListener('click', (event) => {
      event.preventDefault();
      openOptions();
    });

    STATE.search.addEventListener('input', () => {
      STATE.query = STATE.search.value;
      render();
    });
    STATE.search.addEventListener('keydown', onSearchKeyDown);
    STATE.panel.addEventListener('keydown', onPanelKeyDown);

    STATE.body.addEventListener('mousedown', (event) => {
      const item = event.target.closest && event.target.closest('.rf-item');
      if (item) event.preventDefault();
    });
    STATE.body.addEventListener('click', (event) => {
      const copyButton = event.target.closest && event.target.closest('.rf-copy');
      if (copyButton) {
        event.preventDefault();
        event.stopPropagation();
        const item = copyButton.closest('.rf-item');
        const entry = item ? getEntry(item.getAttribute('data-entry-id')) : null;
        if (entry) copyEntry(entry);
        return;
      }
      const item = event.target.closest && event.target.closest('.rf-item');
      if (!item) return;
      const entry = getEntry(item.getAttribute('data-entry-id'));
      if (entry) pick(entry);
    });
    STATE.body.addEventListener('mouseover', (event) => {
      const item = event.target.closest && event.target.closest('.rf-item');
      if (!item) return;
      const index = STATE.items.findIndex((candidate) => candidate.el === item);
      if (index >= 0) setActive(index, false);
    });
  }

  function unmount() {
    if (STATE.host && STATE.host.parentNode) STATE.host.parentNode.removeChild(STATE.host);
    STATE.host = null;
    STATE.shadow = null;
    STATE.shadowMode = null;
    STATE.trigger = null;
    STATE.panel = null;
    STATE.search = null;
    STATE.body = null;
    STATE.toast = null;
    STATE.modal = null;
    STATE.modalCard = null;
    STATE.modalTitle = null;
    STATE.modalSubtitle = null;
    STATE.modalBody = null;
    STATE.modalFoot = null;
    STATE.modalOnCancel = null;
    STATE.modalItems = [];
    STATE.modalSelected = null;
    STATE.items = [];
    STATE.field = null;
    STATE.triggerField = null;
    STATE.triggerHandler = null;
    STATE.onPick = null;
    STATE.onClose = null;
    STATE.query = '';
    STATE.activeIndex = -1;
  }

  function ensureMode(openShadow) {
    const desired = openShadow ? 'open' : 'closed';
    if (STATE.host && STATE.host.isConnected && STATE.shadowMode !== desired) {
      unmount();
    }
    mount({ openShadow: !!openShadow });
  }

  function openOptions() {
    closePanel({ restoreFocus: false });
    if (STATE.onOpenOptions) {
      STATE.onOpenOptions();
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: 'RF_OPEN_OPTIONS' });
    } catch (error) {
      showToast('请点击浏览器工具栏里的扩展图标，再打开资料库');
    }
  }

  function visibleEntries() {
    if (!STATE.entries || !STATE.entries.length) return [];
    return STATE.entries;
  }

  function groupRank(group) {
    const index = RF.GROUP_ORDER.indexOf(group);
    return index < 0 ? 99 : index;
  }

  function getEntry(id) {
    return STATE.entries.find((entry) => entry.id === id) || null;
  }

  function displayValue(entry) {
    if (!entry) return '';
    if (entry.type === 'file' && entry.file) {
      return (entry.file.name || entry.value) + (entry.file.size ? ' · ' + RF.formatFileSize(entry.file.size) : '');
    }
    if (entry.sensitive) return RF.maskSensitive(entry.value);
    return RF.truncate(entry.value, 64);
  }

  function itemAriaLabel(entry) {
    return entry.label + '：' + displayValue(entry);
  }

  function createItem(entry) {
    const item = document.createElement('div');
    item.className = 'rf-item' + (entry.type === 'file' ? ' rf-item-file' : '');
    item.setAttribute('role', 'option');
    item.setAttribute('data-entry-id', entry.id);
    item.setAttribute('tabindex', '-1');
    item.setAttribute('aria-label', itemAriaLabel(entry));

    const main = document.createElement('div');
    main.className = 'rf-item-main';
    const label = document.createElement('div');
    label.className = 'rf-item-label';
    label.textContent = RF.truncate(entry.label, 38);
    const value = document.createElement('div');
    value.className = 'rf-item-value';
    value.textContent = displayValue(entry);
    value.title = entry.sensitive ? '敏感信息已打码' : entry.value;
    main.appendChild(label);
    main.appendChild(value);

    const side = document.createElement('div');
    side.className = 'rf-item-side';
    if (STATE.mappedId && STATE.mappedId === entry.id) {
      const badge = document.createElement('span');
      badge.className = 'rf-badge';
      badge.textContent = '已记住';
      side.appendChild(badge);
    }
    const copy = document.createElement('button');
    copy.className = 'rf-copy';
    copy.type = 'button';
    copy.title = '复制内容';
    copy.setAttribute('aria-label', '复制' + entry.label);
    copy.innerHTML = ICONS.copy;
    side.appendChild(copy);

    item.appendChild(main);
    item.appendChild(side);
    return item;
  }

  function appendGroup(title, entries, options) {
    if (!entries.length) return;
    const group = document.createElement('div');
    group.className = 'rf-group';
    const heading = document.createElement('div');
    heading.className = 'rf-group-title';
    const text = document.createElement('span');
    text.textContent = title;
    heading.appendChild(text);
    const count = document.createElement('span');
    count.className = 'rf-group-count';
    count.textContent = String(entries.length);
    heading.appendChild(count);
    group.appendChild(heading);

    for (const entry of entries) {
      const item = createItem(entry);
      group.appendChild(item);
      STATE.items.push({ el: item, entry: entry });
    }
    STATE.body.appendChild(group);
  }

  function appendEmpty(title, description, actions) {
    const empty = document.createElement('div');
    empty.className = 'rf-empty';
    const heading = document.createElement('div');
    heading.className = 'rf-empty-title';
    heading.textContent = title;
    const desc = document.createElement('div');
    desc.className = 'rf-empty-desc';
    desc.textContent = description;
    empty.appendChild(heading);
    empty.appendChild(desc);
    if (actions && actions.length) {
      const actionBox = document.createElement('div');
      actionBox.className = 'rf-empty-actions';
      for (const action of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rf-btn' + (action.primary ? ' rf-btn-primary' : '');
        button.textContent = action.label;
        button.addEventListener('click', action.onClick);
        actionBox.appendChild(button);
      }
      empty.appendChild(actionBox);
    }
    STATE.body.appendChild(empty);
  }

  function render() {
    if (!STATE.body) return;
    STATE.body.textContent = '';
    STATE.items = [];
    const query = STATE.query.trim();
    const all = visibleEntries();

    if (!all.length) {
      appendEmpty('资料库还是空的', '先录入姓名、手机、学校等资料，之后在任何招聘表单里点一下输入框就能选择填入。', [
        { label: '打开资料库', primary: true, onClick: openOptions }
      ]);
      return;
    }

    if (query) {
      const results = STATE.searchFn ? STATE.searchFn(query) : [];
      if (!results.length) {
        appendEmpty('没有匹配的资料', '换个关键词试试，或者直接打开资料库补充一条。', [
          { label: '清空搜索', onClick: () => { STATE.search.value = ''; STATE.query = ''; render(); STATE.search.focus(); } },
          { label: '管理资料', onClick: openOptions }
        ]);
      } else {
        appendGroup('搜索结果', results);
      }
    } else {
      const recommended = STATE.recommended || [];
      if (recommended.length) {
        const recommendedEntries = recommended.map((item) => item.entry || item);
        appendGroup('推荐', recommendedEntries);
      }
      const shown = new Set((STATE.recommended || []).map((item) => (item.entry || item).id));
      const rest = all.filter((entry) => !shown.has(entry.id));
      const groups = new Map();
      for (const entry of rest) {
        if (!groups.has(entry.group)) groups.set(entry.group, []);
        groups.get(entry.group).push(entry);
      }
      const names = Array.from(groups.keys()).sort((a, b) => groupRank(a) - groupRank(b));
      for (const name of names) appendGroup(name, groups.get(name));
      if (!STATE.items.length) {
        appendEmpty('没有可填入的资料', '资料值还是空的。打开资料库补充完整后再试。', [
          { label: '打开资料库', primary: true, onClick: openOptions }
        ]);
      }
    }

    setActive(STATE.items.length ? 0 : -1, false);
    STATE.body.scrollTop = 0;
  }

  function setActive(index, scroll) {
    if (!STATE.items.length) {
      STATE.activeIndex = -1;
      return;
    }
    const next = ((index % STATE.items.length) + STATE.items.length) % STATE.items.length;
    if (STATE.activeIndex >= 0 && STATE.items[STATE.activeIndex]) {
      STATE.items[STATE.activeIndex].el.classList.remove('is-active');
    }
    STATE.activeIndex = next;
    const item = STATE.items[next];
    if (!item) return;
    item.el.classList.add('is-active');
    if (scroll !== false) {
      try {
        item.el.scrollIntoView({ block: 'nearest' });
      } catch (error) {
        /* ignore */
      }
    }
  }

  function moveActive(delta) {
    if (!STATE.items.length) return;
    setActive((STATE.activeIndex < 0 ? 0 : STATE.activeIndex) + delta, true);
  }

  function activeEntry() {
    const item = STATE.items[STATE.activeIndex];
    return item ? item.entry : null;
  }

  function onSearchKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const entry = activeEntry();
      if (entry) pick(entry);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel({ restoreFocus: true });
    }
  }

  function onPanelKeyDown(event) {
    if (event.target === STATE.search) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const entry = activeEntry();
      if (entry) pick(entry);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel({ restoreFocus: true });
    }
  }

  function pick(entry) {
    if (STATE.picking || !entry) return;
    STATE.picking = true;
    const field = STATE.field;
    const handler = STATE.onPick;
    closePanel({ restoreFocus: false });
    try {
      if (handler) handler(entry, field);
    } finally {
      setTimeout(() => {
        STATE.picking = false;
      }, 50);
    }
  }

  function positionPanel() {
    const field = STATE.field;
    if (!field || !field.anchorEl || !field.anchorEl.isConnected) {
      closePanel({ restoreFocus: false });
      return;
    }
    const rect = field.anchorEl.getBoundingClientRect();
    if (rect.width < 1 && rect.height < 1) return;
    const panelRect = STATE.panel.getBoundingClientRect();
    const margin = 8;
    const gap = 7;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 360;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 640;
    const width = panelRect.width || 366;
    const height = panelRect.height || 300;

    let top = rect.bottom + gap;
    if (top + height > viewportHeight - margin) {
      const above = rect.top - gap - height;
      top = above >= margin ? above : Math.max(margin, viewportHeight - height - margin);
    }
    let left = rect.left;
    if (left + width > viewportWidth - margin) left = rect.right - width;
    left = clamp(left, margin, Math.max(margin, viewportWidth - width - margin));
    top = clamp(top, margin, Math.max(margin, viewportHeight - height - margin));

    STATE.panel.style.left = Math.round(left) + 'px';
    STATE.panel.style.top = Math.round(top) + 'px';
  }

  function positionTrigger() {
    const field = STATE.triggerField;
    if (!field || !field.anchorEl || !field.anchorEl.isConnected) {
      hideTrigger();
      return;
    }
    const rect = field.anchorEl.getBoundingClientRect();
    if (rect.width < 1 && rect.height < 1) {
      hideTrigger();
      return;
    }
    const margin = 4;
    const size = 27;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 360;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 640;
    let left = rect.right + 4;
    if (left + size > viewportWidth - margin) left = rect.right - size - 5;
    let top = rect.top + (rect.height - size) / 2;
    left = clamp(left, margin, Math.max(margin, viewportWidth - size - margin));
    top = clamp(top, margin, Math.max(margin, viewportHeight - size - margin));
    STATE.trigger.style.left = Math.round(left) + 'px';
    STATE.trigger.style.top = Math.round(top) + 'px';
  }

  function showTrigger(field, handler) {
    mount();
    if (!field || !field.anchorEl) return;
    STATE.triggerField = field;
    STATE.triggerHandler = handler || null;
    if (STATE.field && STATE.field.el === field.el) {
      STATE.trigger.hidden = true;
      stateTriggerVisible(false);
      return;
    }
    STATE.trigger.hidden = false;
    positionTrigger();
    requestAnimationFrame(() => {
      if (STATE.triggerField !== field) return;
      stateTriggerVisible(true);
    });
  }

  function stateTriggerVisible(visible) {
    if (!STATE.trigger) return;
    STATE.trigger.classList.toggle('is-visible', !!visible);
  }

  function hideTrigger() {
    STATE.triggerField = null;
    STATE.triggerHandler = null;
    if (!STATE.trigger) return;
    stateTriggerVisible(false);
    setTimeout(() => {
      if (!STATE.trigger || STATE.trigger.classList.contains('is-visible')) return;
      STATE.trigger.hidden = true;
    }, 130);
  }

  function openPanel(config) {
    mount();
    const field = config.field;
    if (!field) return;
    try {
      STATE.field = field;
      STATE.entries = config.entries || [];
      STATE.recommended = config.recommended || [];
      STATE.searchFn = config.searchFn || null;
      STATE.onPick = config.onPick || null;
      STATE.onOpenOptions = config.onOpenOptions || null;
      STATE.onClose = config.onClose || null;
      STATE.mappedId = config.mappedId || null;
      STATE.query = '';
      STATE.search.value = '';
      STATE.picking = false;
      STATE.host.setAttribute('data-theme', detectTheme());
      STATE.trigger.hidden = true;
      stateTriggerVisible(false);

      render();
      STATE.panel.hidden = false;
      STATE.panel.classList.remove('is-open');
      requestAnimationFrame(() => {
        if (!STATE.panel || STATE.panel.hidden) return;
        STATE.panel.classList.add('is-open');
        positionPanel();
      });
      setTimeout(positionPanel, 0);

      if (config.focusSearch) {
        setTimeout(() => {
          if (!STATE.search || !STATE.search.isConnected) return;
          try {
            STATE.search.focus({ preventScroll: true });
          } catch (error) {
            if (STATE.search) STATE.search.focus();
          }
        }, 20);
      }
    } catch (error) {
      console.warn('[ResumeFiller] open panel failed', error);
      throw error;
    }
  }

  function closePanel(options) {
    const opts = options || {};
    if (!STATE.panel || STATE.panel.hidden) {
      if (opts.restoreFocus && STATE.field && STATE.field.el && STATE.field.el.isConnected) {
        try {
          STATE.field.el.focus({ preventScroll: true });
        } catch (error) {
          /* ignore */
        }
      }
      return;
    }
    const field = STATE.field;
    const onClose = STATE.onClose;
    STATE.panel.classList.remove('is-open');
    STATE.panel.hidden = true;
    STATE.body.textContent = '';
    STATE.items = [];
    STATE.activeIndex = -1;
    STATE.field = null;
    STATE.entries = [];
    STATE.recommended = [];
    STATE.query = '';
    STATE.mappedId = null;
    STATE.picking = false;
    if (opts.restoreFocus && field && field.el && field.el.isConnected) {
      try {
        field.el.focus({ preventScroll: true });
      } catch (error) {
        /* ignore */
      }
    }
    if (onClose) onClose();
  }

  function isPanelOpen() {
    return !!(STATE.panel && !STATE.panel.hidden);
  }

  function getOpenField() {
    return STATE.field;
  }

  function containsEvent(event) {
    if (!STATE.host) return false;
    const path = event.composedPath ? event.composedPath() : [];
    if (path.indexOf(STATE.host) >= 0) return true;
    return event.target === STATE.host;
  }

  function isFocusInside() {
    if (!STATE.shadow) return false;
    return !!STATE.shadow.activeElement;
  }

  function reposition() {
    if (isPanelOpen()) positionPanel();
    if (STATE.triggerField && STATE.trigger && !STATE.trigger.hidden) positionTrigger();
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      /* fall through */
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'readonly');
      textarea.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return !!ok;
    } catch (error) {
      return false;
    }
  }

  async function copyEntry(entry) {
    const ok = await copyText(entry.value);
    showToast(ok ? '已复制“' + entry.label + '”，可手动粘贴' : '复制失败，请打开资料库复制');
  }

  function showToast(message, options) {
    if (!STATE.toast) return;
    const opts = options || {};
    const messageNode = STATE.toast.querySelector('.rf-toast-message');
    const undoButton = STATE.toast.querySelector('.rf-toast-undo');
    messageNode.textContent = message;
    if (STATE.toastTimer) {
      clearTimeout(STATE.toastTimer);
      STATE.toastTimer = null;
    }
    if (opts.undo) {
      undoButton.hidden = false;
      undoButton.onclick = function (event) {
        event.preventDefault();
        event.stopPropagation();
        opts.undo();
        hideToast();
      };
    } else {
      undoButton.hidden = true;
      undoButton.onclick = null;
    }
    STATE.toast.classList.add('is-visible');
    STATE.toastTimer = setTimeout(hideToast, opts.duration || 4600);
  }

  function hideToast() {
    if (!STATE.toast) return;
    STATE.toast.classList.remove('is-visible');
    if (STATE.toastTimer) {
      clearTimeout(STATE.toastTimer);
      STATE.toastTimer = null;
    }
  }

  function closeModal(options) {
    const opts = options || {};
    if (!STATE.modal) return;
    const cancelCallback = STATE.modalOnCancel;
    STATE.modal.hidden = true;
    STATE.modalBody.textContent = '';
    STATE.modalFoot.textContent = '';
    STATE.modalItems = [];
    STATE.modalSelected = null;
    STATE.modalOnCancel = null;
    if (opts.cancel && cancelCallback) cancelCallback();
  }

  function makeModalButton(config) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rf-modal-btn' + (config.primary ? ' is-primary' : '') + (config.danger ? ' is-danger' : '');
    button.textContent = config.label;
    button.disabled = !!config.disabled;
    button.addEventListener('click', function (event) {
      event.preventDefault();
      if (button.disabled) return;
      if (config.onClick) config.onClick();
    });
    return button;
  }

  function openModal(config) {
    mount();
    const modal = STATE.modal;
    if (!modal) return;
    STATE.modalOnCancel = config.onCancel || null;
    STATE.modalTitle.textContent = config.title || '';
    STATE.modalSubtitle.textContent = config.subtitle || '';
    STATE.modalSubtitle.hidden = !config.subtitle;
    STATE.modalBody.textContent = '';
    STATE.modalFoot.textContent = '';
    if (config.bodyBuilder) config.bodyBuilder(STATE.modalBody);
    for (const buttonConfig of config.buttons || []) {
      STATE.modalFoot.appendChild(makeModalButton(buttonConfig));
    }
    modal.hidden = false;
    setTimeout(function () {
      if (!STATE.modalCard || !STATE.modal || STATE.modal.hidden) return;
      try {
        STATE.modalCard.focus({ preventScroll: true });
      } catch (error) {
        if (STATE.modalCard) STATE.modalCard.focus();
      }
    }, 20);
  }

  function openConfirmList(config) {
    mount();
    const items = (config.items || []).map(function (item) {
      return Object.assign({}, item, { checked: item.checked !== false });
    });
    const selected = new Set(items.filter(function (item) { return item.checked && !item.disabled; }).map(function (item) { return item.id; }));
    let applyButton = null;

    function updateCount() {
      const countNode = STATE.modalBody.querySelector('.rf-selected-count');
      if (countNode) countNode.textContent = '已选 ' + selected.size + ' 项';
      if (applyButton) applyButton.disabled = selected.size === 0;
      const checkAll = STATE.modalBody.querySelector('.rf-check-all');
      if (checkAll) {
        checkAll.checked = selected.size === items.length && items.length > 0;
        checkAll.indeterminate = selected.size > 0 && selected.size < items.length;
      }
    }

    openModal({
      title: config.title,
      subtitle: config.subtitle,
      onCancel: config.onCancel,
      bodyBuilder: function (body) {
        if (!items.length) {
          const empty = document.createElement('div');
          empty.className = 'rf-modal-empty';
          empty.textContent = config.emptyText || '没有可处理的项目。';
          body.appendChild(empty);
          return;
        }
        const toolbar = document.createElement('div');
        toolbar.className = 'rf-modal-toolbar';
        const checkLabel = document.createElement('label');
        checkLabel.className = 'rf-check-label';
        const checkAll = document.createElement('input');
        checkAll.type = 'checkbox';
        checkAll.className = 'rf-check-all';
        checkAll.addEventListener('change', function () {
          selected.clear();
          if (checkAll.checked) {
            for (const item of items) {
              if (!item.disabled) selected.add(item.id);
            }
          }
          for (const checkbox of body.querySelectorAll('.rf-row-check')) {
            checkbox.checked = selected.has(checkbox.getAttribute('data-id'));
          }
          updateCount();
        });
        checkLabel.appendChild(checkAll);
        checkLabel.appendChild(document.createTextNode('全选'));
        toolbar.appendChild(checkLabel);
        const count = document.createElement('span');
        count.className = 'rf-selected-count';
        toolbar.appendChild(count);
        body.appendChild(toolbar);

        let currentGroup = null;
        for (const item of items) {
          if (item.group && item.group !== currentGroup) {
            currentGroup = item.group;
            const group = document.createElement('div');
            group.className = 'rf-modal-group';
            group.textContent = item.group;
            body.appendChild(group);
          }
          const row = document.createElement('label');
          row.className = 'rf-modal-row';
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'rf-row-check';
          checkbox.setAttribute('data-id', item.id);
          checkbox.checked = selected.has(item.id);
          checkbox.disabled = !!item.disabled;
          checkbox.addEventListener('change', function () {
            if (checkbox.checked) selected.add(item.id);
            else selected.delete(item.id);
            updateCount();
          });
          row.appendChild(checkbox);
          const main = document.createElement('div');
          main.className = 'rf-modal-row-main';
          const label = document.createElement('div');
          label.className = 'rf-modal-row-label';
          label.textContent = item.label || '';
          main.appendChild(label);
          if (item.value) {
            const value = document.createElement('div');
            value.className = 'rf-modal-row-value';
            value.textContent = item.value;
            main.appendChild(value);
          }
          if (item.note) {
            const note = document.createElement('div');
            note.className = 'rf-modal-row-note';
            note.textContent = item.note;
            main.appendChild(note);
          }
          row.appendChild(main);
          if (item.badge) {
            const badge = document.createElement('span');
            badge.className = 'rf-modal-badge' + (item.badgeTone === 'warn' ? ' is-warn' : item.badgeTone === 'good' ? ' is-good' : '');
            badge.textContent = item.badge;
            row.appendChild(badge);
          }
          body.appendChild(row);
        }
        updateCount();
      },
      buttons: [
        {
          label: '取消',
          onClick: function () { closeModal({ cancel: true }); }
        },
        {
          label: config.buttonLabel || '确认',
          primary: true,
          onClick: function () {
            const chosen = items.filter(function (item) {
              return selected.has(item.id) && !item.disabled;
            });
            if (!chosen.length) return;
            closeModal();
            if (config.onApply) config.onApply(chosen);
          }
        }
      ]
    });
    applyButton = STATE.modalFoot.lastElementChild;
    updateCount();
  }

  function openFillPreview(config) {
    return openConfirmList({
      title: config.title || '确认整页填充',
      subtitle: config.subtitle || '确认要填入的字段，取消勾选可跳过；填入后可以撤销。',
      items: config.items || [],
      buttonLabel: '填入选中项',
      emptyText: '没有找到足够确定的空白字段。',
      onApply: config.onApply,
      onCancel: config.onCancel
    });
  }

  function openAttachmentPicker(config) {
    return openConfirmList({
      title: config.title || '选择附件的目标上传框',
      subtitle: config.subtitle || '只勾选确实需要放简历的上传框，避免把简历放进头像、证件或作品集字段。',
      items: config.items || [],
      buttonLabel: '填入选中框',
      emptyText: '当前页面没有可用的文件上传框。',
      onApply: config.onApply,
      onCancel: config.onCancel
    });
  }

  function appendResultSection(body, title, entries, limit) {
    if (!entries || !entries.length) return;
    const section = document.createElement('div');
    section.className = 'rf-result-section';
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.appendChild(heading);
    const list = document.createElement('ul');
    list.className = 'rf-result-list';
    const shown = entries.slice(0, limit || 8);
    for (const entry of shown) {
      const li = document.createElement('li');
      li.textContent = entry;
      list.appendChild(li);
    }
    if (entries.length > shown.length) {
      const li = document.createElement('li');
      li.innerHTML = '<span>…还有 ' + (entries.length - shown.length) + ' 个</span>';
      list.appendChild(li);
    }
    section.appendChild(list);
    body.appendChild(section);
  }

  function openFillResult(config) {
    const filled = config.filled || 0;
    const manual = (config.failed || []).length + (config.unmatched || []).length;
    openModal({
      title: config.title || '填充完成，请检查',
      subtitle: config.subtitle || '扩展只负责写入，最终提交仍由你本人确认。',
      onCancel: config.onClose,
      bodyBuilder: function (body) {
        const stats = document.createElement('div');
        stats.className = 'rf-result-stats';
        const filledStat = document.createElement('div');
        filledStat.className = 'rf-result-stat';
        filledStat.innerHTML = '<strong>' + filled + '</strong><span>' + (config.filledLabel || '已填入字段') + '</span>';
        const manualStat = document.createElement('div');
        manualStat.className = 'rf-result-stat';
        manualStat.innerHTML = '<strong>' + manual + '</strong><span>' + (config.manualLabel || '需手动检查') + '</span>';
        stats.appendChild(filledStat);
        stats.appendChild(manualStat);
        if (typeof config.skipped === 'number') {
          const skippedStat = document.createElement('div');
          skippedStat.className = 'rf-result-stat';
          skippedStat.innerHTML = '<strong>' + config.skipped + '</strong><span>跳过未填</span>';
          stats.appendChild(skippedStat);
        }
        body.appendChild(stats);
        appendResultSection(body, '未成功填入', config.failed || []);
        appendResultSection(body, '未匹配到资料的空白字段', config.unmatched || [], 10);
      },
      buttons: [
        ...(filled > 0 && config.onUndo ? [{
          label: '撤销全部',
          danger: true,
          onClick: function () {
            closeModal();
            config.onUndo();
          }
        }] : []),
        {
          label: '关闭',
          primary: true,
          onClick: function () {
            closeModal();
            if (config.onClose) config.onClose();
          }
        }
      ]
    });
  }

  function flash(el) {
    if (!el || !el.style) return;
    const existing = STATE.flashTimers.get(el);
    if (existing) clearTimeout(existing);
    const previous = {
      outline: el.style.outline,
      outlineOffset: el.style.outlineOffset,
      boxShadow: el.style.boxShadow,
      transition: el.style.transition
    };
    el.style.transition = 'outline-color .15s ease, box-shadow .15s ease';
    el.style.outline = '2px solid #6366f1';
    el.style.outlineOffset = '2px';
    el.style.boxShadow = '0 0 0 4px rgba(99, 102, 241, .18)';
    const timer = setTimeout(() => {
      el.style.outline = previous.outline;
      el.style.outlineOffset = previous.outlineOffset;
      el.style.boxShadow = previous.boxShadow;
      el.style.transition = previous.transition;
      STATE.flashTimers.delete(el);
    }, 1100);
    STATE.flashTimers.set(el, timer);
  }

  root.RFUI = {
    mount: mount,
    ensureMode: ensureMode,
    unmount: unmount,
    showTrigger: showTrigger,
    hideTrigger: hideTrigger,
    openPanel: openPanel,
    closePanel: closePanel,
    isPanelOpen: isPanelOpen,
    getOpenField: getOpenField,
    containsEvent: containsEvent,
    isFocusInside: isFocusInside,
    reposition: reposition,
    showToast: showToast,
    hideToast: hideToast,
    openFillPreview: openFillPreview,
    openAttachmentPicker: openAttachmentPicker,
    openFillResult: openFillResult,
    closeModal: closeModal,
    flash: flash,
    copyText: copyText,
    detectTheme: detectTheme
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
