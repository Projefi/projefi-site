/* Projefi Conseil — formulaires (diagnostic, fiches, baromètre). Script commun à toutes les pages. */
(function () {
  'use strict';
  var ENDPOINT = 'envoi.php';
  var WA = '212661896126', MAIL = 'aguida@projefi.ma';
  var T0 = Date.now();
  var $ = function (id) { return document.getElementById(id); };
  var val = function (el) { return el ? String(el.value || '').trim() : ''; };

  /* Date du jour au Maroc (AAAA-MM-JJ), indépendante du fuseau du visiteur */
  function todayMa() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date()); }
    catch (e) { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  }
  function addDays(iso, n) { var p = iso.split('-').map(Number); var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)); return d.toISOString().slice(0, 10); }
  function weekday(iso) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
  /* Date calendaire réelle au format AAAA-MM-JJ (refuse 2027-02-30, 2027-13-01…) */
  function isoOk(iso) { if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false; var p = iso.split('-').map(Number); var d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2]; }
  function frDate(iso) { var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  /* Mêmes règles que envoi.php : chiffres, espaces, + ( ) . - uniquement ; 9 à 15 chiffres */
  function phoneOk(s) { var d = s.replace(/\D/g, ''); return /^[+\d][\d\s().-]*$/.test(s) && d.length >= 9 && d.length <= 15; }
  function mailOk(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }

  function send(payload) {
    payload.e = Date.now() - T0; payload.page = document.title;
    if (location.protocol === 'file:' || location.protocol === 'about:' || location.protocol === 'data:') {
      return Promise.resolve({ ok: false, offline: true });
    }
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    return fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok && j && j.ok === true, message: j && j.message }; }); })
      .catch(function () { return { ok: false }; })
      .finally(function () { clearTimeout(timer); });
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Envoi en cours…'; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
  function mark(el, bad) { if (el) { el.setAttribute('aria-invalid', bad ? 'true' : 'false'); } }
  function fallbackHtml(txt, subject) {
    return ' <span class="pj-fb">Vous pouvez aussi l’envoyer directement : <a href="https://wa.me/' + WA + '?text=' + encodeURIComponent(txt) +
      '" target="_blank" rel="noopener">WhatsApp</a> · <a href="mailto:' + MAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(txt) + '">e-mail</a>.</span>';
  }
  function honeypot(form) {
    if (!form || form.querySelector('input[name="site_web"]')) return;
    var w = document.createElement('div'); w.className = 'pj-hp'; w.setAttribute('aria-hidden', 'true');
    w.innerHTML = '<label>Ne pas remplir<input name="site_web" tabindex="-1" autocomplete="off"></label>';
    form.appendChild(w);
  }

  /* ===== 1. Formulaire de diagnostic (bloc « Parlons de votre plan de formation ») ===== */
  function initDiagnostic() {
    var form = $('rdv-form'); if (!form || form.dataset.pj) return; form.dataset.pj = '1';
    honeypot(form); form.noValidate = true;
    var date = $('rdv-date'), err = $('rdv-err'), btn = form.querySelector('button[type="submit"]');
    var min = addDays(todayMa(), 1), max = addDays(todayMa(), 120);    // horizon de 120 jours, contrôlé aussi par envoi.php
    if (date) { date.min = min; date.max = max; }
    var msg = $('rdv-msg'); if (msg) msg.maxLength = 1500;
    [['rdv-nom', 80], ['rdv-ent', 120], ['rdv-fct', 80], ['rdv-tel', 30]].forEach(function (a) { if ($(a[0])) $(a[0]).maxLength = a[1]; });
    ['rdv-nom', 'rdv-ent', 'rdv-tel'].forEach(function (id) { var el = $(id); if (el) el.setAttribute('aria-required', 'true'); });
    if (err) err.setAttribute('aria-live', 'assertive');

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (btn && btn.disabled) return;                                  // protection double clic
      var nom = $('rdv-nom'), ent = $('rdv-ent'), tel = $('rdv-tel'), problems = [];
      mark(nom, false); mark(ent, false); mark(tel, false); mark(date, false);
      if (val(nom).length < 2) { problems.push('votre nom'); mark(nom, true); }
      if (val(ent).length < 2) { problems.push('votre entreprise'); mark(ent, true); }
      if (!phoneOk(val(tel))) { problems.push('un numéro de téléphone valide'); mark(tel, true); }
      var d = val(date);
      if (date && date.validity && date.validity.badInput) { problems.push('une date valide'); mark(date, true); }
      if (d) {
        if (!isoOk(d)) { problems.push('une date valide'); mark(date, true); }
        else if (d < min) { problems.push('une date à partir de demain'); mark(date, true); }
        else if (d > max) { problems.push('une date dans les 120 prochains jours (au plus tard le ' + frDate(max) + ')'); mark(date, true); }
        else if (weekday(d) === 0 || weekday(d) === 6) { problems.push('un jour ouvré (lundi à vendredi)'); mark(date, true); }
      }
      if (problems.length) { err.textContent = 'Merci d’indiquer ' + problems.join(', ') + '.'; var f = form.querySelector('[aria-invalid="true"]'); if (f) f.focus(); return; }
      err.textContent = '';
      var payload = { type: 'diagnostic', nom: val(nom), entreprise: val(ent), fonction: val($('rdv-fct')), telephone: val(tel),
        effectif: val($('rdv-eff')), besoin: val($('rdv-obj')), date: d, creneau: val($('rdv-cr')), message: val(msg),
        site_web: val(form.querySelector('input[name="site_web"]')) };
      var txt = 'Bonjour, je souhaite un diagnostic formation offert.\n\nNom : ' + payload.nom + '\nEntreprise : ' + payload.entreprise +
        (payload.fonction ? '\nFonction : ' + payload.fonction : '') + '\nTéléphone : ' + payload.telephone + '\nEffectif : ' + payload.effectif +
        '\nBesoin : ' + payload.besoin + '\nDisponibilité souhaitée : ' + (d ? frDate(d) + ', ' : '') + payload.creneau +
        (payload.message ? '\n\nMessage : ' + payload.message : '');
      var subject = 'Diagnostic formation offert — ' + payload.entreprise;
      if ($('rdv-wa')) $('rdv-wa').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(txt);
      if ($('rdv-mail')) $('rdv-mail').href = 'mailto:' + MAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(txt);
      busy(btn, true);
      send(payload).then(function (r) {
        busy(btn, false);
        if (r.ok) { (window.dataLayer=window.dataLayer||[]).push({event:'formulaire_envoye',formulaire:'rendez-vous'}); form.hidden = true; var ok = $('rdv-ok'); if (ok) { ok.hidden = false; ok.setAttribute('tabindex', '-1'); ok.focus(); } return; }
        err.innerHTML = (r.offline ? 'Envoi automatique indisponible dans cet aperçu hors ligne.' :
          (r.message && /invalides|invalide|rapide|Trop|indisponible/.test(r.message) ? r.message : 'La transmission n’a pas abouti. Vos informations sont conservées : vous pouvez réessayer.')) +
          fallbackHtml(txt, subject);
      });
    });
  }

  /* ===== 2. Demandes de fiches (pages des 12 domaines) ===== */
  function initFiches() {
    var form = $('fm-form'); if (!form || form.dataset.pj) return; form.dataset.pj = '1';
    honeypot(form); form.noValidate = true;
    var modal = $('fiche-m'), th = '', opener = null, btn = form.querySelector('.fm-go');
    var domaine = (document.querySelector('h1') || {}).textContent || document.title;
    domaine = domaine.replace(/\s+/g, ' ').trim();
    var err = document.createElement('p'); err.className = 'fm-err'; err.setAttribute('role', 'alert'); form.insertBefore(err, btn);
    var ok = $('fm-ok');
    if (ok) ok.textContent = 'Votre demande a bien été transmise. La fiche vous sera adressée par e-mail.';
    var wa = $('fm-wa');
    function body() { return 'Bonjour,\n\nJe souhaite recevoir la fiche de formation : ' + th + '\nDomaine : ' + domaine + '\n\nNom : ' + val($('fm-n')) +
      '\nEntreprise : ' + val($('fm-s')) + '\nE-mail : ' + val($('fm-e')) + '\nTéléphone : ' + val($('fm-p')) + '\n\nMerci.'; }
    function upd() { if (wa) wa.href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(body()); }
    function close() { if (!modal || modal.hidden) return; modal.hidden = true; if (opener) opener.focus(); }
    document.querySelectorAll('#catalogue .th-b').forEach(function (b) {
      b.addEventListener('click', function () {
        th = b.getAttribute('data-th') || ''; opener = b;
        $('fm-th').textContent = th; if (ok) ok.hidden = true; err.textContent = ''; form.querySelectorAll('input').forEach(function (i) { i.disabled = false; });
        if (btn) btn.hidden = false; upd(); modal.hidden = false; setTimeout(function () { $('fm-n').focus(); }, 50);
      });
    });
    modal.querySelectorAll('[data-close]').forEach(function (x) { x.addEventListener('click', close); });
    document.addEventListener('keydown', function (e) {
      if (modal.hidden) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {                                               // focus maintenu dans la fenêtre
        var f = [].slice.call(modal.querySelectorAll('button:not([hidden]),a[href],input:not([disabled])')).filter(function (x) { return x.offsetParent; });
        if (!f.length) return; var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    });
    form.addEventListener('input', upd);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (btn && btn.disabled) return;
      var n = $('fm-n'), s = $('fm-s'), m = $('fm-e'), p = $('fm-p'), pb = [];
      [n, s, m, p].forEach(function (x) { mark(x, false); });
      if (val(n).length < 2) { pb.push('votre nom'); mark(n, true); }
      if (val(s).length < 2) { pb.push('votre entreprise'); mark(s, true); }
      if (!mailOk(val(m))) { pb.push('un e-mail professionnel valide'); mark(m, true); }
      if (val(p) && !phoneOk(val(p))) { pb.push('un numéro de téléphone valide'); mark(p, true); }
      if (pb.length) { err.textContent = 'Merci d’indiquer ' + pb.join(', ') + '.'; return; }
      err.textContent = '';
      busy(btn, true);
      send({ type: 'fiche', nom: val(n), entreprise: val(s), email: val(m), telephone: val(p), formation: th, domaine: domaine,
             site_web: val(form.querySelector('input[name="site_web"]')) }).then(function (r) {
        busy(btn, false);
        if (r.ok) { (window.dataLayer=window.dataLayer||[]).push({event:'formulaire_envoye',formulaire:'fiche'}); if (ok) ok.hidden = false; if (btn) btn.hidden = true; return; }
        err.innerHTML = (r.offline ? 'Envoi automatique indisponible dans cet aperçu hors ligne.' : 'La transmission n’a pas abouti. Vos informations sont conservées : vous pouvez réessayer.') +
          fallbackHtml(body(), 'Demande de fiche de formation : ' + th);
      });
    });
  }

  /* ===== 3. Baromètre 2027 : deux parcours distincts ===== */
  function initBarometre() {
    var links = [].slice.call(document.querySelectorAll('a')).filter(function (a) { return /Recevoir le baromètre|Participer à l.enquête/.test(a.textContent); });
    if (!links.length) return;
    var box = document.createElement('div');
    box.className = 'fm'; box.hidden = true; box.id = 'baro-m'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'bm-t');
    box.innerHTML = '<div class="fm-bg" data-close></div><form class="fm-box" id="bm-form" novalidate>' +
      '<button aria-label="Fermer" class="fm-x" data-close type="button">×</button><p class="fm-k">Baromètre 2027</p><h3 id="bm-t"></h3><p class="fm-th" id="bm-i"></p>' +
      '<div class="fm-g"><label>Nom et prénom<input id="bm-n" autocomplete="name" maxlength="80" required></label><label>Entreprise<input id="bm-s" autocomplete="organization" maxlength="120" required></label>' +
      '<label>Fonction<input id="bm-f" autocomplete="organization-title" maxlength="80"></label><label>E-mail professionnel<input id="bm-e" type="email" autocomplete="email" maxlength="120" required></label></div>' +
      '<p class="fm-err" role="alert" id="bm-err"></p><button class="fm-go" type="submit" id="bm-go">Valider</button>' +
      '<p class="fm-ok" hidden id="bm-ok"></p><p class="pj-legal">Vos données servent uniquement à cette démarche et ne sont jamais cédées. <a href="politique-confidentialite.html">Politique de confidentialité</a></p></form>';
    document.body.appendChild(box);
    var form = $('bm-form'), mode = 'barometre', opener = null; honeypot(form);
    var TXT = {
      barometre: ['Recevoir le Baromètre 2027', 'Recevez l’étude dès sa parution, par e-mail. L’enquête 2027 est en préparation : son questionnaire n’est pas encore disponible.', 'Recevoir le baromètre', 'Votre inscription est enregistrée. Vous recevrez le Baromètre 2027 dès sa parution.'],
      enquete: ['Participer à l’enquête', 'Le questionnaire définitif de l’enquête 2027 n’est pas encore disponible. Laissez vos coordonnées : nous vous l’adresserons dès son ouverture.', 'Être invité à l’enquête', 'Votre participation est enregistrée. Nous vous adresserons le questionnaire dès son ouverture.']
    };
    function close() { box.hidden = true; if (opener) opener.focus(); }
    links.forEach(function (a) {
      a.setAttribute('href', '#'); a.setAttribute('role', 'button');
      a.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation(); opener = a;
        mode = /enquête/.test(a.textContent) ? 'enquete' : 'barometre';
        var t = TXT[mode]; $('bm-t').textContent = t[0]; $('bm-i').textContent = t[1]; $('bm-go').textContent = t[2]; $('bm-go').hidden = false;
        $('bm-ok').hidden = true; $('bm-err').textContent = ''; box.hidden = false; setTimeout(function () { $('bm-n').focus(); }, 50);
      }, true);
    });
    box.querySelectorAll('[data-close]').forEach(function (x) { x.addEventListener('click', close); });
    document.addEventListener('keydown', function (e) { if (!box.hidden && e.key === 'Escape') close(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var b = $('bm-go'); if (b.disabled) return;
      var n = $('bm-n'), s = $('bm-s'), m = $('bm-e'), pb = [];
      if (val(n).length < 2) pb.push('votre nom');
      if (val(s).length < 2) pb.push('votre entreprise');
      if (!mailOk(val(m))) pb.push('un e-mail professionnel valide');
      if (pb.length) { $('bm-err').textContent = 'Merci d’indiquer ' + pb.join(', ') + '.'; return; }
      $('bm-err').textContent = ''; busy(b, true);
      var txt = TXT[mode][0] + '\n\nNom : ' + val(n) + '\nEntreprise : ' + val(s) + '\nFonction : ' + val($('bm-f')) + '\nE-mail : ' + val(m);
      send({ type: mode, nom: val(n), entreprise: val(s), fonction: val($('bm-f')), email: val(m), site_web: val(form.querySelector('input[name="site_web"]')) }).then(function (r) {
        busy(b, false);
        if (r.ok) { (window.dataLayer=window.dataLayer||[]).push({event:'formulaire_envoye',formulaire:mode}); $('bm-ok').textContent = TXT[mode][3]; $('bm-ok').hidden = false; b.hidden = true; return; }
        $('bm-err').innerHTML = (r.offline ? 'Envoi automatique indisponible dans cet aperçu hors ligne.' : 'La transmission n’a pas abouti. Vos informations sont conservées : vous pouvez réessayer.') + fallbackHtml(txt, TXT[mode][0]);
      });
    });
  }

  function touchHints() {
    if (!window.matchMedia || !matchMedia('(hover: none)').matches) return;
    [].forEach.call(document.querySelectorAll('#atouts .hint, #atouts p'), function (p) { if (/^Survolez chaque carte/.test(p.textContent.trim())) p.textContent = 'Touchez chaque carte pour la découvrir.'; });
  }
  function init() {
    try { touchHints(); } catch (e) { console.error('Projefi :', e); }
    try { initDiagnostic(); } catch (e) { console.error('Projefi diagnostic :', e); }
    try { initFiches(); } catch (e) { console.error('Projefi fiches :', e); }
    try { initBarometre(); } catch (e) { console.error('Projefi baromètre :', e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
