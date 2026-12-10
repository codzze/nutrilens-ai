/**
 * NutriLens AI — Configuration, Defaults & Utilities (100% Local Data)
 */

export const STORAGE_KEYS = {
  STATE: 'nutrilens_state_v1',
  SETTINGS: 'nutrilens_settings_v1'
};

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export const GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Recommended)' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Fastest)' },
  { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Fallback)' }
];

export const MEAL_CATEGORIES = [
  { id: 'breakfast', label: 'Breakfast', icon: '🌅' },
  { id: 'lunch', label: 'Lunch', icon: '🥗' },
  { id: 'dinner', label: 'Dinner', icon: '🍽️' },
  { id: 'snacks', label: 'Snacks', icon: '🍎' }
];

/**
 * Optional static defaults for self-hosted deployments.
 * Leave blank to configure via the in-app Settings modal (saved locally).
 */
export const STATIC_CONFIG = {
  geminiApiKey: ''
};

export const DEFAULT_PROFILE = {
  sex: 'male',
  age: 28,
  heightCm: 175,
  weightKg: 78,
  activityFactor: 1.55,
  deficitKcal: 500,
  customCalories: null,
  macroSplit: {
    proteinPct: 30,
    carbsPct: 40,
    fatPct: 30
  }
};

/**
 * Returns YYYY-MM-DD in the user's local timezone.
 */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return getLocalDateKey(dt);
}

export function formatShortDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function inferMealCategory(date = new Date()) {
  const h = date.getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snacks';
}

export function generateId(prefix = 'meal') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
