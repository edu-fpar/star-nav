/* Star Nav — export d'un paquet SCORM 1.2 (.zip) pour Moodle et les autres plateformes.
   Bouton « 📦 Exporter pour Moodle » du menu des niveaux. Le paquet est fabriqué dans le navigateur,
   à partir des fichiers du jeu tels qu'ils sont servis : un niveau ajouté dans game.js (par un prof,
   avec ou sans IA) part donc dans le paquet sans rien faire de plus.
   - « Toute l'appli » : un seul paquet, score = % de niveaux réussis, terminé à partir du seuil choisi ;
   - « Un seul exercice » : le paquet ouvre ce niveau seulement, réussi dès qu'il l'est.
   Les fichiers sont lus avec fetch() : le jeu doit être servi par un serveur web (GitHub Pages,
   serveur local), pas ouvert en double-cliquant sur index.html. */
(() => {
'use strict';
const APP = window.STARNAV_APP;
if (!APP || (window.STARNAV_SCORM && window.STARNAV_SCORM.active)) return;
const { LEVELS, tr, lt } = APP;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const plain = s => { const d = document.createElement('div'); d.innerHTML = s; return d.textContent; };

/* ---------- zip sans compression (méthode « stored ») */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files) {          // files : [{ name, data: Uint8Array }]
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

/* ---------- manifeste SCORM 1.2 */
function manifest(id, title, files) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${esc(id)}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org-1">
    <organization identifier="org-1">
      <title>${esc(title)}</title>
      <item identifier="item-1" identifierref="res-1" isvisible="true">
        <title>${esc(title)}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res-1" type="webcontent" adlcp:scormtype="sco" href="index.html">
${files.map(f => `      <file href="${esc(f)}"/>`).join('\n')}
    </resource>
  </resources>
</manifest>
`;
}

/* ---------- fabrication du paquet */
async function build(opt) {
  const enc = new TextEncoder();
  const get = async (url, binary) => { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(url + ' : ' + r.status); return binary ? new Uint8Array(await r.arrayBuffer()) : r.text(); };
  let html = await get('index.html');
  // fichiers locaux appelés par la page (scripts, feuilles de style, images)
  const local = [...new Set([...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1])
    .filter(u => !/^(?:[a-z]+:|\/\/|#|\/)/i.test(u) && !/\.\./.test(u) && u !== 'scorm-export.js'))];
  const files = [];
  for (const u of local) files.push({ name: u.split(/[?#]/)[0], data: await get(u, true) });
  // moteur 3D copié dans le paquet, pour ne pas dépendre d'un site extérieur bloqué par l'établissement
  const three = html.match(/<script src="(https?:[^"]*three[^"]*\.js)"><\/script>/);
  if (three) {
    try { files.push({ name: 'three.min.js', data: await get(three[1], true) }); html = html.replace(three[0], '<script src="three.min.js"></script>'); }
    catch (e) { console.warn('[scorm] three.js reste chargé depuis Internet :', e); }
  }
  try { files.push({ name: 'LICENSE', data: await get('LICENSE', true) }); } catch (e) { /* facultatif */ }
  // réglages du paquet, lus par scorm.js et game.js ; le bouton d'export disparaît
  const cfg = { lang: opt.lang, exo: opt.exo || null, seuil: opt.seuil };
  html = html.replace(/\s*<script src="scorm-export\.js"><\/script>/, '')
    .replace('<script src="scorm.js"></script>', `<script>window.STARNAV_PAQUET = ${JSON.stringify(cfg)};</script>\n<script src="scorm.js"></script>`);
  files.unshift({ name: 'index.html', data: enc.encode(html) });
  const id = 'star-nav-' + (opt.exo || 'complet') + '-' + opt.lang;
  files.unshift({ name: 'imsmanifest.xml', data: enc.encode(manifest(id, opt.title, files.map(f => f.name))) });
  return { blob: zip(files), name: id + '.zip' };
}

/* ---------- fenêtre d'export */
function open() {
  const cur = APP.current();
  $('#exportLevel').innerHTML = LEVELS.map((L, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${i + 1}. ${esc(plain(lt(L, 'title')))}</option>`).join('');
  $('#exportMsg').textContent = ''; $('#exportMsg').className = 'exportMsg';
  sync();
  $('#exportBox').classList.remove('hidden');
}
function sync() {
  const exo = $('#exportBox input[name=exportKind]:checked').value === 'exo';
  $('#exportLevelRow').classList.toggle('dim', !exo); $('#exportLevel').disabled = !exo;
  $('#exportSeuilRow').classList.toggle('dim', exo); $('#exportSeuil').disabled = exo;
}
async function go() {
  const btn = $('#exportGo'), msg = $('#exportMsg');
  if (location.protocol === 'file:') { msg.textContent = tr("L'export a besoin que le jeu soit ouvert depuis un site (par exemple edu-fpar.github.io/star-nav) ou un serveur local, pas en double-cliquant sur index.html."); msg.className = 'exportMsg bad'; return; }
  const exo = $('#exportBox input[name=exportKind]:checked').value === 'exo';
  const L = LEVELS[+$('#exportLevel').value];
  const seuil = Math.min(100, Math.max(1, parseInt($('#exportSeuil').value, 10) || 100));
  const title = exo ? `Star Nav — ${plain(lt(L, 'title'))}` : 'Star Nav';
  btn.disabled = true; msg.textContent = tr('Fabrication du paquet…'); msg.className = 'exportMsg';
  try {
    const { blob, name } = await build({ lang: APP.lang(), exo: exo ? L.id : null, seuil, title });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    msg.innerHTML = `${tr('✔ Paquet prêt :')} <b>${esc(name)}</b>`; msg.className = 'exportMsg good';
  } catch (e) {
    console.error('[scorm]', e);
    msg.textContent = tr("Le paquet n'a pas pu être fabriqué : un fichier du jeu n'a pas pu être lu.") + ' (' + e.message + ')'; msg.className = 'exportMsg bad';
  } finally { btn.disabled = false; }
}

window.STARNAV_EXPORT = { build };   // pour les tests
const btn = $('#btnExport');
if (!btn) return;
btn.classList.remove('hidden');
btn.onclick = open;
$('#exportBox').addEventListener('change', sync);
$('#exportGo').onclick = go;
$('#exportClose').onclick = () => $('#exportBox').classList.add('hidden');
$('#exportBox').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') $('#exportBox').classList.add('hidden'); });
})();
