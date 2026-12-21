/**
 * NutriLens AI — Stateless Garmin Connect Personal API Proxy (Vercel Function)
 *
 * Forwards the user's Garmin Personal API Key to Garmin's official Personal API
 * (`personal.connectapi.garmin.com`) so the browser isn't blocked by CORS.
 * Zero storage, zero logging of credentials — returns only that day's calorie & step totals.
 */

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function extractBearerToken(tokenPayload, rawText) {
  if (typeof tokenPayload === 'string' && tokenPayload.trim()) {
    return tokenPayload.trim();
  }
  const candidate =
    tokenPayload?.accessToken ||
    tokenPayload?.access_token ||
    tokenPayload?.token ||
    tokenPayload?.jwt ||
    tokenPayload?.data?.accessToken ||
    tokenPayload?.data?.token;
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  const cleanedRaw = (rawText || '').trim().replace(/^"|"$/g, '');
  return cleanedRaw || null;
}

function parseDailySummary(payload, dateKey) {
  let summary = payload;
  if (Array.isArray(payload)) {
    summary =
      payload.find((row) => (row?.calendarDate || row?.calendar_date) === dateKey) ||
      payload[0] ||
      {};
  } else if (Array.isArray(payload?.dailySummaries)) {
    summary =
      payload.dailySummaries.find((row) => (row?.calendarDate || row?.calendar_date) === dateKey) ||
      payload.dailySummaries[0] ||
      {};
  }

  const activeCalories = Math.max(
    0,
    Math.round(
      Number(
        summary?.activeKilocalories ??
          summary?.active_kilocalories ??
          summary?.activeCalories ??
          0
      ) || 0
    )
  );

  const bmrCalories = Math.max(
    0,
    Math.round(
      Number(
        summary?.bmrKilocalories ??
          summary?.bmr_kilocalories ??
          summary?.bmrCalories ??
          0
      ) || 0
    )
  );

  const rawTotal = Number(
    summary?.totalKilocalories ??
      summary?.total_kilocalories ??
      summary?.totalCalories ??
      0
  );
  const totalCalories =
    rawTotal > 0 ? Math.round(rawTotal) : activeCalories + bmrCalories;

  const steps = Math.max(
    0,
    Math.round(Number(summary?.totalSteps ?? summary?.total_steps ?? summary?.steps ?? 0) || 0)
  );

  const distanceMeters = Math.max(
    0,
    Math.round(
      Number(
        summary?.totalDistanceMeters ??
          summary?.total_distance_meters ??
          summary?.distanceInMeters ??
          0
      ) || 0
    )
  );

  return {
    date: summary?.calendarDate || summary?.calendar_date || dateKey,
    activeCalories,
    bmrCalories,
    totalCalories,
    steps,
    distanceMeters,
    source: 'garmin',
    syncedAt: new Date().toISOString()
  };
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    const apiKey = String(body?.apiKey || '').trim();
    const date = String(body?.date || '').trim();
    const region = body?.region === 'cn' ? 'cn' : 'com';

    if (!apiKey) {
      return jsonResponse({ error: 'Missing Garmin Personal API Key.' }, 400);
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return jsonResponse({ error: 'Invalid date format. Expected YYYY-MM-DD.' }, 400);
    }

    const baseUrl = `https://personal.connectapi.garmin.${region}`;

    // Step 1: Exchange Garmin Personal API Key for a short-lived Bearer token.
    // Note: Garmin's token endpoint produces `text/plain` (raw JWT) or JSON, so sending
    // strict `Accept: application/json` triggers HTTP 406 NotAcceptableException.
    const tokenUrl = `${baseUrl}/personalapitoken-service/personal-api/personal-api-key/token`;
    let tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: `ApiKey ${apiKey}`,
        Accept: 'text/plain, application/json, */*'
      }
    });

    if (tokenRes.status === 406) {
      tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          Authorization: `ApiKey ${apiKey}`,
          Accept: '*/*'
        }
      });
    }

    const tokenRaw = await tokenRes.text();
    let tokenJson = null;
    try {
      tokenJson = JSON.parse(tokenRaw);
    } catch {
      // Expected when Garmin returns raw text/plain JWT token
    }

    if (!tokenRes.ok) {
      const msg =
        tokenJson?.message ||
        tokenJson?.error ||
        (tokenRaw && tokenRaw.length < 240 ? tokenRaw.trim() : '') ||
        `Garmin token exchange failed (HTTP ${tokenRes.status}).`;
      console.error(
        'Garmin token exchange error:',
        tokenRes.status,
        tokenRes.headers.get('content-type') || ''
      );
      return jsonResponse(
        {
          error:
            tokenRes.status === 401 || tokenRes.status === 403
              ? 'Garmin rejected the Personal API Key. Verify it is active in Garmin Connect Web → Account Settings → Personal API Key.'
              : msg
        },
        tokenRes.status === 401 || tokenRes.status === 403 ? 401 : 502
      );
    }

    const bearer = extractBearerToken(tokenJson, tokenRaw);
    if (!bearer) {
      console.error('Garmin token response missing access token');
      return jsonResponse({ error: 'Garmin did not return a valid access token.' }, 502);
    }

    // Step 2: Fetch daily user summary (activeKilocalories, bmrKilocalories, steps)
    const fetchSummary = async (url) => {
      let res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: 'application/json, text/plain, */*'
        }
      });
      if (res.status === 406) {
        res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${bearer}`,
            Accept: '*/*'
          }
        });
      }
      return res;
    };

    let summaryRes = await fetchSummary(
      `${baseUrl}/usersummary-service/usersummary/daily?calendarDate=${encodeURIComponent(date)}`
    );

    // Fallback to v2 dailysummaries endpoint if daily returns 404/400
    if (!summaryRes.ok && (summaryRes.status === 404 || summaryRes.status === 400)) {
      summaryRes = await fetchSummary(
        `${baseUrl}/usersummary-service/v2/dailysummaries?startDate=${encodeURIComponent(date)}&endDate=${encodeURIComponent(date)}`
      );
    }

    const summaryText = await summaryRes.text();
    let summaryData = null;
    try {
      summaryData = JSON.parse(summaryText);
    } catch {
      // non-JSON error body
    }

    if (!summaryRes.ok || !summaryData) {
      const msg =
        summaryData?.message ||
        summaryData?.error ||
        `Garmin summary failed (HTTP ${summaryRes.status}).`;
      console.error(
        'Garmin summary fetch error:',
        summaryRes.status,
        summaryRes.headers.get('content-type') || ''
      );
      return jsonResponse({ error: msg }, 502);
    }

    const parsed = parseDailySummary(summaryData, date);
    return jsonResponse(parsed, 200);
  } catch (err) {
    console.error('Garmin proxy unexpected error:', err);
    return jsonResponse(
      { error: 'Unable to reach Garmin Connect Personal API right now.' },
      502
    );
  }
}
