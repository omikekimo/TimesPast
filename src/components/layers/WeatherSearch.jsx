// src/components/layers/WeatherSearch.jsx
// Three-mode weather panel.
//
// Event   — Wikidata entity search → pins a named weather event on the map.
// Track   — Nominatim geocode → ERA5 isoband contours that morph as pinYear changes.
// History — Wikidata entity search + year range → ERA5 historical extremes for a place.

import React, { useState } from 'react';
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Cloud, Search, MapPin, Route, /*Thermometer,*/ Loader2, Grab, X, CheckCircle2 } from 'lucide-react';
import { motion } from "framer-motion";
import { resolveTextToEntities } from '@/lib/wikidataUtils';
import { geocodePlaceMultiple  } from '@/lib/nominatimUtils';
import { deriveERA5DateRange } from '@/lib/openMeteoUtils';

const CURRENT_YEAR   = new Date().getFullYear();
const MIN_METEO_YEAR = 1940;

// Weather variables rendered as isoband overlays in Track mode
const WEATHER_VARIABLES = [
  { key: 'temperature', label: 'Temperature', note: '°C' },
  { key: 'rain',        label: 'Rain',        note: 'mm/h' },
  { key: 'wind',        label: 'Wind',        note: 'km/h' },
];

// (date-range logic lives in openMeteoUtils.js — see deriveERA5DateRange)


export default function WeatherSearch({
  // ── Event and History tab props ───────────────────────────────────────────
  // Called with (qid, label) after the user confirms an Event search result
  onEventPin,
  // Called with (qid, label, startYear, endYear) after the user confirms a History search
  onLocationWeather,
  // True while the parent is running an event or history Wikidata search
  isSearching = false,

  // ── Track tab props ───────────────────────────────────────────────────────
  // weatherTrackCache from Map.jsx: { [trackKey]: { label, lat, lng, loading, progress, gridPoints, boundary } }
  activeTracks = {},
  // Which ERA5 variables are currently shown as isoband overlays (all locations share this)
  weatherActiveVariables = ['rain', 'wind', 'temperature'],
  // The current timeline window { start: year, end: year } — used to derive the ERA5 date range
  timeRange = { start: 1940, end: new Date().getFullYear() },
  // The current year from the orange timeline pin (integer)
  pinYear,
  // Called with (lat, lng, displayName) when the user confirms a location to track
  onTrackSetup,
  // Called with (trackKey) to remove a tracked location
  onTrackRemove,
  // Called with new array when a variable tickbox is toggled
  onActiveVariablesChange,
  // Whether the administrative boundary outline is shown for tracked locations
  showBoundary,
  onShowBoundaryChange,

  // ── Common ────────────────────────────────────────────────────────────────
  onClose,
}) {

  // ── Shared tab state ──────────────────────────────────────────────────────
  const [searchMode, setSearchMode] = useState('track'); // 'event' | 'track' | 'history'

  // ── Event / History tab state ─────────────────────────────────────────────
  const [inputText, setInputText]         = useState('');
  const [startYear, setStartYear]         = useState(1950);
  const [endYear, setEndYear]             = useState(CURRENT_YEAR - 1);
  const [candidates, setCandidates]       = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [isResolving, setIsResolving]     = useState(false);

  // ── Track tab state ───────────────────────────────────────────────────────
   const [locationInput, setLocationInput]         = useState('');
  const [isGeocoding, setIsGeocoding]             = useState(false);
  const [geocodeCandidates, setGeocodeCandidates] = useState([]); // array of { lat, lng, displayName }
  const [geocodeConfirmed,  setGeocodeConfirmed]  = useState(null); // chosen single result
  const [geocodeError, setGeocodeError]           = useState('');

    // Date range delegated to openMeteoUtils — single source of truth for CLI tools and UI alike
  const { startDate: trackStartDate, endDate: trackEndDate } = deriveERA5DateRange(timeRange);

  // ── Event / History handlers ──────────────────────────────────────────────

  const resolveAndRoute = async (action) => {
    if (!inputText.trim()) return;
    setIsResolving(true);
    const found = await resolveTextToEntities(inputText.trim());
    setIsResolving(false);
    if (!found.length) return;
    if (found.length === 1) {
      dispatchAction(action, found[0]);
    } else {
      setPendingAction(action);
      setCandidates(found);
    }
  };

  const dispatchAction = (action, candidate) => {
    if (action === 'event')   onEventPin?.(candidate.qid, candidate.label);
    if (action === 'history') onLocationWeather?.(candidate.qid, candidate.label, startYear, endYear);
    setInputText('');
    setCandidates([]);
    setPendingAction(null);
  };

  const handleCandidatePick = (candidate) => dispatchAction(pendingAction, candidate);

  // ── Track tab handlers ────────────────────────────────────────────────────

  const handleGeocodedSearch = async () => {
    const query = locationInput.trim();
    if (!query) return;
    setIsGeocoding(true);
    setGeocodeError('');
    setGeocodeCandidates([]);
    setGeocodeConfirmed(null);
    const results = await geocodePlaceMultiple(query);
    setIsGeocoding(false);
    if (!results.length) {
      setGeocodeError(`Could not find "${query}". Try a more specific place name.`);
      return;
    }
    if (results.length === 1) {
      setGeocodeConfirmed(results[0]);
    } else {
      setGeocodeCandidates(results);
    }
  };

  const handleCandidateSelect = (candidate) => {
    setGeocodeCandidates([]);
    setGeocodeConfirmed(candidate);
  };

  const handleConfirmTrack = () => {
    if (!geocodeConfirmed) return;
    onTrackSetup(geocodeConfirmed.lat, geocodeConfirmed.lng, geocodeConfirmed.displayName, trackStartDate, trackEndDate);
    setGeocodeConfirmed(null);
    setLocationInput('');
  };

  const handleCancelConfirm = () => {
    setGeocodeConfirmed(null);
    setGeocodeCandidates([]);
  };

  const toggleVariable = (variableKey) => {
    if (weatherActiveVariables.includes(variableKey)) {
      onActiveVariablesChange(weatherActiveVariables.filter(k => k !== variableKey));
    } else {
      onActiveVariablesChange([...weatherActiveVariables, variableKey]);
    }
  };

  // ── Derived display helpers ───────────────────────────────────────────────

   const busy = isSearching || isResolving;

  // ── Disambiguation list (shared by Event and History tabs) ────────────────

  const DisambiguationList = () => candidates.length > 0 ? (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Which one?</p>
      <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
        {candidates.map(c => (
          <button
            key={c.qid}
            onClick={() => handleCandidatePick(c)}
            className="w-full text-left flex items-center p-2 bg-gray-50 dark:bg-gray-800 rounded-lg hover:bg-cyan-50 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-gray-900 truncate">{c.label}</p>
              {c.description && (
                <p className="text-[10px] text-gray-400 truncate">{c.description}</p>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  ) : null;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="w-80 elegant-shadow bg-white/95 backdrop-blur-sm border-0 dark:border-gray-700">

        {/* ── Header ── */}
        <CardHeader className="pb-3 drag-handle">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cloud className="w-5 h-5 text-cyan-500" />
              <h3 className="font-bold text-lg text-gray-900 dark:text-gray-100">Search Weather</h3>
            </div>
            <div className="flex items-center gap-2">
              <Grab className="w-4 h-4 text-gray-400" />
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">

          {/* ── Mode tabs ── */}
          <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
            <button
              onClick={() => setSearchMode('event')}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
                searchMode === 'event' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <MapPin className="w-3 h-3" /> Event
            </button>
            <button
              onClick={() => setSearchMode('track')}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
                searchMode === 'track' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Route className="w-3 h-3" /> Track
            </button>
            {/* History tab — coming soon; uncomment button and body below to restore
            <button
              onClick={() => setSearchMode('history')}
              className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
                searchMode === 'history' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Thermometer className="w-3 h-3" /> History
            </button>
            */}
          </div>

          {/* ── Info box (changes with mode) ── */}
          <div className="bg-blue-50 dark:bg-blue-900/30 rounded-lg p-3">
            <p className="text-xs text-blue-700 dark:text-blue-300">
              {searchMode === 'event' && (
                <><strong>Event</strong> pins a named weather event from Wikidata.</>
              )}
              {searchMode === 'track' && (
                <><strong>Track</strong> fetches ERA5 reanalysis data (1940–present) and draws isoband contours that change shape as you drag the timeline pin.</>
              )}
              {searchMode === 'history' && (
                <><strong>History</strong> queries the Open-Meteo ERA5 archive — real meteorological extremes for any place over a chosen year range.</>
              )}
            </p>
          </div>

          {/* ═══ EVENT tab body ════════════════════════════════════════════ */}
          {searchMode === 'event' && (
            <>
              <input
                type="text"
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') resolveAndRoute('event'); }}
                placeholder="e.g. Hurricane Katrina, Great Storm 1987"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <button
                onClick={() => resolveAndRoute('event')}
                disabled={busy || !inputText.trim()}
                className="w-full flex items-center justify-center gap-1.5 bg-cyan-500 hover:bg-cyan-600 disabled:opacity-50 text-white text-xs font-medium px-3 py-2 rounded-lg transition-colors"
              >
                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                Search Event
              </button>
              <DisambiguationList />
            </>
          )}

                    {/* ═══ TRACK tab body ════════════════════════════════════════════ */}
          {searchMode === 'track' && (
            <>
              {/* ── Disambiguation: pick from multiple geocode results ── */}
              {geocodeCandidates.length > 1 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                    {geocodeCandidates.length} results — which did you mean?
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                    {geocodeCandidates.map((c, i) => {
                      const parts        = c.displayName.split(',');
                      const placeName    = parts[0]?.trim() ?? c.displayName;
                      const placeContext = parts.slice(1, 3).join(',').trim();
                      return (
                        <button
                          key={i}
                          onClick={() => handleCandidateSelect(c)}
                          className="w-full text-left flex items-center p-2 bg-gray-50 dark:bg-gray-800 rounded-lg hover:bg-cyan-50 transition-colors"
                        >
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-gray-900 truncate">{placeName}</p>
                            {placeContext && (
                              <p className="text-[10px] text-gray-400 truncate">{placeContext}</p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    onClick={handleCancelConfirm}
                    className="text-xs text-gray-500 hover:text-gray-700 py-1"
                  >
                    ← Search again
                  </button>
                </div>
              )}

              {/* ── Confirmation card ── */}
              {geocodeConfirmed && (
                <div className="bg-blue-50 dark:bg-blue-900/30 rounded-lg p-3">
                  <div className="flex items-start gap-2">
                    <MapPin className="text-xs text-blue-700 dark:text-blue-300" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-cyan-900 leading-snug">
                        {geocodeConfirmed.displayName.split(',')[0]}
                      </p>
                      <p className="text-[10px] text-cyan-600 truncate">
                        {geocodeConfirmed.displayName.split(',').slice(1, 3).join(',')}
                      </p>
                      <p className="text-[10px] text-cyan-600 mt-0.5">
                        {Math.abs(geocodeConfirmed.lat).toFixed(4)}°{geocodeConfirmed.lat >= 0 ? 'N' : 'S'},&nbsp;
                        {Math.abs(geocodeConfirmed.lng).toFixed(4)}°{geocodeConfirmed.lng >= 0 ? 'E' : 'W'}
                      </p>
                    </div>
                  </div>
                  <p className="text-[10px] text-cyan-700">
                    Will fetch hourly ERA5 data for a 3×3 grid around this location from {trackStartDate} to {trackEndDate}.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleConfirmTrack}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5
                        rounded-lg bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-semibold transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Track this
                    </button>
                    <button
                      onClick={handleCancelConfirm}
                      className="px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-100
                        text-xs text-gray-600 transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* ── Variables shown — hidden during disambiguation ── */}
              {!geocodeCandidates.length && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">
                    Variables shown
                  </label>
                  <div className="space-y-1.5">
                    {WEATHER_VARIABLES.map(({ key, label, note }) => (
                      <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={weatherActiveVariables.includes(key)}
                          onChange={() => toggleVariable(key)}
                          className="w-4 h-4 rounded border-gray-300 accent-cyan-500 cursor-pointer"
                        />
                        <span className="text-sm text-gray-800 font-medium">{label}</span>
                        <span className="text-[10px] text-gray-400 ml-auto">{note}</span>
                      </label>
                    ))}
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showBoundary}
                        onChange={e => onShowBoundaryChange(e.target.checked)}
                        className="w-4 h-4 rounded border-gray-300 accent-cyan-500 cursor-pointer"
                      />
                      <span className="text-sm text-gray-800 font-medium">Location Boundary</span>
                      <span className="text-[10px] text-gray-400 ml-auto">Admin outline</span>
                    </label>
                  </div>
                </div>
              )}

                            {/* ── Location search — below variables, border-separated ── */}
              {!geocodeConfirmed && !geocodeCandidates.length && (

                  <form
                    onSubmit={e => { e.preventDefault(); handleGeocodedSearch(); }}
                    className="space-y-3"
                  >
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3 h-3" />
                      <input
                        type="text"
                        value={locationInput}
                        onChange={e => { setLocationInput(e.target.value); setGeocodeError(''); }}
                        placeholder="e.g. London, Tokyo, Cairo"
                        className="w-full pl-10 pr-3 py-2 border border-gray-200 rounded-md text-sm
                          focus:outline-none focus:ring-1 focus:ring-cyan-500 focus:border-cyan-500"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={isGeocoding || !locationInput.trim()}
                      className="w-full flex items-center justify-center gap-1.5 bg-lime-600 hover:bg-lime-700 disabled:opacity-50 text-white text-xs font-medium px-3 py-2 rounded-lg transition-colors"
                    >
                      {isGeocoding ? (
                        <><Loader2 className="w-3 h-3 animate-spin" />Searching…</>
                      ) : (
                        <><Search className="w-3 h-3" />Find Location</>
                      )}
                    </Button>
                    {geocodeError && (
                      <p className="text-xs text-red-500">{geocodeError}</p>
                    )}
                  </form>

                           )}
            </>
          )}

          {/* ═══ HISTORY tab body — remove "false && " to restore */}
          {false && searchMode === 'history' && (
            <>
              <input
                type="text"
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') resolveAndRoute('history'); }}
                placeholder="e.g. London, Stalingrad, Normandy"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-[10px] text-gray-500 uppercase tracking-wide block mb-1">From</label>
                  <input
                    type="number"
                    value={startYear}
                    min={MIN_METEO_YEAR}
                    max={CURRENT_YEAR - 1}
                    onChange={e => setStartYear(parseInt(e.target.value, 10) || MIN_METEO_YEAR)}
                    className="w-full text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-[10px] text-gray-500 uppercase tracking-wide block mb-1">To</label>
                  <input
                    type="number"
                    value={endYear}
                    min={MIN_METEO_YEAR}
                    max={CURRENT_YEAR - 1}
                    onChange={e => setEndYear(parseInt(e.target.value, 10) || CURRENT_YEAR - 1)}
                    className="w-full text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                  />
                </div>
              </div>
              <button
                onClick={() => resolveAndRoute('history')}
                disabled={busy || !inputText.trim()}
                className="w-full flex items-center justify-center gap-1.5 bg-cyan-500 hover:bg-cyan-600 disabled:opacity-50 text-white text-xs font-medium px-3 py-2 rounded-lg transition-colors"
              >
                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                Find Weather
              </button>
              <DisambiguationList />
            </>
          )}

        </CardContent>
      </Card>
    </motion.div>
  );
}
