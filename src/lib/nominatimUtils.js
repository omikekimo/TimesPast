// src/lib/nominatimUtils.js
// Functions that call the Nominatim OpenStreetMap geocoding and boundary service.
// Architecture rule: ALL Nominatim calls live here — not in wikidataUtils or openMeteoUtils.

const NOMINATIM_USER_AGENT = 'TimesPast/1.0 (historical mapping application)';

/**
 * Geocode a place name and return up to `limit` candidate results.
 * Returns an array of { lat, lng, displayName }, or [] if nothing found.
 *
 * @param {string} placeName - e.g. "Ashford" or "London"
 * @param {number} limit     - maximum results to return (default 10)
 */
export async function geocodePlaceMultiple(placeName, limit = 10) {
  const url =
    `https://nominatim.openstreetmap.org/search` +
    `?q=${encodeURIComponent(placeName)}&format=json&limit=${limit}`;

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': NOMINATIM_USER_AGENT },
    });
    if (!response.ok) throw new Error(`Nominatim geocode HTTP ${response.status}`);

    const results = await response.json();
    if (!results || results.length === 0) return [];

    return results.map(r => ({
      lat:         parseFloat(r.lat),
      lng:         parseFloat(r.lon),
      displayName: r.display_name,
    }));
  } catch (err) {
    console.error('[nominatimUtils] geocodePlaceMultiple failed:', err);
    return [];
  }
}

/**
 * Geocode a place name to coordinates only (no polygon).
 * Returns { lat, lng, displayName } or null if nothing found.
 * Delegates to geocodePlaceMultiple and takes the top result.
 *
 * @param {string} placeName - e.g. "London" or "Tokyo, Japan"
 */
export async function geocodePlace(placeName) {
  const results = await geocodePlaceMultiple(placeName, 1);
  return results.length > 0 ? results[0] : null;
}

/**
 * Fetch the administrative boundary polygon for a named place.
 * Returns { geojson, displayName, lat, lng } or null if not found.
 * The geojson property is a GeoJSON Feature (Polygon or MultiPolygon)
 * suitable for direct use with react-leaflet's <GeoJSON> component.
 *
 * @param {string} placeName - e.g. "London"
 */
export async function fetchLocationBoundary(placeName) {
  const url =
    `https://nominatim.openstreetmap.org/search` +
    `?q=${encodeURIComponent(placeName)}&format=geojson&polygon_geojson=1&limit=1`;

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': NOMINATIM_USER_AGENT },
    });
    if (!response.ok) throw new Error(`Nominatim boundary HTTP ${response.status}`);

    const data = await response.json();
    if (!data.features || data.features.length === 0) return null;

    const feature = data.features[0];
    // Compute centre from bounding box when available
    const bbox = data.bbox || feature.bbox;
    const centreLat = bbox ? (bbox[1] + bbox[3]) / 2 : null;
    const centreLng = bbox ? (bbox[0] + bbox[2]) / 2 : null;

    return {
      geojson:     feature,
      displayName: feature.properties?.display_name || placeName,
      lat:         centreLat,
      lng:         centreLng,
    };
  } catch (err) {
    console.error('[nominatimUtils] fetchLocationBoundary failed:', err);
    return null;
  }
}
