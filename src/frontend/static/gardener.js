import { gardenerError } from "./components/gardener/errorBox.js";


export function fetchElement(param) {
  const element = document.querySelector(param);
  if (!element) {
    console.warn(`Element not found: ${param}`);
  }
  return element;
}

export function appendElement(parent, child) {
  try {
    if (typeof parent === 'string') {
      parent = fetchElement(parent);
    }
    if (!parent) {
      throw new Error('Parent element is null or undefined');
    }
    if (!child) {
      throw new Error('Child element is null or undefined');
    }
    parent.appendChild(child);
  } catch (error) {
    gardenerError(error);
  }
}

export function createElement(type, classname) {
  try {
    if (!type) {
      throw new Error('Element type is required');
    }
    let element = document.createElement(type);
    if (classname)
      element.classList.add(...classname);
    return element;
  } catch (error) {
    gardenerError(error);
    return null;
  }
}

export function insertText(element, text) {
  if (!element) {
    console.warn('insertText: Element is null or undefined');
    return;
  }
  element.textContent = text;
}

export function replaceElement(original, New) {
  try {
    if (typeof original === 'string') {
      original = fetchElement(original);
    }
    if (!original) {
      throw new Error('Original element is null or undefined');
    }
    if (!New) {
      throw new Error('New element is null or undefined');
    }
    original.replaceWith(New);
  } catch (error) {
    gardenerError(error);
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const SVG_TAGS = new Set([
  'svg', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline',
  'ellipse', 'g', 'defs', 'clipPath', 'use', 'linearGradient',
  'radialGradient', 'stop', 'mask', 'pattern', 'symbol', 'marker',
  'tspan', 'foreignObject',
]);

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
};

const SLOT_PREFIX = '\u0000__G_SLOT_';
const SLOT_SUFFIX = '__\u0000';
const SLOT_REGEX = /\u0000__G_SLOT_(\d+)__\u0000/g;

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return String.fromCodePoint(parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) {
      return String.fromCodePoint(parseInt(entity.slice(1), 10));
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
      ? NAMED_ENTITIES[entity]
      : match;
  });
}

function splitParts(segment) {
  const parts = [];
  let lastIndex = 0;
  SLOT_REGEX.lastIndex = 0;
  let match;
  while ((match = SLOT_REGEX.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      parts.push(segment.slice(lastIndex, match.index));
    }
    parts.push({ slot: Number(match[1]) });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < segment.length) {
    parts.push(segment.slice(lastIndex));
  }
  return parts;
}

function appendDynamicChild(parent, value) {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      appendDynamicChild(parent, item);
    }
    return;
  }
  if (value instanceof Node) {
    parent.appendChild(value);
    return;
  }
  parent.appendChild(document.createTextNode(String(value)));
}

function resolveAttrValue(parts, values) {
  if (parts.length === 0) {
    return { isDynamic: false, value: '' };
  }
  if (parts.length === 1 && typeof parts[0] === 'object') {
    return { isDynamic: true, value: values[parts[0].slot] };
  }
  const str = parts
    .map((part) => (typeof part === 'string'
      ? decodeEntities(part)
      : String(values[part.slot] ?? '')))
    .join('');
  return { isDynamic: false, value: str };
}

function applyAttribute(element, key, resolved, isSVG) {
  const { isDynamic, value } = resolved;

  if (key.startsWith('on:') || key.startsWith('@')) {
    const eventName = key.startsWith('on:') ? key.slice(3) : key.slice(1);
    if (value === null || value === undefined || value === false) return;
    if (typeof value !== 'function') {
      throw new Error(`Event handler for '${eventName}' must be a function`);
    }
    element.addEventListener(eventName, value);
    return;
  }

  if (key.length > 2 && key.slice(0, 2).toLowerCase() === 'on') {
    if (isDynamic) {
      if (value === null || value === undefined || value === false) return;
      if (typeof value === 'function') {
        element.addEventListener(key.slice(2).toLowerCase(), value);
        return;
      }
    }
  }

  if (value === null || value === undefined || value === false) {
    return;
  }

  if (key === 'class' || key === 'className') {
    const classStr = Array.isArray(value)
      ? value.flat().filter(Boolean).join(' ')
      : String(value);
    if (classStr) {
      element.setAttribute('class', classStr);
    }
    return;
  }

  if (key === 'style' && typeof value === 'object' && !isSVG) {
    Object.assign(/** @type {HTMLElement} */ (element).style, value);
    return;
  }

  if (value === true) {
    element.setAttribute(key, '');
    if (!isSVG && key in element && typeof element[key] === 'boolean') {
      element[key] = true;
    }
    return;
  }

  const strValue = String(value);
  if (!isSVG && key === 'value' && ('value' in element)) {
    element.setAttribute('value', strValue);
    /** @type {HTMLInputElement} */ (element).value = strValue;
    return;
  }

  element.setAttribute(key, strValue);
}

function parseXMLToDOM(source, values) {
  const root = document.createDocumentFragment();
  /** @type {Array<{ node: Element | DocumentFragment, tagName: string, isSVG: boolean, deferredValue?: string }>} */
  const stack = [{ node: root, tagName: '', isSVG: false }];
  let pos = 0;
  let lastVoidClosed = '';

  const current = () => stack[stack.length - 1];

  const appendTextWithSlots = (rawSegment) => {
    const parts = splitParts(rawSegment);
    const parent = current().node;
    for (const part of parts) {
      if (typeof part === 'string') {
        const decoded = decodeEntities(part);
        if (/^\s*$/.test(decoded) && /[\r\n]/.test(decoded)) {
          continue;
        }
        const trimmed = decoded.replace(/^\s*[\r\n]+\s*|\s*[\r\n]+\s*$/g, '');
        if (trimmed.length > 0) {
          parent.appendChild(document.createTextNode(trimmed));
        }
      } else {
        appendDynamicChild(parent, values[part.slot]);
      }
    }
  };

  while (pos < source.length) {
    const ltIndex = source.indexOf('<', pos);
    if (ltIndex === -1) {
      appendTextWithSlots(source.slice(pos));
      break;
    }

    if (ltIndex > pos) {
      appendTextWithSlots(source.slice(pos, ltIndex));
      pos = ltIndex;
    }

    // Comment <!-- ... -->
    if (source.startsWith('<!--', pos)) {
      const endComment = source.indexOf('-->', pos + 4);
      if (endComment === -1) {
        throw new Error('Unclosed XML/HTML comment');
      }
      pos = endComment + 3;
      continue;
    }

    // Processing instruction <?...?>
    if (source.startsWith('<?', pos)) {
      const endPI = source.indexOf('?>', pos + 2);
      if (endPI === -1) {
        throw new Error('Unclosed XML processing instruction');
      }
      pos = endPI + 2;
      continue;
    }

    // DOCTYPE / CDATA <!...>
    if (source.startsWith('<![CDATA[', pos)) {
      const endCdata = source.indexOf(']]>', pos + 9);
      if (endCdata === -1) {
        throw new Error('Unclosed CDATA section');
      }
      current().node.appendChild(document.createTextNode(source.slice(pos + 9, endCdata)));
      pos = endCdata + 3;
      continue;
    }

    if (source.startsWith('<!', pos)) {
      const endDecl = source.indexOf('>', pos + 2);
      if (endDecl === -1) {
        throw new Error('Unclosed XML declaration');
      }
      pos = endDecl + 1;
      continue;
    }

    // Closing tag </tagName>
    if (source.startsWith('</', pos)) {
      const closeMatch = /^<\/([a-zA-Z][a-zA-Z0-9:._-]*)\s*>/.exec(source.slice(pos));
      if (!closeMatch) {
        throw new Error(`Invalid closing tag near: ${source.slice(pos, pos + 30)}`);
      }
      const closeName = closeMatch[1];
      pos += closeMatch[0].length;

      const top = current();
      if (stack.length > 1 && top.tagName.toLowerCase() === closeName.toLowerCase()) {
        const popped = stack.pop();
        if (popped && popped.deferredValue !== undefined && 'value' in popped.node) {
          /** @type {HTMLSelectElement} */ (popped.node).value = popped.deferredValue;
        }
        lastVoidClosed = '';
      } else if (lastVoidClosed && lastVoidClosed.toLowerCase() === closeName.toLowerCase()) {
        lastVoidClosed = '';
      } else {
        const expected = stack.length > 1 ? `</${top.tagName}>` : 'end of template';
        throw new Error(`Mismatched closing tag </${closeName}>, expected ${expected}`);
      }
      continue;
    }

    // Opening tag <tagName ...>
    const openMatch = /^<([a-zA-Z][a-zA-Z0-9:._-]*)/.exec(source.slice(pos));
    if (!openMatch) {
      // Literal '<' in text (e.g. "a < b")
      appendTextWithSlots('<');
      pos += 1;
      continue;
    }

    const tagName = openMatch[1];
    const lowerTag = tagName.toLowerCase();
    pos += openMatch[0].length;
    lastVoidClosed = '';

    const parentCtx = current();
    const isSVG = tagName === 'svg'
      || (parentCtx.isSVG && parentCtx.tagName.toLowerCase() !== 'foreignobject')
      || SVG_TAGS.has(tagName);

    const element = isSVG
      ? document.createElementNS(SVG_NS, tagName)
      : document.createElement(lowerTag);

    let selfClosing = false;
    let deferredValue;

    // Parse attributes
    while (pos < source.length) {
      while (pos < source.length && /\s/.test(source[pos])) {
        pos++;
      }

      if (source.startsWith('/>', pos)) {
        selfClosing = true;
        pos += 2;
        break;
      }

      if (source[pos] === '>') {
        pos += 1;
        break;
      }

      const attrNameMatch = /^([a-zA-Z_@:][a-zA-Z0-9:_.-]*)/.exec(source.slice(pos));
      if (!attrNameMatch) {
        throw new Error(`Invalid attribute near: ${source.slice(pos, pos + 30)}`);
      }
      const attrName = attrNameMatch[1];
      pos += attrName.length;

      while (pos < source.length && /\s/.test(source[pos])) {
        pos++;
      }

      if (source[pos] !== '=') {
        applyAttribute(element, attrName, { isDynamic: false, value: true }, isSVG);
        continue;
      }

      pos++; // skip '='
      while (pos < source.length && /\s/.test(source[pos])) {
        pos++;
      }

      let rawAttrVal = '';
      const quote = source[pos];
      if (quote === '"' || quote === "'") {
        pos++;
        const endQuote = source.indexOf(quote, pos);
        if (endQuote === -1) {
          throw new Error(`Unclosed attribute quote for '${attrName}'`);
        }
        rawAttrVal = source.slice(pos, endQuote);
        pos = endQuote + 1;
      } else {
        const start = pos;
        while (
          pos < source.length
          && !/\s/.test(source[pos])
          && source[pos] !== '>'
          && !(source[pos] === '/' && source[pos + 1] === '>')
        ) {
          pos++;
        }
        rawAttrVal = source.slice(start, pos);
      }

      const resolved = resolveAttrValue(splitParts(rawAttrVal), values);
      if (!isSVG && lowerTag === 'select' && attrName === 'value' && resolved.value !== null && resolved.value !== undefined && resolved.value !== false) {
        deferredValue = String(resolved.value);
      } else {
        applyAttribute(element, attrName, resolved, isSVG);
      }
    }

    parentCtx.node.appendChild(element);

    const isVoid = !selfClosing && !isSVG && VOID_TAGS.has(lowerTag);
    if (isVoid) {
      lastVoidClosed = tagName;
    } else if (!selfClosing) {
      stack.push({ node: element, tagName, isSVG, deferredValue });
    }
  }

  if (stack.length > 1) {
    throw new Error(`Unclosed tag <${current().tagName}>`);
  }

  if (root.childNodes.length === 0) {
    throw new Error('XML template produced no DOM nodes');
  }

  if (root.childNodes.length === 1) {
    return root.firstChild;
  }

  return root;
}

/**
 * Builds an HTML/SVG DOM node (or DocumentFragment for multiple roots) from XML/HTML-like
 * template literals or strings. Existing DOM nodes are returned directly.
 *
 * @param {TemplateStringsArray | string | Node} template
 * @param {...any} values
 * @returns {any}
 */
export function gardener(template, ...values) {
  try {
    if (!template) {
      throw new Error('DOM XML template is null or undefined');
    }

    if (typeof template === 'object' && 'nodeType' in template && (template.nodeType === 1 || template.nodeType === 11)) {
      return template;
    }

    if (Array.isArray(template) && 'raw' in template) {
      let combined = '';
      for (let i = 0; i < template.length; i++) {
        combined += template[i];
        if (i < values.length) {
          combined += `${SLOT_PREFIX}${i}${SLOT_SUFFIX}`;
        }
      }
      return parseXMLToDOM(combined, values);
    }

    if (typeof template === 'string') {
      return parseXMLToDOM(template, []);
    }

    throw new Error('gardener() requires an XML/HTML template string, tagged template literal, or DOM element');
  } catch (error) {
    gardenerError(error);
    return null;
  }
}

