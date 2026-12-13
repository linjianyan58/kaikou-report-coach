(() => {
  "use strict";

  const powerPoint = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const docRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
  const mainNs = "http://schemas.openxmlformats.org/presentationml/2006/main";
  const drawNs = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const slideNs = 'xmlns:p="' + mainNs + '" xmlns:a="' + drawNs + '" xmlns:r="' + docRel + '"';
  const font = "Microsoft YaHei";
  const encoder = new TextEncoder();

  function escapeXml(value) {
    return String(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
  }

  function relationships(entries) {
    const rows = entries.map(([type, target], index) =>
      '<Relationship Id="rId' + (index + 1) + '" Type="' + docRel + '/' + type + '" Target="' + target + '"/>');
    return xml + '<Relationships xmlns="' + packageRel + '">' + rows.join("") + "</Relationships>";
  }

  function contentTypes(slides) {
    const entries = [
      ["/ppt/presentation.xml", "presentation.main"],
      ["/ppt/slideMasters/slideMaster1.xml", "slideMaster"],
      ["/ppt/slideLayouts/slideLayout1.xml", "slideLayout"],
      ...slides.map((_, index) => ["/ppt/slides/slide" + (index + 1) + ".xml", "slide"])
    ];
    const overrides = entries.map(([name, type]) =>
      '<Override PartName="' + name + '" ContentType="application/vnd.openxmlformats-officedocument.presentationml.' + type + '+xml"/>');
    return xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
      + overrides.join("") + "</Types>";
  }

  const groupProperties = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/>'
    + '<a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const colorMap = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" '
    + 'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const masterColors = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
  const themeColors = {
    dk1: "161F2E", lt1: "FFFFFF", dk2: "14264A", lt2: "F6F4F0", accent1: "22478A",
    accent2: "A9C6FF", accent3: "4B82E8", accent4: "D94B2B", accent5: "586274", accent6: "D68518",
    hlink: "22478A", folHlink: "586274"
  };

  function theme() {
    const colors = Object.entries(themeColors).map(([name, value]) =>
      "<a:" + name + '><a:srgbClr val="' + value + '"/></a:' + name + ">").join("");
    const fonts = '<a:latin typeface="' + font + '"/><a:ea typeface="' + font + '"/><a:cs typeface="' + font + '"/>';
    const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const line = '<a:ln w="9525">' + fill + '<a:prstDash val="solid"/></a:ln>';
    return xml + '<a:theme xmlns:a="' + drawNs + '" name="开口"><a:themeElements><a:clrScheme name="开口">'
      + colors + '</a:clrScheme><a:fontScheme name="开口"><a:majorFont>' + fonts + "</a:majorFont><a:minorFont>"
      + fonts + '</a:minorFont></a:fontScheme><a:fmtScheme name="开口"><a:fillStyleLst>' + fill.repeat(3)
      + "</a:fillStyleLst><a:lnStyleLst>" + line.repeat(3) + "</a:lnStyleLst><a:effectStyleLst>"
      + "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3) + "</a:effectStyleLst><a:bgFillStyleLst>"
      + fill.repeat(3) + "</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>";
  }

  function textBox(id, name, text, x, y, width, height, size, color, bold = false) {
    const emu = (pixels) => Math.round(pixels * 9525);
    const textStyle = '<a:rPr lang="zh-CN" sz="' + size * 100 + '" b="' + (bold ? 1 : 0) + '">'
      + '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>'
      + '<a:latin typeface="' + font + '"/><a:ea typeface="' + font + '"/></a:rPr>';
    return "<p:sp><p:nvSpPr><p:cNvPr id=\"" + id + '" name="' + name + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
      + '<p:spPr><a:xfrm><a:off x="' + emu(x) + '" y="' + emu(y) + '"/><a:ext cx="' + emu(width)
      + '" cy="' + emu(height) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
      + '<a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody>'
      + '<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/><a:p><a:r>'
      + textStyle + "<a:t>" + escapeXml(text) + "</a:t></a:r></a:p></p:txBody></p:sp>";
  }

  function slide(page, number, total) {
    const cover = number === 1 && !page.rows.length;
    const coverTop = 246 - Math.max(0, page.headline.length - 2) * 26;
    const title = page.headline.map((line, index) =>
      textBox(2 + index, index === 0 ? "Title" : "Title continuation", line, 80, cover ? coverTop + 72 * index : 88 + 60 * index,
        1120, cover ? 72 : 60, cover ? 46 : 32, cover ? "FFFFFF" : "14264A", true));
    const content = page.rows.map((line, index) =>
      textBox(20 + index, "Content " + (index + 1), line, 80, 156 + 60 * (title.length - 1) + 45 * index,
        1120, 43, 20, "161F2E"));
    const numberLabel = textBox(100, cover ? "Deck purpose" : "Page number",
      cover ? "汇报练习" : number + " / " + total, 80, 654, 270, 30, 11, cover ? "A9C6FF" : "586274");
    return xml + "<p:sld " + slideNs + '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="'
      + (cover ? "131C2E" : "F6F4F0") + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>'
      + groupProperties + title.join("") + content.join("") + numberLabel + "</p:spTree></p:cSld>" + masterColors + "</p:sld>";
  }

  function wrap(text, limit) {
    const lines = [];
    let row = "";
    let length = 0;
    for (const glyph of text) {
      const width = glyph.charCodeAt(0) > 255 ? 2 : 1;
      if (length + width > limit || glyph === "\n") {
        if (row.trim()) lines.push(row.trim());
        row = "";
        length = 0;
      }
      if (glyph !== "\n") {
        row += glyph;
        length += width;
      }
    }
    if (row.trim()) lines.push(row.trim());
    return lines;
  }

  function paginate(deck) {
    const pages = [];
    for (const page of deck.pages) {
      const headline = wrap(page.title, !pages.length && !page.lines.length ? 34 : 46);
      const entries = page.lines.flatMap((line) => wrap(line, 72));
      const rowsPerPage = Math.max(4, 10 - Math.max(0, headline.length - 1) * 2);
      const count = Math.max(1, Math.ceil(entries.length / rowsPerPage));
      for (let index = 0; index < count; index++) {
        pages.push({
          headline: index === 0 ? headline : wrap(page.title + "（续）", 46),
          rows: entries.slice(index * rowsPerPage, (index + 1) * rowsPerPage)
        });
      }
    }
    if (!pages.length || pages.length > 100 || pages.some((page) => !page.headline.length || page.headline.length > 6)) {
      throw new Error("内容较长，请缩短过长的标题，或将内容拆成两份演示稿。");
    }
    return pages;
  }

  function parts(slides) {
    const slideList = slides.map((_, index) => '<p:sldId id="' + (256 + index) + '" r:id="rId' + (2 + index) + '"/>').join("");
    const slidePaths = slides.map((_, index) => [String(index + 1), "slides/slide" + (index + 1) + ".xml"]);
    const emptyTree = "<p:cSld><p:spTree>" + groupProperties + "</p:spTree></p:cSld>";
    const files = [
      ["[Content_Types].xml", contentTypes(slides)],
      ["_rels/.rels", relationships([["officeDocument", "ppt/presentation.xml"]])],
      ["ppt/presentation.xml", xml + "<p:presentation " + slideNs + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
        + "<p:sldIdLst>" + slideList + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>'
        + '<p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
      ["ppt/_rels/presentation.xml.rels", relationships([["slideMaster", "slideMasters/slideMaster1.xml"], ...slidePaths.map(([, target]) => ["slide", target])])],
      ["ppt/slideMasters/slideMaster1.xml", xml + "<p:sldMaster " + slideNs + ">" + emptyTree + colorMap
        + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'],
      ["ppt/slideMasters/_rels/slideMaster1.xml.rels", relationships([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]])],
      ["ppt/slideLayouts/slideLayout1.xml", xml + "<p:sldLayout " + slideNs + ' type="blank" preserve="1">'
        + emptyTree + masterColors + "</p:sldLayout>"],
      ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", relationships([["slideMaster", "../slideMasters/slideMaster1.xml"]])],
      ["ppt/theme/theme1.xml", theme()]
    ];
    for (const [index, [number, target]] of slidePaths.entries()) {
      files.push(
        ["ppt/" + target, slide(slides[index], index + 1, slides.length)],
        ["ppt/slides/_rels/slide" + number + ".xml.rels", relationships([["slideLayout", "../slideLayouts/slideLayout1.xml"]])]
      );
    }
    return files;
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    let bits = value;
    for (let step = 0; step < 8; step++) bits = (bits >>> 1) ^ ((bits & 1) ? 0xEDB88320 : 0);
    return bits;
  });

  function checksum(data) {
    let crc = 0xFFFFFFFF;
    for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function zip(files) {
    const localRecords = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const [name, text] of files) {
      const path = encoder.encode(name);
      const data = encoder.encode(text);
      const crc = checksum(data);
      const local = new Uint8Array(30 + path.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034B50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(12, 33, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, path.length, true);
      local.set(path, 30);
      localRecords.push(local, data);

      const entry = new Uint8Array(46 + path.length);
      const view = new DataView(entry.buffer);
      view.setUint32(0, 0x02014B50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(14, 33, true);
      view.setUint32(16, crc, true);
      view.setUint32(20, data.length, true);
      view.setUint32(24, data.length, true);
      view.setUint16(28, path.length, true);
      view.setUint32(42, offset, true);
      entry.set(path, 46);
      directory.push(entry);
      offset += local.length + data.length;
      directorySize += entry.length;
    }
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054B50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, directorySize, true);
    endView.setUint32(16, offset, true);
    return [...localRecords, ...directory, end];
  }

  function download(deck) {
    const bytes = zip(parts(paginate(deck)));
    const url = URL.createObjectURL(new Blob(bytes, { type: powerPoint }));
    const fileName = deck.title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "").trim().slice(0, 80) || "汇报练习";
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName + ".pptx";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  window.practiceDeckExport = { download };
})();
