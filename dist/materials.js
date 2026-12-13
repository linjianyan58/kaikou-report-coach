(() => {
  'use strict';

  const MAX_PPTX_BYTES = 30 * 1024 * 1024;
  const MAX_TEXT = 256 * 1024;
  const MAX_XML_BYTES = 2 * 1024 * 1024;
  const MAX_TOTAL_XML_BYTES = 12 * 1024 * 1024;
  const MAX_PAGES = 80;
  const MAX_ZIP_ENTRIES = 6000;
  const MAX_LINES = 2400;
  const MAX_OUTPUT_CHARS = 140000;
  const presentationNamespaces = new Set([
    'http://schemas.openxmlformats.org/presentationml/2006/main',
    'http://purl.oclc.org/ooxml/presentationml/main',
  ]);
  const drawingNamespaces = new Set([
    'http://schemas.openxmlformats.org/drawingml/2006/main',
    'http://purl.oclc.org/ooxml/drawingml/main',
  ]);
  const relationshipNamespaces = [
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'http://purl.oclc.org/ooxml/officeDocument/relationships',
  ];
  const zipDecoder = new TextDecoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return value >>> 0;
  });

  function invalidPptx() {
    return new Error('PPTX 文件损坏或缺少幻灯片内容。请用 PowerPoint 重新另存为 .pptx 后再试。');
  }

  function encryptedPptx() {
    return new Error('无法读取加密或旧版封装的 PowerPoint 文件。请另存为无密码的 .pptx 后再试。');
  }

  function checkPages(count) {
    if (count > MAX_PAGES) {
      throw new Error(`资料超过 ${MAX_PAGES} 页。请拆分后分别导入。`);
    }
  }

  function checkOutput(pages) {
    checkPages(pages.length);
    let lineCount = 0;
    let charCount = 0;
    for (const page of pages) {
      lineCount += page.lines.length;
      charCount += page.title.length;
      for (const line of page.lines) charCount += line.length;
    }
    if (lineCount > MAX_LINES || charCount > MAX_OUTPUT_CHARS) {
      throw new Error('资料的正文太长。请分成几份后再导入。');
    }
  }

  function compact(value) {
    return value.replace(/\s+/gu, ' ').trim();
  }

  function parseOutline(text, fallbackTitle = '') {
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('没有可导入的文字。请粘贴提纲或选择含文字的文件。');
    }
    if (text.length > MAX_TEXT) {
      throw new Error('提纲太长。请分成几份后再导入，每份最多 26 万字符。');
    }

    const headings = [...text.matchAll(/^[ \t]*(#{1,6})[ \t]+\S/gm)];
    const firstHeadingIsTitle = /^\s*#[ \t]+[^\r\n]+/u.test(text);
    const pageHeadingDepth = headings.reduce((depth, heading, index) => {
      if (firstHeadingIsTitle && index === 0) return depth;
      return Math.min(depth, heading[1].length);
    }, 7);
    const pages = [];
    let documentTitle = '';
    let page = { title: '', lines: [] };
    let initialTitleOnly = false;

    function startPage(title) {
      if (page.lines.length || (page.title && !initialTitleOnly)) {
        pages.push(page);
        checkPages(pages.length);
      }
      page = { title, lines: [] };
      initialTitleOnly = false;
    }

    for (const rawLine of text.split(/\r\n|\n|\r/u)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      const heading = /^(#{1,6})[ \t]+(.+)$/u.exec(trimmed);
      const headingText = heading?.[2].replace(/[ \t]+#+$/u, '').trim();
      const numberedPage = /^(?:第\s*[0-9一二三四五六七八九十百]+\s*[页张]|slide\s*\d+)(?:\s*[:：.、-]\s*|\s+|$)(.*)$/iu.exec(trimmed);
      if (firstHeadingIsTitle && !documentTitle && heading?.[1] === '#') {
        documentTitle = headingText;
        page.title = documentTitle;
        initialTitleOnly = true;
      } else if (/^(?:-{3,}|\*{3,}|_{3,})$/u.test(trimmed)) {
        startPage('');
      } else if (numberedPage) {
        startPage(numberedPage[1].trim() || trimmed);
      } else if (heading && (heading[1].length <= pageHeadingDepth || (!page.title && !page.lines.length))) {
        startPage(headingText);
      } else if (heading) {
        page.lines.push(headingText);
      } else if (!page.title && !page.lines.length && trimmed.length <= 60 && !/^(?:[-*+•]\s|\d+[.、)]\s*)/u.test(trimmed)) {
        page.title = trimmed;
      } else {
        page.lines.push(rawLine.trimEnd());
      }
    }

    if (page.title || page.lines.length) pages.push(page);
    if (!pages.length && documentTitle) pages.push({ title: documentTitle, lines: [] });
    if (!pages.length) throw new Error('提纲里没有可用于练习的文字。');
    for (const [index, outlinePage] of pages.entries()) {
      if (!outlinePage.title) outlinePage.title = `第 ${index + 1} 页`;
    }
    checkOutput(pages);
    return { title: documentTitle || fallbackTitle || pages[0].title, pages };
  }

  function parseZip(buffer) {
    const bytes = new Uint8Array(buffer);
    const data = new DataView(buffer);
    const word = (offset) => data.getUint16(offset, true);
    const number = (offset) => data.getUint32(offset, true);
    if (data.byteLength >= 8 && number(0) === 0xe011cfd0 && number(4) === 0xe11ab1a1) {
      throw encryptedPptx();
    }
    let end = data.byteLength - 22;
    const earliestEnd = Math.max(0, end - 0xffff);
    while (end >= earliestEnd && (number(end) !== 0x06054b50 || end + 22 + word(end + 20) !== data.byteLength)) end -= 1;
    if (end < earliestEnd || word(end + 4) || word(end + 6)) throw invalidPptx();

    const count = word(end + 10);
    const directorySize = number(end + 12);
    const directoryStart = number(end + 16);
    const directoryEnd = directoryStart + directorySize;
    if (!count || word(end + 8) !== count || directoryEnd > end) throw invalidPptx();
    if (count > MAX_ZIP_ENTRIES) throw new Error('PPTX 内的文件条目太多。请拆分或另存后再导入。');

    const entries = new Map();
    let offset = directoryStart;
    for (let index = 0; index < count; index += 1) {
      if (offset + 46 > directoryEnd || number(offset) !== 0x02014b50) throw invalidPptx();
      const flags = word(offset + 8);
      const method = word(offset + 10);
      const crc = number(offset + 16);
      const compressedSize = number(offset + 20);
      const size = number(offset + 24);
      const nameSize = word(offset + 28);
      const nameStart = offset + 46;
      const nameEnd = nameStart + nameSize;
      const next = nameEnd + word(offset + 30) + word(offset + 32);
      const local = number(offset + 42);
      if (flags & 0x2041) throw encryptedPptx();
      if (!nameSize || nameSize > 2048 || next > directoryEnd || local + 30 > directoryStart) throw invalidPptx();
      const name = zipDecoder.decode(bytes.subarray(nameStart, nameEnd));
      if (entries.has(name)) throw invalidPptx();
      entries.set(name, { method, crc, compressedSize, size, local });
      offset = next;
    }

    let totalXmlBytes = 0;
    async function readXml(path, optional = false) {
      const entry = entries.get(path);
      if (!entry && optional) return null;
      if (!entry) throw invalidPptx();
      if (entry.size > MAX_XML_BYTES || totalXmlBytes + entry.size > MAX_TOTAL_XML_BYTES) {
        throw new Error('PPTX 的文字内容太多。请拆成几份后再导入。');
      }
      if (number(entry.local) !== 0x04034b50 || word(entry.local + 8) !== entry.method) throw invalidPptx();
      if (word(entry.local + 6) & 0x2041) throw encryptedPptx();
      const start = entry.local + 30 + word(entry.local + 26) + word(entry.local + 28);
      if (start + entry.compressedSize > directoryStart) throw invalidPptx();
      const content = bytes.subarray(start, start + entry.compressedSize);
      let expanded;
      if (entry.method === 0 && entry.compressedSize === entry.size) {
        expanded = content;
      } else if (entry.method === 8) {
        expanded = await expandDeflate(content, entry.size);
      } else {
        throw new Error('这个 PPTX 使用了当前工具无法读取的压缩方式。请重新另存为 .pptx，或粘贴提纲。');
      }
      let checksum = 0xffffffff;
      for (const byte of expanded) checksum = (checksum >>> 8) ^ crcTable[(checksum ^ byte) & 0xff];
      if (((checksum ^ 0xffffffff) >>> 0) !== entry.crc) throw invalidPptx();
      totalXmlBytes += expanded.byteLength;
      return parseXml(expanded);
    }

    return readXml;
  }

  async function expandDeflate(content, expectedSize) {
    let decoder;
    try {
      decoder = new DecompressionStream('deflate-raw');
    } catch {
      throw new Error('当前浏览器无法解压这个 PPTX。请用新版 Chrome 或 Edge 打开，或粘贴提纲。');
    }
    const output = new Uint8Array(expectedSize);
    const reader = new Blob([content]).stream().pipeThrough(decoder).getReader();
    let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (length + value.byteLength > expectedSize) {
          await reader.cancel();
          throw invalidPptx();
        }
        output.set(value, length);
        length += value.byteLength;
      }
    } catch {
      throw invalidPptx();
    } finally {
      reader.releaseLock();
    }
    if (length !== expectedSize) throw invalidPptx();
    return output;
  }

  function decodeText(bytes) {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  }

  function parseXml(bytes) {
    let text;
    try {
      text = decodeText(bytes);
    } catch {
      throw invalidPptx();
    }
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/iu.test(text)) throw invalidPptx();
    const document = new DOMParser().parseFromString(text, 'application/xml');
    if (!document.documentElement || document.getElementsByTagName('parsererror').length) throw invalidPptx();
    return document.documentElement;
  }

  function resolvePart(source, target) {
    const segments = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
    for (const segment of target.replace(/^\//u, '').split('/')) {
      let part;
      try {
        part = decodeURIComponent(segment);
      } catch {
        throw invalidPptx();
      }
      if (!part || /[\\/:?#\u0000-\u001f]/u.test(part)) throw invalidPptx();
      if (part === '..') {
        if (!segments.length) throw invalidPptx();
        segments.pop();
      } else if (part !== '.') {
        segments.push(part);
      }
    }
    return segments.join('/');
  }

  function relationships(xml, type) {
    if (!xml) return [];
    if (xml.localName !== 'Relationships') throw invalidPptx();
    return Array.from(xml.children).filter((entry) => entry.localName === 'Relationship'
      && relationshipNamespaces.some((base) => entry.getAttribute('Type') === `${base}/${type}`)
      && entry.getAttribute('TargetMode') !== 'External');
  }

  function child(node, name, namespaces) {
    return Array.from(node?.children || []).find((entry) => entry.localName === name && namespaces.has(entry.namespaceURI));
  }

  function paragraphs(node) {
    const lines = [];
    for (const paragraph of node.getElementsByTagNameNS('*', 'p')) {
      if (!drawingNamespaces.has(paragraph.namespaceURI)) continue;
      let text = '';
      for (const run of paragraph.children) {
        if (!drawingNamespaces.has(run.namespaceURI)) continue;
        if (run.localName === 'br') text += '\n';
        if (run.localName === 'r' || run.localName === 'fld') {
          text += child(run, 't', drawingNamespaces)?.textContent || '';
        }
      }
      const properties = child(paragraph, 'pPr', drawingNamespaces);
      const level = Number(properties?.getAttribute('lvl')) || 0;
      const indent = '  '.repeat(Math.min(8, Math.max(0, level)));
      const bullet = child(properties, 'buChar', drawingNamespaces)?.getAttribute('char')
        || (child(properties, 'buAutoNum', drawingNamespaces) ? '•' : '');
      const fragments = text.split('\n').map(compact).filter(Boolean);
      for (const [index, fragment] of fragments.entries()) {
        lines.push(`${indent}${bullet && index === 0 ? `${bullet} ` : ''}${fragment}`);
      }
    }
    return lines;
  }

  function writtenTextSize(shape) {
    let size = 0;
    for (const properties of shape.getElementsByTagNameNS('*', 'rPr')) {
      if (drawingNamespaces.has(properties.namespaceURI)) {
        size = Math.max(size, Number(properties.getAttribute('sz')) || 0);
      }
    }
    return size;
  }

  function readSlide(xml, index) {
    if (xml.localName !== 'sld' || !presentationNamespaces.has(xml.namespaceURI)) throw invalidPptx();
    const content = child(xml, 'cSld', presentationNamespaces);
    const tree = child(content, 'spTree', presentationNamespaces);
    const lines = [];
    let title = '';
    let possibleTitle = null;
    let textBoxes = 0;
    const shapes = tree ? Array.from(tree.children).reverse() : [];
    while (shapes.length) {
      const shape = shapes.pop();
      if (!presentationNamespaces.has(shape.namespaceURI)) continue;
      if (shape.localName === 'grpSp') {
        for (let item = shape.children.length - 1; item >= 0; item -= 1) shapes.push(shape.children[item]);
      }
      if (shape.localName !== 'sp' && shape.localName !== 'graphicFrame') continue;
      const shapeLines = paragraphs(shape);
      if (!shapeLines.length) continue;
      const properties = child(shape, 'nvSpPr', presentationNamespaces);
      const nonVisual = child(properties, 'nvPr', presentationNamespaces);
      const placeholder = child(nonVisual, 'ph', presentationNamespaces);
      const placeholderType = placeholder?.getAttribute('type');
      if (!title && (placeholderType === 'title' || placeholderType === 'ctrTitle')) {
        title = compact(shapeLines.join(' '));
      } else {
        if (!placeholder && shape.localName === 'sp' && textBoxes < 3) {
          textBoxes += 1;
          const line = shapeLines[0];
          if (line.length <= 60 && !/^[\s•·▪◦]/u.test(line) && /\p{L}/u.test(line)) {
            const size = writtenTextSize(shape);
            if (!possibleTitle || size > possibleTitle.size) possibleTitle = { index: lines.length, size };
          }
        }
        for (const line of shapeLines) lines.push(line);
        if (lines.length > MAX_LINES) throw new Error('资料的正文太长。请分成几份后再导入。');
      }
    }
    if (!title && possibleTitle) [title] = lines.splice(possibleTitle.index, 1);
    return { title: title || `第 ${index + 1} 页`, lines, hasText: Boolean(title || lines.length) };
  }

  async function readPptx(buffer, title) {
    const readXml = parseZip(buffer);
    const packageRelationships = relationships(await readXml('_rels/.rels', true), 'officeDocument');
    const path = packageRelationships.length
      ? resolvePart('', packageRelationships[0].getAttribute('Target') || '') : 'ppt/presentation.xml';
    const xml = await readXml(path);
    if (xml.localName !== 'presentation' || !presentationNamespaces.has(xml.namespaceURI)) throw invalidPptx();
    const list = child(xml, 'sldIdLst', presentationNamespaces);
    const slideIds = Array.from(list?.children || []).filter((entry) => entry.localName === 'sldId' && presentationNamespaces.has(entry.namespaceURI));
    checkPages(slideIds.length);
    if (!slideIds.length) throw new Error('这个 PPTX 没有可导入的幻灯片。');
    const segments = path.split('/');
    const name = segments.pop();
    const relationshipPath = [...segments, '_rels', `${name}.rels`].join('/');
    const slideLinks = relationships(await readXml(relationshipPath), 'slide');
    const slides = new Map(slideLinks.map((entry) => [entry.getAttribute('Id'), entry.getAttribute('Target')]));
    const pages = [];
    let hasText = false;
    for (const [index, entry] of slideIds.entries()) {
      const id = relationshipNamespaces.map((namespace) => entry.getAttributeNS(namespace, 'id')).find(Boolean);
      const target = slides.get(id);
      if (!target) throw invalidPptx();
      const parsed = readSlide(await readXml(resolvePart(path, target)), index);
      hasText ||= parsed.hasText;
      pages.push({ title: parsed.title, lines: parsed.lines });
    }
    if (!hasText) throw new Error('这个 PPTX 没有可提取的文字。请粘贴提纲，或选择含文字的文件。');
    checkOutput(pages);
    return { title, pages };
  }

  async function readFile(file) {
    if (!file || typeof file.name !== 'string' || typeof file.arrayBuffer !== 'function') {
      throw new Error('请先选择 .pptx、.txt 或 .md 文件。');
    }
    const extension = /\.([a-z0-9]+)$/iu.exec(file.name)?.[1].toLowerCase();
    if (extension === 'ppt') throw new Error('请把 .ppt 文件另存为 .pptx 后再导入，或粘贴提纲。');
    const powerPoint = extension === 'pptx';
    if (!powerPoint && extension !== 'txt' && extension !== 'md') {
      throw new Error('暂时只支持 .pptx、.txt 和 .md 文件。');
    }
    const limit = powerPoint ? MAX_PPTX_BYTES : MAX_TEXT;
    const tooLarge = new Error(powerPoint ? 'PPTX 文件超过 30 MB，请拆分后再导入。' : '文本文件超过 256 KB，请拆分后再导入。');
    if (!file.size) throw new Error('文件是空的。请选择含文字的文件。');
    if (file.size > limit) throw tooLarge;
    let contents;
    try {
      contents = await file.arrayBuffer();
    } catch {
      throw new Error('读取文件失败。请重新选择本地文件后再试。');
    }
    if (contents.byteLength > limit) throw tooLarge;
    const title = file.name.replace(/\.[^.]+$/u, '').trim().slice(0, 160) || '我的演讲资料';
    if (powerPoint) return readPptx(contents, title);
    let text;
    try {
      text = decodeText(new Uint8Array(contents));
    } catch {
      throw new Error('无法识别文本编码。请另存为 UTF-8 文本后再导入，或直接粘贴提纲。');
    }
    return parseOutline(text, title);
  }

  window.practiceMaterials = Object.freeze({ readFile, parseOutline: (text) => parseOutline(text) });
})();
