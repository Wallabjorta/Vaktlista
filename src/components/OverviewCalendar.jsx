import { getISOWeekNumber } from '../utils/weekNumber';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { EMPLOYEE_CATEGORIES, groupByShiftCategory } from './ShiftCalendar';
import GroupBarsRow from './GroupBarsRow';
import StaffingFeedbackWidget from './StaffingFeedbackWidget';
import { subscribeToRevenues, subscribeToStaffingConfig, recommendStaffing, deleteShiftsByDateRange } from '../firebase';
import { auditShifts } from '../hooks/useWorkLawValidation';

const DEFAULT_STAFFING_CONFIG = {
  minimumStaff: 2,
  thresholds: [
    { minRevenue: 0, staff: 2, label: 'Lav' },
    { minRevenue: 25000, staff: 4, label: 'Middels' },
    { minRevenue: 40000, staff: 6, label: 'Høy' }
  ]
};

const toDateStr = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const inferCategory = (employee) => {
  if (employee.category && EMPLOYEE_CATEGORIES.includes(employee.category)) {
    return employee.category;
  }
  const deptIds = employee.deptIds || [];
  if (deptIds.includes('dept-4')) return 'Butikk Vest';
  if (deptIds.includes('dept-3')) return 'Skiskole';
  return 'Skiutleie Vest';
};

const sortCategoriesForUser = (groups, currentUser) => {
  const entries = [...groups];
  if (!currentUser || currentUser.isAdmin) return entries;
  const userCategory = inferCategory(currentUser);
  const index = entries.findIndex(([category]) => category === userCategory);
  if (index > 0) {
    const [entry] = entries.splice(index, 1);
    entries.unshift(entry);
  }
  return entries;
};

function OverviewCalendar({
  employees = [],
  shifts = [],
  selectedDepartment,
  currentDate,
  departments = [],
  holidays = [],
  vacations = {},
  shiftTemplates = [],
  defaultShiftTimes = { start: '08:45', end: '16:00' },
  onBulkAddShifts,
  onDeleteShift,
  onClose,
  currentUser,
  onAddGroupEvent,
  onEditGroupEvent,
  onDeleteGroupEvent,
  onShowGroupOverview,
  onAutoFill,
  staffingFeedback = [],
  onRateStaffing,
  onEditShift,
  embedded = false
}) {
  // Local date state for navigation (må ligga före getDates som använder den)
  const [overviewDate, setOverviewDate] = useState(currentDate || new Date());
  const getDates = () => {
    const dates = [];
    const startDate = new Date(overviewDate || new Date());
    startDate.setHours(0, 0, 0, 0);

    // På mobil (embedded) börjar vi ALLTID på dagens datum — dagens dato blir
    // då alltid första kolumnen (längst till vänster). På desktop börjar vi på måndag.
    if (!embedded) {
      const dayOfWeek = startDate.getDay();
      const daysToSubtract = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      startDate.setDate(startDate.getDate() - daysToSubtract);
    }

    // 12 weeks for 3 months overview (instead of 32)
    for (let week = 0; week < 12; week++) {
      for (let day = 0; day < 7; day++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + week * 7 + day);
        date.setHours(0, 0, 0, 0);
        dates.push(date);
      }
    }
    return dates;
  };

  const dates = getDates();

  const getWeekNumber = getISOWeekNumber;

  const isSunday = (date) => {
    return date.getDay() === 0;
  };

  const isHoliday = useCallback((dateStr) => {
    return (holidays || []).includes(dateStr);
  }, [holidays]);

  const isVacation = useCallback((dateStr) => {
    return (vacations || {})[dateStr] !== undefined;
  }, [vacations]);

  const getShiftsForDateAndEmployee = useCallback((date, employeeId) => {
    return shifts.filter(shift => {
      if (shift.date !== date) return false;
      if (!selectedDepartment) return shift.employeeId === employeeId;
      return shift.employeeId === employeeId && shift.departmentId === selectedDepartment;
    });
  }, [shifts, selectedDepartment]);

  const getDeptColor = useCallback((deptId) => {
    const dept = (departments || []).find(d => d && d.id === deptId);
    return dept ? dept.color : '#3B82F6';
  }, [departments]);

  const getDeptName = useCallback((deptId) => {
    const dept = (departments || []).find(d => d && d.id === deptId);
    return dept ? dept.name : deptId;
  }, [departments]);

  const sundayColor = '#FCA5A5';
  const holidayColor = '#F87171';
  const vacationColor = '#FEF3C7';

  const [revenues, setRevenues] = useState([]);
  const [staffingConfigs, setStaffingConfigs] = useState(null);

  useEffect(() => {
    const unsub1 = subscribeToRevenues(revs => setRevenues(revs));
    const unsub2 = subscribeToStaffingConfig(cfg => {
      if (!cfg) { setStaffingConfigs({ total: DEFAULT_STAFFING_CONFIG }); return; }
      if (cfg.locations) { setStaffingConfigs(cfg.locations); return; }
      setStaffingConfigs({ total: cfg });
    });
    return () => { unsub1(); unsub2(); };
  }, []);

  // Omsättningsdatum är från sist säsong — mappa framåt hela säsonger
  // (364 dagar = samma veckodag) så datumen täcker aktuell kalender.
  const revenueByDateAndLocation = useMemo(() => {
    const map = new Map();
    for (const rev of revenues) {
      if (!rev.date) continue;
      const [y, m, d] = rev.date.split('-').map(Number);
      const base = new Date(y, m - 1, d);
      for (let offset = 0; offset <= 3; offset++) {
        const dt = new Date(base);
        dt.setDate(dt.getDate() + offset * 364);
        map.set(`${rev.location || 'total'}_${toDateStr(dt)}`, rev.amount);
      }
    }
    return map;
  }, [revenues]);

  const LOCATION_CATEGORIES = {
    st: ['Skiutleie Vest'],
    'øst': ['Skiutleie Øst']
  };

  const employeeById = useMemo(() => {
    const map = new Map();
    for (const e of employees) map.set(String(e.id), e);
    return map;
  }, [employees]);

  const deptNameById = useMemo(() => {
    const map = new Map();
    for (const d of departments || []) {
      if (d && d.id) map.set(d.id, d.name || '');
    }
    return map;
  }, [departments]);

  const actualByDateAndLocation = useMemo(() => {
    const map = new Map();
    for (const shift of shifts) {
      if (!shift.date) continue;
      const deptName = (deptNameById.get(shift.departmentId) || '').toLowerCase();
      if (deptName === 'fri' || deptName.includes('heis')) continue;
      // Skiskole-vakter räknas INTE som skiutleie-bemanning (även om
      // avdelingsnamnet innehåller vest/øst, t.ex. «Skiskole Vest»)
      if (deptName.includes('skiskole')) continue;
      // Skolegrupper-vakter räknas inte som skiutleie/butikk-bemanning i statistiken
      if (deptName.includes('skolegrupper')) continue;
      // Statistikk/planering gäller bara Skiutleie Øst/Vest — butikk räknas inte med
      if (deptName.includes('butikk')) continue;
      const emp = employeeById.get(String(shift.employeeId));
      // Admin-brukere (t.ex. Björn Waldenström) räknas inte i faktisk bemanning
      if (emp && (emp.isAdmin || emp.category === 'Admin')) continue;
      const cat = emp ? inferCategory(emp) : null;
      const deptIsVest = deptName.includes('vest');
      const deptIsOst = deptName.includes('øst') || deptName.includes('ost');
      let loc = null;
      if (deptIsVest) loc = 'st';
      else if (deptIsOst) loc = 'øst';
      else if (cat && LOCATION_CATEGORIES.st.includes(cat)) loc = 'st';
      else if (cat && LOCATION_CATEGORIES['øst'].includes(cat)) loc = 'øst';
      if (loc) {
        const key = `${loc}_${shift.date}`;
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [shifts, employeeById, deptNameById]);

  const getRecommended = useCallback((dateStr) => {
    const configFor = (loc) => {
      const cfgs = staffingConfigs || {};
      return cfgs[loc] || cfgs.total || DEFAULT_STAFFING_CONFIG;
    };
    const result = {};
    let hasData = false;
    for (const loc of ['st', 'øst']) {
      const amount = revenueByDateAndLocation.get(`${loc}_${dateStr}`);
      if (amount == null) continue;
      hasData = true;
      const rec = recommendStaffing(amount, configFor(loc));
      result[loc] = { amount, staff: rec.staff, label: rec.label };
    }
    if (!hasData) return null;
    for (const loc of Object.keys(result)) {
      result[loc].actual = actualByDateAndLocation.get(`${loc}_${dateStr}`) || 0;
    }
    return result;
  }, [revenueByDateAndLocation, staffingConfigs, actualByDateAndLocation]);

  const getStaffingSummary = useCallback((dateStr, location) => {
    const rec = getRecommended(dateStr);
    return {
      actual: actualByDateAndLocation.get(`${location}_${dateStr}`) || 0,
      recommended: location === 'øst' ? rec?.['øst'] : rec?.st
    };
  }, [getRecommended, actualByDateAndLocation]);

  // Local date state for navigation
  const [selectedCells, setSelectedCells] = useState([]);
  // Klicka på ett namn → hela raden markeras (lätt att se när den ansatte jobbar)
  const [highlightEmployeeId, setHighlightEmployeeId] = useState(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  // Felsøk: brudd på arbeidslover funnet i oversikten (null = ikke kjørt / av)
  const [debugIssues, setDebugIssues] = useState(null);
  // Slett alle vakter i periode (superadmin)
  const [showDeleteRange, setShowDeleteRange] = useState(false);
  const [delStart, setDelStart] = useState('');
  const [delEnd, setDelEnd] = useState('');
  const [rangeCount, setRangeCount] = useState(null);
  const [deletingRange, setDeletingRange] = useState(false);

  useEffect(() => {
    if (!showDeleteRange || !delStart || !delEnd || delStart > delEnd) { setRangeCount(null); return; }
    let cancelled = false;
    deleteShiftsByDateRange(delStart, delEnd, { dryRun: true })
      .then(r => { if (!cancelled) setRangeCount(r.total); })
      .catch(() => { if (!cancelled) setRangeCount(null); });
    return () => { cancelled = true; };
  }, [showDeleteRange, delStart, delEnd]);

  const handleDeleteRange = async () => {
    if (!delStart || !delEnd) return;
    const n = rangeCount ?? 0;
    if (!window.confirm(`Sikker på at du vil slette ALLE ${n} vakter fra ${delStart} til ${delEnd}?\nDette kan ikke angres!`)) return;
    setDeletingRange(true);
    try {
      const r = await deleteShiftsByDateRange(delStart, delEnd);
      alert(`Slettet ${r.deleted} vakter (${delStart} – ${delEnd})`);
      setShowDeleteRange(false);
    } catch (e) {
      alert('Feil ved sletting: ' + e.message);
    } finally {
      setDeletingRange(false);
    }
  };
  // Detaljvy vid trykk på en vakt-chip (viktig på mobil — kommentar syns ikke i tooltip der)
  const [shiftDetail, setShiftDetail] = useState(null);
  const violationShiftIds = useMemo(() => {
    if (!debugIssues) return new Set();
    return new Set(debugIssues.flatMap(i => i.shiftIds || []));
  }, [debugIssues]);
  const runDebug = () => {
    setDebugIssues(auditShifts(employees, shifts, departments, holidays));
  };
  const [bulkForm, setBulkForm] = useState({
    departmentId: '',
    startTime: defaultShiftTimes?.start || '08:45',
    endTime: defaultShiftTimes?.end || '16:00',
    comment: ''
  });

  const lastSyncedDef = useRef(null);
  useEffect(() => {
    const s0 = defaultShiftTimes?.start, e0 = defaultShiftTimes?.end;
    if (!s0 || !e0) return;
    const last = lastSyncedDef.current;
    if (last && last.s === s0 && last.e === e0) return;
    lastSyncedDef.current = { s: s0, e: e0 };
    setBulkForm(prev => (prev.startTime === '08:45' && prev.endTime === '16:00')
      ? { ...prev, startTime: s0, endTime: e0 }
      : prev);
  }, [defaultShiftTimes]);

  // Filter employees by department if needed
  const filteredEmployees = selectedDepartment 
    ? employees.filter(emp => emp.deptIds?.includes(selectedDepartment))
    : employees;

  // Gruppera efter samma kategori som vaktene i perioden (precis som huvudkalendern)
  const firstDateStr = dates.length ? toDateStr(dates[0]) : '';
  const lastDateStr = dates.length ? toDateStr(dates[dates.length - 1]) : '';
  const categoryGroups = sortCategoriesForUser(
    groupByShiftCategory(filteredEmployees || [], shifts || [], departments || [], firstDateStr, lastDateStr),
    currentUser
  );

  const toggleCell = (dateStr, employeeId, isCtrlOrMeta) => {
    setSelectedCells(prev => {
      const exists = prev.some(c => c.date === dateStr && c.employeeId === employeeId);
      if (exists) {
        return prev.filter(c => !(c.date === dateStr && c.employeeId === employeeId));
      }
      return [...prev, { date: dateStr, employeeId }];
    });
  };

  const uniqueSelectedDates = [...new Set(selectedCells.map(c => c.date))];
  const uniqueSelectedEmployees = [...new Set(selectedCells.map(c => c.employeeId))];

  const handleBulkSave = () => {
    if (!onBulkAddShifts) return;
    onBulkAddShifts(selectedCells, bulkForm);
    setSelectedCells([]);
    setShowBulkModal(false);
  };

  const shiftsInSelectedCells = shifts.filter(s =>
    selectedCells.some(c => c.date === s.date && c.employeeId === s.employeeId)
  );

  const handleBulkDelete = () => {
    if (!onDeleteShift || shiftsInSelectedCells.length === 0) return;
    shiftsInSelectedCells.forEach(shift => onDeleteShift(shift.id));
    setSelectedCells([]);
  };

  const formatDateNo = (dateStr) => {
    const [y, m, d] = dateStr.split('-');
    const days = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'];
    const dt = new Date(Number(y), Number(m) - 1, Number(d));
    return `${d}.${m} (${days[dt.getDay()]})`;
  };

  // embedded=true: rendera som vanlig sida (mobilens framsida) istället för modal
  const content = (
      <div className={embedded
        ? 'bg-white border rounded-lg shadow-sm w-full max-h-[calc(100vh-160px)] overflow-y-auto flex flex-col'
        : 'bg-white border rounded-lg shadow-sm max-w-[95vw] w-full max-h-[90vh] overflow-y-auto flex flex-col'}>
        <div className="flex justify-between items-center p-2 border-b sticky top-0 bg-white z-20">
          <h2 className="text-lg font-semibold">
            {selectedDepartment 
              ? `Oversikt (${departments.find(d => d.id === selectedDepartment)?.name || 'Ukjent'})` 
              : 'Oversiktskalender (Alle)'}
          </h2>
          <div className="flex items-center gap-2">
            {selectedCells.length > 0 && (
              <button
                onClick={() => {
                  setBulkForm(prev => prev.departmentId
                    ? prev
                    : { ...prev, departmentId: selectedDepartment || '' });
                  setShowBulkModal(true);
                }}
                className="px-3 py-1 bg-green-600 text-white rounded text-sm hover:bg-green-700 whitespace-nowrap"
              >
                Ny vakt ({uniqueSelectedEmployees.length} ansatte, {uniqueSelectedDates.length} dager)
              </button>
            )}
            {shiftsInSelectedCells.length > 0 && (
              <button
                onClick={handleBulkDelete}
                className="px-3 py-1 bg-red-600 text-white rounded text-sm hover:bg-red-700 whitespace-nowrap"
              >
                Slett vakter ({shiftsInSelectedCells.length})
              </button>
            )}
            {selectedCells.length > 0 && (
              <button
                onClick={() => setSelectedCells([])}
                className="px-2 py-1 bg-gray-200 rounded text-sm hover:bg-gray-300"
              >
                Nullstill
              </button>
            )}
            {currentUser?.isAdmin && (
              <button
                onClick={() => (debugIssues ? setDebugIssues(null) : runDebug())}
                className={`px-2 py-1 rounded text-sm whitespace-nowrap ${debugIssues ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-yellow-500 text-white hover:bg-yellow-600'}`}
                title="Sjekk alle vakter i oversikten mot arbeidsloven (maks 5 dager/uke, søndager på rad, fridag) og merk brudd"
              >
                {debugIssues ? '✕ Skjul felsøk' : '🔍 Felsøk vakter'}
              </button>
            )}
            {currentUser?.isSuperadmin && onAutoFill && (
              <button
                onClick={() => onAutoFill(dates)}
                className="px-2 py-1 bg-green-600 text-white rounded text-sm hover:bg-green-700 whitespace-nowrap"
                title="Generer vakter automatisk basert på omsetning, søndager, helligdager og ansettelsesprosent"
              >
                Auto-fyll vakter
              </button>
            )}
            {currentUser?.isSuperadmin && (
              <button
                onClick={() => {
                  setDelStart(dates.length ? toDateStr(dates[0]) : '');
                  setDelEnd(dates.length ? toDateStr(dates[dates.length - 1]) : '');
                  setShowDeleteRange(true);
                }}
                className="px-2 py-1 bg-red-600 text-white rounded text-sm hover:bg-red-700 whitespace-nowrap"
                title="Slett ALLE vakter i valgt periode (f.eks. det auto-utfylling har lagt inn)"
              >
                🗑 Slett periode
              </button>
            )}
            {!embedded && onClose && (<button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl">×</button>)}
          </div>
        </div>

        {embedded && (
          <StaffingFeedbackWidget
            currentUser={currentUser}
            staffingFeedback={staffingFeedback}
            onRateStaffing={onRateStaffing}
            getStaffingSummary={getStaffingSummary}
          />
        )}

        {debugIssues && (
          <div className="mb-2 p-3 rounded border bg-white max-h-48 overflow-y-auto" style={{ borderColor: debugIssues.length ? '#dc2626' : '#16a34a' }}>
            <div className="flex justify-between items-center mb-1">
              <strong className="text-sm">
                {debugIssues.length === 0
                  ? '✅ Ingen brudd på arbeidsloven i denne perioden'
                  : `⚠️ ${debugIssues.length} brudd funnet — røde vakter i oversikten må fikses`}
              </strong>
              <button onClick={() => setDebugIssues(null)} className="text-xs text-gray-500 hover:text-gray-700">Skjul</button>
            </div>
            {debugIssues.length > 0 && (
              <ul className="text-xs space-y-1">
                {debugIssues.map((iss, i) => (
                  <li key={i} className="border-l-2 border-red-500 pl-2">
                    <span className="text-red-700 font-medium">{iss.message}</span>
                    <span className="text-gray-600"> — datoer: {iss.dates.join(', ')}.</span>
                    <div className="text-green-700">💡 Forslag: {iss.suggestion}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div
          className={embedded
            ? 'flex-1 min-h-[18rem] overflow-x-auto overflow-y-auto'
            : 'flex-1 min-h-0 overflow-x-auto overflow-y-auto'}
          style={{ overflowX: 'scroll', overflowY: 'scroll' }}
        >
          <table className="w-full border-separate" style={{ tableLayout: 'fixed', minWidth: '4090px', borderSpacing: 0 }}>
            <thead>
              <tr className="border-b">
                <th className="p-1 border-r bg-gray-50 sticky left-0 top-0 z-30" style={{ backgroundColor: '#f9fafb', width: '70px' }}>
                  <div className="flex gap-1 justify-center">
                    <button onClick={() => {
                      const newDate = new Date(overviewDate);
                      newDate.setDate(newDate.getDate() - 7);
                      setOverviewDate(newDate);
                    }} className="px-1 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">Forrige</button>
                    <button onClick={() => setOverviewDate(new Date())} className="px-1 py-0.5 bg-blue-600 text-white rounded text-xs hover:bg-blue-700">Idag</button>
                    <button onClick={() => {
                      const newDate = new Date(overviewDate);
                      newDate.setDate(newDate.getDate() + 7);
                      setOverviewDate(newDate);
                    }} className="px-1 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">Neste</button>
                  </div>
                </th>
                {dates.map((date, index) => {
                  const now = new Date(); now.setHours(0, 0, 0, 0);
                  const isToday = date.toDateString() === new Date().toDateString();
                  const isPast = date < now;
                  return (
                    <th
                      key={index}
                      className={`p-0.5 text-center border-r last:border-r-0 text-xs sticky top-0 z-20 ${isToday ? 'bg-gray-100' : isPast ? 'bg-gray-200' : 'bg-gray-50'}`}
                      style={{ width: '48px' }}
                   >
                      <div className="font-medium text-gray-700 truncate">
                        {date.getDate()}
                      </div>
                      <div className="text-[10px] text-gray-400 leading-tight">
                        {date.toLocaleDateString('no-NO', { weekday: 'short' })}
                      </div>
                      {index % 7 === 0 && (
                        <div className="text-xs text-gray-500">
                          Uke {getWeekNumber(date)}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              <GroupBarsRow
                compact
                dates={dates}
                currentUser={currentUser}
                onAddEvent={onAddGroupEvent}
                onEditEvent={onEditGroupEvent}
                onDeleteEvent={onDeleteGroupEvent}
                onShowOverview={onShowGroupOverview}
              />
              {currentUser?.isSuperadmin && (
                <tr className="border-b bg-blue-50">
                  <td className="p-1 border-r text-xs font-medium text-gray-700 bg-blue-50 sticky left-0 z-10" style={{ minWidth: '70px' }}>
                    Bemanning V/Ø
                  </td>
                  {dates.map((date, dateIndex) => {
                    const dateStr = toDateStr(date);
                    const rec = getRecommended(dateStr);
                    const v = rec?.st;
                    const o = rec?.['øst'];
                    const badgeClass = (r) => {
                      if (!r) return 'px-0.5 rounded bg-gray-200 text-gray-500 font-medium';
                      if (r.actual === r.staff) return 'px-1 rounded bg-green-500 text-white font-bold';
                      if (r.actual < r.staff) return 'px-1 rounded bg-red-600 text-white font-bold';
                      return 'px-1 rounded bg-blue-500 text-white font-bold';
                    };
                    const partTitle = (name, r) => r
                      ? `${name}: rek. ${r.staff}, faktisk ${r.actual} (${new Intl.NumberFormat('no-NO').format(r.amount)} kr)${r.actual === r.staff ? ' — riktig' : r.actual < r.staff ? ` — ${r.staff - r.actual} under` : ` — ${r.actual - r.staff} over`}`
                      : `${name}: ingen data`;
                    const title = v || o
                      ? `Rek. bemanning — ${partTitle('Vest', v)} · ${partTitle('Øst', o)}`
                      : 'Ingen omsättningsdata';
                    return (
                      <td key={dateIndex} className="p-0.5 border-r text-center text-[10px]" title={title}>
                        {rec ? (
                          <span className="inline-flex gap-0.5 justify-center">
                            <span className={badgeClass(v)}>V{v ? v.staff : '–'}</span>
                            <span className={badgeClass(o)}>Ø{o ? o.staff : '–'}</span>
                          </span>
                        ) : (
                          <span className="text-gray-300">·</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              )}
              {[
                { loc: 'øst', label: 'vurdering ø' },
                { loc: 'st', label: 'vurdering v' },
              ].filter(({ loc }) => currentUser?.isSuperadmin || currentUser?.rateLocation === loc)
                .map(({ loc, label }) => (
              <tr key={`rate-${loc}`} className="border-b bg-amber-50" title={`Daglig vurdering av bemanning ${loc === 'øst' ? 'Øst' : 'Vest'}: − = for få på jobb, + = for mange, 0 = passe (lagres, grønt). Klikk flere ganger, −3..+3`}>
                <td className="p-0.5 border-r text-[10px] font-medium text-gray-700 bg-amber-50 sticky left-0 z-10" style={{ minWidth: '70px' }}>
                  {label}
                </td>
                {dates.map((date, dateIndex) => {
                  const dateStr = toDateStr(date);
                  const fb = (staffingFeedback || []).filter(f => f.date === dateStr && f.location === loc);
                  const rec = getRecommended(dateStr);
                  const locRec = loc === 'øst' ? rec?.['øst'] : rec?.st;
                  const sum = fb.reduce((acc, f) => acc + (Number(f.rating) || 0), 0);
                  const mine = currentUser ? fb.find(f => String(f.employeeId) === String(currentUser.id)) : null;
                  const canRate = !!(currentUser && onRateStaffing && (currentUser.isSuperadmin || currentUser.rateLocation === loc));
                  const badgeClass = sum > 0
                    ? 'px-1 rounded bg-blue-500 text-white font-bold'
                    : sum < 0
                      ? 'px-1 rounded bg-red-600 text-white font-bold'
                      : 'px-1 rounded bg-green-500 text-white font-bold';
                  const revText = locRec ? `Omsetning: ${new Intl.NumberFormat('no-NO').format(locRec.amount)} kr · rek. ${locRec.staff}, faktisk ${locRec.actual}` : 'Ingen omsetningsdata';
                  const fbTitle = (fb.length
                    ? fb.map(f => {
                      const r = Number(f.rating);
                      const comment = f.comment ? ` — Kommentar: ${f.comment}` : '';
                      return `${f.employeeName || f.employeeId}: ${r > 0 ? '+' + r : r} (${r > 0 ? 'for mange' : r < 0 ? 'for få' : 'passe'})${comment}`;
                    }).join('\n') + '\n'
                    : 'Ingen vurderinger ennå — bruk −/+ for å vurdere bemanningen\n') + revText;
                  return (
                    <td key={dateIndex} className="p-0.5 border-r text-center text-[9px]" title={fbTitle}>
                      {fb.length > 0 && (
                        <span className={badgeClass}>{sum > 0 ? `+${sum}` : `${sum}`}{fb.length > 1 ? `·${fb.length}` : ''}{fb.some(f => f.comment?.trim()) ? ' 💬' : ''}</span>
                      )}
                      {locRec && (
                        <span className="block text-[7px] text-gray-400 leading-3">{new Intl.NumberFormat('no-NO', { notation: 'compact' }).format(locRec.amount)}</span>
                      )}
                      {canRate && (
                        <span className="inline-flex gap-px ml-0.5 align-middle" title="Klikk + eller − flere ganger for å vurdere: −3..+3 (− = for få på jobb, + = for mange, 0 = passe lagres grønt)">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); const cur = mine ? Number(mine.rating) : 0; onRateStaffing(dateStr, loc, Math.max(-3, cur - 1)); }}
                            className="px-0.5 rounded border text-[8px] leading-3 bg-white text-gray-600 border-gray-300 hover:bg-red-100"
                          >−</button>
                          <span className={`px-0.5 rounded text-[8px] leading-3 font-bold ${!mine ? 'text-gray-400' : Number(mine.rating) > 0 ? 'text-blue-700' : Number(mine.rating) < 0 ? 'text-red-700' : 'text-green-600'}`}>
                            {mine ? (Number(mine.rating) > 0 ? `+${mine.rating}` : `${mine.rating}`) : '0'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); const cur = mine ? Number(mine.rating) : 0; onRateStaffing(dateStr, loc, Math.min(3, cur + 1)); }}
                            className="px-0.5 rounded border text-[8px] leading-3 bg-white text-gray-600 border-gray-300 hover:bg-blue-100"
                          >+</button>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
                ))}
                            {categoryGroups.flatMap(([category, categoryEmployees]) => [
                <tr key={`cat-${category}`} className="border-b-2 border-gray-700 bg-gray-700 text-white">
                  <td
                    className="py-px px-3 border-r font-semibold text-xs uppercase tracking-wide sticky left-0 z-10"
                    style={{ backgroundColor: '#374151', minWidth: '70px' }}
                  >
                    {category}
                  </td>
                  <td colSpan={dates.length} style={{ backgroundColor: '#374151' }} />
                </tr>,
                ...categoryEmployees.map((employee) => {
                  const isRowHighlighted = highlightEmployeeId === employee.id;
                  return (
                <tr key={`${category}-${employee.id}`} className="border-b last:border-b-0">
                  <td
                    className="p-1 border-r font-medium sticky left-0 z-10 cursor-pointer select-none"
                    style={{ backgroundColor: isRowHighlighted ? '#fde68a' : '#f9fafb', width: '70px' }}
                    title="Klikk for å markere hele raden"
                    onClick={() => setHighlightEmployeeId(isRowHighlighted ? null : employee.id)}
                  >
                    <div className="flex items-center gap-1 text-sm truncate">
                      <span className="truncate">{employee.name}</span>
                      {employee.isAdmin && <span className="text-xs bg-yellow-100 text-yellow-800 px-1 rounded">Admin</span>}
                    </div>
                  </td>
                  {dates.map((date, dateIndex) => {
                    const year = date.getFullYear();
                    const month = String(date.getMonth() + 1).padStart(2, '0');
                    const day = String(date.getDate()).padStart(2, '0');
                    const dateStr = `${year}-${month}-${day}`;
                    // Alla skift för den anställda i denna kategori, oavsett avdelning
                    const shiftsForDay = getShiftsForDateAndEmployee(dateStr, employee.id);
                    const holiday = isHoliday(dateStr);
                    const vacation = isVacation(dateStr);
                    const sunday = isSunday(date);
                    const now0 = new Date(); now0.setHours(0, 0, 0, 0);
                    const isToday = date.toDateString() === new Date().toDateString();
                    const isPast = date < now0;

                    let bgStyle = { backgroundColor: 'white', minWidth: '20px' };
                    if (isToday) {
                      bgStyle = { ...bgStyle, backgroundColor: '#f3f4f6' };
                    } else if (isPast) {
                      bgStyle = { ...bgStyle, backgroundColor: '#e9eaee' };
                    } else if (holiday) {
                      bgStyle = { ...bgStyle, backgroundColor: holidayColor };
                    } else if (sunday) {
                      bgStyle = { ...bgStyle, backgroundColor: sundayColor };
                    } else if (vacation) {
                      bgStyle = { ...bgStyle, backgroundColor: vacationColor };
                    }

                    const isCellSelected = selectedCells.some(c => c.date === dateStr && c.employeeId === employee.id);
                    let cellStyle = isCellSelected ? { ...bgStyle, backgroundColor: '#86efac' } : bgStyle;
                    if (isRowHighlighted) cellStyle = { ...cellStyle, boxShadow: 'inset 0 0 0 2px #f59e0b' };
                    return (
                      <td
                        key={dateIndex}
                        className="p-0.5 border-r border-b h-auto relative text-[10px] cursor-pointer"
                        style={cellStyle}
                        onClick={(e) => toggleCell(dateStr, employee.id, e.ctrlKey || e.metaKey)}
                      >
                        {shiftsForDay.length > 0 && (
                          <div className="flex flex-wrap gap-0.5">
                            {shiftsForDay.map((shift, shiftIndex) => {
                              const deptColor = getDeptColor(shift.departmentId);
                              const deptName = getDeptName(shift.departmentId);
                              
                              const isViolation = violationShiftIds.has(shift.id);
                              return (
                                <div
                                  key={shiftIndex}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShiftDetail({ shift, employeeName: employee.name, dateStr });
                                  }}
                                  className="p-0.5 rounded text-xs text-white font-medium truncate cursor-pointer"
                                  style={{
                                    backgroundColor: deptColor,
                                    ...(isViolation ? { boxShadow: '0 0 0 2px #dc2626', outline: '1px solid #dc2626' } : {})
                                  }}
                                  title={`${employee.name}: ${shift.startTime}-${shift.endTime} (${deptName})${shift.comment ? `: ${shift.comment}` : ''}${currentUser?.isSuperadmin && shift.autoFilled ? ' (auto-utfylt)' : ''}${isViolation ? ' ⚠️ BRUDD på arbeidslov — se felsøk-panelet' : ''}`}
                                >
                                  {deptName === 'Fri' ? 'Fri' : deptName === 'Ferie' ? 'Ferie' : shift.startTime}
                                  {shift.comment ? ' 💬' : ''}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
                  );
                })
              ])}
            </tbody>
          </table>
        </div>
        {shiftDetail && (
          <div
            className="fixed inset-0 bg-black bg-opacity-40 z-[60] flex items-center justify-center p-4"
            onClick={() => setShiftDetail(null)}
          >
            <div
              className="bg-white rounded-lg shadow-xl max-w-sm w-full p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-start mb-3">
                <h3 className="font-bold text-gray-800">Vaktdetaljer</h3>
                <button
                  onClick={() => setShiftDetail(null)}
                  className="text-gray-500 hover:text-gray-700 text-lg leading-none"
                  title="Lukk"
                >
                  ×
                </button>
              </div>

              <div className="space-y-1 text-sm text-gray-700">
                <p><span className="font-medium">Ansatt:</span> {shiftDetail.employeeName}</p>
                <p><span className="font-medium">Dato:</span> {new Date(shiftDetail.dateStr + 'T00:00:00').toLocaleDateString('no-NO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
                <p><span className="font-medium">Tid:</span> {shiftDetail.shift.startTime}–{shiftDetail.shift.endTime}</p>
                <p>
                  <span className="font-medium">Avdeling:</span>{' '}
                  <span
                    className="inline-block px-2 py-0.5 rounded text-white text-xs"
                    style={{ backgroundColor: getDeptColor(shiftDetail.shift.departmentId) }}
                  >
                    {getDeptName(shiftDetail.shift.departmentId)}
                  </span>
                </p>
                {shiftDetail.shift.comment ? (
                  <p className="whitespace-pre-wrap"><span className="font-medium">Kommentar:</span> {shiftDetail.shift.comment}</p>
                ) : (
                  <p className="text-gray-400 italic">Ingen kommentar</p>
                )}
              </div>

              {currentUser?.isAdmin && (
                <div className="flex gap-2 mt-4">
                  <button
                    onClick={() => {
                      onEditShift?.(shiftDetail.shift, shiftDetail.employeeName);
                      setShiftDetail(null);
                    }}
                    className="flex-1 px-3 py-1.5 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
                  >
                    Rediger
                  </button>
                  <button
                    onClick={() => {
                      onDeleteShift(shiftDetail.shift.id);
                      setShiftDetail(null);
                    }}
                    className="flex-1 px-3 py-1.5 bg-red-100 text-red-700 border border-red-200 rounded text-sm hover:bg-red-200"
                  >
                    Slett
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {showBulkModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
            <div className="bg-white p-6 rounded-lg shadow-lg max-w-md w-full border max-h-[85vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4 border-b pb-2">
                <h2 className="text-xl font-semibold">
                  Ny vakt ({uniqueSelectedEmployees.length} ansatte × {uniqueSelectedDates.length} {uniqueSelectedDates.length === 1 ? 'dag' : 'dager'})
                </h2>
                <button onClick={() => setShowBulkModal(false)} className="text-gray-400 hover:text-gray-600">✕</button>
              </div>
              <div className="space-y-4">
                <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                  <p className="text-sm text-blue-800">
                    <strong>{selectedCells.length} vakter</strong> vil bli opprettet:
                  </p>
                  <p className="text-xs text-blue-700 mt-1">
                    {[...uniqueSelectedDates].sort().map(d => formatDateNo(d)).join(', ')}
                  </p>
                  <p className="text-xs text-gray-600 mt-1">
                    Celler der ansatte allerede har vakt hoppes over.
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Avdeling</label>
                  <select
                    value={bulkForm.departmentId}
                    onChange={(e) => setBulkForm(prev => ({ ...prev, departmentId: e.target.value }))}
                    className="w-full p-2 border rounded"
                  >
                    <option value="">Velg avdeling</option>
                    {(departments || []).filter(dept => dept).map(dept => (
                      <option key={dept.id} value={dept.id}>{dept.name}</option>
                    ))}
                  </select>
                </div>
                {shiftTemplates.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium mb-1">Vaktmal</label>
                    <select
                      value=""
                      onChange={(e) => {
                        const t = shiftTemplates.find(t => t.id === e.target.value);
                        if (t) setBulkForm(prev => ({ ...prev, startTime: t.startTime, endTime: t.endTime }));
                      }}
                      className="w-full p-2 border rounded"
                    >
                      <option value="">Velg vaktmal…</option>
                      {shiftTemplates.slice().sort((a, b) => (a.startTime || '').localeCompare(b.startTime || '')).map(t => (
                        <option key={t.id} value={t.id}>{t.name ? `${t.name} (${t.startTime}-${t.endTime})` : `${t.startTime}-${t.endTime}`}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Starttid</label>
                    <input
                      type="time"
                      value={bulkForm.startTime}
                      onChange={(e) => setBulkForm(prev => ({ ...prev, startTime: e.target.value }))}
                      className="w-full p-2 border rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Sluttid</label>
                    <input
                      type="time"
                      value={bulkForm.endTime}
                      onChange={(e) => setBulkForm(prev => ({ ...prev, endTime: e.target.value }))}
                      className="w-full p-2 border rounded"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Kommentar / Arbeidsoppgave</label>
                  <textarea
                    value={bulkForm.comment}
                    onChange={(e) => setBulkForm(prev => ({ ...prev, comment: e.target.value }))}
                    className="w-full p-2 border rounded"
                    placeholder="Skriv en kommentar om arbeidsoppgaven..."
                    rows={2}
                  />
                </div>
                <div className="flex gap-2 pt-4 border-t">
                  <button
                    onClick={handleBulkSave}
                    className="px-4 py-2 bg-green-600 text-white rounded border border-green-600 hover:bg-green-700 flex-1"
                  >
                    Lagre {selectedCells.length} vakter
                  </button>
                  <button
                    onClick={() => setShowBulkModal(false)}
                    className="px-4 py-2 bg-gray-200 rounded border hover:bg-gray-300 flex-1"
                  >
                    Avbryt
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {showDeleteRange && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white p-6 rounded-lg shadow-lg max-w-md w-full border">
            <div className="flex justify-between items-center mb-4 border-b pb-2">
              <h2 className="text-xl font-semibold text-red-700">
                🗑 Slett alle vakter i periode
              </h2>
              <button onClick={() => setShowDeleteRange(false)} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>
            <p className="text-sm text-gray-600 mb-3">
              Dette sletter <strong>alle vakter for alle ansatte</strong> i valgt periode — f.eks. alt auto-utfylling har lagt inn. Kan ikke angres.
            </p>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block text-sm font-medium mb-1">Fra dato</label>
                <input type="date" value={delStart} onChange={(e) => setDelStart(e.target.value)} className="w-full p-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Til dato</label>
                <input type="date" value={delEnd} onChange={(e) => setDelEnd(e.target.value)} className="w-full p-2 border rounded" />
              </div>
            </div>
            <p className="text-sm mb-4">
              {delStart && delEnd && delStart <= delEnd
                ? (rangeCount === null ? 'Teller vakter…' : <span><strong>{rangeCount} vakter</strong> i denne perioden vil bli slettet.</span>)
                : 'Velg gyldig periode.'}
            </p>
            <div className="flex gap-2">
              <button
                onClick={handleDeleteRange}
                disabled={deletingRange || !rangeCount}
                className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50 flex-1"
              >
                {deletingRange ? 'Sletter…' : `Slett ${rangeCount ?? 0} vakter`}
              </button>
              <button onClick={() => setShowDeleteRange(false)} className="px-4 py-2 bg-gray-200 rounded hover:bg-gray-300 flex-1">
                Avbryt
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
  );
  if (embedded) return content;
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      {content}
    </div>
  );
}

export default OverviewCalendar;
