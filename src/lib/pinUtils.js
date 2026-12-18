 
// ── TimesPast Pin utilities ──────────────────────────────────────────────────
//
// Shared operations for constructing, normalising and finalising Pins.
//
// Search utilities should return Pin drafts.
// This module converts those drafts into canonical records ready for
// application state.
//
// ─────────────────────────────────────────────────────────────────────────────

import {
  createPinRecord,
  validatePinRecord,
  getPinGroupId,
} from './dataModel';

import { datePartToYear } from './dateUtils';


// ── Coordinate validation ────────────────────────────────────────────────────
//
// A valid location requires two finite numeric coordinates within
// geographical bounds.
//
// Zero is a valid value for both coordinates.

export function hasValidCoordinatePair(latitude, longitude) {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}


// ── Coordinate normalisation ────────────────────────────────────────────────
//
// Search sources sometimes return numeric strings, missing values or
// incomplete coordinate pairs.
//
// Convert valid pairs to numbers.
//
// An incomplete or invalid pair becomes null/null.
// We deliberately do not invent a location here.

export function normalisePinDraftCoordinates(draft) {
  const toNumber = value => {
    if (
      value === null ||
      value === undefined ||
      (typeof value === 'string' && value.trim() === '')
    ) {
      return null;
    }

    const number = Number(value);

    return Number.isFinite(number) ? number : null;
  };

  const latitude = toNumber(draft.latitude);
  const longitude = toNumber(draft.longitude);

  if (hasValidCoordinatePair(latitude, longitude)) {
    return {
      ...draft,
      latitude,
      longitude,
    };
  }

  return {
    ...draft,
    latitude: null,
    longitude: null,
  };
}


// ── Pin ID generation ────────────────────────────────────────────────────────
//
// Every committed Pin receives a unique ID.
// IDs are independent of Group IDs and search-result positions.

let fallbackIdCounter = 0;

export function createPinId(prefix = 'pin') {
  const uuid = globalThis.crypto?.randomUUID?.();

  if (uuid) {
    return `${prefix}_${uuid}`;
  }

  fallbackIdCounter += 1;

  return [
    prefix,
    Date.now().toString(36),
    fallbackIdCounter.toString(36),
    Math.random().toString(36).slice(2, 10),
  ].join('_');
}


// ── Group location fallback ──────────────────────────────────────────────────
//
// Called when the user declines to manually locate an unresolved Pin.
//
// First searches for another geographically located Pin in the same Group.
//
// The closest temporal neighbour is preferred.
// Pins already placed at the origin as a fallback are not used as sources
// for further Group fallbacks.
//
// If no suitable Group location exists, the origin is used.

function getPinTimelineYear(pin) {
  if (Number.isInteger(pin.year)) {
    return pin.year;
  }

  if (pin.date?.start) {
    return datePartToYear(pin.date.start);
  }

  return null;
}


export function resolveGroupFallbackLocation(draft, existingPins = [], groupId = null) {
  const targetYear = getPinTimelineYear(draft);

  const candidates = existingPins
    .filter(pin => {
      if (getPinGroupId(pin) !== groupId) return false;
      if (pin.id === draft.id) return false;
      if (pin.location_status === 'origin_fallback') return false;

      return hasValidCoordinatePair(pin.latitude, pin.longitude);
    })
    .sort((a, b) => {
      const aYear = getPinTimelineYear(a);
      const bYear = getPinTimelineYear(b);

      const aDistance = targetYear != null && aYear != null
        ? Math.abs(aYear - targetYear)
        : Number.MAX_SAFE_INTEGER;

      const bDistance = targetYear != null && bYear != null
        ? Math.abs(bYear - targetYear)
        : Number.MAX_SAFE_INTEGER;

      if (aDistance !== bDistance) {
        return aDistance - bDistance;
      }

      // In a temporal tie, prefer a known source or user-placed location.
      const confidence = {
        source: 0,
        user_placed: 0,
        unknown: 1,
        group_fallback: 2,
      };

      return (
        (confidence[a.location_status] ?? 3) -
        (confidence[b.location_status] ?? 3)
      );
    });

  const nearestPin = candidates[0];

  if (nearestPin) {
    return {
      latitude: nearestPin.latitude,
      longitude: nearestPin.longitude,
      location_status: 'group_fallback',
      fallbackPinId: nearestPin.id,
    };
  }

  return {
    latitude: 0,
    longitude: 0,
    location_status: 'origin_fallback',
    fallbackPinId: null,
  };
}

// ── Pin-draft preparation ────────────────────────────────────────────────────
//
// Processes incoming Pin drafts before they are committed.
//
// Valid locations are finalised immediately.
//
// Unresolved locations are passed to an optional decision callback.
// The caller can request:
//   { action: 'manual' }                 — leave the draft unresolved.
//   { action: 'fallback' }               — use the Group fallback location.
//   { action: 'place', latitude, longitude } — supply a chosen location.
//
// This function contains no interface or React dependencies.
//
// Returns:
//   {
//     pins: [],           // Canonical Pins ready to commit.
//     pendingDrafts: [],  // Drafts awaiting manual placement.
//     resolutions: []     // Details of automatic location resolutions.
//   }

export function preparePinDrafts(drafts, options = {}) {
  if (!Array.isArray(drafts)) {
    throw new TypeError('Pin drafts must be supplied as an array.');
  }

  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Pin preparation options must be an object.');
  }

  const {
    existingPins = [],
    idPrefix = 'pin',
    defaultLocationStatus = 'source',
    chooseUnresolvedLocation = () => ({ action: 'fallback' }),
  } = options;

  if (!Array.isArray(existingPins)) {
    throw new TypeError('Existing Pins must be supplied as an array.');
  }

  if (typeof chooseUnresolvedLocation !== 'function') {
    throw new TypeError('Location decision handler must be a function.');
  }

  // Only explicitly supplied options override information already
  // present on a Pin draft.
  const finalisationOptions = {
    idPrefix,
    defaultLocationStatus,
  };

  if (Object.prototype.hasOwnProperty.call(options, 'groupId')) {
    finalisationOptions.groupId = options.groupId;
  }

  if (Object.prototype.hasOwnProperty.call(options, 'sourceQuery')) {
    finalisationOptions.sourceQuery = options.sourceQuery;
  }

  // Validate and normalise all drafts before processing any of them.
  const normalisedDrafts = drafts.map((draft, index) => {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      throw new TypeError(`Pin draft ${index + 1} is invalid.`);
    }

    return normalisePinDraftCoordinates(draft);
  });

  const locatedDrafts = normalisedDrafts.filter(draft =>
    hasValidCoordinatePair(draft.latitude, draft.longitude)
  );

  const unresolvedDrafts = normalisedDrafts.filter(draft =>
    !hasValidCoordinatePair(draft.latitude, draft.longitude)
  );

  // Finalise all source-located Pins first. This preserves the previous
  // behaviour: every unresolved draft can use any located result from
  // this search as a Group fallback.
  const pins = locatedDrafts.length
    ? finalisePinDrafts(locatedDrafts, finalisationOptions)
    : [];

  const pendingDrafts = [];

  const resolutions = pins.map(pin => ({
    title: pin.title,
    location_status: pin.location_status,
    fallbackPinId: null,
  }));

  // Resolve the remaining locations.
  for (const draft of unresolvedDrafts) {
    const decision = chooseUnresolvedLocation(draft);

    if (decision?.action === 'manual') {
      pendingDrafts.push(draft);
      continue;
    }

    let resolvedDraft;

    if (decision?.action === 'fallback') {
      const draftGroupId = Object.prototype.hasOwnProperty.call(
        options,
        'groupId'
      )
        ? options.groupId
        : (draft.group_id ?? draft.search_group ?? null);

      const fallback = resolveGroupFallbackLocation(
        draft,
        [...existingPins, ...pins],
        draftGroupId
      );

      resolvedDraft = {
        ...draft,
        ...fallback,
      };

    } else if (decision?.action === 'place') {
      // Normalisation deliberately rejects null, undefined and blank
      // coordinates rather than converting them into 0, 0.
      resolvedDraft = normalisePinDraftCoordinates({
        ...draft,
        latitude: decision.latitude,
        longitude: decision.longitude,
      });

      if (!hasValidCoordinatePair(
        resolvedDraft.latitude,
        resolvedDraft.longitude
      )) {
        throw new Error(
          `Invalid location supplied for "${draft.title}".`
        );
      }

      resolvedDraft.location_status = 'user_placed';

    } else {
      throw new Error(
        `Invalid location decision for "${draft.title}".`
      );
    }

    const [pin] = finalisePinDrafts(
      [resolvedDraft],
      finalisationOptions
    );

    pins.push(pin);

    resolutions.push({
      title: draft.title,
      location_status: pin.location_status,
      fallbackPinId: resolvedDraft.fallbackPinId ?? null,
    });
  }

  return {
    pins,
    pendingDrafts,
    resolutions,
  };
}

// ── Canonical Pin finalisation ───────────────────────────────────────────────
//
// Converts a collection of Pin drafts into canonical Pin records.
//
// This function:
// - normalises coordinates;
// - generates unique IDs;
// - assigns Group relationships;
// - records search provenance;
// - constructs canonical records;
// - validates every record.
//
// Unresolved locations must be dealt with before calling this function.
// It never silently invents coordinates.
//
// Options:
//   groupId              Explicit Group ID (including null to remove grouping).
//   sourceQuery          Original search query.
//   defaultLocationStatus  Location provenance when not supplied by draft.
//   idPrefix             Prefix for generated Pin IDs.

export function finalisePinDrafts(drafts, options = {}) {
  if (!Array.isArray(drafts)) {
    throw new TypeError('Pin drafts must be supplied as an array.');
  }

  const {
    defaultLocationStatus = 'source',
    idPrefix = 'pin',
  } = options;

  const hasGroupOverride =
    Object.prototype.hasOwnProperty.call(options, 'groupId');

  const hasSourceQueryOverride =
    Object.prototype.hasOwnProperty.call(options, 'sourceQuery');

  return drafts.map((draft, index) => {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      throw new TypeError(`Pin draft ${index + 1} is invalid.`);
    }

    const normalized = normalisePinDraftCoordinates(draft);

    if (!hasValidCoordinatePair(normalized.latitude, normalized.longitude)) {
      throw new Error(
        `Cannot finalise "${draft.title || `Pin ${index + 1}`}": location has not been resolved.`
      );
    }

    const pin = createPinRecord({
      ...normalized,

      id: createPinId(idPrefix),

      group_id: hasGroupOverride
        ? options.groupId
        : (draft.group_id ?? draft.search_group ?? null),

      source_query: hasSourceQueryOverride
        ? options.sourceQuery
        : (draft.source_query ?? draft.search_query ?? null),

      location_status: draft.location_status ?? defaultLocationStatus,
    });

    const errors = validatePinRecord(pin);

    if (errors.length > 0) {
      throw new Error(
        `Cannot finalise "${pin.title || `Pin ${index + 1}`}": ${errors.join(' ')}`
      );
    }

    return pin;
  });
}
