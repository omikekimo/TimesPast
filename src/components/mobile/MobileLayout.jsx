import React, { useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents } from 'react-leaflet';
import { Menu, Plus, ChevronUp, X, Monitor } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import MobileDrawer from './MobileDrawer';
import MobileBottomSheet, { SHEET_SIZES } from './MobileBottomSheet';
import DataTimelineControls from '../map/DataTimelineControls';
import DataDetails from '../map/DataDetails';
import DataComparison from '../map/DataComparison';
import AddPinForm from '../map/AddPinForm';
import ConsolePanel from '../console/ConsolePanel';
import AboutPanel from '../ui/AboutPanel';
import { formatPinDate, migrateLegacyPin } from '@/lib/dateUtils';
import { fixLeafletIcons, createCustomIcon, spreadStackedMarkers } from '@/lib/mapUtils';
import { MapResizer, MapClickHandler } from '@/components/map/MapHelpers';
import { ZoomControl } from 'react-leaflet';
import MobileTopSheet from './MobileTopSheet';
import SessionPanel from '../session/SessionPanel';
import { getTileProvider } from '@/lib/mapConfig';
import { getPinGroupId, resolvePinGroup } from "@/lib/dataModel";

// ── Leaflet helpers (same as desktop) ───────────────────────────────────────
fixLeafletIcons();








// ── Mobile sheet tabs ────────────────────────────────────────────────────────
const SHEETS = { NONE: null, TIMELINE: 'timeline', ADD_PIN: 'addpin', EVENT: 'event', COMPARE: 'compare', CONSOLE: 'console', ABOUT: 'about' };

export default function MobileLayout({
  // All state and handlers from Map.jsx passed as props
  sessionControlHandlers,
  filteredEvents, events, notes, hiddenEventIds, lockedEventIds,
  selectedEvent, setSelectedEvent,
  comparisonEvents, addToComparison, removeFromComparison, setComparisonEvents,
  timeRange, setTimeRange, runCommand,
  activeLayers, setActiveLayers,
  isSearching,
  pickingLocation, setPickingLocation,
  groups, setGroups,
  hoveredEventId, setHoveredEventId,
  markerRefs,
  handleSparqlSearch, handlePersonProfile, handleCustomQuery, handleEventSearch,
  pendingLocationPin,
  handleOrgSearch,
  handleLivingEntitySearch, handleSpeciesRange,
  handlePhenomenaSearch, handlePhenomenaSpread,
  handleArtificialAgentSearch,
  handleToggleVisible, handleToggleLock, handleEditEvent,
  handleDeleteEvent, handleClearAllPins, handleCreateGroup,
  handleNavigate, handleRenameGroup,
  onAddPin, onImportEvents, onImportNotes,
  openPanels, onPanelToggle,
   selectedTileId, onTileChange,
  onSwitchToDesktop,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState(SHEETS.NONE);

  const openSheet  = (s) => setActiveSheet(s);
  const closeSheet = ()  => setActiveSheet(SHEETS.NONE);

  const toggleLayer = (id) => {
    setActiveLayers(prev =>
      prev.includes(id) ? prev.filter(l => l !== id) : [...prev, id]
    );
  };

  const toggleConsole = () => toggleLayer('console');
  const toggleAbout   = () => toggleLayer('about');
  const toggleSession = () => toggleLayer('session');

  const positions = spreadStackedMarkers(filteredEvents);

  // Collapse add-pin sheet to pill during picking
  const addPinCollapsed = pickingLocation.active;

  return (
    <div style={{ height: '100vh', width: '100%', position: 'relative', overflow: 'hidden' }}>

      {/* ── Full-screen map ── */}
      <MapContainer
        center={[20, 0]} zoom={2}
        zoomControl={false}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: pickingLocation.active ? 'crosshair' : '' }}
        className="z-0"
      >
        <MapResizer />
        <MapClickHandler
          picking={pickingLocation.active}
          onPick={latlng => setPickingLocation({ active: false, lat: latlng.lat, lng: latlng.lng })}
        />
        <ZoomControl position="bottomright" />
        <TileLayer
          key={selectedTileId}
          url={getTileProvider(selectedTileId).url}
          attribution={getTileProvider(selectedTileId).attribution}
          maxZoom={getTileProvider(selectedTileId).maxZoom}
        />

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
        {filteredEvents.filter(e => !hiddenEventIds.has(e.id)).map(event => {
          const pos = positions[event.id] || { lat: event.latitude, lng: event.longitude };
          return (
            <Marker
              key={event.id}
              position={[pos.lat, pos.lng]}
              icon={createCustomIcon(
  event.category,
  event.significance,
  hoveredEventId === event.id,
  resolvePinGroup(event, groups)?.color || null
)}
              ref={ref => { if (ref) markerRefs.current[event.id] = ref; }}
              eventHandlers={{ click: () => { setSelectedEvent(event); openSheet(SHEETS.EVENT); } }}
            >
              <Popup>
                <div className="p-1 max-w-[200px]">
                  <p className="font-bold text-sm">{event.title}</p>
                  <p className="text-xs text-gray-500">{formatPinDate(migrateLegacyPin(event).date)}</p>
                  <button onClick={() => { setSelectedEvent(event); openSheet(SHEETS.EVENT); }}
                    className="mt-2 text-xs bg-blue-600 text-white px-3 py-1 rounded-full w-full">
                    Details
                  </button>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      {pickingLocation.active &&
  pendingLocationPin?.type === 'pin-location-queue' && (
    <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[750]
      bg-blue-600 text-white text-xs font-medium px-4 py-2
      rounded-full shadow-lg text-center max-w-[90%]">
      🎯 Place "{pendingLocationPin.queue[0]?.draft.title}"
      ({pendingLocationPin.queue.length} remaining)
    </div>
)}

      {/* ── Floating controls ── */}

      {/* Top-left: hamburger menu */}
      <button
        onClick={() => setDrawerOpen(true)}
        className="absolute top-4 left-4 z-[700] bg-white rounded-full shadow-lg p-3 border border-gray-200"
      >
        <Menu className="w-5 h-5 text-gray-700" />
      </button>

      {/* Top-right: switch to desktop */}
      <button
        onClick={onSwitchToDesktop}
        className="absolute top-4 right-4 z-[700] bg-white rounded-full shadow-lg p-2 border border-gray-200"
        title="Switch to desktop layout"
      >
        <Monitor className="w-4 h-4 text-gray-500" />
      </button>

      {/* Bottom-right: FAB row */}
      <div className="absolute bottom-20 right-4 z-[700] flex flex-col gap-2 items-end">
        {/* Add pin */}
        <button
          onClick={() => openSheet(SHEETS.ADD_PIN)}
          className="bg-blue-600 text-white rounded-full shadow-lg p-3 flex items-center gap-2"
        >
          <Plus className="w-5 h-5" />
          <span className="text-sm font-medium pr-1">Add Pin</span>
        </button>

        {/* Timeline */}
        <button
          onClick={() => openSheet(activeSheet === SHEETS.TIMELINE ? SHEETS.NONE : SHEETS.TIMELINE)}
          className="bg-white rounded-full shadow-lg p-3 border border-gray-200"
          title="Timeline"
        >
          <ChevronUp className={`w-5 h-5 text-gray-700 transition-transform ${activeSheet === SHEETS.TIMELINE ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* Event count badge */}
      <div className="absolute bottom-20 left-4 z-[700] bg-white/90 rounded-full px-3 py-1 shadow border border-gray-200">
        <span className="text-xs text-gray-600 font-medium">{filteredEvents.length} events</span>
      </div>

      {/* ── Drawer ── */}
      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeLayers={activeLayers}
        onLayerToggle={setActiveLayers}
        openPanels={openPanels}
        onPanelToggle={onPanelToggle}
        onSparqlSearch={handleSparqlSearch}
        onCustomQuery={handleCustomQuery}
        onEventSearch={handleEventSearch}
        onOrgSearch={handleOrgSearch}
        onLivingEntitySearch={handleLivingEntitySearch}
        onSpeciesRange={handleSpeciesRange}
        onPhenomenaSearch={handlePhenomenaSearch}
        onPhenomenaSpread={handlePhenomenaSpread}
        onArtificialAgentSearch={handleArtificialAgentSearch}
        isSearching={isSearching}
        selectedTileId={selectedTileId}
        onTileChange={onTileChange}
        onToggleConsole={toggleConsole}
        onToggleAbout={toggleAbout}
        onToggleSession={toggleSession}
        sessionControlHandlers={sessionControlHandlers}
        onPersonProfile={handlePersonProfile}
      />

      {/* ── Timeline sheet ── */}
      <MobileBottomSheet
        open={activeSheet === SHEETS.TIMELINE}
        onClose={closeSheet}
        size={SHEET_SIZES.TALL}
        title="Timeline & Data"
      >
        <div className="px-2">
          <DataTimelineControls
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
            eventCount={filteredEvents.length}
            events={filteredEvents}
            hiddenEventIds={hiddenEventIds}
            lockedEventIds={lockedEventIds}
            onToggleVisible={handleToggleVisible}
            onToggleLock={handleToggleLock}
            onDeleteEvent={handleDeleteEvent}
            onHoverEvent={setHoveredEventId}
            onEditEvent={handleEditEvent}
            onSelectEvent={e => { handleNavigate(e); closeSheet(); }}
            pickingLocation={pickingLocation}
            onStartPickLocation={() => setPickingLocation(p => ({ ...p, active: !p.active, lat: null, lng: null }))}
            showAddPinForm={activeSheet === SHEETS.ADD_PIN}
onToggleAddPinForm={() =>
  openSheet(
    activeSheet === SHEETS.ADD_PIN
      ? SHEETS.TIMELINE
      : SHEETS.ADD_PIN
  )
}
            onClearAll={handleClearAllPins}
            groups={groups}
            onCreateGroup={handleCreateGroup}
            onRenameGroup={handleRenameGroup}
            onImportEvents={onImportEvents}
            notes={notes}
            onImportNotes={onImportNotes}
          />
        </div>
      </MobileBottomSheet>

      {/* ── Add pin sheet — collapses to pill during picking ── */}
      <MobileBottomSheet
        open={activeSheet === SHEETS.ADD_PIN}
        onClose={closeSheet}
        size={SHEET_SIZES.TALL}
        title="Add Pin"
        collapsed={addPinCollapsed}
      >
        <div className="px-4 pb-4">
          <AddPinForm
            onAdd={pin => { onAddPin(pin); closeSheet(); }}
            pickingLocation={pickingLocation}
            onStartPickLocation={() => setPickingLocation(p => ({ ...p, active: !p.active, lat: null, lng: null }))}
            groups={groups}
          />
        </div>
      </MobileBottomSheet>

      {/* ── Event details sheet ── */}
      <MobileBottomSheet
        open={activeSheet === SHEETS.EVENT && !!selectedEvent}
        onClose={() => { closeSheet(); setSelectedEvent(null); }}
        size={SHEET_SIZES.TALL}
        title={selectedEvent?.title}
      >
        {selectedEvent && (
          <DataDetails
            event={selectedEvent}
            allEvents={filteredEvents}
            onClose={() => { closeSheet(); setSelectedEvent(null); }}
            onAddToComparison={e => { addToComparison(e); openSheet(SHEETS.COMPARE); }}
            onNavigate={handleNavigate}
            onEditEvent={handleEditEvent}
          />
        )}
      </MobileBottomSheet>

      {/* ── Comparison sheet ── */}
      <MobileBottomSheet
        open={comparisonEvents.length > 0 && activeSheet === SHEETS.COMPARE}
        onClose={closeSheet}
        size={SHEET_SIZES.HALF}
        title="Comparison"
      >
        <DataComparison
          events={comparisonEvents}
          onRemoveEvent={removeFromComparison}
          onClearAll={() => { setComparisonEvents([]); closeSheet(); }}
        />
      </MobileBottomSheet>

      {/* ── Console — rendered as a top sheet on mobile ── */}
      {activeLayers.includes('console') && (
        <MobileTopSheet
  open={activeLayers.includes('console')}
  onClose={() => toggleLayer('console')}
  title="TimesPast Console"
  heightPct={0.55}
>
  <ConsolePanel
  runCommand={runCommand}
  onClose={() => toggleLayer('console')}
/>
</MobileTopSheet>
      )}



    </div>
  );
}
