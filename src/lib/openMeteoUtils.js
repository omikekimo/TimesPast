// src/lib/openMeteoUtils.js
// Functions that call the Open-Meteo ERA5 historical weather archive.
// Architecture rule: ALL Open-Meteo API calls live here — not in wikidataUtils or other lib files.
//
// ERA5 reanalysis data: global coverage, hourly resolution, free, no API key required.
// Available from 1940-01-01 to approximately 5 days before today.
// Docs: https://open-meteo.com/en/docs/historical-weather-api
//
// IMPORTANT: The archive endpoint (archive-api.open-meteo.com) does NOT support
// comma-separated multi-location requests. Each grid point needs its own individual
// request. Requests are sent sequentially with a short delay to avoid rate limits.

const OPEN_METEO_ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';

// ── Grid configuration ────────────────────────────────────────────────────────
// 3×3 = 9 grid points, spaced GRID_STEP_DEGREES apart, centred on the tracked location.
// At European latitudes GRID_STEP_DEGREES=1 covers roughly:
//   East-West:   3 points × 1° × ~70 km/° ≈ 140 km
//   North-South: 3 points × 1° × 111 km/° ≈ 222 km
// Keeping the grid tight reduces API calls (9 instead of 25) and avoids rate limits.

const GRID_DIMENSION    = 3;   // rows and columns
const GRID_STEP_DEGREES = 1;   // degrees between adjacent grid points

// ERA5 date-range limits
const ERA5_FIRST_YEAR = 1940;
const ERA5_MAX_YEARS  = 5;

// Delay between individual grid-point requests.
// 300 ms × 9 points = 2.7 s of overhead — polite to Open-Meteo's free tier.
const REQUEST_DELAY_MS = 300;

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Build a 3×3 array of { lat, lng } objects centred on (centerLat, centerLng).
 * Ordered top-left to bottom-right (descending latitude, ascending longitude).
 */
function buildGridPoints(centerLat, centerLng) {
  const halfExtent = Math.floor(GRID_DIMENSION / 2) * GRID_STEP_DEGREES; // 1 × 1 = 1°
  const points = [];
  for (let rowOffset = halfExtent; rowOffset >= -halfExtent; rowOffset -= GRID_STEP_DEGREES) {
    for (let colOffset = -halfExtent; colOffset <= halfExtent; colOffset += GRID_STEP_DEGREES) {
      const lat    = Math.max(-90, Math.min(90, parseFloat((centerLat + rowOffset).toFixed(4))));
      const rawLng = centerLng + colOffset;
      const lng    = parseFloat((((rawLng + 180) % 360 + 360) % 360 - 180).toFixed(4));
      points.push({ lat, lng });
    }
  }
  return points; // always 9 points for a 3×3 grid
}

/** Pause for the given number of milliseconds. */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Fetch ERA5 hourly data for a single grid point.
 * Logs progress, retries once on HTTP 429 (rate-limited) after a 2-second pause.
 * Throws on network or unrecoverable HTTP error.
 */
async function fetchSinglePointHourly(lat, lng, startDate, endDate) {
  const url = [
    OPEN_METEO_ARCHIVE_URL,
    `?latitude=${lat}&longitude=${lng}`,
    `&start_date=${startDate}&end_date=${endDate}`,
    '&hourly=temperature_2m,precipitation,windspeed_10m',
    '&timezone=UTC',
  ].join('');

  console.log(`[ERA5] → fetching (${lat}, ${lng})  ${startDate} → ${endDate}`);
  const t0 = Date.now();

  let response = await fetch(url);

  // One automatic retry on 429 (rate-limited)
  if (response.status === 429) {
    console.warn(`[ERA5] rate-limited (429) at (${lat}, ${lng}) — waiting 2 s then retrying`);
    await sleep(2000);
    response = await fetch(url);
  }

  if (!response.ok) {
    throw new Error(`Open-Meteo archive HTTP ${response.status} for (${lat}, ${lng})`);
  }

  const data  = await response.json();
  const hours = data.hourly?.time?.length ?? 0;
  console.log(`[ERA5] ✓ (${lat}, ${lng}) — ${hours} hourly records in ${Date.now() - t0} ms`);
  return data.hourly;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Derive the ERA5 start and end date strings from the current timeline window.
 * Clamps to the ERA5 archive's availability (1940 onwards) and caps the range
 * at ERA5_MAX_YEARS so each grid-point request stays a manageable size.
 *
 * This lives here — not in the UI component — so CLI tools and future layers
 * can call the same logic without going through React.
 *
 * @param {{ start: number, end: number }} timeRange  — from the timeline slider
 * @returns {{ startDate: string, endDate: string }}  — "YYYY-MM-DD" strings
 */
export function deriveERA5DateRange(timeRange) {
  const thisYear        = new Date().getFullYear();
  const rawEndYear      = Math.min(thisYear, Math.floor(timeRange?.end   ?? thisYear));
  const rawStartYear    = Math.max(ERA5_FIRST_YEAR, Math.floor(timeRange?.start ?? ERA5_FIRST_YEAR));
  const clampedStart    = Math.max(rawStartYear, rawEndYear - ERA5_MAX_YEARS);
  const startDate       = `${clampedStart}-01-01`;
  const endDate         = rawEndYear >= thisYear
    ? new Date().toISOString().split('T')[0]   // today
    : `${rawEndYear}-12-31`;
  return { startDate, endDate };
}

/**
 * Fetch ERA5 hourly weather data for a 3×3 grid centred on the given location.
 *
 * Sends one request per grid point sequentially with a short delay between each.
 * The archive endpoint does NOT support comma-separated multi-location URLs,
 * so individual calls are required. Keeping the date range short (days to months)
 * makes each response tiny and each request fast.
 *
 * @param {number}   centerLat            - Latitude of the tracked location
 * @param {number}   centerLng            - Longitude of the tracked location
 * @param {string}   startDate            - ISO date string "YYYY-MM-DD"
 * @param {string}   endDate              - ISO date string "YYYY-MM-DD"
 * @param {Object}   options
 * @param {Function} [options.onProgress] - Called with (loaded, total) as individual points finish
 * @returns {Promise<Array>} 9-item array of { lat, lng, hourly }
 *   where hourly = { time[], temperature_2m[], precipitation[], windspeed_10m[] }
 */
export async function fetchGridHourlyWeather(centerLat, centerLng, startDate, endDate, { onProgress } = {}) {
  const gridPoints  = buildGridPoints(centerLat, centerLng);
  const totalPoints = gridPoints.length;
  const results     = [];

  console.log(`[ERA5] starting ${totalPoints}-point grid fetch centred on (${centerLat}, ${centerLng})`);
  console.log(`[ERA5] date range: ${startDate} → ${endDate}`);
  console.log('[ERA5] grid points:', gridPoints.map(p => `(${p.lat}, ${p.lng})`).join('  '));
  const t0 = Date.now();

  for (let i = 0; i < gridPoints.length; i++) {
    const { lat, lng } = gridPoints[i];

    // Polite delay before every request except the very first
    if (i > 0) await sleep(REQUEST_DELAY_MS);

    try {
      const hourly = await fetchSinglePointHourly(lat, lng, startDate, endDate);
      results.push({ lat, lng, hourly });
    } catch (err) {
      console.error(`[ERA5] ✗ failed at point ${i + 1}/${totalPoints} (${lat}, ${lng}):`, err.message);
      throw err;
    }

    onProgress?.(i + 1, totalPoints);
    console.log(`[ERA5] progress: ${i + 1}/${totalPoints} points done`);
  }

  console.log(`[ERA5] all ${totalPoints} points fetched in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return results;
}
