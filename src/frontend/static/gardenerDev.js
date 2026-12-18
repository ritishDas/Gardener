import { mode } from './gardenerConfig.js'
import { appendElement, fetchElement } from './gardener.js';
import { gardenerError } from './components/gardener/errorBox.js';

const body = fetchElement('body');

if (mode === 'dev') {
  import('./components/gardener/pageOverlayBtn.js').then(({ addPagebtn }) => {
    appendElement(body, addPagebtn);
  });
  import('./components/gardener/hotReloadbtn.js').then(({ startHotReload }) => {
    startHotReload();
  });
}

export function parserWindow(text) {
  if (mode !== 'dev') return;

  import('./components/gardener/parserWindow.js').then(({ parserWindow: parserWindowComponent }) => {
    const result = parserWindowComponent(text);
    appendElement(body, result);
  });
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required', 'hidden',
  'multiple', 'selected', 'autofocus', 'autoplay', 'controls',
  'loop', 'muted', 'novalidate', 'open', 'reversed',
]);

function escapeXmlText(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value) {
  return escapeXmlText(value).replace(/"/g, '&quot;');
}

function serializeAttributes(element) {
  const parts = [];
  if (element.classList && element.classList.length) {
    parts.push(`class="${escapeXmlAttr(Array.from(element.classList).join(' '))}"`);
  }
  for (const attr of element.attributes) {
    if (attr.name === 'class') continue;
    if (attr.value === '' && BOOLEAN_ATTRS.has(attr.name.toLowerCase())) {
      parts.push(attr.name);
    } else {
      parts.push(`${attr.name}="${escapeXmlAttr(attr.value)}"`);
    }
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function serializeElementToXML(element, depth = 0) {
  const indent = '  '.repeat(depth);
  const isSVG = element.namespaceURI === 'http://www.w3.org/2000/svg';
  const tag = isSVG ? element.tagName : element.tagName.toLowerCase();
  const attrs = serializeAttributes(element);

  const meaningfulChildren = [];
  for (const child of element.childNodes) {
    if (child.nodeType === Node.COMMENT_NODE) continue;
    if (child.nodeType === Node.TEXT_NODE) {
      const trimmed = child.textContent.trim();
      if (trimmed) meaningfulChildren.push({ type: 'text', text: trimmed });
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      meaningfulChildren.push({ type: 'element', el: child });
    }
  }

  if (meaningfulChildren.length === 0) {
    if (VOID_TAGS.has(tag.toLowerCase()) || isSVG) {
      return `${indent}<${tag}${attrs} />`;
    }
    return `${indent}<${tag}${attrs}></${tag}>`;
  }

  if (meaningfulChildren.length === 1 && meaningfulChildren[0].type === 'text') {
    const text = escapeXmlText(meaningfulChildren[0].text);
    if (!text.includes('\n')) {
      return `${indent}<${tag}${attrs}>${text}</${tag}>`;
    }
  }

  const innerIndent = '  '.repeat(depth + 1);
  const childLines = meaningfulChildren.map((child) => {
    if (child.type === 'text') {
      return `${innerIndent}${escapeXmlText(child.text)}`;
    }
    return serializeElementToXML(child.el, depth + 1);
  });

  return `${indent}<${tag}${attrs}>\n${childLines.join('\n')}\n${indent}</${tag}>`;
}

export function parser(element, isParent = true) {
  try {
    if (mode !== 'dev') return;

    if (typeof element === 'string') {
      element = fetchElement(element);
    }

    if (!element) {
      throw new Error('Target element not found');
    }

    const xml = serializeElementToXML(element, 0);

    if (isParent) {
      parserWindow(xml);
    }

    return xml;
    // Let browser migrate live HTML/DOM to Gardener XML for copy-paste
  }
  catch (err) {
    gardenerError(`parserError: ${err}`);
  }
}

export function addEl(parent, event, fun) {
  try {
    if (typeof parent === 'string') {
      parent = fetchElement(parent);
    }
    parent.addEventListener(event, fun)

  }
  catch (err) {
    gardenerError(`addElError: ${err}`);
  }
}


export class State {
  constructor(value) {
    this.value = value;
    this.cb = [];
  }
  registerCb(cb) {
    cb(this.value);
    this.cb.push(cb);
  }
  unregisterCb(cb) {
    this.cb = this.cb.filter(c => c !== cb);
  }
  setTo(val) {
    this.value = val;
    this.cb.forEach(cb => { cb(val) });
  }
}


export function log(target) {
  console.log(target)
}

