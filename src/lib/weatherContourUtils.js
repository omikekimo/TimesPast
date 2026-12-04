// src/lib/weatherContourUtils.js
// Generates isoband contour polygons from ERA5 hourly grid data using Turf.js.
//
// Isobands are filled polygons between equal-value contour lines — the same
// technique used in printed weather atlases and TV weather maps. Each band
// represents a range of values (e.g. 10–15 °C). As pinDateTime changes, the
// per-point values are looked up in the raw hourly arrays and the polygon shapes
// morph accordingly — no maths, no averaging, just the nearest raw reading.
//
// Architecture rule: Turf.js processing lives here. Data fetching stays in openMeteoUtils.js.
// Architecture rule: This file does NOT call any external APIs.

import * as turf from '@turf/turf';

// ── Colour scales ─────────────────────────────────────────────────────────────
// Six shades per variable, lightest → darkest, so the base map shows through.
// Band 0 = lowest values (coolest / driest / calmest), band 5 = highest values.

const COLOUR_SCALES = {
  temperature: ['#fef9c3', '#fde68a', '#fbbf24', '#f97316', '#ef4444', '#b91c1c'],
  rain:        ['#dbeafe', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e3a8a', '#172554'],
  wind:        ['#f3e8ff', '#c4b5fd', '#8b5cf6', '#6d28d9', '#4c1d95', '#2e1065'],
};

// Which hourly array key each variable reads from the ERA5 response object
const HOURLY_KEY_FOR_VARIABLE = {
  temperature: 'temperature_2m',   // degrees Celsius
  rain:        'precipitation',     // mm per hour
  wind:        'windspeed_10m',     // km/h at 10 m
};

const NUM_BANDS = 6; // number of isoband intervals (= number of colours)

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Find the index in timeArray whose timestamp is nearest to targetDateTimeString.
 * Comparison is done in milliseconds so any ISO 8601 string works for both sides.
 *
 * @param {string[]} timeArray            - e.g. ["2021-01-01T00:00", "2021-01-01T01:00", ...]
 * @param {string}   targetDateTimeString - e.g. "2021-06-15T12:00"
 * @returns {number} Index of the nearest entry, or 0 if the array is empty
 */
function findNearestHourlyIndex(timeArray, targetDateTimeString) {
  if (!timeArray || timeArray.length === 0) return 0;
  const targetMs = new Date(targetDateTimeString).getTime();
  let nearestIndex    = 0;
  let nearestDistance = Infinity;
  for (let i = 0; i < timeArray.length; i++) {
    const distance = Math.abs(new Date(timeArray[i]).getTime() - targetMs);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex    = i;
    }
  }
  return nearestIndex;
}

/**
 * Compute evenly-spaced break thresholds across the FULL dataset range
 * for a given hourly variable — scanning all time steps across all 25 grid points.
 *
 * Using the full dataset range (not just the current-pin range) keeps the colour
 * scale stable as the pin moves — only the band shapes change, not the colour meaning.
 *
 * @param {Array}  gridPointsWithHourly - 25-item array of { lat, lng, hourly }
 * @param {string} hourlyKey            - e.g. "temperature_2m"
 * @returns {number[]|null} NUM_BANDS+1 threshold values, or null if data is insufficient
 */
function computeBreakThresholds(gridPointsWithHourly, hourlyKey) {
  let globalMin =  Infinity;
  let globalMax = -Infinity;

  for (const point of gridPointsWithHourly) {
    const values = point.hourly?.[hourlyKey];
    if (!values) continue;
    for (const value of values) {
      if (value != null && !isNaN(value)) {
        if (value < globalMin) globalMin = value;
        if (value > globalMax) globalMax = value;
      }
    }
  }

  if (!isFinite(globalMin) || !isFinite(globalMax) || globalMax <= globalMin) return null;

  const stepSize = (globalMax - globalMin) / NUM_BANDS;
  // NUM_BANDS + 1 thresholds define NUM_BANDS intervals (e.g. 7 thresholds → 6 bands)
  return Array.from({ length: NUM_BANDS + 1 }, (_, i) => globalMin + i * stepSize);
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Derive isoband contour polygons for all active variables at a given pinDateTime.
 *
 * For each active variable:
 *   1. Finds the hourly array index nearest to pinDateTime at each of the 25 grid points
 *   2. Reads the raw value at that index — no averaging, no maths
 *   3. Calls turf.isobands() to generate filled GeoJSON polygons between break thresholds
 *   4. Tags each polygon with its display colour and variable metadata
 *
 * @param {Array}  gridPointsWithHourly - 25-item array of { lat, lng, hourly } from fetchGridHourlyWeather
 * @param {Array}  activeVariables      - Subset of ['rain', 'wind', 'temperature'] to include
 * @param {string} pinDateTime          - ISO datetime string e.g. "2021-06-15T12:00"
 * @param {string} trackKey             - Identifier for this tracked location (used as a React key)
 * @returns {Array} Array of { variableName, trackKey, geojson, colourScale } objects
 */
export function deriveWeatherContours(gridPointsWithHourly, activeVariables, pinDateTime, trackKey) {
  const results = [];

  for (const variableName of activeVariables) {
    const hourlyKey  = HOURLY_KEY_FOR_VARIABLE[variableName];
    const colourScale = COLOUR_SCALES[variableName];
    if (!hourlyKey || !colourScale) continue;

    // Compute break thresholds from the full dataset range so colour scale stays stable
    const breakThresholds = computeBreakThresholds(gridPointsWithHourly, hourlyKey);
    if (!breakThresholds) continue;

    // For each grid point find the raw value at the timestamp nearest to pinDateTime
    const turfFeatures = gridPointsWithHourly.map(point => {
      const timeArray    = point.hourly?.time       ?? [];
      const valueArray   = point.hourly?.[hourlyKey] ?? [];
      const nearestIndex = findNearestHourlyIndex(timeArray, pinDateTime);
      const rawValue     = valueArray[nearestIndex] ?? breakThresholds[0];
      return turf.point([point.lng, point.lat], { value: rawValue });
    });

    const pointCollection = turf.featureCollection(turfFeatures);

    let bandPolygons;
    try {
      bandPolygons = turf.isobands(pointCollection, breakThresholds, { zProperty: 'value' });
    } catch (err) {
      console.warn(
        `[weatherContourUtils] turf.isobands failed for "${variableName}" in "${trackKey}" at ${pinDateTime}:`,
        err
      );
      continue;
    }

    if (!bandPolygons || bandPolygons.features.length === 0) continue;

    // Tag each polygon feature with its display colour and metadata for the Leaflet style function
    bandPolygons.features.forEach((feature, bandIndex) => {
      const colour = colourScale[Math.min(bandIndex, colourScale.length - 1)];
      feature.properties = {
        ...feature.properties,
        variableName,
        trackKey,
        bandIndex,
        fillColour:   colour,
        strokeColour: colour,
      };
    });

    results.push({
      variableName,
      trackKey,
      geojson:      bandPolygons,
      colourScale,
    });
  }

  return results;
}
