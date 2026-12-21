/**
 * NutriLens AI — UI Rendering, Swipe Gestures & Interactive Sheets
 */

import {
  MEAL_CATEGORIES,
  getLocalDateKey,
  shiftDateKey,
  formatShortDate,
  escapeHtml
} from './config.js';
import { computeDailyTotals, computeEffectiveDayBudget } from './calculator.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 76; // r=76 => 477.522

/**
 * Displays a mobile-friendly toast notification with optional action button (e.g. Undo).
 */
export function showToast(message, { type = 'info', actionLabel = '', onAction = null, duration = 3600 } = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(text);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);

  const timer = setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'opacity 0.2s, transform 0.2s';
    setTimeout(() => toast.remove(), 220);
  }, duration);

  toast.addEventListener('click', (e) => {
    if (e.target === toast) {
      clearTimeout(timer);
      toast.remove();
    }
  });
}

/**
 * Applies dark or light theme and updates PWA theme-color meta tag.
 */
export function applyTheme(theme) {
  const resolved = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', resolved);

  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', resolved === 'light' ? '#f4f7fb' : '#0b1120');
  }

  const sun = document.querySelector('#btn-theme-toggle .icon-sun');
  const moon = document.querySelector('#btn-theme-toggle .icon-moon');
  if (sun && moon) {
    sun.classList.toggle('hidden', resolved === 'dark');
    moon.classList.toggle('hidden', resolved === 'light');
  }
}

/**
 * Renders top header local status badge, offline banner, and API key hint.
 */
export function renderHeader(state) {
  const pill = document.getElementById('sync-status-pill');
  const label = document.getElementById('sync-status-label');
  const offlineBanner = document.getElementById('offline-banner');
  const hintBanner = document.getElementById('api-key-hint');
  const scanModelEl = document.getElementById('scan-active-model');

  const hasApiKey = Boolean(state.settings.geminiApiKey?.trim());

  if (offlineBanner) {
    offlineBanner.classList.toggle('hidden', state.isOnline);
  }

  if (pill && label) {
    pill.className = 'sync-status';
    if (!state.isOnline) {
      pill.classList.add('offline');
      label.textContent = 'Offline · Local';
    } else if (hasApiKey) {
      pill.classList.add('cloud');
      label.textContent = 'Local · Gemini Ready';
    } else {
      label.textContent = 'Local Only';
    }
  }

  if (hintBanner) {
    hintBanner.classList.toggle('hidden', hasApiKey);
  }

  if (scanModelEl) {
    scanModelEl.textContent = state.settings.geminiModel || 'gemini-3.8-flash';
  }
}

/**
 * Renders the active bottom-nav tab and view section.
 */
export function renderActiveView(viewName) {
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });

  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    const isActive = btn.dataset.view === viewName;
    btn.classList.toggle('active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

/**
 * Renders the Dashboard: date switcher, SVG calorie ring, macro bars, and grouped meal log.
 */
export function renderDashboard(state, { onAddForCategory, onDeleteMeal } = {}) {
  const todayKey = getLocalDateKey();
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const selected = state.selectedDate;

  // Date switcher states
  const btnYesterday = document.getElementById('btn-date-yesterday');
  const btnToday = document.getElementById('btn-date-today');
  const datePickerLabel = document.querySelector('.date-picker-label');
  const dateInput = document.getElementById('input-date-picker');
  const dateDisplay = document.getElementById('date-display-label');

  btnYesterday?.classList.toggle('active', selected === yesterdayKey);
  btnToday?.classList.toggle('active', selected === todayKey);
  datePickerLabel?.classList.toggle('active', selected !== todayKey && selected !== yesterdayKey);
  if (dateInput) dateInput.value = selected;
  if (dateDisplay) dateDisplay.textContent = formatShortDate(selected);

  // Totals, Activity/Garmin Burn & Effective Daily Target
  const entries = state.mealsByDate[selected] || [];
  const totals = computeDailyTotals(entries);
  const targets = state.targets;
  const dayActivity = state.activityByDate?.[selected] || null;
  const exerciseMode = state.settings.exerciseCalorieMode || 'add_active';
  const budget = computeEffectiveDayBudget(targets, state.profile, dayActivity, exerciseMode);

  const targetCal = Math.max(1, budget.effectiveTarget);
  const remaining = targetCal - totals.calories;
  const pct = Math.round((totals.calories / targetCal) * 100);
  const clampedRatio = Math.min(1, Math.max(0, totals.calories / targetCal));

  // Circular SVG Progress Ring
  const ring = document.getElementById('calorie-ring-progress');
  if (ring) {
    const offset = RING_CIRCUMFERENCE * (1 - clampedRatio);
    ring.style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(2)}`;
    ring.style.strokeDashoffset = `${offset.toFixed(2)}`;
    ring.classList.remove('warn', 'over');
    if (totals.calories > targetCal) {
      ring.classList.add('over');
    } else if (pct >= 90) {
      ring.classList.add('warn');
    }
  }

  const remValEl = document.getElementById('dash-remaining-val');
  const remLabelEl = document.getElementById('dash-remaining-label');
  const pctLabelEl = document.getElementById('dash-pct-label');

  if (remValEl && remLabelEl && pctLabelEl) {
    if (remaining >= 0) {
      remValEl.textContent = remaining.toLocaleString();
      remValEl.classList.remove('over');
      remLabelEl.textContent = 'kcal left';
    } else {
      remValEl.textContent = `+${Math.abs(remaining).toLocaleString()}`;
      remValEl.classList.add('over');
      remLabelEl.textContent = 'kcal over';
    }
    pctLabelEl.textContent = `${pct}% of goal`;
  }

  document.getElementById('dash-consumed-val').textContent = `${totals.calories.toLocaleString()} kcal`;
  document.getElementById('dash-exercise-val').textContent =
    budget.activeCalories > 0 ? `+${budget.activeCalories.toLocaleString()} kcal` : '+0 kcal';
  document.getElementById('dash-target-val').textContent = `${targetCal.toLocaleString()} kcal`;

  const tdeeLabelEl = document.getElementById('dash-tdee-label');
  if (tdeeLabelEl) {
    tdeeLabelEl.textContent =
      exerciseMode === 'garmin_total' && budget.source === 'garmin' && budget.totalGarminBurn >= 800
        ? 'Garmin Total Burn'
        : budget.activeCalories > 0
          ? 'Est. Total Burn'
          : 'Maintenance TDEE';
  }
  document.getElementById('dash-tdee-val').textContent = `${budget.effectiveTdee.toLocaleString()} kcal`;

  // Garmin & Exercise Activity Strip
  const actTitle = document.getElementById('dash-activity-title');
  const actMeta = document.getElementById('dash-activity-meta');
  const syncBtn = document.getElementById('btn-dash-sync-garmin');
  const hasGarminKey = Boolean(state.settings.garminApiKey?.trim());

  if (syncBtn) {
    syncBtn.textContent = hasGarminKey ? 'Sync Garmin' : 'Link Garmin';
    syncBtn.classList.toggle('active', hasGarminKey);
  }

  if (actTitle && actMeta) {
    if (dayActivity && (budget.activeCalories > 0 || budget.steps > 0 || budget.totalGarminBurn > 0)) {
      actTitle.textContent =
        budget.source === 'garmin' ? 'Garmin Connect Synced' : 'Manual Exercise Logged';
      const parts = [];
      if (budget.activeCalories > 0) parts.push(`${budget.activeCalories.toLocaleString()} active kcal`);
      if (budget.steps > 0) parts.push(`${budget.steps.toLocaleString()} steps`);
      if (budget.source === 'garmin' && budget.totalGarminBurn > 0) {
        parts.push(`${budget.totalGarminBurn.toLocaleString()} total burn`);
      }
      if (exerciseMode === 'add_half_active' && budget.activeCalories > 0) {
        parts.push(`+${budget.exerciseCredit} credited (50%)`);
      }
      actMeta.textContent = parts.join(' · ');
    } else {
      actTitle.textContent = 'Exercise & Garmin';
      actMeta.textContent = hasGarminKey
        ? 'Tap Sync Garmin to pull active burn for this day'
        : 'Link Garmin Personal API Key or log workout burn';
    }
  }

  // Projected weekly weight change badge
  const badge = document.getElementById('dash-deficit-badge');
  const weeklyEl = document.getElementById('dash-weekly-change');
  if (badge && weeklyEl) {
    const effectiveDelta = totals.calories > budget.effectiveTdee
      ? totals.calories - budget.effectiveTdee
      : budget.dailyDelta;
    const weeklyKg = (effectiveDelta * 7) / 7700;
    const sign = weeklyKg > 0.01 ? '+' : '';
    badge.classList.toggle('surplus', weeklyKg > 0.01);

    if (Math.abs(weeklyKg) < 0.02) {
      weeklyEl.textContent = 'Maintenance · ~0.0 kg/wk';
    } else if (totals.calories > budget.effectiveTdee) {
      weeklyEl.textContent = `Today +${Math.round(totals.calories - budget.effectiveTdee)} vs burn`;
    } else {
      weeklyEl.textContent = `Pace: ${sign}${weeklyKg.toFixed(2)} kg/wk`;
    }
  }

  // Horizontal Macro Bars
  updateMacroBar('protein', totals.protein_g, targets.proteinG);
  updateMacroBar('carbs', totals.carbs_g, targets.carbsG);
  updateMacroBar('fat', totals.fat_g, targets.fatG);

  // Grouped Meal Log
  renderMealGroups(entries, { onAddForCategory, onDeleteMeal });
}

function updateMacroBar(key, current, target) {
  const curEl = document.getElementById(`dash-${key}-cur`);
  const tgtEl = document.getElementById(`dash-${key}-target`);
  const barEl = document.getElementById(`dash-${key}-bar`);

  if (curEl) curEl.textContent = Math.round(current);
  if (tgtEl) tgtEl.textContent = Math.round(target);
  if (barEl) {
    const safeTarget = Math.max(1, target);
    const pct = Math.min(100, Math.round((current / safeTarget) * 100));
    barEl.style.width = `${pct}%`;
    barEl.classList.toggle('over', current > safeTarget * 1.15);
  }
}

function renderMealGroups(entries, { onAddForCategory, onDeleteMeal }) {
  const container = document.getElementById('meal-groups-container');
  if (!container) return;

  container.innerHTML = '';

  for (const cat of MEAL_CATEGORIES) {
    const catEntries = entries.filter((e) => (e.category || 'lunch') === cat.id);
    const groupKcal = catEntries.reduce((sum, m) => sum + (Number(m.total_calories) || 0), 0);

    const groupEl = document.createElement('div');
    groupEl.className = 'meal-group';

    groupEl.innerHTML = `
      <div class="meal-group-head">
        <div class="meal-group-title">
          <span>${cat.icon}</span>
          <span>${cat.label}</span>
        </div>
        <div class="meal-group-right">
          <span class="meal-group-kcal">${Math.round(groupKcal).toLocaleString()} kcal</span>
          <button type="button" class="meal-add-mini" data-add-cat="${cat.id}" aria-label="Add ${cat.label}">+</button>
        </div>
      </div>
    `;

    const addBtn = groupEl.querySelector('[data-add-cat]');
    addBtn.addEventListener('click', () => onAddForCategory?.(cat.id));

    if (catEntries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'meal-empty-slot';
      empty.innerHTML = `<span>No ${cat.label.toLowerCase()} logged yet</span>`;
      groupEl.appendChild(empty);
    } else {
      for (const meal of catEntries) {
        groupEl.appendChild(buildMealEntryElement(meal, cat.icon, onDeleteMeal));
      }
    }

    container.appendChild(groupEl);
  }
}

function buildMealEntryElement(meal, fallbackIcon, onDeleteMeal) {
  const wrap = document.createElement('div');
  wrap.className = 'meal-entry-wrap';

  const summaryTitle =
    meal.items && meal.items.length > 0
      ? meal.items.map((i) => i.name).join(', ')
      : meal.note || 'Logged Meal';

  const thumbHtml = meal.thumbnail
    ? `<img src="${meal.thumbnail}" alt="" class="meal-thumb" />`
    : `<div class="meal-thumb-placeholder" aria-hidden="true">${fallbackIcon}</div>`;

  const itemsDetailHtml = (meal.items || [])
    .map(
      (it) => `
      <div class="meal-detail-item">
        <span>${escapeHtml(it.name)} <small>(${escapeHtml(it.estimated_portion)})</small></span>
        <strong>${Math.round(it.calories)} kcal</strong>
      </div>`
    )
    .join('');

  const tipHtml = meal.deficit_tip
    ? `<div class="meal-detail-tip">💡 ${escapeHtml(meal.deficit_tip)}</div>`
    : '';

  wrap.innerHTML = `
    <div class="meal-swipe-bg" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>
      <span>Delete</span>
    </div>
    <div class="meal-entry">
      <div class="meal-entry-top">
        ${thumbHtml}
        <div class="meal-info">
          <div class="meal-title">${escapeHtml(summaryTitle)}</div>
          <div class="meal-macros-inline">
            <span class="c-p">P ${Math.round(meal.total_protein_g || 0)}g</span>
            <span class="c-c">C ${Math.round(meal.total_carbs_g || 0)}g</span>
            <span class="c-f">F ${Math.round(meal.total_fat_g || 0)}g</span>
            ${meal.multiplier && meal.multiplier !== 1 ? `<span>· ${meal.multiplier}x</span>` : ''}
          </div>
        </div>
        <div class="meal-right">
          <div class="meal-kcal-badge">
            ${Math.round(meal.total_calories || 0)}
            <span>kcal</span>
          </div>
          <button type="button" class="meal-delete-btn" aria-label="Delete meal" title="Delete meal">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </svg>
          </button>
        </div>
      </div>
      <div class="meal-details-drawer hidden">
        ${itemsDetailHtml}
        ${tipHtml}
      </div>
    </div>
  `;

  const entryEl = wrap.querySelector('.meal-entry');
  const drawerEl = wrap.querySelector('.meal-details-drawer');
  const deleteBtn = wrap.querySelector('.meal-delete-btn');

  // Tap to expand item details & AI tip
  entryEl.addEventListener('click', (e) => {
    if (e.target.closest('.meal-delete-btn')) return;
    if (itemsDetailHtml || tipHtml) {
      drawerEl.classList.toggle('hidden');
    }
  });

  // Tap-to-delete
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onDeleteMeal?.(meal.id);
  });

  // Swipe-left-to-delete touch gesture for mobile
  attachSwipeToDelete(entryEl, () => onDeleteMeal?.(meal.id));

  return wrap;
}

function attachSwipeToDelete(el, onDelete) {
  let startX = 0;
  let startY = 0;
  let currentDx = 0;
  let swiping = false;

  el.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      currentDx = 0;
      swiping = false;
      el.style.transition = 'none';
    },
    { passive: true }
  );

  el.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (!swiping && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4 && dx < 0) {
        swiping = true;
      }

      if (swiping) {
        currentDx = Math.max(-130, Math.min(0, dx));
        el.style.transform = `translateX(${currentDx}px)`;
      }
    },
    { passive: true }
  );

  const endSwipe = () => {
    el.style.transition = 'transform 0.2s ease';
    if (swiping && currentDx <= -88) {
      el.style.transform = 'translateX(-100%)';
      setTimeout(() => onDelete?.(), 160);
    } else {
      el.style.transform = 'translateX(0)';
    }
    swiping = false;
    currentDx = 0;
  };

  el.addEventListener('touchend', endSwipe);
  el.addEventListener('touchcancel', endSwipe);
}

/**
 * Editable Review Meal Sheet Controller
 */
export function createReviewSheetController({ onLogMeal }) {
  const backdrop = document.getElementById('review-sheet-backdrop');
  const confidenceBadge = document.getElementById('review-confidence-badge');
  const categorySelect = document.getElementById('review-meal-category');
  const tipCard = document.getElementById('review-tip-card');
  const tipText = document.getElementById('review-deficit-tip');
  const itemsList = document.getElementById('review-items-list');

  const totalCalEl = document.getElementById('review-total-cal');
  const totalProEl = document.getElementById('review-total-pro');
  const totalCarbEl = document.getElementById('review-total-carb');
  const totalFatEl = document.getElementById('review-total-fat');

  let draft = null; // { baseItems, items, multiplier, confidence, deficit_tip, thumbnail, note, category }

  function open(analysis, { category = 'lunch', thumbnail = null, note = '' } = {}) {
    const clonedBase = (analysis.items || []).map((it) => ({ ...it }));
    draft = {
      baseItems: clonedBase,
      items: clonedBase.map((it) => ({ ...it })),
      multiplier: 1,
      confidence: analysis.confidence || 'medium',
      deficit_tip: analysis.deficit_tip || '',
      thumbnail,
      note,
      category
    };

    if (categorySelect) categorySelect.value = category;
    if (confidenceBadge) {
      confidenceBadge.className = `confidence-badge ${draft.confidence}`;
      confidenceBadge.textContent = `${draft.confidence} confidence`;
    }
    if (tipCard && tipText) {
      tipCard.classList.toggle('hidden', !draft.deficit_tip);
      tipText.textContent = draft.deficit_tip;
    }

    updateMultiplierPills(1);
    renderItems();
    recalcTotals();

    backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function close() {
    backdrop.classList.add('hidden');
    document.body.style.overflow = '';
    draft = null;
  }

  function updateMultiplierPills(mult) {
    document.querySelectorAll('.mult-pill').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.mult) === mult);
    });
  }

  function applyMultiplier(mult) {
    if (!draft) return;
    draft.multiplier = mult;
    draft.items = draft.baseItems.map((base) => ({
      ...base,
      calories: Math.round(base.calories * mult),
      protein_g: Math.round(base.protein_g * mult * 10) / 10,
      carbs_g: Math.round(base.carbs_g * mult * 10) / 10,
      fat_g: Math.round(base.fat_g * mult * 10) / 10
    }));
    updateMultiplierPills(mult);
    renderItems();
    recalcTotals();
  }

  function recalcTotals() {
    if (!draft) return { calories: 0, protein: 0, carbs: 0, fat: 0 };
    const totals = draft.items.reduce(
      (acc, it) => {
        acc.calories += Math.max(0, Number(it.calories) || 0);
        acc.protein += Math.max(0, Number(it.protein_g) || 0);
        acc.carbs += Math.max(0, Number(it.carbs_g) || 0);
        acc.fat += Math.max(0, Number(it.fat_g) || 0);
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );

    totalCalEl.textContent = Math.round(totals.calories).toLocaleString();
    totalProEl.textContent = `${Math.round(totals.protein)}g`;
    totalCarbEl.textContent = `${Math.round(totals.carbs)}g`;
    totalFatEl.textContent = `${Math.round(totals.fat)}g`;
    return totals;
  }

  function renderItems() {
    if (!draft || !itemsList) return;
    itemsList.innerHTML = '';

    draft.items.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'review-item-card';
      card.innerHTML = `
        <div class="review-item-top">
          <input type="text" class="review-item-name" data-field="name" value="${escapeHtml(item.name)}" placeholder="Food name" aria-label="Food item name" />
          <input type="text" class="review-item-portion" data-field="estimated_portion" value="${escapeHtml(item.estimated_portion)}" placeholder="Portion" aria-label="Estimated portion" />
          <button type="button" class="meal-delete-btn" data-remove-idx="${idx}" aria-label="Remove item">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        <div class="review-item-grid">
          <div class="mini-field">
            <label>Calories</label>
            <input type="number" min="0" step="1" data-field="calories" value="${Math.round(item.calories)}" />
          </div>
          <div class="mini-field">
            <label>Protein (g)</label>
            <input type="number" min="0" step="0.5" data-field="protein_g" value="${item.protein_g}" />
          </div>
          <div class="mini-field">
            <label>Carbs (g)</label>
            <input type="number" min="0" step="0.5" data-field="carbs_g" value="${item.carbs_g}" />
          </div>
          <div class="mini-field">
            <label>Fat (g)</label>
            <input type="number" min="0" step="0.5" data-field="fat_g" value="${item.fat_g}" />
          </div>
        </div>
      `;

      card.querySelectorAll('input').forEach((input) => {
        input.addEventListener('input', () => {
          const field = input.dataset.field;
          const isNumeric = ['calories', 'protein_g', 'carbs_g', 'fat_g'].includes(field);
          const val = isNumeric ? Math.max(0, Number(input.value) || 0) : input.value;
          draft.items[idx][field] = val;
          // Sync base item divided by current multiplier so future scaling stays intuitive
          if (draft.baseItems[idx]) {
            draft.baseItems[idx][field] = isNumeric ? val / (draft.multiplier || 1) : val;
          }
          recalcTotals();
        });
      });

      card.querySelector('[data-remove-idx]').addEventListener('click', () => {
        draft.items.splice(idx, 1);
        draft.baseItems.splice(idx, 1);
        renderItems();
        recalcTotals();
      });

      itemsList.appendChild(card);
    });
  }

  // Wire static buttons once
  document.querySelectorAll('.mult-pill').forEach((btn) => {
    btn.addEventListener('click', () => applyMultiplier(Number(btn.dataset.mult)));
  });

  document.getElementById('btn-add-review-item')?.addEventListener('click', () => {
    if (!draft) return;
    const blank = { name: '', estimated_portion: '1 serving', calories: 100, protein_g: 5, carbs_g: 10, fat_g: 3 };
    draft.baseItems.push({ ...blank });
    draft.items.push({ ...blank });
    renderItems();
    recalcTotals();
  });

  document.getElementById('btn-close-review')?.addEventListener('click', close);
  document.getElementById('btn-cancel-review')?.addEventListener('click', close);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.getElementById('btn-confirm-log-meal')?.addEventListener('click', () => {
    if (!draft) return;
    const validItems = draft.items
      .filter((it) => it.name.trim() || Number(it.calories) > 0)
      .map((it) => ({
        name: it.name.trim() || 'Food Item',
        estimated_portion: it.estimated_portion.trim() || '1 serving',
        calories: Math.round(Number(it.calories) || 0),
        protein_g: Math.round((Number(it.protein_g) || 0) * 10) / 10,
        carbs_g: Math.round((Number(it.carbs_g) || 0) * 10) / 10,
        fat_g: Math.round((Number(it.fat_g) || 0) * 10) / 10
      }));

    if (validItems.length === 0) {
      showToast('Add at least one food item before logging.', { type: 'error' });
      return;
    }

    const totals = recalcTotals();
    const mealPayload = {
      category: categorySelect?.value || draft.category || 'lunch',
      items: validItems,
      total_calories: Math.round(totals.calories),
      total_protein_g: Math.round(totals.protein * 10) / 10,
      total_carbs_g: Math.round(totals.carbs * 10) / 10,
      total_fat_g: Math.round(totals.fat * 10) / 10,
      confidence: draft.confidence,
      deficit_tip: draft.deficit_tip,
      multiplier: draft.multiplier,
      thumbnail: draft.thumbnail,
      note: draft.note
    };

    close();
    onLogMeal?.(mealPayload);
  });

  return { open, close };
}
