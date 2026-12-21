/**
 * NutriLens AI — Mifflin-St Jeor TDEE & Macro Calculator
 */

const KCAL_PER_KG_FAT = 7700;

export function calculateBMR({ sex, age, heightCm, weightKg }) {
  const safeAge = Math.max(13, Math.min(100, Number(age) || 28));
  const safeHeight = Math.max(100, Math.min(250, Number(heightCm) || 175));
  const safeWeight = Math.max(30, Math.min(300, Number(weightKg) || 75));

  const base = 10 * safeWeight + 6.25 * safeHeight - 5 * safeAge;
  return Math.round(sex === 'female' ? base - 161 : base + 5);
}

export function calculateTargets(profile) {
  const bmr = calculateBMR(profile);
  const activity = Number(profile.activityFactor) || 1.55;
  const tdee = Math.round(bmr * activity);

  const deficit = Number(profile.deficitKcal ?? 500);
  const rawTarget =
    profile.customCalories && Number(profile.customCalories) >= 800
      ? Math.round(Number(profile.customCalories))
      : Math.max(1000, tdee - deficit);

  const dailyDelta = rawTarget - tdee; // negative = deficit
  const weeklyKgChange = (dailyDelta * 7) / KCAL_PER_KG_FAT;

  const minSafe = profile.sex === 'female' ? 1200 : 1500;
  const belowSafeMinimum = rawTarget < minSafe;

  const split = profile.macroSplit || { proteinPct: 30, carbsPct: 40, fatPct: 30 };
  const proteinG = Math.round((rawTarget * (split.proteinPct / 100)) / 4);
  const carbsG = Math.round((rawTarget * (split.carbsPct / 100)) / 4);
  const fatG = Math.round((rawTarget * (split.fatPct / 100)) / 9);

  return {
    bmr,
    tdee,
    dailyCalories: rawTarget,
    dailyDelta,
    weeklyKgChange,
    belowSafeMinimum,
    proteinG,
    carbsG,
    fatG
  };
}

/**
 * Rebalances P/C/F percentages so they always add up to exactly 100%.
 */
export function rebalanceMacros(changedKey, newValue, current) {
  const val = Math.max(10, Math.min(70, Math.round(Number(newValue) || 30)));
  const keys = ['proteinPct', 'carbsPct', 'fatPct'];
  const others = keys.filter((k) => k !== changedKey);

  const next = { ...current, [changedKey]: val };
  const remaining = 100 - val;
  const otherSum = current[others[0]] + current[others[1]];

  if (otherSum <= 0) {
    next[others[0]] = Math.floor(remaining / 2);
    next[others[1]] = remaining - next[others[0]];
  } else {
    const firstShare = Math.round((current[others[0]] / otherSum) * remaining);
    next[others[0]] = Math.max(5, Math.min(remaining - 5, firstShare));
    next[others[1]] = remaining - next[others[0]];
  }

  return next;
}

/**
 * Sums daily totals from an array of meal entries.
 */
export function computeDailyTotals(entries = []) {
  return entries.reduce(
    (acc, meal) => {
      acc.calories += Math.round(Number(meal.total_calories) || 0);
      acc.protein_g += Math.round(Number(meal.total_protein_g) || 0);
      acc.carbs_g += Math.round(Number(meal.total_carbs_g) || 0);
      acc.fat_g += Math.round(Number(meal.total_fat_g) || 0);
      return acc;
    },
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );
}

/**
 * Projects weekly weight change (kg/wk) based on actual vs TDEE or planned deficit.
 */
export function projectWeeklyWeightChange(dailyCaloriesVsTdee) {
  return (dailyCaloriesVsTdee * 7) / KCAL_PER_KG_FAT;
}

/**
 * Computes the effective daily calorie target & burn for a specific date after
 * factoring in Garmin or manually logged exercise/active calories.
 *
 * Modes:
 * - 'add_active': adds 100% of active/exercise calories to base target
 * - 'add_half_active': adds 50% of active/exercise calories (conservative fat-loss mode)
 * - 'garmin_total': uses Garmin total daily burn (BMR + active) minus configured deficit
 *   (falls back to 'add_active' if only manual exercise kcal is logged without Garmin BMR)
 */
export function computeEffectiveDayBudget(targets, profile, dayActivity = null, mode = 'add_active') {
  const activeCalories = Math.max(0, Math.round(Number(dayActivity?.activeCalories) || 0));
  const bmrCalories = Math.max(0, Math.round(Number(dayActivity?.bmrCalories) || 0));
  const totalGarminBurn = Math.max(0, Math.round(Number(dayActivity?.totalCalories) || 0));
  const steps = Math.max(0, Math.round(Number(dayActivity?.steps) || 0));
  const source = dayActivity?.source || null;

  let effectiveTdee = targets.tdee;
  let effectiveTarget = targets.dailyCalories;
  let exerciseCredit = 0;

  if (mode === 'garmin_total' && source === 'garmin' && totalGarminBurn >= 800) {
    const deficit = Math.max(0, Number(profile?.deficitKcal ?? 500));
    effectiveTdee = totalGarminBurn;
    effectiveTarget = Math.max(1000, totalGarminBurn - deficit);
    exerciseCredit = effectiveTarget - targets.dailyCalories;
  } else if (activeCalories > 0) {
    const multiplier = mode === 'add_half_active' ? 0.5 : 1;
    exerciseCredit = Math.round(activeCalories * multiplier);
    effectiveTdee = targets.tdee + activeCalories;
    effectiveTarget = targets.dailyCalories + exerciseCredit;
  }

  return {
    effectiveTdee,
    effectiveTarget,
    exerciseCredit,
    activeCalories,
    bmrCalories,
    totalGarminBurn,
    steps,
    source,
    dailyDelta: effectiveTarget - effectiveTdee
  };
}
