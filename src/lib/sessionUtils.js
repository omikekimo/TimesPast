export const sessionBlobKey = (id) => `timespast_session_${id}`;

/**
 * Builds the data object that gets persisted for a session.
 */
export function buildSessionSnapshot({
  events,
  notes,
  groups,
  activeLayers,
  timeRange,
  polygons,
  weatherTrackCache = {},
  weatherActiveVariables = ['rain', 'wind', 'temperature'],
  weatherShowBoundary = false,
  hiddenWeatherTrackKeys = [],
  pinYear,
}) {
  // Only persist completed Weather Tracks.
  // Loading tracks have incomplete data and cannot be restored reliably.
  const savedWeatherTrackCache = Object.fromEntries(
    Object.entries(weatherTrackCache ?? {})
      .filter(([, track]) =>
        track &&
        !track.loading &&
        Array.isArray(track.gridPoints) &&
        track.gridPoints.length > 0
      )
      .map(([trackKey, track]) => [
        trackKey,
        {
          ...track,
          loading: false,
          progress: null,
          boundary: track.boundary ?? null,
        },
      ])
  );

  // Sets are not directly represented by JSON, so store hidden track keys
  // as an ordinary array.
  const savedHiddenWeatherTrackKeys =
    hiddenWeatherTrackKeys instanceof Set
      ? [...hiddenWeatherTrackKeys]
      : Array.isArray(hiddenWeatherTrackKeys)
        ? hiddenWeatherTrackKeys
        : [];

  return {
    events,
    notes,
    groups,
    activeLayers,
    timeRange,
    polygons,

    weatherTrackCache: savedWeatherTrackCache,
    weatherActiveVariables: Array.isArray(weatherActiveVariables)
      ? [...weatherActiveVariables]
      : ['rain', 'wind', 'temperature'],
    weatherShowBoundary: Boolean(weatherShowBoundary),
    hiddenWeatherTrackKeys: savedHiddenWeatherTrackKeys,

    ...(Number.isFinite(pinYear) ? { pinYear } : {}),
  };
}

/**
 * Persists a session blob to localStorage.
 */
export function saveSessionBlob(id, data) {
  localStorage.setItem(sessionBlobKey(id), JSON.stringify(data));
}

/**
 * Loads and parses a session blob. Returns null if not found; throws on bad JSON.
 */
export function loadSessionBlob(id) {
  const stored = localStorage.getItem(sessionBlobKey(id));
  return stored ? JSON.parse(stored) : null;
}

/**
 * Removes a session blob from localStorage.
 */
export function deleteSessionBlob(id) {
  localStorage.removeItem(sessionBlobKey(id));
}
