/**
 * timelineUtils.js
 *
 * Date arithmetic for the TimesPast timeline slider.
 *
 * The slider uses "slider years":
 *   positive integer  →  CE year  (e.g. 1952 = 1952 CE)
 *   negative integer  →  BCE year (e.g. -3000 = 3000 BCE)
 *   float             →  fraction of a year
 *                        (e.g. 1952.537 ≈ mid-July 1952)
 *
 * Internally we use the proleptic Gregorian calendar — the standard
 * for extending modern calendar rules backwards — via ISO 8601
 * "astronomical year numbering" where year 0 exists and equals 1 BCE.
 * That conversion happens inside this file; nothing outside needs to
 * know about it.
 */

// ── Month name lookup ─────────────────────────────────────────────────────────
const MONTH_NAMES_SHORT = [
  'Jan','Feb','Mar','Apr','May','Jun',
  'Jul','Aug','Sep','Oct','Nov','Dec',
];

// ── Month lengths for common and leap years ───────────────────────────────────
const MONTH_DAYS_COMMON = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_DAYS_LEAP   = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Convert a slider year to an ISO 8601 astronomical year.
 * In ISO 8601, year 0 exists and equals 1 BCE; 2 BCE = year -1, etc.
 *   slider  1  →  astronomical  1  (1 CE)
 *   slider -1  →  astronomical  0  (1 BCE)
 *   slider -2  →  astronomical -1  (2 BCE)
 *   slider -3000 → astronomical -2999
 */
function toAstronomicalYear(sliderYear) {
  return sliderYear > 0 ? sliderYear : sliderYear + 1;
}

/**
 * Returns true if the given slider year is a leap year.
 * Uses proleptic Gregorian rules (÷4 except ÷100 unless ÷400)
 * applied to the astronomical year — works correctly for BCE.
 */
export function isLeapYear(sliderYear) {
  const y = toAstronomicalYear(sliderYear);
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Number of days in a given slider year: 365 or 366. */
export function daysInYear(sliderYear) {
  return isLeapYear(sliderYear) ? 366 : 365;
}

/** Array of day-counts per month for a given slider year. */
function monthLengths(sliderYear) {
  return isLeapYear(sliderYear) ? MONTH_DAYS_LEAP : MONTH_DAYS_COMMON;
}

// ── Core conversion: float year ↔ calendar parts ─────────────────────────────

/**
 * Convert a float slider year to calendar parts.
 *
 * @param  {number} floatYear  e.g. 1952.537
 * @returns {{ year: number, month: number, day: number, hour: number }}
 *   year:  slider year  (negative for BCE)
 *   month: 1–12
 *   day:   1–31
 *   hour:  0–23
 */
export function floatYearToDateParts(floatYear) {
  const year     = Math.floor(floatYear);
  const fraction = floatYear - year;
  const totalDays = daysInYear(year);

   // Convert to whole hours, allowing for tiny floating-point errors.
  // Without the small tolerance, an exact hour can occasionally be
  // represented just below its intended value (e.g. 13.9999999999).
  const totalHours = Math.floor(fraction * totalDays * 24 + 1e-7);

  // Split into the day and hour components.
  const dayOfYear = Math.floor(totalHours / 24);
  const hour      = totalHours % 24;

  // Walk the month lengths to find which month dayOfYear falls in
  const lengths = monthLengths(year);
  let remaining = dayOfYear;
  let monthIdx  = 0;
  while (monthIdx < 11 && remaining >= lengths[monthIdx]) {
    remaining -= lengths[monthIdx];
    monthIdx++;
  }

  return {
    year,
    month: monthIdx + 1,  // 1-based
    day:   remaining + 1, // 1-based
    hour,                 // 0-23
  };
}

/**
 * Convert calendar parts back to a float slider year.
 * Inverse of floatYearToDateParts.
 */
export function datePartsToFloatYear(year, month, day, hour) {
  const lengths    = monthLengths(year);
  let dayOfYear    = 0;
  for (let m = 0; m < month - 1; m++) dayOfYear += lengths[m];
  dayOfYear       += day - 1;  // convert to 0-indexed
  const totalDays  = daysInYear(year);
  return year + (dayOfYear + hour / 24) / totalDays;
}

// ── String formatters ─────────────────────────────────────────────────────────

/**
 * Convert a float slider year to an ISO 8601-style datetime string
 * for internal use — passed to weatherContourUtils and future data layers.
 * e.g. 1952.537 → "1952-07-15T13:00"
 *
 * Note: BCE values produce negative-year strings (e.g. "-2999-07-15T13:00").
 * These are only for internal nearest-entry lookups and are never sent to
 * external APIs such as ERA5, which only cover 1940 CE onwards.
 */
export function floatYearToISOString(floatYear) {
  const { year, month, day, hour } = floatYearToDateParts(floatYear);
  const yearStr  = year < 0
    ? `-${String(Math.abs(year)).padStart(4, '0')}`
    : String(year).padStart(4, '0');
  const monthStr = String(month).padStart(2, '0');
  const dayStr   = String(day).padStart(2, '0');
  const hourStr  = String(hour).padStart(2, '0');
  return `${yearStr}-${monthStr}-${dayStr}T${hourStr}:00`;
}

// ── formatTimelineDisplay ─────────────────────────────────────────────────────
// Formats a float year for the timeline readout, adapting precision to zoom level.
// windowSpan: current visible window width in float-years
//   > 2         → "1952 CE"
//   > 2/12      → "15 Jul 1952 CE"
//   ≤ 2/12      → "15 Jul 1952 CE, 13:00"
const DISPLAY_MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export function formatTimelineDisplay(floatYear, windowSpan) {
  const { year, month, day, hour } = floatYearToDateParts(floatYear);
  const era     = year < 0 ? ' BCE' : ' CE';
  const absYear = Math.abs(year);
  const dd      = String(day).padStart(2, '0');
  const mon     = DISPLAY_MONTH_NAMES[month - 1];
  const hh      = String(hour).padStart(2, '0');

  if (windowSpan > 2)      return `${absYear}${era}`;
  if (windowSpan > 2 / 12) return `${dd} ${mon} ${absYear}${era}`;
  return                          `${dd} ${mon} ${absYear}${era}, ${hh}:00`;
}

// ── Snap and minimum-separation helpers ───────────────────────────────────────

/**
 * Snap a raw float slider value to the resolution appropriate for the
 * current zoom level.
 *
 * windowSpan = windowMax − windowMin
 *   span > 2 years   → whole year
 *   span > 2 months  → nearest day
 *   span ≤ 2 months  → nearest hour
 */
export function snapTimelineValue(rawFloat, windowSpan) {
  if (windowSpan > 2) {
    return Math.round(rawFloat);
  }

  const year      = Math.floor(rawFloat);
  const days      = daysInYear(year);
  const fraction  = rawFloat - year;

  if (windowSpan > 2 / 12) {
    // Snap to nearest whole day within the year
    const dayOfYearRaw  = fraction * days;
    const dayOfYearSnap = Math.round(dayOfYearRaw);
    return year + dayOfYearSnap / days;
  }

  // Snap to nearest whole hour within the year
  const hourOfYear     = fraction * days * 24;
  const hourOfYearSnap = Math.round(hourOfYear);
  return year + hourOfYearSnap / (days * 24);
}

/**
 * Minimum allowable gap between two slider handles at the current zoom level.
 * Ensures they can never cross or sit on top of each other.
 *
 * referenceSliderYear: any year in the visible window (used to get daysInYear).
 */
export function minHandleSeparation(windowSpan, referenceSliderYear) {
  const days = daysInYear(Math.floor(referenceSliderYear));
  if (windowSpan > 2)      return 1;           // 1 year
  if (windowSpan > 2 / 12) return 1 / days;    // 1 day
  return 1 / (days * 24);                       // 1 hour
}


