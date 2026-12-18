/**
 * NutriLens AI — Gemini Multimodal Food Analyzer & Client-Side Image Compressor
 */

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Compresses and resizes an image File on an HTML5 <canvas>
 * (max width 1024px, JPEG 0.8 quality) plus generates a small thumbnail for logs.
 */
export async function compressImageFile(file, { maxWidth = 1024, quality = 0.8 } = {}) {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);

  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  const scale = origWidth > maxWidth ? maxWidth / origWidth : 1;

  const targetWidth = Math.max(1, Math.round(origWidth * scale));
  const targetHeight = Math.max(1, Math.round(origHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = compressedDataUrl.split(',')[1];
  const compressedBytes = Math.round((base64.length * 3) / 4);

  // Lightweight thumbnail (max 144px) for compact localStorage meal log cards
  const thumbScale = Math.min(1, 144 / Math.max(origWidth, origHeight));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(origWidth * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(origHeight * thumbScale));
  const tctx = thumbCanvas.getContext('2d');
  tctx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);

  return {
    dataUrl: compressedDataUrl,
    base64,
    mimeType: 'image/jpeg',
    thumbnailDataUrl,
    width: targetWidth,
    height: targetHeight,
    originalBytes: file.size,
    compressedBytes
  };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image.'));
    img.src = src;
  });
}

const NUTRITION_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          estimated_portion: { type: 'STRING' },
          calories: { type: 'NUMBER' },
          protein_g: { type: 'NUMBER' },
          carbs_g: { type: 'NUMBER' },
          fat_g: { type: 'NUMBER' }
        },
        required: ['name', 'estimated_portion', 'calories', 'protein_g', 'carbs_g', 'fat_g']
      }
    },
    total_calories: { type: 'NUMBER' },
    total_protein_g: { type: 'NUMBER' },
    total_carbs_g: { type: 'NUMBER' },
    total_fat_g: { type: 'NUMBER' },
    confidence: {
      type: 'STRING',
      enum: ['high', 'medium', 'low']
    },
    deficit_tip: { type: 'STRING' }
  },
  required: [
    'items',
    'total_calories',
    'total_protein_g',
    'total_carbs_g',
    'total_fat_g',
    'confidence',
    'deficit_tip'
  ]
};

/**
 * Fetches live generateContent-capable Gemini models available for the user's API key.
 */
export async function fetchAvailableGeminiModels(apiKey) {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error('Paste your Gemini API key first to load live models.');
  }

  const res = await fetch(
    `${GEMINI_API_BASE}?key=${encodeURIComponent(trimmedKey)}&pageSize=100`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Failed to load models (HTTP ${res.status}).`);
  }

  const excludePattern = /(embedding|imagen|veo|aqa|tts|audio|live|robotics|computer-use|deep-research)/i;
  const models = (data.models || [])
    .filter((m) => {
      const methods = m.supportedGenerationMethods || [];
      const id = (m.name || '').replace(/^models\//, '');
      return (
        methods.includes('generateContent') &&
        /^gemini-/i.test(id) &&
        !excludePattern.test(id)
      );
    })
    .map((m) => {
      const id = (m.name || '').replace(/^models\//, '');
      const display = m.displayName ? `${id} — ${m.displayName}` : id;
      return { id, label: display };
    });

  // Sort Flash models first, newest versions highest
  const score = (id) => {
    let s = 0;
    if (/flash/i.test(id)) s += 100;
    if (/latest/i.test(id)) s += 12;
    if (/lite/i.test(id)) s -= 2;
    if (/exp|preview/i.test(id)) s -= 15;
    const ver = id.match(/gemini-(\d+(?:\.\d+)?)/i);
    if (ver) s += parseFloat(ver[1]) * 25;
    return s;
  };

  models.sort((a, b) => score(b.id) - score(a.id));
  return models;
}

/**
 * Calls Gemini REST generateContent with structured JSON output using a Gemini API key.
 */
export async function analyzeFoodWithGemini({
  apiKey = '',
  model = 'gemini-3.8-flash',
  imageBase64 = null,
  mimeType = 'image/jpeg',
  note = '',
  mealCategory = 'lunch',
  remainingCalories = null
}) {
  const trimmedKey = (apiKey || '').trim();

  if (!trimmedKey) {
    throw new Error('Missing Gemini API key. Open Settings to paste your free Gemini API key.');
  }

  if (!imageBase64 && !note.trim()) {
    throw new Error('Please capture a food photo or enter a meal description first.');
  }

  const contextLines = [
    'You are NutriLens AI, a registered dietitian and precise food nutrition estimator.',
    'Analyze the meal provided (photo and/or user text note) and break it down into distinct food items with realistic portion sizes and accurate USDA/regional nutritional values.',
    `Meal slot: ${mealCategory}.`,
    remainingCalories !== null
      ? `User remaining daily calorie budget before this meal: ${Math.round(remainingCalories)} kcal.`
      : '',
    note.trim() ? `User note (trust explicit weights/quantities given here): "${note.trim()}"` : '',
    'Rules:',
    '- Return valid JSON matching the exact schema.',
    '- Include visible cooking oils, sauces, ghee, dressings, or beverages if present or mentioned.',
    '- Set confidence to "high" when items and portions are clear, "medium" when some estimation is required, or "low" when ambiguous.',
    '- Provide one concise, encouraging, actionable `deficit_tip` (max 22 words) tailored to this meal for staying in a calorie deficit.'
  ]
    .filter(Boolean)
    .join('\n');

  const parts = [{ text: contextLines }];
  if (imageBase64) {
    parts.push({
      inline_data: {
        mime_type: mimeType,
        data: imageBase64
      }
    });
  }

  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: NUTRITION_RESPONSE_SCHEMA
      }
    })
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiMsg = payload?.error?.message || `HTTP ${response.status}`;
    if (response.status === 404) {
      throw new Error(
        `Model "${model}" is unavailable or deprecated. Open Settings and tap "Refresh live models" or switch to gemini-flash-latest.`
      );
    }
    if (response.status === 429) {
      throw new Error(`Free-tier rate limit reached for ${model}. Try switching to gemini-3.5-flash-lite in Settings.`);
    }
    if (response.status === 400 || response.status === 403) {
      throw new Error(`Gemini API rejected the request: ${apiMsg}`);
    }
    throw new Error(`Gemini analysis failed: ${apiMsg}`);
  }

  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini returned an empty response. Please try a clearer photo or note.');
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned);
  return sanitizeAnalysisResult(parsed);
}

/**
 * Normalizes and recalculates totals so UI always receives clean numeric fields.
 */
export function sanitizeAnalysisResult(raw) {
  const items = Array.isArray(raw?.items)
    ? raw.items.map((item) => ({
        name: String(item.name || 'Food item').trim(),
        estimated_portion: String(item.estimated_portion || '1 serving').trim(),
        calories: Math.max(0, Math.round(Number(item.calories) || 0)),
        protein_g: Math.max(0, Math.round((Number(item.protein_g) || 0) * 10) / 10),
        carbs_g: Math.max(0, Math.round((Number(item.carbs_g) || 0) * 10) / 10),
        fat_g: Math.max(0, Math.round((Number(item.fat_g) || 0) * 10) / 10)
      }))
    : [];

  const totals = items.reduce(
    (acc, it) => {
      acc.total_calories += it.calories;
      acc.total_protein_g += it.protein_g;
      acc.total_carbs_g += it.carbs_g;
      acc.total_fat_g += it.fat_g;
      return acc;
    },
    { total_calories: 0, total_protein_g: 0, total_carbs_g: 0, total_fat_g: 0 }
  );

  const confidence = ['high', 'medium', 'low'].includes(String(raw?.confidence).toLowerCase())
    ? String(raw.confidence).toLowerCase()
    : 'medium';

  return {
    items,
    total_calories: Math.round(totals.total_calories),
    total_protein_g: Math.round(totals.total_protein_g * 10) / 10,
    total_carbs_g: Math.round(totals.total_carbs_g * 10) / 10,
    total_fat_g: Math.round(totals.total_fat_g * 10) / 10,
    confidence,
    deficit_tip:
      String(raw?.deficit_tip || '').trim() ||
      'Pair this meal with leafy greens or sparkling water to stay full in your deficit.'
  };
}

/**
 * Realistic offline/demo analyzer so users can test the Review Sheet & logging
 * before pasting a Gemini API key.
 */
export function generateDemoAnalysis(note = '') {
  const lower = note.toLowerCase();

  if (lower.includes('chicken') || lower.includes('rice')) {
    return sanitizeAnalysisResult({
      items: [
        { name: 'Grilled Chicken Breast', estimated_portion: '150g cooked', calories: 248, protein_g: 46, carbs_g: 0, fat_g: 5.4 },
        { name: 'Steamed Jasmine Rice', estimated_portion: '1 cup (158g)', calories: 205, protein_g: 4.2, carbs_g: 45, fat_g: 0.4 },
        { name: 'Steamed Broccoli Florets', estimated_portion: '1 cup (90g)', calories: 31, protein_g: 2.5, carbs_g: 6, fat_g: 0.3 }
      ],
      confidence: 'high',
      deficit_tip: 'Great lean protein anchor! Swap half the rice for extra broccoli if you need an extra 100 kcal buffer tonight.'
    });
  }

  if (lower.includes('egg') || lower.includes('toast') || lower.includes('avocado')) {
    return sanitizeAnalysisResult({
      items: [
        { name: 'Boiled Eggs', estimated_portion: '2 large eggs', calories: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6 },
        { name: 'Sourdough Toast', estimated_portion: '2 medium slices', calories: 220, protein_g: 8, carbs_g: 42, fat_g: 1.5 },
        { name: 'Fresh Avocado', estimated_portion: '1/2 medium (75g)', calories: 120, protein_g: 1.5, carbs_g: 6.4, fat_g: 11 }
      ],
      confidence: 'high',
      deficit_tip: 'Add 100g egg whites alongside the two whole eggs to boost satiety protein without adding extra fat calories.'
    });
  }

  // Default signature paneer & roti demo
  return sanitizeAnalysisResult({
    items: [
      { name: 'Paneer Bhurji (Cottage Cheese)', estimated_portion: '200g cooked', calories: 530, protein_g: 36, carbs_g: 8, fat_g: 40 },
      { name: 'Whole Wheat Roti', estimated_portion: '2 medium rotis', calories: 210, protein_g: 7, carbs_g: 42, fat_g: 1.8 },
      { name: 'Clarified Butter (Ghee)', estimated_portion: '1 tsp (5g)', calories: 45, protein_g: 0, carbs_g: 0, fat_g: 5 }
    ],
    confidence: 'high',
    deficit_tip: 'High in protein! Using low-fat paneer or skipping the extra tsp of ghee can easily save 120–180 kcal.'
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
