// ── useMapHandlers.js ────────────────────────────────────────────────────────
// Custom React hook containing all Map.jsx handler logic.
// Accepts current state and setters, returns named handler functions.
// Keeps Map.jsx as a lean state + layout file.
// All handlers log to the TimesPast console via the `con` argument.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback } from 'react';


import {
  findGroupByName,
  resolveSearchGroup,
  createGroup,
  addGroupIfMissing,
  renameGroup,
  reconcileGroupsWithPins,
} from '@/lib/groupUtils';
//import { fetchLocationWeather } from '@/lib/openMeteoUtils';
import { parseSparqlDate, datePartToYear } from '@/lib/dateUtils';
import {
  fetchEntityProperties,
  fetchEventData,
  resolveBinding,
  resolvedBindingToPinDraft,
  resolveWikipediaUrl,
  buildPeopleTimelinePins,
  fetchPeopleProfile,
  buildEventPinDrafts,
    buildPhenomenaPinDrafts,
  buildOrgSearchPins,
  fetchEntityProfile,
  ORG_PROFILE_PROPS,

  buildLivingEntityPins,
  LIVING_ENTITY_PROFILE_PROPS,
  buildPhenomenaSpreadPins,
  computeConvexHull,
  resolveEntityCoordinates,
  buildArtificialAgentPins,
  ARTIFICIAL_AGENT_PROFILE_PROPS,
  resolveDeepLocationPins,
  fetchEntityStatements,
  batchResolveCoordinates,
  fetchAllStatements
} from '@/lib/wikidataUtils';
import { fetchWikidataGeoshape, fetchGBIFOccurrences } from '@/lib/geoUtils';
import { CATEGORY_DEFS } from '@/lib/mapUtils';
import { csvRowsToPinDrafts } from '@/lib/csvUtils';
import { buildSessionSnapshot, saveSessionBlob, loadSessionBlob } from '@/lib/sessionUtils';
import { downloadJson, readJsonFile }                              from '@/lib/fileUtils';
import { resolveWebsiteDomain, fetchRdapForDomain } from '@/lib/rdapUtils';
import { fetchGridHourlyWeather } from '@/lib/openMeteoUtils';
import { fetchLocationBoundary } from '@/lib/nominatimUtils';
import {
  createPinRecord,
  validatePinRecord,
  getPinGroupId,
} from '@/lib/dataModel';
import {
  preparePinDrafts,
  createPinId,
  finalisePinDrafts,
  hasValidCoordinatePair,
} from '@/lib/pinUtils';
import { finalisePolygonDrafts } from '@/lib/polygonUtils';

// Application adapter for search Group resolution.
//
// Group construction and resolution belong to groupUtils.js.
// The interface supplies the reuse decision when one is available.

function resolveGroupForSearch(
  searchName,
  groups,
  { reuseExisting } = {}
) {
  const existing = findGroupByName(searchName, groups);

  let shouldReuse = false;

  if (existing) {
    shouldReuse = typeof reuseExisting === 'boolean'
      ? reuseExisting
      : window.confirm(
          `A timeline group called "${existing.name}" already exists.\n\n` +
          `Add new Pins to it?`
        );
  }

  const result = resolveSearchGroup(
    searchName,
    groups,
    { reuseExisting: shouldReuse }
  );

  return {
    groupId: result.group.id,
    groupColor: result.group.color,
    group: result.group,
    created: result.created,
    reused: result.reused,
  };
}



// The map interface decides whether an unresolved Pin should be
// manually located or given a Group fallback.
//
// The underlying location resolution remains in pinUtils.js.

function requestPinLocationDecision(draft) {
  const placeManually = window.confirm(
    `TimesPast could not find a location for:\n\n` +
    `"${draft.title}"\n\n` +
    `OK: Choose a location on the map.\n\n` +
    `Cancel: Use the nearest suitable Pin in this Group, ` +
    `or 0°, 0° if no Group location exists.`
  );

  return {
    action: placeManually ? 'manual' : 'fallback',
  };
}

export function useMapHandlers({
  // current state (read-only in handlers)
  events,
  filteredEvents,
  notes,
  groups,
  activeLayers,
  timeRange,
  comparisonEvents,
  lockedEventIds,
  markerRefs,
  polygons,
  weatherTrackCache,
  weatherActiveVariables,
  weatherShowBoundary,
  hiddenWeatherTrackKeys,
  pinYear,
  // state setters
  setEvents,
  setNotes,
  setGroups,
  setComparisonEvents,
  setHiddenEventIds,
  setLockedEventIds,
  setSelectedEvent,
  setActiveLayers,
  setTimeRange,
  setSearchQuery,
  pickingLocation,
  pendingLocationPin,
  setPickingLocation,
  setPendingLocationPin,
  setIsSearching,
  setLayoutMode,
  setQueryResults,
  setProfileData,
  setPolygons,
  setWeatherTrackCache,
  setWeatherActiveVariables,
  setWeatherShowBoundary,
  setHiddenWeatherTrackKeys,
  setPinYear,
  // console context
  con,
}) {

  // ── Pin visibility / lock ──────────────────────────────────────────────────

  const handleToggleVisible = useCallback((eventId) => {
    setHiddenEventIds(prev => {
      const n = new Set(prev);
      n.has(eventId) ? n.delete(eventId) : n.add(eventId);
      return n;
    });
  }, [setHiddenEventIds]);

  const handleToggleLock = useCallback((eventId) => {
    setLockedEventIds(prev => {
      const n = new Set(prev);
      n.has(eventId) ? n.delete(eventId) : n.add(eventId);
      return n;
    });
  }, [setLockedEventIds]);

  // ── Pin editing ───────────────────────────────────────────────────────────

  const handleEditEvent = useCallback((eventId, data) => {
    // Only propagate to the whole group if search_query is the sole field
    // being changed — that's a deliberate group rename from the layers panel.
    // All other edits (location, date, title etc.) affect only the one pin.
    const keys = Object.keys(data);
    const isGroupRenameOnly = keys.length === 1 && keys[0] === 'search_query';

    if (isGroupRenameOnly) {
      const target = events.find(e => e.id === eventId);
      if (target?.search_group) {
        setEvents(prev => prev.map(e =>
          e.search_group === target.search_group
            ? { ...e, search_query: data.search_query }
            : e
        ));
        return;
      }
    }
    setEvents(prev => prev.map(e => e.id === eventId ? { ...e, ...data } : e));
  }, [events, setEvents]);

  // ── Pin deletion ──────────────────────────────────────────────────────────

  const handleDeleteEvent = useCallback((eventId) => {
    if (lockedEventIds.has(eventId)) return;
    con?.log(`[map] deleted pin ${eventId}`);
    setEvents(prev => prev.filter(e => e.id !== eventId));
    setHiddenEventIds(prev => { const n = new Set(prev); n.delete(eventId); return n; });
    setLockedEventIds(prev => { const n = new Set(prev); n.delete(eventId); return n; });
  }, [lockedEventIds, setEvents, setHiddenEventIds, setLockedEventIds, con]);

  const handleClearAllPins = useCallback(() => {
    if (!window.confirm('Clear ALL pins? They will be gone for this session.')) return;
    setEvents([]);
    setHiddenEventIds(new Set());
    setLockedEventIds(new Set());
    setSelectedEvent(null);
    setComparisonEvents([]);
    con?.log('[map] all pins cleared');
  }, [setEvents, setHiddenEventIds, setLockedEventIds, setSelectedEvent, setComparisonEvents, con]);

  // ── Pin adding ────────────────────────────────────────────────────────────

   const handleAddPin = useCallback((pin) => {
    // Construct the record using the canonical data model.
    const newPin = createPinRecord({
  ...pin,
  source: 'User',
  location_status: 'user_placed',
  id: createPinId('manual'),
});

    // Refuse invalid records rather than allowing inconsistent data
    // into application state.
    const validationErrors = validatePinRecord(newPin);

    if (validationErrors.length > 0) {
      const message = validationErrors.join(' ');
      con?.error(`[map] manual Pin rejected: ${message}`);
      throw new Error(message);
    }

    setEvents(prev => [...prev, newPin]);
    setPickingLocation({ active: false, lat: null, lng: null });

    con?.log(`[map] manual pin added: "${newPin.title}" (${newPin.year})`);
  }, [setEvents, setPickingLocation, con]);

  // ── Groups ────────────────────────────────────────────────────────────────

  const handleCreateGroup = useCallback(() => {
  const name = window.prompt('Group name:', 'My Group');

  if (!name?.trim()) return;

  try {
    const group = createGroup(name.trim(), {
      groups,
      idPrefix: 'group',
    });

    setGroups(prev => addGroupIfMissing(prev, group));

    con?.log(`[map] group created: "${group.name}"`);

  } catch (err) {
    con?.error(`[map] could not create Group: ${err.message}`);
  }
}, [groups, setGroups, con]);

    const handleRenameGroup = useCallback((groupId, newName) => {
    try {
      const updatedGroups = renameGroup(
        groups,
        groupId,
        newName
      );

      setGroups(updatedGroups);

      const renamedGroup = updatedGroups.find(
        group => group.id === groupId
      );

      con?.log(
        `[map] group ${groupId} renamed to "${renamedGroup.name}"`
      );

    } catch (err) {
      con?.error(`[map] could not rename Group: ${err.message}`);
    }
  }, [groups, setGroups, con]);

  // ── Navigation ────────────────────────────────────────────────────────────

  const handleNavigate = useCallback((targetEvent) => {
    setSelectedEvent(targetEvent);
    const marker = markerRefs.current[targetEvent.id];
    if (marker) marker.openPopup();
  }, [setSelectedEvent, markerRefs]);

  // ── Comparison ────────────────────────────────────────────────────────────

  const addToComparison = useCallback((event) => {
    if (comparisonEvents.length < 4 && !comparisonEvents.find(e => e.id === event.id)) {
      setComparisonEvents(prev => [...prev, event]);
    }
  }, [comparisonEvents, setComparisonEvents]);

  const removeFromComparison = useCallback((eventId) => {
    setComparisonEvents(prev => prev.filter(e => e.id !== eventId));
  }, [setComparisonEvents]);

  // ── Session ───────────────────────────────────────────────────────────────

  const handleSaveSession = useCallback((sessionData) => {
    const fullData = buildSessionSnapshot({
      events,
      notes,
      groups,
      activeLayers,
      timeRange,
      polygons,
      weatherTrackCache,
      weatherActiveVariables,
      weatherShowBoundary,
      hiddenWeatherTrackKeys,
      pinYear,
    });

    try {
      saveSessionBlob(sessionData.id, fullData);

      con?.success(
        `[session] saved: "${sessionData.name}" — ` +
        `${events.length} Pin(s), ${notes.length} note(s), ` +
        `${Object.keys(fullData.weatherTrackCache).length} Weather Track(s)`
      );
    } catch (err) {
      con?.error(`[session] save failed: ${err.message}`);
    }
  }, [
    events,
    notes,
    groups,
    activeLayers,
    timeRange,
    polygons,
    weatherTrackCache,
    weatherActiveVariables,
    weatherShowBoundary,
    hiddenWeatherTrackKeys,
    pinYear,
    con,
  ]);


  const handleLoadSession = useCallback((sessionData) => {
    try {
      const data = loadSessionBlob(sessionData.id);

      if (data) {
        if (Array.isArray(data.events)) {
          setEvents(data.events);
        }

        if (Array.isArray(data.notes)) {
          setNotes(data.notes);
        }

        if (Array.isArray(data.groups)) {
          setGroups(data.groups);
        }

        if (Array.isArray(data.activeLayers)) {
          setActiveLayers(data.activeLayers);
        }

        if (data.timeRange) {
          setTimeRange(data.timeRange);
        }

        if (Array.isArray(data.polygons)) {
          setPolygons(data.polygons);
        }

        if (data.weatherTrackCache && typeof data.weatherTrackCache === 'object') {
          setWeatherTrackCache(data.weatherTrackCache);
        }

        if (Array.isArray(data.weatherActiveVariables)) {
          setWeatherActiveVariables(data.weatherActiveVariables);
        }

        if (typeof data.weatherShowBoundary === 'boolean') {
          setWeatherShowBoundary(data.weatherShowBoundary);
        }

        if (Array.isArray(data.hiddenWeatherTrackKeys)) {
          setHiddenWeatherTrackKeys(new Set(data.hiddenWeatherTrackKeys));
        }

        if (Number.isFinite(data.pinYear)) {
          setPinYear(data.pinYear);
        }

        con?.success(
          `[session] loaded: "${sessionData.name}" — ` +
          `${data.events?.length || 0} Pin(s), ` +
          `${Object.keys(data.weatherTrackCache || {}).length} Weather Track(s)`
        );
      } else {
        if (sessionData.activeLayers) {
          setActiveLayers(sessionData.activeLayers);
        }

        if (sessionData.timeRange) {
          setTimeRange(sessionData.timeRange);
        }

        con?.warn(
          `[session] "${sessionData.name}" has no saved data — view settings restored only`
        );
      }
    } catch (err) {
      con?.error(`[session] load failed: ${err.message}`);
    }
  }, [
    setEvents,
    setNotes,
    setGroups,
    setActiveLayers,
    setTimeRange,
    setPolygons,
    setWeatherTrackCache,
    setWeatherActiveVariables,
    setWeatherShowBoundary,
    setHiddenWeatherTrackKeys,
    setPinYear,
    con,
  ]);


  const handleExportData = useCallback((sessionInfo, filenameOverride = null) => {
    const fullData = buildSessionSnapshot({
      events,
      notes,
      groups,
      activeLayers,
      timeRange,
      polygons,
      weatherTrackCache,
      weatherActiveVariables,
      weatherShowBoundary,
      hiddenWeatherTrackKeys,
      pinYear,
    });

    // Preserve the existing export format, with view settings inside "session".
    const {
      activeLayers: exportedActiveLayers,
      timeRange: exportedTimeRange,
      ...exportCollections
    } = fullData;

    const exportData = {
      ...exportCollections,
      session: {
        ...sessionInfo,
        activeLayers: exportedActiveLayers,
        timeRange: exportedTimeRange,
      },
    };

    const defaultName =
      `timespast-export-${new Date().toISOString().split('T')[0]}.json`;

    downloadJson(
      exportData,
      filenameOverride ? `${filenameOverride}.json` : defaultName
    );

    con?.success('[session] data exported');
  }, [
    events,
    notes,
    groups,
    activeLayers,
    timeRange,
    polygons,
    weatherTrackCache,
    weatherActiveVariables,
    weatherShowBoundary,
    hiddenWeatherTrackKeys,
    pinYear,
    con,
  ]);


  const handleImportData = useCallback(async () => {
    try {
      const data = await readJsonFile();

      const hasEvents = Array.isArray(data.events);
      const hasNotes = Array.isArray(data.notes);
      const hasGroups = Array.isArray(data.groups);
      const hasPolygons = Array.isArray(data.polygons);

      const hasWeatherTrackCache =
        data.weatherTrackCache &&
        typeof data.weatherTrackCache === 'object' &&
        !Array.isArray(data.weatherTrackCache);

      // Restore the supplied collections.
      if (hasEvents) {
        setEvents(data.events);
      }

      if (hasNotes) {
        setNotes(data.notes);
      }

      if (hasPolygons) {
        setPolygons(data.polygons);
      }

      // Restore canonical Groups, then reconstruct any missing Groups
      // referenced by legacy Pins.
      if (hasGroups || hasEvents) {
        const importedGroups = hasGroups ? data.groups : [];
        const importedEvents = hasEvents ? data.events : [];

        const reconciledGroups = reconcileGroupsWithPins(
          importedGroups,
          importedEvents
        );

        setGroups(reconciledGroups);
      }

      // Restore Weather source data and display settings.
      if (hasWeatherTrackCache) {
        setWeatherTrackCache(data.weatherTrackCache);
      }

      if (Array.isArray(data.weatherActiveVariables)) {
        setWeatherActiveVariables(data.weatherActiveVariables);
      }

      if (typeof data.weatherShowBoundary === 'boolean') {
        setWeatherShowBoundary(data.weatherShowBoundary);
      }

      if (Array.isArray(data.hiddenWeatherTrackKeys)) {
        setHiddenWeatherTrackKeys(new Set(data.hiddenWeatherTrackKeys));
      }

      if (Number.isFinite(data.pinYear)) {
        setPinYear(data.pinYear);
      }

      // Restore view settings from the session section.
      const importedActiveLayers = Array.isArray(data.session?.activeLayers)
        ? data.session.activeLayers
        : data.activeLayers;

      if (Array.isArray(importedActiveLayers)) {
        setActiveLayers(importedActiveLayers);
      }

      const importedTimeRange = data.session?.timeRange ?? data.timeRange;

      if (importedTimeRange) {
        setTimeRange(importedTimeRange);
      }

      con?.success(
        `[session] imported ${data.events?.length || 0} Pin(s), ` +
        `${data.polygons?.length || 0} Polygon(s) and ` +
        `${Object.keys(data.weatherTrackCache || {}).length} Weather Track(s)`
      );

    } catch (err) {
      con?.error(`[session] import failed: ${err.message}`);
    }
  }, [
    setEvents,
    setNotes,
    setGroups,
    setPolygons,
    setWeatherTrackCache,
    setWeatherActiveVariables,
    setWeatherShowBoundary,
    setHiddenWeatherTrackKeys,
    setPinYear,
    setActiveLayers,
    setTimeRange,
    con,
  ]);


  const handleClearSession = useCallback(() => {
    if (!window.confirm('Clear session? This will remove all pins and notes from the map.')) return;
    setEvents([]);
    setNotes([]);
    setGroups([]);
    setActiveLayers(['people']);
    setTimeRange({ start: -3000, end: new Date().getFullYear() });
    setSearchQuery('');
    setComparisonEvents([]);
    setSelectedEvent(null);
    setHiddenEventIds(new Set());
    setLockedEventIds(new Set());
    con?.log('[session] cleared');
  }, [setEvents, setNotes, setGroups, setActiveLayers, setTimeRange, setSearchQuery,
      setComparisonEvents, setSelectedEvent, setHiddenEventIds, setLockedEventIds, con]);



   // ── CSV Pin import ─────────────────────────────────────────────────────────

  const handleImportEvents = useCallback((
    pinRows,
    fileName,
    suppliedGroups = []
  ) => {
    try {
      if (!Array.isArray(pinRows)) {
        throw new TypeError('Imported CSV Pin rows must be an array.');
      }

      if (!Array.isArray(suppliedGroups)) {
        throw new TypeError('Imported CSV Groups must be an array.');
      }

      const conversion = csvRowsToPinDrafts(
        pinRows,
        { groups: suppliedGroups }
      );

      // Group drafts by their actual Group and original search query.
      // Each batch therefore receives the correct canonical metadata.
      const buckets = new Map();

      for (const draft of conversion.drafts) {
        const groupId = draft.group_id ?? null;
        const sourceQuery = draft.source_query ?? null;
        const key = JSON.stringify([groupId, sourceQuery]);

        if (!buckets.has(key)) {
          buckets.set(key, {
            groupId,
            sourceQuery,
            drafts: [],
          });
        }

        buckets.get(key).drafts.push(draft);
      }

      const importedPins = [];
      const idMap = Object.create(null);

      for (const bucket of buckets.values()) {
        let draftsToPrepare = bucket.drafts;

        // An ungrouped Pin must not inherit a location from another
        // ungrouped Pin. There is no Group relationship to follow.
        // Resolve missing locations at the origin instead.
        if (bucket.groupId == null) {
          draftsToPrepare = bucket.drafts.map(draft =>
            hasValidCoordinatePair(draft.latitude, draft.longitude)
              ? draft
              : {
                  ...draft,
                  latitude: 0,
                  longitude: 0,
                  location_status: 'origin_fallback',
                }
          );
        }

        const preparation = preparePinDrafts(
          draftsToPrepare,
          {
            existingPins: [...events, ...importedPins],
            groupId: bucket.groupId,
            sourceQuery: bucket.sourceQuery,
            idPrefix: 'csv',
            chooseUnresolvedLocation: () => ({
              action: 'fallback',
            }),
          }
        );

        for (const pin of preparation.pins) {
          const {
            __csv_source_id: sourceId,
            ...canonicalPin
          } = pin;

          if (sourceId) {
            idMap[sourceId] = canonicalPin.id;
          }

          importedPins.push(canonicalPin);
        }

        for (const resolution of preparation.resolutions) {
          if (resolution.location_status === 'group_fallback') {
            con?.log(
              `[import] "${resolution.title}" inherited a location from Pin ${resolution.fallbackPinId}`
            );
          } else if (
            resolution.location_status === 'origin_fallback'
          ) {
            con?.warn(
              `[import] "${resolution.title}" had no known Group location and was placed at 0°, 0°`
            );
          }
        }
      }

      // Add the supplied Group records without overwriting existing
      // Groups with the same ID. Empty Groups are retained as well.
      setGroups(prev =>
        suppliedGroups.reduce(
          (collection, group) => addGroupIfMissing(collection, group),
          prev
        )
      );

            if (importedPins.length > 0) {
        setEvents(prev => [...prev, ...importedPins]);

        // Expand the timeline window to include newly imported Pins.
        // Existing boundaries are preserved wherever possible.
        let importedStart = Infinity;
        let importedEnd = -Infinity;

        for (const pin of importedPins) {
          if (!Number.isInteger(pin.year)) continue;

          importedStart = Math.min(importedStart, pin.year);
          importedEnd = Math.max(importedEnd, pin.year);
        }

        if (
          Number.isFinite(importedStart) &&
          Number.isFinite(importedEnd)
        ) {
          setTimeRange(previousRange => ({
            start: Math.min(previousRange.start, importedStart),
            end: Math.max(previousRange.end, importedEnd),
          }));
        }
      }

      const newGroupCount = suppliedGroups.filter(group =>
        !groups.some(existing => existing.id === group.id)
      ).length;

      con?.success(
        `[import] imported ${importedPins.length} Pin(s) and ` +
        `${newGroupCount} Group(s) from "${fileName || 'CSV file'}"`
      );

      return {
        importedPins,
        idMap,
        failed: false,
      };

    } catch (err) {
      con?.error(`[import] CSV import failed: ${err.message}`);
      con?.error(err.stack || '');

      return {
        importedPins: [],
        idMap: {},
        failed: true,
      };
    }
  }, [events, groups, setEvents, setGroups, setTimeRange, con]);


  // ── Layout switch ─────────────────────────────────────────────────────────

  const switchLayout = useCallback((mode) => {
    setLayoutMode(mode);
    localStorage.setItem('timespast_layout', mode);
    con?.log(`[layout] switched to ${mode}`);
  }, [setLayoutMode, con]);

  // ── Wikidata 'people' searches ─────────────────────────────────────────────────────

    // ── People timeline application adapter ────────────────────────────────────
  //
  // Wikidata discovery and interpretation now live in wikidataUtils.
  // This handler only coordinates Groups, location resolution and state.

  const handleSparqlSearch = useCallback(async (
    qid,
    entityLabel,
    searchTerm,
    groupOptions = {}
  ) => {
    if (!qid) return;

    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[people] finish the current location queue before starting another search'
      );
      return;
    }

    const originalQuery = String(
      searchTerm || entityLabel || ''
    ).trim();

    setIsSearching(true);

    try {
      const result = await buildPeopleTimelinePins(
        qid,
        entityLabel || originalQuery,
        {
          searchTerm: originalQuery,
          con,
        }
      );

      if (!result.pins.length) {
        con?.warn(
          `[people] no dated timeline information found for "${entityLabel}"`
        );
        return;
      }

      const personName = result.personName || entityLabel;

      // Resolve the application Group.
      const { groupId, group } = resolveGroupForSearch(
  personName,
  groups,
  groupOptions
);

      const preparation = preparePinDrafts(
  result.pins,
  {
    existingPins: events,
    groupId,
    sourceQuery: originalQuery,
    idPrefix: 'people',

    chooseUnresolvedLocation: (draft) => {
      const placeManually = window.confirm(
        `TimesPast could not find a location for:\n\n` +
        `"${draft.title}"\n\n` +
        `OK: Choose a location on the map.\n\n` +
        `Cancel: Use the nearest suitable Pin in this Group, ` +
        `or 0°, 0° if no Group location exists.`
      );

      return {
        action: placeManually ? 'manual' : 'fallback',
      };
    },
  }
);

const committedPins = preparation.pins;

const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
  draft,
  groupId,
  sourceQuery: originalQuery,
  idPrefix: 'people',
}));

for (const resolution of preparation.resolutions) {
  if (resolution.location_status === 'origin_fallback') {
    con?.warn(
      `[people] "${resolution.title}" placed at 0°, 0° because no Group location was available`
    );
  } else if (resolution.location_status === 'group_fallback') {
    con?.log(
      `[people] "${resolution.title}" inherited the location of Pin ${resolution.fallbackPinId}`
    );
  }
}

if (committedPins.length > 0) {
  setEvents(prev => [...prev, ...committedPins]);
}

      // Register the Group once.
      setGroups(prev => addGroupIfMissing(prev, group));

      // Start sequential manual location selection, if necessary.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[people] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[people] prepared ${committedPins.length + manualLocationQueue.length} ` +
        `Pin(s) for "${personName}"`
      );

    } catch (err) {
      con?.error(`[people] timeline search failed: ${err.message}`);
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);

    const handleCustomQuery = useCallback(async (
    qid,
    entityLabel,
    activeCategories,
    selectedPids,
    searchTerm,
    groupOptions = {}
  ) => {
    if (!qid) return;

    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[custom] finish the current location queue before starting another search'
      );
      return;
    }

    const originalQuery = String(
      searchTerm || entityLabel || ''
    ).trim();

    setIsSearching(true);
    con?.log(`[custom] querying: ${entityLabel} (${qid})`);

    try {
      const active = CATEGORY_DEFS.filter(category =>
        activeCategories.includes(category.id)
      );

      const propertyIds = active
        .map(category => selectedPids[category.id])
        .filter(Boolean);

      if (!propertyIds.length) {
        con?.warn('[custom] no properties selected');
        return;
      }

      const rows = await fetchEntityProperties(
        qid,
        propertyIds,
        { con }
      );

      if (!rows.length) {
        con?.warn(`[custom] no results for "${entityLabel}"`);
        return;
      }

      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });
      const drafts = [];

      // Interpret the returned Wikidata bindings and create clean drafts.
      for (const [rowIndex, row] of rows.entries()) {
        for (const category of active) {
          const propertyId = selectedPids[category.id];
          const binding = row[`p${propertyId}`];
          const labelBinding = row[`p${propertyId}Label`];

          if (!binding) {
            con?.warn(
              `[custom] no value for ${category.label} ` +
              `(${propertyId}) in row ${rowIndex + 1}`
            );
            continue;
          }

          const resolved = await resolveBinding(
            binding,
            labelBinding,
            { con }
          );

          if (!resolved) continue;

          const draft = resolvedBindingToPinDraft(
            resolved,
            {
              entityLabel,
              category: category.targetLayer,
              significance: 'national',
              wikipediaUrl,
            }
          );

          if (draft) {
            const locationDescription =
              draft.latitude == null || draft.longitude == null
                ? 'location unresolved'
                : `at ${draft.latitude.toFixed(3)}, ${draft.longitude.toFixed(3)}`;

            con?.log(
              `[custom] Pin draft: "${draft.title}" ${locationDescription}`
            );

            drafts.push(draft);
          }
        }
      }

      // Retain the existing image-discovery behaviour.
      const imageUrl = (() => {
        for (const row of rows) {
          for (const binding of Object.values(row)) {
            const value = binding?.value || '';

            if (
              value.includes('Special:FilePath') ||
              /\.(jpg|jpeg|png|gif|webp)/i.test(value)
            ) {
              return value;
            }
          }
        }

        return null;
      })();

      if (imageUrl) {
        drafts.forEach(draft => {
          draft.image_url = imageUrl;
        });

        con?.log(`[custom] image found: ${imageUrl}`);
      }

      // Keep raw results available when none can become useful Pins.
      if (!drafts.length) {
        con?.warn(
          `[custom] no mappable results found for "${entityLabel}" — showing raw results`
        );

        setQueryResults?.({ rows, entityLabel });
        return;
      }

      // Resolve the Group only after confirming that there are
      // useful results to put into it.
      const {
        group,
        groupId,
      } = resolveGroupForSearch(
        entityLabel,
        groups,
        groupOptions
      );

      // Canonicalise the drafts and resolve missing locations.
      const preparation = preparePinDrafts(
        drafts,
        {
          existingPins: events,
          groupId,
          sourceQuery: originalQuery,
          idPrefix: 'custom',
          chooseUnresolvedLocation: requestPinLocationDecision,
        }
      );

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: originalQuery,
        idPrefix: 'custom',
      }));

      if (preparation.pins.length > 0) {
        setEvents(prev => [
          ...prev,
          ...preparation.pins,
        ]);
      }

      // Register the Group through the shared Group utility.
      setGroups(prev => addGroupIfMissing(prev, group));

      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[custom] "${resolution.title}" placed at 0°, 0° ` +
            `because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[custom] "${resolution.title}" inherited the location ` +
            `of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[custom] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[custom] prepared ${
          preparation.pins.length + manualLocationQueue.length
        } Pin(s) for "${entityLabel}"`
      );

    } catch (err) {
      con?.error(`[custom] failed: ${err.message}`);
      con?.error(err.stack || '');
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    setQueryResults,
    con,
  ]);

  //-------------------------------------------------------

   const handleEventSearch = useCallback(async (
    qid,
    label,
    searchTerm,
    groupOptions = {}
  ) => {
    if (!qid) return;

    // Do not start another search while Pins are awaiting manual placement.
    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[events] finish the current location queue before starting another search'
      );
      return;
    }

    const originalQuery = String(
      searchTerm || label || ''
    ).trim();

    setIsSearching(true);
    con?.log(`[events] searching: ${label} (${qid})`);

    try {
      // Retrieve the event's dates and geographical information.
      const eventData = await fetchEventData(qid, { con });

      if (!eventData) {
        con?.warn(`[events] no data returned for "${label}"`);
        return;
      }

      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });

      // Construct clean Pin drafts. Group assignment, IDs and location
      // resolution are handled separately.
      const drafts = buildEventPinDrafts(
        eventData,
        label,
        wikipediaUrl
      );

      if (!drafts.length) {
        con?.warn(
          `[events] no temporal data found for "${label}" — try Custom Query for more options`
        );
        return;
      }

      // Resolve the application Group.
      const { groupId, group } = resolveGroupForSearch(
        label,
        groups,
        groupOptions
      );

      // Prepare canonical Pins and identify those requiring manual placement.
      const preparation = preparePinDrafts(
        drafts,
        {
          existingPins: events,
          groupId,
          sourceQuery: originalQuery,
          idPrefix: 'events',

          chooseUnresolvedLocation: (draft) => {
            const placeManually = window.confirm(
              `TimesPast could not find a location for:\n\n` +
              `"${draft.title}"\n\n` +
              `OK: Choose a location on the map.\n\n` +
              `Cancel: Use the nearest suitable Pin in this Group, ` +
              `or 0°, 0° if no Group location exists.`
            );

            return {
              action: placeManually ? 'manual' : 'fallback',
            };
          },
        }
      );

      const committedPins = preparation.pins;

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: originalQuery,
        idPrefix: 'events',
      }));

      // Commit immediately resolved Pins.
      if (committedPins.length > 0) {
        setEvents(prev => [...prev, ...committedPins]);
      }

      // Register the Group once.
      setGroups(prev => addGroupIfMissing(prev, group));

      // Report automatic location resolutions.
      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[events] "${resolution.title}" placed at 0°, 0° because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[events] "${resolution.title}" inherited the location of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      // Start sequential manual location selection, if necessary.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[events] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[events] prepared ${
          committedPins.length + manualLocationQueue.length
        } Pin(s) for "${label}"`
      );

    } catch (err) {
      con?.error(`[events] search failed: ${err.message}`);
      con?.error(err.stack || '');
    } finally {
      setIsSearching(false);
    }

  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);



  // ── Notes ─────────────────────────────────────────────────────────────────

const handleSaveNote = useCallback((noteData) => {
  const parentPin = noteData.parent_pin_id
    ? events.find(e => e.id === noteData.parent_pin_id)
    : null;

  const groupPin = !parentPin && noteData.search_group
    ? events.find(e =>
        e.search_group === noteData.search_group &&
        (e.latitude !== 0 || e.longitude !== 0)
      )
    : null;

  const locationSource = parentPin || groupPin;

  const note = {
    ...noteData,
    id:         `note_${Date.now()}`,
    type:       'note',
    latitude:   locationSource?.latitude  ?? 0,
    longitude:  locationSource?.longitude ?? 0,
    created_at: new Date().toISOString(),
  };
  setNotes(prev => [...prev, note]);
  con?.success(`[note] saved: "${note.title}"${parentPin ? ` → attached to "${parentPin.title}"` : ''}`);
}, [events, setNotes, con]);

const handleImportNotes = useCallback((
  importedNotes,
  freshEvents = []
) => {
  const allEventSources = [...events, ...freshEvents];

  const resolved = importedNotes.map(note => {
    const parentPin = note.parent_pin_id
      ? allEventSources.find(e => e.id === note.parent_pin_id)
      : null;

    const noteGroupId = note.group_id ?? note.search_group;

    const groupPin = !parentPin && noteGroupId
      ? allEventSources.find(e =>
          getPinGroupId(e) === noteGroupId &&
          hasValidCoordinatePair(e.latitude, e.longitude) &&
          e.location_status !== 'origin_fallback'
        )
      : null;

    const locationSource = parentPin || groupPin;

    return {
      ...note,
      latitude: locationSource?.latitude ?? 0,
      longitude: locationSource?.longitude ?? 0,
    };
  });

  setNotes(prev => [...prev, ...resolved]);

  con?.success(`[note] imported ${resolved.length} note(s)`);
}, [events, setNotes, con]);

const handlePinNote = useCallback((noteId, pinId) => {
  setNotes(prev => prev.map(n => n.id === noteId ? { ...n, parent_pin_id: pinId } : n));
}, [setNotes]);

// ── Organisation search ───────────────────────────────────────────────────

const handleOrgSearch = useCallback(async (
  qid,
  label,
  searchTerm,
  groupOptions = {}
) => {
  if (!qid) return;

  // Do not interrupt an unfinished manual location sequence.
  if (pendingLocationPin?.type === 'pin-location-queue') {
    con?.warn(
      '[orgs] finish the current location queue before starting another search'
    );
    return;
  }

  const originalQuery = String(
    searchTerm || label || ''
  ).trim();

  setIsSearching(true);
  con?.log(`[orgs] searching: ${label} (${qid})`);

  try {
    // Retrieve Organisation information and construct Pin drafts.
    const { pins: drafts, orgName, wikipediaUrl } =
      await buildOrgSearchPins(qid, label, { con });

    if (!drafts.length) {
      con?.warn(`[orgs] no dated or located information found for "${label}"`);
      return;
    }

    // Resolve the application Group.
    const { groupId, group } = resolveGroupForSearch(
      orgName,
      groups,
      groupOptions
    );

    // Prepare canonical Pins and resolve missing locations.
    const preparation = preparePinDrafts(
      drafts,
      {
        existingPins: events,
        groupId,
        sourceQuery: originalQuery,
        idPrefix: 'orgs',

        chooseUnresolvedLocation: (draft) => {
          const placeManually = window.confirm(
            `TimesPast could not find a location for:\n\n` +
            `"${draft.title}"\n\n` +
            `OK: Choose a location on the map.\n\n` +
            `Cancel: Use the nearest suitable Pin in this Group, ` +
            `or 0°, 0° if no Group location exists.`
          );

          return {
            action: placeManually ? 'manual' : 'fallback',
          };
        },
      }
    );

    const committedPins = preparation.pins;

    const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
      draft,
      groupId,
      sourceQuery: originalQuery,
      idPrefix: 'orgs',
    }));

    // Commit immediately resolved Pins.
    if (committedPins.length > 0) {
      setEvents(prev => [...prev, ...committedPins]);
    }

    // Register the Group once.
    setGroups(prev => addGroupIfMissing(prev, group));

    // Report automatic location resolutions.
    for (const resolution of preparation.resolutions) {
      if (resolution.location_status === 'origin_fallback') {
        con?.warn(
          `[orgs] "${resolution.title}" placed at 0°, 0° because no Group location was available`
        );
      } else if (resolution.location_status === 'group_fallback') {
        con?.log(
          `[orgs] "${resolution.title}" inherited the location of Pin ${resolution.fallbackPinId}`
        );
      }
    }

    // Start sequential manual location selection, if necessary.
    if (manualLocationQueue.length > 0) {
      setPendingLocationPin({
        type: 'pin-location-queue',
        queue: manualLocationQueue,
      });

      setPickingLocation({
        active: true,
        lat: null,
        lng: null,
      });

      con?.log(
        `[orgs] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
      );
    }

    con?.success(
      `[orgs] prepared ${
        committedPins.length + manualLocationQueue.length
      } Pin(s) for "${orgName}"`
    );

  } catch (err) {
    con?.error(`[orgs] search failed: ${err.message}`);
    con?.error(err.stack || '');
  } finally {
    setIsSearching(false);
  }
}, [
  events,
  groups,
  pendingLocationPin,
  setEvents,
  setGroups,
  setIsSearching,
  setPendingLocationPin,
  setPickingLocation,
  con,
]);

//---------------------------------org profiler

const handleOrgProfile = useCallback(async (qid, label) => {
  if (!qid) return;

  setIsSearching(true);
  con?.log(`[orgs] profiling: ${label} (${qid})`);

  try {
    const [profileResult, wikipediaUrl] = await Promise.all([
      fetchEntityProfile(qid, ORG_PROFILE_PROPS, { con }),
      resolveWikipediaUrl(qid, { con }),
    ]);

    if (!profileResult.properties.length) {
      con?.warn(`[orgs] no profile data found for "${label}"`);
      setIsSearching(false);
      return;
    }

    setProfileData({
      qid,
      label,
      entityType: 'organisation',
      properties: profileResult.properties,
      wikipediaUrl,
    });

    con?.success(
      `[orgs] profile loaded for "${label}" (${profileResult.properties.length} properties)`
    );
  } catch (err) {
    con?.error(`[orgs] profile failed: ${err.message}`);
  }

  setIsSearching(false);
}, [setIsSearching, setProfileData, con]);



    // ── People profile application adapter ────────────────────────────────────

  const handlePersonProfile = useCallback(async (qid, label) => {
    if (!qid) return;

    setIsSearching(true);
    con?.log(`[people] profiling: ${label} (${qid})`);

    try {
      const profile = await fetchPeopleProfile(qid, label, { con });

      if (!profile.properties.length) {
        con?.warn(`[people] no profile data found for "${label}"`);
        return;
      }

      setProfileData(profile);

      con?.success(
        `[people] profile loaded for "${label}" (${profile.properties.length} properties)`
      );

    } catch (err) {
      con?.error(`[people] profile failed: ${err.message}`);
    } finally {
      setIsSearching(false);
    }
  }, [setIsSearching, setProfileData, con]);


    // ── Complete one queued location selection ─────────────────────────────────

  const handleCompletePendingLocation = useCallback((location) => {
    if (pendingLocationPin?.type !== 'pin-location-queue') {
      return;
    }

    const [current, ...remaining] = pendingLocationPin.queue;

    if (!current) {
      setPendingLocationPin(null);
      return;
    }

    const latitude = Number(location?.lat);
    const longitude = Number(location?.lng);

    if (!hasValidCoordinatePair(latitude, longitude)) {
      con?.warn('[pin-location] invalid location selected; please try again');
      return;
    }

    try {
      const [pin] = finalisePinDrafts([
        {
          ...current.draft,
          latitude,
          longitude,
          location_status: 'user_placed',
        },
      ], {
        groupId: current.groupId,
        sourceQuery: current.sourceQuery,
        idPrefix: current.idPrefix,
        defaultLocationStatus: 'user_placed',
      });

      setEvents(prev => [...prev, pin]);

      if (remaining.length > 0) {
        setPendingLocationPin({
          ...pendingLocationPin,
          queue: remaining,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[pin-location] placed "${pin.title}" — ${remaining.length} location(s) remaining`
        );

      } else {
        setPendingLocationPin(null);

        setPickingLocation({
          active: false,
          lat: null,
          lng: null,
        });

        con?.success('[pin-location] all pending locations resolved');
      }

    } catch (err) {
      con?.error(`[pin-location] could not finalise selected location: ${err.message}`);
    }
  }, [
    pendingLocationPin,
    setEvents,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);

    // ── Living entities — individual animal search ────────────────────────────

   const handleLivingEntitySearch = useCallback(async (qid, label) => {
    if (!qid) return;

    setIsSearching(true);
    con?.log(`[livingEntities] individual: "${label}" (${qid})`);

    try {
      const { pins, entityName } = await buildLivingEntityPins(qid, label, { con });

      if (!pins.length) {
        con?.warn(`[livingEntities] no location/date data for "${label}"`);
        return;
      }

      // Resolve the application Group.
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);

      // Prepare canonical Pins and identify those requiring manual placement.
      const preparation = preparePinDrafts(
        pins,
        {
          existingPins: events,
          groupId,
          sourceQuery: label,
          idPrefix: 'living',

          chooseUnresolvedLocation: (draft) =>
            requestPinLocationDecision(draft),
        }
      );

      const committedPins = preparation.pins;

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: label,
        idPrefix: 'living',
      }));

      // Commit immediately resolved Pins.
      if (committedPins.length > 0) {
        setEvents(prev => [...prev, ...committedPins]);
      }

      // Register the Group once.
      setGroups(prev =>
        prev.some(group => group.id === groupId)
          ? prev
          : [...prev, {
              id: groupId,
              name: label,
              color: groupColor,
            }]
      );

      // Report automatic location resolutions.
      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[livingEntities] "${resolution.title}" placed at 0°, 0° because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[livingEntities] "${resolution.title}" inherited the location of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      // Start sequential manual location selection, if necessary.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[livingEntities] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[livingEntities] prepared ${committedPins.length + manualLocationQueue.length} ` +
        `Pin(s) for "${entityName}"`
      );

    } catch (err) {
      con?.error(`[livingEntities] individual search failed: ${err.message}`);
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);

  // ── Living entities — species range (polygon) search ─────────────────────

    // ── Living entities — species range (polygon) search ─────────────────────

  const handleSpeciesRange = useCallback(async (
    qid,
    label,
    { useWikidata = true, useGBIF = false } = {}
  ) => {
    if (!qid) return;

    setIsSearching(true);
    con?.log(
      `[livingEntities] range: "${label}" (${qid}) ` +
      `wikidata=${useWikidata} GBIF=${useGBIF}`
    );

    const polygonDrafts = [];

    try {
      if (useWikidata) {
        const geoshape = await fetchWikidataGeoshape(qid, { con });

        if (geoshape) {
          polygonDrafts.push({
            title: label,
            category: 'species_range',
            layer: 'livingEntities',
            description: `Wikidata geoshape (P3896) for ${label}.`,
            geojson: geoshape,
            color: '#65a30d',
            source: 'wikidata',
          });

          con?.success(
            `[livingEntities] Wikidata geoshape loaded for "${label}"`
          );
        } else {
          con?.warn(
            `[livingEntities] no Wikidata geoshape (P3896) for "${label}"`
          );
        }
      }

      if (useGBIF) {
        const gbifGeoJson = await fetchGBIFOccurrences(label, { con });

        if (gbifGeoJson) {
          polygonDrafts.push({
            title: label,
            category: 'occurrence_range',
            layer: 'livingEntities',
            description: `GBIF occurrence distribution for ${label}.`,
            geojson: gbifGeoJson,
            color: '#0ea5e9',
            source: 'gbif',
          });

          con?.success(
            `[livingEntities] GBIF occurrence range loaded for "${label}"`
          );
        } else {
          con?.warn(
            `[livingEntities] no GBIF occurrence data found for "${label}"`
          );
        }
      }

      if (polygonDrafts.length > 0) {
        // Reuse the Group created by an individual search for this entity.
        // If no such Group exists yet, create one for the Polygon records.
        const { group } = resolveGroupForSearch(
          label,
          groups,
          { reuseExisting: true }
        );

        const newPolygons = finalisePolygonDrafts(
          polygonDrafts,
          {
            groupId: group.id,
            sourceQuery: label,
            idPrefix: 'living',
          }
        );

        setGroups(prev => addGroupIfMissing(prev, group));
        setPolygons(prev => [...prev, ...newPolygons]);

        con?.success(
          `[livingEntities] added ${newPolygons.length} Polygon(s) ` +
          `to Group "${group.name}"`
        );
      } else {
        con?.warn(
          `[livingEntities] no polygon data found for "${label}" — check sources`
        );
      }
    } catch (err) {
      con?.error(`[livingEntities] species range failed: ${err.message}`);
    } finally {
      setIsSearching(false);
    }
  }, [groups, setGroups, setPolygons, setIsSearching, con]);

  // ── Living entities — profile viewer ─────────────────────────────────────

  const handleLivingEntityProfile = useCallback(async (qid, label) => {
    const [profileResult, wikipediaUrl] = await Promise.all([
      fetchEntityProfile(qid, LIVING_ENTITY_PROFILE_PROPS, { con }),
      resolveWikipediaUrl(qid, { con }),
    ]);
    setProfileData({ qid, label, entityType: 'livingEntity', properties: profileResult.properties, wikipediaUrl });
  }, [setProfileData, con]);

  //---handle remove polygon--------------------------------------
  const handleRemovePolygon = useCallback((polygonId) => {
    setPolygons(prev => prev.filter(p => p.id !== polygonId));
    con?.log(`[livingEntities] removed polygon overlay: ${polygonId}`);
  }, [setPolygons, con]);

     // ── Artificial agents — entity search ─────────────────────────────────────

  const handleArtificialAgentSearch = useCallback(async (
    qid,
    label,
    { depth = 2 } = {}
  ) => {
    if (!qid) return;

    // Do not interrupt an unfinished manual location sequence.
    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[artificialAgents] finish the current location queue before starting another search'
      );
      return;
    }

    setIsSearching(true);
    con?.log(
      `[artificialAgents] entity: "${label}" (${qid}) depth:${depth}`
    );

    try {
      const {
        pins,
        agentName,
        wikipediaUrl,
        locationResolved,
        inceptionYear,
      } = await buildArtificialAgentPins(qid, label, { con });

      let drafts = pins;

      // If the agent has no direct geographical location, explore its
      // Wikidata relationships for associated located entities.
      if (!locationResolved) {
        const baseYear = Number.isInteger(inceptionYear)
          ? inceptionYear
          : new Date().getFullYear();

        con?.log(
          `[artificialAgents] no direct location for "${agentName}" — ` +
          `starting graph walk (depth ${depth})`
        );

        const deepPins = await resolveDeepLocationPins(
          qid,
          agentName,
          baseYear,
          wikipediaUrl,
          { con, maxDepth: depth }
        );

        if (deepPins.length > 0) {
          drafts = deepPins;

          con?.log(
            `[artificialAgents] graph walk found ${deepPins.length} located relationship(s)`
          );
        } else if (drafts.length === 0) {
          // No dates, direct location or graph locations were found.
          // Retain the agent as an undated presence Pin and let the user
          // choose its geographical location.
          drafts = [{
            title: agentName,
            description: `${agentName} — location unknown.`,
            year: baseYear,
            date: null,
            latitude: null,
            longitude: null,
            category: 'artificialAgents',
            significance: 'national',
            source: 'Wikidata SPARQL',
            links: wikipediaUrl
              ? [{ label: 'Wikipedia', url: wikipediaUrl }]
              : [],
          }];
        }
      }

      if (drafts.length === 0) {
        con?.warn(
          `[artificialAgents] no usable Pin data found for "${agentName}"`
        );
        return;
      }

      // Resolve the application Group.
      const { groupId, group } = resolveGroupForSearch(
        agentName,
        groups
      );

      // Finalise all Pins through the shared canonical pipeline.
      const preparation = preparePinDrafts(
        drafts,
        {
          existingPins: events,
          groupId,
          sourceQuery: label,
          idPrefix: 'agents',
          chooseUnresolvedLocation: requestPinLocationDecision,
        }
      );

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: label,
        idPrefix: 'agents',
      }));

      // Commit located and automatically resolved Pins.
      if (preparation.pins.length > 0) {
        setEvents(prev => [...prev, ...preparation.pins]);
      }

      // Register the Group once, even if some Pins need manual locations.
      setGroups(prev => addGroupIfMissing(prev, group));

      // Report automatic location resolutions.
      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[artificialAgents] "${resolution.title}" placed at 0°, 0° ` +
            `because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[artificialAgents] "${resolution.title}" inherited the location ` +
            `of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      // Begin sequential manual placement for unresolved Pins.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[artificialAgents] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[artificialAgents] prepared ${
          preparation.pins.length + manualLocationQueue.length
        } Pin(s) for "${agentName}"`
      );

    } catch (err) {
      con?.error(
        `[artificialAgents] entity search failed: ${err.message}`
      );
      con?.error(err.stack || '');
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);



  // ── Artificial agents — profile viewer ───────────────────────────────────

    const handleArtificialAgentProfile = useCallback(async (qid, label, { useWikidata = true, useRdap = false } = {}) => {
    const [profileResult, wikipediaUrl] = await Promise.all([
      useWikidata ? fetchEntityProfile(qid, ARTIFICIAL_AGENT_PROFILE_PROPS, { con }) : Promise.resolve({ properties: [] }),
      resolveWikipediaUrl(qid, { con }),
    ]);

    let allProperties = profileResult.properties || [];

    if (useRdap) {
      const domain = await resolveWebsiteDomain(qid, { con });
      if (domain) {
        const rdapRows = await fetchRdapForDomain(domain, { con });
        allProperties = [...allProperties, ...rdapRows];
      }
    }

    setProfileData({ qid, label, entityType: 'artificialAgent', properties: allProperties, wikipediaUrl });
  }, [setProfileData, con]);

  //--artificial agent statements------------------------
      const handleArtificialAgentStatements = useCallback(async (qid, label) => {
    con?.log(`[artificialAgents] fetching all statements for "${label}" (${qid})`);
    const [properties, wikipediaUrl] = await Promise.all([
      fetchAllStatements(qid, { con }),
      resolveWikipediaUrl(qid, { con }),
    ]);
    if (!properties.length) {
      con?.warn(`[artificialAgents] no statements returned for "${label}"`);
      return;
    }
    setProfileData({
      qid, label,
      entityType: 'All Wikidata Statements',
      properties,
      wikipediaUrl,
    });
  }, [setProfileData, con]);

    // ── Phenomena — single Pin search ─────────────────────────────────────────

  const handlePhenomenaSearch = useCallback(async (qid, label) => {
    if (!qid) return;

    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[phenomena] finish the current location queue before starting another search'
      );
      return;
    }

    setIsSearching(true);
    con?.log(`[phenomena] searching: ${label} (${qid})`);

    try {
      // Retrieve dates and geographical information.
      const eventData = await fetchEventData(qid, { con });

      if (!eventData) {
        con?.warn(`[phenomena] no data returned for "${label}"`);
        return;
      }

      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });

      // Construct clean Phenomena Pin drafts.
      const drafts = buildPhenomenaPinDrafts(
        eventData,
        label,
        wikipediaUrl
      );

      if (drafts.length === 0) {
        con?.warn(
          `[phenomena] no usable location or date found for "${label}" — ` +
          `try Custom Query`
        );
        return;
      }

      if (drafts.some(draft => draft.date === null)) {
        con?.warn(
          `[phenomena] no date found for "${label}" — ` +
          `a current-year placeholder was used; correct it via the Pin editor`
        );
      }

      // Resolve the application Group.
      const { groupId, group } = resolveGroupForSearch(
        label,
        groups
      );

      // Construct canonical Pins and identify those needing manual placement.
      const preparation = preparePinDrafts(
        drafts,
        {
          existingPins: events,
          groupId,
          sourceQuery: label,
          idPrefix: 'phenomena',
          chooseUnresolvedLocation: requestPinLocationDecision,
        }
      );

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: label,
        idPrefix: 'phenomena',
      }));

      // Commit Pins whose locations have been resolved.
      if (preparation.pins.length > 0) {
        setEvents(prev => [...prev, ...preparation.pins]);
      }

      // Register the Group.
      setGroups(prev => addGroupIfMissing(prev, group));

      // Report automatic location resolutions.
      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[phenomena] "${resolution.title}" placed at 0°, 0° ` +
            `because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[phenomena] "${resolution.title}" inherited the location ` +
            `of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      // Start sequential manual placement where required.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[phenomena] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[phenomena] prepared ${
          preparation.pins.length + manualLocationQueue.length
        } Pin(s) for "${label}"`
      );

    } catch (err) {
      con?.error(`[phenomena] search failed: ${err.message}`);
      con?.error(err.stack || '');
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);

    // ── Phenomena — spread (point cloud + convex hull Polygon) ────────────────

  const handlePhenomenaSpread = useCallback(async (qid, label) => {
    if (!qid) return;

    // Do not interrupt an unfinished manual location sequence.
    if (pendingLocationPin?.type === 'pin-location-queue') {
      con?.warn(
        '[phenomena] finish the current location queue before starting another search'
      );
      return;
    }

    setIsSearching(true);
    con?.log(`[phenomena] spread: "${label}" (${qid})`);

    try {
      // Retrieve the sub-event locations and main phenomenon information.
      const [spreadResult, eventData] = await Promise.all([
        buildPhenomenaSpreadPins(qid, label, { con }),
        fetchEventData(qid, { con }),
      ]);

      const {
        pins: spreadPins = [],
        phenomenonName = label,
        wikipediaUrl = null,
      } = spreadResult || {};

      // Start with the sub-event Pin drafts.
      const drafts = [...spreadPins];

      // Add the main phenomenon as an anchor Pin when it has a valid
      // geographical location.
      if (hasValidCoordinatePair(eventData?.lat, eventData?.lng)) {
        const anchorRaw =
          eventData.pointInTime ||
          eventData.startDate ||
          null;

        const anchorDate = anchorRaw
          ? parseSparqlDate(anchorRaw)
          : null;

        const anchorYear = anchorDate
          ? datePartToYear(anchorDate)
          : new Date().getFullYear();

        drafts.unshift({
          title: phenomenonName,
          description:
            `${phenomenonName}` +
            `${eventData.locationLabel ? ` at ${eventData.locationLabel}` : ''}.`,
          year: anchorYear,
          date: anchorDate
            ? { start: anchorDate, end: null }
            : null,
          latitude: eventData.lat,
          longitude: eventData.lng,
          category: 'phenomena',
          significance: 'global',
          source: 'Wikidata SPARQL',
          links: wikipediaUrl
            ? [{ label: 'Wikipedia', url: wikipediaUrl }]
            : [],
        });
      }

      if (drafts.length === 0) {
        con?.warn(`[phenomena] no spread data found for "${label}"`);
        return;
      }

      // Resolve one Group for both the Pins and the Polygon.
      const { groupId, group } = resolveGroupForSearch(
        label,
        groups
      );

      // Finalise every Pin through the shared canonical pipeline.
      const preparation = preparePinDrafts(
        drafts,
        {
          existingPins: events,
          groupId,
          sourceQuery: label,
          idPrefix: 'phenomena',
          chooseUnresolvedLocation: requestPinLocationDecision,
        }
      );

      const manualLocationQueue = preparation.pendingDrafts.map(draft => ({
        draft,
        groupId,
        sourceQuery: label,
        idPrefix: 'phenomena',
      }));

      // Commit Pins whose locations are already resolved.
      if (preparation.pins.length > 0) {
        setEvents(prev => [...prev, ...preparation.pins]);
      }

      // Register the Group once.
      setGroups(prev => addGroupIfMissing(prev, group));

      // Report automatic location resolutions.
      for (const resolution of preparation.resolutions) {
        if (resolution.location_status === 'origin_fallback') {
          con?.warn(
            `[phenomena] "${resolution.title}" placed at 0°, 0° ` +
            `because no Group location was available`
          );
        } else if (resolution.location_status === 'group_fallback') {
          con?.log(
            `[phenomena] "${resolution.title}" inherited the location ` +
            `of Pin ${resolution.fallbackPinId}`
          );
        }
      }

      // Start sequential manual placement if any locations remain unresolved.
      if (manualLocationQueue.length > 0) {
        setPendingLocationPin({
          type: 'pin-location-queue',
          queue: manualLocationQueue,
        });

        setPickingLocation({
          active: true,
          lat: null,
          lng: null,
        });

        con?.log(
          `[phenomena] ${manualLocationQueue.length} Pin(s) awaiting manual locations`
        );
      }

      con?.success(
        `[phenomena] prepared ${
          preparation.pins.length + manualLocationQueue.length
        } Pin(s) for "${phenomenonName}"`
      );

      // Compute the convex hull from the original geographical data.
      // Do not use Group-fallback coordinates to distort the spread area.
      // Zero latitude and longitude are both valid coordinates.
      const latLngPoints = drafts
        .filter(draft =>
          hasValidCoordinatePair(draft.latitude, draft.longitude)
        )
        .map(draft => ({
          lat: draft.latitude,
          lng: draft.longitude,
        }));

      const hull = computeConvexHull(latLngPoints);

      if (hull) {
        const hullGeoJson = {
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  ...hull.map(([lat, lng]) => [lng, lat]),
                  [hull[0][1], hull[0][0]],
                ],
              ],
            },
            properties: { name: label },
          }],
        };

        const [polygon] = finalisePolygonDrafts(
          [{
            title: label,
            category: 'phenomenon_spread',
            layer: 'phenomena',
            description: `Convex hull of the mapped locations for ${label}.`,
            geojson: hullGeoJson,
            color: '#eab308',
            source: 'phenomena',
          }],
          {
            groupId,
            sourceQuery: label,
            idPrefix: 'phenomena',
          }
        );

        setPolygons(prev => [...prev, polygon]);

        con?.success(
          `[phenomena] convex hull Polygon added (${hull.length} vertices)`
        );
      } else {
        con?.warn(
          '[phenomena] not enough distinct points for a hull Polygon (need ≥ 3)'
        );
      }

    } catch (err) {
      con?.error(`[phenomena] spread failed: ${err.message}`);
      con?.error(err.stack || '');
    } finally {
      setIsSearching(false);
    }
  }, [
    events,
    groups,
    pendingLocationPin,
    setEvents,
    setGroups,
    setPolygons,
    setIsSearching,
    setPendingLocationPin,
    setPickingLocation,
    con,
  ]);

    // ── Weather — named event pin (Wikidata) ──────────────────────────────────

  const handleWeatherEvent = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[weather] event pin: ${label} (${qid})`);
    try {
      const eventData = await fetchEventData(qid, { con });
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);
      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });

      if (!eventData) {
        con?.warn(`[weather] no event data for "${label}"`);
        setIsSearching(false);
        return;
      }

      const { lat, lng, locationLabel, startDate, endDate, pointInTime } = eventData;

      const makeWeatherPin = (dateRaw, suffix, descSuffix) => {
        if (!dateRaw) return null;
        const datePart = parseSparqlDate(dateRaw);
        const year     = datePartToYear(datePart);
        if (!year) return null;
        return {
          title:        suffix ? `${label} — ${suffix}` : label,
          description:  `${label}${descSuffix}${locationLabel ? ` at ${locationLabel}` : ''}.`,
          year,
          date:         { start: datePart, end: null },
          latitude:     lat  ?? 0,
          longitude:    lng  ?? 0,
          category:     'weather',
          significance: 'global',
          source:       'Wikidata SPARQL',
          wikipedia_url: wikipediaUrl || '',
        };
      };

      const rawPins = [];
      if (pointInTime && !startDate && !endDate) {
        const p = makeWeatherPin(pointInTime, null, '');
        if (p) rawPins.push(p);
      } else {
        const pStart = makeWeatherPin(startDate, 'Start', ' — Start');
        if (pStart) rawPins.push(pStart);
        const pEnd = makeWeatherPin(endDate, 'End', ' — End');
        if (pEnd) rawPins.push(pEnd);
      }

      // Fallback: coords but no date
      if (rawPins.length === 0 && lat != null && lng != null) {
        rawPins.push({
          title:        label,
          description:  `${label}${locationLabel ? ` at ${locationLabel}` : ''}. (Date could not be determined — please verify.)`,
          year:         new Date().getFullYear(),
          date:         { start: null, end: null },
          latitude:     lat,
          longitude:    lng,
          category:     'weather',
          significance: 'global',
          source:       'Wikidata SPARQL',
          wikipedia_url: wikipediaUrl || '',
        });
        con?.warn(`[weather] no date for "${label}" — pin placed with current year as placeholder`);
      }

      const withIds = rawPins.map((p, i) => ({
        ...p,
        id:           `weather_${groupId}_${i}`,
        search_group: groupId,
        search_color: groupColor,
        search_query: label,
      }));

      if (withIds.length > 0) {
        setEvents(prev => [...prev, ...withIds]);
        setGroups(prev =>
          prev.find(g => g.id === groupId)
            ? prev
            : [...prev, { id: groupId, name: label, color: groupColor }]
        );
        con?.success(`[weather] added ${withIds.length} pin(s) for "${label}"`);
      } else {
        con?.warn(`[weather] no location or date found for "${label}"`);
      }
    } catch (err) {
      con?.error(`[weather] event pin failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

  // ── Weather — storm track (Wikidata spread + convex hull) ─────────────────

  const handleWeatherTrack = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[weather] track: "${label}" (${qid})`);
    try {
      const [spreadResult, eventData] = await Promise.all([
        buildPhenomenaSpreadPins(qid, label, { con }),
        fetchEventData(qid, { con }),
      ]);

      const { pins: spreadPins, phenomenonName, wikipediaUrl } = spreadResult;
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);

      // Reuse spread pins but stamp category as 'weather'
      const allPins = spreadPins.map(p => ({ ...p, category: 'weather' }));

      if (eventData?.lat != null && eventData?.lng != null) {
        const anchorRaw  = eventData.pointInTime || eventData.startDate;
        const anchorPart = anchorRaw ? parseSparqlDate(anchorRaw) : null;
        const anchorYear = anchorPart ? datePartToYear(anchorPart) : new Date().getFullYear();
        allPins.unshift({
          title:        phenomenonName || label,
          description:  `${phenomenonName || label}${eventData.locationLabel ? ` at ${eventData.locationLabel}` : ''}.`,
          year:         anchorYear,
          date:         { start: anchorPart, end: null },
          latitude:     eventData.lat,
          longitude:    eventData.lng,
          category:     'weather',
          significance: 'global',
          source:       'Wikidata SPARQL',
          wikipedia_url: wikipediaUrl || '',
        });
      }

      if (!allPins.length) {
        con?.warn(`[weather] no track data for "${label}"`);
        setIsSearching(false);
        return;
      }

      const withIds = allPins.map((p, i) => ({
        ...p,
        id:           `weather_${groupId}_${Date.now()}_${i}`,
        search_group: groupId,
        search_color: groupColor,
        search_query: label,
      }));

      setEvents(prev => [...prev, ...withIds]);
      setGroups(prev =>
        prev.find(g => g.id === groupId)
          ? prev
          : [...prev, { id: groupId, name: phenomenonName || label, color: groupColor }]
      );
      con?.success(`[weather] added ${withIds.length} track pin(s) for "${label}"`);

      const latLngPoints = withIds
        .filter(p => p.latitude !== 0 || p.longitude !== 0)
        .map(p => ({ lat: p.latitude, lng: p.longitude }));

      const hull = computeConvexHull(latLngPoints);
            if (hull) {
        const hullGeoJson = {
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [...hull.map(([lat, lng]) => [lng, lat]), [hull[0][1], hull[0][0]]],
              ],
            },
            properties: { name: label },
          }],
        };

        const [polygon] = finalisePolygonDrafts(
          [{
            title: label,
            category: 'weather_track',
            layer: 'weather',
            description: `Convex hull of the weather track for ${label}.`,
            geojson: hullGeoJson,
            color: '#06b6d4',
            source: 'weather',
          }],
          {
            groupId,
            sourceQuery: label,
            idPrefix: 'weather',
          }
        );

        setPolygons(prev => [...prev, polygon]);
        con?.success(
          `[weather] track hull Polygon added (${hull.length} vertices)`
        );
      }
    } catch (err) {
      con?.error(`[weather] track failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setPolygons, setIsSearching, groups, con]);

  // ── Weather — location history (Open-Meteo ERA5) ──────────────────────────

  const handleWeatherLocation = useCallback(async (qid, label, startYear, endYear) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[weather] location history: "${label}" ${startYear}–${endYear}`);
    try {
      // Resolve the place to coordinates via Wikidata
      const coords = await resolveEntityCoordinates(qid, { con });
      if (!coords?.lat || !coords?.lng) {
        con?.warn(`[weather] no coordinates for "${label}" (${qid})`);
        setIsSearching(false);
        return;
      }

      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);

      // Query Open-Meteo for weather extremes in the date range
      const rawPins = await fetchLocationWeather(
        coords.lat, coords.lng,
        startYear, endYear,
        label, wikipediaUrl,
        { con }
      );

      if (!rawPins.length) {
        con?.warn(`[weather] no weather data returned for "${label}"`);
        setIsSearching(false);
        return;
      }

      const withIds = rawPins.map((p, i) => ({
        ...p,
        id:           `weather_loc_${groupId}_${i}`,
        search_group: groupId,
        search_color: groupColor,
        search_query: label,
      }));

      setEvents(prev => [...prev, ...withIds]);
      setGroups(prev =>
        prev.find(g => g.id === groupId)
          ? prev
          : [...prev, { id: groupId, name: label, color: groupColor }]
      );
      con?.success(`[weather] added ${withIds.length} weather extreme pin(s) for "${label}" ${startYear}–${endYear}`);
    } catch (err) {
      con?.error(`[weather] location history failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

    // ── Weather track handlers ────────────────────────────────────────────────

  // The cache shape is: { [trackKey]: { label, lat, lng, loading, progress, gridPoints, boundary } }

    const handleWeatherTrackSetup = useCallback(async (lat, lng, displayName, startDate, endDate) => {
    const trackKey = displayName;

    setWeatherTrackCache(prev => ({
      ...prev,
      [trackKey]: {
        label:      displayName,
        lat,
        lng,
        loading:    true,
        progress:   { loaded: 0, total: 9 },
        gridPoints: null,
        boundary:   null,
      },
    }));

    con?.log(`[weather] starting ERA5 hourly fetch for "${displayName}" ${startDate} → ${endDate}`);

    try {
      const boundaryPromise = fetchLocationBoundary(displayName);

      const gridPoints = await fetchGridHourlyWeather(lat, lng, startDate, endDate, {
        onProgress: (loaded, total) => {
          setWeatherTrackCache(prev => ({
            ...prev,
            [trackKey]: {
              ...prev[trackKey],
              progress: { loaded, total },
            },
          }));
        },
      });

      const boundaryResult = await boundaryPromise;

      setWeatherTrackCache(prev => ({
        ...prev,
        [trackKey]: {
          ...prev[trackKey],
          loading:    false,
          gridPoints,
          boundary:   boundaryResult,
        },
      }));

      const hourCount = gridPoints[0]?.hourly?.time?.length ?? 0;
      con?.log(`[weather] ERA5 hourly data ready for "${displayName}" — ${gridPoints.length} points × ${hourCount} hours`);
    } catch (err) {
      con?.log(`[weather] ERA5 fetch failed for "${displayName}": ${err.message}`);
      setWeatherTrackCache(prev => {
        const next = { ...prev };
        delete next[trackKey];
        return next;
      });
    }
  }, [setWeatherTrackCache, con]);

  const handleWeatherTrackRemove = useCallback((trackKey) => {
    con?.log(`[weather] removing track "${trackKey}"`);
    setWeatherTrackCache(prev => {
      const next = { ...prev };
      delete next[trackKey];
      return next;
    });
  }, [setWeatherTrackCache, con]);

    // ── Weather history handler ───────────────────────────────────────────────
  // Called when the user submits the History tab in WeatherSearch.
  // Receives a Wikidata QID + label (resolved from entity search) and a year range.
  // The full ERA5 extremes display is a future feature — for now it logs the request.
  const handleWeatherLocationHistory = useCallback((qid, label, startYear, endYear) => {
    con?.log(`[weather] location history requested: "${label}" (${qid}) ${startYear}–${endYear}`);
    con?.warn('[weather] Location History display is coming soon — the ERA5 extremes viewer is not yet built. Use the Track tab for isoband contours.');
  }, [con]);

  // ── Return all handlers ───────────────────────────────────────────────────
  return {
    handleToggleVisible,
    handleToggleLock,
    handleEditEvent,
    handleDeleteEvent,
    handleClearAllPins,
    handleAddPin,
    handleCreateGroup,
    handleRenameGroup,
    handleNavigate,
    addToComparison,
    removeFromComparison,
    handleLoadSession,
    handleSaveSession,
    handleClearSession,
    handleExportData,
    handleImportData,
    handleImportEvents,
    switchLayout,
    handleSparqlSearch,
    handleCustomQuery,
    handleEventSearch,
    handleOrgSearch,
    handleOrgProfile,
    handlePersonProfile,
    handleSaveNote,
    handleImportNotes,
    handlePinNote,
    handleLivingEntitySearch,
    handleSpeciesRange,
    handleLivingEntityProfile,
    handleRemovePolygon,
    handlePhenomenaSearch,
    handlePhenomenaSpread,
    handleWeatherEvent,
    handleWeatherTrack,
    handleWeatherLocation,
    handleArtificialAgentSearch,

    handleArtificialAgentProfile,
    handleArtificialAgentStatements,
    handleWeatherTrackSetup,
    handleWeatherTrackRemove,
    handleWeatherLocationHistory,
    handleCompletePendingLocation,
  };
}
