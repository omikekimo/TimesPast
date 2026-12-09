import React, { useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

import { X, ExternalLink, Calendar, MapPin, Plus, Grab, ChevronLeft, ChevronRight, Unlink, Maximize2, Pencil, BookmarkPlus, Pin } from "lucide-react";
import { motion } from "framer-motion";
import { formatPinDate, migrateLegacyPin } from "@/lib/dateUtils";
import ImageViewer, { isImageUrl } from "@/components/ui/ImageViewer";
import { getPinGroupId, resolvePinGroup } from "@/lib/dataModel";




// Migrate old wikipedia_url to links array
function getLinks(event) {
  if (event.links?.length) return event.links;
  if (event.wikipedia_url) return [{ label: 'Wikipedia', url: event.wikipedia_url }];
  return [];
}

export default function DataDetails({
  event,
  allEvents = [],
  notes = [],
  groups = [],
  onClose,
  onAddToComparison,
  onNavigate,
  onEditEvent,
  onOpenEdit,
  onAddNote,
  onViewNote,
  onPinNote,
  className,
}) {
  const [showGroupEditor, setShowGroupEditor]         = useState(false);
  const [viewingImage, setViewingImage]               = useState(false);


  const migrated = migrateLegacyPin(event);
  const links    = getLinks(event);

  // Group navigation
    // Canonical Pin / Group relationship
  const eventGroupId = getPinGroupId(event);
  const eventGroup = resolvePinGroup(event, groups);

  const groupEvents = eventGroupId
    ? allEvents
        .filter(e => getPinGroupId(e) === eventGroupId)
        .sort((a, b) => a.year - b.year)
    : [];

  const groupIdx = groupEvents.findIndex(e => e.id === event.id);
  const prevEvent = groupIdx > 0 ? groupEvents[groupIdx - 1] : null;
  const nextEvent = groupIdx < groupEvents.length - 1
    ? groupEvents[groupIdx + 1]
    : null;

  // Include registered Groups and legacy Group relationships.
  const allGroups = [...new Set([
    ...groups.map(g => g.id),
    ...allEvents.map(getPinGroupId).filter(Boolean),
  ])];

  const attachedNotes = notes.filter(n => n.parent_pin_id === event.id);

  // Notes still use their legacy Group fields; their migration comes later.
  const groupNotes = eventGroupId
    ? notes.filter(
        n => n.search_group === eventGroupId && n.parent_pin_id !== event.id
      )
    : [];

  const handleRemoveFromGroup = () => {
    onEditEvent(event.id, {
      group_id: null,
      search_group: null,
      search_color: null,
    });
  };

  const handleJoinGroup = (groupId) => {
    onEditEvent(event.id, {
      group_id: groupId,
      search_group: null,
      search_color: null,
    });

    setShowGroupEditor(false);
  };

  return (
    <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className={className}>
      <Card className="w-96 max-h-[85vh] overflow-y-auto elegant-shadow bg-white border-0 dark:bg-gray-800">
        <CardHeader className="pb-3 drag-handle">
          <div className="flex items-start justify-between">
            <div className="flex-1 pr-2">
              <h3 className="font-bold text-xl text-gray-900 dark:text-gray-100 leading-tight mb-2">
                {event.title}
              </h3>
                           <div className="flex items-center gap-2 flex-wrap">
                {event.search_color && (
                  <span className="w-3 h-3 rounded-full flex-shrink-0 border border-white shadow-sm"
                    style={{ backgroundColor: event.search_color }} title="Timeline group" />
                )}

                {onOpenEdit && (
  <Button
    variant="outline"
    size="sm"
    className="text-xs h-7 px-2 gap-1"
    onClick={() => onOpenEdit(event)}
  >
    <Pencil className="w-3 h-3" /> Edit
  </Button>
)}

              </div>
            </div>
            <div className="flex items-center">
              <Button variant="ghost" size="icon" onClick={onClose} className="text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </Button>
              <Grab className="w-4 h-4 text-gray-400 ml-2" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">

          {/* ── Image ── */}
          {event.image_url && (
            <div className="relative group rounded-lg overflow-hidden border border-gray-100">
              <img
                src={event.image_url}
                alt={event.title}
                style={{ width: '100%', maxHeight: 180, objectFit: 'cover' }}
              />
              <button
                onClick={() => setViewingImage(true)}
                className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center"
              >
                <Maximize2 className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lg" />
              </button>
            </div>
          )}

          {/* Image viewer */}
          {viewingImage && event.image_url && (
            <ImageViewer
              imageUrl={event.image_url}
              title={event.title}
              onClose={() => setViewingImage(false)}
            />
          )}

          {/* ── Date + location ── */}
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-gray-500 flex-shrink-0" />
              <span className="text-gray-700">{formatPinDate(migrated.date)}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-gray-500 flex-shrink-0" />
              <span className="text-gray-700">{event.latitude?.toFixed(2)}, {event.longitude?.toFixed(2)}</span>
            </div>
          </div>

          {/* ── Description ── */}
          {event.description && (
            <div>
              <h4 className="font-semibold text-gray-900 mb-2 text-sm">Description</h4>
              <p className="text-gray-700 text-sm leading-relaxed">{event.description}</p>
            </div>
          )}

          {/* ── Source ── */}
          <div>
            <h4 className="font-semibold text-gray-900 mb-1 text-sm">Source</h4>
            <p className="text-gray-600 text-sm">{event.source || "Historical database"}</p>
          </div>

          {/* ── Links ── */}
          {links.length > 0 && (
            <div>
              <h4 className="font-semibold text-gray-900 mb-2 text-sm">Links</h4>
              <div className="space-y-1.5">
                {links.map((link, i) => (
                  <a key={i} href={link.url} target="_blank" rel="noreferrer"
                    className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 hover:underline">
                    <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                    {link.label || link.url}
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* ── Timeline group navigation ── */}
          {groupEvents.length > 0 && (
            <div className="border border-gray-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Timeline Group ({groupIdx + 1} / {groupEvents.length})
                </span>
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: eventGroup?.color || "#6b7280" }} />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 text-xs"
                  disabled={!prevEvent} onClick={() => prevEvent && onNavigate(prevEvent)}>
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                  {prevEvent ? (prevEvent.year < 0 ? `${Math.abs(prevEvent.year)} BCE` : prevEvent.year) : "—"}
                </Button>
                <Button variant="outline" size="sm" className="flex-1 text-xs"
                  disabled={!nextEvent} onClick={() => nextEvent && onNavigate(nextEvent)}>
                  {nextEvent ? (nextEvent.year < 0 ? `${Math.abs(nextEvent.year)} BCE` : nextEvent.year) : "—"}
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
              <div className="max-h-28 overflow-y-auto space-y-0.5 mt-1">
                {groupEvents.map((ge, i) => (
                  <button key={ge.id} onClick={() => ge.id !== event.id && onNavigate(ge)}
                    className={`w-full text-left text-xs px-2 py-1 rounded transition-colors ${
                      ge.id === event.id
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "hover:bg-gray-100 text-gray-600"
                    }`}>
                    {i + 1}. {ge.title} ({ge.year < 0 ? `${Math.abs(ge.year)} BCE` : ge.year})
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ── Connections (group) editor ── */}
          {onEditEvent && (
            <div className="border border-dashed border-gray-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Connections</span>
                <button className="text-xs text-blue-500 hover:text-blue-700"
                  onClick={() => setShowGroupEditor(v => !v)}>
                  {showGroupEditor ? "done" : "edit"}
                </button>
              </div>
              {!showGroupEditor ? (
                <p className="text-xs text-gray-400">
                  {eventGroupId
                    ? `In timeline group · ${groupEvents.length} pin${groupEvents.length !== 1 ? "s" : ""}`
                    : "Not in any timeline group"}
                </p>
              ) : (
                <div className="space-y-2">
                  {eventGroupId && (
                    <button onClick={handleRemoveFromGroup}
                      className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-700 w-full">
                      <Unlink className="w-3.5 h-3.5" /> Remove from timeline group
                    </button>
                  )}
                  {allGroups.filter(g => g !== eventGroupId).length > 0 && (
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Join a timeline group:</p>
                      <div className="space-y-1 max-h-32 overflow-y-auto">

                        {allGroups.filter(g => g !== eventGroupId).map(gid => {
                          const representativePin = allEvents.find(
                          e => getPinGroupId(e) === gid
                        );

  const group = groups.find(g => g.id === gid)
    || resolvePinGroup(representativePin, groups);

  const count = allEvents.filter(
    e => getPinGroupId(e) === gid
  ).length;

  return (
    <button key={gid} onClick={() => handleJoinGroup(gid)}
      className="flex items-center gap-2 w-full text-left text-xs px-2 py-1 rounded hover:bg-gray-100">
      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0"
        style={{ backgroundColor: group?.color || "#6b7280" }} />
      <span className="truncate text-gray-700">{group?.name || gid}</span>
      <span className="ml-auto text-gray-400 flex-shrink-0">{count} pins</span>
    </button>
  );
})}

                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

                    {/* ── Attached notes ── */}
          {attachedNotes.length > 0 && (
            <div className="border border-blue-100 rounded-lg p-3 space-y-2">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                Attached Notes ({attachedNotes.length})
              </span>
              <div className="space-y-1.5">
                {attachedNotes.map(note => (
                  <div key={note.id} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                      style={{ backgroundColor: note.search_color || '#6b7280' }} />
                    <span className="text-xs text-gray-700 flex-1 truncate">{note.title}</span>
                    <span className="text-xs text-gray-400 flex-shrink-0">{note.rows?.length ?? 0} results</span>
                    {onViewNote && (
                      <button onClick={() => onViewNote(note)}
                        className="text-xs text-blue-600 hover:text-blue-800 flex-shrink-0">
                        View
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Group notes (unattached) ── */}
          {groupNotes.length > 0 && (
            <div className="border border-dashed border-gray-200 rounded-lg p-3 space-y-2">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                Notes in Group (unattached)
              </span>
              <div className="space-y-1.5">
                {groupNotes.map(note => (
                  <div key={note.id} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                      style={{ backgroundColor: note.search_color || '#6b7280' }} />
                    <span className="text-xs text-gray-500 flex-1 truncate">{note.title}</span>
                    <span className="text-xs text-gray-400 flex-shrink-0">{note.rows?.length ?? 0} results</span>
                    {onViewNote && (
                      <button onClick={() => onViewNote(note)}
                        className="text-xs text-blue-600 hover:text-blue-800 flex-shrink-0">
                        View
                      </button>
                    )}
                    {onPinNote && (
                      <button onClick={() => onPinNote(note.id, event.id)}
                        title="Attach this note to the current pin"
                        className="text-gray-400 hover:text-blue-600 flex-shrink-0">
                        <Pin className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

                   {/* ── Actions ── */}
          <div className="space-y-2 pt-2 border-t border-gray-100">
            {onAddNote && (
  <Button
    variant="outline"
    className="w-full border-blue-200 text-blue-600 hover:bg-blue-50"
    onClick={() => onAddNote(event)}
  >
    <BookmarkPlus className="w-4 h-4 mr-2" /> Add Note
  </Button>
)}
            <Button onClick={() => onAddToComparison(event)} className="w-full bg-blue-600 hover:bg-blue-700 text-white">
              <Plus className="w-4 h-4 mr-2" /> Add to Comparison
            </Button>
          </div>

        </CardContent>
      </Card>

    </motion.div>
  );
}
