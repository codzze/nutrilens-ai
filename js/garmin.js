/**
 * NutriLens AI — Garmin Connect Personal API Client
 *
 * Syncs daily active calories, BMR/total burn, and step counts through the
 * stateless `/api/garmin` Vercel proxy and stores results locally on-device.
 */

export async function syncGarminDailySummary({ apiKey, date, region = 'com' }) {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error('Add your Garmin Personal API Key in Settings first.');
  }

  const response = await fetch('./api/garmin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: trimmedKey,
      date,
      region: region === 'cn' ? 'cn' : 'com'
    })
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Garmin sync proxy (/api/garmin) is only available on the deployed Vercel app (not plain python http.server). You can still log exercise calories manually.'
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `Garmin sync failed (HTTP ${response.status}).`);
  }

  return data;
}
