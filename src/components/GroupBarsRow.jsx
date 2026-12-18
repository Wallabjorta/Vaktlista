import React, { useState, useEffect, useMemo } from 'react';
import { subscribeToGroupEvents } from '../firebase';

const toYMD = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const MONTH_NAMES = ['jan.', 'feb.', 'mars', 'apr.', 'mai', 'juni', 'juli', 'aug.', 'sep.', 'okt.', 'nov.', 'des.'];

const formatYMD = (dateStr) => {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${Number(d)}. ${MONTH_NAMES[Number(m) - 1]} ${y}`;
};

const formatDateTime = (dateStr, time) => {
  const date = formatYMD(dateStr);
  if (!date) return '—';
  return time ? `${date} kl. ${time}` : date;
};

/**
 * Horisontale gruppebarer rett over datokolonnen i hovedkalenderen.
 * Hver gruppe får en farget bar som strekker seg over alle datoer
 * mellom hentedato og leveringsdato (inkludert).
 * Klikk på en bar åpner detaljvindu.
 */
function GroupBarsRow({ dates, currentUser, onAddEvent, onEditEvent, onDeleteEvent, onShowOverview, compact = false, externalEvents }) {
  const [localEvents, setLocalEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);

  useEffect(() => {
    // Om ägaren redan prenumererar (t.ex. ShiftCalendar delar én prenumeration
    // med mobilvyn) — prenumerera inte igen här (slipp dubbla Firestore-läsningar).
    if (externalEvents !== undefined) return undefined;
    const unsubscribe = subscribeToGroupEvents(evs => setLocalEvents(evs));
    return () => unsubscribe();
  }, [externalEvents]);

  const events = externalEvents !== undefined ? externalEvents : localEvents;

  const dateStrs = useMemo(() => dates.map(toYMD), [dates]);

  const rows = useMemo(() => {
    const bars = [];
    for (const ev of events) {
      if (!ev.pickupDate && !ev.dropoffDate) continue;
      const from = ev.pickupDate || ev.dropoffDate;
      const to = ev.dropoffDate || ev.pickupDate;
      let startIdx = dateStrs.indexOf(from);
      let endIdx = dateStrs.indexOf(to);
      if (startIdx === -1 && endIdx === -1) continue;
      if (startIdx === -1) startIdx = 0;
      if (endIdx === -1) endIdx = dateStrs.length - 1;
      if (endIdx < startIdx) [startIdx, endIdx] = [endIdx, startIdx];
      bars.push({ event: ev, startIdx, endIdx });
    }
    bars.sort((a, b) => a.startIdx - b.startIdx || a.endIdx - b.endIdx);
    const lanes = [];
    for (const bar of bars) {
      let lane = lanes.find(l => l[l.length - 1].endIdx < bar.startIdx);
      if (!lane) {
        lane = [];
        lanes.push(lane);
      }
      lane.push(bar);
    }
    return lanes;
  }, [events, dateStrs]);

  if (rows.length === 0 && !currentUser?.isAdmin) return null;

  return (
    <>
      <tr className="border-b bg-gray-50">
        <td className="p-1 border-r bg-gray-50 sticky left-0 z-10 min-w-[100px] md:min-w-[140px] lg:min-w-[180px]">
          <div className="flex items-center justify-between gap-1">
            {onShowOverview ? (
              <button
                onClick={onShowOverview}
                className="text-xs font-medium text-gray-600 uppercase hover:text-purple-700 cursor-pointer"
                title="Åpne gruppeoversikt (3 måneder)"
              >
                Grupper
              </button>
            ) : (
              <span className="text-xs font-medium text-gray-600 uppercase">Grupper</span>
            )}
            {currentUser?.isAdmin && onAddEvent && (
              <button
                onClick={onAddEvent}
                className="px-1 py-0.5 bg-purple-600 text-white rounded text-[10px] hover:bg-purple-700 whitespace-nowrap"
                title="Nytt grupperevent"
              >
                + Gruppe
              </button>
            )}
          </div>
        </td>
        <td colSpan={dates.length} className="p-0">
          {rows.length === 0 ? (
            <div className={`text-xs text-gray-400 px-2 flex items-center ${compact ? "h-2" : "h-6"}`}>Ingen grupper i denne perioden</div>
          ) : (
            rows.map((lane, laneIdx) => (
              <div key={laneIdx} className={`relative border-b last:border-b-0 ${compact ? "h-2" : "h-6"}`}>
                {lane.map(({ event, startIdx, endIdx }) => (
                  <button
                    key={event.id}
                    onClick={() => setSelectedEvent(event)}
                    className={`absolute rounded text-white leading-none flex items-center hover:brightness-110 cursor-pointer overflow-hidden whitespace-nowrap ${compact ? "top-0 h-2 text-[8px] px-1" : "top-0.5 h-5 text-[10px] px-1.5"}`}
                    style={{
                      backgroundColor: event.color || '#8B5CF6',
                      left: `calc(${(startIdx / dates.length) * 100}% + 2px)`,
                      width: `calc(${((endIdx - startIdx + 1) / dates.length) * 100}% - 4px)`
                    }}
                    title={`${event.groupName}: henter ${formatDateTime(event.pickupDate, event.pickupTime)}, leverer ${formatDateTime(event.dropoffDate, event.dropoffTime)}`}
                  >
                    {event.pickupTime ? (
                      <span className="font-semibold shrink-0">ut {event.pickupTime}</span>
                    ) : <span className="shrink-0" />}
                    <span className="truncate flex-1 text-center">
                      {event.groupName}{event.participants != null && ` (${event.participants})`}
                    </span>
                    {event.dropoffTime ? (
                      <span className="font-semibold shrink-0">inn {event.dropoffTime}</span>
                    ) : <span className="shrink-0" />}
                  </button>
                ))}
              </div>
            ))
          )}
        </td>
      </tr>

      {selectedEvent && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[70] p-4" onClick={() => setSelectedEvent(null)}>
          <div className="bg-white p-6 rounded-lg shadow-lg max-w-md w-full border" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-4 border-b pb-2">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <span className="w-4 h-4 rounded inline-block" style={{ backgroundColor: selectedEvent.color || '#8B5CF6' }} />
                {selectedEvent.groupName}{selectedEvent.participants != null && ` (${selectedEvent.participants})`}
              </h3>
              <button onClick={() => setSelectedEvent(null)} className="text-gray-400 hover:text-gray-600 text-2xl">×</button>
            </div>
            <div className="space-y-2 text-sm">
              <p><strong>Henter:</strong> {formatDateTime(selectedEvent.pickupDate, selectedEvent.pickupTime)}</p>
              <p><strong>Leverer:</strong> {formatDateTime(selectedEvent.dropoffDate, selectedEvent.dropoffTime)}</p>
              {selectedEvent.contact && <p><strong>Kontakt:</strong> {selectedEvent.contact}</p>}
              {selectedEvent.participants != null && <p><strong>Antall deltakere:</strong> {selectedEvent.participants}</p>}
              {selectedEvent.notes && <p className="whitespace-pre-wrap"><strong>Notater:</strong> {selectedEvent.notes}</p>}
            </div>
            {currentUser?.isAdmin && (
              <div className="flex gap-2 pt-4 mt-4 border-t">
                <button
                  onClick={() => { onEditEvent?.(selectedEvent); setSelectedEvent(null); }}
                  className="px-4 py-2 bg-blue-600 text-white rounded border border-blue-600 hover:bg-blue-700 flex-1"
                >
                  Rediger
                </button>
                <button
                  onClick={() => {
                    if (confirm(`Slette grupperevent "${selectedEvent.groupName}"?`)) {
                      onDeleteEvent?.(selectedEvent.id);
                      setSelectedEvent(null);
                    }
                  }}
                  className="px-4 py-2 bg-red-600 text-white rounded border border-red-600 hover:bg-red-700 flex-1"
                >
                  Slett
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export default GroupBarsRow;
