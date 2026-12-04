/* Star Nav — suivi SCORM 1.2 (Moodle et autres plateformes).
   Ce fichier est chargé avant game.js. Il cherche la plateforme (l'objet « API » de SCORM 1.2
   dans une fenêtre parente) :
   - pas de plateforme : il ne fait rien, le jeu garde sa progression dans le navigateur ;
   - plateforme trouvée : la progression vient de la plateforme et y est renvoyée à chaque réussite
     (niveaux réussis, étoiles, score, statut), rien n'est écrit dans le navigateur.
   Réglages du paquet : window.STARNAV_PAQUET, écrit dans index.html par l'export (scorm-export.js),
   ou à défaut paramètres de l'adresse de lancement :
   - exo=<id>    : paquet « un seul exercice » (le niveau <id>, sans accès aux autres) ;
   - seuil=<n>   : paquet « appli complète », terminé quand n % des niveaux sont réussis (100 par défaut) ;
   - lang=fr|en|es : langue du paquet.
   Données envoyées : cmi.core.lesson_status, cmi.core.score.raw (0-100), cmi.core.lesson_location
   (niveau en cours), cmi.suspend_data (niveaux réussis et étoiles), cmi.core.session_time.
   Aucune donnée sur l'élève n'est lue ni gardée par le jeu. */
(() => {
'use strict';
function findAPI(w) {
  for (let n = 0; w && n < 10; n++) {
    try { if (w.API && typeof w.API.LMSInitialize === 'function') return w.API; } catch (e) { return null; }
    if (w.parent === w) break;
    w = w.parent;
  }
  return null;
}
let api = null;
try { api = findAPI(window) || (window.opener && findAPI(window.opener)); } catch (e) { api = null; }
const params = new URLSearchParams(location.search), pq = window.STARNAV_PAQUET || {};
const exo = pq.exo || params.get('exo');
const seuil = Math.min(100, Math.max(1, parseInt(pq.seuil || params.get('seuil'), 10) || 100));

const SC = { active: false, exo: null, seuil, progress: {}, location: null };
window.STARNAV_SCORM = SC;
if (!api || String(api.LMSInitialize('')) !== 'true') return;

const get = k => { try { return String(api.LMSGetValue(k) || ''); } catch (e) { return ''; } };
const set = (k, v) => { try { return String(api.LMSSetValue(k, String(v))) === 'true'; } catch (e) { return false; } };
const commit = () => { try { api.LMSCommit(''); } catch (e) { /* rien */ } };

SC.active = true;
SC.exo = exo || null;
try { const d = JSON.parse(get('cmi.suspend_data') || '{}'); if (d && typeof d.p === 'object') SC.progress = d.p; } catch (e) { /* données illisibles : on repart de zéro */ }
SC.location = get('cmi.core.lesson_location') || null;
const status0 = get('cmi.core.lesson_status');
if (!status0 || status0 === 'not attempted') { set('cmi.core.lesson_status', 'incomplete'); commit(); }
set('cmi.core.score.min', 0); set('cmi.core.score.max', 100);

const t0 = Date.now();
const ok = s => s === 'passed' || s === 'completed';
function sessionTime() {
  const s = Math.round((Date.now() - t0) / 1000);
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.min(9999, Math.floor(s / 3600)))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

/* Score et statut.
   - exercice seul : 100 si le niveau n'a pas d'étoiles ; sinon 1★ = 60, 2★ = 80, 3★ = 100 ; statut « passed ».
   - appli complète : pourcentage de niveaux réussis ; statut « completed » à partir du seuil. */
function report(ids) {
  let score, done;
  if (SC.exo) {
    const st = SC.progress[SC.exo] || 0;
    score = st ? Math.round(st.n ? [0, 60, 80, 100][st.n] : 100) : 0;
    done = !!st;
  } else {
    const n = ids.filter(id => SC.progress[id]).length;
    score = ids.length ? Math.round(100 * n / ids.length) : 0;
    done = score >= SC.seuil;
  }
  const cur = Number(get('cmi.core.score.raw')) || 0;
  if (score >= cur) set('cmi.core.score.raw', score);   // le score ne redescend jamais
  if (done && !ok(get('cmi.core.lesson_status'))) set('cmi.core.lesson_status', SC.exo ? 'passed' : 'completed');
}
function save() {
  let data = JSON.stringify({ v: 1, p: SC.progress });
  if (data.length > 4000) data = JSON.stringify({ v: 1, p: Object.fromEntries(Object.entries(SC.progress).slice(-80)) });   // limite SCORM 1.2 : 4096 caractères
  set('cmi.suspend_data', data);
}

/* appelé par game.js
   - success(id, étoiles ou 0 si le niveau n'en donne pas, liste des id de tous les niveaux)
   - here(id) : niveau en cours, pour reprendre au même endroit */
SC.stars = id => { const e = SC.progress[id]; return e ? (e.n || 1) : 0; };
SC.success = (id, stars, ids) => {
  const prev = SC.progress[id];
  SC.progress[id] = { n: Math.max(prev ? prev.n || 0 : 0, stars || 0) };
  save(); report(ids); commit();
};
SC.here = id => { if (id && id !== SC.location) { SC.location = id; set('cmi.core.lesson_location', id); commit(); } };

let finished = false;
function finish() {
  if (finished) return; finished = true;
  set('cmi.core.session_time', sessionTime());
  if (!ok(get('cmi.core.lesson_status'))) set('cmi.core.exit', 'suspend');
  commit();
  try { api.LMSFinish(''); } catch (e) { /* rien */ }
}
window.addEventListener('pagehide', finish);
window.addEventListener('beforeunload', finish);
})();
