/* Word (.docx) import and export, with no outside libraries. */
(function (root) {
  const QUADS = ['ui', 'un', 'ni', 'nn'];
  const QUAD_NAMES = {
    ui: 'Urgent - Important',
    un: 'Urgent - Not important',
    ni: 'Not urgent - Important',
    nn: 'Not urgent - Not important'
  };
  const QUAD_COLORS = { ui: 'D92D20', un: 'B54708', ni: '1D4ED8', nn: '667085' };

  /* ---------- zip reading ---------- */
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a Word (.docx) file');
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = b.subarray(start, start + csize);
      files[name] = { method, data };
      p += 46 + nlen + elen + clen;
    }
    return {
      async text(name) {
        const f = files[name];
        if (!f) return null;
        const raw = f.method === 8 ? await inflateRaw(f.data) : f.data;
        return new TextDecoder().decode(raw);
      }
    };
  }

  /* ---------- import ---------- */
  const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  const isDateLine = t => /^(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2},\s*\d{4}$/i.test(t.trim());

  function paragraphs(xml) {
    const body = xml.slice(xml.indexOf('<w:body'));
    const out = [];
    const re = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
    let m;
    while ((m = re.exec(body))) {
      const p = m[0];
      const numId = (p.match(/<w:numId w:val="(\d+)"/) || [])[1] || null;
      let text = '', struck = 0, plain = 0;
      const runs = p.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) || [];
      for (const r of runs) {
        const t = (r.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g) || []).map(x => decode(x.replace(/<[^>]+>/g, ''))).join('');
        if (!t) continue;
        text += t;
        const s = /<w:(d?strike)(?:\s+w:val="(true|1|on)")?\s*\/>/.test(r) && !/<w:d?strike w:val="(false|0|off)"/.test(r);
        if (t.trim()) s ? struck += t.length : plain += t.length;
      }
      out.push({ list: !!numId, numId, text: text.replace(/\s+/g, ' ').trim(), done: struck > 0 && struck >= plain });
    }
    return out;
  }

  /* Groups of bullets split by blank lines become quadrants, in order:
     1st group Urgent-Important, 2nd Urgent-Not important, and so on.
     A group made only of struck-through items stays with the group before it. */
  async function importDocx(buf, list) {
    const zip = await unzip(buf);
    const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('This Word file has no document body');
    const groups = [];
    let cur = null, gap = true, lastNum = null;
    for (const p of paragraphs(xml)) {
      if (!p.text) { if (!p.list) gap = true; continue; }
      if (isDateLine(p.text)) continue;
      if (gap || !cur || (p.numId && p.numId !== lastNum)) { cur = []; groups.push(cur); }
      gap = false; lastNum = p.numId;
      cur.push(p);
    }
    const merged = [];
    for (const g of groups) {
      if (merged.length && !g.some(p => !p.done)) merged[merged.length - 1].push(...g);
      else merged.push(g.slice());
    }
    const now = new Date().toISOString();
    const tasks = [];
    merged.forEach((g, gi) => {
      const quad = QUADS[Math.min(gi, 3)];
      g.forEach(p => tasks.push({
        title: p.text, list, quad, created: now, due: null,
        done: p.done, doneAt: null
      }));
    });
    return tasks;
  }

  /* ---------- export ---------- */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function run(text, o = {}) {
    const rpr = `<w:rPr><w:b/><w:bCs/>${o.strike ? '<w:strike/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${o.sz || 32}"/><w:szCs w:val="${o.sz || 32}"/></w:rPr>`;
    return `<w:r>${rpr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  }
  const blank = () => '<w:p/>';
  const bullet = (text, o) => `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run(text, o)}</w:p>`;
  const heading = (text, color) => `<w:p><w:pPr><w:spacing w:before="120" w:after="80"/></w:pPr>${run(text, { color, sz: 22 })}</w:p>`;
  const fmt = iso => new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  function documentXml(tasks) {
    const parts = [];
    QUADS.forEach((q, i) => {
      const items = tasks.filter(t => t.quad === q && !t.done).sort((a, b) => (a.order || 0) - (b.order || 0));
      if (i) parts.push(blank(), blank(), blank());
      parts.push(heading(QUAD_NAMES[q], QUAD_COLORS[q]));
      if (!items.length) parts.push(bullet(''));
      items.forEach(t => parts.push(bullet(t.title + (t.due ? `  (by ${fmt(t.due)})` : '') + (t.note ? ` – ${t.note}` : ''))));
    });
    const done = tasks.filter(t => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    if (done.length) {
      parts.push(blank(), blank(), blank(), heading('Done', '667085'));
      done.forEach(t => parts.push(bullet(t.title + (t.dropped ? ' – Not done' : '') + (t.note ? ` (${t.note})` : ''), { strike: true, color: t.dropped ? 'B4532A' : null })));
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  }
  const STATIC = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:cs="Arial"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style></w:styles>`,
    'word/numbering.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`
  };

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = d => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(entries) {
    const enc = new TextEncoder(), chunks = [], central = [];
    let offset = 0;
    for (const [name, content] of entries) {
      const nb = enc.encode(name), data = enc.encode(content), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, nb.length, true);
      chunks.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, nb.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nb);
      offset += 30 + nb.length + data.length;
    }
    const csize = central.reduce((s, x) => s + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    const parts = [...chunks, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
    let p = 0; for (const x of parts) { out.set(x, p); p += x.length; }
    return out;
  }
  function exportDocx(tasks) {
    return zip([...Object.entries(STATIC), ['word/document.xml', documentXml(tasks)]]);
  }

  root.Docx = { importDocx, exportDocx, QUADS, QUAD_NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
