import React, { useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Clock, Grab, Layers, TableProperties, Trash2, FolderPlus, CalendarDays, ZoomIn, MapPin } from "lucide-react";
import AddPinForm from "./AddPinForm";
import DraggablePanel from "../ui/DraggablePanel";
import { motion } from "framer-motion";
import DataLayerPanel from "./DataLayerPanel";
import DataSpreadsheetPanel from "./DataSpreadsheetPanel";
import TimelineSlider from "./TimelineSlider";
import PinpointerTimePicker from "./PinpointerTimePicker";
import { formatTimelineDisplay } from "../../lib/timelineUtils";

export default function DataTimelineControls({
  timeRange,
  onTimeRangeChange,
  eventCount,
  events = [],
  hiddenEventIds,
  lockedEventIds,
  onToggleVisible,
  onToggleLock,
  onDeleteEvent,
  onHoverEvent,
  onImportEvents,
  onAddPin,
  onEditEvent,
  onSelectEvent,
  pickingLocation,
  onStartPickLocation,
  onClearAll,
  groups = [],
  onCreateGroup,
  className,
  onRenameGroup,
  notes = [],
  onSelectNote,
  onImportNotes,
  polygons = [],
  onRemovePolygon,
  pinYear,
  onPinYearChange,
  hasPinData,
  weatherTracks = {},
  onWeatherTrackRemove,
  onWeatherTrackToggleVisible,
  hiddenWeatherTrackKeys,
}) {
    const [rightTab, setRightTab]                       = useState("layers"); // "layers" | "spreadsheet"
  const [showPreciseTimePicker, setShowPreciseTimePicker] = useState(false);
  const [showAddPinForm, setShowAddPinForm]           = useState(false);
  const [zoomToFitTrigger, setZoomToFitTrigger]       = useState(0);
  const visibleCount = events.filter(e => !hiddenEventIds?.has(e.id)).length;

  return (
        <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={className}
    >
           <div className="relative">
        {showPreciseTimePicker && pinYear !== undefined && (
          <DraggablePanel initialPosition={{ x: 60, y: -400 }} dragHandleClassName="drag-handle">
            <PinpointerTimePicker
              pinYear={pinYear}
              onPinYearChange={onPinYearChange}
              onClose={() => setShowPreciseTimePicker(false)}
            />
          </DraggablePanel>
        )}
        {showAddPinForm && (
          <DraggablePanel initialPosition={{ x: 60, y: -580 }} dragHandleClassName="drag-handle">
            <AddPinForm
              onClose={() => setShowAddPinForm(false)}
              onAdd={onAddPin}
              pickingLocation={pickingLocation}
              onStartPickLocation={onStartPickLocation}
              groups={groups}
            />
          </DraggablePanel>
        )}
        <Card className={`elegant-shadow bg-white/95 backdrop-blur-sm border-0 ${rightTab === "spreadsheet" ? "w-[90rem]" : "w-[58rem]"}`}
          style={{ transition: "width 0.3s ease" }}
        >
                <CardHeader className="pb-1 drag-handle">
          {/* Row 1: title + grab handle */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-gray-700" />
              <span className="font-bold text-lg text-gray-900">Timeline & Data</span>
            </div>
            <Grab className="w-4 h-4 text-gray-400" />
          </div>

          {/* Row 2: toolbar — left = timeline controls, right = data controls */}
          <div className="flex items-center justify-between mt-1.5">
            {/* Left: time controls (orange) */}
            <div className="flex items-center gap-1">
              {pinYear !== undefined && (
                <button
                  onClick={() => setShowPreciseTimePicker(p => !p)}
                  className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md transition-colors ${
                    showPreciseTimePicker
                      ? 'bg-orange-100 text-orange-700 hover:bg-orange-200'
                      : 'text-orange-500 hover:text-orange-700 hover:bg-orange-50'
                  }`}
                  title="Set precise time for the pinpointer"
                >
                  <CalendarDays className="w-3.5 h-3.5" /> Precise Time
                </button>
              )}
              <button
                onClick={() => setZoomToFitTrigger(t => t + 1)}
                className="flex items-center gap-1 text-xs text-orange-500 hover:text-orange-700 hover:bg-orange-50 px-2 py-1 rounded-md transition-colors"
                title="Zoom timeline window to current handle range"
              >
                <ZoomIn className="w-3.5 h-3.5" /> Zoom to Fit
              </button>
            </div>

            {/* Right: data controls (blue / red) */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => setShowAddPinForm(p => !p)}
                className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md transition-colors ${
                  showAddPinForm
                    ? 'bg-blue-100 text-blue-700 hover:bg-blue-200'
                    : 'text-blue-600 hover:text-blue-800 hover:bg-blue-50'
                }`}
                title="Add a new pin to the map"
              >
                <MapPin className="w-3.5 h-3.5" /> Add Pin
              </button>
              {onCreateGroup && (
                <button
                  onClick={onCreateGroup}
                  className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-50 px-2 py-1 rounded-md transition-colors"
                  title="Create a new timeline group"
                >
                  <FolderPlus className="w-3.5 h-3.5" /> New Timeline Group
                </button>
              )}
              {onClearAll && (
                <button
                  onClick={onClearAll}
                  className="flex items-center gap-1 text-xs text-red-500 hover:text-red-700 hover:bg-red-50 px-2 py-1 rounded-md transition-colors"
                  title="Delete all pins"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All
                </button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-row gap-6">
          {/* ── Left: Timeline ── */}
          <div className="flex-[3] space-y-3 min-w-0">
                        <TimelineSlider
              timeRange={timeRange}
              onTimeRangeChange={onTimeRangeChange}
              eventCount={eventCount}
              pinYear={pinYear}
              onPinYearChange={onPinYearChange}
              hasPinData={hasPinData}
              zoomToFitTrigger={zoomToFitTrigger}
            />

            {/* Orange pin readout — precise current date/time */}
            {pinYear !== undefined && (
              <div className="flex items-center gap-2 px-1">
                <div className="w-2.5 h-2.5 rounded-full bg-orange-500 flex-shrink-0" />
                <span className="text-xs font-mono text-orange-600 font-medium">
                  {formatTimelineDisplay(pinYear, 0.01)}
                </span>
              </div>
            )}


          </div>

          {/* ── Divider ── */}
          <div className="w-px bg-gray-200 flex-shrink-0" />

          {/* ── Right: tabs ── */}
          <div className={`flex flex-col gap-2 min-w-0 ${rightTab === "spreadsheet" ? "flex-[5]" : "flex-[2]"}`}
            style={{ transition: "flex 0.3s ease" }}
          >
            {/* Tab header */}
            <div className="flex items-center justify-between">
              <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
                <button
                  onClick={() => setRightTab("layers")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    rightTab === "layers"
                      ? "bg-white shadow-sm text-gray-900"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" /> Layers
                </button>
                <button
                  onClick={() => setRightTab("spreadsheet")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    rightTab === "spreadsheet"
                      ? "bg-white shadow-sm text-gray-900"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  <TableProperties className="w-3.5 h-3.5" /> Spreadsheet
                </button>
              </div>
              <Badge variant="secondary" className="text-xs">{visibleCount} visible</Badge>
            </div>

            {/* Tab body */}
            {rightTab === "layers" && (
              <>
                <div className="text-xs text-gray-400 flex items-center px-2">
                  <span className="ml-auto">👁 🔒 🗑</span>
                </div>
                <DataLayerPanel
                  events={events}
                  notes={notes}
                  onSelectNote={onSelectNote}
                  hiddenEventIds={hiddenEventIds}
                  lockedEventIds={lockedEventIds}
                  onToggleVisible={onToggleVisible}
                  onToggleLock={onToggleLock}
                  onDeleteEvent={onDeleteEvent}
                  onHoverEvent={onHoverEvent}
                  onEditEvent={onEditEvent}
                  onSelectEvent={onSelectEvent}
                  pickingLocation={pickingLocation}
                  onStartPickLocation={onStartPickLocation}
                  groups={groups}        // <-- add this one line
                  onRenameGroup={onRenameGroup}
                  polygons={polygons}
                  onRemovePolygon={onRemovePolygon}
                  weatherTracks={weatherTracks}
                  onWeatherTrackRemove={onWeatherTrackRemove}
                  onWeatherTrackToggleVisible={onWeatherTrackToggleVisible}
                  hiddenWeatherTrackKeys={hiddenWeatherTrackKeys}
                />
              </>
            )}

            {rightTab === "spreadsheet" && (
              <DataSpreadsheetPanel
                events={events}
                onImportEvents={onImportEvents}
                onEditEvent={onEditEvent}
                notes={notes}
                onImportNotes={onImportNotes}
              />
            )}
          </div>
        </CardContent>
      </Card>
      </div>
    </motion.div>
  );
}
