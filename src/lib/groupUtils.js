// ── TimesPast Group utilities ─────────────────────────────────────────────────
//
// Reusable operations for creating, finding, resolving and maintaining Groups.
//
// This module contains no React, browser prompts or interface-specific code.
// Different interfaces should be able to call these same operations.
//
// ─────────────────────────────────────────────────────────────────────────────

import {
  createGroupRecord,
  validateGroupRecord,
  DEFAULT_GROUP_COLOUR,
  getPinGroupId,
} from './dataModel';


// ── Group colour palette ─────────────────────────────────────────────────────

export const GROUP_COLOURS = Object.freeze([
  '#e11d48',
  '#7c3aed',
  '#0284c7',
  '#059669',
  '#d97706',
  '#db2777',
  '#4f46e5',
  '#0891b2',
  '#16a34a',
  '#b45309',
  '#dc2626',
  '#9333ea',
  '#0369a1',
  '#047857',
  '#92400e',
]);

let fallbackIdCounter = 0;


// ── Internal validation ──────────────────────────────────────────────────────

function validateGroupCollection(groups) {
  if (!Array.isArray(groups)) {
    throw new TypeError('Groups must be supplied as an array.');
  }
}

function validateAndCreateGroupRecord(group) {
  const record = createGroupRecord(group);
  const errors = validateGroupRecord(record);

  if (errors.length > 0) {
    throw new Error(`Invalid Group: ${errors.join(' ')}`);
  }

  return record;
}

function normaliseGroupName(name) {
  return typeof name === 'string'
    ? name.trim().toLowerCase()
    : '';
}


// ── Group IDs ────────────────────────────────────────────────────────────────

function generateGroupId(groups = [], prefix = 'group') {
  validateGroupCollection(groups);

  let id;

  do {
    const uuid = globalThis.crypto?.randomUUID?.();

    if (uuid) {
      id = `${prefix}_${uuid}`;
    } else {
      fallbackIdCounter += 1;

      id = [
        prefix,
        Date.now().toString(36),
        fallbackIdCounter.toString(36),
        Math.random().toString(36).slice(2, 10),
      ].join('_');
    }

  } while (groups.some(group => group?.id === id));

  return id;
}


// ── Colour allocation ───────────────────────────────────────────────────────

/**
 * Selects a Group colour that is not already in use.
 *
 * Once the palette is exhausted, colours cycle through the existing palette.
 * No hidden global index is required, so the result depends on the actual
 * Group collection rather than the history of previous function calls.
 */
export function nextGroupColour(groups = []) {
  validateGroupCollection(groups);

  const usedColours = new Set(
    groups
      .map(group => group?.color)
      .filter(Boolean)
  );

  const unusedColour = GROUP_COLOURS.find(
    colour => !usedColours.has(colour)
  );

  return unusedColour
    || GROUP_COLOURS[groups.length % GROUP_COLOURS.length]
    || DEFAULT_GROUP_COLOUR;
}


// ── Group lookup ─────────────────────────────────────────────────────────────

export function findGroupById(groupId, groups = []) {
  validateGroupCollection(groups);

  if (typeof groupId !== 'string' || !groupId.trim()) {
    return null;
  }

  return groups.find(group => group?.id === groupId) ?? null;
}


export function findGroupByName(name, groups = []) {
  validateGroupCollection(groups);

  const normalisedName = normaliseGroupName(name);

  if (!normalisedName) {
    return null;
  }

  return groups.find(
    group => normaliseGroupName(group?.name) === normalisedName
  ) ?? null;
}


// ── Group creation ──────────────────────────────────────────────────────────

/**
 * Creates and validates a new Group record.
 *
 * Does not add the Group to application state.
 * The caller decides when and where to store it.
 */
export function createGroup(
  name,
  {
    groups = [],
    colour = null,
    idPrefix = 'group',
  } = {}
) {
  validateGroupCollection(groups);

  const group = createGroupRecord({
    id: generateGroupId(groups, idPrefix),
    name,
    color: colour || nextGroupColour(groups),
  });

  const errors = validateGroupRecord(group);

  if (errors.length > 0) {
    throw new Error(`Cannot create Group: ${errors.join(' ')}`);
  }

  return group;
}


// ── Search Group resolution ──────────────────────────────────────────────────

/**
 * Resolves the Group to use for a new search.
 *
 * The interface must make the reuse decision and supply reuseExisting.
 *
 * Returns:
 * {
 *   group: Group record,
 *   created: boolean,
 *   reused: boolean
 * }
 */
export function resolveSearchGroup(
  name,
  groups = [],
  { reuseExisting = false } = {}
) {
  validateGroupCollection(groups);

  const existing = findGroupByName(name, groups);

  if (existing && reuseExisting) {
    return {
      group: existing,
      created: false,
      reused: true,
    };
  }

  return {
    group: createGroup(name, {
      groups,
      idPrefix: 'search',
    }),
    created: true,
    reused: false,
  };
}


// ── Group collection operations ──────────────────────────────────────────────

/**
 * Returns the existing collection with a Group added if its ID is absent.
 *
 * If the ID already exists, the existing record remains authoritative.
 */
export function addGroupIfMissing(groups, group) {
  validateGroupCollection(groups);

  const record = validateAndCreateGroupRecord(group);

  if (findGroupById(record.id, groups)) {
    return groups;
  }

  return [...groups, record];
}


/**
 * Returns a new Group collection with the specified Group renamed.
 *
 * Pins are deliberately untouched. Their relationship is through group_id.
 */
export function renameGroup(groups, groupId, newName) {
  validateGroupCollection(groups);

  const normalisedName = typeof newName === 'string'
    ? newName.trim()
    : '';

  if (!normalisedName) {
    throw new Error('A Group name cannot be empty.');
  }

  if (!findGroupById(groupId, groups)) {
    throw new Error(`Group not found: ${groupId}`);
  }

  return groups.map(group =>
    group.id === groupId
      ? { ...group, name: normalisedName }
      : group
  );
}


// ── Legacy Group reconstruction ──────────────────────────────────────────────

/**
 * Preserves existing Group records and reconstructs any missing Groups
 * referenced by legacy or canonical Pins.
 *
 * Existing Group records always take precedence.
 *
 * Legacy Pins:
 *   search_group -> Group ID
 *   search_query -> Group name
 *   search_color -> Group colour
 *
 * Canonical Pins:
 *   group_id -> Group ID
 *
 * source_query is deliberately NOT used as a Group name.
 */
export function reconcileGroupsWithPins(
  groups = [],
  pins = []
) {
  validateGroupCollection(groups);

  if (!Array.isArray(pins)) {
    throw new TypeError('Pins must be supplied as an array.');
  }

  // Preserve all explicitly supplied Groups, including Groups that
  // currently have no Pins.
  let reconciledGroups = [];
  const knownIds = new Set();

  for (const group of groups) {
    const record = validateAndCreateGroupRecord(group);

    if (!knownIds.has(record.id)) {
      reconciledGroups.push(record);
      knownIds.add(record.id);
    }
  }

  // Reconstruct only Groups that are referenced by Pins but missing
  // from the supplied Group collection.
  for (const pin of pins) {
    const groupId = getPinGroupId(pin);

    if (
      typeof groupId !== 'string' ||
      !groupId.trim() ||
      knownIds.has(groupId)
    ) {
      continue;
    }

    const isLegacyGroup = pin.group_id == null;

    const name = isLegacyGroup
      ? (pin.search_query || groupId)
      : groupId;

    const colour = isLegacyGroup
      ? (pin.search_color || nextGroupColour(reconciledGroups))
      : nextGroupColour(reconciledGroups);

    const group = validateAndCreateGroupRecord({
      id: groupId,
      name,
      color: colour,
    });

    reconciledGroups.push(group);
    knownIds.add(groupId);
  }

  return reconciledGroups;
}
