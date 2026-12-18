import React, { useState, useRef } from "react";
import { Download, Upload, Search, ChevronUp, ChevronDown, Pencil, Check, X, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPinDate, dateToCsvTimeString } from '@/lib/dateUtils';

import {
  CSV_COLUMNS,
  parseCSVFile,
  buildFullCSV,
} from '@/lib/csvUtils';

import {
  PIN_CATEGORIES,
  PIN_SIGNIFICANCE_LEVELS,
} from '@/lib/dataModel';

// ── Spreadsheet columns ─────────────────────────────────────────────────────

const HUMAN_COLUMNS = CSV_COLUMNS.map(column => ({
  ...column,

  // Display labels can be friendlier than the actual CSV headers.
  label: column.key === 'group_id'
    ? 'Group'
    : column.key === 'links'
      ? 'Links'
      : column.label,

  format: column.key === 'date'
    ? value => value ? formatPinDate(value) : ''
    : null,
}));


// ── Editable columns ─────────────────────────────────────────────────────────

const EDITABLE_COLUMNS = [
  'title',
  'category',
  'significance',
  'description',
  'latitude',
  'longitude',
];

const CATEGORIES = PIN_CATEGORIES.map(category => category.id);
const SIGNIFICANCES = PIN_SIGNIFICANCE_LEVELS;

// ── Main component ────────────────────────────────────────────────────────────
export default function DataSpreadsheetPanel({
  pins = [],
  allPins,
  notes = [],
  allNotes,
  groups = [],
  onImportEvents,
  onImportNotes,
  onEditEvent,
}) {
  const pinsForExport = allPins ?? pins;
  const notesForExport = allNotes ?? notes;
  const [sortKey, setSortKey] = useState("date");
  const [sortDir, setSortDir] = useState(1);
  const [filter, setFilter]   = useState("");
  const [editable, setEditable]     = useState(false);
  const [editCell, setEditCell]     = useState(null);
  const [editValue, setEditValue]   = useState("");
  const fileRef = useRef();

    const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir(direction => -direction);
    } else {
      setSortKey(key);
      setSortDir(1);
    }
  };

  const groupById = new Map(
    groups.map(group => [group.id, group])
  );

  const displayed = [...pins]
    .filter(pin => {
      if (!filter) return true;

      const matchesPin = Object.values(pin).some(value =>
        String(value).toLowerCase().includes(filter.toLowerCase())
      );

      const groupName = groupById.get(pin.group_id)?.name || '';

      return matchesPin ||
        groupName.toLowerCase().includes(filter.toLowerCase());
    })
    .sort((a, b) => {
      const groupA = groupById.get(a.group_id)?.name || '';
      const groupB = groupById.get(b.group_id)?.name || '';

      if (groupA < groupB) return -1;
      if (groupA > groupB) return 1;

      if (sortKey === 'date' || sortKey === 'year') {
        return ((a.year ?? 0) - (b.year ?? 0)) * sortDir;
      }

      const valueA = sortKey === 'group_id'
        ? groupA
        : (a[sortKey] ?? '');

      const valueB = sortKey === 'group_id'
        ? groupB
        : (b[sortKey] ?? '');

      if (valueA < valueB) return -sortDir;
      if (valueA > valueB) return sortDir;

      return (a.year ?? 0) - (b.year ?? 0);
    });

   // ── Export ────────────────────────────────────────────────────────────────

  const handleExportCSV = () => {
    const defaultName =
      `timespast-pins-${new Date().toISOString().split('T')[0]}`;

    const fileName = window.prompt(
      'Name your export file:',
      defaultName
    );

    if (!fileName?.trim()) return;

    const full = buildFullCSV(
      pinsForExport,
      notesForExport,
      groups
    );

    const blob = new Blob(
      [full],
      { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');

    anchor.href = url;
    anchor.download = `${fileName.trim()}.csv`;
    anchor.click();

    URL.revokeObjectURL(url);
  };

   // ── Import ────────────────────────────────────────────────────────────────

  const handleImportCSV = (e) => {
    const file = e.target.files[0];

    if (!file) return;

    const fileName = file.name.replace(/\.csv$/i, '');
    const reader = new FileReader();

    reader.onload = (ev) => {
      try {
        const parsed = parseCSVFile(ev.target.result);

        const importResult = (
          (parsed.pinRows.length > 0 || parsed.groups.length > 0) &&
          onImportEvents
        )
          ? onImportEvents(
              parsed.pinRows,
              fileName,
              parsed.groups
            )
          : null;

        if (importResult?.failed) return;

        if (parsed.notes.length > 0 && onImportNotes) {
          const idMap = importResult?.idMap || {};

          const remappedNotes = parsed.notes.map(note => {
            const newParentId = note.parent_pin_id
              ? idMap[note.parent_pin_id]
              : null;

            return newParentId
              ? { ...note, parent_pin_id: newParentId }
              : note;
          });

          onImportNotes(
            remappedNotes,
            importResult?.importedPins ?? []
          );
        }

      } catch (err) {
        console.error('[CSV import] Could not read file:', err);
        window.alert(`CSV import failed: ${err.message}`);
      }
    };

    reader.readAsText(file);
    e.target.value = '';
  };

  // ── Cell editing ──────────────────────────────────────────────────────────
  const startEdit = (event, key) => {
    if (!editable || !EDITABLE_COLUMNS.includes(key)) return;
    setEditCell({ eventId: event.id, key });
    setEditValue(String(event[key] ?? ""));
  };

  const commitEdit = async () => {
    if (!editCell || !onEditEvent) { setEditCell(null); return; }
    const { eventId, key } = editCell;
    let val = editValue;
    if (key === "latitude" || key === "longitude") val = parseFloat(val);
    await onEditEvent(eventId, { [key]: val });
    setEditCell(null);
  };

  const cancelEdit = () => setEditCell(null);

  const SortIcon = ({ col }) => {
    if (sortKey !== col) return <ChevronUp className="w-3 h-3 opacity-20" />;
    return sortDir === 1 ? <ChevronUp className="w-3 h-3 text-blue-500" /> : <ChevronDown className="w-3 h-3 text-blue-500" />;
  };

  return (
    <div className="flex flex-col gap-2 h-full">

      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
        <div className="relative flex-1 min-w-[120px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text" placeholder="Filter Data…" value={filter}
            onChange={e => setFilter(e.target.value)}
            className="w-full pl-7 pr-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-400"
          />
        </div>
        <button
          onClick={() => { setEditable(v => !v); setEditCell(null); }}
          className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium transition-colors ${
            editable ? "bg-amber-500 text-white border-amber-500" : "bg-white text-gray-600 border-gray-300 hover:border-amber-400"
          }`}
          title={editable ? "Disable editing" : "Enable editing — click any cell to edit"}
        >
          <Pencil className="w-3 h-3" />
          {editable ? "Editing ON" : "Edit"}
        </button>
        <Button variant="outline" size="sm" onClick={handleExportCSV} className="h-7 text-xs gap-1 px-2">
          <Upload className="w-3.5 h-3.5" /> Export
        </Button>
        <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} className="h-7 text-xs gap-1 px-2">
          <Download className="w-3.5 h-3.5" /> Import
        </Button>
        <input ref={fileRef} type="file" accept=".csv" onChange={handleImportCSV} className="hidden" />
      </div>

      {/* ── Events table ── */}
      <div className="overflow-auto flex-1 border border-gray-200 rounded-lg">
        <table className="text-xs w-full min-w-max border-collapse">
          <thead className="sticky top-0 bg-gray-50 z-10">
            <tr>
              {HUMAN_COLUMNS.map((col, i) => (
                <th key={col.key}
                  onClick={() => handleSort(col.key)}
                  className={`px-3 py-2 text-left font-semibold text-gray-600 whitespace-nowrap cursor-pointer select-none hover:bg-gray-100 border-b border-gray-200 ${
                    i >= 8 ? "text-gray-400 font-normal italic" : ""
                  }`}
                >
                  <span className="flex items-center gap-1">
                    {col.label}
                    <SortIcon col={col.key} />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayed.length === 0 ? (
              <tr>
                <td colSpan={HUMAN_COLUMNS.length} className="text-center py-8 text-gray-400">
                  No data to display
                </td>
              </tr>
            ) : (
              displayed.map((event, idx) => {
                const group = groupById.get(event.group_id) || null;

const previousGroupId = idx > 0
  ? displayed[idx - 1].group_id
  : null;

const showSeparator = group && group.id !== previousGroupId;

                return (
                  <React.Fragment key={event.id}>
                    {showSeparator && (
                      <tr>
                        <td colSpan={HUMAN_COLUMNS.length} className="px-3 py-1 bg-blue-50 border-y border-blue-200">
                          <div className="flex items-center gap-2">
                            {group?.color && (
  <span
    className="w-2.5 h-2.5 rounded-full flex-shrink-0 inline-block"
    style={{ backgroundColor: group.color }}
  />
)}
<span className="text-[10px] font-semibold text-blue-700 uppercase tracking-wider">
  {group.name}
</span>
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr className={`${idx % 2 === 0 ? "bg-white" : "bg-gray-50"} ${editable ? "hover:bg-blue-50/40" : ""}`}>
                      {HUMAN_COLUMNS.map((col, i) => {
                        const raw = event[col.key];

const display = col.key === 'group_id'
  ? (groupById.get(raw)?.name ?? '')
  : col.key === 'dateTime'
    ? dateToCsvTimeString(event.date)
    : col.key === 'links'
      ? (event.links || []).map(link => link.label || link.url).join(', ')
      : col.format
        ? col.format(raw)
        : (raw ?? '');
                        const isEditing = editCell?.eventId === event.id && editCell?.key === col.key;
                        const canEdit   = editable && EDITABLE_COLUMNS.includes(col.key);

                        if (isEditing) {
                          return (
                            <td key={col.key} className="px-1 py-0.5 border-b border-blue-200 bg-blue-50 min-w-[120px]">
                              {col.key === "category" ? (
                                <select autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} onBlur={commitEdit}
                                  className="w-full border border-blue-400 rounded px-1 py-0.5 text-xs focus:outline-none bg-white">
                                  {CATEGORIES.map(c => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
                                </select>
                              ) : col.key === "significance" ? (
                                <select autoFocus value={editValue} onChange={e => setEditValue(e.target.value)} onBlur={commitEdit}
                                  className="w-full border border-blue-400 rounded px-1 py-0.5 text-xs focus:outline-none bg-white">
                                  {SIGNIFICANCES.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <input autoFocus value={editValue} onChange={e => setEditValue(e.target.value)}
                                    onKeyDown={e => { if (e.key === "Enter") commitEdit(); if (e.key === "Escape") cancelEdit(); }}
                                    className="flex-1 border border-blue-400 rounded px-1 py-0.5 text-xs focus:outline-none min-w-0"
                                    type={["latitude","longitude"].includes(col.key) ? "number" : "text"}
                                    step="any"
                                  />
                                  <button onClick={commitEdit} className="text-green-600 hover:text-green-700"><Check className="w-3 h-3" /></button>
                                  <button onClick={cancelEdit} className="text-gray-400 hover:text-gray-600"><X className="w-3 h-3" /></button>
                                </div>
                              )}
                            </td>
                          );
                        }

                        return (
                          <td key={col.key}
                            onClick={() => startEdit(event, col.key)}
                            className={`px-3 py-1.5 border-b border-gray-100 max-w-[220px] truncate ${
                              i >= 8 ? "text-gray-400 italic" : "text-gray-800"
                            } ${col.key === "title" ? "font-medium" : ""} ${canEdit ? "cursor-pointer hover:bg-blue-100/60" : ""}`}
                            title={canEdit ? `Click to edit: ${String(display)}` : String(display)}
                          >
                            {col.key === 'links' && Array.isArray(event.links) ? (
  <span>
    {event.links.map((link, linkIndex) => (
      link?.url ? (
        <React.Fragment key={linkIndex}>
          {linkIndex > 0 && ' · '}
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="text-blue-500 hover:underline"
          >
            {link.label || link.url}
          </a>
        </React.Fragment>
      ) : null
    ))}
  </span>
) : col.key === 'date' ? (
  formatPinDate(event.date) || String(display)
) : String(display)}
                          </td>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ── Notes section ── */}
      {notes.length > 0 && (
        <div className="flex-shrink-0 border border-gray-200 rounded-lg overflow-hidden">
          <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-200 flex items-center gap-2">
            <StickyNote className="w-3.5 h-3.5 text-gray-400" />
            <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
              Notes ({notes.length})
            </span>
          </div>
          <div className="max-h-28 overflow-y-auto">
            {notes.map(note => (
              <div key={note.id} className="flex items-center gap-3 px-3 py-2 border-b border-gray-100 last:border-0">
                {note.search_color && (
                  <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
                    style={{ backgroundColor: note.search_color }} />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-800 truncate">{note.title}</p>
                  <p className="text-[10px] text-gray-400">{note.entity_label} · {note.rows?.length || 0} result(s)</p>
                </div>
                {note.parent_pin_id && (
                  <span className="text-[10px] text-blue-400 flex-shrink-0">↳ attached</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="text-[10px] text-gray-400 text-right flex-shrink-0">
        {displayed.length} of {pins.length} pins · {notes.length} note{notes.length !== 1 ? 's' : ''}
      </div>
    </div>
  );
}
