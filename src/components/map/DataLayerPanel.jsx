import React, { useState } from "react";
import { Eye, EyeOff, Lock, Unlock, Trash2, Layers, Pencil, ChevronDown, ChevronRight, StickyNote, Cloud, Loader2  } from "lucide-react";
import EditPinModal from "./EditPinModal";
import {
  getPinGroupId,
  resolvePinGroup,
  POLYGON_CATEGORY_BY_ID,
} from "@/lib/dataModel";

const categoryColors = {
  people:           { bg: '#f59e0b', label: 'People'            },
  organisations:    { bg: '#f97316', label: 'Organisations'     },
  livingEntities:   { bg: '#84cc16', label: 'Living Entities'   },
  artificialAgents: { bg: '#0ea5e9', label: 'Artificial Agents' },
  events:           { bg: '#3b82f6', label: 'Events'            },
  phenomena:        { bg: '#eab308', label: 'Phenomena'         },
  conflicts:        { bg: '#ef4444', label: 'Conflicts'         },
  places:           { bg: '#22c55e', label: 'Places'            },
  objects:          { bg: '#78716c', label: 'Objects'           },
  technology:       { bg: '#6366f1', label: 'Technology'        },
  works:            { bg: '#f43f5e', label: 'Works'             },
  concepts:         { bg: '#a855f7', label: 'Concepts & Ideas'  },
  sciences:         { bg: '#14b8a6', label: 'Sciences'          },
  weather:          { bg: '#06b6d4', label: 'Weather'           },
};

// --- Group header with rename------------------------------------------------
function GroupHeader({ groupName, color, count, collapsed, onToggle, onRename }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(groupName);

  React.useEffect(() => { setDraft(groupName); }, [groupName]);

  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== groupName) onRename(draft.trim());
  };

  return (
    <div className="flex items-center gap-1.5 px-1 py-1 mt-1 first:mt-0">
      <button onClick={onToggle} className="flex items-center gap-1 text-gray-500 hover:text-gray-800 transition-colors">
        {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>
      <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
      {editing ? (
        <input autoFocus
          className="flex-1 text-xs font-semibold border-b border-blue-400 bg-transparent outline-none text-gray-800"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") { setEditing(false); setDraft(groupName); }
          }}
        />
      ) : (
        <span className="flex-1 text-xs font-semibold text-gray-700 truncate">{groupName}</span>
      )}
      <button onClick={() => { setDraft(groupName); setEditing(e => !e); }}
        className="p-0.5 rounded hover:bg-gray-200 transition-colors flex-shrink-0" title="Rename timeline group">
        <Pencil className="w-3 h-3 text-gray-400 hover:text-blue-500" />
      </button>
      <span className="text-[9px] text-gray-400 flex-shrink-0">{count}</span>
    </div>
  );
}

// -- Child note row (indented under parent pin) --------------------------------
function NoteRow({ note, onSelectNote }) {
  return (
    <div
      onClick={() => onSelectNote?.(note)}
      className="flex items-center gap-2 pl-6 pr-2 py-1 ml-2 rounded cursor-pointer
        hover:bg-blue-50 border-l-2 border-dashed border-gray-200 transition-colors"
      title="Click to view note contents"
    >
      <div className="w-2.5 h-2.5 rounded-sm flex-shrink-0 border border-white shadow-sm"
        style={{ backgroundColor: note.search_color || '#6b7280' }} />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-gray-700 truncate">{note.title}</p>
        <p className="text-[10px] text-gray-400">{note.rows?.length || 0} result(s)</p>
      </div>
      <StickyNote className="w-3 h-3 text-gray-300 flex-shrink-0" />
    </div>
  );
}

// -- Main component ------------------------------------------------------------
export default function DataLayerPanel({
  events,
  notes = [],
  onSelectNote,
  hiddenEventIds,
  lockedEventIds,
  onToggleVisible,
  onToggleLock,
  onDeleteEvent,
  onHoverEvent,
  onEditEvent,
  onSelectEvent,
  pickingLocation,
  onStartPickLocation,
  groups = [],
  onRenameGroup,
  polygons = [],
  onRemovePolygon,
  weatherTracks = {},
  onWeatherTrackRemove,
  onWeatherTrackToggleVisible,
  hiddenWeatherTrackKeys = new Set(),
}) {
  const [editingEvent, setEditingEvent] = useState(null);
  const [collapsed, setCollapsed]       = useState({});

  if (events.length === 0 && notes.length === 0 && polygons.length === 0 && Object.keys(weatherTracks).length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        <Layers className="w-8 h-8 mx-auto mb-2 opacity-50" />
        <p className="text-sm">No events in current view</p>
      </div>
    );
  }

    // Build Groups containing both Pins and Polygons.
  // The Group collection is authoritative for canonical records.
  // Legacy Pin relationships continue to use the existing helpers.

  const groupList = [];
  const groupMap = {};

  const ensureGroup = (groupId, resolvedGroup = null) => {
    const key = groupId || "__ungrouped__";

    if (!groupMap[key]) {
      groupMap[key] = {
        key,
        name: resolvedGroup?.name || "Ungrouped",
        color: resolvedGroup?.color || "#6b7280",
        events: [],
        polygons: [],
      };

      groupList.push(groupMap[key]);
    }

    return groupMap[key];
  };

  // Add Pins to their Groups.
  events.forEach(event => {
    const groupId = getPinGroupId(event);
    const pinGroup = resolvePinGroup(event, groups);

    ensureGroup(groupId, pinGroup).events.push(event);
  });

  // Add Polygons using their canonical group_id.
  polygons.forEach(polygon => {
    const groupId = polygon.group_id;

    const polygonGroup = groupId
      ? groups.find(group => group.id === groupId)
      : null;

    ensureGroup(groupId, polygonGroup).polygons.push(polygon);
  });

  // Sort Pins chronologically within each Group.
  groupList.forEach(group => {
    group.events.sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
  });

  // Sort each group chronologically
  groupList.forEach(g => {
    g.events.sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
  });

  const handleRenameGroup = (groupKey, newName) => {
    onRenameGroup?.(groupKey, newName);
  };

  // Separate notes: "attached" only if parent pin actually exists in current events
const eventIds = new Set(events.map(e => e.id));
const attachedNotes = notes.filter(n => n.parent_pin_id && eventIds.has(n.parent_pin_id));
const orphanNotes   = notes.filter(n => !n.parent_pin_id || !eventIds.has(n.parent_pin_id));

  // -- Event row --------------------------------------------------------------
  const EventRow = ({ event }) => {
    const cat      = categoryColors[event.category] || { bg: "#6b7280", label: event.category };
    const pinGroup = resolvePinGroup(event, groups);
    const isHidden = hiddenEventIds.has(event.id);
    const isLocked = lockedEventIds.has(event.id);
    const childNotes = attachedNotes.filter(n => n.parent_pin_id === event.id);

    return (
      <React.Fragment>
        <div
          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border transition-colors cursor-pointer
            ${isHidden ? "opacity-40" : "opacity-100"}
            hover:bg-gray-50 border-transparent hover:border-gray-200`}
          onMouseEnter={() => onHoverEvent(event.id)}
          onMouseLeave={() => onHoverEvent(null)}
          onClick={e => { if (e.target.closest('button')) return; onSelectEvent?.(event); }}
          title="Click to select on map"
        >
          <div className="w-3 h-3 rounded-full flex-shrink-0"
            style={{ backgroundColor: pinGroup?.color || cat.bg }} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-900 truncate">{event.title}</p>
            <p className="text-[10px] text-gray-400">
              {event.year < 0 ? `${Math.abs(event.year)} BCE` : `${event.year} CE`}
            </p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button onClick={() => onToggleVisible(event.id)}
              className="p-1 rounded hover:bg-gray-200 transition-colors"
              title={isHidden ? "Show" : "Hide"}>
              {isHidden
                ? <EyeOff className="w-3.5 h-3.5 text-gray-400" />
                : <Eye    className="w-3.5 h-3.5 text-gray-600" />}
            </button>
            <button onClick={() => onToggleLock(event.id)}
              className="p-1 rounded hover:bg-gray-200 transition-colors"
              title={isLocked ? "Unlock" : "Lock"}>
              {isLocked
                ? <Lock   className="w-3.5 h-3.5 text-amber-500" />
                : <Unlock className="w-3.5 h-3.5 text-gray-400" />}
            </button>
            <button onClick={() => setEditingEvent(event)}
              className="p-1 rounded hover:bg-blue-100 transition-colors" title="Edit">
              <Pencil className="w-3.5 h-3.5 text-blue-400 hover:text-blue-600" />
            </button>
            <button
              onClick={() => !isLocked && onDeleteEvent(event.id)}
              className={`p-1 rounded transition-colors ${isLocked ? "cursor-not-allowed opacity-30" : "hover:bg-red-100"}`}
              title={isLocked ? "Unlock to delete" : "Delete"}>
              <Trash2 className={`w-3.5 h-3.5 ${isLocked ? "text-gray-300" : "text-red-400 hover:text-red-600"}`} />
            </button>
          </div>
        </div>

        {/* Child notes — indented under this pin */}
        {childNotes.map(note => (
          <NoteRow key={note.id} note={note} onSelectNote={onSelectNote} />
        ))}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-0.5 max-h-52 overflow-y-auto pr-1">

      {/* -- Timeline groups + their pins -- */}
      {groupList.map(group => {
        const isCollapsed = collapsed[group.key];
        const showHeader  = groupList.length > 1 || group.key !== "__ungrouped__";
        return (
          <div key={group.key}>
            {showHeader && (
              <GroupHeader
                groupName={group.name}
                color={group.color}
                count={group.events.length + group.polygons.length}
                collapsed={isCollapsed}
                onToggle={() => setCollapsed(c => ({ ...c, [group.key]: !c[group.key] }))}
                onRename={name => handleRenameGroup(group.key, name)}
              />
            )}
            {!isCollapsed && (
              <div className={showHeader ? "pl-4 space-y-0.5" : "space-y-0.5"}>
                {group.events.map(event => (
                  <EventRow key={event.id} event={event} />
                ))}
                {group.polygons.map(polygon => {
  const categoryLabel =
    POLYGON_CATEGORY_BY_ID[polygon.category]?.label || polygon.category;

  return (
    <div
      key={`polygon-${polygon.id}`}
      className="flex items-center justify-between px-2 py-1.5 rounded-lg border border-transparent hover:bg-gray-50 hover:border-gray-200 transition-colors"
    >
      <div className="flex items-center gap-2 min-w-0">
        <div
          className="w-3 h-3 rounded-sm flex-shrink-0"
          style={{ backgroundColor: polygon.color }}
        />

        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium text-gray-900 truncate">
            {polygon.title}
          </p>
          <p className="text-[10px] text-gray-400">
            {categoryLabel}
            {polygon.source ? ` · ${polygon.source}` : ""}
          </p>
        </div>
      </div>

      <button
        onClick={() => onRemovePolygon?.(polygon.id)}
        className="p-1 rounded hover:bg-red-100 transition-colors flex-shrink-0"
        title="Remove Polygon"
      >
        <Trash2 className="w-3.5 h-3.5 text-red-400 hover:text-red-600" />
      </button>
    </div>
  );
})}
              </div>
            )}
          </div>
        );
      })}

      {/* -- Orphan notes (no parent pin) -- */}
      {orphanNotes.length > 0 && (
        <div className="mt-2 pt-2 border-t border-gray-100">
          <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-1">
            Notes
          </p>
          {orphanNotes.map(note => (
            <NoteRow key={note.id} note={note} onSelectNote={onSelectNote} />
          ))}
        </div>
      )}



            {/* ── Weather tracks ── */}
      {Object.keys(weatherTracks).length > 0 && (
        <div className="mt-2 pt-2 border-t border-gray-100">
          <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-1">
            Weather Tracks
          </p>
          <div className="flex flex-col gap-0.5">
            {Object.entries(weatherTracks).map(([trackKey, trackData]) => {
              const isHidden = hiddenWeatherTrackKeys.has(trackKey);
              return (
                <div key={trackKey}
                  className="flex items-center justify-between px-2 py-1 rounded-lg hover:bg-gray-50 transition-colors">
                  <div className="flex items-center gap-2 min-w-0">
                    <Cloud className="w-2.5 h-2.5 flex-shrink-0 text-cyan-400" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-700 truncate">{trackData.label}</p>
                      {trackData.loading && (
                        <p className="text-[10px] text-cyan-500">
                          {trackData.progress?.loaded ?? 0}/{trackData.progress?.total ?? 25} points
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0 ml-2">
                    {trackData.loading ? (
                      <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                    ) : (
                      <>
                        <button
                          onClick={() => onWeatherTrackToggleVisible?.(trackKey)}
                          className="p-1 rounded hover:bg-gray-200 transition-colors"
                          title={isHidden ? "Show contours" : "Hide contours"}
                        >
                          {isHidden
                            ? <EyeOff className="w-3.5 h-3.5 text-gray-400" />
                            : <Eye    className="w-3.5 h-3.5 text-gray-600" />
                          }
                        </button>
                        <button
                          onClick={() => onWeatherTrackRemove?.(trackKey)}
                          className="p-1 rounded hover:bg-red-100 transition-colors"
                          title="Remove track">
                          <Trash2 className="w-3 h-3 text-gray-300 hover:text-red-400" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Edit pin modal */}
      {editingEvent && (
        <EditPinModal
          event={editingEvent}
          groups={groups}
          onSave={async (id, data) => { await onEditEvent(id, data); }}
          onClose={() => setEditingEvent(null)}
          pickingLocation={pickingLocation}
          onStartPickLocation={onStartPickLocation}
        />
      )}
    </div>
  );
}
