import React, { useState, useEffect, useCallback, useContext, useRef, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, GeoJSON, useMap, useMapEvents } from "react-leaflet";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { Smartphone } from "lucide-react";
import { MapPageContext } from "../components/context/MapPageContext";
import { LayoutContext } from "../components/context/LayoutContext";

import { parseSparqlDate, datePartToYear, formatPinDate, migrateLegacyPin, csvStringToDate } from "@/lib/dateUtils";
import { fixLeafletIcons, createCustomIcon, createNoteIcon, spreadStackedMarkers, CATEGORY_COLORS, filterEventsByLayersAndTime } from '@/lib/mapUtils';
import { MapResizer, MapClickHandler } from '@/components/map/MapHelpers';
import { ConsoleProvider, useConsole } from "../components/console/ConsoleContext";
import { useIsMobile } from '../hooks/use-mobile';
import { useMapHandlers } from '../hooks/useMapHandlers';
import EventSearchPanel from "../components/layers/EventSearch";
import PeopleSearchPanel from "../components/layers/PeopleSearch";
import LayerSwitcher from "../components/layers/LayerSwitcher";
import CustomQueryPanel from "../components/layers/CustomQueryPanel";
import DataTimelineControls from "../components/map/DataTimelineControls";
import DataDetails from "../components/map/DataDetails";
import DataComparison from "../components/map/DataComparison";
import SidebarSessionControls from "../components/session/SidebarSessionControls";
import GlobeView from "../components/ui/GlobeView";
import DraggablePanel from "../components/ui/DraggablePanel";
import ConsolePanel from "../components/console/ConsolePanel";
import AboutPanel from "../components/ui/AboutPanel";
import MobileLayout from '../components/mobile/MobileLayout';
import SessionPanel from '../components/session/SessionPanel';

import QueryResultsViewer from '../components/ui/QueryResultsViewer';
import OrganisationSearch from '../components/layers/OrganisationSearch';
import LivingEntitiesSearch from '../components/layers/LivingEntitiesSearch';
import PhenomenaSearch from '../components/layers/PhenomenaSearch';
import WeatherSearch from '../components/layers/WeatherSearch';
import ProfileViewer from '../components/ui/ProfileViewer';
import ImageViewer from '../components/ui/ImageViewer';

import MapOptions from "../components/layers/MapOptions";
import { DEFAULT_TILE_ID, getTileProvider } from "../lib/mapConfig";
import EditPinModal from "../components/map/EditPinModal";
import NoteConstructor from "../components/ui/NoteConstructor";

import ArtificialAgentsSearch from '../components/layers/ArtificialAgentsSearch';

import { deriveWeatherContours } from '@/lib/weatherContourUtils';
import { floatYearToISOString }   from '../lib/timelineUtils';

//import { useConsole }         from '@/components/console/ConsoleContext';
import { useCommandRunner }   from '@/hooks/useCommandRunner';
import { connectCommandSocket } from '@/lib/wsClient';

import AddPinForm from "../components/map/AddPinForm";
import PinpointerTimePicker from "../components/map/PinpointerTimePicker";
import { getPinGroupId, resolvePinGroup } from "@/lib/dataModel";

// Fix for default markers in react-leaflet
fixLeafletIcons();


// ── Polygon helpers ───────────────────────────────────────────────────────────
function getPolygonAnchorPoint(geojson) {
  const feature = geojson?.features?.[0];
  if (!feature?.geometry) return null;
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon')      return coordinates[0][0];
  if (type === 'MultiPolygon') return coordinates[0][0][0];
  if (type === 'MultiPoint')   return coordinates[0];
  if (type === 'Point')        return coordinates;
  return null;
}

function createPolygonAnchorIcon(color) {
  return L.divIcon({
    html: `<svg width="14" height="14" viewBox="0 0 14 14" xmlns="http://www.w3.org/2000/svg">
      <circle cx="7" cy="7" r="5.5" fill="${color}" stroke="white" stroke-width="2"/>
    </svg>`,
    className:  '',
    iconSize:   [14, 14],
    iconAnchor: [7, 7],
  });
}

function promptGroupName(defaultName = "") {
  return window.prompt("Group name:", defaultName);
}

// ── Inner component — has access to useConsole ────────────────────────────
function MapPageInner() {
  const con = useConsole();

  const isMobile = useIsMobile();

  // Layout mode — persisted to localStorage
  const [layoutMode, setLayoutMode] = useState(() => {
    const saved = localStorage.getItem('timespast_layout');
    if (saved) return saved;
    return isMobile ? 'mobile' : 'desktop';
  });

  const [events, setEvents] = useState([]);
  const [filteredEvents, setFilteredEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [comparisonEvents, setComparisonEvents] = useState([]);
  const [timeRange, setTimeRange] = useState({ start: -3000, end: new Date().getFullYear() });
  const [searchQuery, setSearchQuery] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [activeLayers, setActiveLayers] = useState(['people']);
  const [currentView, setCurrentView] = useState('map');
  const [hiddenEventIds, setHiddenEventIds] = useState(new Set());
  const [lockedEventIds, setLockedEventIds] = useState(new Set());
  const [hoveredEventId, setHoveredEventId] = useState(null);
  const [pickingLocation, setPickingLocation] = useState({ active: false, lat: null, lng: null });
  const [pendingLocationPin, setPendingLocationPin] = useState(null);
  const [groups, setGroups] = useState([]);
  const [queryResults, setQueryResults] = useState(null);
  const [profileData, setProfileData]   = useState(null);
  const [polygons, setPolygons]         = useState([]);
  const [pinYear, setPinYear]           = useState(new Date().getFullYear());
  const [weatherTrackCache, setWeatherTrackCache]           = useState({});
    // weatherTrackCache: { [trackKey]: { label, lat, lng, loading, progress, gridPoints, boundary } }
  const [weatherPolygons, setWeatherPolygons]               = useState([]);
  const [weatherActiveVariables, setWeatherActiveVariables] = useState(['rain', 'wind', 'temperature']);
  const [weatherShowBoundary, setWeatherShowBoundary]       = useState(false);
  const [hiddenWeatherTrackKeys, setHiddenWeatherTrackKeys]   = useState(new Set());
  const [notes, setNotes] = useState([]);
  const [editingPin, setEditingPin] = useState(null);
  const [noteTarget, setNoteTarget] = useState(null);
  const [openPanels, setOpenPanels]   = useState(['people']);
    const [selectedTileId, setSelectedTileId] = useState(() => {
    return localStorage.getItem('timespast_tile') || DEFAULT_TILE_ID;
  });

    const [showPreciseTimePicker, setShowPreciseTimePicker] = useState(false);
    const [showAddPinForm, setShowAddPinForm] = useState(false);

  const handleTileChange = (id) => {
    setSelectedTileId(id);
    localStorage.setItem('timespast_tile', id);
  };

  const markerRefs = useRef({});
  const layoutContext = useContext(LayoutContext);
  const setSidebarControls = layoutContext?.setSidebarControls;



    const handlers = useMapHandlers({
  events, filteredEvents, notes, groups, activeLayers, timeRange, comparisonEvents,
  lockedEventIds, markerRefs, polygons,
  weatherTrackCache,
  weatherActiveVariables,
  weatherShowBoundary,
  hiddenWeatherTrackKeys,
  pinYear,
  pendingLocationPin,
  setEvents, setNotes, setGroups, setComparisonEvents,
  setHiddenEventIds, setLockedEventIds,
  setSelectedEvent, setActiveLayers,
  setTimeRange,
  setSearchQuery, setPickingLocation, setPendingLocationPin,
  setIsSearching, setLayoutMode,
  setQueryResults,
  setProfileData,
  setPolygons,
  setWeatherTrackCache,
  setWeatherActiveVariables,
  setWeatherShowBoundary,
  setHiddenWeatherTrackKeys,
  setPinYear,
  con
});

      // ── Pending location pin: placed once the user clicks the map ────────────
        // ── Pending location selection ─────────────────────────────────────────
  useEffect(() => {
    if (!pendingLocationPin) return;

    // Canonical Pin location queue.
    if (pendingLocationPin.type === 'pin-location-queue') {
      if (pickingLocation.active || pickingLocation.lat == null || pickingLocation.lng == null) {
        return;
      }

      handlers.handleCompletePendingLocation(pickingLocation);
      return;
    }

    // Legacy Artificial Agent pending-location workflow.
    if (pickingLocation.active || pickingLocation.lat == null) return;

    const { pins, groupId, groupColor, agentName } = pendingLocationPin;

    const locatedPins = pins.map(p => ({
      ...p,
      latitude: pickingLocation.lat,
      longitude: pickingLocation.lng,
    }));

    setEvents(prev => [...prev, ...locatedPins]);

    setGroups(prev => prev.find(g => g.id === groupId)
      ? prev
      : [...prev, { id: groupId, name: agentName, color: groupColor }]
    );

    setPendingLocationPin(null);

  }, [
    pickingLocation,
    pendingLocationPin,
    setEvents,
    setGroups,
    handlers.handleCompletePendingLocation,
  ]);


      // ── appState snapshot (used by command runner) ────────────────────────────
  const appState = useMemo(() => ({

    events,
    notes,
    groups,
    polygons,
    weatherTrackCache,
    weatherActiveVariables,
    weatherShowBoundary,
    hiddenWeatherTrackKeys,
    pinYear,
    activeLayers,
    timeRange,
    searchQuery,
    filteredEvents,

  }), [

    events,
    notes,
    groups,
    polygons,
    weatherTrackCache,
    weatherActiveVariables,
    weatherShowBoundary,
    hiddenWeatherTrackKeys,
    pinYear,
    activeLayers,
    timeRange,
    searchQuery,
    filteredEvents,

  ]);

  const setAppState = useCallback((patch) => {
    if ('events'       in patch) setEvents(patch.events);
    if ('notes'        in patch) setNotes(patch.notes);
    if ('groups'       in patch) setGroups(patch.groups);
    if ('activeLayers' in patch) setActiveLayers(patch.activeLayers);
    if ('timeRange'    in patch) setTimeRange(patch.timeRange);
    if ('searchQuery'  in patch) setSearchQuery(patch.searchQuery);
  }, [setEvents, setNotes, setGroups, setActiveLayers, setTimeRange, setSearchQuery]);

  // ── command runner (shared by URL params, WebSocket, and ConsolePanel) ────

  const runCommand = useCommandRunner({ appState, setAppState, handlers });

  // Keep a ref so the one-time effects below always call the latest version
  const runCommandRef = useRef(runCommand);
  useEffect(() => { runCommandRef.current = runCommand; }, [runCommand]);

  // ── URL params: ?run=search+-p+terry+pratchett ────────────────────────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const run    = params.get('run');
    if (!run) return;
    const cmds = run.split(';').map(c => c.trim()).filter(Boolean);
    if (!cmds.length) return;
    // Small delay so the map and handlers have finished initialising
    const id = setTimeout(() => cmds.forEach(cmd => runCommandRef.current(cmd)), 900);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── WebSocket stub: active when VITE_WS_URL is set in .env.local ─────────
  //useEffect(() => {
  //  const ws = connectCommandSocket({
  //    onCommand: ({ raw }) => runCommandRef.current(raw),
  //  });
  //  return () => ws?.close();
  //}, []); // eslint-disable-line react-hooks/exhaustive-deps


  useEffect(() => { setIsLoading(false); }, []);

  useEffect(() => { filterEvents(); }, [events, timeRange, searchQuery, activeLayers]);

      // ── Rebuild weather contour polygons whenever pinYear or the track cache changes ──
  // deriveWeatherContours finds the nearest hourly reading to pinDateTime — no API calls.
  useEffect(() => {
       const readyTracks = Object.entries(weatherTrackCache).filter(
      ([trackKey, trackData]) => !trackData.loading && trackData.gridPoints && trackData.gridPoints.length > 0
        && !hiddenWeatherTrackKeys.has(trackKey)
    );

    if (readyTracks.length === 0) {
      setWeatherPolygons([]);
      return;
    }

    // Convert the integer pinYear to an ISO datetime for the nearest-hourly lookup.
    // Using Jan 1 at noon as a proxy until the timeline gains sub-year resolution.
      const pinDateTime = floatYearToISOString(pinYear);

    const allContours = [];
    readyTracks.forEach(([trackKey, trackData]) => {
      const contours = deriveWeatherContours(
        trackData.gridPoints,
        weatherActiveVariables,
        pinDateTime,
        trackKey
      );
      allContours.push(...contours);
    });
    setWeatherPolygons(allContours);
  }, [pinYear, weatherTrackCache, weatherActiveVariables, hiddenWeatherTrackKeys]);

  const filterEvents = () => {
  setFilteredEvents(filterEventsByLayersAndTime(events, { activeLayers, timeRange, searchQuery }));
};

 const handleWeatherTrackToggleVisible = useCallback((trackKey) => {
    setHiddenWeatherTrackKeys(prev => {
      const next = new Set(prev);
      if (next.has(trackKey)) next.delete(trackKey);
      else next.add(trackKey);
      return next;
    });
  }, []);

  const getCurrentSessionInfo = useCallback(() => ({
    eventCount: filteredEvents.length, activeLayers, timeRange, searchQuery
  }), [filteredEvents.length, activeLayers, timeRange, searchQuery]);

 const sessionControlHandlers = {
  onSaveSession: handlers.handleSaveSession,
  onLoadSession: handlers.handleLoadSession,
  onClearSession: handlers.handleClearSession,
  onExportData: (filename) => handlers.handleExportData(getCurrentSessionInfo(), filename),
  onImportData: () => handlers.handleImportData(),
  currentSessionInfo: getCurrentSessionInfo(),
};

  useEffect(() => {
    if (setSidebarControls) {
      setSidebarControls(<SidebarSessionControls {...sessionControlHandlers} />);
    }
    return () => { if (setSidebarControls) setSidebarControls(null); };
  }, [setSidebarControls, sessionControlHandlers]);

  // ── All shared props for both layouts ─────────────────────────────────────
  const sharedProps = {
    sessionControlHandlers,
    filteredEvents, events, notes, hiddenEventIds, lockedEventIds,runCommand,
    selectedEvent, setSelectedEvent,
    comparisonEvents,
    addToComparison: handlers.addToComparison,
    removeFromComparison: handlers.removeFromComparison,
    setComparisonEvents,
    timeRange, setTimeRange,
    activeLayers, setActiveLayers,
    openPanels, onPanelToggle: setOpenPanels,

        selectedTileId,
    onTileChange: handleTileChange,

    isSearching,
    pickingLocation, setPickingLocation,
    groups, setGroups,
    hoveredEventId, setHoveredEventId,
    markerRefs,
    handleSparqlSearch: handlers.handleSparqlSearch,
    handleCustomQuery: handlers.handleCustomQuery,
    handleEventSearch: handlers.handleEventSearch,
    handleOrgSearch: handlers.handleOrgSearch,
    handleLivingEntitySearch: handlers.handleLivingEntitySearch,
    handleSpeciesRange: handlers.handleSpeciesRange,
    handlePhenomenaSearch: handlers.handlePhenomenaSearch,
    handlePhenomenaSpread: handlers.handlePhenomenaSpread,
    handleWeatherEvent: handlers.handleWeatherEvent,
    handleWeatherTrack: handlers.handleWeatherTrack,
    handleWeatherLocation: handlers.handleWeatherLocation,
    handleArtificialAgentSearch: handlers.handleArtificialAgentSearch,
    handleToggleVisible: handlers.handleToggleVisible,
    handleToggleLock: handlers.handleToggleLock,
    handleEditEvent: handlers.handleEditEvent,
    handleDeleteEvent: handlers.handleDeleteEvent,
    handleClearAllPins: handlers.handleClearAllPins,
    handleCreateGroup: handlers.handleCreateGroup,
    handleNavigate: handlers.handleNavigate,
    handleRenameGroup: handlers.handleRenameGroup,
    onAddPin: handlers.handleAddPin,
    onImportEvents: handlers.handleImportEvents,
    onImportNotes: handlers.handleImportNotes,
    handlePersonProfile: handlers.handlePersonProfile,
pendingLocationPin,
  };

  // ── Mobile layout ──────────────────────────────────────────────────────────
  if (layoutMode === 'mobile') {
    return (
      <MapPageContext.Provider value={{ currentView, setCurrentView }}>
        <MobileLayout
          {...sharedProps}
          onSwitchToDesktop={() => handlers.switchLayout('desktop')}
        />
      </MapPageContext.Provider>
    );
  }

  // ── Desktop layout ─────────────────────────────────────────────────────────
  return (
    <MapPageContext.Provider value={{ currentView, setCurrentView }}>
      <div style={{ height: "100vh", width: "100%", position: "relative" }}>

        <DraggablePanel initialPosition={{ x: 24, y: 24 }} dragHandleClassName="drag-handle">
          <LayerSwitcher
  activeLayers={activeLayers}
  onLayerToggle={(newLayers) => {
    // When a layer is newly enabled, auto-open its search panel
    const added = newLayers.filter(id => !activeLayers.includes(id));
    if (added.length > 0) {
      setOpenPanels(prev => [...new Set([...prev, ...added])]);
    }
    setActiveLayers(newLayers);
  }}
  openPanels={openPanels}
  onPanelToggle={setOpenPanels}
/>
        </DraggablePanel>

        {activeLayers.includes('about') && (
          <DraggablePanel initialPosition={{ x: window.innerWidth / 2 - 192, y: 80 }} dragHandleClassName="drag-handle">
            <AboutPanel onClose={() => setActiveLayers(prev => prev.filter(id => id !== 'about'))}  />
          </DraggablePanel>
        )}

        {openPanels.includes('events') && activeLayers.includes('events') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <EventSearchPanel
      onSearch={handlers.handleEventSearch}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'events'))}
    />
  </DraggablePanel>
)}

        {openPanels.includes('people') && activeLayers.includes('people') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <PeopleSearchPanel
      onSearch={handlers.handleSparqlSearch}
      onProfile={handlers.handlePersonProfile}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'people'))}
    />
  </DraggablePanel>
)}

       {openPanels.includes('organisations') && activeLayers.includes('organisations') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <OrganisationSearch
      onSearch={handlers.handleOrgSearch}
      onProfile={handlers.handleOrgProfile}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'organisations'))}
    />
  </DraggablePanel>
)}

       {openPanels.includes('livingEntities') && activeLayers.includes('livingEntities') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <LivingEntitiesSearch
      onSearch={handlers.handleLivingEntitySearch}
      onSpeciesRange={handlers.handleSpeciesRange}
      onProfile={handlers.handleLivingEntityProfile}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'livingEntities'))}

    />
  </DraggablePanel>
)}

 {openPanels.includes('phenomena') && activeLayers.includes('phenomena') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <PhenomenaSearch
      onSearch={handlers.handlePhenomenaSearch}
      onSpread={handlers.handlePhenomenaSpread}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'phenomena'))}
    />
  </DraggablePanel>
)}

        {openPanels.includes('weather') && activeLayers.includes('weather') && (
  <DraggablePanel initialPosition={{ x: 24, y: 350 }} dragHandleClassName="drag-handle">
    <WeatherSearch
      onEventPin={handlers.handleWeatherEvent}
      onLocationWeather={handlers.handleWeatherLocationHistory}
      isSearching={isSearching}
      activeTracks={weatherTrackCache}
      weatherActiveVariables={weatherActiveVariables}
      pinYear={pinYear}
      timeRange={timeRange}
      onTrackSetup={handlers.handleWeatherTrackSetup}
      onTrackRemove={handlers.handleWeatherTrackRemove}
      onActiveVariablesChange={setWeatherActiveVariables}
      showBoundary={weatherShowBoundary}
      onShowBoundaryChange={setWeatherShowBoundary}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'weather'))}
    />
  </DraggablePanel>
)}


        {openPanels.includes('artificialAgents') && activeLayers.includes('artificialAgents') && (
  <DraggablePanel initialPosition={{ x: 24, y: 350 }} dragHandleClassName="drag-handle">
    <ArtificialAgentsSearch
      onSearch={handlers.handleArtificialAgentSearch}
      onConceptSearch={handlers.handleArtificialAgentSearch}
      onProfile={handlers.handleArtificialAgentProfile}

      onStatements={handlers.handleArtificialAgentStatements}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'artificialAgents'))}
    />
  </DraggablePanel>
)}

        {openPanels.includes('customQueries') && (
  <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
    <CustomQueryPanel
      onSearch={handlers.handleCustomQuery}
      isSearching={isSearching}
      onClose={() => setOpenPanels(prev => prev.filter(id => id !== 'customQueries'))}
    />
  </DraggablePanel>
)}

                {activeLayers.includes('mapOptions') && (
          <DraggablePanel initialPosition={{ x: 24, y: 300 }} dragHandleClassName="drag-handle">
            <MapOptions selectedTileId={selectedTileId} onTileChange={handleTileChange} onClose={() => setActiveLayers(prev => prev.filter(id => id !== 'mapOptions'))}/>
          </DraggablePanel>
        )}

        {activeLayers.includes('session') && (
        <DraggablePanel initialPosition={{ x: window.innerWidth - 420, y: 24 }} dragHandleClassName="drag-handle">
          <SessionPanel {...sessionControlHandlers} onClose={() => setActiveLayers(prev => prev.filter(id => id !== 'session'))}/>
        </DraggablePanel>
        )}

        <DraggablePanel
          initialPosition={{ x: (window.innerWidth / 2) - 400, y: window.innerHeight - 230 }}
          dragHandleClassName="drag-handle"
        >
          <DataTimelineControls
            timeRange={timeRange} onTimeRangeChange={setTimeRange}
            eventCount={filteredEvents.length}
            events={filteredEvents}
            allPins={events}
            hiddenEventIds={hiddenEventIds} lockedEventIds={lockedEventIds}
            onToggleVisible={handlers.handleToggleVisible} onToggleLock={handlers.handleToggleLock}
            onDeleteEvent={handlers.handleDeleteEvent} onHoverEvent={setHoveredEventId}
            onEditEvent={handlers.handleEditEvent} onSelectEvent={handlers.handleNavigate}
            pickingLocation={pickingLocation} onRenameGroup={handlers.handleRenameGroup}
            onStartPickLocation={() => setPickingLocation(p => ({ ...p, active: !p.active, lat: null, lng: null }))}

            onClearAll={handlers.handleClearAllPins}
            groups={groups} onCreateGroup={handlers.handleCreateGroup}
            onImportEvents={handlers.handleImportEvents}
            pinYear={pinYear}
            onPinYearChange={setPinYear}
             hasPinData={
              polygons.length > 0 ||
              Object.values(weatherTrackCache).some(t => !t.loading && t.gridPoints)
            }
            allNotes={notes}
            notes={notes.filter(note => {
              const parentPin = note.parent_pin_id
                ? events.find(e => e.id === note.parent_pin_id)
                : events.find(e => note.search_group && e.search_group === note.search_group);
              return !parentPin || activeLayers.includes(parentPin.category);
            })}
            onSelectNote={(note) => setQueryResults({ rows: note.rows, entityLabel: note.entity_label })}
            onImportNotes={handlers.handleImportNotes}
            polygons={activeLayers.includes('livingEntities') ? polygons : []}
            onRemovePolygon={handlers.handleRemovePolygon}
            weatherTracks={weatherTrackCache}
            onWeatherTrackRemove={handlers.handleWeatherTrackRemove}
            onWeatherTrackToggleVisible={handleWeatherTrackToggleVisible}
            hiddenWeatherTrackKeys={hiddenWeatherTrackKeys}
            showPreciseTimePicker={showPreciseTimePicker}
            onTogglePreciseTimePicker={() =>
              setShowPreciseTimePicker(open => !open)
              }
            showAddPinForm={showAddPinForm}
            onToggleAddPinForm={() =>
              setShowAddPinForm(open => !open)
              }
          />
        </DraggablePanel>

        {/* Floating tools are map-level siblings, not children of the timeline panel. */}

{showPreciseTimePicker && (
  <DraggablePanel
    initialPosition={{
      x: 430,
      y: Math.max(80, window.innerHeight - 620)
    }}
    dragHandleClassName="drag-handle"
  >
    <PinpointerTimePicker
      pinYear={pinYear}
      onPinYearChange={setPinYear}
      onClose={() => setShowPreciseTimePicker(false)}
    />
  </DraggablePanel>
)}

{showAddPinForm && (
  <DraggablePanel
    initialPosition={{
      x: 24,
      y: Math.max(80, window.innerHeight - 680)
    }}
    dragHandleClassName="drag-handle"
  >
    <AddPinForm
      onClose={() => setShowAddPinForm(false)}
      onAdd={handlers.handleAddPin}
      pickingLocation={pickingLocation}
      onStartPickLocation={() =>
        setPickingLocation(p => ({
          ...p,
          active: !p.active,
          lat: null,
          lng: null
        }))
      }
      groups={groups}
    />
  </DraggablePanel>
)}

        {currentView === 'map' ? (
          <MapContainer
            center={[20, 0]} zoom={2}
            style={{ position: "absolute", top: 0, left: 0, height: "100%", width: "100%", cursor: pickingLocation.active ? "crosshair" : "" }}
            className="z-0"
          >
            <MapResizer />
            <MapClickHandler
              picking={pickingLocation.active}
              onPick={(latlng) => setPickingLocation({ active: false, lat: latlng.lat, lng: latlng.lng })}
            />
              <TileLayer
              key={selectedTileId}
              url={getTileProvider(selectedTileId).url}
              attribution={getTileProvider(selectedTileId).attribution}
              maxZoom={getTileProvider(selectedTileId).maxZoom}
            />

            {/* Note markers — square icons offset below parent pin */}
 {notes.map(note => {
  const lat = note.latitude;
  const lng = note.longitude;
  if (lat === 0 && lng === 0) return null;
  const parentPin = note.parent_pin_id
    ? events.find(e => e.id === note.parent_pin_id)
    : events.find(e => note.search_group && e.search_group === note.search_group);
  if (parentPin && !activeLayers.includes(parentPin.category)) return null;
  return (
    <Marker
      key={note.id}
      position={[lat, lng]}
      icon={createNoteIcon(note.search_color || '#6b7280')}
      eventHandlers={{
        click: () => setQueryResults({ rows: note.rows, entityLabel: note.entity_label }),
        mouseover: e => e.target.setIcon(createNoteIcon(note.search_color || '#6b7280', true)),
        mouseout:  e => e.target.setIcon(createNoteIcon(note.search_color || '#6b7280', false)),
      }}
    >
      <Popup>
        <div className="p-1.5 max-w-[180px]">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
              style={{ backgroundColor: note.search_color || '#6b7280' }} />
            <p className="font-bold text-xs text-gray-900">{note.title}</p>
          </div>
          <p className="text-[10px] text-gray-500 mb-1.5">{note.rows?.length} result(s)</p>
          <button
            onClick={() => setQueryResults({ rows: note.rows, entityLabel: note.entity_label })}
            className="text-xs bg-blue-600 text-white px-2 py-1 rounded-full w-full hover:bg-blue-700"
          >
            View Results
          </button>
        </div>
      </Popup>
    </Marker>
  );
})}

{/* Polygon overlays — living entities species range */}
            {polygons.filter(poly => activeLayers.includes(poly.layer || 'livingEntities')).map(poly => {
              const anchor = getPolygonAnchorPoint(poly.geojson);
              return (
                <React.Fragment key={poly.id}>
                  <GeoJSON
                    data={poly.geojson}
                    style={() => ({
                      color:       poly.color,
                      weight:      2,
                      opacity:     0.9,
                      fillColor:   poly.color,
                      fillOpacity: 0.15,
                    })}
                  />
                  {anchor && (
                    <Marker
                      position={[anchor[1], anchor[0]]}
                      icon={createPolygonAnchorIcon(poly.color)}
                    >
                      <Popup>
                        <div className="p-1.5">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: poly.color }} />
                            <p className="font-bold text-xs text-gray-900">{poly.title}</p>
                          </div>
                          <p className="text-[10px] text-gray-400 uppercase tracking-wide">{poly.source} range</p>
                        </div>
                      </Popup>
                    </Marker>
                  )}
                </React.Fragment>
              );
            })}

                        {/* Weather isoband contours */}
            {weatherPolygons.map((contour) => (
              <GeoJSON
                key={`weather-contour-${contour.trackKey}-${contour.variableName}-${pinYear}`}
                data={contour.geojson}
                style={(feature) => ({
                  fillColor:   feature.properties.fillColour,
                  fillOpacity: 0.3,
                  color:       feature.properties.strokeColour,
                  opacity:     0.5,
                  weight:      1,
                })}
              />
            ))}

            {/* Weather location boundary outlines */}
            {weatherShowBoundary && Object.entries(weatherTrackCache).map(([trackKey, trackData]) => {
              if (!trackData.boundary?.geojson) return null;
              return (
                <GeoJSON
                  key={`weather-boundary-${trackKey}`}
                  data={trackData.boundary.geojson}
                  style={() => ({
                    fillColor:   '#06b6d4',
                    fillOpacity: 0.05,
                    color:       '#06b6d4',
                    opacity:     0.8,
                    weight:      2,
                    dashArray:   '6, 4',
                  })}
                />
              );
            })}

                        {/* Polylines */}
            {(() => {
              const visible = filteredEvents.filter(
                e => !hiddenEventIds.has(e.id) && getPinGroupId(e)
              );

              const grps = {};

              visible.forEach(event => {
                const groupId = getPinGroupId(event);

                if (!grps[groupId]) {
                  grps[groupId] = [];
                }

                grps[groupId].push(event);
              });

              return Object.entries(grps).map(([groupId, groupEvents]) => {
                if (groupEvents.length < 2) return null;

                const sorted = [...groupEvents].sort(
                  (a, b) => a.year - b.year
                );

                const positions = sorted.map(
                  event => [event.latitude, event.longitude]
                );

                const color =
                  resolvePinGroup(sorted[0], groups)?.color || "#6b7280";

                return (
                  <Polyline
                    key={groupId}
                    positions={positions}
                    pathOptions={{
                      color,
                      weight: 2,
                      opacity: 0.7,
                      dashArray: "6 4",
                    }}
                  />
                );
              });
            })()}

            {/* Markers */}
            {(() => {
              const visibleEvents = filteredEvents.filter(e => !hiddenEventIds.has(e.id));
              const positions = spreadStackedMarkers(visibleEvents);
              return visibleEvents.map((event) => {
                const isHovered = hoveredEventId === event.id;
                const pos = positions[event.id] || { lat: event.latitude, lng: event.longitude };
                const eventGroupId = getPinGroupId(event);

                const grp = eventGroupId
                  ? filteredEvents
                    .filter(e => getPinGroupId(e) === eventGroupId)
                    .sort((a, b) => a.year - b.year)
                  : [];

                const groupColor = resolvePinGroup(event, groups)?.color || null;
                const idx = grp.findIndex(e => e.id === event.id);
                const prev = idx > 0 ? grp[idx - 1] : null;
                const next = idx < grp.length - 1 ? grp[idx + 1] : null;
                return (
                  <Marker
                    key={event.id}
                    position={[pos.lat, pos.lng]}
                    icon={createCustomIcon(event.category, event.significance, isHovered, groupColor)}
                    ref={(ref) => { if (ref) markerRefs.current[event.id] = ref; }}
                    eventHandlers={{ click: () => setSelectedEvent(event) }}
                  >
                    <Popup>
                      <div className="p-2 max-w-xs">
                        <div className="flex items-center gap-2 mb-1">
                          <h3 className="font-bold text-base text-gray-900">{event.title}</h3>
                          {groupColor && (
  <span className="w-3 h-3 rounded-full flex-shrink-0"
    style={{ backgroundColor: groupColor }} />
)}
                        </div>
                        <p className="text-xs text-gray-500 mb-1">{formatPinDate(migrateLegacyPin(event).date)}</p>
                                                  {(() => {
                            const pinNoteCount = notes.filter(n => n.parent_pin_id === event.id).length;
                            return pinNoteCount > 0 ? (
                              <p className="text-xs text-blue-500 mb-1">
                                📌 {pinNoteCount} note{pinNoteCount !== 1 ? 's' : ''} attached
                              </p>
                            ) : null;
                          })()}
                        <p className="text-sm text-gray-700 mb-3 line-clamp-3">{event.description}</p>
                        {grp.length > 1 && (
                          <div className="flex gap-1 mb-2">
                            <button disabled={!prev} onClick={() => prev && handlers.handleNavigate(prev)}
                              className="flex-1 text-xs flex items-center justify-center gap-0.5 border border-gray-300 rounded px-2 py-1 disabled:opacity-30 hover:bg-gray-50">
                              ‹ {prev ? (prev.year < 0 ? `${Math.abs(prev.year)} BCE` : prev.year) : ""}
                            </button>
                            <span className="text-xs text-gray-400 self-center px-1">{idx+1}/{grp.length}</span>
                            <button disabled={!next} onClick={() => next && handlers.handleNavigate(next)}
                              className="flex-1 text-xs flex items-center justify-center gap-0.5 border border-gray-300 rounded px-2 py-1 disabled:opacity-30 hover:bg-gray-50">
                              {next ? (next.year < 0 ? `${Math.abs(next.year)} BCE` : next.year) : ""} ›
                            </button>
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button onClick={() => setSelectedEvent(event)}
                            className="text-xs bg-blue-600 text-white px-3 py-1 rounded-full hover:bg-blue-700 transition-colors">
                            Details
                          </button>
                          <button onClick={() => handlers.addToComparison(event)}
                            className="text-xs bg-gray-600 text-white px-3 py-1 rounded-full hover:bg-gray-700 transition-colors">
                            Compare
                          </button>
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                );
              });
            })()}
          </MapContainer>
        ) : (
          <GlobeView events={filteredEvents} onEventClick={setSelectedEvent} className="z-0" />
        )}

        {selectedEvent && (
          <DraggablePanel initialPosition={{ x: window.innerWidth - 420, y: 80 }} dragHandleClassName="drag-handle">
            <DataDetails
              event={selectedEvent}
              allEvents={events}
              onClose={() => setSelectedEvent(null)}
              onAddToComparison={handlers.addToComparison}
              onNavigate={handlers.handleNavigate}
              onEditEvent={handlers.handleEditEvent}
              onOpenEdit={(pin) => setEditingPin(pin)}
              onAddNote={(pin) => setNoteTarget(pin)}
              onViewNote={(note) => setQueryResults({ rows: note.rows, entityLabel: note.entity_label })}
              onPinNote={handlers.handlePinNote}
              notes={notes}
              groups={groups}
              className="..."
            />
          </DraggablePanel>
        )}

        {editingPin && (
  <EditPinModal
    event={editingPin}
    groups={groups}
    pickingLocation={pickingLocation}
    onStartPickLocation={() => setPickingLocation({ active: true, lat: null, lng: null })}
    onSave={(id, data) => { handlers.handleEditEvent(id, data); setEditingPin(null); }}
    onClose={() => setEditingPin(null)}
  />
)}

        {noteTarget && (
  <NoteConstructor
    parentPin={noteTarget}
    groups={groups}
    availablePins={filteredEvents}
    onSave={(noteData) => { handlers.handleSaveNote(noteData); setNoteTarget(null); }}
    onClose={() => setNoteTarget(null)}
  />
)}

        {comparisonEvents.length > 0 && (
          <DraggablePanel initialPosition={{ x: window.innerWidth - 420, y: window.innerHeight - 350 }} dragHandleClassName="drag-handle">
            <DataComparison
              events={comparisonEvents}
              onRemoveEvent={handlers.removeFromComparison}
              onClearAll={() => setComparisonEvents([])}
            />
          </DraggablePanel>
        )}

          {profileData && (
  <ProfileViewer
    qid={profileData.qid}
    label={profileData.label}
    entityType={profileData.entityType}
    properties={profileData.properties}
    wikipediaUrl={profileData.wikipediaUrl}
    groups={groups}
    availablePins={filteredEvents}
    onSaveNote={handlers.handleSaveNote}
    onClose={() => setProfileData(null)}
  />
)}

  {queryResults && (
  <QueryResultsViewer
  results={queryResults.rows}
  entityLabel={queryResults.entityLabel}
  onClose={() => setQueryResults(null)}
  onSaveNote={handlers.handleSaveNote}
  groups={groups}
  availablePins={filteredEvents}
/>
)}



        {activeLayers.includes('console') && (
          <DraggablePanel initialPosition={{ x: 100, y: window.innerHeight - 420 }} dragHandleClassName="drag-handle">
                    <ConsolePanel
          runCommand={runCommand}
          onClose={() => setActiveLayers(prev => prev.filter(id => id !== 'console'))}
        />
          </DraggablePanel>
        )}

        {pickingLocation.active && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[2000] bg-blue-600 text-white text-sm font-medium px-4 py-2 rounded-full shadow-lg flex items-center gap-2 pointer-events-none">
                        <span>
              {pendingLocationPin?.type === 'pin-location-queue'
  ? `🎯 Click the map to place "${pendingLocationPin.queue[0]?.draft.title}" (${pendingLocationPin.queue.length} remaining)`
  : pendingLocationPin
    ? `🎯 Click the map to place "${pendingLocationPin.agentName}" on the timeline`
    : '🎯 Click anywhere on the map to set the pin location'}
            </span>
          </div>
        )}

        {/* Layout toggle button */}
        <button
          onClick={() => handlers.switchLayout('mobile')}
          className="absolute top-4 right-4 z-[700] bg-white rounded-full shadow-lg p-2 border border-gray-200"
          title="Switch to mobile layout"
        >
          <Smartphone className="w-4 h-4 text-gray-500" />
        </button>

        {isLoading && (
          <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[2000]">
            <div className="bg-white rounded-xl p-8 flex items-center gap-4 elegant-shadow">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <span className="text-lg font-medium text-gray-900">Loading historical data...</span>
            </div>
          </div>
        )}
      </div>
    </MapPageContext.Provider>
  );
}

// ── Outer wrapper provides console context ────────────────────────────────
export default function MapPage() {
  return (
    <ConsoleProvider>
      <MapPageInner />
    </ConsoleProvider>
  );
}
