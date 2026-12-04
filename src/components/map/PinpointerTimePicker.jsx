// src/components/map/PinpointerTimePicker.jsx
// Floating card for setting the orange timeline pin to a precise date and hour.
// Shows a calendar month grid (click any day) and a 24-division hour slider
// with the same orange teardrop as the main timeline slider.

import React, { useState, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { floatYearToDateParts, datePartsToFloatYear } from '../../lib/timelineUtils';

const MONTH_NAMES = [
  'January', 'February', 'March',     'April',   'May',      'June',
  'July',    'August',   'September', 'October', 'November', 'December',
];
const DAY_NAMES_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Days in a given month of a given year — uses setFullYear to handle years 0–99 correctly
function daysInCalendarMonth(year, month) {
  // setFullYear(year, monthIndex, 0) gives day-0 of the NEXT month = last day of THIS month
  // month here is 1-indexed, so passing it as the 0-indexed monthIndex gives next month's day-0
  const d = new Date(0);
  d.setFullYear(year, month, 0);
  return d.getDate();
}

// Day of week for the 1st of a month — returns 0 = Monday … 6 = Sunday
function firstWeekdayOfMonth(year, month) {
  const d = new Date(0);
  d.setFullYear(year, month - 1, 1);
  return (d.getDay() + 6) % 7; // JS getDay(): 0=Sun → convert to Mon=0
}

// ── 24-division hour slider ───────────────────────────────────────────────────
function HourSlider({ hour, onHourChange }) {
  const containerRef = useRef(null);
  const isDragging   = useRef(false);

  const hourFromEvent = useCallback((e) => {
    const rect    = containerRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const rawPct  = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(rawPct * 23);
  }, []);

  const onPointerDown = useCallback((e) => {
    isDragging.current = true;
    containerRef.current.setPointerCapture(e.pointerId);
    onHourChange(hourFromEvent(e));
    e.preventDefault();
  }, [hourFromEvent, onHourChange]);

  const onPointerMove = useCallback((e) => {
    if (!isDragging.current) return;
    onHourChange(hourFromEvent(e));
    e.preventDefault();
  }, [hourFromEvent, onHourChange]);

  const onPointerUp = useCallback(() => { isDragging.current = false; }, []);

  const pct    = (hour / 23) * 100;
  const THUMB_R = 9; // half of teardrop width (18px)

  return (
    <div
      ref={containerRef}
      className="relative select-none"
      style={{ cursor: 'grab', touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
    >
      {/* Teardrop — identical SVG to the main timeline slider, visual only */}
      <div className="relative h-9" style={{ pointerEvents: 'none' }}>
        <div
          className="absolute"
          style={{ left: `calc(${pct}% - ${THUMB_R}px)`, bottom: 4 }}
        >
          <svg width="18" height="26" viewBox="0 0 18 26" fill="none">
            <path
              d="M 9 1 C 4.5 1, 1 4.5, 1 9 C 1 15, 9 25, 9 25 C 9 25, 17 15, 17 9 C 17 4.5, 13.5 1, 9 1 Z"
              fill="#f97316"
              stroke="#ea580c"
              strokeWidth="1.5"
            />
            <circle cx="9" cy="9" r="3" fill="white" opacity="0.8" />
          </svg>
        </div>
        {/* Stem connecting teardrop point to track */}
        <div
          className="absolute"
          style={{
            left:            `${pct}%`,
            bottom:          0,
            width:           1,
            height:          4,
            backgroundColor: '#f97316',
            transform:       'translateX(-50%)',
          }}
        />
      </div>

      {/* Track with 24 tick marks */}
      <div className="relative h-5 flex items-center">
        <div className="absolute inset-x-0 h-1.5 bg-gray-200 rounded-full" />
        <div
          className="absolute left-0 h-1.5 bg-orange-400 rounded-full"
          style={{ width: `${pct}%` }}
        />
        {Array.from({ length: 24 }, (_, i) => (
          <div
            key={i}
            className="absolute"
            style={{ left: `${(i / 23) * 100}%`, transform: 'translateX(-50%)' }}
          >
            <div className={i % 6 === 0 ? 'w-px h-2 bg-gray-500' : 'w-px h-1 bg-gray-300'} />
          </div>
        ))}
      </div>

      {/* Hour labels at key positions */}
      <div className="relative h-4 mt-0.5">
        {[0, 6, 12, 18, 23].map(h => (
          <div
            key={h}
            className="absolute text-[9px] text-gray-400 leading-none"
            style={{ left: `${(h / 23) * 100}%`, transform: 'translateX(-50%)' }}
          >
            {String(h).padStart(2, '0')}:00
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main calendar picker ──────────────────────────────────────────────────────
export default function PinpointerTimePicker({ pinYear, onPinYearChange, onClose }) {

  // Derive the current pin's calendar date from the float year
  const { year: pinDateYear, month: pinMonth, day: pinDay, hour: pinHour }
    = floatYearToDateParts(pinYear);

  // Calendar navigation state — independent from pinYear so the user can browse
  // without moving the pin
  const [calYear,  setCalYear]  = useState(pinDateYear);
  const [calMonth, setCalMonth] = useState(pinMonth); // 1–12

  const goToPrevMonth = () => {
    if (calMonth === 1) { setCalYear(y => y - 1); setCalMonth(12); }
    else                { setCalMonth(m => m - 1); }
  };

  const goToNextMonth = () => {
    if (calMonth === 12) { setCalYear(y => y + 1); setCalMonth(1); }
    else                 { setCalMonth(m => m + 1); }
  };

  // Clicking a day: update pinYear to that date in the calendar's current month/year,
  // keeping the current hour unchanged
  const handleDayClick = (day) => {
    onPinYearChange(datePartsToFloatYear(calYear, calMonth, day, pinHour));
  };

  // Dragging the hour slider: keep the current date, change only the hour
  const handleHourChange = (newHour) => {
    onPinYearChange(datePartsToFloatYear(pinDateYear, pinMonth, pinDay, newHour));
  };

  // Build flat array of calendar cells: null = empty padding cell before/after days
  const totalDays      = daysInCalendarMonth(calYear, calMonth);
  const leadingBlanks  = firstWeekdayOfMonth(calYear, calMonth);
  const calendarCells  = [
    ...Array(leadingBlanks).fill(null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];
  while (calendarCells.length % 7 !== 0) calendarCells.push(null);

  const isPinDay = (day) =>
    day === pinDay && calYear === pinDateYear && calMonth === pinMonth;

  const todayDate = new Date();
  const isToday   = (day) =>
    day === todayDate.getDate() &&
    calYear  === todayDate.getFullYear() &&
    calMonth === todayDate.getMonth() + 1;

  // Formatted display of the current pin datetime
  const eraLabel     = pinDateYear > 0 ? `${pinDateYear} CE` : `${Math.abs(pinDateYear)} BCE`;
  const pinFormatted = `${String(pinDay).padStart(2, '0')} ${MONTH_NAMES[pinMonth - 1]} ${eraLabel}, ${String(pinHour).padStart(2, '0')}:00`;

  const calEraLabel   = calYear > 0 ? calYear : `${Math.abs(calYear)} BCE`;
  const calMonthLabel = `${MONTH_NAMES[calMonth - 1]} ${calEraLabel}`;

  return (
    <Card className="w-72 elegant-shadow bg-white/95 backdrop-blur-sm border-0 dark:border-gray-700">
      <CardHeader className="pb-2 drag-handle">
        <div className="flex items-center justify-between">
          <span className="font-bold text-sm text-gray-900">Set Precise Time</span>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>
        {/* Current pin datetime readout */}
        <p className="text-xs font-mono text-orange-500 font-semibold mt-1">{pinFormatted}</p>
      </CardHeader>

      <CardContent className="space-y-3">

        {/* Month / year navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={goToPrevMonth}
            className="p-1 rounded hover:bg-gray-100 text-gray-600 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-gray-800">{calMonthLabel}</span>
          <button
            onClick={goToNextMonth}
            className="p-1 rounded hover:bg-gray-100 text-gray-600 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Calendar grid */}
        <div>
          {/* Weekday header row */}
          <div className="grid grid-cols-7 mb-1">
            {DAY_NAMES_SHORT.map(d => (
              <div key={d} className="text-center text-[9px] font-medium text-gray-400 uppercase tracking-wide">
                {d}
              </div>
            ))}
          </div>

          {/* Day cells */}
          <div className="grid grid-cols-7 gap-y-0.5">
            {calendarCells.map((day, idx) => (
              <div key={idx} className="flex items-center justify-center">
                {day ? (
                  <button
                    onClick={() => handleDayClick(day)}
                    className={`w-7 h-7 rounded-full text-xs font-medium transition-colors ${
                      isPinDay(day)
                        ? 'bg-orange-500 text-white hover:bg-orange-600'
                        : isToday(day)
                          ? 'ring-1 ring-blue-400 text-blue-700 hover:bg-blue-50'
                          : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {day}
                  </button>
                ) : (
                  <div className="w-7 h-7" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 24-division hour slider */}
        <div>
          <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
            Hour — {String(pinHour).padStart(2, '0')}:00
          </label>
          <HourSlider hour={pinHour} onHourChange={handleHourChange} />
        </div>

      </CardContent>
    </Card>
  );
}
