import { getISOWeekNumber } from '../utils/weekNumber';
import { toLocalYMD } from '../utils/dates';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import GroupBarsRow from './GroupBarsRow';
import { subscribeToGroupEvents } from '../firebase';


export const EMPLOYEE_CATEGORIES = ['Skiutleie Øst', 'Skiutleie Vest', 'Butikk Øst', 'Butikk Vest', 'Skiskole', 'Ekstra', 'Admin'];

export const inferCategory = (employee) => {
  if (employee.category && EMPLOYEE_CATEGORIES.includes(employee.category)) {
    return employee.category;
  }
  const deptIds = employee.deptIds || [];
  if (deptIds.includes('dept-4')) return 'Butikk Vest';
  if (deptIds.includes('dept-3')) return 'Skiskole';
  return 'Skiutleie Vest';
};

export const deptNameToCategory = (deptName) => {
  const n = (deptName || '').toLowerCase();
  if (!n || n === 'fri' || n === 'ferie' || n.includes('heis')) return null;
  // Skiskole före øst/vest: «Skiskole Vest» är Skiskole, inte Skiutleie Vest
  if (n.includes('skiskole')) return 'Skiskole';
  if (n.includes('skolegrupper')) return 'Skiutleie Vest';
  if (n.includes('butikk')) return n.includes('øst') || n.includes('ost') ? 'Butikk Øst' : 'Butikk Vest';
  if (n.includes('øst') || n.includes('ost')) return 'Skiutleie Øst';
  if (n.includes('vest')) return 'Skiutleie Vest';
  return null;
};

export const SHIFTS_BY_CATEGORY = (allShifts, category, deptNameById) => {
  return (allShifts || []).filter(shift => {
    const deptName = (deptNameById.get(shift.departmentId) || '').toLowerCase();
    if (deptName === 'fri' || deptName === 'ferie' || deptName.includes('heis')) return true;
    // Skiskole-vakter syns bara under Skiskole — aldrig under Skiutleie/Butikk
    if (deptName.includes('skiskole')) return category === 'Skiskole';
    if (category === 'Skiutleie Vest') return deptName.includes('vest') || deptName.includes('skolegrupper');
    if (category === 'Skiutleie Øst') return deptName.includes('øst') || deptName.includes('ost');
    if (category === 'Butikk Vest') return deptName.includes('butikk') && deptName.includes('vest');
    if (category === 'Butikk Øst') return deptName.includes('butikk') && (deptName.includes('øst') || deptName.includes('ost'));
    if (category === 'Skiskole') return deptName.includes('skiskole');
    return false;
  });
};

const EMPTY_SHIFTS = [];

const buildShiftIndex = (allShifts) => {
  const map = new Map();
  for (const shift of allShifts || []) {
    if (!shift || !shift.date) continue;
    const key = `${String(shift.employeeId)}|${shift.date}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(shift);
  }
  return map;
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

// Anställda låses till sin kategori (employee.category / inferCategory) — vanliga anställda
// visas i exakt EN kategori, och där visas ALLA deras skift oavsett avdelning (per Bjørn
// 2026-11-25). UNDANTAG: Extra och Admin "hoppar in" även i de kategorier där de har vakter
// i perioden — annars syns inte deras vakter där de faktiskt jobbar.
export const groupByShiftCategory = (employeeList, allShifts, allDepartments, firstDate, lastDate) => {
  const deptNameById = new Map((allDepartments || []).filter(Boolean).map(d => [d.id, d.name || d.id]));
  const catsByEmp = new Map(); // employeeId -> Set(kategorier från skift i perioden)
  for (const shift of allShifts || []) {
    if (!shift.date || shift.date < firstDate || shift.date > lastDate) continue;
    const cat = deptNameToCategory(deptNameById.get(shift.departmentId));
    if (!cat) continue;
    const k = String(shift.employeeId);
    if (!catsByEmp.has(k)) catsByEmp.set(k, new Set());
    catsByEmp.get(k).add(cat);
  }
  const groups = new Map();
  for (const category of EMPLOYEE_CATEGORIES) groups.set(category, []);
  for (const employee of employeeList || []) {
    const base = inferCategory(employee);
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(employee);
    if (base === 'Ekstra' || base === 'Admin') {
      for (const cat of catsByEmp.get(String(employee.id)) || []) {
        if (cat !== base && groups.has(cat) && !groups.get(cat).includes(employee)) {
          groups.get(cat).push(employee);
        }
      }
    }
  }
  return [...groups.entries()].filter(([, emps]) => emps.length > 0);
};

const groupByCategory = (employeeList) => {
  const groups = new Map();
  for (const category of EMPLOYEE_CATEGORIES) {
    groups.set(category, []);
  }
  for (const employee of employeeList) {
    const category = inferCategory(employee);
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(employee);
  }
  return [...groups.entries()].filter(([, emps]) => emps.length > 0);
};

function ShiftCalendar({
  employees = [],
  shifts = [],
  selectedDepartment,
  currentDate,
  departments = [],
  holidays = [],
  vacations = {},
  currentUser,
  onAddShift,
  onDeleteShift,
  onEditShift,
  showHistory = true,
  selectedDates = [],
  selectedEmployeeForBulk = null,
  onDateSelection,
  onClearSelection,
  onNavigateWeek,
  onAddGroupEvent,
  onEditGroupEvent,
  onDeleteGroupEvent,
  onShowGroupOverview
}) {
  const shortenComment = (comment, maxWords = 2) => {
    if (!comment) return '';
    const words = comment.trim().split(/\s+/);
    if (words.length <= maxWords) return words.join(' ');
    return words.slice(0, maxWords).join(' ') + '...';
  };

  const dates = useMemo(() => {
    const result = [];
    const startDate = new Date(currentDate);
    startDate.setHours(0, 0, 0, 0);

    const dayOfWeek = startDate.getDay();
    const daysToSubtract = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    startDate.setDate(startDate.getDate() - daysToSubtract);

    const startWeek = showHistory ? -1 : 0;

    for (let week = startWeek; week < 32; week++) {
      for (let day = 0; day < 7; day++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + week * 7 + day);
        date.setHours(0, 0, 0, 0);
        result.push(date);
      }
    }
    return result;
  }, [currentDate, showHistory]);
  const deptNameById = useMemo(() => new Map((departments || []).filter(Boolean).map(d => [d.id, (d.name || '').toLowerCase()])), [departments]);
  const firstDateStr = dates.length ? `${dates[0].getFullYear()}-${String(dates[0].getMonth() + 1).padStart(2, '0')}-${String(dates[0].getDate()).padStart(2, '0')}` : '';
  const lastDateStr = dates.length ? `${dates[dates.length - 1].getFullYear()}-${String(dates[dates.length - 1].getMonth() + 1).padStart(2, '0')}-${String(dates[dates.length - 1].getDate()).padStart(2, '0')}` : '';
  const shiftIndex = useMemo(() => buildShiftIndex(shifts), [shifts]);
  const categoryGroups = useMemo(() => {
    const groups = groupByShiftCategory(employees || [], shifts, departments, firstDateStr, lastDateStr);
    return sortCategoriesForUser(groups, currentUser);
  }, [employees, shifts, departments, firstDateStr, lastDateStr, currentUser]);
  const shiftsForCell = useCallback((category, employeeId, dateStr) => {
    // Alla skift för anställda i kategorin, oavsett avdelning (kategori-lås, se groupByShiftCategory)
    return shiftIndex.get(`${String(employeeId)}|${dateStr}`) || EMPTY_SHIFTS;
  }, [shiftIndex]);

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
    return shifts.filter(shift => shift.date === date && shift.employeeId === employeeId);
  }, [shifts]);

  const getDeptColor = useCallback((deptId) => {
    const dept = (departments || []).find(d => d && d.id === deptId);
    return dept ? dept.color : '#3B82F6';
  }, [departments]);

  const getDeptName = useCallback((deptId) => {
    const dept = (departments || []).find(d => d && d.id === deptId);
    return dept ? dept.name : deptId;
  }, [departments]);

  const isDateSelected = useCallback((dateStr, employeeId) => {
    return selectedDates.some(d => d.date === dateStr && d.employeeId === employeeId);
  }, [selectedDates]);

  const lastClickedRef = useRef(null);

  const handleDateClick = useCallback((dateStr, employeeId, event) => {
    if (!currentUser?.isAdmin) return;

    // Check if this date is already selected for this employee
    const alreadySelected = selectedDates.some(d => d.date === dateStr && d.employeeId === employeeId);
    
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      // Multi-select: toggle selection
      if (alreadySelected) {
        onDateSelection(selectedDates.filter(d => !(d.date === dateStr && d.employeeId === employeeId)));
      } else {
        onDateSelection([...selectedDates, { date: dateStr, employeeId }]);
      }
    } else {
      // Single click: toggle selection (no need for Ctrl/Shift)
      if (alreadySelected) {
        // Clicking an already selected date - remove it
        onDateSelection(selectedDates.filter(d => !(d.date === dateStr && d.employeeId === employeeId)));
      } else {
        onDateSelection([...selectedDates, { date: dateStr, employeeId }]);
      }
    }

    lastClickedRef.current = dateStr;
  }, [selectedDates, onDateSelection, currentUser]);

  const [shiftDetail, setShiftDetail] = useState(null);

  // Mobilvy: ukesstrimmel + én dag om gangen (under md). En ENDA prenumeration
  // på gruppeevents delas mellan skrivebordstabellen (GroupBarsRow) och mobilvyn,
  // så vi ikke dubblerar Firestore-läsningar (jfr #117).
  const [groupEvents, setGroupEvents] = useState([]);
  useEffect(() => subscribeToGroupEvents(evs => setGroupEvents(evs)), []);
  const [mobileDateStr, setMobileDateStr] = useState(null);
  const [mobileGroupEvent, setMobileGroupEvent] = useState(null);

  // Mobilvyn visar alltid aktuell uke (den uken currentDate ligger i)
  const weekDates = useMemo(() => {
    const start = showHistory ? 7 : 0;
    return dates.slice(start, start + 7);
  }, [dates, showHistory]);

  const mobileDate = useMemo(() => {
    if (mobileDateStr) {
      const found = weekDates.find(d => toLocalYMD(d) === mobileDateStr);
      if (found) return found;
    }
    const today = weekDates.find(d => toLocalYMD(d) === toLocalYMD(new Date()));
    if (today) return today;
    const cur = new Date(currentDate);
    return weekDates.find(d => d.getDay() === cur.getDay()) || weekDates[0];
  }, [mobileDateStr, weekDates, currentDate]);

  const mobileDateStrEff = mobileDate ? toLocalYMD(mobileDate) : '';
  // Gruppeevents per dag i aktuell vecka (visas som prickar i mobilvyns dagskolumner)
  const groupEventsByDay = useMemo(() => {
    const m = new Map(weekDates.map(d => [toLocalYMD(d), []]));
    for (const ev of groupEvents || []) {
      const from = ev.pickupDate || ev.dropoffDate;
      const to = ev.dropoffDate || ev.pickupDate;
      if (!from || !to) continue;
      for (const ds of m.keys()) {
        if (ds >= from && ds <= to) m.get(ds).push(ev);
      }
    }
    return m;
  }, [groupEvents, weekDates]);
  // Mobilvyn är en horisontellt scrollbar veckovy — refs för att scrolla till vald dag
  const dayColRefs = useRef({});
  useEffect(() => {
    const el = dayColRefs.current[mobileDateStrEff];
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [mobileDateStrEff]);

  const formatDetailDate = (dateStr) => {
    if (!dateStr) return '';
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('no-NO', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
  };

  const sundayColor = '#FCA5A5';
  const holidayColor = '#F87171';
  const vacationColor = '#FEF3C7';

  return (
    <div className="bg-white border rounded-lg shadow-sm overflow-y-auto max-h-[calc(100vh-160px)]">
      {/* Skrivebord (md+): full uke-tabell */}
      <div className="hidden md:block overflow-x-auto">
      <table className="w-full border-separate min-w-[800px]" style={{ borderSpacing: 0 }}>
          <thead>
            <tr className="border-b">
              <th className="p-1 border-r bg-gray-50 sticky left-0 top-0 z-30 min-w-[100px] md:min-w-[140px] lg:min-w-[180px]">
                {onNavigateWeek && (
                  <div className="flex gap-1 justify-center">
                    <button onClick={() => onNavigateWeek(-7)} className="px-1 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">Forrige</button>
                    <button onClick={() => onNavigateWeek('today')} className="px-1 py-0.5 bg-blue-600 text-white rounded text-xs hover:bg-blue-700">Idag</button>
                    <button onClick={() => onNavigateWeek(7)} className="px-1 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">Neste</button>
                  </div>
                )}
              </th>
              {dates.map((date, index) => {
                const isToday = date.toDateString() === new Date().toDateString();
                return (
                  <th
                    key={index}
                    className={`p-1 md:p-2 text-center border-r last:border-r-0 text-xs md:text-sm sticky top-0 z-20 ${isToday ? 'bg-gray-100' : 'bg-gray-50'}`}
                  >
                    <div className="font-medium text-gray-700 truncate">
                      {date.toLocaleDateString('no-NO', { timeZone: 'Europe/Oslo', weekday: 'short', day: 'numeric', month: 'short' })}
                    </div>
                    <div className="hidden md:block text-xs text-gray-500">
                      Uke {getWeekNumber(date)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
          <GroupBarsRow
            dates={dates}
            externalEvents={groupEvents}
            currentUser={currentUser}
            onAddEvent={onAddGroupEvent}
            onEditEvent={onEditGroupEvent}
            onDeleteEvent={onDeleteGroupEvent}
            onShowOverview={onShowGroupOverview}
          />
            {categoryGroups.flatMap(([category, categoryEmployees]) => [
              <tr key={`cat-${category}`} className="border-b-2 border-gray-700 bg-gray-700 text-white">
                <td
                  className="p-1 px-3 border-r font-semibold text-sm uppercase tracking-wide sticky left-0 z-10 min-w-[100px] md:min-w-[140px] lg:min-w-[180px]"
                  style={{ backgroundColor: '#374151' }}
                >
                  {category}
                </td>
                <td colSpan={dates.length} style={{ backgroundColor: '#374151' }} />
              </tr>,
              ...categoryEmployees.map((employee) => (
              <tr key={`${category}-${employee.id}`} className="border-b last:border-b-0">
                <td className="p-1 md:p-2 border-r font-medium bg-gray-50 sticky left-0 z-10 min-w-[100px] md:min-w-[140px] lg:min-w-[180px] max-w-[140px] md:max-w-[180px] lg:max-w-[250px]">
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
                  const shiftsForDay = shiftsForCell(category, employee.id, dateStr);
                  const holiday = isHoliday(dateStr);
                  const vacation = isVacation(dateStr);
                  const sunday = isSunday(date);
                  const isToday = date.toDateString() === new Date().toDateString();

                  let bgStyle = { backgroundColor: 'white' };
                  if (isToday) {
                    bgStyle = { backgroundColor: '#f3f4f6' };
                  } else if (holiday) {
                    bgStyle = { backgroundColor: holidayColor };
                  } else if (sunday) {
                    bgStyle = { backgroundColor: sundayColor };
                  } else if (vacation) {
                    bgStyle = { backgroundColor: vacationColor };
                  }

                  const isSelected = isDateSelected(dateStr, employee.id);
                  const hasShift = shiftsForDay.length > 0;
                  const isBulkMode = selectedEmployeeForBulk !== null;
                  const isForSelectedEmployee = !selectedEmployeeForBulk || employee.id === selectedEmployeeForBulk;

                  return (
                    <td
                      key={dateIndex}
                      className="p-1 border-r border-b h-10 md:h-14 min-w-[70px] md:min-w-[90px] relative text-xs"
                      style={{
                        ...bgStyle,
                        ...(isSelected ? { backgroundColor: '#DBEAFE' } : {})
                      }}
                    >
                      {hasShift ? (
                        <>
                          <div className="flex flex-col gap-1">
                            {shiftsForDay.map((shift, shiftIndex) => {
                              const dept = (departments || []).find(d => d && d.id === shift.departmentId);
                              const deptName = dept ? dept.name : shift.departmentId;
                              const deptColor = dept ? dept.color : '#3B82F6';
                              
                              return (
                                <div
                                  key={shiftIndex}
                                  className="p-1 rounded text-xs text-white font-medium group relative"
                                  style={{ backgroundColor: deptColor }}
                                  title={`${shift.startTime}-${shift.endTime} (${deptName})${shift.comment ? `: ${shift.comment}` : ''}${currentUser?.isSuperadmin && shift.autoFilled ? ' (auto-utfylt)' : ''}`}
                                >
                                  <div
                                    className="flex items-center justify-center gap-1 truncate cursor-pointer"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      e.preventDefault();
                                      setShiftDetail({
                                        shift,
                                        employeeName: employee.name,
                                        dateStr
                                      });
                                    }}
                                  >
                                    <span className="truncate">
                                      {deptName === 'Fri' ? 'Fri' : deptName === 'Ferie' ? 'Ferie' : `${shift.startTime}-${shift.endTime}`}
                                    </span>
                                    {shift.comment && <span className="shrink-0 text-[10px]" title={shift.comment}>💬</span>}
                                  </div>
                                  {currentUser?.isAdmin && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        onEditShift(shift, employee.name);
                                      }}
                                      className="absolute top-0.5 right-0.5 hidden group-hover:flex items-center justify-center w-4 h-4 bg-white bg-opacity-80 text-gray-800 rounded text-[10px] leading-none hover:bg-opacity-100"
                                      title="Rediger kommentar"
                                    >
                                      ✎
                                    </button>
                                  )}

                                </div>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <>
                          {currentUser?.isAdmin && (
                            <div
                              className="w-full h-full relative"
                              onClick={(e) => {
                                handleDateClick(dateStr, employee.id, e);
                              }}
                              title={isSelected ? "Dato valgt - klikk igjen for \u00e5 avvelge" : "Klikk for \u00e5 velge dato"}
                            >
                              {isSelected ? (
                                <span className="text-blue-700">Valgt</span>
                              ) : (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAddShift(employee.id, dateStr, selectedDepartment);
                                  }}
                                  className="text-xs text-blue-600 hover:text-blue-800 p-0.5 w-full text-left"
                                  title="Legg til"
                                >
                                  + Legg til
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
              ))
            ])}
          </tbody>
        </table>
      </div>

      {/* Mobil (under md): ukesstrimmel + én dag om gangen */}
      <div className="md:hidden">
        {/* Sticky topp: ukesstrimmel (alla 7 dagar syns = översikt) + uke-navigering */}
        <div className="sticky top-0 z-20 bg-gray-50 border-b shadow-sm">
          <div className="flex">
            {weekDates.map((d, i) => {
              const ds = toLocalYMD(d);
              const selected = mobileDate && ds === mobileDateStrEff;
              const today = ds === toLocalYMD(new Date());
              const hol = isHoliday(ds);
              const sun = isSunday(d);
              const showMonth = i === 0 || d.getMonth() !== weekDates[i - 1].getMonth();
              let bg = 'bg-white';
              if (hol) bg = 'bg-red-300';
              else if (sun) bg = 'bg-red-200';
              if (today && !selected) bg = 'bg-gray-200';
              if (selected) bg = 'bg-blue-600';
              return (
                <button
                  key={ds}
                  onClick={() => setMobileDateStr(ds)}
                  className={`flex-1 py-2 text-center border-r last:border-r-0 leading-tight ${bg} ${selected ? 'text-white font-bold' : 'text-gray-700'}`}
                >
                  <div className="text-[10px] uppercase">{d.toLocaleDateString('no-NO', { weekday: 'short' })}</div>
                  <div className="text-base font-bold">{d.getDate()}</div>
                  {showMonth && <div className="text-[9px]">{d.toLocaleDateString('no-NO', { month: 'short' })}</div>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-center gap-1 px-2 py-1 bg-gray-100 border-t">
            <button onClick={() => onNavigateWeek && onNavigateWeek(-7)} className="px-2 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">‹ Uke</button>
            <button onClick={() => onNavigateWeek && onNavigateWeek('today')} className="px-2 py-0.5 bg-blue-600 text-white rounded text-xs hover:bg-blue-700">Idag</button>
            <button onClick={() => onNavigateWeek && onNavigateWeek(7)} className="px-2 py-0.5 bg-gray-200 rounded text-xs hover:bg-gray-300">Uke ›</button>
            <span className="text-[10px] text-gray-500 ml-1">Uke {mobileDate && getWeekNumber(mobileDate)}</span>
            {currentUser?.isAdmin && onAddGroupEvent && (
              <button onClick={onAddGroupEvent} className="px-2 py-0.5 bg-purple-600 text-white rounded text-xs hover:bg-purple-700">+ Gruppe</button>
            )}
          </div>
        </div>

        {/* Horisontellt scrollbar kompakt veckovy — svep för att se alla dagar */}
        <div className="overflow-x-auto">
          <table className="border-separate" style={{ borderSpacing: 0 }}>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-gray-50 border-r p-1 w-[92px] min-w-[92px] text-left text-[10px] uppercase text-gray-500">
                  Ansatt
                </th>
                {weekDates.map((d, i) => {
                  const ds = toLocalYMD(d);
                  const selected = ds === mobileDateStrEff;
                  const today = ds === toLocalYMD(new Date());
                  const hol = isHoliday(ds);
                  const sun = isSunday(d);
                  const showMonth = i === 0 || d.getMonth() !== weekDates[i - 1].getMonth();
                  let bg = 'bg-gray-50';
                  if (hol) bg = 'bg-red-300';
                  else if (sun) bg = 'bg-red-200';
                  if (today && !selected) bg = 'bg-gray-200';
                  if (selected) bg = 'bg-blue-600';
                  const todaysEvents = groupEventsByDay.get(ds) || [];
                  return (
                    <th
                      key={ds}
                      ref={el => { dayColRefs.current[ds] = el; }}
                      className={`border-r last:border-r-0 p-0.5 text-center min-w-[64px] w-[64px] ${bg}`}
                    >
                      <div className={`text-[9px] uppercase ${selected ? 'text-blue-100' : 'text-gray-500'}`}>
                        {d.toLocaleDateString('no-NO', { weekday: 'short' })}
                      </div>
                      <div className={`text-xs font-bold ${selected ? 'text-white' : 'text-gray-800'}`}>
                        {d.getDate()}{showMonth ? ` ${d.toLocaleDateString('no-NO', { month: 'short' })}` : ''}
                      </div>
                      {todaysEvents.length > 0 && (
                        <div className="flex justify-center gap-0.5 mt-0.5">
                          {todaysEvents.slice(0, 3).map(ev => (
                            <button
                              key={ev.id}
                              onClick={() => setMobileGroupEvent(ev)}
                              className="w-3 h-3 rounded-full"
                              style={{ backgroundColor: ev.color || '#8B5CF6' }}
                              title={`${ev.groupName}${ev.participants != null ? ` (${ev.participants})` : ''}: henter ${ev.pickupDate || '—'}${ev.pickupTime ? ' kl. ' + ev.pickupTime : ''}, leverer ${ev.dropoffDate || '—'}${ev.dropoffTime ? ' kl. ' + ev.dropoffTime : ''}`}
                            />
                          ))}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {categoryGroups.flatMap(([category, categoryEmployees]) => [
                <tr key={`m-cat-${category}`} className="bg-gray-700 text-white">
                  <td className="sticky left-0 z-10 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide" style={{ backgroundColor: '#374151' }}>
                    {category}
                  </td>
                  <td colSpan={weekDates.length} style={{ backgroundColor: '#374151' }} />
                </tr>,
                ...categoryEmployees.map((employee) => (
                  <tr key={`m-${category}-${employee.id}`} className="border-b last:border-b-0">
                    <td className="sticky left-0 z-10 bg-gray-50 border-r px-1 py-0.5 w-[92px] min-w-[92px]">
                      <div className="flex items-center gap-1 text-[11px] truncate">
                        <span className="truncate">{employee.name}</span>
                        {employee.isAdmin && <span className="text-[9px] bg-yellow-100 text-yellow-800 px-1 rounded shrink-0">Admin</span>}
                      </div>
                    </td>
                    {weekDates.map((d) => {
                      const ds = toLocalYMD(d);
                      const shiftsForDay = shiftsForCell(category, employee.id, ds);
                      const holiday = isHoliday(ds);
                      const vacation = isVacation(ds);
                      const sunday = isSunday(d);
                      const isToday = ds === toLocalYMD(new Date());
                      let bgStyle = { backgroundColor: 'white' };
                      if (isToday) bgStyle = { backgroundColor: '#f3f4f6' };
                      else if (holiday) bgStyle = { backgroundColor: holidayColor };
                      else if (sunday) bgStyle = { backgroundColor: sundayColor };
                      else if (vacation) bgStyle = { backgroundColor: vacationColor };
                      const isSelected = isDateSelected(ds, employee.id);
                      const hasShift = shiftsForDay.length > 0;
                      return (
                        <td
                          key={ds}
                          className="border-r border-b p-0.5 h-8 min-w-[64px] w-[64px] align-top text-[9px]"
                          style={{ ...bgStyle, ...(isSelected ? { backgroundColor: '#DBEAFE' } : {}) }}
                          onClick={(e) => {
                            if (currentUser?.isAdmin && !hasShift) handleDateClick(ds, employee.id, e);
                          }}
                        >
                          {hasShift ? (
                            shiftsForDay.map((shift, i) => {
                              const dept = (departments || []).find(dd => dd && dd.id === shift.departmentId);
                              const deptName = dept ? dept.name : shift.departmentId;
                              const deptColor = dept ? dept.color : '#3B82F6';
                              return (
                                <button
                                  key={i}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setShiftDetail({ shift, employeeName: employee.name, dateStr: ds });
                                  }}
                                  className="w-full text-left rounded px-1 py-0.5 mb-0.5 text-white font-medium truncate"
                                  style={{ backgroundColor: deptColor }}
                                  title={`${shift.startTime}-${shift.endTime} (${deptName})${shift.comment ? `: ${shift.comment}` : ''}${currentUser?.isSuperadmin && shift.autoFilled ? ' (auto-utfylt)' : ''}`}
                                >
                                  {deptName === 'Fri' ? 'Fri' : deptName === 'Ferie' ? 'Ferie' : `${shift.startTime}–${shift.endTime}`}{shift.comment ? ' 💬' : ''}
                                </button>
                              );
                            })
                          ) : (
                            currentUser?.isAdmin ? (
                              isSelected ? (
                                <span className="text-[9px] text-blue-700">Valgt</span>
                              ) : (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAddShift(employee.id, ds, selectedDepartment);
                                  }}
                                  className="text-[10px] text-blue-600 hover:text-blue-800 px-0.5"
                                  title="Legg til"
                                >
                                  +
                                </button>
                              )
                            ) : null
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              ])}
            </tbody>
          </table>
        </div>
      </div>

      {mobileGroupEvent && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[70] p-4" onClick={() => setMobileGroupEvent(null)}>
          <div className="bg-white p-4 rounded-lg shadow-lg max-w-sm w-full border" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-3 border-b pb-2">
              <h3 className="font-semibold flex items-center gap-2 text-sm">
                <span className="w-3 h-3 rounded inline-block" style={{ backgroundColor: mobileGroupEvent.color || '#8B5CF6' }} />
                {mobileGroupEvent.groupName}{mobileGroupEvent.participants != null && ` (${mobileGroupEvent.participants})`}
              </h3>
              <button onClick={() => setMobileGroupEvent(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
            </div>
            <div className="space-y-1 text-xs text-gray-700">
              <p><strong>Henter:</strong> {mobileGroupEvent.pickupDate || '—'}{mobileGroupEvent.pickupTime ? ` kl. ${mobileGroupEvent.pickupTime}` : ''}</p>
              <p><strong>Leverer:</strong> {mobileGroupEvent.dropoffDate || '—'}{mobileGroupEvent.dropoffTime ? ` kl. ${mobileGroupEvent.dropoffTime}` : ''}</p>
              {mobileGroupEvent.contact && <p><strong>Kontakt:</strong> {mobileGroupEvent.contact}</p>}
              {mobileGroupEvent.notes && <p className="whitespace-pre-wrap"><strong>Notater:</strong> {mobileGroupEvent.notes}</p>}
            </div>
            {currentUser?.isAdmin && (
              <div className="flex gap-2 pt-3 mt-3 border-t">
                <button
                  onClick={() => { onEditGroupEvent?.(mobileGroupEvent); setMobileGroupEvent(null); }}
                  className="flex-1 px-3 py-1.5 bg-blue-600 text-white rounded text-xs hover:bg-blue-700"
                >
                  Rediger
                </button>
                <button
                  onClick={() => {
                    if (confirm(`Slette grupperevent "${mobileGroupEvent.groupName}"?`)) {
                      onDeleteGroupEvent?.(mobileGroupEvent.id);
                      setMobileGroupEvent(null);
                    }
                  }}
                  className="flex-1 px-3 py-1.5 bg-red-600 text-white rounded text-xs hover:bg-red-700"
                >
                  Slett
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {shiftDetail && (
        <div
          className="fixed inset-0 bg-black bg-opacity-40 z-50 flex items-center justify-center p-4"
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
                &times;
              </button>
            </div>

            <div className="space-y-1 text-sm text-gray-700">
              <p><span className="font-medium">Ansatt:</span> {shiftDetail.employeeName}</p>
              <p><span className="font-medium">Dato:</span> {formatDetailDate(shiftDetail.dateStr)}</p>
              <p><span className="font-medium">Tid:</span> {shiftDetail.shift.startTime}–{shiftDetail.shift.endTime}</p>
              <p>
                <span className="font-medium">Avdeling:</span>{' '}
                <span
                  className="inline-block px-2 py-0.5 rounded text-white text-xs"
                  style={{ backgroundColor: (departments || []).find(d => d && d.id === shiftDetail.shift.departmentId)?.color || '#3B82F6' }}
                >
                  {(departments || []).find(d => d && d.id === shiftDetail.shift.departmentId)?.name || shiftDetail.shift.departmentId}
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
                    onEditShift(shiftDetail.shift, shiftDetail.employeeName);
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
    </div>
  );
}

export default ShiftCalendar;
