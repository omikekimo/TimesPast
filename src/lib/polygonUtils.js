// ── TimesPast Polygon utilities ───────────────────────────────────────────────
//
// Shared operations for constructing and finalising Polygons.
//
// Search utilities should return Polygon drafts.
// This module converts those drafts into canonical Polygon records ready for
// application state.
//
// ─────────────────────────────────────────────────────────────────────────────

import {
  createPolygonRecord,
  validatePolygonRecord,
} from './dataModel';


// ── Polygon ID generation ────────────────────────────────────────────────────
//
// Every committed Polygon receives a unique ID.
// IDs are independent of Group IDs and search-result positions.

let fallbackPolygonIdCounter = 0;

export function createPolygonId(prefix = 'polygon') {
  if (typeof prefix !== 'string' || !prefix.trim()) {
    throw new TypeError('Polygon ID prefix must be a non-empty string.');
  }

  const uuid = globalThis.crypto?.randomUUID?.();

  if (uuid) {
    return `${prefix}_${uuid}`;
  }

  fallbackPolygonIdCounter += 1;

  return [
    prefix.trim(),
    Date.now().toString(36),
    fallbackPolygonIdCounter.toString(36),
    Math.random().toString(36).slice(2, 10),
  ].join('_');
}


// ── Canonical Polygon finalisation ───────────────────────────────────────────
//
// Converts a collection of Polygon drafts into canonical Polygon records.
//
// This function:
// - generates unique IDs;
// - assigns Group relationships;
// - records search provenance;
// - constructs canonical records;
// - validates every record.
//
// Geometry acquisition and processing belong in geoUtils.js.
// This function does not modify or reinterpret GeoJSON.
//
// Options:
//   groupId     Explicit Group ID (including null to remove grouping).
//   sourceQuery Original search query.
//   idPrefix    Prefix for generated Polygon IDs.

export function finalisePolygonDrafts(drafts, options = {}) {
  if (!Array.isArray(drafts)) {
    throw new TypeError('Polygon drafts must be supplied as an array.');
  }

  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Polygon finalisation options must be an object.');
  }

  const {
    idPrefix = 'polygon',
  } = options;

  if (typeof idPrefix !== 'string' || !idPrefix.trim()) {
    throw new TypeError('Polygon ID prefix must be a non-empty string.');
  }

  const hasGroupOverride =
    Object.prototype.hasOwnProperty.call(options, 'groupId');

  const hasSourceQueryOverride =
    Object.prototype.hasOwnProperty.call(options, 'sourceQuery');

  return drafts.map((draft, index) => {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      throw new TypeError(`Polygon draft ${index + 1} is invalid.`);
    }

    const polygon = createPolygonRecord({
      ...draft,

      id: createPolygonId(idPrefix),

      group_id: hasGroupOverride
        ? options.groupId
        : (draft.group_id ?? null),

      source_query: hasSourceQueryOverride
        ? options.sourceQuery
        : (draft.source_query ?? null),
    });

    const errors = validatePolygonRecord(polygon);

    if (errors.length > 0) {
      throw new Error(
        `Cannot finalise "${polygon.title || `Polygon ${index + 1}`}": ${errors.join(' ')}`
      );
    }

    return polygon;
  });
}
