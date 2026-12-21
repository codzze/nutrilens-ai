/**
 * NutriLens AI — 100% Local Application State Store (localStorage)
 * All user profile, goals, and meal logs stay strictly on-device.
 */

import {
  STORAGE_KEYS,
  DEFAULT_GEMINI_MODEL,
  DEPRECATED_MODEL_MIGRATIONS,
  DEFAULT_PROFILE,
  STATIC_CONFIG,
  getLocalDateKey
} from './config.js';
import { calculateTargets } from './calculator.js';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('localStorage write failed (quota or private mode):', err);
  }
}

const persistedState = readJson(STORAGE_KEYS.STATE, {});
const persistedSettings = readJson(STORAGE_KEYS.SETTINGS, {});

const initialProfile = {
  ...DEFAULT_PROFILE,
  ...(persistedState.profile || {}),
  macroSplit: {
    ...DEFAULT_PROFILE.macroSplit,
    ...(persistedState.profile?.macroSplit || {})
  }
};

const rawSavedModel = persistedSettings.geminiModel || DEFAULT_GEMINI_MODEL;
const migratedModel = DEPRECATED_MODEL_MIGRATIONS[rawSavedModel] || rawSavedModel;

export const state = {
  activeView: 'dashboard',
  selectedDate: getLocalDateKey(),
  profile: initialProfile,
  targets: calculateTargets(initialProfile),
  mealsByDate: persistedState.mealsByDate || {},
  activityByDate: persistedState.activityByDate || {},
  settings: {
    geminiApiKey: persistedSettings.geminiApiKey || STATIC_CONFIG.geminiApiKey || '',
    geminiModel: migratedModel,
    garminApiKey: persistedSettings.garminApiKey || '',
    garminRegion: persistedSettings.garminRegion || 'com',
    exerciseCalorieMode: persistedSettings.exerciseCalorieMode || 'add_active',
    theme: persistedSettings.theme || 'dark',
    onboardingDone: Boolean(persistedSettings.onboardingDone)
  },
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true
};

// Persist automatic migration off deprecated models immediately
if (persistedSettings.geminiModel && persistedSettings.geminiModel !== migratedModel) {
  writeJson(STORAGE_KEYS.SETTINGS, state.settings);
}

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(reason = 'update') {
  for (const fn of listeners) {
    try {
      fn(state, reason);
    } catch (err) {
      console.error('State listener error:', err);
    }
  }
}

export function persistData() {
  writeJson(STORAGE_KEYS.STATE, {
    profile: state.profile,
    mealsByDate: state.mealsByDate,
    activityByDate: state.activityByDate
  });
}

export function persistSettings() {
  writeJson(STORAGE_KEYS.SETTINGS, state.settings);
}

export function setProfile(nextProfile, { silent = false } = {}) {
  state.profile = {
    ...state.profile,
    ...nextProfile,
    macroSplit: {
      ...state.profile.macroSplit,
      ...(nextProfile.macroSplit || {})
    }
  };
  state.targets = calculateTargets(state.profile);
  persistData();
  if (!silent) notify('profile');
}

export function setSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  persistSettings();
  notify('settings');
}

export function setSelectedDate(dateKey) {
  state.selectedDate = dateKey;
  notify('date');
}

export function setActiveView(viewName) {
  state.activeView = viewName;
  notify('view');
}

export function getMealsForDate(dateKey = state.selectedDate) {
  return state.mealsByDate[dateKey] || [];
}

export function addMealEntry(dateKey, meal) {
  const list = [...getMealsForDate(dateKey), meal];
  state.mealsByDate[dateKey] = list;
  persistData();
  notify('meals');
  return list;
}

export function removeMealEntry(dateKey, mealId) {
  const existing = getMealsForDate(dateKey);
  const removed = existing.find((m) => m.id === mealId) || null;
  const list = existing.filter((m) => m.id !== mealId);
  state.mealsByDate[dateKey] = list;
  persistData();
  notify('meals');
  return { removed, list };
}

export function getActivityForDate(dateKey = state.selectedDate) {
  return state.activityByDate[dateKey] || null;
}

export function setActivityForDate(dateKey, activity) {
  if (!activity || (Number(activity.activeCalories || 0) <= 0 && Number(activity.totalCalories || 0) <= 0 && Number(activity.steps || 0) <= 0)) {
    delete state.activityByDate[dateKey];
  } else {
    state.activityByDate[dateKey] = activity;
  }
  persistData();
  notify('activity');
}

export function setOnlineStatus(isOnline) {
  state.isOnline = isOnline;
  notify('network');
}

export function exportAppData() {
  return JSON.stringify(
    {
      app: 'NutriLens AI',
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      mealsByDate: state.mealsByDate,
      activityByDate: state.activityByDate
    },
    null,
    2
  );
}

export function importAppData(jsonString) {
  const parsed = JSON.parse(jsonString);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }
  if (parsed.profile) {
    setProfile(parsed.profile, { silent: true });
  }
  if (parsed.mealsByDate && typeof parsed.mealsByDate === 'object') {
    state.mealsByDate = { ...state.mealsByDate, ...parsed.mealsByDate };
  }
  if (parsed.activityByDate && typeof parsed.activityByDate === 'object') {
    state.activityByDate = { ...state.activityByDate, ...parsed.activityByDate };
  }
  persistData();
  notify('import');
}
