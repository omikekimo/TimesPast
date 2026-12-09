// ── useMapHandlers.js ────────────────────────────────────────────────────────
// Custom React hook containing all Map.jsx handler logic.
// Accepts current state and setters, returns named handler functions.
// Keeps Map.jsx as a lean state + layout file.
// All handlers log to the TimesPast console via the `con` argument.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback } from 'react';
import { nextGroupColor, findExistingGroup } from '@/lib/searchGroups';
//import { fetchLocationWeather } from '@/lib/openMeteoUtils';
import { parseSparqlDate, datePartToYear, csvStringToDate } from '@/lib/dateUtils';
import {
  fetchEntityProperties,
  fetchEventData,
  resolveBinding,
  resolvedToPin,
  resolveWikipediaUrl,
  buildPeopleSearchPins,
  fetchPersonEventPins,
  buildEventPins,
  buildOrgSearchPins,
  fetchEntityProfile,
  ORG_PROFILE_PROPS,
  PERSON_PROFILE_PROPS,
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
import { csvRowsToEvents } from '@/lib/csvUtils';
import { buildSessionSnapshot, saveSessionBlob, loadSessionBlob } from '@/lib/sessionUtils';
import { downloadJson, readJsonFile }                              from '@/lib/fileUtils';
import { resolveWebsiteDomain, fetchRdapForDomain } from '@/lib/rdapUtils';
import { fetchGridHourlyWeather } from '@/lib/openMeteoUtils';
import { fetchLocationBoundary } from '@/lib/nominatimUtils';
import { createPinRecord, validatePinRecord } from '@/lib/dataModel';

// Checks if a timeline group with this name already exists.
// If it does, asks the user if they want to reuse it.
// Returns { groupId, groupColor } — either existing or new.
function resolveGroupForSearch(searchName, groups) {
  const existing = findExistingGroup(searchName, groups);
  if (existing) {
    const reuse = window.confirm(
      `A timeline group called "${existing.name}" already exists.\n\nAdd new pins to it?`
    );
    if (reuse) {
      return { groupId: existing.id, groupColor: existing.color };
    }
  }
  // No match, or user declined — create a new group
  return { groupId: `search_${Date.now()}`, groupColor: nextGroupColor() };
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
  setPickingLocation,
  setPendingLocationPin,
  setIsSearching,
  setLayoutMode,
  setQueryResults,
  setProfileData,
  setPolygons,
  setWeatherTrackCache,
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
      id: `manual_${Date.now()}`,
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
    const id    = `group_${Date.now()}`;
    const color = nextGroupColor();
    setGroups(prev => [...prev, { id, name: name.trim(), color }]);
    con?.log(`[map] group created: "${name.trim()}"`);
  }, [setGroups, con]);

  const handleRenameGroup = useCallback((groupId, newName) => {
    setGroups(prev => prev.map(g =>
      g.id === groupId
        ? { ...g, name: newName }
        : g
    ));

    con?.log(`[map] group ${groupId} renamed to "${newName}"`);
  }, [setGroups, con]);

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

    // ── Session ───────────────────────────────────────────────────────────────

 const handleSaveSession = useCallback((sessionData) => {
  const fullData = buildSessionSnapshot({ events, notes, groups, activeLayers, timeRange, polygons });
  saveSessionBlob(sessionData.id, fullData);
  con?.success(`[session] saved: "${sessionData.name}" — ${events.length} pin(s), ${notes.length} note(s)`);
}, [events, notes, groups, activeLayers, timeRange, polygons, con]);

const handleLoadSession = useCallback((sessionData) => {
  try {
    const data = loadSessionBlob(sessionData.id);
    if (data) {
      if (data.events)       setEvents(data.events);
      if (data.notes)        setNotes(data.notes);
      if (data.groups)       setGroups(data.groups);
      if (data.activeLayers) setActiveLayers(data.activeLayers);
      if (data.timeRange)    setTimeRange(data.timeRange);
      if (data.polygons)     setPolygons(data.polygons);
      con?.success(`[session] loaded: "${sessionData.name}" — ${data.events?.length || 0} pin(s), ${data.notes?.length || 0} note(s)`);
    } else {
      if (sessionData.activeLayers) setActiveLayers(sessionData.activeLayers);
      if (sessionData.timeRange)    setTimeRange(sessionData.timeRange);
      con?.warn(`[session] "${sessionData.name}" has no saved pin data — view settings restored only`);
    }
  } catch (err) {
    con?.error(`[session] load failed: ${err.message}`);
  }
}, [setEvents, setNotes, setGroups, setActiveLayers, setTimeRange, con]);

const handleExportData = useCallback((sessionInfo, filenameOverride = null) => {
  const exportData  = { events, notes, groups, session: sessionInfo };
  const defaultName = `timespast-export-${new Date().toISOString().split('T')[0]}.json`;
  downloadJson(exportData, filenameOverride ? `${filenameOverride}.json` : defaultName);
  con?.success('[session] data exported');
}, [events, notes, groups, con]);

const handleImportData = useCallback(async () => {
  try {
    const data = await readJsonFile();

    if (data.events?.length) {
      setEvents(data.events);

      if (data.notes?.length) {
  setNotes(data.notes);
}

      // Reconstruct groups from the imported events
      const groupMap = {};
      data.events.forEach(e => {
        if (e.search_group && !groupMap[e.search_group]) {
          groupMap[e.search_group] = {
            id:    e.search_group,
            name:  e.search_query  || e.search_group,
            color: e.search_color  || '#888888',
          };
        }
      });
      if (Object.keys(groupMap).length > 0) {
        setGroups(Object.values(groupMap));
      }
    }

    if (data.session?.activeLayers) setActiveLayers(data.session.activeLayers);
    if (data.session?.timeRange)    setTimeRange(data.session.timeRange);

    con?.success(`[session] imported ${data.events?.length || 0} pin(s)`);
  } catch (err) {
    con?.error(`[session] import failed: ${err.message}`);
  }
}, [setEvents, setNotes, setGroups, setActiveLayers, setTimeRange, con]);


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



  // ── CSV import ────────────────────────────────────────────────────────────

  const handleImportEvents = useCallback((rows, fileName) => {
  const fallbackGroupId = `csv_${Date.now()}`;
  const fallbackColor   = nextGroupColor();
  const fallbackName    = fileName || 'CSV Import';

  const { events: toCreate, groups: newGroups } = csvRowsToEvents(rows, {
    fallbackGroupId,
    fallbackColor,
    fallbackName,
  });

  if (Object.keys(newGroups).length > 0) {
    setGroups(prev => {
      const existing = new Set(prev.map(g => g.id));
      return [...prev, ...Object.values(newGroups).filter(g => !existing.has(g.id))];
    });
  }

  if (toCreate.length > 0) {
    setEvents(prev => [...prev, ...toCreate]);
    con?.success(`[import] ${toCreate.length} event(s) from "${fallbackName}" across ${Object.keys(newGroups).length} group(s)`);
  }
}, [setEvents, setGroups, con]);

  // ── Layout switch ─────────────────────────────────────────────────────────

  const switchLayout = useCallback((mode) => {
    setLayoutMode(mode);
    localStorage.setItem('timespast_layout', mode);
    con?.log(`[layout] switched to ${mode}`);
  }, [setLayoutMode, con]);

  // ── Wikidata 'people' searches ─────────────────────────────────────────────────────

  const handleSparqlSearch = useCallback(async (searchTerm) => {
  if (!searchTerm.trim()) return;
  setIsSearching(true);
  con?.log(`[sparql] people search: "${searchTerm}"`);

  try {
    // Step 1 — resolve search term to QID
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(searchTerm)}&language=en&limit=1&format=json&origin=*`;
    const searchResponse = await fetch(searchUrl);
    if (!searchResponse.ok) throw new Error(`Wikidata search error: ${searchResponse.statusText}`);
    const searchData = await searchResponse.json();
    const qid = searchData.search?.[0]?.id;
    if (!qid) { con?.warn(`Could not find "${searchTerm}" on Wikidata`); setIsSearching(false); return; }

        // Step 2 — build raw pins via pure library function
    const { pins, personName, wikipediaUrl } = await buildPeopleSearchPins(qid, searchTerm, { con });
    if (!pins.length) { con?.warn(`[sparql] no relevant events found for "${searchTerm}"`); setIsSearching(false); return; }

    // Step 2b — enrich with life-event pins (positions, employers, education, residences)
    const birthPin  = pins.find(p => p.title.includes('Birth'));
    const birthYear = birthPin?.year || null;
    const eventPins = await fetchPersonEventPins(qid, personName, birthYear, wikipediaUrl, { con });
    const allPins   = [...pins, ...eventPins];

    // Step 3 — assign group and IDs, commit to state
    const { groupId, groupColor } = resolveGroupForSearch(searchTerm.trim(), groups);
    const withIds = allPins.map((e, i) => ({
      ...e,
      id:           `sparql_${groupId}_${i}`,
      search_group: groupId,
      search_color: groupColor,
      search_query: searchTerm.trim(),
    }));
    setEvents(prev => [...prev, ...withIds]);
    setGroups(prev => prev.find(g => g.id === groupId) ? prev : [...prev, { id: groupId, name: personName, color: groupColor }]);
    con?.success(`[sparql] added ${withIds.length} pin(s) for "${personName}"`);
  } catch (err) {
    con?.error(`[sparql] error: ${err.message}`);
  }
  setIsSearching(false);
}, [setEvents, setGroups, setIsSearching, groups, con]);

  const handleCustomQuery = useCallback(async (qid, entityLabel, activeCategories, selectedPids) => {
    setIsSearching(true);
   const { groupId, groupColor } = resolveGroupForSearch(entityLabel, groups);
   con?.log(`[custom] querying: ${entityLabel} (${qid})`);

    try {

      const active = CATEGORY_DEFS.filter(c => activeCategories.includes(c.id));
      const pids   = active.map(c => selectedPids[c.id]).filter(Boolean);

      if (!pids.length) { con?.warn('[custom] no properties selected'); setIsSearching(false); return; }

      const rows = await fetchEntityProperties(qid, pids, { con });
      if (!rows.length) { con?.warn(`[custom] no results for "${entityLabel}"`); setIsSearching(false); return; }

      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });
      const newPins      = [];

      for (const row of rows) {
        for (const cat of active) {
          const pid       = selectedPids[cat.id];
          const binding   = row[`p${pid}`];
          const labelBind = row[`p${pid}Label`];

          if (!binding) {
            con?.warn(`[custom] no value for ${cat.label} (${pid}) in row ${rows.indexOf(row)}`);
            continue;
          }

          const resolved = await resolveBinding(binding, labelBind, { con });
          if (!resolved) continue;

          const pin = resolvedToPin(resolved, {
            entityLabel, groupId, groupColor,
            category:    cat.targetLayer,
            significance: 'national',
            wikipediaUrl,
          });

          if (pin) {
            con?.log(`[custom] pin: "${pin.title}" at ${pin.latitude.toFixed(3)}, ${pin.longitude.toFixed(3)}`);
            newPins.push(pin);
          }
        }
      }

      // Find pins with no resolved location (defaulted to 0,0)
const zeroPins = newPins.filter(p => p.latitude === 0 && p.longitude === 0);
const realPins = newPins.filter(p => p.latitude !== 0 || p.longitude !== 0);

if (zeroPins.length > 0) {
  // Also check existing pins in the same timeline group for a location
  const existingGroupPins = events.filter(
    e => e.search_group === groupId && (e.latitude !== 0 || e.longitude !== 0)
  );
  const locationSource = realPins[0] || existingGroupPins[0];

  if (locationSource) {
    const inherit = window.confirm(
      `${zeroPins.length} pin(s) have no location data.\n\nInherit location from "${locationSource.title}" in this timeline group?`
    );
    if (inherit) {
      zeroPins.forEach(p => {
        p.latitude  = locationSource.latitude;
        p.longitude = locationSource.longitude;
      });
      con?.log(`[custom] ${zeroPins.length} pin(s) inherited location from "${locationSource.title}"`);
    }
  } else {
    con?.warn(`[custom] ${zeroPins.length} pin(s) have no location and no source to inherit from`);
  }
}

        // Extract any image URLs from the raw rows
const imageUrl = (() => {
  for (const row of rows) {
    for (const binding of Object.values(row)) {
      const v = binding?.value || '';
      if (v.includes('Special:FilePath') || /\.(jpg|jpeg|png|gif|webp)/i.test(v)) {
        return v;
      }
    }
  }
  return null;
})();

// Attach image to all pins in this group
if (imageUrl) {
  newPins.forEach(p => { p.image_url = imageUrl; });
  con?.log(`[custom] image found: ${imageUrl}`);
}

      if (newPins.length > 0) {
        setEvents(prev => [...prev, ...newPins]);
        setGroups(prev => prev.find(g => g.id === groupId) ? prev : [...prev, { id: groupId, name: entityLabel, color: groupColor }]);
        con?.success(`[custom] added ${newPins.length} pin(s) for "${entityLabel}"`);
      } else {
        con?.warn(`[custom] no mappable results found for "${entityLabel}" — showing raw results`);
        setQueryResults?.({ rows, entityLabel });
      }
    } catch (err) {
      con?.error(`[custom] failed: ${err.message}`);
      con?.error(err.stack || '');
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, con]);

  const handleEventSearch = useCallback(async (qid, label) => {
  if (!qid) return;
  setIsSearching(true);
  con?.log(`[events] searching: ${label} (${qid})`);

  try {
    const eventData = await fetchEventData(qid, { con });
    if (!eventData) {
      con?.warn(`[events] no data returned for "${label}"`);
      setIsSearching(false);
      return;
    }

    const { groupId, groupColor } = resolveGroupForSearch(label, groups);
    const wikipediaUrl = await resolveWikipediaUrl(qid, { con });

    const newPins = buildEventPins(eventData, label, groupId, groupColor, wikipediaUrl);

    if (newPins.length > 0) {
      setEvents(prev => [...prev, ...newPins]);
      setGroups(prev =>
        prev.find(g => g.id === groupId)
          ? prev
          : [...prev, { id: groupId, name: label, color: groupColor }]
      );
      con?.success(`[events] added ${newPins.length} pin(s) for "${label}"`);
    } else {
      con?.warn(`[events] no temporal data found for "${label}" — try Custom Query for more options`);
    }
  } catch (err) {
    con?.error(`[events] search failed: ${err.message}`);
    con?.error(err.stack || '');
  }

  setIsSearching(false);
}, [setEvents, setGroups, setIsSearching, groups, con]);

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

const handleImportNotes = useCallback((importedNotes, freshEvents = []) => {
  const allEventSources = [...events, ...freshEvents];
  const resolved = importedNotes.map(note => {
    const parentPin = note.parent_pin_id
      ? allEventSources.find(e => e.id === note.parent_pin_id)
      : null;
    const groupPin = !parentPin && note.search_group
      ? allEventSources.find(e =>
          e.search_group === note.search_group &&
          (e.latitude !== 0 || e.longitude !== 0)
        )
      : null;
    const loc = parentPin || groupPin;
    return {
      ...note,
      latitude:  loc?.latitude  ?? 0,
      longitude: loc?.longitude ?? 0,
    };
  });
  setNotes(prev => [...prev, ...resolved]);
  con?.success(`[note] imported ${resolved.length} note(s)`);
}, [events, setNotes, con]);

const handlePinNote = useCallback((noteId, pinId) => {
  setNotes(prev => prev.map(n => n.id === noteId ? { ...n, parent_pin_id: pinId } : n));
}, [setNotes]);

// ── Organisation search ───────────────────────────────────────────────────

  const handleOrgSearch = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[orgs] searching: ${label} (${qid})`);
    try {
      const { pins, orgName, wikipediaUrl } = await buildOrgSearchPins(qid, label, { con });

      if (!pins.length) {
        con?.warn(`[orgs] no location data found for "${label}"`);
        setIsSearching(false);
        return;
      }

      const { groupId, groupColor } = resolveGroupForSearch(label, groups);

      const pinsWithGroupFields = pins.map((pin, i) => ({
        ...pin,
        id:           `org_${groupId}_${i}`,
        search_group: groupId,
        search_color: groupColor,
        search_query: orgName,
      }));

      setEvents(prev => [...prev, ...pinsWithGroupFields]);
      setGroups(prev =>
        prev.find(g => g.id === groupId)
          ? prev
          : [...prev, { id: groupId, name: orgName, color: groupColor }]
      );
      con?.success(`[orgs] added ${pinsWithGroupFields.length} pin(s) for "${orgName}"`);
    } catch (err) {
      con?.error(`[orgs] search failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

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
      con?.success(`[orgs] profile loaded for "${label}" (${profileResult.properties.length} properties)`);
    } catch (err) {
      con?.error(`[orgs] profile failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setIsSearching, setProfileData, con]);

   // ── People profile ────────────────────────────────────────────────────────

  const handlePersonProfile = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[people] profiling: ${label} (${qid})`);
    try {
      const [profileResult, wikipediaUrl] = await Promise.all([
        fetchEntityProfile(qid, PERSON_PROFILE_PROPS, { con }),
        resolveWikipediaUrl(qid, { con }),
      ]);

      if (!profileResult.properties.length) {
        con?.warn(`[people] no profile data found for "${label}"`);
        setIsSearching(false);
        return;
      }

      setProfileData({
        qid,
        label,
        entityType: 'person',
        properties: profileResult.properties,
        wikipediaUrl,
      });
      con?.success(`[people] profile loaded for "${label}" (${profileResult.properties.length} properties)`);
    } catch (err) {
      con?.error(`[people] profile failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setIsSearching, setProfileData, con]);


    // ── Living entities — individual animal search ────────────────────────────

  const handleLivingEntitySearch = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[livingEntities] individual: "${label}" (${qid})`);
    try {
      const { pins, entityName } = await buildLivingEntityPins(qid, label, { con });
      if (!pins.length) {
        con?.warn(`[livingEntities] no location/date data for "${label}"`);
        setIsSearching(false);
        return;
      }
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);
      const withIds = pins.map((p, i) => ({
        ...p,
        id:           `living_${groupId}_${i}`,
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
      con?.success(`[livingEntities] added ${withIds.length} pin(s) for "${entityName}"`);
    } catch (err) {
      con?.error(`[livingEntities] individual search failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

  // ── Living entities — species range (polygon) search ─────────────────────

  const handleSpeciesRange = useCallback(async (qid, label, { useWikidata = true, useGBIF = false } = {}) => {
    setIsSearching(true);
    con?.log(`[livingEntities] range: "${label}" (${qid}) wikidata=${useWikidata} gBIF=${useGBIF}`);
    const newPolygons = [];
    try {
      if (useWikidata) {
        const geoshape = await fetchWikidataGeoshape(qid, { con });
        if (geoshape) {
          newPolygons.push({
            id:      `wikidata_${qid}_${Date.now()}`,
            label,
            geojson: geoshape,
            color:   '#65a30d',   // lime-600 — Wikidata geoshape fill
            source:  'wikidata',
          });
          con?.success(`[livingEntities] Wikidata geoshape loaded for "${label}"`);
        } else {
          con?.warn(`[livingEntities] no Wikidata geoshape (P3896) for "${label}"`);
        }
      }

      if (useGBIF) {
         const neLayer = await fetchGBIFOccurrences(label, { con });
        if (neLayer) {
          newPolygons.push({
            id:      `gbif_${Date.now()}`,
            label,
            geojson: neLayer,
            color:   '#0ea5e9',   // sky-500 — GBIF occurrence range
            source:  'gbif',
          });
          con?.success(`[livingEntities] Natural Earth countries layer loaded`);
        } else {
          con?.warn(`[livingEntities] Natural Earth layer failed to load`);
        }
      }

      // Custom GeoJSON stub — user-supplied file upload (future feature)
      // const userGeojson = await loadUserGeoJson();
      // if (userGeojson) newPolygons.push({ id: `user_${Date.now()}`, label: 'User GeoJSON', geojson: userGeojson, color: '#7c3aed', source: 'user' });

      if (newPolygons.length > 0) {
        setPolygons(prev => [...prev, ...newPolygons]);
      } else {
        con?.warn(`[livingEntities] no polygon data found for "${label}" — check sources`);
      }
    } catch (err) {
      con?.error(`[livingEntities] species range failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setPolygons, setIsSearching, con]);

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

    // ── Artificial agents — entity search ────────────────────────────────────

    const handleArtificialAgentSearch = useCallback(async (qid, label, { depth = 2 } = {}) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[artificialAgents] entity: "${label}" (${qid}) depth:${depth}`);
    try {
      const { pins, agentName, wikipediaUrl, locationResolved, inceptionYear } =
        await buildArtificialAgentPins(qid, label, { con });

      const { groupId, groupColor } = resolveGroupForSearch(label, groups);

      if (locationResolved && pins.length) {
        // Direct location found — place pins normally
              const withIds = pins.map((p, i) => ({
        ...p, id: `ap_${qid}_${Date.now()}_${i}`,
          search_group: groupId, search_color: groupColor, search_query: label,
        }));
        setEvents(prev => [...prev, ...withIds]);
        setGroups(prev => prev.find(g => g.id === groupId) ? prev : [...prev, { id: groupId, name: label, color: groupColor }]);
        con?.success(`[artificialAgents] added ${withIds.length} direct pin(s) for "${agentName}"`);
        setIsSearching(false);
        return;
      }

      // No direct location — walk the Wikidata graph up to the requested depth
      con?.log(`[artificialAgents] no direct location for "${agentName}" — starting graph walk (depth ${depth})`);
      const baseYear = inceptionYear || new Date().getFullYear();
      const deepPins = await resolveDeepLocationPins(
        qid, agentName, baseYear, groupId, groupColor, wikipediaUrl,
        { con, maxDepth: depth }
      );

      if (deepPins.length) {
              const withIds = deepPins.map((p, i) => ({
        ...p, id: `ap_${qid}_deep_${Date.now()}_${i}`,
          search_group: groupId, search_color: groupColor, search_query: label,
        }));
        setEvents(prev => [...prev, ...withIds]);
        setGroups(prev => prev.find(g => g.id === groupId) ? prev : [...prev, { id: groupId, name: label, color: groupColor }]);
        con?.success(`[artificialAgents] placed ${deepPins.length} graph-walk pin(s) for "${agentName}"`);
        setIsSearching(false);
        return;
      }

      // Graph walk also found nothing — prompt user to pick a spot
      con?.warn(`[artificialAgents] graph walk exhausted for "${agentName}" — prompting user to pick location`);
      const basePin = {
        title: agentName, description: `${agentName} — location unknown.`,
        year: baseYear, date: null, latitude: 0, longitude: 0,
        category: 'artificialAgents', significance: 'national',
        source: 'Wikidata SPARQL', wikipedia_url: wikipediaUrl,
      };
      const templatePins = [basePin].map((p, i) => ({
        ...p, id: `agent_${groupId}_${i}`,
        search_group: groupId, search_color: groupColor, search_query: label,
      }));
      setPendingLocationPin({ pins: templatePins, groupId, groupColor, agentName });
      setPickingLocation({ active: true, lat: null, lng: null });

    } catch (err) {
      con?.error(`[artificialAgents] entity search failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, setPickingLocation, setPendingLocationPin, groups, con]);

  // ── Artificial agents — breakthrough / technological first search ─────────

  const handleArtificialAgentConceptSearch = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[artificialAgents] breakthrough: "${label}" (${qid})`);
    try {
      const [eventData, wikipediaUrl] = await Promise.all([
        fetchEventData(qid, { con }),
        resolveWikipediaUrl(qid, { con }),
      ]);
      if (!eventData) {
        con?.warn(`[artificialAgents] no event data for breakthrough "${label}"`);
        setIsSearching(false);
        return;
      }
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);
      const rawPins = buildEventPins(eventData, label, groupId, groupColor, wikipediaUrl, 'artificialAgents');
      if (!rawPins.length) {
        con?.warn(`[artificialAgents] no pins built for breakthrough "${label}"`);
        setIsSearching(false);
        return;
      }
      const withIds = rawPins.map((p, i) => ({
        ...p,
        id: `agent_concept_${groupId}_${i}`,
      }));
      setEvents(prev => [...prev, ...withIds]);
      setGroups(prev =>
        prev.find(g => g.id === groupId)
          ? prev
          : [...prev, { id: groupId, name: label, color: groupColor }]
      );
      con?.success(`[artificialAgents] added ${withIds.length} breakthrough pin(s) for "${label}"`);
    } catch (err) {
      con?.error(`[artificialAgents] breakthrough search failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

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

        // ── Phenomena — single dated pin ──────────────────────────────────────────

  const handlePhenomenaSearch = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[phenomena] searching: ${label} (${qid})`);
    try {
      const eventData = await fetchEventData(qid, { con });
      if (!eventData) {
        con?.warn(`[phenomena] no data returned for "${label}"`);
        setIsSearching(false);
        return;
      }

      const { groupId, groupColor } = resolveGroupForSearch(label, groups);
      const wikipediaUrl = await resolveWikipediaUrl(qid, { con });
      const { lat, lng, locationLabel, startDate, endDate, pointInTime } = eventData;

      const makePhenomenaPin = (dateRaw, titleSuffix, descSuffix) => {
        if (!dateRaw) return null;
        const datePart = parseSparqlDate(dateRaw);
        const year     = datePartToYear(datePart);
        if (!year) return null;
        return {
          title:        titleSuffix ? `${label} — ${titleSuffix}` : label,
          description:  `${label}${descSuffix}${locationLabel ? ` at ${locationLabel}` : ''}.`,
          year,
          date:         { start: datePart, end: null },
          latitude:     lat  ?? 0,
          longitude:    lng  ?? 0,
          category:     'phenomena',
          significance: 'global',
          source:       'Wikidata SPARQL',
          wikipedia_url: wikipediaUrl || '',
        };
      };

      const rawPins = [];
      if (pointInTime && !startDate && !endDate) {
        const p = makePhenomenaPin(pointInTime, null, '');
        if (p) rawPins.push(p);
      } else {
        const pStart = makePhenomenaPin(startDate, 'Start', ' — Start');
        if (pStart) rawPins.push(pStart);
        const pEnd = makePhenomenaPin(endDate, 'End', ' — End');
        if (pEnd) rawPins.push(pEnd);
      }

          // Fallback: if we have coords but couldn't resolve any date, still place the pin
    if (rawPins.length === 0 && lat != null && lng != null) {
      rawPins.push({
        title:        label,
        description:  `${label}${locationLabel ? ` at ${locationLabel}` : ''}. (Date could not be determined — please verify.)`,
        year:         new Date().getFullYear(),
        date:         { start: null, end: null },
        latitude:     lat,
        longitude:    lng,
        category:     'phenomena',
        significance: 'global',
        source:       'Wikidata SPARQL',
        wikipedia_url: wikipediaUrl || '',
      });
      con?.warn(`[phenomena] no date found for "${label}" — pin placed with current year as placeholder; correct it via pin editor`);
    }

      const withIds = rawPins.map((p, i) => ({
        ...p,
        id:           `phenom_${groupId}_${i}`,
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
        con?.success(`[phenomena] added ${withIds.length} pin(s) for "${label}"`);
      } else {
        con?.warn(`[phenomena] no location or date found for  "${label}" — try Custom Query`);
      }
    } catch (err) {
      con?.error(`[phenomena] search failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setIsSearching, groups, con]);

  // ── Phenomena — spread (point cloud + convex hull polygon) ────────────────

  const handlePhenomenaSpread = useCallback(async (qid, label) => {
    if (!qid) return;
    setIsSearching(true);
    con?.log(`[phenomena] spread: "${label}" (${qid})`);
    try {
      // Get sub-event pins and the main phenomenon location in parallel
      const [spreadResult, eventData] = await Promise.all([
        buildPhenomenaSpreadPins(qid, label, { con }),
        fetchEventData(qid, { con }),
      ]);

      const { pins: spreadPins, phenomenonName, wikipediaUrl } = spreadResult;
      const { groupId, groupColor } = resolveGroupForSearch(label, groups);
      const allPins = [...spreadPins];

      // Prepend anchor pin if the main phenomenon has coordinates
      if (eventData?.lat != null && eventData?.lng != null) {
        const anchorRaw    = eventData.pointInTime || eventData.startDate;
        const anchorPart   = anchorRaw ? parseSparqlDate(anchorRaw) : null;
        const anchorYear   = anchorPart ? datePartToYear(anchorPart) : new Date().getFullYear();
        allPins.unshift({
          title:        `${phenomenonName || label}`,
          description:  `${phenomenonName || label}${eventData.locationLabel ? ` at ${eventData.locationLabel}` : ''}.`,
          year:         anchorYear,
          date:         { start: anchorPart, end: null },
          latitude:     eventData.lat,
          longitude:    eventData.lng,
          category:     'phenomena',
          significance: 'global',
          source:       'Wikidata SPARQL',
          wikipedia_url: wikipediaUrl || '',
        });
      }

      if (!allPins.length) {
        con?.warn(`[phenomena] no spread data found for "${label}"`);
        setIsSearching(false);
        return;
      }

      // Stamp group fields and IDs
      const withIds = allPins.map((p, i) => ({
        ...p,
        id:           `phenom_${groupId}_${Date.now()}_${i}`,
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
      con?.success(`[phenomena] added ${withIds.length} pin(s) for "${label}"`);

      // Compute convex hull polygon from the pin locations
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
        setPolygons(prev => [...prev, {
          id:     `phenom_${qid}_${Date.now()}`,
          label,
          geojson: hullGeoJson,
          color:   groupColor,
          source:  'phenomena',
          layer:   'phenomena',
        }]);
        con?.success(`[phenomena] convex hull polygon added (${hull.length} vertices)`);
      } else {
        con?.warn(`[phenomena] not enough distinct points for a hull polygon (need ≥ 3)`);
      }
    } catch (err) {
      con?.error(`[phenomena] spread failed: ${err.message}`);
    }
    setIsSearching(false);
  }, [setEvents, setGroups, setPolygons, setIsSearching, groups, con]);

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
        setPolygons(prev => [...prev, {
          id:     `weather_${qid}_${Date.now()}`,
          label,
          geojson: hullGeoJson,
          color:   groupColor,
          source:  'weather',
          layer:   'weather',
        }]);
        con?.success(`[weather] track hull polygon added (${hull.length} vertices)`);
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
    handleArtificialAgentConceptSearch,
    handleArtificialAgentProfile,
    handleArtificialAgentStatements,
    handleWeatherTrackSetup,
    handleWeatherTrackRemove,
    handleWeatherLocationHistory,
  };
}
