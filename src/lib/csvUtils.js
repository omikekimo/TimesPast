import {
  csvStringToDate,
  datePartToYear,
  dateToCsvString,
  dateToCsvTimeString,
} from './dateUtils';

import {
  PIN_CATEGORY_BY_ID,
  PIN_LOCATION_STATUSES,
  PIN_SIGNIFICANCE_LEVELS,
  createGroupRecord,
  validateGroupRecord,
} from './dataModel';

const GROUP_ROW = '##GROUP##';
const NOTE_START = '##NOTE_START##';
const NOTE_END = '##NOTE_END##';


// ── Canonical CSV columns ────────────────────────────────────────────────────

export const CSV_COLUMNS = [
  { key: 'title',           label: 'Title' },
  { key: 'date',            label: 'Date' },
  { key: 'dateTime',        label: 'Time' },
  { key: 'year',            label: 'Year' },
  { key: 'category',        label: 'Category' },
  { key: 'significance',    label: 'Significance' },
  { key: 'description',     label: 'Description' },
  { key: 'links',           label: 'Links (JSON)' },
  { key: 'image_url',       label: 'Image URL' },
  { key: 'source',          label: 'Source' },
  { key: 'group_id',        label: 'Group ID' },
  { key: 'latitude',        label: 'Latitude' },
  { key: 'longitude',       label: 'Longitude' },
  { key: 'id',              label: 'ID (internal)' },
  { key: 'source_query',    label: 'Source Query' },
  { key: 'location_status', label: 'Location Status' },
];


// ── General CSV parsing ──────────────────────────────────────────────────────
//
// Parses complete CSV records rather than individual lines.
// This permits quoted fields to contain commas and line breaks.

function parseCSVRecords(text) {
  const records = [];

  let record = [];
  let field = '';
  let insideQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];

    if (character === '"') {
      if (insideQuotes && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        insideQuotes = !insideQuotes;
      }

    } else if (character === ',' && !insideQuotes) {
      record.push(field);
      field = '';

    } else if (
      (character === '\n' || character === '\r') &&
      !insideQuotes
    ) {
      if (character === '\r' && text[i + 1] === '\n') {
        i += 1;
      }

      record.push(field);
      records.push(record);

      record = [];
      field = '';

    } else {
      field += character;
    }
  }

  if (insideQuotes) {
    throw new Error('CSV contains an unterminated quoted field.');
  }

  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}


// ── Group parsing ────────────────────────────────────────────────────────────

function parseGroupRecords(records) {
  const groups = [];
  const groupIds = new Set();

  for (const row of records) {
    if (row[0] !== GROUP_ROW) continue;

    const group = createGroupRecord({
      id: row[1],
      name: row[2],
      color: row[3],
    });

    const errors = validateGroupRecord(group);

    if (errors.length > 0) {
      throw new Error(
        `Invalid Group record: ${errors.join(' ')}`
      );
    }

    if (groupIds.has(group.id)) {
      throw new Error(`Duplicate Group ID in CSV: ${group.id}`);
    }

    groupIds.add(group.id);
    groups.push(group);
  }

  return groups;
}


// ── Note parsing ─────────────────────────────────────────────────────────────
//
// Notes retain their current extended block structure.
// Their own data model will be reviewed separately.

function parseNoteRecords(records) {
  const notes = [];

  for (let i = 0; i < records.length; i += 1) {
    const header = records[i];

    if (header[0] !== NOTE_START) continue;

    const [
      ,
      title,
      entityLabel,
      parentPinId,
      searchGroup,
      searchColor,
      createdAt,
    ] = header;

    i += 1;

    // Skip the Note binding column header.
    if (records[i]?.[0] === 'RowIndex') {
      i += 1;
    }

    const bindingMap = {};

    while (i < records.length && records[i][0] !== NOTE_END) {
      const [rowIndexValue, key, label, value, type] = records[i];

      const rowIndex = Number.parseInt(rowIndexValue, 10);

      if (Number.isInteger(rowIndex) && key) {
        if (!bindingMap[rowIndex]) {
          bindingMap[rowIndex] = {};
        }

        bindingMap[rowIndex][key] = {
          type: type || 'literal',
          value: value ?? '',
        };

        if (label) {
          bindingMap[rowIndex][`${key}Label`] = {
            type: 'literal',
            value: label,
          };
        }
      }

      i += 1;
    }

    notes.push({
      id: `note_imported_${Date.now()}_${notes.length}`,
      type: 'note',
      title: title || '',
      entity_label: entityLabel || '',
      parent_pin_id: parentPinId || null,
      search_group: searchGroup || null,
      search_color: searchColor || null,
      created_at: createdAt || new Date().toISOString(),
      rows: Object.keys(bindingMap)
        .sort((a, b) => Number(a) - Number(b))
        .map(key => bindingMap[key]),
      latitude: 0,
      longitude: 0,
    });
  }

  return notes;
}


// ── CSV document parsing ─────────────────────────────────────────────────────
//
// Returns the Pin rows, Group records and Notes from one complete CSV file.
//
// This function does not create application state or commit Pins.

export function parseCSVFile(text) {
  if (typeof text !== 'string') {
    throw new TypeError('CSV content must be supplied as text.');
  }

  const cleanText = text.replace(/^\uFEFF/, '');
  const records = parseCSVRecords(cleanText);

  const headerIndex = records.findIndex(row =>
    row[0]?.trim() === 'Title' &&
    row.includes('Group ID')
  );

  if (headerIndex === -1) {
    throw new Error(
      'CSV does not contain the canonical TimesPast Pin header.'
    );
  }

  const headers = records[headerIndex].map(value => value.trim());

  const columnByLabel = new Map(
    CSV_COLUMNS.map(column => [column.label, column.key])
  );

  const pinRows = [];

  for (let i = headerIndex + 1; i < records.length; i += 1) {
    const row = records[i];

    // Pin records precede the Group and Note metadata sections.
    if (
      row[0] === GROUP_ROW ||
      row[0] === NOTE_START
    ) {
      break;
    }

    if (row.every(value => value === '')) continue;

    const pinRow = {};

    headers.forEach((header, index) => {
      const key = columnByLabel.get(header);

      if (key) {
        pinRow[key] = row[index] ?? '';
      }
    });

    if (String(pinRow.title ?? '').trim()) {
      pinRows.push(pinRow);
    }
  }

  return {
    pinRows,
    groups: parseGroupRecords(records),
    notes: parseNoteRecords(records),
  };
}


// ── CSV value conversion ─────────────────────────────────────────────────────

function parseNullableNumber(value, fieldName) {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ''
  ) {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    throw new Error(`Invalid ${fieldName}: "${value}"`);
  }

  return number;
}


function parseLinks(value) {
  if (value == null || String(value).trim() === '') {
    return [];
  }

  let links;

  try {
    links = JSON.parse(String(value));
  } catch {
    throw new Error('The Links (JSON) column contains invalid JSON.');
  }

  if (!Array.isArray(links)) {
    throw new Error('The Links (JSON) column must contain an array.');
  }

  for (const link of links) {
    if (
      !link ||
      typeof link !== 'object' ||
      Array.isArray(link) ||
      typeof link.label !== 'string' ||
      typeof link.url !== 'string' ||
      !link.url.trim()
    ) {
      throw new Error('The Links (JSON) column contains an invalid link.');
    }
  }

  return links;
}


// ── CSV rows → clean Pin drafts ──────────────────────────────────────────────

export function csvRowsToPinDrafts(
  rows,
  { groups = [] } = {}
) {
  if (!Array.isArray(rows)) {
    throw new TypeError('CSV Pin rows must be supplied as an array.');
  }

  if (!Array.isArray(groups)) {
    throw new TypeError('CSV Groups must be supplied as an array.');
  }

  const groupIds = new Set();

  for (const suppliedGroup of groups) {
    const errors = validateGroupRecord(suppliedGroup);

    if (errors.length > 0) {
      throw new Error(`Invalid imported Group: ${errors.join(' ')}`);
    }

    if (groupIds.has(suppliedGroup.id)) {
      throw new Error(`Duplicate Group ID: ${suppliedGroup.id}`);
    }

    groupIds.add(suppliedGroup.id);
  }

  const sourceIds = new Set();
  const drafts = [];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];

    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new TypeError(`CSV Pin row ${index + 1} is invalid.`);
    }

    const title = String(row.title ?? '').trim();

    if (!title) {
      throw new Error(`CSV Pin row ${index + 1} has no title.`);
    }

    const category = String(row.category ?? '').trim();

    if (!PIN_CATEGORY_BY_ID[category]) {
      throw new Error(
        `CSV Pin "${title}" has an unknown category: "${category}".`
      );
    }

    const significance = String(row.significance ?? '').trim();

    if (!PIN_SIGNIFICANCE_LEVELS.includes(significance)) {
      throw new Error(
        `CSV Pin "${title}" has an invalid significance: "${significance}".`
      );
    }

    const groupId = String(row.group_id ?? '').trim() || null;

    if (groupId && !groupIds.has(groupId)) {
      throw new Error(
        `CSV Pin "${title}" refers to Group "${groupId}", but that Group is not in the file.`
      );
    }

    const dateText = String(row.date ?? '').trim();
    const timeText = String(row.dateTime ?? '').trim();

    const date = dateText
      ? csvStringToDate(dateText, timeText)
      : null;

    if (dateText && !date) {
      throw new Error(
        `CSV Pin "${title}" has an invalid date: "${dateText}".`
      );
    }

    const suppliedYear = String(row.year ?? '').trim();
    const numericYear = suppliedYear === ''
      ? null
      : Number(suppliedYear);

    const year = date
      ? datePartToYear(date.start)
      : numericYear;

    if (!Number.isInteger(year)) {
      throw new Error(
        `CSV Pin "${title}" needs a valid integer Year or a valid Date.`
      );
    }

    let latitude = parseNullableNumber(row.latitude, 'latitude');
    let longitude = parseNullableNumber(row.longitude, 'longitude');

    // An incomplete pair remains unresolved. It is not a valid location.
    if (latitude === null || longitude === null) {
      latitude = null;
      longitude = null;
    } else if (
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180
    ) {
      throw new Error(
        `CSV Pin "${title}" has coordinates outside geographical bounds.`
      );
    }

    const locationStatus = String(
      row.location_status ?? 'unknown'
    ).trim() || 'unknown';

    if (!PIN_LOCATION_STATUSES.includes(locationStatus)) {
      throw new Error(
        `CSV Pin "${title}" has an invalid location status: "${locationStatus}".`
      );
    }

    const sourceId = String(row.id ?? '').trim() || null;

    if (sourceId && sourceIds.has(sourceId)) {
      throw new Error(`Duplicate Pin ID in CSV: ${sourceId}`);
    }

    if (sourceId) sourceIds.add(sourceId);

    drafts.push({
      title,
      year,
      date,

      latitude,
      longitude,

      category,
      significance,

      description: String(row.description ?? ''),
      source: String(row.source ?? '').trim() || null,

      links: parseLinks(row.links),
      image_url: String(row.image_url ?? '').trim() || null,

      group_id: groupId,
      source_query: String(row.source_query ?? '').trim() || null,
      location_status: locationStatus,

      // Temporary import reference, removed before committing the Pin.
      __csv_source_id: sourceId,
    });
  }

  return { drafts };
}


// ── CSV value escaping ───────────────────────────────────────────────────────

export function toCSVValue(value) {
  if (value == null) return '';

  const text = String(value);

  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}


// ── Pin export ───────────────────────────────────────────────────────────────

export function pinsToCSV(pins) {
  if (!Array.isArray(pins)) {
    throw new TypeError('Pins must be supplied as an array.');
  }

  const header = CSV_COLUMNS
    .map(column => column.label)
    .join(',');

  const rows = pins.map(pin =>
    CSV_COLUMNS.map(column => {
      let value;

      switch (column.key) {
        case 'date':
          value = dateToCsvString(pin.date);
          break;

        case 'dateTime':
          value = dateToCsvTimeString(pin.date);
          break;

        case 'links':
          value = JSON.stringify(
            Array.isArray(pin.links) ? pin.links : []
          );
          break;

        default:
          value = pin[column.key];
      }

      return toCSVValue(value);
    }).join(',')
  );

  return [header, ...rows].join('\n');
}


// ── Group export ─────────────────────────────────────────────────────────────

export function groupsToCSVBlocks(groups) {
  if (!Array.isArray(groups)) {
    throw new TypeError('Groups must be supplied as an array.');
  }

  return groups.map(group => {
    const errors = validateGroupRecord(group);

    if (errors.length > 0) {
      throw new Error(`Cannot export Group: ${errors.join(' ')}`);
    }

    return [
      GROUP_ROW,
      group.id,
      group.name,
      group.color,
    ].map(toCSVValue).join(',');
  }).join('\n');
}


// ── Note export ──────────────────────────────────────────────────────────────

export function notesToCSVBlocks(notes) {
  if (!Array.isArray(notes)) {
    throw new TypeError('Notes must be supplied as an array.');
  }

  return notes.map(note => {
    const header = [
      NOTE_START,
      note.title || '',
      note.entity_label || '',
      note.parent_pin_id || '',
      note.search_group || '',
      note.search_color || '',
      note.created_at || '',
    ].map(toCSVValue).join(',');

    const bindingHeader = 'RowIndex,Property,Label,Value,Type';
    const bindingRows = [];

    (note.rows || []).forEach((row, rowIndex) => {
      Object.entries(row)
        .filter(([key]) => !key.endsWith('Label'))
        .forEach(([key, binding]) => {
          const label = row[`${key}Label`]?.value || '';

          bindingRows.push([
            rowIndex,
            key,
            label,
            binding?.value ?? '',
            binding?.type ?? '',
          ].map(toCSVValue).join(','));
        });
    });

    return [
      header,
      bindingHeader,
      ...bindingRows,
      NOTE_END,
    ].join('\n');

  }).join('\n');
}


// ── Complete CSV export ──────────────────────────────────────────────────────

export function buildFullCSV(pins, notes = [], groups = []) {
  if (!Array.isArray(pins)) {
    throw new TypeError('Pins must be supplied as an array.');
  }

  if (!Array.isArray(notes) || !Array.isArray(groups)) {
    throw new TypeError('Notes and Groups must be supplied as arrays.');
  }

  const groupIds = new Set(groups.map(group => group.id));

  for (const pin of pins) {
    if (
      pin.group_id != null &&
      !groupIds.has(pin.group_id)
    ) {
      throw new Error(
        `Pin "${pin.title}" refers to missing Group "${pin.group_id}".`
      );
    }
  }

  const sections = [
    pinsToCSV(pins),
    groupsToCSVBlocks(groups),
    notesToCSVBlocks(notes),
  ].filter(section => section !== '');

  return sections.join('\n');
}
