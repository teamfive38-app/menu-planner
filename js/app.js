(() => {
  'use strict';

  // ---------- Constantes ----------
  const CATEGORIES = {
    meat: 'Viandes',
    fish: 'Poissons & œufs',
    carb: 'Féculents',
    veg: 'Légumes',
    dish: 'Plats complets',
    special: 'Spécial',
  };
  // Semaine du samedi au vendredi (comme l'ancienne version)
  const DAYS = ['Samedi', 'Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];
  const MEALS = [{ id: 'lunch', label: 'Midi' }, { id: 'dinner', label: 'Soir' }];

  // Clés de stockage : le menu garde le format et la clé de l'ancienne version (données conservées)
  const KEY_STORE = 'menu-planner.store.v1';
  const KEY_TAGS = 'menu-planner.tags.v2';
  const KEY_COLLAPSED = 'menu-planner.collapsed.v1';
  const OLD_KEYS = {
    custom: 'menu-planner.custom-tags.v1',
    deleted: 'menu-planner.deleted-tag-ids.v1',
  };
  // Doublons fusionnés : ancien id → id conservé
  const ID_REMAP = {
    'custom-meat-boeuf-1775887126160': 'meat-beef',
    'custom-meat-boeuf-1775887139762': 'meat-beef',
    'custom-fish-moule-1772260032435': 'custom-fish-moules-1771753597766',
  };

  const DRAG_THRESHOLD = 5;   // px avant de démarrer un glisser à la souris
  const LONG_PRESS_MS = 220;  // appui long avant glisser au doigt
  const AUTOSCROLL_EDGE = 70; // px depuis le bord pour défiler automatiquement

  const $ = (sel, root = document) => root.querySelector(sel);

  // ---------- Stockage ----------
  function loadJSON(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isTag(t) { return t && typeof t.id === 'string' && typeof t.name === 'string' && CATEGORIES[t.category]; }

  // Produits : défauts du fichier + produits perso de l'ancienne version, moins ceux supprimés
  function loadTags() {
    const saved = loadJSON(KEY_TAGS, null);
    if (Array.isArray(saved)) return saved.filter(isTag);
    const map = new Map(window.DEFAULT_TAGS.map(t => [t.id, { ...t }]));
    const oldCustom = loadJSON(OLD_KEYS.custom, []);
    if (Array.isArray(oldCustom)) {
      oldCustom.forEach(t => { if (isTag(t) && !map.has(t.id)) map.set(t.id, { id: t.id, name: t.name, category: t.category }); });
    }
    const deleted = loadJSON(OLD_KEYS.deleted, []);
    if (Array.isArray(deleted)) deleted.forEach(id => map.delete(id));
    Object.keys(ID_REMAP).forEach(id => map.delete(id));
    return [...map.values()];
  }

  // Menu : { "2026-12-05": { "0-lunch": { modular: {meat, fish, carb, veg}, dish, special } } }
  function loadStore() {
    const s = loadJSON(KEY_STORE, {});
    if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
    // Remplace les ids des doublons fusionnés
    Object.values(s).forEach(week => Object.values(week || {}).forEach(cell => {
      if (!cell) return;
      const m = cell.modular || (cell.modular = {});
      ['meat', 'fish', 'carb', 'veg'].forEach(k => { if (ID_REMAP[m[k]]) m[k] = ID_REMAP[m[k]]; });
      if (ID_REMAP[cell.dish]) cell.dish = ID_REMAP[cell.dish];
      if (ID_REMAP[cell.special]) cell.special = ID_REMAP[cell.special];
    }));
    return s;
  }

  const state = {
    tags: loadTags(),
    store: loadStore(),
    weekKey: weekStart(new Date()),
    filter: '',
    category: 'all',
    selectedTagId: null,
    managing: false,
    collapsed: new Set(loadJSON(KEY_COLLAPSED, [])), // catégories repliées dans la liste
    editingId: null,
  };
  const history = [];

  function save() {
    localStorage.setItem(KEY_TAGS, JSON.stringify(state.tags));
    localStorage.setItem(KEY_STORE, JSON.stringify(state.store));
  }

  // ---------- Dates ----------
  function toISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function fromISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(iso, n) { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
  // Samedi de la semaine contenant la date
  function weekStart(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - (d.getDay() + 1) % 7);
    return toISO(d);
  }

  // ---------- Cases repas ----------
  // Règle de l'ancienne version : un produit par catégorie, viande et poisson exclusifs,
  // un "spécial" remplace tout le repas.
  function week(key = state.weekKey) { return state.store[key] || {}; }
  function cellKey(day, meal) { return `${day}-${meal}`; }
  function getCell(day, meal) { return week()[cellKey(day, meal)]; }
  function setCell(day, meal, cell) {
    const w = { ...week() };
    if (cellTags(cell).length) w[cellKey(day, meal)] = cell; else delete w[cellKey(day, meal)];
    if (Object.keys(w).length) state.store[state.weekKey] = w; else delete state.store[state.weekKey];
  }
  function cloneCell(c) {
    return c ? { modular: { ...(c.modular || {}) }, dish: c.dish, special: c.special } : { modular: {} };
  }
  function cellTags(c) {
    if (!c) return [];
    if (c.special) return [c.special];
    const m = c.modular || {};
    return [c.dish, m.meat, m.fish, m.carb, m.veg].filter(Boolean);
  }
  function withTag(cell, tag) {
    if (tag.category === 'special') return { modular: {}, special: tag.id };
    const c = cloneCell(cell);
    c.special = undefined;
    if (tag.category === 'dish') c.dish = tag.id;
    else if (tag.category === 'meat') { c.modular.meat = tag.id; c.modular.fish = undefined; }
    else if (tag.category === 'fish') { c.modular.fish = tag.id; c.modular.meat = undefined; }
    else c.modular[tag.category] = tag.id;
    return c;
  }
  function withoutTag(cell, id) {
    const c = cloneCell(cell);
    if (c.dish === id) c.dish = undefined;
    if (c.special === id) c.special = undefined;
    ['meat', 'fish', 'carb', 'veg'].forEach(k => { if (c.modular[k] === id) c.modular[k] = undefined; });
    return c;
  }
  // Produits qui seraient remplacés en déposant ce tag
  function replacedBy(cell, tag) {
    const after = cellTags(withTag(cell, tag));
    return cellTags(cell).filter(id => !after.includes(id));
  }

  function tagById(id) { return state.tags.find(t => t.id === id); }

  // ---------- Historique (annuler) ----------
  function snapshot() {
    history.push(clone(state.store));
    if (history.length > 50) history.shift();
    $('#undo-btn').disabled = false;
  }
  function dropSnapshot() { history.pop(); $('#undo-btn').disabled = !history.length; }
  function undo() {
    if (!history.length) return;
    state.store = history.pop();
    $('#undo-btn').disabled = !history.length;
    save(); renderPlanner(); hideToast();
  }
  function commit() { save(); renderPlanner(); }

  // ---------- Rendu ----------
  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function normalize(s) {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase();
  }

  // Icône d'un produit : choisie par l'utilisateur, sinon devinée d'après le nom, sinon celle de la catégorie
  function guessIcon(name, category) {
    const n = normalize(name || '');
    const hit = window.TAG_ICONS.find(([word]) => n.includes(word));
    return hit ? hit[1] : window.CATEGORY_ICONS[category] || '🍽️';
  }
  function tagIcon(tag) { return tag.icon || guessIcon(tag.name, tag.category); }

  function chipHTML(tag, source) {
    const name = escapeHTML(tag.name);
    const icon = `<span class="tag_icon" aria-hidden="true">${escapeHTML(tagIcon(tag))}</span>`;
    // Dans les repas : grande icône avec le nom en dessous
    if (source === 'slot') {
      return `<span class="tag_chip is-icon" data-cat="${tag.category}" data-tag="${tag.id}" data-source="slot" tabindex="0" title="${name}">` +
        `${icon}<span class="tag_name">${name}</span>` +
        `<button class="tag_remove" type="button" aria-label="Retirer ${name}" tabindex="-1">×</button></span>`;
    }
    return `<span class="tag_chip" data-cat="${tag.category}" data-tag="${tag.id}" data-source="${source}" tabindex="0">` +
      `${icon}<span class="tag_name">${name}</span>` +
      `<button class="tag_remove" type="button" aria-label="Retirer ${name}" tabindex="-1">×</button></span>`;
  }

  function renderLibrary() {
    const q = normalize(state.filter.trim());
    const html = Object.entries(CATEGORIES).map(([cat, label]) => {
      if (state.category !== 'all' && state.category !== cat) return '';
      const tags = state.tags
        .filter(t => t.category === cat && (!q || normalize(t.name).includes(q)))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
      if (!tags.length) return '';
      // Pendant une recherche, tout est déplié pour voir les résultats
      const open = q || !state.collapsed.has(cat);
      return `<div class="library_group${open ? '' : ' is-collapsed'}" style="--cat: var(--cat-${cat})">` +
        `<h2 class="library_group-head"><button type="button" class="library_group-title" data-action="toggle-group" data-cat="${cat}" aria-expanded="${!!open}">` +
        `${label} <span class="library_group-count">${tags.length}</span><span class="library_group-chevron" aria-hidden="true">▾</span></button></h2>` +
        (open ? `<div class="library_chips">${tags.map(t => chipHTML(t, 'library')).join('')}</div>` : '') + `</div>`;
    }).join('');
    $('#library').innerHTML = html || `<p class="library_empty">Aucun produit trouvé.</p>`;
    markSelection();
  }

  function renderPlanner() {
    const start = state.weekKey;
    const today = toISO(new Date());
    let html = `<div></div>${MEALS.map(m => `<div class="planner_head">${m.label}</div>`).join('')}`;
    DAYS.forEach((dayName, day) => {
      const iso = addDays(start, day);
      const date = fromISO(iso);
      html += `<div class="planner_day${iso === today ? ' is-today' : ''}">` +
        `<span class="planner_day-name">${dayName}</span>` +
        `<span class="planner_day-date">${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span></div>`;
      MEALS.forEach(meal => {
        const ids = cellTags(getCell(day, meal.id));
        const chips = ids.map(id => { const t = tagById(id); return t ? chipHTML(t, 'slot') : ''; }).join('');
        // Bouton "recopier au midi du lendemain" sur les soirs remplis (sauf vendredi)
        const copyBtn = meal.id === 'dinner' && day < 6 && ids.length
          ? `<button class="planner_slot-copy" type="button" data-action="copy-dinner" data-day="${day}" title="Recopier au midi du lendemain">↳ midi</button>`
          : '';
        html += `<div class="planner_slot" tabindex="0" data-day="${day}" data-meal="${meal.id}" aria-label="${dayName} ${meal.label}">` +
          (chips || `<span class="planner_slot-empty">Glisser ici</span>`) + copyBtn + `</div>`;
      });
    });
    $('#planner').innerHTML = html;

    const fmt = iso => fromISO(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    $('#week-label').textContent = `Semaine du ${fmt(start)} au ${fmt(addDays(start, 6))}`;
  }

  function renderSelects() {
    const opts = Object.entries(CATEGORIES).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    $('#tag-category').innerHTML = opts;
    $('#filter').innerHTML = `<option value="all">Toutes</option>${opts}`;
  }

  function markSelection() {
    document.querySelectorAll('.library_chips .tag_chip').forEach(el => {
      el.classList.toggle('is-selected', el.dataset.tag === (state.managing ? state.editingId : state.selectedTagId));
    });
    document.body.classList.toggle('has-selection', !!state.selectedTagId);
  }
  function flashDropped(day, meal, tagId) {
    const el = $(`.planner_slot[data-day="${day}"][data-meal="${meal}"] .tag_chip[data-tag="${tagId}"]`);
    if (el) el.classList.add('is-dropped');
  }

  // ---------- Mutations ----------
  // Place un produit dans un repas. Retourne false si déjà présent.
  function placeTag(day, meal, tagId) {
    const tag = tagById(tagId);
    const cell = getCell(day, meal);
    if (!tag || cellTags(cell).includes(tagId)) return false;
    setCell(day, meal, withTag(cell, tag));
    return true;
  }
  function removeTag(day, meal, tagId) {
    setCell(day, meal, withoutTag(getCell(day, meal), tagId));
  }
  function copyDinnerToLunch(day) {
    const dinner = getCell(day, 'dinner');
    if (day > 5 || !cellTags(dinner).length) return false;
    setCell(day + 1, 'lunch', cloneCell(dinner));
    return true;
  }

  // ---------- Glisser-déposer (Pointer Events : souris, stylet et tactile) ----------
  let drag = null;
  let suppressClick = false;

  function onPointerDown(e) {
    if (e.button > 0) return;
    const chip = e.target.closest('.tag_chip');
    if (!chip || e.target.closest('.tag_remove') || chip.classList.contains('is-ghost')) return;
    if (state.managing && chip.dataset.source === 'library') return;

    const slot = chip.dataset.source === 'slot' ? chip.closest('.planner_slot') : null;
    drag = {
      chip,
      tagId: chip.dataset.tag,
      from: slot ? { day: +slot.dataset.day, meal: slot.dataset.meal } : null,
      pointerId: e.pointerId,
      touch: e.pointerType === 'touch',
      startX: e.clientX, startY: e.clientY,
      x: e.clientX, y: e.clientY,
      started: false, copy: false, target: null, timer: null, raf: null,
    };

    if (!drag.touch) e.preventDefault(); // évite la sélection de texte à la souris
    else {
      // Au doigt : appui long pour ne pas bloquer le défilement normal
      chip.classList.add('is-pressing');
      drag.timer = setTimeout(() => drag && startDrag(), LONG_PRESS_MS);
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.copy = !!drag.from && (e.altKey || e.ctrlKey || e.metaKey);

    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
      if (drag.touch) { cleanup(); return; } // le doigt bouge avant l'appui long : c'est un défilement
      startDrag();
    }
    e.preventDefault();
    updateDrag();
  }

  function startDrag() {
    const { chip } = drag;
    clearTimeout(drag.timer);
    chip.classList.remove('is-pressing');
    drag.started = true;

    // Fantôme : copie visuelle en position fixe, décalée du point de saisie
    const r = chip.getBoundingClientRect();
    drag.offsetX = drag.startX - r.left;
    drag.offsetY = drag.startY - r.top;
    drag.origin = r;
    const ghost = chip.cloneNode(true);
    ghost.classList.remove('is-selected', 'is-dropped', 'is-pressing');
    ghost.classList.add('is-ghost');
    ghost.style.width = `${r.width}px`;
    document.body.appendChild(ghost);
    drag.ghost = ghost;

    if (drag.from) chip.classList.add('is-source');
    document.body.classList.add('is-dragging');
    document.body.classList.toggle('is-dragging-from-slot', !!drag.from);
    state.selectedTagId = null; markSelection();
    if (drag.touch && navigator.vibrate) navigator.vibrate(12);

    updateDrag();
    autoScrollLoop();
  }

  function updateDrag() {
    const { ghost, x, y } = drag;
    ghost.style.transform = `translate(${x - drag.offsetX}px, ${y - drag.offsetY}px) rotate(-2deg) scale(1.05)`;
    ghost.classList.toggle('is-copy', drag.copy);
    setTarget(hitTest(x, y));
  }

  // Cible sous le pointeur : un repas (avec produits qui seraient remplacés) ou la bibliothèque (retrait)
  function hitTest(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const slot = el.closest('.planner_slot');
    if (slot) {
      const day = +slot.dataset.day, meal = slot.dataset.meal;
      const sameSlot = !!drag.from && drag.from.day === day && drag.from.meal === meal;
      const cell = getCell(day, meal);
      const duplicate = !sameSlot && cellTags(cell).includes(drag.tagId);
      const replaced = sameSlot || duplicate ? [] : replacedBy(cell, tagById(drag.tagId));
      return { type: 'slot', el: slot, day, meal, sameSlot, duplicate, replaced };
    }
    const lib = el.closest('[data-dropzone="remove"]');
    if (lib && drag.from) return { type: 'remove', el: lib };
    return null;
  }

  function setTarget(t) {
    const prev = drag.target;
    if (prev && (!t || prev.el !== t.el || prev.replaced?.join() !== t.replaced?.join())) {
      prev.el.classList.remove('is-over', 'is-duplicate');
      prev.el.querySelectorAll('.is-replaced').forEach(c => c.classList.remove('is-replaced'));
    }
    drag.target = t;
    if (!t) return;
    t.el.classList.add('is-over');
    if (t.type !== 'slot') return;
    t.el.classList.toggle('is-duplicate', t.duplicate);
    // Les produits qui vont être remplacés sont barrés pendant le survol
    t.replaced.forEach(id => {
      const c = t.el.querySelector(`.tag_chip[data-tag="${id}"]`);
      if (c && c !== drag.chip) c.classList.add('is-replaced');
    });
  }

  // Défilement automatique près des bords de la fenêtre
  function autoScrollLoop() {
    if (!drag || !drag.started) return;
    const { y } = drag;
    const h = window.innerHeight;
    let dy = 0;
    if (y < AUTOSCROLL_EDGE) dy = -Math.ceil((AUTOSCROLL_EDGE - y) / 5);
    else if (y > h - AUTOSCROLL_EDGE) dy = Math.ceil((y - (h - AUTOSCROLL_EDGE)) / 5);
    if (dy) { window.scrollBy(0, dy); setTarget(hitTest(drag.x, drag.y)); }
    drag.raf = requestAnimationFrame(autoScrollLoop);
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.started) { cleanup(); return; } // simple clic/tap → géré par onClick
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    drop();
  }
  function onPointerCancel() { if (drag && drag.started) cancelDrag(); else cleanup(); }

  function drop() {
    const { target, from, tagId, copy } = drag;
    if (!target || (target.type === 'slot' && (target.duplicate || target.sameSlot))) { cancelDrag(); return; }

    snapshot();
    if (target.type === 'remove') {
      removeTag(from.day, from.meal, tagId);
      cleanup(); commit();
      showToast(`${tagById(tagId)?.name || 'Produit'} retiré`, true);
      return;
    }
    const { day, meal, replaced } = target;
    if (from && !copy) removeTag(from.day, from.meal, tagId);
    placeTag(day, meal, tagId);
    cleanup(); commit();
    flashDropped(day, meal, tagId);
    if (replaced.length) {
      const names = replaced.map(id => tagById(id)?.name).filter(Boolean).join(', ');
      showToast(`${names} remplacé par ${tagById(tagId)?.name}`, true);
    }
  }

  // Annulation : le fantôme revient à sa place d'origine
  function cancelDrag() {
    const d = drag;
    if (!d.ghost) { cleanup(); return; }
    const ghost = d.ghost;
    d.ghost = null;
    ghost.classList.add('is-returning');
    ghost.style.transform = `translate(${d.origin.left}px, ${d.origin.top}px)`;
    const src = d.chip;
    setTimeout(() => { ghost.remove(); src.classList.remove('is-source'); }, 230);
    cleanup(true);
  }

  function cleanup(keepSource = false) {
    if (!drag) return;
    clearTimeout(drag.timer);
    cancelAnimationFrame(drag.raf);
    if (drag.target) setTarget(null);
    drag.chip.classList.remove('is-pressing');
    if (!keepSource) drag.chip.classList.remove('is-source');
    if (drag.ghost) drag.ghost.remove();
    document.body.classList.remove('is-dragging', 'is-dragging-from-slot');
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    drag = null;
  }

  // Bloque le défilement tactile une fois le glisser lancé
  document.addEventListener('touchmove', e => { if (drag && drag.started) e.preventDefault(); }, { passive: false });
  // Pas de menu contextuel sur l'appui long
  document.addEventListener('contextmenu', e => { if (e.target.closest('.tag_chip')) e.preventDefault(); });

  // ---------- Clics ----------
  function onClick(e) {
    if (suppressClick) return;

    const actionEl = e.target.closest('[data-action]');
    if (actionEl) { handleAction(actionEl.dataset.action, actionEl); return; }

    const removeBtn = e.target.closest('.tag_remove');
    if (removeBtn) {
      const chip = removeBtn.closest('.tag_chip');
      if (chip.dataset.source === 'slot') {
        const slot = chip.closest('.planner_slot');
        snapshot();
        removeTag(+slot.dataset.day, slot.dataset.meal, chip.dataset.tag);
        commit();
        showToast(`${tagById(chip.dataset.tag)?.name || 'Produit'} retiré`, true);
      } else {
        deleteTag(chip.dataset.tag);
      }
      return;
    }

    const chip = e.target.closest('.tag_chip');
    if (chip && chip.dataset.source === 'library') {
      if (state.managing) startEdit(chip.dataset.tag);
      else {
        state.selectedTagId = state.selectedTagId === chip.dataset.tag ? null : chip.dataset.tag;
        markSelection();
      }
      return;
    }

    const slot = e.target.closest('.planner_slot');
    if (slot && state.selectedTagId) placeSelected(slot);
  }

  // Mode "toucher un produit, puis un repas"
  function placeSelected(slot) {
    const day = +slot.dataset.day, meal = slot.dataset.meal, id = state.selectedTagId;
    const replaced = replacedBy(getCell(day, meal), tagById(id));
    snapshot();
    if (!placeTag(day, meal, id)) { dropSnapshot(); showToast('Déjà dans ce repas'); return; }
    commit(); flashDropped(day, meal, id);
    if (replaced.length) showToast(`${replaced.map(r => tagById(r)?.name).join(', ')} remplacé`, true);
  }

  function handleAction(action, el) {
    switch (action) {
      case 'prev-week': state.weekKey = addDays(state.weekKey, -7); renderPlanner(); break;
      case 'next-week': state.weekKey = addDays(state.weekKey, 7); renderPlanner(); break;
      case 'this-week': state.weekKey = weekStart(new Date()); renderPlanner(); break;
      case 'undo': undo(); break;

      case 'copy-dinner': {
        const day = +el.dataset.day;
        snapshot();
        copyDinnerToLunch(day);
        commit();
        showToast(`Soir recopié au midi de ${DAYS[day + 1].toLowerCase()}`, true);
        break;
      }
      case 'copy-all-dinners': {
        // Comme l'ancienne version : ne remplit que les midis vides
        snapshot();
        let n = 0;
        for (let d = 0; d < 6; d++) {
          if (!cellTags(getCell(d + 1, 'lunch')).length && copyDinnerToLunch(d)) n++;
        }
        if (!n) { dropSnapshot(); showToast('Aucun midi vide à remplir'); }
        else { commit(); showToast(`${n} midi(s) rempli(s)`, true); }
        closeMenus();
        break;
      }
      case 'duplicate-prev': {
        const prev = state.store[addDays(state.weekKey, -7)];
        closeMenus();
        if (!prev || !Object.keys(prev).length) { showToast('La semaine précédente est vide'); break; }
        snapshot();
        state.store[state.weekKey] = clone(prev);
        commit();
        showToast('Semaine précédente dupliquée', true);
        break;
      }
      case 'clear-week':
        closeMenus();
        if (!Object.keys(week()).length) break;
        snapshot(); delete state.store[state.weekKey]; commit();
        showToast('Semaine vidée', true);
        break;
      case 'export-week':
        download(`menu-week-${state.weekKey}.json`, { version: 1, weekStartISO: state.weekKey, week: week() });
        closeMenus();
        break;

      case 'toggle-manage':
        state.managing = !state.managing;
        state.selectedTagId = null;
        stopEdit();
        $('.library_component').classList.toggle('is-managing', state.managing);
        $('#manage-btn').setAttribute('aria-pressed', state.managing);
        $('#manage-btn').textContent = state.managing ? 'Terminer' : 'Gérer';
        markSelection();
        break;
      case 'cancel-edit': stopEdit(); markSelection(); break;
      case 'toggle-group': {
        const cat = el.dataset.cat;
        if (state.collapsed.has(cat)) state.collapsed.delete(cat); else state.collapsed.add(cat);
        localStorage.setItem(KEY_COLLAPSED, JSON.stringify([...state.collapsed]));
        renderLibrary();
        break;
      }
      case 'export-tags':
        download(`menu-planner-tags_${toISO(new Date())}.json`, { version: 1, exportedAt: new Date().toISOString(), tags: state.tags });
        closeMenus();
        break;
      case 'reset-tags':
        closeMenus();
        if (confirm('Restaurer la liste de produits par défaut ? Les produits ajoutés depuis seront supprimés.')) {
          state.tags = clone(window.DEFAULT_TAGS); save(); renderLibrary(); renderPlanner();
        }
        break;
    }
  }
  function closeMenus() { document.querySelectorAll('.menu_component[open]').forEach(m => m.removeAttribute('open')); }

  // ---------- Clavier ----------
  function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (drag && drag.started) cancelDrag();
      else if (state.selectedTagId) { state.selectedTagId = null; markSelection(); }
      else closeMenus();
      return;
    }
    if (drag && drag.started && drag.from && ['Alt', 'Control', 'Meta'].includes(e.key)) {
      drag.copy = true; drag.ghost.classList.add('is-copy');
    }
    const inField = e.target.matches('input, select, textarea');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); undo(); return; }
    // Entrée/Espace sur un produit = le sélectionner ; sur un repas = y placer la sélection
    if ((e.key === 'Enter' || e.key === ' ') && (e.target.classList.contains('tag_chip') || e.target.classList.contains('planner_slot'))) {
      e.preventDefault(); e.target.click();
    }
  }
  function onKeyUp(e) {
    if (drag && drag.started && ['Alt', 'Control', 'Meta'].includes(e.key)) {
      drag.copy = false; drag.ghost.classList.remove('is-copy');
    }
  }

  // ---------- Gestion des produits ----------
  function slugify(s) { return normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  function startEdit(id) {
    const tag = tagById(id);
    if (!tag) return;
    state.editingId = id;
    const f = $('#tag-form');
    f.elements.namedItem('tagname').value = tag.name;
    f.elements.namedItem('category').value = tag.category;
    f.elements.namedItem('icon').value = tag.icon || '';
    updateIconPlaceholder();
    $('#tag-submit').textContent = 'Enregistrer';
    $('#tag-cancel').hidden = false;
    f.elements.namedItem('tagname').focus();
    markSelection();
  }
  function stopEdit() {
    state.editingId = null;
    const f = $('#tag-form');
    f.reset();
    updateIconPlaceholder();
    $('#tag-submit').textContent = 'Ajouter';
    $('#tag-cancel').hidden = true;
  }

  // Le champ icône vide affiche l'icône qui sera utilisée automatiquement
  function updateIconPlaceholder() {
    const f = $('#tag-form');
    f.elements.namedItem('icon').placeholder = guessIcon(f.elements.namedItem('tagname').value, f.elements.namedItem('category').value);
  }

  function submitTag(name, category, icon) {
    name = name.trim();
    icon = (icon || '').trim();
    if (!name) return;
    const clash = state.tags.find(t => t.id !== state.editingId && normalize(t.name) === normalize(name) && t.category === category);
    if (clash) { showToast(`« ${clash.name} » existe déjà`); return; }

    if (state.editingId) {
      const tag = tagById(state.editingId);
      Object.assign(tag, { name, category });
      if (icon) tag.icon = icon; else delete tag.icon;
      stopEdit();
    } else {
      const tag = { id: `custom-${category}-${slugify(name) || 'tag'}-${Date.now()}`, name, category };
      if (icon) tag.icon = icon;
      state.tags.push(tag);
      state.selectedTagId = state.managing ? null : tag.id;
      $('#tag-form').reset();
      updateIconPlaceholder();
    }
    save(); renderLibrary(); renderPlanner();
  }

  function deleteTag(id) {
    const tag = tagById(id);
    if (!tag) return;
    const used = Object.values(state.store).some(w => Object.values(w || {}).some(c => cellTags(c).includes(id)));
    if (!confirm(used ? `« ${tag.name} » est utilisé dans des menus. Le supprimer quand même ?` : `Supprimer « ${tag.name} » ?`)) return;
    state.tags = state.tags.filter(t => t.id !== id);
    Object.keys(state.store).forEach(wk => {
      const w = state.store[wk];
      Object.keys(w).forEach(k => {
        const c = withoutTag(w[k], id);
        if (cellTags(c).length) w[k] = c; else delete w[k];
      });
      if (!Object.keys(w).length) delete state.store[wk];
    });
    if (state.editingId === id) stopEdit();
    save(); renderLibrary(); renderPlanner();
  }

  // ---------- Import / export ----------
  function download(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Produits : fusion par id (mis à jour ou ajoutés)
  async function importTags(file) {
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data.tags;
      if (!Array.isArray(list)) throw new Error();
      let added = 0;
      list.forEach(t => {
        if (!isTag(t) || ID_REMAP[t.id]) return;
        const tag = { id: t.id, name: t.name.trim(), category: t.category };
        if (typeof t.icon === 'string' && t.icon.trim() && t.icon.length <= 8) tag.icon = t.icon.trim();
        const i = state.tags.findIndex(x => x.id === tag.id);
        if (i >= 0) state.tags[i] = tag; else { state.tags.push(tag); added++; }
      });
      save(); renderLibrary(); renderPlanner();
      showToast(`${added} produit(s) ajouté(s)`);
    } catch { showToast('Fichier invalide'); }
  }

  // Semaine : même format que l'ancienne version { version, weekStartISO, week }
  async function importWeek(file) {
    try {
      const data = JSON.parse(await file.text());
      const src = data && typeof data === 'object' && 'week' in data ? data.week : data;
      if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error();
      const w = {};
      Object.entries(src).forEach(([k, c]) => {
        if (!/^[0-6]-(lunch|dinner)$/.test(k) || !c || typeof c !== 'object') return;
        const m = c.modular && typeof c.modular === 'object' ? c.modular : {};
        const str = v => (typeof v === 'string' ? ID_REMAP[v] || v : undefined);
        const cell = { modular: { meat: str(m.meat), fish: str(m.fish), carb: str(m.carb), veg: str(m.veg) }, dish: str(c.dish), special: str(c.special) };
        if (cellTags(cell).length) w[k] = cell;
      });
      snapshot();
      if (Object.keys(w).length) state.store[state.weekKey] = w; else delete state.store[state.weekKey];
      commit();
      showToast('Semaine importée', true);
    } catch { showToast('Fichier invalide'); }
  }

  // ---------- Toast ----------
  let toastTimer;
  function showToast(msg, withUndo = false) {
    const t = $('#toast');
    t.innerHTML = `<span>${escapeHTML(msg)}</span>${withUndo ? '<button type="button" data-toast-undo>Annuler</button>' : ''}`;
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 4000);
  }
  function hideToast() { $('#toast').classList.remove('is-visible'); }

  // ---------- Ancien service worker ----------
  // L'ancienne version enregistrait /sw.js avec un cache "menu-planner-v1" : on le retire
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => {
      const url = (r.active || r.waiting || r.installing)?.scriptURL || '';
      if (/\/sw\.js$/.test(url)) r.unregister();
    })).catch(() => {});
  }
  if (window.caches) caches.delete('menu-planner-v1').catch(() => {});

  // ---------- Initialisation ----------
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  document.addEventListener('click', e => {
    document.querySelectorAll('.menu_component[open]').forEach(m => { if (!m.contains(e.target)) m.removeAttribute('open'); });
  });
  $('#toast').addEventListener('click', e => { if (e.target.closest('[data-toast-undo]')) undo(); });
  $('#search').addEventListener('input', e => { state.filter = e.target.value; renderLibrary(); });
  $('#filter').addEventListener('change', e => { state.category = e.target.value; renderLibrary(); });
  $('#tag-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    submitTag(f.elements.namedItem('tagname').value, f.elements.namedItem('category').value, f.elements.namedItem('icon').value);
  });
  $('#tag-form').addEventListener('input', updateIconPlaceholder);
  $('#import-tags').addEventListener('change', e => {
    if (e.target.files[0]) importTags(e.target.files[0]);
    e.target.value = ''; closeMenus();
  });
  $('#import-week').addEventListener('change', e => {
    if (e.target.files[0]) importWeek(e.target.files[0]);
    e.target.value = ''; closeMenus();
  });

  // Hors déploiement (fichier ouvert en local), la version n'est pas remplacée
  const versionEl = $('#app-version');
  if (versionEl.textContent.includes('__BUILD__')) { versionEl.textContent = 'dev'; versionEl.title = 'Version locale'; }

  renderSelects();
  updateIconPlaceholder();
  renderLibrary();
  renderPlanner();
  save(); // enregistre la migration éventuelle
})();
