 import {
  datePartToYear,
  yearToDatePart,
  parseSparqlDate,
} from './dateUtils';

// ── TimesPast canonical data model ───────────────────────────────────────────
//
// This module defines the authoritative vocabulary and structure used by
// TimesPast data.
//
// Keep application data definitions here rather than duplicating them across
// components, hooks and utilities.
//
// ─────────────────────────────────────────────────────────────────────────────

// Increment this when the structure of the canonical persisted data changes.
// This is independent of the application's package version.
export const DATA_SCHEMA_VERSION = 3;

// ── Canonical Group model ────────────────────────────────────────────────────
//
// A Group is an independent timeline structure to which Pins can belong.
//
// Canonical structure:
//
// {
//   id:    string,
//   name:  string,
//   color: string
// }
//
// Group names and colours are stored once, here, rather than duplicated
// across individual Pins.

export const DEFAULT_GROUP_COLOUR = '#6b7280';

export function createGroupRecord(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('A Group must be created from an object.');
  }

  return {
    ...input,

    id: typeof input.id === 'string'
      ? input.id.trim()
      : input.id ?? null,

    name: typeof input.name === 'string'
      ? input.name.trim()
      : '',

    color: input.color == null
      ? DEFAULT_GROUP_COLOUR
      : typeof input.color === 'string'
        ? input.color.trim()
        : input.color,
  };
}


// Returns an array of validation errors.
// An empty array means the Group is structurally valid.

export function validateGroupRecord(group) {
  const errors = [];

  if (!group || typeof group !== 'object' || Array.isArray(group)) {
    return ['Group must be an object.'];
  }

  if (typeof group.id !== 'string' || !group.id.trim()) {
    errors.push('Group must have a non-empty string ID.');
  }

  if (typeof group.name !== 'string' || !group.name.trim()) {
    errors.push('Group must have a non-empty name.');
  }

  if (typeof group.color !== 'string' || !group.color.trim()) {
    errors.push('Group must have a non-empty colour value.');
  }

  return errors;
}

// ── Pin categories ───────────────────────────────────────────────────────────
//
// A Pin is a geographical and temporal record.
// Its category describes what kind of thing the Pin represents.
//
// Events are one category of Pins, not a separate fundamental record type.
//
// targetLayer is retained because existing Custom Query code uses it.
// At present it matches the category ID, but keeping it explicit allows
// category-to-layer mapping to evolve independently if needed.

const definePinCategory = (id, label, color) => Object.freeze({
  id,
  label,
  targetLayer: id,
  color,
});

export const PIN_CATEGORIES = Object.freeze([
  definePinCategory('people',           'People',            '#f59e0b'),
  definePinCategory('organisations',    'Organisations',     '#f97316'),
  definePinCategory('livingEntities',   'Living Entities',   '#84cc16'),
  definePinCategory('artificialAgents', 'Artificial Agents', '#0ea5e9'),
  definePinCategory('events',           'Events',            '#3b82f6'),
  definePinCategory('phenomena',        'Phenomena',          '#eab308'),
  definePinCategory('conflicts',        'Conflicts',          '#ef4444'),
  definePinCategory('places',           'Places',             '#22c55e'),
  definePinCategory('objects',          'Objects',            '#78716c'),
  definePinCategory('technology',       'Technology',         '#6366f1'),
  definePinCategory('works',            'Works',              '#f43f5e'),
  definePinCategory('concepts',         'Concepts & Ideas',   '#a855f7'),
  definePinCategory('sciences',         'Sciences',           '#14b8a6'),
  definePinCategory('weather',          'Weather',            '#06b6d4'),
]);

// ── Pin / Group relationship helpers ─────────────────────────────────────────
//
// Canonical Pins use group_id.
// Legacy Pins may still use search_group.
//
// These helpers allow both representations to work during migration while
// always preferring the canonical Group record for its name and colour.

export function getPinGroupId(pin) {
  return pin?.group_id ?? pin?.search_group ?? null;
}


export function resolvePinGroup(pin, groups = []) {
  const groupId = getPinGroupId(pin);

  if (groupId == null || groupId === '') {
    return null;
  }

  // The Group collection is authoritative.
  const group = groups.find(g => g.id === groupId);

  if (group) {
    return group;
  }

  // Backward compatibility for legacy Pins whose Group record is missing.
  return {
    id: groupId,
    name: pin?.search_query || groupId,
    color: pin?.search_color || '#6b7280',
  };
}

// ── Canonical Polygon constructor ────────────────────────────────────────────
//
// A Polygon is a geographical area represented by GeoJSON.
//
// Canonical structure:
//
// {
//   id:           string,
//   title:        string,
//   category:     one of POLYGON_CATEGORY_IDS,
//   layer:        string,
//   description:  string,
//   geojson:      GeoJSON object,
//   color:        string,
//   source:       string | null,
//   group_id:     string | null,
//   source_query: string | null
// }
//
// Layer and category are deliberately independent.
// Group membership is independent of both.
//
// This function does not generate IDs. The caller must provide an ID.

export function createPolygonRecord(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('A Polygon must be created from an object.');
  }

  return {
    id: input.id ?? null,
    title: typeof input.title === 'string' ? input.title.trim() : '',
    category: input.category ?? null,
    layer: typeof input.layer === 'string' ? input.layer.trim() : '',
    description: typeof input.description === 'string'
      ? input.description
      : '',
    geojson: input.geojson ?? null,
    color: typeof input.color === 'string' ? input.color.trim() : '',
    source: input.source ?? null,
    group_id: input.group_id ?? null,
    source_query: input.source_query ?? null,
  };
}


// Returns an array of validation errors.
// An empty array means the Polygon passed these structural checks.

export function validatePolygonRecord(polygon) {
  const errors = [];

  if (!polygon || typeof polygon !== 'object' || Array.isArray(polygon)) {
    return ['Polygon must be an object.'];
  }

  if (typeof polygon.id !== 'string' || !polygon.id.trim()) {
    errors.push('Polygon must have a non-empty string ID.');
  }

  if (typeof polygon.title !== 'string' || !polygon.title.trim()) {
    errors.push('Polygon must have a non-empty title.');
  }

  if (!POLYGON_CATEGORY_BY_ID[polygon.category]) {
    errors.push(`Unknown Polygon category: ${polygon.category}`);
  }

  if (typeof polygon.layer !== 'string' || !polygon.layer.trim()) {
    errors.push('Polygon must have a non-empty layer.');
  }

  if (typeof polygon.description !== 'string') {
    errors.push('Polygon description must be a string.');
  }

  if (
    !polygon.geojson ||
    typeof polygon.geojson !== 'object' ||
    Array.isArray(polygon.geojson) ||
    typeof polygon.geojson.type !== 'string'
  ) {
    errors.push('Polygon must contain a valid GeoJSON object.');
  }

  if (typeof polygon.color !== 'string' || !polygon.color.trim()) {
    errors.push('Polygon must have a non-empty colour value.');
  }

  if (polygon.source != null && typeof polygon.source !== 'string') {
    errors.push('Polygon source must be a string or null.');
  }

  if (polygon.group_id != null && typeof polygon.group_id !== 'string') {
    errors.push('Polygon group_id must be a string or null.');
  }

  if (polygon.source_query != null && typeof polygon.source_query !== 'string') {
    errors.push('Polygon source_query must be a string or null.');
  }

  return errors;
}

// ── Pin record definition ────────────────────────────────────────────────────
//
// Pins are the fundamental geographical and temporal records in TimesPast.
//
// Canonical structure:
//
// {
//   id:           string,
//   title:        string,
//   category:     one of PIN_CATEGORY_IDS,
//   significance: local | regional | national | global,
//   description:  string,
//   latitude:     number,
//   longitude:    number,
//   location_status: one of PIN_LOCATION_STATUSES,
//   date:         { start: DatePart, end: DatePart | null } | null,
//   year:         integer timeline value,
//   source:       string | null,
//   links:        [{ label, url }],
//   group_id:     string | null,
//   source_query: string | null
// }
//
// Important:
//
// - date is authoritative when a known date exists.
// - year is derived from date.start when available.
// - Undated legacy Pins may retain a year used as a temporary timeline
//   position. We will address this legacy behaviour separately.
// - Committed Pins always have a valid coordinate pair.
// - Zero is a valid coordinate value.
// - Unknown coordinates are represented as null/null in Pin drafts.
// - Location provenance is recorded in location_status.
// - Group name and colour belong to the Group record, not the Pin.
// - source_query records the available search provenance. Legacy
//   search_query values may already have been affected by group renaming.
// - pinType is a form/UI concept, not a canonical Pin property.
//
// ─────────────────────────────────────────────────────────────────────────────

export const PIN_SIGNIFICANCE_LEVELS = Object.freeze([
  'local',
  'regional',
  'national',
  'global',
]);

// ── Pin location provenance ──────────────────────────────────────────────────
//
// Records how a Pin obtained its geographical coordinates.
//
// source:
//   Coordinates supplied by the original data source.
//
// user_placed:
//   Coordinates explicitly selected by the user.
//
// group_fallback:
//   Coordinates inherited from another Pin in the same Group.
//
// origin_fallback:
//   Coordinates assigned as a last resort: 0°, 0°.
//
// unknown:
//   Legacy record whose original location provenance is unavailable.

export const PIN_LOCATION_STATUSES = Object.freeze([
  'source',
  'user_placed',
  'group_fallback',
  'origin_fallback',
  'unknown',
]);


// ── Date normalisation ───────────────────────────────────────────────────────
//
// Current canonical dates use structured DatePart objects.
//
// Some existing search functions have returned raw ISO strings instead.
// Convert those here so that the rest of the application only needs to
// understand the structured representation.

function normalizeDatePart(part) {
  if (typeof part === 'string') {
    return parseSparqlDate(part);
  }

  if (part && typeof part === 'object') {
    return part;
  }

  return null;
}


export function normalizePinDate(date) {
  if (!date || typeof date !== 'object') {
    return null;
  }

  const start = normalizeDatePart(date.start);
  const end = normalizeDatePart(date.end);

  if (!start && !end) {
    return null;
  }

  return {
    start,
    end,
  };
}


// ── Canonical Pin constructor ────────────────────────────────────────────────
//
// Accepts both canonical and legacy Pin fields.
//
// Legacy fields are translated:
//
//   search_group  -> group_id
//   search_query  -> source_query
//   wikipedia_url -> links
//
// search_color is discarded because colour belongs to the Group.
//
// Other additional properties are retained so that future Pin extensions
// do not get silently discarded.
//
// This function does not generate IDs. The caller must provide a stable ID
// before the Pin is committed to application state.

export function createPinRecord(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('A Pin must be created from an object.');
  }

  const extensionFields = { ...input };

  // Remove legacy properties from the extension fields.
  delete extensionFields.search_group;
  delete extensionFields.search_query;
  delete extensionFields.search_color;
  delete extensionFields.wikipedia_url;
  delete extensionFields.pinType;

  let date = normalizePinDate(input.date);

  // A genuinely old record may have a year but no date property at all.
  // In that case, construct a year-precision date.
  //
  // Deliberately do NOT do this when date is explicitly null.
  // Some existing Pins use null to mean that their date is unknown.
  if (
    !Object.prototype.hasOwnProperty.call(input, 'date') &&
    Number.isInteger(input.year)
  ) {
    date = {
      start: yearToDatePart(input.year),
      end: null,
    };
  }

  // Prefer the actual date when one is available.
  // Otherwise retain an existing legacy timeline position.
  const startYear = date?.start?.year;
  const hasUsableDateYear =
    startYear !== '' &&
    startYear != null &&
    Number.isFinite(parseInt(startYear, 10));

  const year = hasUsableDateYear
    ? datePartToYear(date.start)
    : Number.isInteger(input.year)
      ? input.year
      : null;

  // Prefer the modern links array.
  // Convert the old Wikipedia URL when necessary.
  let links = Array.isArray(input.links) ? input.links : [];

  if (
    links.length === 0 &&
    typeof input.wikipedia_url === 'string' &&
    input.wikipedia_url.trim()
  ) {
    links = [{
      label: 'Wikipedia',
      url: input.wikipedia_url.trim(),
    }];
  }

  return {
    ...extensionFields,

    id: input.id ?? null,
    title: typeof input.title === 'string' ? input.title.trim() : '',

    category: input.category ?? 'events',
    significance: input.significance ?? 'local',
    description: typeof input.description === 'string'
      ? input.description
      : '',

    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    location_status: input.location_status ?? 'unknown',

    date,
    year,

    source: input.source ?? null,
    links,

    group_id: Object.prototype.hasOwnProperty.call(input, 'group_id')
  ? input.group_id
  : input.search_group ?? null,

    source_query: Object.prototype.hasOwnProperty.call(input, 'source_query')
  ? input.source_query
  : input.search_query ?? null,
  };
}


// ── Pin validation ───────────────────────────────────────────────────────────
//
// Returns an array of validation errors.
//
// An empty array means the record passed these structural checks.
//
// This is deliberately separate from construction: we can construct legacy
// records, inspect their problems, and migrate them without losing data.

export function validatePinRecord(pin) {
  const errors = [];

  if (!pin || typeof pin !== 'object' || Array.isArray(pin)) {
    return ['Pin must be an object.'];
  }

  if (typeof pin.id !== 'string' || !pin.id.trim()) {
    errors.push('Pin must have a non-empty string ID.');
  }

  if (typeof pin.title !== 'string' || !pin.title.trim()) {
    errors.push('Pin must have a non-empty title.');
  }

  if (!PIN_CATEGORY_BY_ID[pin.category]) {
    errors.push(`Unknown Pin category: ${pin.category}`);
  }

  if (!PIN_SIGNIFICANCE_LEVELS.includes(pin.significance)) {
    errors.push(`Invalid Pin significance: ${pin.significance}`);
  }

    // Coordinates must be supplied together.
  // A committed Pin cannot retain an unresolved location.

  if (pin.latitude == null && pin.longitude == null) {
    errors.push('Pin location must be resolved before it can be committed.');
  } else if (pin.latitude == null || pin.longitude == null) {
    errors.push('Pin latitude and longitude must be supplied together.');
  } else {
    if (!Number.isFinite(pin.latitude) || pin.latitude < -90 || pin.latitude > 90) {
      errors.push('Pin latitude must be a number between -90 and 90.');
    }

    if (!Number.isFinite(pin.longitude) || pin.longitude < -180 || pin.longitude > 180) {
      errors.push('Pin longitude must be a number between -180 and 180.');
    }
  }

  if (!PIN_LOCATION_STATUSES.includes(pin.location_status)) {
    errors.push(`Invalid Pin location status: ${pin.location_status}`);
  }

  if (!Number.isInteger(pin.year)) {
    errors.push('Pin year must be an integer timeline value.');
  }

  if (pin.date !== null && (
    typeof pin.date !== 'object' ||
    !Object.prototype.hasOwnProperty.call(pin.date, 'start') ||
    !Object.prototype.hasOwnProperty.call(pin.date, 'end')
  )) {
    errors.push('Pin date must use the canonical start/end structure or be null.');
  }

  if (pin.date?.start) {
    const dateYear = parseInt(pin.date.start.year, 10);

    if (!Number.isFinite(dateYear)) {
      errors.push('Pin date.start must contain a valid year.');
    } else if (pin.year !== datePartToYear(pin.date.start)) {
      errors.push('Pin year does not match its authoritative date.start.');
    }
  }

  if (!Array.isArray(pin.links)) {
    errors.push('Pin links must be an array.');
  } else {
    pin.links.forEach((link, index) => {
      if (
        !link ||
        typeof link.label !== 'string' ||
        typeof link.url !== 'string'
      ) {
        errors.push(`Pin link at position ${index} is invalid.`);
      }
    });
  }

  if (pin.group_id != null && typeof pin.group_id !== 'string') {
    errors.push('Pin group_id must be a string or null.');
  }

  if (pin.source_query != null && typeof pin.source_query !== 'string') {
    errors.push('Pin source_query must be a string or null.');
  }

  return errors;
}


// Convenient lookups derived from the registry above.
// These are generated rather than maintained as separate definitions.

export const PIN_CATEGORY_IDS = Object.freeze(
  PIN_CATEGORIES.map(category => category.id)
);

export const PIN_CATEGORY_BY_ID = Object.freeze(
  Object.fromEntries(
    PIN_CATEGORIES.map(category => [category.id, category])
  )
);

export const PIN_CATEGORY_COLORS = Object.freeze(
  Object.fromEntries(
    PIN_CATEGORIES.map(category => [category.id, category.color])
  ) )

// ── Polygon categories ───────────────────────────────────────────────────────
//
// A Polygon is a geographical area or boundary.
// Its category describes what the individual Polygon represents.
// Its layer identifies the application subject area it belongs to.
//
// A layer may contain multiple Polygon categories.

const definePolygonCategory = (id, label) => Object.freeze({
  id,
  label,
});

export const POLYGON_CATEGORIES = Object.freeze([
  definePolygonCategory('species_range',      'Species Range'),
  definePolygonCategory('occurrence_range',   'Occurrence Distribution'),
  definePolygonCategory('phenomenon_spread',  'Phenomenon Spread'),
  definePolygonCategory('weather_track',      'Weather Track'),
]);

export const POLYGON_CATEGORY_IDS = Object.freeze(
  POLYGON_CATEGORIES.map(category => category.id)
);

export const POLYGON_CATEGORY_BY_ID = Object.freeze(
  Object.fromEntries(
    POLYGON_CATEGORIES.map(category => [category.id, category])
  )
);

