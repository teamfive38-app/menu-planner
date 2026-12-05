(() => {
  'use strict';

  // ---------- Constantes ----------
  const CATEGORIES = {
    meat: 'Viandes',
    fish: 'Poissons & œufs',
    carb: 'Féculents',
    veg: 'Légumes',
    dish: 'Plats & sorties',
  };
  const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const MEALS = [{ id: 'lunch', label: 'Midi' }, { id: 'dinner', label: 'Soir' }];
  const KEY_TAGS = 'menu-planner-tags';
  const KEY_WEEKS = 'menu-planner-weeks';
  const DRAG_THRESHOLD = 5;      // px avant de démarrer un glisser à la souris
  const LONG_PRESS_MS = 220;     // appui long avant glisser au doigt
  const AUTOSCROLL_EDGE = 70;    // px depuis le bord pour défiler automatiquement

  const $ = (sel, root = document) => root.querySelector(sel);

  // ---------- État ----------
  const state = {
    tags: loadJSON(KEY_TAGS, null) || clone(window.DEFAULT_TAGS),
    weeks: loadJSON(KEY_WEEKS, {}),
    weekKey: mondayKey(new Date()),
    filter: '',
    selectedTagId: null,
    managing: false,
  };
  const history = [];

  function loadJSON(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  }
  function save() {
    localStorage.setItem(KEY_TAGS, JSON.stringify(state.tags));
    localStorage.setItem(KEY_WEEKS, JSON.stringify(state.weeks));
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Clé de semaine = date ISO du lundi
  function mondayKey(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return toISO(d);
  }
  function toISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function weekDates(key) {
    const [y, m, d] = key.split('-').map(Number);
    return DAYS.map((_, i) => new Date(y, m - 1, d + i));
  }
  function shiftWeek(delta) {
    const d = weekDates(state.weekKey)[0];
    d.setDate(d.getDate() + delta * 7);
    state.weekKey = toISO(d);
  }

  function week() {
    if (!state.weeks[state.weekKey]) state.weeks[state.weekKey] = {};
    return state.weeks[state.weekKey];
  }
  function slotKey(day, meal) { return `${day}-${meal}`; }
  function slotItems(day, meal) { return week()[slotKey(day, meal)] || []; }
  function setSlot(day, meal, items) {
    const w = week();
    if (items.length) w[slotKey(day, meal)] = items; else delete w[slotKey(day, meal)];
  }
  function tagById(id) { return state.tags.find(t => t.id === id); }

  // Historique pour annuler (Ctrl+Z / bouton / toast)
  function snapshot() {
    history.push(clone(state.weeks));
    if (history.length > 50) history.shift();
    $('#undo-btn').disabled = false;
  }
  function undo() {
    if (!history.length) return;
    state.weeks = history.pop();
    $('#undo-btn').disabled = !history.length;
    save(); renderPlanner(); hideToast();
  }

  // ---------- Rendu ----------
  function chipHTML(tag, extra = '') {
    const name = escapeHTML(tag.name);
    return `<span class="tag_chip" data-cat="${tag.category}" data-tag="${tag.id}" tabindex="0" ${extra}>` +
      `<span class="tag_name">${name}</span>` +
      `<button class="tag_remove" type="button" aria-label="Retirer ${name}" tabindex="-1">×</button></span>`;
  }
  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function normalize(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  function renderLibrary() {
    const q = normalize(state.filter.trim());
    const html = Object.entries(CATEGORIES).map(([cat, label]) => {
      const tags = state.tags
        .filter(t => t.category === cat && (!q || normalize(t.name).includes(q)))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
      if (!tags.length) return '';
      return `<div class="library_group" style="--cat: var(--cat-${cat})">` +
        `<h2 class="library_group-title">${label} <span class="library_group-count">${tags.length}</span></h2>` +
        `<div class="library_chips">${tags.map(t => chipHTML(t, 'data-source="library"')).join('')}</div></div>`;
    }).join('');
    $('#library').innerHTML = html || `<p class="library_empty">Aucun produit. Ajoute-le ci-dessus ↑</p>`;
    markSelection();
  }

  function renderPlanner() {
    const dates = weekDates(state.weekKey);
    const today = toISO(new Date());
    let html = `<div></div>${MEALS.map(m => `<div class="planner_head">${m.label}</div>`).join('')}`;
    dates.forEach((date, day) => {
      const isToday = toISO(date) === today;
      html += `<div class="planner_day${isToday ? ' is-today' : ''}">` +
        `<span class="planner_day-name">${DAYS[day]}</span>` +
        `<span class="planner_day-date">${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span></div>`;
      MEALS.forEach(meal => {
        const chips = slotItems(day, meal.id)
          .map((id, i) => { const t = tagById(id); return t ? chipHTML(t, `data-source="slot" data-index="${i}"`) : ''; })
          .join('');
        html += `<div class="planner_slot" data-day="${day}" data-meal="${meal.id}" aria-label="${DAYS[day]} ${meal.label}">` +
          (chips || `<span class="planner_slot-empty">Glisser ici</span>`) +
          `<span class="planner_marker"></span></div>`;
      });
    });
    $('#planner').innerHTML = html;

    const first = dates[0], last = dates[6];
    const fmt = d => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    $('#week-label').textContent = `Semaine du ${fmt(first)} au ${fmt(last)}`;
  }

  function renderCategorySelect() {
    $('#add-category').innerHTML = Object.entries(CATEGORIES)
      .map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  }

  function markSelection() {
    document.querySelectorAll('.library_chips .tag_chip').forEach(el => {
      el.classList.toggle('is-selected', el.dataset.tag === state.selectedTagId);
    });
    document.body.classList.toggle('has-selection', !!state.selectedTagId);
  }

  // ---------- Mutations du menu ----------
  // Insère un produit dans une case. Refuse les doublons dans la même case.
  function addToSlot(day, meal, tagId, index) {
    const items = slotItems(day, meal).slice();
    if (items.includes(tagId)) return false;
    items.splice(index ?? items.length, 0, tagId);
    setSlot(day, meal, items);
    return true;
  }
  function removeFromSlot(day, meal, index) {
    const items = slotItems(day, meal).slice();
    const [removed] = items.splice(index, 1);
    setSlot(day, meal, items);
    return removed;
  }
  function flashDropped(day, meal, tagId) {
    const el = $(`.planner_slot[data-day="${day}"][data-meal="${meal}"] .tag_chip[data-tag="${tagId}"]`);
    if (el) el.classList.add('is-dropped');
  }

  // ---------- Glisser-déposer (Pointer Events : souris, stylet et tactile) ----------
  let drag = null;
  let suppressClick = false;

  function onPointerDown(e) {
    if (e.button > 0 || state.managing && e.target.closest('.library_chips')) return;
    const chip = e.target.closest('.tag_chip');
    if (!chip || e.target.closest('.tag_remove') || chip.classList.contains('is-ghost')) return;

    const fromSlot = chip.dataset.source === 'slot';
    const slot = fromSlot ? chip.closest('.planner_slot') : null;
    drag = {
      chip,
      tagId: chip.dataset.tag,
      from: slot ? { day: +slot.dataset.day, meal: slot.dataset.meal, index: +chip.dataset.index } : null,
      pointerId: e.pointerId,
      touch: e.pointerType === 'touch',
      startX: e.clientX, startY: e.clientY,
      x: e.clientX, y: e.clientY,
      started: false,
      copy: false,
      target: null,
      timer: null,
      raf: null,
    };

    if (!drag.touch) e.preventDefault(); // évite la sélection de texte à la souris
    if (drag.touch) {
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
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist < DRAG_THRESHOLD) return;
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

    // Fantôme : copie visuelle positionnée en fixe, décalée du point de saisie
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

  // Détermine la cible sous le pointeur : une case (avec position d'insertion) ou la bibliothèque (suppression)
  function hitTest(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const slot = el.closest('.planner_slot');
    if (slot) {
      const day = +slot.dataset.day, meal = slot.dataset.meal;
      const sameSlot = drag.from && drag.from.day === day && drag.from.meal === meal;
      const chips = [...slot.querySelectorAll('.tag_chip')];
      // Les chips hors source servent au calcul de l'index d'insertion
      const others = chips.filter(c => !(sameSlot && c === drag.chip));
      let index = others.length;
      for (let i = 0; i < others.length; i++) {
        const r = others[i].getBoundingClientRect();
        if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) { index = i; break; }
      }
      const duplicate = !sameSlot && slotItems(day, meal).includes(drag.tagId);
      return { type: 'slot', el: slot, day, meal, index, others, duplicate, sameSlot };
    }
    const lib = el.closest('[data-dropzone="remove"]');
    if (lib && drag.from) return { type: 'remove', el: lib };
    return null;
  }

  function setTarget(t) {
    const prev = drag.target;
    if (prev && (!t || prev.el !== t.el)) {
      prev.el.classList.remove('is-over', 'is-duplicate');
      const m = prev.el.querySelector('.planner_marker');
      if (m) m.classList.remove('is-visible');
    }
    drag.target = t;
    if (!t) return;
    t.el.classList.add('is-over');
    if (t.type !== 'slot') return;
    t.el.classList.toggle('is-duplicate', t.duplicate);
    positionMarker(t);
  }

  // Repère vertical à l'endroit exact où le produit sera inséré
  function positionMarker(t) {
    const marker = t.el.querySelector('.planner_marker');
    if (t.duplicate || !t.others.length) { marker.classList.remove('is-visible'); return; }
    const slotRect = t.el.getBoundingClientRect();
    const ref = t.others[Math.min(t.index, t.others.length - 1)].getBoundingClientRect();
    const left = t.index < t.others.length ? ref.left - 4 : ref.right + 2;
    marker.style.left = `${left - slotRect.left - t.el.clientLeft}px`;
    marker.style.top = `${ref.top - slotRect.top - t.el.clientTop}px`;
    marker.style.height = `${ref.height}px`;
    marker.classList.add('is-visible');
  }

  // Défilement automatique près des bords (fenêtre + liste de la bibliothèque)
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

  function onPointerCancel() {
    if (drag && drag.started) cancelDrag(); else cleanup();
  }

  function drop() {
    const { target, from, tagId, copy } = drag;
    if (!target || (target.type === 'slot' && target.duplicate)) { cancelDrag(); return; }

    snapshot();
    if (target.type === 'remove') {
      removeFromSlot(from.day, from.meal, from.index);
      finish();
      showToast(`${tagById(tagId)?.name || 'Produit'} retiré`, true);
      return;
    }

    const { day, meal, index, sameSlot } = target;
    if (sameSlot) {
      // Réordonner dans la même case (index déjà calculé sans la source)
      const items = slotItems(day, meal).slice();
      items.splice(from.index, 1);
      items.splice(index, 0, tagId);
      setSlot(day, meal, items);
    } else {
      if (from && !copy) removeFromSlot(from.day, from.meal, from.index);
      addToSlot(day, meal, tagId, index);
    }
    finish();
    flashDropped(day, meal, tagId);
  }

  function finish() {
    save();
    cleanup();
    renderPlanner();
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

  // Empêche le défilement tactile une fois le glisser lancé
  document.addEventListener('touchmove', e => { if (drag && drag.started) e.preventDefault(); }, { passive: false });
  // Empêche le menu contextuel de l'appui long sur mobile
  document.addEventListener('contextmenu', e => { if (e.target.closest('.tag_chip')) e.preventDefault(); });

  // ---------- Clics : sélection par tap + boutons ----------
  function onClick(e) {
    if (suppressClick) return;

    const removeBtn = e.target.closest('.tag_remove');
    if (removeBtn) {
      const chip = removeBtn.closest('.tag_chip');
      if (chip.dataset.source === 'slot') {
        const slot = chip.closest('.planner_slot');
        snapshot();
        removeFromSlot(+slot.dataset.day, slot.dataset.meal, +chip.dataset.index);
        save(); renderPlanner();
        showToast(`${tagById(chip.dataset.tag)?.name || 'Produit'} retiré`, true);
      } else {
        deleteTag(chip.dataset.tag);
      }
      return;
    }

    const chip = e.target.closest('.tag_chip');
    if (chip && chip.dataset.source === 'library' && !state.managing) {
      state.selectedTagId = state.selectedTagId === chip.dataset.tag ? null : chip.dataset.tag;
      markSelection();
      return;
    }

    const slot = e.target.closest('.planner_slot');
    if (slot && state.selectedTagId) {
      placeSelected(slot);
      return;
    }

    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action) handleAction(action, e);
  }

  function placeSelected(slot) {
    const day = +slot.dataset.day, meal = slot.dataset.meal, id = state.selectedTagId;
    snapshot();
    if (addToSlot(day, meal, id)) {
      save(); renderPlanner(); flashDropped(day, meal, id);
    } else {
      history.pop(); $('#undo-btn').disabled = !history.length;
      showToast('Déjà dans ce repas');
    }
  }

  function handleAction(action) {
    switch (action) {
      case 'prev-week': shiftWeek(-1); renderPlanner(); break;
      case 'next-week': shiftWeek(1); renderPlanner(); break;
      case 'this-week': state.weekKey = mondayKey(new Date()); renderPlanner(); break;
      case 'undo': undo(); break;
      case 'clear-week':
        if (!Object.keys(week()).length) return;
        snapshot(); state.weeks[state.weekKey] = {}; save(); renderPlanner();
        showToast('Semaine vidée', true);
        break;
      case 'toggle-manage':
        state.managing = !state.managing;
        state.selectedTagId = null;
        $('.library_component').classList.toggle('is-managing', state.managing);
        $('#manage-btn').setAttribute('aria-pressed', state.managing);
        $('#manage-btn').textContent = state.managing ? 'Terminer' : 'Gérer';
        markSelection();
        break;
      case 'export-tags': exportTags(); closeMenu(); break;
      case 'reset-tags':
        if (confirm('Restaurer la liste de produits par défaut ? Tes produits ajoutés seront supprimés.')) {
          state.tags = clone(window.DEFAULT_TAGS); save(); renderLibrary(); renderPlanner();
        }
        closeMenu();
        break;
    }
  }
  function closeMenu() { $('.menu_component').removeAttribute('open'); }

  // ---------- Clavier ----------
  function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (drag && drag.started) cancelDrag();
      else if (state.selectedTagId) { state.selectedTagId = null; markSelection(); }
      return;
    }
    if (drag && drag.started && ['Alt', 'Control', 'Meta'].includes(e.key) && drag.from) {
      drag.copy = true; drag.ghost.classList.add('is-copy');
    }
    const inField = e.target.matches('input, select, textarea');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); undo(); return; }
    // Entrée/Espace sur un produit = le sélectionner ; sur une case = l'y placer
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('tag_chip')) {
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

  function addTag(name, category) {
    name = name.trim();
    if (!name) return;
    const existing = state.tags.find(t => normalize(t.name) === normalize(name));
    if (existing) { showToast(`« ${existing.name} » existe déjà`); return; }
    const tag = { id: `custom-${category}-${slugify(name)}-${Date.now()}`, name, category };
    state.tags.push(tag);
    save(); renderLibrary();
    state.selectedTagId = tag.id; markSelection();
  }

  function deleteTag(id) {
    const tag = tagById(id);
    if (!tag) return;
    const used = Object.values(state.weeks).some(w => Object.values(w).some(items => items.includes(id)));
    if (used && !confirm(`« ${tag.name} » est utilisé dans des menus. Le supprimer quand même ?`)) return;
    state.tags = state.tags.filter(t => t.id !== id);
    Object.values(state.weeks).forEach(w => Object.keys(w).forEach(k => {
      w[k] = w[k].filter(x => x !== id);
      if (!w[k].length) delete w[k];
    }));
    save(); renderLibrary(); renderPlanner();
  }

  // Même format que l'export d'origine : { version, exportedAt, tags }
  function exportTags() {
    const data = { version: 1, exportedAt: new Date().toISOString(), tags: state.tags };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `menu-planner-tags_${toISO(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Import : fusion par id (les produits existants sont mis à jour, les nouveaux ajoutés)
  async function importTags(file) {
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data.tags;
      if (!Array.isArray(list)) throw new Error();
      let added = 0;
      list.forEach(t => {
        if (!t || !t.id || !t.name || !CATEGORIES[t.category]) return;
        const i = state.tags.findIndex(x => x.id === t.id);
        const tag = { id: String(t.id), name: String(t.name), category: t.category };
        if (i >= 0) state.tags[i] = tag; else { state.tags.push(tag); added++; }
      });
      save(); renderLibrary(); renderPlanner();
      showToast(`${added} produit(s) ajouté(s)`);
    } catch {
      showToast('Fichier invalide');
    }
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

  // ---------- Initialisation ----------
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  $('#toast').addEventListener('click', e => { if (e.target.closest('[data-toast-undo]')) undo(); });
  $('#search').addEventListener('input', e => { state.filter = e.target.value; renderLibrary(); });
  $('#add-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const input = f.elements.namedItem('name');
    addTag(input.value, f.elements.namedItem('category').value);
    input.value = '';
  });
  $('#import-input').addEventListener('change', e => {
    const file = e.target.files[0];
    if (file) importTags(file);
    e.target.value = '';
    closeMenu();
  });
  document.addEventListener('click', e => {
    const menu = $('.menu_component');
    if (menu.open && !menu.contains(e.target)) closeMenu();
  });

  renderCategorySelect();
  renderLibrary();
  renderPlanner();
})();
