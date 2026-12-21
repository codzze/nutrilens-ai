/**
 * NutriLens AI — Main Application Entrypoint
 * 100% Local Data Storage + Direct Gemini API Key Integration
 */

import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  getLocalDateKey,
  shiftDateKey,
  formatShortDate,
  inferMealCategory,
  generateId
} from './js/config.js';
import {
  calculateTargets,
  rebalanceMacros,
  computeDailyTotals,
  computeEffectiveDayBudget
} from './js/calculator.js';
import {
  state,
  subscribe,
  setProfile,
  setSettings,
  setSelectedDate,
  setActiveView,
  getMealsForDate,
  addMealEntry,
  removeMealEntry,
  getActivityForDate,
  setActivityForDate,
  setOnlineStatus,
  exportAppData,
  importAppData
} from './js/state.js';
import {
  startCameraStream,
  stopCameraStream,
  captureVideoFrame
} from './js/camera.js';
import { syncGarminDailySummary } from './js/garmin.js';
import {
  compressImageFile,
  fetchAvailableGeminiModels,
  analyzeFoodWithGemini,
  generateDemoAnalysis,
  formatBytes
} from './js/gemini.js';
import {
  showToast,
  applyTheme,
  renderHeader,
  renderActiveView,
  renderDashboard,
  createReviewSheetController
} from './js/ui.js';

let pendingPhoto = null;
let selectedScanCategory = inferMealCategory();
let deferredInstallPrompt = null;
let goalsDraft = null;
let activeCameraStream = null;
let activeCameraFacing = 'environment';

// Capture Android Chrome's beforeinstallprompt as early as possible (before DOMContentLoaded)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallUI();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  updateInstallUI();
  showToast('NutriLens AI installed!', { type: 'success' });
});

const reviewSheet = createReviewSheetController({
  onLogMeal: handleConfirmLogMeal
});

/* ==========================================================================
   Bootstrap
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  applyTheme(state.settings.theme);
  registerServiceWorker();
  setupInstallPrompt();
  setupNetworkListeners();
  setupNavigation();
  setupDashboardControls();
  setupScanControls();
  setupCameraModal();
  setupExerciseModal();
  setupGoalsControls();
  setupSettingsModal();
  setupOnboardingModal();

  // Subscribe UI to state changes
  subscribe((currentState, reason) => {
    renderHeader(currentState);
    if (['view', 'init'].includes(reason)) {
      renderActiveView(currentState.activeView);
    }
    if (['meals', 'profile', 'date', 'activity', 'settings', 'import', 'init'].includes(reason)) {
      renderDashboard(currentState, {
        onAddForCategory: jumpToScanWithCategory,
        onDeleteMeal: handleDeleteMeal
      });
    }
  });

  // Handle manifest shortcut hashes (#scan, #goals)
  applyHashRoute();
  window.addEventListener('hashchange', applyHashRoute);

  // Initial render
  renderHeader(state);
  renderActiveView(state.activeView);
  renderDashboard(state, {
    onAddForCategory: jumpToScanWithCategory,
    onDeleteMeal: handleDeleteMeal
  });
  hydrateGoalsFormFromState();
  setScanCategoryUI(selectedScanCategory);

  if (!state.settings.onboardingDone) {
    document.getElementById('onboarding-modal-backdrop')?.classList.remove('hidden');
  }

  // Silently refresh today's Garmin active burn if a Personal API Key is saved
  maybeAutoSyncGarmin(state.selectedDate);
});

function applyHashRoute() {
  const hash = (window.location.hash || '').replace('#', '');
  if (['dashboard', 'scan', 'goals'].includes(hash)) {
    setActiveView(hash);
    if (hash === 'goals') hydrateGoalsFormFromState();
  }
}

/* ==========================================================================
   PWA Service Worker & Install Prompt
   ========================================================================== */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) {
    console.info('Service Worker requires HTTPS or localhost (current origin is not a secure context).');
    return;
  }

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            showToast('New version of NutriLens AI is ready.', {
              actionLabel: 'Reload',
              onAction: () => {
                next.postMessage({ type: 'SKIP_WAITING' });
                window.location.reload();
              },
              duration: 7000
            });
          }
        });
      });
    })
    .catch((err) => {
      console.warn('Service Worker registration failed:', err.message);
    });
}

async function triggerPwaInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const { outcome } = await deferredInstallPrompt.userChoice;
  if (outcome === 'accepted') {
    deferredInstallPrompt = null;
    updateInstallUI();
  }
}

function updateInstallUI() {
  const headerBtn = document.getElementById('btn-install-pwa');
  const settingsBtn = document.getElementById('btn-settings-install-pwa');
  const statusEl = document.getElementById('pwa-install-status');

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '');

  const canPrompt = Boolean(deferredInstallPrompt) && !isStandalone;
  headerBtn?.classList.toggle('hidden', !canPrompt);
  settingsBtn?.classList.toggle('hidden', !canPrompt);

  if (!statusEl) return;

  if (isStandalone) {
    statusEl.textContent = 'Installed and running in standalone app mode.';
  } else if (canPrompt) {
    statusEl.textContent = 'Ready to install as an offline-capable app on your home screen.';
  } else if (!window.isSecureContext) {
    statusEl.textContent =
      'Android Chrome requires HTTPS to install a PWA (plain HTTP LAN IPs block Service Workers). Deploy to Vercel for full one-tap installation.';
  } else if (isIOS) {
    statusEl.textContent =
      'On iOS Safari: tap the Share button at the bottom and choose "Add to Home Screen".';
  } else {
    statusEl.textContent =
      'In Chrome on Android: open the ⋮ menu and tap "Install app" or "Add to Home screen".';
  }
}

function setupInstallPrompt() {
  document.getElementById('btn-install-pwa')?.addEventListener('click', triggerPwaInstall);
  document.getElementById('btn-settings-install-pwa')?.addEventListener('click', triggerPwaInstall);
  updateInstallUI();
}

function setupNetworkListeners() {
  window.addEventListener('online', () => {
    setOnlineStatus(true);
    showToast('Back online.', { type: 'success', duration: 2200 });
  });
  window.addEventListener('offline', () => {
    setOnlineStatus(false);
    showToast('Offline — all your logs remain accessible locally.', { duration: 3000 });
  });
}

/* ==========================================================================
   Navigation & Header Controls
   ========================================================================== */

function setupNavigation() {
  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.view;
      setActiveView(target);
      if (target === 'goals') hydrateGoalsFormFromState();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const nextTheme = state.settings.theme === 'dark' ? 'light' : 'dark';
    setSettings({ theme: nextTheme });
    applyTheme(nextTheme);
  });

  document.getElementById('btn-hint-setup')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-scan-model-pill')?.addEventListener('click', openSettingsModal);
}

/* ==========================================================================
   Dashboard Controls & Local Meal Actions
   ========================================================================== */

function setupDashboardControls() {
  document.getElementById('btn-date-prev')?.addEventListener('click', () => {
    setSelectedDate(shiftDateKey(state.selectedDate, -1));
    maybeAutoSyncGarmin(state.selectedDate);
  });

  document.getElementById('btn-date-next')?.addEventListener('click', () => {
    setSelectedDate(shiftDateKey(state.selectedDate, 1));
    maybeAutoSyncGarmin(state.selectedDate);
  });

  document.getElementById('btn-date-yesterday')?.addEventListener('click', () => {
    const yest = shiftDateKey(getLocalDateKey(), -1);
    setSelectedDate(yest);
    maybeAutoSyncGarmin(yest);
  });

  document.getElementById('btn-date-today')?.addEventListener('click', () => {
    const today = getLocalDateKey();
    setSelectedDate(today);
    maybeAutoSyncGarmin(today);
  });

  document.getElementById('input-date-picker')?.addEventListener('change', (e) => {
    if (e.target.value) {
      setSelectedDate(e.target.value);
      maybeAutoSyncGarmin(e.target.value);
    }
  });

  document.getElementById('btn-dash-sync-garmin')?.addEventListener('click', () => {
    if (!state.settings.garminApiKey?.trim()) {
      openSettingsModal();
      setTimeout(() => document.getElementById('input-garmin-key')?.focus(), 180);
      return;
    }
    syncDateFromGarmin(state.selectedDate, { interactive: true });
  });

  document.getElementById('btn-dash-edit-exercise')?.addEventListener('click', openExerciseModal);

  document.getElementById('btn-quick-manual')?.addEventListener('click', () => {
    reviewSheet.open(
      {
        items: [
          {
            name: '',
            estimated_portion: '1 serving',
            calories: 250,
            protein_g: 20,
            carbs_g: 25,
            fat_g: 8
          }
        ],
        confidence: 'high',
        deficit_tip: 'Manual entry: adjust macros freely before saving.'
      },
      { category: inferMealCategory() }
    );
  });
}

function jumpToScanWithCategory(category) {
  selectedScanCategory = category;
  setScanCategoryUI(category);
  setActiveView('scan');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleConfirmLogMeal(mealPayload) {
  const entry = {
    id: generateId('meal'),
    loggedAt: new Date().toISOString(),
    ...mealPayload
  };

  addMealEntry(state.selectedDate, entry);
  clearPendingPhoto();
  const noteInput = document.getElementById('input-meal-note');
  if (noteInput) noteInput.value = '';

  setActiveView('dashboard');
  showToast(`Saved ${entry.total_calories} kcal locally to ${entry.category}!`, { type: 'success' });
}

function handleDeleteMeal(mealId) {
  const dateKey = state.selectedDate;
  const { removed } = removeMealEntry(dateKey, mealId);
  if (!removed) return;

  showToast(`Removed meal (${removed.total_calories} kcal)`, {
    actionLabel: 'Undo',
    onAction: () => {
      addMealEntry(dateKey, removed);
    },
    duration: 4500
  });
}

/* ==========================================================================
   Scan Meal View (Camera/Gallery Compression + Gemini Analysis)
   ========================================================================== */

function setupScanControls() {
  document.querySelectorAll('.category-selector .cat-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedScanCategory = btn.dataset.category;
      setScanCategoryUI(selectedScanCategory);
    });
  });

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedImage(file);
  };

  document.getElementById('btn-open-camera')?.addEventListener('click', () => {
    openBackCameraModal('environment');
  });

  document.getElementById('input-camera')?.addEventListener('change', handleFileChange);
  document.getElementById('input-gallery')?.addEventListener('change', handleFileChange);

  const dropzone = document.getElementById('capture-dropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', async (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('image/')) {
        await processSelectedImage(file);
      }
    });
  }

  document.getElementById('btn-clear-photo')?.addEventListener('click', clearPendingPhoto);

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const noteEl = document.getElementById('input-meal-note');
      if (noteEl) {
        noteEl.value = chip.dataset.note || '';
        noteEl.focus();
      }
    });
  });

  document.getElementById('btn-analyze-meal')?.addEventListener('click', handleAnalyzeWithGemini);

  document.getElementById('btn-demo-analyze')?.addEventListener('click', () => {
    const note = document.getElementById('input-meal-note')?.value || '';
    const demoResult = generateDemoAnalysis(note);
    reviewSheet.open(demoResult, {
      category: selectedScanCategory,
      thumbnail: pendingPhoto?.thumbnailDataUrl || null,
      note
    });
  });
}

function setScanCategoryUI(category) {
  document.querySelectorAll('.category-selector .cat-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.category === category);
  });
}

async function processSelectedImage(file) {
  try {
    const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
    applyCapturedPhoto(compressed);
  } catch (err) {
    showToast(err.message || 'Could not process image.', { type: 'error' });
  }
}

function applyCapturedPhoto(compressed) {
  pendingPhoto = compressed;

  const previewImg = document.getElementById('scan-preview-img');
  const badge = document.getElementById('compression-info-badge');
  const emptyState = document.getElementById('capture-empty-state');
  const previewState = document.getElementById('capture-preview-state');

  if (previewImg) previewImg.src = compressed.dataUrl;
  if (badge) {
    badge.textContent = `${compressed.width}×${compressed.height} · ${formatBytes(compressed.compressedBytes)}`;
  }
  emptyState?.classList.add('hidden');
  previewState?.classList.remove('hidden');
}

/* ==========================================================================
   Live Rear-Camera Viewfinder (Forces Back Camera on Android & iOS)
   ========================================================================== */

function setupCameraModal() {
  document.getElementById('btn-close-camera')?.addEventListener('click', closeCameraModal);

  document.getElementById('btn-camera-capture')?.addEventListener('click', () => {
    const video = document.getElementById('camera-video');
    if (!video || !activeCameraStream) return;
    const captured = captureVideoFrame(video, { maxWidth: 1024, quality: 0.8 });
    closeCameraModal();
    applyCapturedPhoto(captured);
  });

  document.getElementById('btn-camera-flip')?.addEventListener('click', async () => {
    const nextFacing = activeCameraFacing === 'environment' ? 'user' : 'environment';
    await openBackCameraModal(nextFacing);
  });

  document.getElementById('btn-camera-native-fallback')?.addEventListener('click', () => {
    closeCameraModal();
    document.getElementById('input-camera')?.click();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeCameraStream) {
      closeCameraModal();
    }
  });
}

async function openBackCameraModal(facing = 'environment') {
  const modal = document.getElementById('camera-modal-backdrop');
  const video = document.getElementById('camera-video');
  const lensLabel = document.getElementById('camera-lens-label');

  // Clean up any existing stream before opening/switching
  if (activeCameraStream) {
    stopCameraStream(activeCameraStream);
    activeCameraStream = null;
  }

  try {
    const { stream, facingMode } = await startCameraStream(facing);
    activeCameraStream = stream;
    activeCameraFacing = facingMode === 'user' ? 'user' : 'environment';

    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => {});
    }
    if (lensLabel) {
      lensLabel.textContent = activeCameraFacing === 'user' ? 'Front Camera' : 'Back Camera';
    }

    modal?.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  } catch (err) {
    console.warn('Live rear camera unavailable, falling back to native input:', err.message);
    closeCameraModal();
    document.getElementById('input-camera')?.click();
  }
}

function closeCameraModal() {
  const modal = document.getElementById('camera-modal-backdrop');
  const video = document.getElementById('camera-video');

  if (activeCameraStream) {
    stopCameraStream(activeCameraStream);
    activeCameraStream = null;
  }
  if (video) {
    video.srcObject = null;
  }
  modal?.classList.add('hidden');
  document.body.style.overflow = '';
}

/* ==========================================================================
   Garmin Connect Sync & Manual Exercise Modal
   ========================================================================== */

function setupExerciseModal() {
  const backdrop = document.getElementById('exercise-modal-backdrop');
  document.getElementById('btn-close-exercise')?.addEventListener('click', closeExerciseModal);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeExerciseModal();
  });

  document.getElementById('btn-save-exercise')?.addEventListener('click', () => {
    const kcal = Math.max(0, Math.round(Number(document.getElementById('input-exercise-kcal')?.value) || 0));
    const steps = Math.max(0, Math.round(Number(document.getElementById('input-exercise-steps')?.value) || 0));

    if (kcal === 0 && steps === 0) {
      setActivityForDate(state.selectedDate, null);
      closeExerciseModal();
      showToast('Cleared exercise entry for this day.');
      return;
    }

    const existing = getActivityForDate(state.selectedDate);
    setActivityForDate(state.selectedDate, {
      ...(existing || {}),
      date: state.selectedDate,
      activeCalories: kcal,
      steps,
      source: 'manual',
      syncedAt: new Date().toISOString()
    });
    closeExerciseModal();
    showToast(`Saved +${kcal.toLocaleString()} active kcal for ${formatShortDate(state.selectedDate)}!`, {
      type: 'success'
    });
  });

  document.getElementById('btn-clear-exercise')?.addEventListener('click', () => {
    setActivityForDate(state.selectedDate, null);
    closeExerciseModal();
    showToast('Cleared exercise calories for this day.');
  });

  document.getElementById('btn-exercise-sync-garmin')?.addEventListener('click', async () => {
    if (!state.settings.garminApiKey?.trim()) {
      closeExerciseModal();
      openSettingsModal();
      setTimeout(() => document.getElementById('input-garmin-key')?.focus(), 180);
      showToast('Paste your Garmin Personal API Key in Settings first.');
      return;
    }
    const ok = await syncDateFromGarmin(state.selectedDate, { interactive: true });
    if (ok) closeExerciseModal();
  });
}

function openExerciseModal() {
  const existing = getActivityForDate(state.selectedDate);
  const dateEl = document.getElementById('exercise-modal-date');
  const kcalInput = document.getElementById('input-exercise-kcal');
  const stepsInput = document.getElementById('input-exercise-steps');

  if (dateEl) dateEl.textContent = formatShortDate(state.selectedDate);
  if (kcalInput) kcalInput.value = existing?.activeCalories ? String(existing.activeCalories) : '';
  if (stepsInput) stepsInput.value = existing?.steps ? String(existing.steps) : '';

  document.getElementById('exercise-modal-backdrop')?.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeExerciseModal() {
  document.getElementById('exercise-modal-backdrop')?.classList.add('hidden');
  document.body.style.overflow = '';
}

function maybeAutoSyncGarmin(dateKey) {
  if (!state.settings.garminApiKey?.trim() || !state.isOnline) return;
  const existing = getActivityForDate(dateKey);
  const staleMs = 15 * 60 * 1000;
  if (
    existing?.source === 'garmin' &&
    existing.syncedAt &&
    Date.now() - new Date(existing.syncedAt).getTime() < staleMs
  ) {
    return;
  }
  syncDateFromGarmin(dateKey, { interactive: false });
}

async function syncDateFromGarmin(dateKey, { interactive = false } = {}) {
  const apiKey =
    document.getElementById('input-garmin-key')?.value?.trim() ||
    state.settings.garminApiKey?.trim() ||
    '';
  const region =
    document.getElementById('select-garmin-region')?.value ||
    state.settings.garminRegion ||
    'com';
  const statusEl = document.getElementById('garmin-sync-status');
  const dashBtn = document.getElementById('btn-dash-sync-garmin');
  const settingsBtn = document.getElementById('btn-test-garmin-sync');

  if (!apiKey) {
    if (interactive) showToast('Add your Garmin Personal API Key in Settings first.', { type: 'error' });
    return false;
  }
  if (!state.isOnline) {
    if (interactive) showToast('Connect to the internet to sync Garmin Connect.', { type: 'error' });
    return false;
  }

  if (dashBtn) dashBtn.disabled = true;
  if (settingsBtn) settingsBtn.disabled = true;
  if (interactive && statusEl) statusEl.textContent = `Syncing Garmin data for ${dateKey}...`;

  try {
    const result = await syncGarminDailySummary({ apiKey, date: dateKey, region });
    setActivityForDate(dateKey, result);
    const summaryMsg = `Garmin synced (${formatShortDate(dateKey)}): ${result.activeCalories.toLocaleString()} active kcal${result.steps ? ` · ${result.steps.toLocaleString()} steps` : ''}.`;
    if (statusEl) statusEl.textContent = summaryMsg;
    if (interactive) showToast(summaryMsg, { type: 'success' });
    return true;
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
    if (interactive) showToast(err.message, { type: 'error', duration: 6000 });
    return false;
  } finally {
    if (dashBtn) dashBtn.disabled = false;
    if (settingsBtn) settingsBtn.disabled = false;
  }
}

function clearPendingPhoto() {
  pendingPhoto = null;
  document.getElementById('capture-empty-state')?.classList.remove('hidden');
  document.getElementById('capture-preview-state')?.classList.add('hidden');
  const previewImg = document.getElementById('scan-preview-img');
  if (previewImg) previewImg.removeAttribute('src');
}

async function handleAnalyzeWithGemini() {
  const btn = document.getElementById('btn-analyze-meal');
  const labelSpan = btn?.querySelector('.btn-label-content');
  const spinner = btn?.querySelector('.btn-spinner');
  const note = document.getElementById('input-meal-note')?.value?.trim() || '';

  if (!pendingPhoto && !note) {
    showToast('Take a meal photo or type a short note first.', { type: 'error' });
    return;
  }

  if (!state.isOnline) {
    showToast('You are offline. Try Demo Breakdown or reconnect for Gemini AI.', { type: 'error' });
    return;
  }

  const apiKey = state.settings.geminiApiKey?.trim() || '';
  if (!apiKey) {
    showToast('Paste your free Gemini API key in Settings — or tap Demo Breakdown below.', {
      actionLabel: 'Settings',
      onAction: openSettingsModal,
      duration: 5000
    });
    return;
  }

  if (btn) btn.disabled = true;
  labelSpan?.classList.add('hidden');
  spinner?.classList.remove('hidden');

  try {
    const todayTotals = computeDailyTotals(getMealsForDate(state.selectedDate));
    const budget = computeEffectiveDayBudget(
      state.targets,
      state.profile,
      getActivityForDate(state.selectedDate),
      state.settings.exerciseCalorieMode
    );
    const remaining = budget.effectiveTarget - todayTotals.calories;

    const analysis = await analyzeFoodWithGemini({
      apiKey,
      model: state.settings.geminiModel,
      imageBase64: pendingPhoto?.base64 || null,
      mimeType: pendingPhoto?.mimeType || 'image/jpeg',
      note,
      mealCategory: selectedScanCategory,
      remainingCalories: remaining
    });

    reviewSheet.open(analysis, {
      category: selectedScanCategory,
      thumbnail: pendingPhoto?.thumbnailDataUrl || null,
      note
    });
  } catch (err) {
    console.error('Gemini error:', err);
    showToast(err.message || 'Failed to analyze meal.', { type: 'error', duration: 6000 });
  } finally {
    if (btn) btn.disabled = false;
    labelSpan?.classList.remove('hidden');
    spinner?.classList.add('hidden');
  }
}

/* ==========================================================================
   Goals & Mifflin-St Jeor TDEE Calculator
   ========================================================================== */

function setupGoalsControls() {
  const form = document.getElementById('goals-form');
  if (!form) return;

  document.querySelectorAll('.segmented-control .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      goalsDraft.sex = btn.dataset.sex;
      goalsDraft.customCalories = null;
      updateGoalsPreviewUI();
    });
  });

  ['goal-age', 'goal-height', 'goal-weight', 'goal-activity'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      goalsDraft.age = Number(document.getElementById('goal-age').value) || 28;
      goalsDraft.heightCm = Number(document.getElementById('goal-height').value) || 175;
      goalsDraft.weightKg = Number(document.getElementById('goal-weight').value) || 78;
      goalsDraft.activityFactor = Number(document.getElementById('goal-activity').value) || 1.55;
      goalsDraft.customCalories = null;
      updateGoalsPreviewUI();
    });
  });

  document.querySelectorAll('.deficit-presets .preset-card').forEach((card) => {
    card.addEventListener('click', () => {
      goalsDraft.deficitKcal = Number(card.dataset.deficit);
      goalsDraft.customCalories = null;
      updateGoalsPreviewUI();
    });
  });

  document.getElementById('goal-custom-calories')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (val >= 800) {
      goalsDraft.customCalories = val;
      updateGoalsPreviewUI({ preserveCustomInput: true });
    }
  });

  document.querySelectorAll('[data-macro-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [p, c, f] = btn.dataset.macroPreset.split(',').map(Number);
      goalsDraft.macroSplit = { proteinPct: p, carbsPct: c, fatPct: f };
      updateGoalsPreviewUI();
    });
  });

  const bindSlider = (id, key) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      goalsDraft.macroSplit = rebalanceMacros(key, e.target.value, goalsDraft.macroSplit);
      updateGoalsPreviewUI();
    });
  };
  bindSlider('range-protein', 'proteinPct');
  bindSlider('range-carbs', 'carbsPct');
  bindSlider('range-fat', 'fatPct');

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    setProfile(goalsDraft);
    if (!state.settings.onboardingDone) {
      setSettings({ onboardingDone: true });
    }
    showToast(`Daily target saved locally: ${state.targets.dailyCalories.toLocaleString()} kcal`, {
      type: 'success'
    });
    setActiveView('dashboard');
  });
}

function hydrateGoalsFormFromState() {
  goalsDraft = {
    ...state.profile,
    macroSplit: { ...state.profile.macroSplit }
  };

  const ageEl = document.getElementById('goal-age');
  const heightEl = document.getElementById('goal-height');
  const weightEl = document.getElementById('goal-weight');
  const activityEl = document.getElementById('goal-activity');

  if (ageEl) ageEl.value = goalsDraft.age;
  if (heightEl) heightEl.value = goalsDraft.heightCm;
  if (weightEl) weightEl.value = goalsDraft.weightKg;
  if (activityEl) activityEl.value = String(goalsDraft.activityFactor);

  updateGoalsPreviewUI();
}

function updateGoalsPreviewUI({ preserveCustomInput = false } = {}) {
  if (!goalsDraft) return;
  const computed = calculateTargets(goalsDraft);

  document.querySelectorAll('.segmented-control .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sex === goalsDraft.sex);
  });

  document.getElementById('calc-bmr-val').textContent = `${computed.bmr.toLocaleString()} kcal`;
  document.getElementById('calc-tdee-val').textContent = `${computed.tdee.toLocaleString()} kcal`;

  document.querySelectorAll('.deficit-presets .preset-card').forEach((card) => {
    const isMatch = !goalsDraft.customCalories && Number(card.dataset.deficit) === goalsDraft.deficitKcal;
    card.classList.toggle('active', isMatch);
  });

  const calInput = document.getElementById('goal-custom-calories');
  if (calInput && !preserveCustomInput) {
    calInput.value = computed.dailyCalories;
  }
  document.getElementById('goal-safety-warning')?.classList.toggle('hidden', !computed.belowSafeMinimum);

  const { proteinPct, carbsPct, fatPct } = goalsDraft.macroSplit;
  document.getElementById('range-protein').value = proteinPct;
  document.getElementById('range-carbs').value = carbsPct;
  document.getElementById('range-fat').value = fatPct;

  document.getElementById('slider-protein-pct').textContent = proteinPct;
  document.getElementById('slider-carbs-pct').textContent = carbsPct;
  document.getElementById('slider-fat-pct').textContent = fatPct;

  document.getElementById('slider-protein-g').textContent = `${computed.proteinG}g`;
  document.getElementById('slider-carbs-g').textContent = `${computed.carbsG}g`;
  document.getElementById('slider-fat-g').textContent = `${computed.fatG}g`;

  const sig = `${proteinPct},${carbsPct},${fatPct}`;
  document.querySelectorAll('[data-macro-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.macroPreset === sig);
  });
}

/* ==========================================================================
   Settings Modal & Onboarding Drawer
   ========================================================================== */

function setupSettingsModal() {
  const backdrop = document.getElementById('settings-modal-backdrop');
  const keyInput = document.getElementById('input-gemini-key');
  const toggleKeyBtn = document.getElementById('btn-toggle-key-vis');

  document.getElementById('btn-open-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-close-settings')?.addEventListener('click', closeSettingsModal);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSettingsModal();
  });

  toggleKeyBtn?.addEventListener('click', () => {
    if (!keyInput) return;
    const nextType = keyInput.type === 'password' ? 'text' : 'password';
    keyInput.type = nextType;
    toggleKeyBtn.textContent = nextType === 'password' ? 'Show' : 'Hide';
  });

  const garminKeyInput = document.getElementById('input-garmin-key');
  const toggleGarminBtn = document.getElementById('btn-toggle-garmin-vis');
  toggleGarminBtn?.addEventListener('click', () => {
    if (!garminKeyInput) return;
    const nextType = garminKeyInput.type === 'password' ? 'text' : 'password';
    garminKeyInput.type = nextType;
    toggleGarminBtn.textContent = nextType === 'password' ? 'Show' : 'Hide';
  });

  document.getElementById('btn-test-garmin-sync')?.addEventListener('click', async () => {
    const garminApiKey = document.getElementById('input-garmin-key')?.value?.trim() || '';
    const garminRegion = document.getElementById('select-garmin-region')?.value || 'com';
    const exerciseCalorieMode = document.getElementById('select-exercise-mode')?.value || 'add_active';
    if (garminApiKey) {
      setSettings({ garminApiKey, garminRegion, exerciseCalorieMode });
    }
    await syncDateFromGarmin(state.selectedDate, { interactive: true });
  });

  document.getElementById('btn-refresh-models')?.addEventListener('click', () => {
    refreshLiveModels({ interactive: true });
  });

  document.getElementById('btn-save-settings')?.addEventListener('click', () => {
    const geminiApiKey = document.getElementById('input-gemini-key')?.value?.trim() || '';
    const geminiModel = document.getElementById('select-gemini-model')?.value || DEFAULT_GEMINI_MODEL;
    const garminApiKey = document.getElementById('input-garmin-key')?.value?.trim() || '';
    const garminRegion = document.getElementById('select-garmin-region')?.value || 'com';
    const exerciseCalorieMode = document.getElementById('select-exercise-mode')?.value || 'add_active';

    setSettings({ geminiApiKey, geminiModel, garminApiKey, garminRegion, exerciseCalorieMode });
    closeSettingsModal();
    showToast('Settings saved locally!', { type: 'success' });
    if (garminApiKey) {
      maybeAutoSyncGarmin(state.selectedDate);
    }
  });

  document.getElementById('btn-export-data')?.addEventListener('click', () => {
    const blob = new Blob([exportAppData()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nutrilens-backup-${getLocalDateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Local backup exported.', { type: 'success' });
  });

  document.getElementById('input-import-data')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      importAppData(text);
      hydrateGoalsFormFromState();
      showToast('Backup imported successfully!', { type: 'success' });
    } catch (err) {
      showToast(`Import failed: ${err.message}`, { type: 'error' });
    }
  });
}

function renderModelOptions(models, selectedId) {
  const select = document.getElementById('select-gemini-model');
  if (!select) return;

  const list = Array.isArray(models) && models.length > 0 ? [...models] : [...GEMINI_MODELS];
  if (selectedId && !list.some((m) => m.id === selectedId)) {
    list.unshift({ id: selectedId, label: `${selectedId} (Current)` });
  }

  select.innerHTML = '';
  for (const m of list) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label || m.id;
    select.appendChild(opt);
  }
  select.value = selectedId || list[0]?.id || DEFAULT_GEMINI_MODEL;
}

async function refreshLiveModels({ interactive = false } = {}) {
  const btn = document.getElementById('btn-refresh-models');
  const statusEl = document.getElementById('models-refresh-status');
  const apiKey =
    document.getElementById('input-gemini-key')?.value?.trim() ||
    state.settings.geminiApiKey?.trim() ||
    '';

  if (!apiKey) {
    if (interactive) {
      showToast('Paste your Gemini API key above first.', { type: 'error' });
      document.getElementById('input-gemini-key')?.focus();
    }
    return;
  }

  if (!state.isOnline) {
    if (interactive) showToast('Connect to the internet to fetch live Gemini models.', { type: 'error' });
    return;
  }

  if (btn) btn.disabled = true;
  if (statusEl) statusEl.textContent = 'Fetching live models from Gemini API...';

  try {
    const liveModels = await fetchAvailableGeminiModels(apiKey);
    const currentSelected =
      document.getElementById('select-gemini-model')?.value ||
      state.settings.geminiModel ||
      DEFAULT_GEMINI_MODEL;

    if (liveModels.length > 0) {
      const keepCurrent = liveModels.some((m) => m.id === currentSelected)
        ? currentSelected
        : liveModels[0].id;
      renderModelOptions(liveModels, keepCurrent);
      if (statusEl) {
        statusEl.textContent = `Loaded ${liveModels.length} live generateContent models from your Gemini API key.`;
      }
      if (interactive) {
        showToast(`Loaded ${liveModels.length} live Gemini models!`, { type: 'success' });
      }
    } else if (statusEl) {
      statusEl.textContent = 'No models returned; using built-in Flash defaults.';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `Could not refresh live list: ${err.message}`;
    if (interactive) showToast(err.message, { type: 'error' });
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openSettingsModal() {
  const keyInput = document.getElementById('input-gemini-key');
  const garminKeyInput = document.getElementById('input-garmin-key');
  const garminRegionSelect = document.getElementById('select-garmin-region');
  const exerciseModeSelect = document.getElementById('select-exercise-mode');
  const currentModel = state.settings.geminiModel || DEFAULT_GEMINI_MODEL;

  if (keyInput) keyInput.value = state.settings.geminiApiKey || '';
  if (garminKeyInput) garminKeyInput.value = state.settings.garminApiKey || '';
  if (garminRegionSelect) garminRegionSelect.value = state.settings.garminRegion || 'com';
  if (exerciseModeSelect) exerciseModeSelect.value = state.settings.exerciseCalorieMode || 'add_active';
  renderModelOptions(GEMINI_MODELS, currentModel);

  updateInstallUI();
  document.getElementById('settings-modal-backdrop')?.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  if (state.settings.geminiApiKey?.trim() && state.isOnline) {
    refreshLiveModels({ interactive: false });
  }
}

function closeSettingsModal() {
  document.getElementById('settings-modal-backdrop')?.classList.add('hidden');
  document.body.style.overflow = '';
}

function setupOnboardingModal() {
  const backdrop = document.getElementById('onboarding-modal-backdrop');
  const closeOnboarding = () => {
    setSettings({ onboardingDone: true });
    backdrop?.classList.add('hidden');
  };

  document.getElementById('btn-onboarding-customize')?.addEventListener('click', () => {
    closeOnboarding();
    hydrateGoalsFormFromState();
    setActiveView('goals');
  });

  document.getElementById('btn-onboarding-demo')?.addEventListener('click', () => {
    closeOnboarding();
    showToast('Ready! All data stays on this device.', { type: 'success' });
  });
}
