(function initAntigravityZh(config) {
  if (window.__AGY_ZH_INSTALLED__) {
    return;
  }
  window.__AGY_ZH_INSTALLED__ = true;

  const exactMap = new Map(Object.entries((config && config.dict && config.dict.exact) || {}));
  const regexRules = ((config && config.dict && config.dict.regex) || [])
    .map((rule) => {
      try {
        return { re: new RegExp(rule.pattern), replace: rule.replace };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const collectMissing = Boolean(config && config.collectMissing);
  const debug = Boolean(config && config.debug);
  const CJK_RE = /[\u4e00-\u9fff]/;
  const ASCII_WORD_RE = /[A-Za-z]{2,}/;
  const PATH_OR_URL_RE = /^(https?:\/\/|file:\/\/|\/|[A-Za-z]:\\|\.{1,2}\/)/;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'SVG', 'CANVAS']);
  const SKIP_SELECTOR = [
    'code',
    'pre',
    'textarea',
    '[contenteditable="true"]',
    '.monaco-editor',
    '.xterm',
    '.cm-editor',
    '.ProseMirror',
    '[data-agy-zh-skip="true"]'
  ].join(',');

  const reportedMissing = new Set();
  const missingQueue = [];
  let missingTimer = null;

  function log(...args) {
    if (debug) {
      console.log('[antigravity-zh]', ...args);
    }
  }

  function flushMissing() {
    missingTimer = null;
    if (missingQueue.length === 0) return;
    const batch = missingQueue.splice(0, 100);
    console.debug('__AGY_ZH_MISSING__' + JSON.stringify(batch));
  }

  function recordMissing(text) {
    if (!collectMissing) return;
    if (text.length < 2 || text.length > 260) return;
    if (CJK_RE.test(text) || !ASCII_WORD_RE.test(text)) return;
    if (PATH_OR_URL_RE.test(text)) return;
    if (/[{}\[\]<>;=\\|`~@]/.test(text)) return;
    if (/^[a-z0-9_-]+$/.test(text) && (text.includes('-') || text.includes('_'))) return;
    if (/\.(json|js|ts|md|asar|app|py|go|rs)$/i.test(text)) return;
    if (reportedMissing.has(text)) return;
    reportedMissing.add(text);
    missingQueue.push(text);
    if (!missingTimer) {
      missingTimer = setTimeout(flushMissing, 1500);
    }
  }

  function translateString(core) {
    if (!core || core.length > 2000 || CJK_RE.test(core)) {
      return null;
    }
    const exact = exactMap.get(core);
    if (exact !== undefined) {
      return exact;
    }
    for (const rule of regexRules) {
      if (rule.re.test(core)) {
        return core.replace(rule.re, rule.replace);
      }
    }
    return null;
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (typeof el.closest === 'function' && el.closest(SKIP_SELECTOR)) return true;
    return false;
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const parent = node.parentElement;
    if (parent && shouldSkipElement(parent)) return;

    const raw = node.nodeValue;
    if (!raw || !raw.trim()) return;

    const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!match) return;
    const [, lead, core, trail] = match;

    const translated = translateString(core);
    if (translated !== null && translated !== core) {
      node.nodeValue = lead + translated + trail;
    } else if (parent && !parent.closest('.prose, .markdown-body, [data-message-author]')) {
      recordMissing(core);
    }
  }

  const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'];

  function processAttributes(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
    if (SKIP_TAGS.has(el.tagName) && el.tagName !== 'TEXTAREA') return;
    if (typeof el.closest === 'function' && el.closest('.monaco-editor, .xterm, .cm-editor')) return;

    for (const attr of TRANSLATABLE_ATTRS) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      const trimmed = val.trim();
      const translated = translateString(trimmed);
      if (translated !== null && translated !== trimmed) {
        el.setAttribute(attr, translated);
      } else {
        recordMissing(trimmed);
      }
    }
  }

  function walkAndTranslate(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE && shouldSkipElement(root)) {
      if (root.tagName === 'TEXTAREA') processAttributes(root);
      return;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      processAttributes(root);
    }

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (shouldSkipElement(node)) {
              if (node.tagName === 'TEXTAREA') processAttributes(node);
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.ELEMENT_NODE) {
        processAttributes(current);
      } else if (current.nodeType === Node.TEXT_NODE) {
        processTextNode(current);
      }
      current = walker.nextNode();
    }
  }

  const pendingRoots = new Set();
  let scheduled = false;

  function scheduleFlush() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      for (const root of roots) {
        if (root.isConnected || root === document.body) {
          walkAndTranslate(root);
        }
      }
    });
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'characterData') {
        pendingRoots.add(m.target);
      } else if (m.type === 'attributes') {
        pendingRoots.add(m.target);
      } else if (m.type === 'childList') {
        for (const added of m.addedNodes) {
          pendingRoots.add(added);
        }
      }
    }
    if (pendingRoots.size > 0) {
      scheduleFlush();
    }
  });

  function start() {
    const target = document.body || document.documentElement;
    if (!target) return;
    walkAndTranslate(target);
    observer.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS
    });
    log('DOM translator active, exact rules:', exactMap.size, 'regex rules:', regexRules.length);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})
