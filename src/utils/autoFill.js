// Automatisk utfylling av vakter basert på omsetning, søndager, helligdager
// og jämn fördelning. Ren funksjon uten sideeffekter — kalleren viser
// forslaget og bestemmer selv om det lagres.
//
// Regler:
// - Minst minPerDay (standard 2) ansatte från kategorin varje dag —
//   aldrig bara 1 person från kategorin en dag.
// - Omsetning/bemanningskonfig ger behovet VARJE dag — helger, juleferien
//   och røda dager bemannas till EXAKT samma behov (inga boost-tillägg).
// - Helgansatte (weekendOnlyIds) jobbar BARE lørdag/søndag+helligdager, och i juleferien
//   (19/12–03/01) även ukedager — ALDRIG andra ukedager (per Bjørn).
// - Ingen ansatt får jobba mer æn 2 helgedagar/helligdagar (lør/sön/røde
//   dager) på rad — efter två på rad följs nästa av någon annan (ingen
//   får t.ex. 7 dagar i jula).
//   (ovan: utanför juleferien är helgansatte lediga alla vardagar).
// - Utanför juleferien får helgansatte ALDRIG ukedager — ofyllda vardagar där lämnas
//   med varning (1 ofylld vakt per dag är ok, aldrig 2).
// - 2 dagar fri på rad prioriteras: den som väljs till en dag ska helst
//   kunna behålla två sammanhängande lediga dagar samma vecka (mjuk regel —
//   faller tillbaka på vanlig rotation om ingen kandidat klarar det).
// - Timmar/ansettelsesprocent begränsar INTE — men max MAX_DAYS_PER_WEEK
//   arbetsdagar per ansatt och vecka (befintliga vakter räknas med).
// - Grundbemanningen fördelas jämnt över dagarna (den med minst
//   arbetsdagar den veckan väljs först).
// - Helgansatte TAR röda dagar (helg/helligdag) från fasta och växlar VARTANNAN HELG
//   sinsemellan (pass 3k); ingen fast anställd ska ha mer än 3 fridagar i rad (pass 3l, mjuk).
// - Jämna RØDE DAGAR: fasta och extra anställda delar helger + helligdager
//   lika — på røda dager väljs den med färst røda dagar först.
// - Valfritt «alltid en på jobb»-par (HÅRT): minst en ur paret jobbar VARJE dag
//   i perioden — även om behovet redan är nått. Övriga vakter fördelas rättvist
//   (alla ska minst fylla sitt kontrakt; extra kan fylla flera vakter samma dag).
//   Kan ingen ur paret jobba blir det ett hårt fel (⚠️-varning, manuell åtgärd).

const MAX_DAYS_PER_WEEK = 5;

export const toDateStr = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Antall timer i et vaktpass (f.eks. '08:45'–'16:00' => 7.25)
export const shiftHours = (startTime, endTime) => {
  const [sh, sm] = String(startTime || '0:0').split(':').map(Number);
  const [eh, em] = String(endTime || '0:0').split(':').map(Number);
  return Math.max(0, (eh * 60 + em - (sh * 60 + sm)) / 60);
};

// Kartlegg avdelingsnavn till plats-nyckel som i StaffingPlanner/OverviewCalendar
const locationForDepartmentName = (name) => {
  const n = (name || '').toLowerCase();
  if (n.includes('vest')) return 'st';
  if (n.includes('øst') || n.includes('ost')) return 'øst';
  return null;
};

// Omsättningsdatum är från sist säsong — mappa framåt hela säsonger
// (364 dagar = samma veckodag) så datumen täcker aktuell kalender.
export const buildRevenueMap = (revenues) => {
  const map = new Map();
  for (const rev of revenues || []) {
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
};

// Avdelingsnamn → kategori (samma logik som deptNameToCategory i ShiftCalendar):
// en vakt på en ØST-avdeling räknas INTE som Vest-bemanning även om den
// anställdes kategori är Vest — men personen är fortfarande upptagen den dagen.
const categoryForDeptName = (name) => {
  const n = (name || '').toLowerCase();
  if (!n || n === 'fri' || n === 'ferie' || n.includes('heis')) return null;
  // Skiskole måste kollas FÖRE øst/vest: en avdeling som heter t.ex.
  // «Skiskole Vest» är Skiskole — inte Skiutleie Vest-bemanning.
  if (n.includes('skiskole')) return 'Skiskole';
  if (n.includes('skolegrupper')) return 'Skiutleie Vest';
  if (n.includes('butikk')) return n.includes('øst') || n.includes('ost') ? 'Butikk Øst' : 'Butikk Vest';
  if (n.includes('øst') || n.includes('ost')) return 'Skiutleie Øst';
  if (n.includes('vest')) return 'Skiutleie Vest';
  return null;
};

// Mandag som ukenøkkel
const weekKeyFor = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay();
  d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  return toDateStr(d);
};

/**
 * Generera förslag på nya vakter.
 *
 * @param {Object} arg
 * @param {Date[]}   arg.dates            Datoer i perioden
 * @param {Array}    arg.employees        Kandidater (valgt kategori, utan admin)
 * @param {Array}    arg.shifts           Eksisterende vakter (perioden)
 * @param {Array}    arg.departments
 * @param {string[]} arg.holidays         ['YYYY-MM-DD', ...] (visning i perDate)
 * @param {Array}    arg.revenues         Rå omsättningsdokument { date, amount, location }
 * @param {Object}   arg.staffingConfigs  { total, st, øst } eller null
 * @param {Function} arg.recommend        (amount, config) => { staff, label }
 * @param {Object}   arg.options
 * @param {string}   arg.options.departmentId
 * @param {string}   [arg.options.location]  'st'/'øst' — samma platsmappning som
 *                                           OverviewCalendar:s bemanningsstatistik
 * @param {string}   [arg.options.category]   Vald kategori — en vakt i en annan
 *                                           kategoris avdeling (Vest-ansatt på Øst)
 *                                           räknas INTE som bemanning, bara som upptagen
 * @param {string}   arg.options.startTime
 * @param {string}   arg.options.endTime
 * @param {number}   [arg.options.minPerDay=2]      Minst så mange fra kategorien per dag
 * @param {Array}    [arg.options.pairIds=[]]      «Alltid en på jobb»-par (max 2 id)
 * @param {Array}    [arg.options.weekendOnlyIds=[]] Helgansatte — jobbar bare lør/sön
 * @returns {{ assignments: Array, warnings: string[], perDate: Array }}
 */
export const generateAutoFill = ({
  dates = [],
  employees = [],
  shifts = [],
  departments = [],
  holidays = [],
  revenues = [],
  staffingConfigs = null,
  recommend,
  options = {}
}) => {
  const {
    departmentId,
    startTime = '08:45',
    endTime = '16:00',
    minPerDay = 2,
    pairIds = [],
    weekendOnlyIds = [],
    departmentIdByEmp = {},
    location = null,
    category = null
  } = options;

  const warnings = [];
  const assignments = [];

  const dept = (departments || []).find(d => d && d.id === departmentId);
  const deptNameLower = (dept?.name || '').toLowerCase();
  if (deptNameLower === 'fri' || deptNameLower === 'ferie') {
    warnings.push('Valgt avdeling er fri/ferie — ingen vakter genereres.');
    return { assignments, warnings, perDate: [] };
  }

  // Plats: options.location (kategori-baserad, samma som bemanningsstatistiken)
  // har företräde — annars härleds den från avdelingsnamnet.
  const loc = location || locationForDepartmentName(dept?.name);
  // Kategorier utan platskoppling (t.ex. Skiskole/Ekstra) använder total-konfigen
  const revLoc = loc || 'total';
  const config = staffingConfigs
    ? (staffingConfigs[loc] || staffingConfigs.total || null)
    : null;
  const revenueMap = buildRevenueMap(revenues);

  const deptNameById = new Map((departments || []).map(d => [d.id, (d?.name || '').toLowerCase()]));
  const validDeptIds = new Set((departments || []).filter(Boolean).map(d => d.id));
  // Spök-vakter: departmentId saknas eller finns inte bland avdelingarna —
  // de syns ikke i kalendern och räknas därför inte som befintlig bemanning.
  const ghostDates = new Set();
  const candidates = [...employees];
  const candIds = new Set(candidates.map(e => String(e.id)));
  const weekendOnly = new Set((weekendOnlyIds || []).map(String));

  // Kategoribemanning per dato: kategorins anställda som redan jobbar
  // (icke-fri/ferie) + hvem som är upptagen per dag + arbetsdagar per vecka.
  const catStaffingByDate = new Map();
  const busyByEmpDate = new Set();
  // Upptagen i DENNA körningens avdelingar (par-täckning): en Øst-vakt gör
  // en Vest-ansatt upptagen men täcker INTE «alltid en på jobb» för Vest.
  const runBusyByEmpDate = new Set();
  const workDaysByEmpWeek = new Map();
  for (const s of shifts || []) {
    if (!s.date) continue;
    busyByEmpDate.add(`${s.employeeId}_${s.date}`);
    if (!s.departmentId || !validDeptIds.has(s.departmentId)) {
      ghostDates.add(s.date);
      continue; // okänd/saknad avdeling: personen är upptagen men räknas inte som bemanning
    }
    const dn = deptNameById.get(s.departmentId) || '';
    if (dn === 'fri' || dn === 'ferie') continue;
    const [sy, sm, sd] = s.date.split('-').map(Number);
    const swk = weekKeyFor(new Date(sy, sm - 1, sd));
    workDaysByEmpWeek.set(`${s.employeeId}_${swk}`, (workDaysByEmpWeek.get(`${s.employeeId}_${swk}`) || 0) + 1);
    if (candIds.has(String(s.employeeId))) {
      // Vakten räknas som befintlig bemanning för kategorin ENDAST om den
      // ligger i kategorins egna avdelingar. En Vest-anställd med vakt på en
      // Øst-avdeling är upptagen (dagar/vecka räknas) men bemannar INTE Vest.
      const shiftCat = categoryForDeptName(dn);
      // Heis är en extravakt: personen är upptagen (busyByEmpDate satt ovan,
      // arbetsdag räknas nedan) men den räknas INTE som bemanning för kategorin.
      const isHeis = (dn || '').toLowerCase().includes('heis');
      const isSkolegrupper = (dn || '').toLowerCase().includes('skolegrupper');
      const countsForRun = !isHeis && !isSkolegrupper && (!category || shiftCat == null || shiftCat === category);
      if (countsForRun) {
        catStaffingByDate.set(s.date, (catStaffingByDate.get(s.date) || 0) + 1);
        runBusyByEmpDate.add(`${s.employeeId}_${s.date}`);
      }
    }
  }

  if (ghostDates.size > 0) {
    warnings.push(
      `⚠️ ${ghostDates.size} dag(ar) har vakter med okänd/saknad avdeling (syns ikke i kalendern). ` +
      `De räknas inte som bemanning — fylls på nytt: ${[...ghostDates].sort().join(', ')}`
    );
  }

  // Fördelningstillstånd: antal nya vakter per ansatt (rotation vid lika många dagar)
  const MAX_WEEKEND_STREAK = 2; // norsk arbetslag: max 2 helligdager/søndager på rad
  const plannedCount = new Map();

  // Helgedags-sekvens (lør/sön OCH helligdager — dvs alla «røde» dagar —
  // i kronologisk ordning) och streak-state: ingen ansatt får jobba mer æn
  // MAX_WEEKEND_STREAK helgedagar/helligdagar på rad (t.ex. aldrig 8 dagar
  // i jula). Befintliga vakter på dessa dagar seedar streaken.
  const holidaySetForStreak = new Set((holidays || []));
  // Röd-dag-sekvensen måste börja FÖRE körningens fönster: en ansatt som
  // redan jobbat 2 røde dager (t.ex. 25 + 26/12) precis före perioden ska
  // inte kunna få den NÄSTA røde dagen (t.ex. 27/12) — annars blir det 3 på
  // rad i strid med norsk lag. Därför fylls ~10 kalenderdagar innan
  // periodstart in i sekvensen (enbart för streak-räkning — inga vakter
  // genereras där).
  const padDates = [];
  if (dates.length > 0) {
    const first = new Date(dates[0]);
    first.setHours(0, 0, 0, 0);
    for (let back = 10; back >= 1; back--) {
      const d = new Date(first);
      d.setDate(d.getDate() - back);
      padDates.push(d);
    }
  }
  const isRedDay = (d) =>
    d.getDay() === 0 || d.getDay() === 6 ||
    holidaySetForStreak.has(toDateStr(d));

  // Juleferien (19/12–03/01, datumbaserad varje år): extra/helgansatte ska
  // nyttjas ordentligt här — de får (som reserv, efter fasta) jobga vilken
  // juleferiedag som helst, inte bara lør/sön/helligdager. Kontraktsprocenten
  // (t.ex. 5 %) är ett MINIMUM och begränsar inte — upp till 5 dagar/vecka.
  const isJuleferie = (dateStr) => {
    const md = dateStr.slice(5);
    return md >= '12-19' || md <= '01-03';
  };
  const weekendDates = [...padDates, ...dates]
    .filter(isRedDay)
    .map(toDateStr);
  const weekendIdx = new Map(weekendDates.map((d, i) => [d, i]));
  const workedWeekendByEmp = new Map();
  const noteWeekendWork = (empId, dateStr) => {
    if (!weekendIdx.has(dateStr)) return;
    if (!workedWeekendByEmp.has(String(empId))) workedWeekendByEmp.set(String(empId), new Set());
    workedWeekendByEmp.get(String(empId)).add(dateStr);
  };
  for (const s of shifts || []) {
    if (!s.date || !weekendIdx.has(s.date)) continue;
    noteWeekendWork(s.employeeId, s.date);
  }
  // Antal helgedagar på rad (bakåt, utan avbrott) som emp jobbat innan helge-index idx
  const weekendStreakBefore = (empId, idx) => {
    const worked = workedWeekendByEmp.get(String(empId));
    if (!worked) return 0;
    let streak = 0;
    for (let i = idx - 1; i >= 0 && worked.has(weekendDates[i]); i--) streak += 1;
    return streak;
  };
  // Streak EFTER idx (framåt): dagprioriteringen (helligdager → søndager
  // → ukedager) behandlar dagarna i icke-kronologisk ordning, så en ansatt
  // kan redan ha vakter på senare røde dager när en tidigare dag fylls.
  // Kolla därför BÅDA riktningarna: dagar före + dagar efter + denna dag
  // får aldrig överstiga MAX_WEEKEND_STREAK.
  const weekendStreakAfter = (empId, idx) => {
    const worked = workedWeekendByEmp.get(String(empId));
    if (!worked) return 0;
    let streak = 0;
    for (let i = idx + 1; i < weekendDates.length && worked.has(weekendDates[i]); i++) streak += 1;
    return streak;
  };
  const weekendOk = (empId, info) => {
    if (!info.isWeekend && !info.isHoliday) return true;
    const idx = weekendIdx.get(info.dateStr);
    return (
      weekendStreakBefore(empId, idx) + weekendStreakAfter(empId, idx) <
      MAX_WEEKEND_STREAK
    );
  };

  // Behov per dag
  const dayInfos = dates.map(date => {
    const dateStr = toDateStr(date);
    const isSunday = date.getDay() === 0;
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
    const isHoliday = (holidays || []).includes(dateStr);
    let recommended = null;
    if (revenueMap.has(`${revLoc}_${dateStr}`)) {
      const rec = recommend ? recommend(revenueMap.get(`${revLoc}_${dateStr}`), config) : null;
      recommended = rec ? rec.staff : null;
    }
    // Minst minPerDay från kategorin varje dag — aldrig bara 1 person.
    let fullNeed = Math.max(recommended != null ? recommended : 0, minPerDay);
    return {
      date,
      dateStr,
      isSunday,
      isWeekend,
      isHoliday,
      recommended,
      fullNeed,
      existing0: catStaffingByDate.get(dateStr) || 0
    };
  });

  // PRIORITERAD DAGORDNING (per Bjørn): helligdager först, sen söndager, sen lördagar,
  // sen MÅNDAGAR, sen övriga vardagar — inom varje grupp kronologiskt. Pass 1 och 2
  // fyller i den ordningen, så när veckotaket tar slut blir det alltid tis–fre som
  // blir ofyllda först — aldrig helger/måndagar/röda dagar.
  const dayPrio = (info) =>
    info.isHoliday ? 0 : info.isSunday ? 1 : info.isWeekend ? 2 : info.date.getDay() === 1 ? 3 : 4;
  const orderedDays = [...dayInfos].sort((a, b) =>
    dayPrio(a) - dayPrio(b) || a.dateStr.localeCompare(b.dateStr));

  // Helgansatte (weekendOnly) får ALDRIG ukedager utanför juleferien (per Bjørn:
  // "ingen ukedager till extra utanom juleferien") — bara lør+søn+helligdager+juleferie.
  // HØYSESONG-undantaget (ukedagsbehov/fast ansatt > 4.5/uke) är BORTTAGET.
  const namesByDate = new Map(dayInfos.map(d => [d.dateStr, []]));
  const pairEmps = (pairIds || [])
    .map(id => candidates.find(c => String(c.id) === String(id)))
    .filter(Boolean);

  // Tidig stängning: 24. desember (juleaften) är en vanlig dag men stänger
  // kl 13:00 — auto-genererade vakter den dagen får sluttid 13:00.
  const EARLY_CLOSE = { '12-24': '13:00' };
  const endTimeFor = (dateStr) => {
    const md = dateStr.slice(5);
    return EARLY_CLOSE[md] || endTime;
  };

  const addAssignment = (info, emp) => {
    const wk = weekKeyFor(info.date);
    workDaysByEmpWeek.set(`${emp.id}_${wk}`, (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0) + 1);
    plannedCount.set(emp.id, (plannedCount.get(emp.id) || 0) + 1);
    busyByEmpDate.add(`${emp.id}_${info.dateStr}`);
    runBusyByEmpDate.add(`${emp.id}_${info.dateStr}`);
    noteBusy(emp.id, info.dateStr);
    noteHolidayWork(emp.id, info.dateStr);
    noteWeekendWork(emp.id, info.dateStr);
    catStaffingByDate.set(info.dateStr, (catStaffingByDate.get(info.dateStr) || 0) + 1);
    assignments.push({
      employeeId: emp.id,
      employeeName: emp.name,
      date: info.dateStr,
      departmentId: departmentId ||
        (departmentIdByEmp && departmentIdByEmp[String(emp.id)]) ||
        (emp.deptIds && emp.deptIds.find(id => validDeptIds.has(id))) ||
        null,
      startTime,
      endTime: endTimeFor(info.dateStr),
      comment: '',
      autoFilled: true,
      breaks: []
    });
    namesByDate.get(info.dateStr).push(emp.name);
  };

  // HELA HELGER FÖR EXTRA/helgansatte: när en helgansatt (weekendOnly) får en
  // helgedag, försök ge samma person även den andra dagen i samma helg
  // (lördag+söndag tillsammans) — inte en lördag här och en söndag där.
  const dayInfoByDate = new Map(dayInfos.map(d => [d.dateStr, d]));
  const weekendPartnerOf = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay(); // 0=sön, 6=lör
    if (dow !== 0 && dow !== 6) return null;
    return toDateStr(new Date(y, m - 1, d + (dow === 6 ? 1 : -1)));
  };
  const addAssignmentWithWeekendPair = (info, emp) => {
    addAssignment(info, emp);
    if (!emp || !info.isWeekend || !weekendOnly.has(String(emp.id))) return;
    const partnerStr = weekendPartnerOf(info.dateStr);
    if (!partnerStr) return;
    const pInfo = dayInfoByDate.get(partnerStr);
    if (!pInfo || !pInfo.isWeekend) return;
    if ((catStaffingByDate.get(partnerStr) || 0) >= pInfo.fullNeed) return; // redan täckt
    const wk = weekKeyFor(pInfo.date);
    if (busyByEmpDate.has(`${emp.id}_${partnerStr}`)) return;
    if ((workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return;
    if (!weekendOk(emp.id, pInfo)) return; // max 2 helgedagar på rad
    if (!consecOk(emp.id, partnerStr)) return; // max 7 i rad
    addAssignment(pInfo, emp);
  };

  // Datum per vecka (för «2 dagar fri på rad»-kontrollen)
  const weekDatesMap = new Map();
  for (const d of dates) {
    const wk = weekKeyFor(d);
    if (!weekDatesMap.has(wk)) weekDatesMap.set(wk, []);
    weekDatesMap.get(wk).push(toDateStr(d));
  }
  const busyDatesByEmp = new Map();
  for (const s of shifts || []) {
    if (!s.date) continue;
    if (!busyDatesByEmp.has(String(s.employeeId))) busyDatesByEmp.set(String(s.employeeId), new Set());
    busyDatesByEmp.get(String(s.employeeId)).add(s.date);
  }
  const noteBusy = (empId, dateStr) => {
    if (!busyDatesByEmp.has(String(empId))) busyDatesByEmp.set(String(empId), new Set());
    busyDatesByEmp.get(String(empId)).add(dateStr);
  };
  // HÅRT TAK: max 7 arbeidsdagar i rad (ändrat från 8 till 7 per Bjørn) — även över veckogräns.
  const MAX_CONSECUTIVE_WORKDAYS = 7;
  // Pågående följd av arbetsdagar BAKÅT från dagen före dateStr (befintliga + planerade)
  const consecutiveWorkBefore = (empId, dateStr) => {
    const busy = busyDatesByEmp.get(String(empId));
    if (!busy) return 0;
    const [y, m, d] = dateStr.split('-').map(Number);
    let streak = 0;
    let cur = new Date(y, m - 1, d - 1);
    while (busy.has(toDateStr(cur))) {
      streak++;
      cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 1);
    }
    return streak;
  };

  // Pågående följd av arbetsdagar FRAMÅT från dagen efter dateStr (befintliga + planerade)
  const consecutiveWorkAfter = (empId, dateStr) => {
    const busy = busyDatesByEmp.get(String(empId));
    if (!busy) return 0;
    const [y, m, d] = dateStr.split('-').map(Number);
    let streak = 0;
    let cur = new Date(y, m - 1, d + 1);
    while (busy.has(toDateStr(cur))) {
      streak++;
      cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
    }
    return streak;
  };
  // HÅRT TAK: max 7 arbeidsdagar i rad — räknas både BAKÅT och FRAMÅT från dagen
  // (dagar tilldelas i prio-ordning helligdag → söndag → vardag, så enbart bakåt
  // räcker inte: en söndag kan redan vara tilldelad när vardagen väljs).
  const consecOk = (empId, dateStr) =>
    consecutiveWorkBefore(empId, dateStr) + consecutiveWorkAfter(empId, dateStr) < MAX_CONSECUTIVE_WORKDAYS;

  // Har emp två sammanhängande lediga dagar kvar i veckan OM även info.dateStr blir arbetad?
  const keepsTwoConsecutiveFree = (empId, wk, dateStr) => {
    const wds = weekDatesMap.get(wk);
    if (!wds || wds.length < 3) return true;
    const busy = new Set(busyDatesByEmp.get(String(empId)) || []);
    busy.add(dateStr);
    // sammanhängande = på varandra följande kalenderdagar
    for (let i = 0; i + 1 < wds.length; i++) {
      const a = wds[i];
      const [ay, am, ad] = a.split('-').map(Number);
      const aNextStr = toDateStr(new Date(ay, am - 1, ad + 1));
      if (!busy.has(a) && !busy.has(aNextStr)) return true;
    }
    return false;
  };

  // Jämna RØDE DAGAR (helger + helligdager sammanlagt): räkna per ansatt
  // (befintliga + nya) — på røda dager väljs den med färst røda dagar först,
  // så att fasta och extra anställda delar røda dagarna lika.
  const holidayCountByEmp = new Map();
  const noteHolidayWork = (empId, dateStr) => {
    if (!weekendIdx.has(dateStr)) return; // weekendIdx = hela røda-dag-sekvensen
    const k = String(empId);
    holidayCountByEmp.set(k, (holidayCountByEmp.get(k) || 0) + 1);
  };
  for (const s of shifts || []) {
    if (s.date && s.departmentId && validDeptIds.has(s.departmentId) && weekendIdx.has(s.date)) {
      noteHolidayWork(s.employeeId, s.date);
    }
  }

  // Paret täcker dagen bara med en vakt i KATEGORINS EGNA avdelingar —
  // en pair-medlem som jobbar Øst är inte «på jobb» för Vest-den dagen.
  const pairCovered = (info) =>
    pairEmps.length > 0 && pairEmps.some(emp => runBusyByEmpDate.has(`${emp.id}_${info.dateStr}`));

  // Alla par-medlemmar som KAN jobba info, sorterade enligt parets rankning
  // (samma bulkordning som i pickFor — den som jobbade föregående dag fortsätter).
  const sortedPairCandidates = (info) => {
    const wk = weekKeyFor(info.date);
    // Paret ska inte bränna hela 5-dagarstaket i pass 0 i lavsäsong — då blir det
    // ojämnt mot övriga med samma kontrakts%. Cap = max(täckningsbehov för veckan,
    // veckobehov per fast anställd), hårt tak MAX_DAYS_PER_WEEK.
    const wds = weekDatesMap.get(wk) || [];
    const wkNeed = wds.reduce((sum, ds) => sum + ((dayInfoByDate.get(ds) || {}).fullNeed || 0), 0);
    const fasteCount = Math.max(1, candidates.filter(e => !weekendOnly.has(String(e.id))).length);
    const pairCap = Math.min(MAX_DAYS_PER_WEEK, Math.max(
      Math.ceil(wds.length / Math.max(1, pairEmps.length || 1)),
      Math.ceil(wkNeed / fasteCount)
    ));
    // Föregående kalenderdag (för bulkordning — samma som i pickFor)
    const [py, pm, pd] = info.dateStr.split('-').map(Number);
    const prevDateStr = toDateStr(new Date(py, pm - 1, pd - 1));
    const eligible = pairEmps
      .filter(emp => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0) < MAX_DAYS_PER_WEEK)
      .filter(emp => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0) < pairCap)
      .filter(emp => weekendOk(emp.id, info))
      .filter(emp => consecOk(emp.id, info.dateStr));
    // Minst arbetade dagar denna vecka i paret — för bulker-ledningsvakten
    const minWorked = eligible.length > 0
      ? Math.min(...eligible.map(emp => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0)))
      : null;
    // Blocket får fortsätta max 2 dagar över den minst arbetade i paret —
    // då blir det block på 2-3 dagar i rad för alla (även i lavsæsong), inte
    // hela veckan för samma person (varannan vecka) eller varannan dag.
    const workedOf = (emp) => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0);
    // Blocket bryts när någon ligger före minst arbetade ELLER vid kontraktsmål (minimum).
    const lead = (emp) => {
      if (minWorked == null) return 1;
      return (workedOf(emp) - minWorked < 1) ? 0 : 1;
    };
    return eligible.sort((a, b) => {
      if (info.isWeekend || info.isHoliday) {
        // Söndagar växlas mellan parmedlemmar (annars får ena medlemmen alla söndagar):
        // den som INTE jobbade föregående söndag vinner.
        if (info.isSunday) {
          const sIdx = weekendIdx.get(info.dateStr);
          let prevSun = null;
          for (let j = sIdx - 1; j >= 0; j--) {
            const [yy, mm, dd] = weekendDates[j].split('-').map(Number);
            if (new Date(yy, mm - 1, dd).getDay() === 0) { prevSun = weekendDates[j]; break; }
          }
          const aSun = prevSun && (busyDatesByEmp.get(String(a.id)) || new Set()).has(prevSun) ? 1 : 0;
          const bSun = prevSun && (busyDatesByEmp.get(String(b.id)) || new Set()).has(prevSun) ? 1 : 0;
          if (aSun !== bSun) return aSun - bSun;
        }
        const ah = (holidayCountByEmp.get(String(a.id)) || 0);
        const bh = (holidayCountByEmp.get(String(b.id)) || 0);
        // Röd-dag-balans (hård, samma som i pickFor) + rotation vid lika — annars
        // låser sig id-tiebreaken så samma parmedlem får alla lördagar/söndagar.
        if (ah !== bh) return ah - bh;
        const ap = (plannedCount.get(String(a.id)) || 0);
        const bp = (plannedCount.get(String(b.id)) || 0);
        if (ap !== bp) return ap - bp;
        // Växla parmedlem på röda dagar: den som INTE jobbade föregående röda dag vinner
        // (redFlip++ i komparatorn var inkonsekvent och kunde låsa samma medlem på alla söndagar).
        const idx = weekendIdx.get(info.dateStr);
        const prevRed = idx > 0 ? weekendDates[idx - 1] : null;
        const aPrev = prevRed && (busyDatesByEmp.get(String(a.id)) || new Set()).has(prevRed) ? 1 : 0;
        const bPrev = prevRed && (busyDatesByEmp.get(String(b.id)) || new Set()).has(prevRed) ? 1 : 0;
        if (aPrev !== bPrev) return aPrev - bPrev;
        return String(a.id).localeCompare(String(b.id));
      }
      // BULKORDNING: den i paret som jobbade FÖREGÅENDE dag fortsätter —
      // paret får då flera dagar i rad i stället för varannan dag.
      const pa = ((busyDatesByEmp.get(String(a.id)) || new Set()).has(prevDateStr) ? 0 : 1) + lead(a);
      const pb = ((busyDatesByEmp.get(String(b.id)) || new Set()).has(prevDateStr) ? 0 : 1) + lead(b);
      if (pa !== pb) return pa - pb;
      const ad = workedOf(a);
      const bd = workedOf(b);
      if (ad !== bd) return ad - bd;
      // Växla mellan parets medlemmar över körningar/veckor
      const ap = (plannedCount.get(a.id) || 0);
      const bp = (plannedCount.get(b.id) || 0);
      if (ap !== bp) return ap - bp;
      return String(a.id).localeCompare(String(b.id));
    });
  };

  // Pass 0 (hård regel): minst EN ur paret — första lediga som inte redan är bokad
  const pickPairFor = (info) => {
    if (pairEmps.length === 0 || pairCovered(info)) return null;
    return sortedPairCandidates(info)
      .find(emp => !busyByEmpDate.has(`${emp.id}_${info.dateStr}`)) || null;
  };

  // (Pass 1/2 förlitar sig på vanlig pickFor — rättvis fördelning efter
  // kontrakt/fyllnadsgrad — så att alla minst fyller sitt kontrakt och extra
  // kan fylla flera vakter samma dag. Paret garanteras av pass 0.)

  // Måldagar/vecka per kontraktsprocent: ansettelsesprocenten är ett MINIMUM —
  // en 50 %-anställd ska få ~2,5 dagar/vecka INNAN 100 %-anställda får mer
  // (fillRatio rangordnar per arbetsdagar/måldagar). Den är INTE ett tak: vid
  // högt behov kan alla jobba upp till MAX_DAYS_PER_WEEK. Saknas procent antas 100 %.
  const targetDaysFor = (emp) => {
    const pct = Number(emp && emp.contractPercent);
    if (pct > 0) {
      return Math.min(MAX_DAYS_PER_WEEK, Math.max(1, Math.round(MAX_DAYS_PER_WEEK * pct / 100)));
    }
    return MAX_DAYS_PER_WEEK;
  };

  const pickFor = (info, relaxed = false, fasteOnly = false) => {
    const wk = weekKeyFor(info.date);
    // Föregående kalenderdag (för bulkordningning)
    const [py, pm, pd] = info.dateStr.split('-').map(Number);
    const prevDateStr = toDateStr(new Date(py, pm - 1, pd - 1));
    const eligible = candidates
      .filter(emp => !busyByEmpDate.has(`${emp.id}_${info.dateStr}`))
      // Helgansatte (weekendOnly) jobbar BARE lør/søn + helligdager + juleferie (19/12–03/01) — ALDRIG vanliga ukedager (per Bjørn).
      .filter(emp => info.isWeekend || info.isHoliday || isJuleferie(info.dateStr)|| !weekendOnly.has(String(emp.id)))
      // Hårt veckotak för ALLA: MAX_DAYS_PER_WEEK dagar/vecka. Kontraktsprocenten
      // är ett MINIMUM (se targetDaysFor/fillRatio nedan), inte ett tak — vid
      // högt bemanningsbehov får även en 50 %-anställd fler dagar (upp till 5).
      .filter(emp => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0) < MAX_DAYS_PER_WEEK)
      // Max 2 helgedagar på rad per ansatt
      .filter(emp => weekendOk(emp.id, info))
      // Hårt tak: max 7 arbeidsdagar i rad
      .filter(emp => consecOk(emp.id, info.dateStr));
    const rank = (a, b) => {
      const isRedDay = info.isWeekend || info.isHoliday;
      // Jämna røda dagar: den med färst røda dagar först (gäller fasta och
      // extra lika)
      if (isRedDay) {
        const ah = (holidayCountByEmp.get(String(a.id)) || 0);
        const bh = (holidayCountByEmp.get(String(b.id)) || 0);
        if (ah !== bh) return ah - bh;
        // Vid lika antal röda dagar: växla (färst planlagda totalt vinner) så att
        // inte samma person får alla söndagar/helger för evigt.
        const ap = (plannedCount.get(a.id) || 0);
        const bp = (plannedCount.get(b.id) || 0);
        if (ap !== bp) return ap - bp;
      }
      // BULKORDBNING MED LEDNINGSVAKT: den som jobbade FÖREGÅENDE dag
      // väljs först — vakter klustras till sammanhängande bulker (block) i
      // stället för utspridda enkeldagar, och fri-dagarna samlas ihop.
      //    Vakten: blocket får bara fortsätta om den anställda INTE ligger före
      //    den som arbetat minst i poolen denna vecka — annars
      //    slår jämnheten till och blocket bryts (kluster på ~2 dagar
      //    före nästa tar över). Så blir det flera dagar i rad i stället för
      //    varannan dag, MEN inte hela veckan för samma person — i lavsæsong ska
      //    alla få några arbetsdagar (och några dagar fri, t.ex. 3) varje vecka,
      //    inte varannan vecka.
      const workedOf = (emp) => (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0);
      // Inget kontraktsmål längre (per Bjørn 2026-11-25): fyll upp veckorna jämnt upp till 5.
      const lead = (emp) => {
        if (minWorkedThisWeek == null) return 1;
        return (workedOf(emp) - minWorkedThisWeek < 1) ? 0 : 1;
      };
      const pa = ((busyDatesByEmp.get(String(a.id)) || new Set()).has(prevDateStr) ? 0 : 1) + lead(a);
      const pb = ((busyDatesByEmp.get(String(b.id)) || new Set()).has(prevDateStr) ? 0 : 1) + lead(b);
      if (pa !== pb) return pa - pb;
      // Fördela dagar LIKS: råa arbetsdagar denna vecka först — både när båda ligger
      // under kontraktsmålet och när båda nått det (överskott liks, inte efter %).
      if (workedOf(a) !== workedOf(b)) return workedOf(a) - workedOf(b);
      // Vid lika fyllnadsgrad: högst kontraktsprocent först — en 80 %-anställd
      // ska aldrig få mindre jobb än en 70 %-anställd (får gärna gå över %).
      const pctOf = (emp) => {
        const p = Number(emp && emp.contractPercent);
        return p > 0 ? p : 100;
      };
      if (pctOf(a) !== pctOf(b)) return pctOf(b) - pctOf(a);
      // Mjuk prioritering: den som kan behålla 2 dagar fri på rad väljs först
      const af = keepsTwoConsecutiveFree(a.id, wk, info.dateStr) ? 0 : 1;
      const bf = keepsTwoConsecutiveFree(b.id, wk, info.dateStr) ? 0 : 1;
      if (af !== bf) return af - bf;
      const ad = (workDaysByEmpWeek.get(`${a.id}_${wk}`) || 0);
      const bd = (workDaysByEmpWeek.get(`${b.id}_${wk}`) || 0);
      if (ad !== bd) return ad - bd;
      return (plannedCount.get(a.id) || 0) - (plannedCount.get(b.id) || 0);
    };
    // Prova först de som behåller 2 fria dagar på rad; fall tillbaka på alla
    const pickFrom = (pool) => {
      const preferred = pool.filter(emp => keepsTwoConsecutiveFree(emp.id, wk, info.dateStr));
      const p = preferred.length > 0 ? preferred : pool;
      return [...p].sort(rank)[0] || null;
    };
    // Minst arbetade dagar denna vecka i poolen — för bulker-ledningsvakten
    let minWorkedThisWeek = null;
    if (eligible.length > 0) {
      minWorkedThisWeek = Math.min(...eligible.map(emp =>
        (workDaysByEmpWeek.get(`${emp.id}_${wk}`) || 0)));
    }
    // FASTA FÖRST — helgansatte (weekendOnly) är en RESERVPOOL: de får en
    // vakt bara när ingen fast ansatt i kategorin kan ta dagen enligt
    // reglene (bokad, 5-dagarstak, 2-helgedagar-regeln).
    const faste = eligible.filter(emp => !weekendOnly.has(String(emp.id)));
    const extras = eligible.filter(emp => weekendOnly.has(String(emp.id)));
    // Extra/helgansatte är alltid RESERV efter fasta (bara helger/helligdager/juleferie).
    if (fasteOnly) return pickFrom(faste);
    return pickFrom(faste) || pickFrom(extras); // FASTA FÖRST alltid; ekstra bara utöver det
  };

  // Välj bemanning för en dag. Om det är en HELGDAG och den valda är helgansatt som
  // INTE kan ta även partnerns dag (hela helgen), föredra en fast anställd i stället —
  // annars skapas en ensam lørdag/søndag för extra (per Bjørn: hela helger).
  const pickForDay = (info, relaxed = false) => {
    const pick = pickFor(info, relaxed);
    if (!pick || !info.isWeekend || !weekendOnly.has(String(pick.id))) return pick;
    const partnerStr = weekendPartnerOf(info.dateStr);
    const pInfo = partnerStr ? dayInfoByDate.get(partnerStr) : null;
    if (!pInfo || !pInfo.isWeekend) return pick;
    const wk = weekKeyFor(pInfo.date);
    const canPair = (catStaffingByDate.get(partnerStr) || 0) < pInfo.fullNeed
      && !busyByEmpDate.has(`${pick.id}_${partnerStr}`)
      && (workDaysByEmpWeek.get(`${pick.id}_${wk}`) || 0) < MAX_DAYS_PER_WEEK
      && weekendOk(pick.id, pInfo)
      && consecOk(pick.id, partnerStr);
    if (canPair) return pick;
    // Extra kan inte ta hela helgen → föredra fast anställd; om ingen finns blir
    // dagen hellre OFYLLD (varning) än en ensam lørdag/søndag för extra (per Bjørn).
    return pickFor(info, relaxed, true);
  };

  // Pass 0: «Alltid en på jobb»-paret är HÅRT — MINST en ur paret jobbar VARJE
  // dag i perioden, även om bemanningsbehovet redan är nått. Väljs innan allt
  // annat så att veckodagarstaket inte förbrukas först. Övriga vakter (pass 1/2)
  // fördelas rättvist via pickFor så alla minst fyller sitt kontrakt. Om ingen
  // ur paret kan jobba en dag (5-dagarstak / 2-helgedagar-regeln / redan bokad)
  // är det ett hårt fel som måste lösas manuellt.
  // RÖDA DAGAR FÖRST (lör+sön+helligdag): paret ska täcka alla røda dagar innan
  // veckodagarna — annars kan 5-dagarstaket vara förbrukat när helgen kommer
  // (t.ex. lørdag 28.11 kunde inte täckas). Max 2 røde dagar i rad gäller fortfarande.
  const pairOrderDays = [...dayInfos].sort((a, b) =>
    ((b.isWeekend || b.isHoliday) - (a.isWeekend || a.isHoliday))
    || ((b.date.getDay() === 1 ? 1 : 0) - (a.date.getDay() === 1 ? 1 : 0))
    || a.dateStr.localeCompare(b.dateStr));
  // (röd-dags-rotation mellan parmedlemmar sker nu deterministiskt i sortedPairCandidates)
  for (const info of pairOrderDays) {
    if (pairEmps.length === 0 || pairCovered(info)) continue;
    const pick = pickPairFor(info);
    if (pick) {
      addAssignment(info, pick);
    } else {
      warnings.push(
        `⚠️ ${info.dateStr}: «alltid en på jobb»-paret kan INTE täcka dagen ` +
        `(max ${MAX_DAYS_PER_WEEK} arbetsdagar/vecka, 2-helgedagar-regeln eller redan bokad) ` +
        `— kräver manuell åtgärd!`
      );
    }
  }

  // Pass 1: minimumsbemanning (minst minPerDay från kategorin) — i
  // prioriterad ordning: helligdager → søndager → ukedagar.
  for (const info of orderedDays) {
    const existing = catStaffingByDate.get(info.dateStr) || 0;
    if (existing >= minPerDay) continue;
    let missing = minPerDay - existing;
    // Pass 0 har redan gett dagen till paret när det gick. Övriga vakter
    // fördelas RÄTTVIST via pickFor (fillRatio/kontrakt först) — så att alla
    // minst fyller sitt kontrakt och extra/andra kan fylla flera vakter samma dag.
    if (pairEmps.length > 0 && !pairCovered(info)) {
      warnings.push(
        `${info.dateStr}: ingen av det valda paret kan jobba (max ${MAX_DAYS_PER_WEEK} arbetsdagar/vecka nådd).`
      );
    }
    for (let i = 0; i < missing; i++) {
      let pick = pickForDay(info);
      // Det får aldrig bli 2 vakter som ikke kan fylles — 1 er ok.
      // Nödfall: om mer æn 1 vakt skulle bli ofylld tas helgansatte
      // in på vardagar också.
      if (!pick && missing - i > 1) pick = pickForDay(info, true);
      if (!pick) {
        warnings.push(
          `${info.dateStr}: 1 vakt kunde ikke fylles — ` +
          `inga lediga (max ${MAX_DAYS_PER_WEEK} arbetsdagar/vecka nådd eller redan bokad).`
        );
        break;
      }
      addAssignmentWithWeekendPair(info, pick);
    }
  }

  // Pass 2: extra bemanning (omsetning/söndag/helligdag) ovanpå minimum,
  // fortfarande jämnt fördelat — i prioriterad ordning: helligdager →
  // söndager → ukedagar.
  for (const info of orderedDays) {
    const existing = catStaffingByDate.get(info.dateStr) || 0;
    let missing = Math.max(0, info.fullNeed - existing);
    if (missing <= 0) continue;
    // Ingen par-prioritet här: resterande behov fördelas rättvist via pickFor
    // (fillRatio/kontrakt), så alla minst fyller kontraktet och extra kan fylla
    // flera vakter samma dag (hela helger via addAssignmentWithWeekendPair).
    for (let i = 0; i < missing; i++) {
      let pick = pickForDay(info);
      // Det får aldrig bli 2 vakter som ikke kan fylles — 1 er ok.
      // Nödfall: om mer æn 1 vakt skulle bli ofylld tas helgansatte
      // in på vardagar också.
      if (!pick && missing - i > 1) pick = pickForDay(info, true);
      if (!pick) {
        warnings.push(
          `${info.dateStr}: 1 vakt kunde ikke fylles — ` +
          `inga lediga (max ${MAX_DAYS_PER_WEEK} arbetsdagar/vecka nådd eller redan bokad).`
        );
        break;
      }
      addAssignmentWithWeekendPair(info, pick);
    }
  }


  // Hjälp: ordna dagar så att "kant-dagar" (där A inte också jobbar dagen före/efter) kommer först,
  // så rebalans flyttar änden av ett block i stället för att splittra det mitt i.
  const edgeFirst = (aId, dsList) => {
    const busyA = busyDatesByEmp.get(aId) || new Set();
    const edge = (d) => {
      const [yy, mm, dd] = d.split('-').map(Number);
      const prev = toDateStr(new Date(yy, mm - 1, dd - 1));
      const next = toDateStr(new Date(yy, mm - 1, dd + 1));
      return (busyA.has(prev) ? 1 : 0) + (busyA.has(next) ? 1 : 0);
    };
    return [...dsList].sort((x, y) => edge(x) - edge(y));
  };

  // Pass 3: REBALANSERING inom varje vecka — högre kontrakts% ska aldrig ha färre
  // dagar än lägre % samma vecka (per Bjørn 2026-11-25: "alla fasta under 80% medan en
  // 70% ligger över — tex 8-9 dec"). Flytta från mest till minst arbetade, men bara
  // från lägre/samma % till högre/samma % (så 80% aldrig hamnar under 70%). Hårda
  // regler + par-täckning gäller fortfarande.
  const pctOf = (emp) => { const p = Number(emp && emp.contractPercent); return p > 0 ? p : 100; };
  for (const wk of [...weekDatesMap.keys()]) {
    const wds = weekDatesMap.get(wk);
    let guard = 0;
    while (guard++ < 40) {
      const worked = candidates.map(emp => {
        let c = 0;
        for (const ds of wds) if ((busyDatesByEmp.get(String(emp.id)) || new Set()).has(ds)) c++;
        return { id: String(emp.id), emp, c };
      }).sort((a, b) => b.c - a.c);
      // välj donor (mest) -> receiver (minst) med diff >= 2 där donor% <= receiver%
      let chosen = null;
      outer: for (const A of worked) {
        for (let i = worked.length - 1; i >= 0; i--) {
          const B = worked[i];
          const minDiff = pctOf(A.emp) < pctOf(B.emp) ? 1 : 2; // högre % ska aldrig ha färre dagar
          if (A.c - B.c < minDiff) continue;
          if (pctOf(A.emp) > pctOf(B.emp)) continue; // aldrig från högre % till lägre %
          chosen = [A, B];
          break outer;
        }
      }
      if (!chosen) break;
      const [A, B] = chosen;
      const aId = A.id, bId = B.id;
      let moved = false;
      for (const ds of edgeFirst(aId, wds)) {
        if (!(busyDatesByEmp.get(aId) || new Set()).has(ds)) continue;
        if ((busyDatesByEmp.get(bId) || new Set()).has(ds)) continue;
        const info = dayInfoByDate.get(ds);
        if (!info) continue;
        if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(bId))) continue;
        if ((workDaysByEmpWeek.get(`${bId}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) continue;
        if ((workDaysByEmpWeek.get(`${aId}_${wk}`) || 0) <= 2) continue; // töm inte ur veckan helt
        if (!weekendOk(bId, info)) continue;
        if (!consecOk(bId, ds)) continue;
        const pairStillCovered =
          pairEmps.some(pe => String(pe.id) === bId) ||
          pairEmps.some(pe => String(pe.id) !== aId && runBusyByEmpDate.has(`${pe.id}_${ds}`));
        if (pairEmps.length > 0 && !pairStillCovered) continue;
        // --- flytta A -> B ---
        const ai = assignments.findIndex(x => String(x.employeeId) === aId && x.date === ds);
        if (ai >= 0) { assignments[ai].employeeId = B.emp.id; assignments[ai].employeeName = B.emp.name; }
        busyDatesByEmp.get(aId)?.delete(ds);
        runBusyByEmpDate.delete(`${aId}_${ds}`);
        busyByEmpDate.delete(`${aId}_${ds}`);
        noteBusy(bId, ds);
        busyByEmpDate.add(`${bId}_${ds}`);
        runBusyByEmpDate.add(`${bId}_${ds}`);
        workDaysByEmpWeek.set(`${aId}_${wk}`, (workDaysByEmpWeek.get(`${aId}_${wk}`) || 1) - 1);
        workDaysByEmpWeek.set(`${bId}_${wk}`, (workDaysByEmpWeek.get(`${bId}_${wk}`) || 0) + 1);
        plannedCount.set(aId, (plannedCount.get(aId) || 1) - 1);
        plannedCount.set(bId, (plannedCount.get(bId) || 0) + 1);
        if (weekendIdx.has(ds)) {
          holidayCountByEmp.set(aId, (holidayCountByEmp.get(aId) || 1) - 1);
          holidayCountByEmp.set(bId, (holidayCountByEmp.get(bId) || 0) + 1);
        }
        const names = namesByDate.get(ds);
        const ni = names ? names.indexOf(A.emp.name) : -1;
        if (ni >= 0) names[ni] = B.emp.name; else names?.push(B.emp.name);
        moved = true;
        break;
      }
      if (!moved) break;
    }
  }

  // Pass 3b: global utjämning inom SAMMA kontrakts% (totalt över perioden inom 2 dagar)
  {
    let guard = 0;
    while (guard++ < 200) {
      const worked = candidates.map(emp => {
        const busy = busyDatesByEmp.get(String(emp.id)) || new Set();
        let c = 0;
        for (const ds of busy) if (dayInfoByDate.has(ds)) c++;
        return { id: String(emp.id), emp, c };
      }).sort((a, b) => b.c - a.c);
      let chosen = null;
      outer: for (const A of worked) {
        for (let i = worked.length - 1; i >= 0; i--) {
          const B = worked[i];
          if (A.c - B.c < 2) continue;
          if (pctOf(A.emp) !== pctOf(B.emp)) continue; // bara inom samma %
          chosen = [A, B];
          break outer;
        }
      }
      if (!chosen) break;
      const [A, B] = chosen;
      const aId = A.id, bId = B.id;
      let moved = false;
      for (const ds of edgeFirst(aId, [...(busyDatesByEmp.get(aId) || [])].sort())) {
        if ((busyDatesByEmp.get(bId) || new Set()).has(ds)) continue;
        const info = dayInfoByDate.get(ds);
        if (!info) continue;
        const wk = weekKeyFor(info.date);
        if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(bId))) continue;
        if ((workDaysByEmpWeek.get(`${bId}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) continue;
        if ((workDaysByEmpWeek.get(`${aId}_${wk}`) || 0) <= 2) continue;
        if (!weekendOk(bId, info)) continue;
        if (!consecOk(bId, ds)) continue;
        const pairStillCovered =
          pairEmps.some(pe => String(pe.id) === bId) ||
          pairEmps.some(pe => String(pe.id) !== aId && runBusyByEmpDate.has(`${pe.id}_${ds}`));
        if (pairEmps.length > 0 && !pairStillCovered) continue;
        const ai = assignments.findIndex(x => String(x.employeeId) === aId && x.date === ds);
        if (ai >= 0) { assignments[ai].employeeId = B.emp.id; assignments[ai].employeeName = B.emp.name; }
        busyDatesByEmp.get(aId)?.delete(ds);
        runBusyByEmpDate.delete(`${aId}_${ds}`);
        busyByEmpDate.delete(`${aId}_${ds}`);
        noteBusy(bId, ds);
        busyByEmpDate.add(`${bId}_${ds}`);
        runBusyByEmpDate.add(`${bId}_${ds}`);
        workDaysByEmpWeek.set(`${aId}_${wk}`, (workDaysByEmpWeek.get(`${aId}_${wk}`) || 1) - 1);
        workDaysByEmpWeek.set(`${bId}_${wk}`, (workDaysByEmpWeek.get(`${bId}_${wk}`) || 0) + 1);
        plannedCount.set(aId, (plannedCount.get(aId) || 1) - 1);
        plannedCount.set(bId, (plannedCount.get(bId) || 0) + 1);
        if (weekendIdx.has(ds)) {
          holidayCountByEmp.set(aId, (holidayCountByEmp.get(aId) || 1) - 1);
          holidayCountByEmp.set(bId, (holidayCountByEmp.get(bId) || 0) + 1);
        }
        const names = namesByDate.get(ds);
        const ni = names ? names.indexOf(A.emp.name) : -1;
        if (ni >= 0) names[ni] = B.emp.name; else names?.push(B.emp.name);
        moved = true;
        break;
      }
      if (!moved) break;
    }
  }

  // Pass 3c: HELE HELGER for helgansatte (per Bjørn: "josefine får bara enkla dagar på
  // helger, inte hela helger"). När en helgansatt jobbar bara EN dag i en helg, flytta én
  // fast vakt från den andra helgedagen till helgansatten — samma total per dag.
  // Hårda regler + par-täckning gäller fortfarande.
  for (const emp of candidates) {
    if (!weekendOnly.has(String(emp.id))) continue;
    const eId = String(emp.id);
    for (const [wk, wds] of weekDatesMap) {
      const wknd = wds.filter(ds => {
        const [y, m, d] = ds.split('-').map(Number);
        const dow = new Date(y, m - 1, d).getDay();
        return dow === 6 || dow === 0;
      });
      for (let i = 0; i + 1 < wknd.length; i += 2) {
        const sat = wknd[i];
        const sun = wknd[i + 1];
        const worked = busyDatesByEmp.get(eId) || new Set();
        const wSat = worked.has(sat);
        const wSun = worked.has(sun);
        if (wSat === wSun) continue; // 0 eller 2 dager — OK
        const target = wSat ? sun : sat; // dagen helgansatt skal få i tillegg
        const tInfo = dayInfoByDate.get(target);
        if (!tInfo) continue;
        if ((workDaysByEmpWeek.get(`${eId}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) continue;
        if (!weekendOk(eId, tInfo)) continue;
        if (!consecOk(eId, target)) continue;
        // velg en fast donor på target (ikke pair-kritisk)
        const cands = assignments.filter(x => x.date === target && !weekendOnly.has(String(x.employeeId)));
        let donor = null;
        for (const a of cands) {
          const dId = String(a.employeeId);
          const pairCrit = pairEmps.length > 0 && pairEmps.some(pe => String(pe.id) === dId) &&
            !pairEmps.some(pe => String(pe.id) !== dId && runBusyByEmpDate.has(`${pe.id}_${target}`));
          if (pairCrit) continue;
          donor = a;
          break;
        }
        if (!donor) continue;
        const dId = String(donor.employeeId);
        // flytt donor ut av target
        const ai = assignments.indexOf(donor);
        assignments.splice(ai, 1);
        busyDatesByEmp.get(dId)?.delete(target);
        runBusyByEmpDate.delete(`${dId}_${target}`);
        busyByEmpDate.delete(`${dId}_${target}`);
        workDaysByEmpWeek.set(`${dId}_${wk}`, (workDaysByEmpWeek.get(`${dId}_${wk}`) || 1) - 1);
        plannedCount.set(dId, (plannedCount.get(dId) || 1) - 1);
        if (weekendIdx.has(target)) holidayCountByEmp.set(dId, (holidayCountByEmp.get(dId) || 1) - 1);
        const names = namesByDate.get(target);
        const ni = names ? names.indexOf(donor.employeeName) : -1;
        if (ni >= 0) names.splice(ni, 1);
        // legg helgansatt inn på target (samme avdeling/tider som donor hadde)
        assignments.push({
          employeeId: emp.id,
          employeeName: emp.name,
          date: target,
          departmentId: donor.departmentId,
          startTime,
          endTime: endTimeFor(target),
          comment: '',
          autoFilled: true,
          breaks: []
        });
        noteBusy(eId, target);
        busyByEmpDate.add(`${eId}_${target}`);
        runBusyByEmpDate.add(`${eId}_${target}`);
        workDaysByEmpWeek.set(`${eId}_${wk}`, (workDaysByEmpWeek.get(`${eId}_${wk}`) || 0) + 1);
        plannedCount.set(eId, (plannedCount.get(eId) || 0) + 1);
        if (weekendIdx.has(target)) {
          holidayCountByEmp.set(eId, (holidayCountByEmp.get(eId) || 0) + 1);
          noteWeekendWork(eId, target);
        }
        names?.push(emp.name);
      }
    }
  }

  // Pass 3d: minst 2 SAMMANHÄNGANDE fridagar per vecka för fasta anställda (per Bjørn:
  // "enstaka dagar fri" är inte OK). Flytta en kant-dag från någon som saknar 2-fridagar-rad
  // till den minst belastade andra fasta som kan ta den (hårda regler gäller).
  {
    const hasTwoFreeRun = (empId, wk) => {
      const wds = weekDatesMap.get(wk);
      if (!wds) return true;
      const busy = busyDatesByEmp.get(String(empId)) || new Set();
      for (let i = 0; i + 1 < wds.length; i++) {
        const a = wds[i];
        const [ay, am, ad] = a.split('-').map(Number);
        const aNext = toDateStr(new Date(ay, am - 1, ad + 1));
        if (!busy.has(a) && !busy.has(aNext)) return true;
      }
      return false;
    };
    for (const [wk, wds] of weekDatesMap) {
      let guard = 0;
      while (guard++ < 20) {
        const faste = candidates.filter(e => !weekendOnly.has(String(e.id)));
        const needy = faste.find(emp => !hasTwoFreeRun(emp.id, wk));
        if (!needy) break;
        const aId = String(needy.id);
        const busyA = busyDatesByEmp.get(aId) || new Set();
        // välj arbetsdagar som gränsar till LEDIGA dagar först — då slås fridagar ihop
        // till större block (och arbetsdagarna klustras också)
        const freeEdge = (d) => {
          const [yy, mm, dd] = d.split('-').map(Number);
          const prev = toDateStr(new Date(yy, mm - 1, dd - 1));
          const next = toDateStr(new Date(yy, mm - 1, dd + 1));
          return (!busyA.has(prev) ? 1 : 0) + (!busyA.has(next) ? 1 : 0);
        };
        const myDays = [...wds.filter(ds => busyA.has(ds))].sort((x, y) => freeEdge(y) - freeEdge(x));
        let moved = false;
        for (const ds of myDays) {
          const info = dayInfoByDate.get(ds);
          if (!info) continue;
          // mottagare: fast, ikke pair-kritisk på ds, innenfor regler
          const receivers = candidates
            .filter(e => !weekendOnly.has(String(e.id)) && String(e.id) !== aId)
            .filter(e => !(busyDatesByEmp.get(String(e.id)) || new Set()).has(ds))
            .filter(e => (info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(String(e.id))))
            .filter(e => (workDaysByEmpWeek.get(`${e.id}_${wk}`) || 0) < MAX_DAYS_PER_WEEK)
            .filter(e => weekendOk(e.id, info))
            .filter(e => consecOk(e.id, ds))
            .filter(e => {
              if (pairEmps.length === 0) return true;
              const bId = String(e.id);
              return pairEmps.some(pe => String(pe.id) === bId) ||
                pairEmps.some(pe => String(pe.id) !== aId && runBusyByEmpDate.has(`${pe.id}_${ds}`));
            })
            .sort((x, y) => ((workDaysByEmpWeek.get(`${x.id}_${wk}`) || 0) - (workDaysByEmpWeek.get(`${y.id}_${wk}`) || 0)));
          if ((workDaysByEmpWeek.get(`${aId}_${wk}`) || 0) <= 3) break; // töm inte veckan helt
          const recv = receivers[0];
          if (!recv) continue;
          const bId = String(recv.id);
          const ai = assignments.findIndex(x => String(x.employeeId) === aId && x.date === ds);
          if (ai < 0) continue;
          assignments[ai].employeeId = recv.id;
          assignments[ai].employeeName = recv.name;
          busyA.delete(ds);
          busyByEmpDate.delete(`${aId}_${ds}`);
          runBusyByEmpDate.delete(`${aId}_${ds}`);
          noteBusy(bId, ds);
          busyByEmpDate.add(`${bId}_${ds}`);
          runBusyByEmpDate.add(`${bId}_${ds}`);
          workDaysByEmpWeek.set(`${aId}_${wk}`, (workDaysByEmpWeek.get(`${aId}_${wk}`) || 1) - 1);
          workDaysByEmpWeek.set(`${bId}_${wk}`, (workDaysByEmpWeek.get(`${bId}_${wk}`) || 0) + 1);
          plannedCount.set(aId, (plannedCount.get(aId) || 1) - 1);
          plannedCount.set(bId, (plannedCount.get(bId) || 0) + 1);
          if (weekendIdx.has(ds)) {
            holidayCountByEmp.set(aId, (holidayCountByEmp.get(aId) || 1) - 1);
            holidayCountByEmp.set(bId, (holidayCountByEmp.get(bId) || 0) + 1);
            noteWeekendWork(bId, ds);
          }
          const names = namesByDate.get(ds);
          const ni = names ? names.indexOf(needy.name) : -1;
          if (ni >= 0) names[ni] = recv.name; else names?.push(recv.name);
          if (hasTwoFreeRun(aId, wk)) { moved = true; break; }
        }
        if (!moved) break;
      }
    }
  }

  // Pass 3e: söndagar ska växlas mellan parmedlemmar även efter rebalans — om samma
  // parmedlem har två söndagar i rad, flytta den senare till den andra (om regler tillåter).
  if (pairEmps.length > 0) {
    const sundays = [...weekendDates].filter(ds => {
      const [y, m, d] = ds.split('-').map(Number);
      return new Date(y, m - 1, d).getDay() === 0 && dayInfoByDate.has(ds);
    });
    for (let i = 1; i < sundays.length; i++) {
      const prev = sundays[i - 1];
      const cur = sundays[i];
      const curWorkers = pairEmps.filter(pe => (busyDatesByEmp.get(String(pe.id)) || new Set()).has(cur));
      const prevWorker = pairEmps.find(pe => (busyDatesByEmp.get(String(pe.id)) || new Set()).has(prev));
      if (!prevWorker || curWorkers.length === 0) continue;
      if (!curWorkers.some(w => String(w.id) === String(prevWorker.id))) continue; // redan växlat
      const other = pairEmps.find(pe => String(pe.id) !== String(prevWorker.id));
      if (!other) continue;
      const oId = String(other.id);
      const info = dayInfoByDate.get(cur);
      const wk = weekKeyFor(info.date);
      if (!info) continue;
      if ((workDaysByEmpWeek.get(`${oId}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) continue;
      if (!weekendOk(oId, info)) continue;
      if (!consecOk(oId, cur)) continue;
      if ((busyDatesByEmp.get(oId) || new Set()).has(cur)) continue;
      // flytt en av nuvarande par-arbetarna på cur till other
      const donor = curWorkers[0];
      const dId = String(donor.id);
      const ai = assignments.findIndex(x => String(x.employeeId) === dId && x.date === cur);
      if (ai < 0) continue;
      assignments[ai].employeeId = other.id;
      assignments[ai].employeeName = other.name;
      busyDatesByEmp.get(dId)?.delete(cur);
      busyByEmpDate.delete(`${dId}_${cur}`);
      runBusyByEmpDate.delete(`${dId}_${cur}`);
      noteBusy(oId, cur);
      busyByEmpDate.add(`${oId}_${cur}`);
      runBusyByEmpDate.add(`${oId}_${cur}`);
      workDaysByEmpWeek.set(`${dId}_${wk}`, (workDaysByEmpWeek.get(`${dId}_${wk}`) || 1) - 1);
      workDaysByEmpWeek.set(`${oId}_${wk}`, (workDaysByEmpWeek.get(`${oId}_${wk}`) || 0) + 1);
      plannedCount.set(dId, (plannedCount.get(dId) || 1) - 1);
      plannedCount.set(oId, (plannedCount.get(oId) || 0) + 1);
      holidayCountByEmp.set(dId, (holidayCountByEmp.get(dId) || 1) - 1);
      holidayCountByEmp.set(oId, (holidayCountByEmp.get(oId) || 0) + 1);
      noteWeekendWork(oId, cur);
      const names = namesByDate.get(cur);
      const ni = names ? names.indexOf(donor.name) : -1;
      if (ni >= 0) names[ni] = other.name; else names?.push(other.name);
    }
  }

  // Pass 3h: fyll kvarvarande OFYLLDA platser (dagar där behovet ännu inte nåtts) — efter
  // rebalans (3a-3g) kan någon ha veckokvot kvar. Använder pickForDay så helgansatte
  // aldrig får en ensam helgdag (hela helger gäller även här). Varningarna byggs om
  // från slutresultatet.
  {
    // Prioritert ordning (per Bjørn): helger/måndagar/røde dager fylls först även här.
    for (const info of orderedDays) {
      let guard = 0;
      while (guard++ < 10) {
        const planned = assignments.filter(a => a.date === info.dateStr).length;
        const existing = info.existing0 || 0;
        if (planned + existing >= info.fullNeed) break;
        const pick = pickForDay(info);
        if (!pick) break;
        addAssignmentWithWeekendPair(info, pick);
      }
    }
    // uppdatera varningarna: ta bort gamla "kunde inte fylles"-rader, lägg till aktuella
    for (let i = warnings.length - 1; i >= 0; i--) {
      if (warnings[i].includes('vakt kunde ikke fylles')) warnings.splice(i, 1);
    }
    for (const info of dayInfos) {
      const planned = assignments.filter(a => a.date === info.dateStr).length;
      const missing = Math.max(0, info.fullNeed - (info.existing0 || 0) - planned);
      if (missing > 0) {
        warnings.push(
          `${info.dateStr}: ${missing} vakt(er) kunde ikke fylles \u2014 ` +
          `inga lediga (max ${MAX_DAYS_PER_WEEK} arbetsdagar/vecka n\u00e5dd eller redan bokad).`
        );
      }
    }
  }

  // Pass 3f+3g: INGA ensamma dagar — varken ensamma ARBETSDAGAR ("3 fri, 1 vakt, 2 fri")
  // eller ensamma FRIDAGAR ("vakt, fri, vakt"). Båda fixas med byteshandels-mekanism:
  // ägaren tar över en intilliggande dags vakt från en annan anställd (helst byteshandel
  // där donatorn får en av våra andra dagar i gengäld, så bemanning per dag är
  // oförändrad; annars ren överföring i rättvis riktning). För ensamma fridagar finns
  // även omvänt läge: ägaren ger bort kant-vakten bredvid fridagen så fridagarna slås
  // ihop. Ett drag accepteras bara om det minskar mål-typen utan att öka den andra.
  // Par-täckning och alla hårda regler måste hålla; befintliga vakter rörs aldrig.
  {
    const dShift = (ds, n) => {
      const [y, m, d] = ds.split('-').map(Number);
      return toDateStr(new Date(y, m - 1, d + n));
    };
    const dateStrs = dayInfos.map(d => d.dateStr);
    const busyOf = (id) => busyDatesByEmp.get(String(id)) || new Set();
    const isSingleWork = (id, ds) => {
      const p = dayInfoByDate.get(dShift(ds, -1));
      const q = dayInfoByDate.get(dShift(ds, 1));
      if (!p || !q) return false;
      const b = busyOf(id);
      return b.has(ds) && !b.has(p.dateStr) && !b.has(q.dateStr);
    };
    const isSingleFree = (id, ds) => {
      const p = dayInfoByDate.get(dShift(ds, -1));
      const q = dayInfoByDate.get(dShift(ds, 1));
      if (!p || !q) return false;
      const b = busyOf(id);
      return !b.has(ds) && b.has(p.dateStr) && b.has(q.dateStr);
    };
    const countKind = (fn) => {
      let n = 0;
      for (const e of candidates) for (const ds of dateStrs) if (fn(String(e.id), ds)) n++;
      return n;
    };
    const metrics = () => ({ w: countKind(isSingleWork), f: countKind(isSingleFree) });
    const better = (kind, before, after) =>
      kind === 'work' ? (after.w < before.w) // arbetsdagar prioriteras: w måste strikt ner (får flytta f tillfälligt)
                      : (after.f < before.f && after.w <= before.w); // fridagar: f ner utan att skapa nya ensamma arbetsdagar
    const pairOkAfter = (ds, removeId, addId) => {
      if (pairEmps.length === 0) return true;
      return pairEmps.some(pe => {
        const pid = String(pe.id);
        if (addId && pid === String(addId)) return true;
        if (removeId && pid === String(removeId)) return false;
        return runBusyByEmpDate.has(`${pid}_${ds}`);
      });
    };
    // Kan empId ta över en vakt på ds? Hårda regler. netZeroWeek = veckan där emp samtidigt
    // lämnar ifrån sig en dag (byteshandel) → veckototalet där är oförändrat.
    const canTake = (empId, ds, netZeroWeek = null) => {
      const info = dayInfoByDate.get(ds);
      if (!info) return false;
      if (busyByEmpDate.has(`${String(empId)}_${ds}`)) return false;
      const wk = weekKeyFor(info.date);
      if (wk !== netZeroWeek && (workDaysByEmpWeek.get(`${String(empId)}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return false;
      if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(String(empId)))) return false;
      if (!weekendOk(empId, info)) return false;
      if (!consecOk(empId, ds)) return false;
      return true;
    };
    // Flytta en PLANERAD vakt på ds från fromId till toId (befintliga vakter rörs inte).
    const applyMove = (fromId, toId, ds) => {
      if ((shifts || []).some(s => s.date === ds && String(s.employeeId) === String(fromId))) return false;
      const ai = assignments.findIndex(x => String(x.employeeId) === String(fromId) && x.date === ds);
      if (ai < 0) return false;
      const wk = weekKeyFor(dayInfoByDate.get(ds).date);
      const fromEmp = candidates.find(c => String(c.id) === String(fromId));
      const toEmp = candidates.find(c => String(c.id) === String(toId));
      assignments[ai].employeeId = toEmp.id;
      assignments[ai].employeeName = toEmp.name;
      busyOf(fromId).delete(ds);
      busyByEmpDate.delete(`${fromId}_${ds}`);
      runBusyByEmpDate.delete(`${fromId}_${ds}`);
      if (weekendIdx.has(ds) && workedWeekendByEmp.get(String(fromId))) workedWeekendByEmp.get(String(fromId)).delete(ds);
      noteBusy(toId, ds);
      busyByEmpDate.add(`${toId}_${ds}`);
      runBusyByEmpDate.add(`${toId}_${ds}`);
      workDaysByEmpWeek.set(`${fromId}_${wk}`, (workDaysByEmpWeek.get(`${fromId}_${wk}`) || 1) - 1);
      workDaysByEmpWeek.set(`${toId}_${wk}`, (workDaysByEmpWeek.get(`${toId}_${wk}`) || 0) + 1);
      plannedCount.set(String(fromId), (plannedCount.get(String(fromId)) || 1) - 1);
      plannedCount.set(String(toId), (plannedCount.get(String(toId)) || 0) + 1);
      if (weekendIdx.has(ds)) {
        holidayCountByEmp.set(String(fromId), (holidayCountByEmp.get(String(fromId)) || 1) - 1);
        holidayCountByEmp.set(String(toId), (holidayCountByEmp.get(String(toId)) || 0) + 1);
        noteWeekendWork(toId, ds);
      }
      const names = namesByDate.get(ds);
      if (names && fromEmp) {
        const ni = names.indexOf(fromEmp.name);
        if (ni >= 0) names[ni] = toEmp.name; else names.push(toEmp.name);
      }
      return true;
    };
    // Försök fixa EN singel av typen 'work'|'free'; returnerar true vid antaget drag.
    const tryFix = (before, kind) => {
      for (const emp of candidates) {
        if (kind === 'work' && weekendOnly.has(String(emp.id))) continue;
        const eId = String(emp.id);
        const singles = dateStrs.filter(ds => (kind === 'work' ? isSingleWork : isSingleFree)(eId, ds));
        for (const ds of singles) {
          // mål-dagar där ägaren kan TA en vakt:
          //  work-single → granndagarna (förläng blocket)
          //  free-single → själva fridagen (ägaren börjar jobba där)
          const targets = kind === 'work'
            ? [dShift(ds, -1), dShift(ds, 1)].filter(d2 => dayInfoByDate.has(d2) && !busyOf(eId).has(d2))
            : [ds];
          for (const ds2 of targets) {
            const info2 = dayInfoByDate.get(ds2);
            if (!info2) continue;
            const wk2 = weekKeyFor(info2.date);
            const donors = [...new Set(assignments.filter(a => a.date === ds2).map(a => String(a.employeeId)))]
              .filter(dId => dId !== eId)
              .sort((x, y) => (workDaysByEmpWeek.get(`${y}_${wk2}`) || 0) - (workDaysByEmpWeek.get(`${x}_${wk2}`) || 0));
            for (const dId of donors) {
              if (!pairOkAfter(ds2, dId, eId)) continue;
              // (1) byteshandel: donatorn tar en av ägarens arbetsdagar där donatorn är ledig
              const myDays = dateStrs.filter(d3 => busyOf(eId).has(d3) && d3 !== ds2 && !busyOf(dId).has(d3));
              const swapCands = myDays
                .filter(d3 => canTake(dId, d3, wk2))
                .filter(d3 => pairOkAfter(d3, eId, dId))
                .map(d3 => ({ d3, eCan: canTake(eId, ds2, weekKeyFor(dayInfoByDate.get(d3).date)) }))
                .filter(x => x.eCan)
                .sort((a, b) => {
                  const edge = (d) => (busyOf(eId).has(dShift(d, -1)) ? 0 : 1) + (busyOf(eId).has(dShift(d, 1)) ? 0 : 1);
                  return edge(b.d3) - edge(a.d3);
                });
              let best = null;
              for (const { d3 } of swapCands) {
                applyMove(dId, eId, ds2);
                applyMove(eId, dId, d3);
                const m = metrics();
                applyMove(eId, dId, ds2); // återställ
                applyMove(dId, eId, d3);
                if (!best || (m.w + m.f) < (best.w + best.f)) best = { d3, w: m.w, f: m.f };
                if (m.w === 0 && m.f === 0) break;
              }
              if (best && better(kind, before, best)) {
                applyMove(dId, eId, ds2);
                applyMove(eId, dId, best.d3);
                return true;
              }
              // (2) ren överföring — bara i rättvis riktning (från fler till färre dagar)
              if ((plannedCount.get(dId) || 0) > (plannedCount.get(eId) || 0) && canTake(eId, ds2)) {
                applyMove(dId, eId, ds2);
                const m = metrics();
                if (better(kind, before, m)) return true;
                applyMove(eId, dId, ds2); // återställ
              }
            }
          }
          // för free-single: även omvänt läge — ägaren ger bort kant-vakten bredvid fridagen
          if (kind === 'free') {
            for (const dw of [dShift(ds, -1), dShift(ds, 1)]) {
              if (!dayInfoByDate.has(dw) || !busyOf(eId).has(dw)) continue;
              const infoW = dayInfoByDate.get(dw);
              const wkW = weekKeyFor(infoW.date);
              const receivers = candidates
                .map(c => String(c.id))
                .filter(rId => rId !== eId && !busyOf(rId).has(dw))
                .filter(rId => canTake(rId, dw))
                .filter(rId => pairOkAfter(dw, eId, rId))
                .filter(rId => (plannedCount.get(rId) || 0) < (plannedCount.get(eId) || 0))
                .sort((x, y) => (workDaysByEmpWeek.get(`${x}_${wkW}`) || 0) - (workDaysByEmpWeek.get(`${y}_${wkW}`) || 0));
              const rId = receivers[0];
              if (!rId) continue;
              applyMove(eId, rId, dw);
              const m = metrics();
              if (better(kind, before, m)) return true;
              applyMove(rId, eId, dw); // återställ
            }
          }
        }
      }
      return false;
    };
    let guard = 0;
    while (guard++ < 150) {
      const before = metrics();
      if (before.w === 0 && before.f === 0) break;
      if (tryFix(before, 'work')) continue;
      if (tryFix(before, 'free')) continue;
      break;
    }
  }

  // Pass 3j: HELGA HELGER + VÄXLADE HELGER för helgansatte — körs efter 3f+3g, före 3i.
  // Regler (per Bjørn): (1) en helgansatt som jobbar helg ska jobba HELA helgen
  // (lørdag+søndag), aldrig bara en ensam dag; (2) två helgansatte ska INTE jobba
  // samma helg (växla helger mellan extra). Strategi per helg: om två extra är inne,
  // konsolidera till en av dem (den andra dagarna flyttas till den kvarvarande extra
  // eller till en fast anställd); om en extra bara har en dag, ge hen partnerns dag
  // (från fast anställd, via flytt eller byte) — annars flyttas ensam-dagen till en
  // fast anställd. Ett drag accepteras bara om poängen (splittade helger + samma-helg)
  // minskar. Hårda regler + par-täckning gäller alltid.
  {
    const dS = (ds, n) => {
      const [y, m, d] = ds.split('-').map(Number);
      return toDateStr(new Date(y, m - 1, d + n));
    };
    const busyOf = (id) => busyDatesByEmp.get(String(id)) || new Set();
    // helger inom perioden: (lørdag, søndag)-par
    const weekends = [];
    for (const info of dayInfos) {
      if (!info.isSunday) continue;
      const sat = dS(info.dateStr, -1);
      const satInfo = dayInfoByDate.get(sat);
      if (satInfo && satInfo.isWeekend) weekends.push([sat, info.dateStr]);
    }
    const extraIds = candidates.filter(e => weekendOnly.has(String(e.id))).map(e => String(e.id));
    const score = () => {
      let n = 0;
      for (const [sat, sun] of weekends) {
        const inW = extraIds.filter(id => busyOf(id).has(sat) || busyOf(id).has(sun));
        if (inW.length >= 2) n += 2; // två extra samma helg
        else if (inW.length === 1) {
          const b = busyOf(inW[0]);
          if (!(b.has(sat) && b.has(sun))) n += 1; // splittad helg
        }
      }
      return n;
    };
    const pairOkAfter = (ds, removeId, addId) => {
      if (pairEmps.length === 0) return true;
      return pairEmps.some(pe => {
        const pid = String(pe.id);
        if (addId && pid === String(addId)) return true;
        if (removeId && pid === String(removeId)) return false;
        return runBusyByEmpDate.has(`${pid}_${ds}`);
      });
    };
    const canTake = (empId, ds, netZeroWeek = null) => {
      const info = dayInfoByDate.get(ds);
      if (!info) return false;
      if (busyByEmpDate.has(`${String(empId)}_${ds}`)) return false;
      const wk = weekKeyFor(info.date);
      if (wk !== netZeroWeek && (workDaysByEmpWeek.get(`${String(empId)}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return false;
      if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(String(empId)))) return false;
      if (!weekendOk(empId, info)) return false;
      if (!consecOk(empId, ds)) return false;
      return true;
    };
    const applyMove = (fromId, toId, ds) => {
      if ((shifts || []).some(s => s.date === ds && String(s.employeeId) === String(fromId))) return false;
      const ai = assignments.findIndex(x => String(x.employeeId) === String(fromId) && x.date === ds);
      if (ai < 0) return false;
      const wk = weekKeyFor(dayInfoByDate.get(ds).date);
      const fromEmp = candidates.find(c => String(c.id) === String(fromId));
      const toEmp = candidates.find(c => String(c.id) === String(toId));
      assignments[ai].employeeId = toEmp.id;
      assignments[ai].employeeName = toEmp.name;
      busyOf(fromId).delete(ds);
      busyByEmpDate.delete(`${fromId}_${ds}`);
      runBusyByEmpDate.delete(`${fromId}_${ds}`);
      if (weekendIdx.has(ds) && workedWeekendByEmp.get(String(fromId))) workedWeekendByEmp.get(String(fromId)).delete(ds);
      noteBusy(toId, ds);
      busyByEmpDate.add(`${toId}_${ds}`);
      runBusyByEmpDate.add(`${toId}_${ds}`);
      workDaysByEmpWeek.set(`${fromId}_${wk}`, (workDaysByEmpWeek.get(`${fromId}_${wk}`) || 1) - 1);
      workDaysByEmpWeek.set(`${toId}_${wk}`, (workDaysByEmpWeek.get(`${toId}_${wk}`) || 0) + 1);
      plannedCount.set(String(fromId), (plannedCount.get(String(fromId)) || 1) - 1);
      plannedCount.set(String(toId), (plannedCount.get(String(toId)) || 0) + 1);
      if (weekendIdx.has(ds)) {
        holidayCountByEmp.set(String(fromId), (holidayCountByEmp.get(String(fromId)) || 1) - 1);
        holidayCountByEmp.set(String(toId), (holidayCountByEmp.get(String(toId)) || 0) + 1);
        noteWeekendWork(toId, ds);
      }
      const names = namesByDate.get(ds);
      if (names && fromEmp) {
        const ni = names.indexOf(fromEmp.name);
        if (ni >= 0) names[ni] = toEmp.name; else names.push(toEmp.name);
      }
      return true;
    };
    // flytta en dags vakt från fromId till bästa möjliga mottagare (icke-extra); true om flyttad
    const moveToFaste = (fromId, ds) => {
      const info = dayInfoByDate.get(ds);
      if (!info) return false;
      const wk = weekKeyFor(info.date);
      const receivers = candidates
        .map(c => String(c.id))
        .filter(rId => rId !== fromId && !weekendOnly.has(rId))
        .filter(rId => canTake(rId, ds))
        .filter(rId => pairOkAfter(ds, fromId, rId))
        .sort((x, y) => {
          const bx = busyOf(x), by = busyOf(y);
          const adj = (b) => (b.has(dS(ds, -1)) || b.has(dS(ds, 1)) ? 1 : 0);
          return adj(by) - adj(bx) || ((workDaysByEmpWeek.get(`${x}_${wk}`) || 0) - (workDaysByEmpWeek.get(`${y}_${wk}`) || 0));
        });
      const rId = receivers[0];
      if (!rId) return false;
      applyMove(fromId, rId, ds);
      return true;
    };
    let guard = 0;
    while (guard++ < 150) {
      const before = score();
      if (before === 0) break;
      let progressed = false;
      let done = false;
      for (const [sat, sun] of weekends) {
        if (done) break;
        const inW = extraIds.filter(id => busyOf(id).has(sat) || busyOf(id).has(sun));
        // (1) två extra samma helg → konsolidera till EN av dem
        if (inW.length >= 2) {
          inW.sort((a, b) => {
            const ba = busyOf(a), bb = busyOf(b);
            const wa = (ba.has(sat) ? 1 : 0) + (ba.has(sun) ? 1 : 0);
            const wb = (bb.has(sat) ? 1 : 0) + (bb.has(sun) ? 1 : 0);
            return wb - wa || (plannedCount.get(b) || 0) - (plannedCount.get(a) || 0);
          });
          const keep = inW[0];
          for (const loser of inW.slice(1)) {
            if (done) break;
            for (const d of [sat, sun].filter(x => busyOf(loser).has(x))) {
              // (a) ge dagen till den kvarvarande extra (hela helgen åt hen)
              if (pairOkAfter(d, loser, keep) && canTake(keep, d)) {
                applyMove(loser, keep, d);
                if (score() < before) { progressed = true; done = true; break; }
                applyMove(keep, loser, d); // återställ
              }
              if (done) break;
              // (b) flytta dagen till en fast anställd
              if (moveToFaste(loser, d)) {
                if (score() < before) { progressed = true; done = true; break; }
                // återställ: hitta vem som fick den
                const now = assignments.find(a => a.date === d && !extraIds.includes(String(a.employeeId)) && String(a.employeeId) !== loser);
                if (now) applyMove(String(now.employeeId), loser, d);
              }
            }
          }
          if (done) break;
          continue;
        }
        // (2) en extra med bara EN dag i helgen → hela helgen eller bort
        if (inW.length === 1) {
          const eId = inW[0];
          const b = busyOf(eId);
          const worked = b.has(sat) ? sat : sun;
          const partner = worked === sat ? sun : sat;
          if (b.has(partner)) continue; // redan hela helgen
          // (a) ge partnerns dag till extra (donor = någon som jobbar partner)
          const donors = [...new Set(assignments.filter(a => a.date === partner).map(a => String(a.employeeId)))]
            .filter(dId => dId !== eId)
            .sort((x, y) => (plannedCount.get(y) || 0) - (plannedCount.get(x) || 0));
          for (const dId of donors) {
            if (done) break;
            if (!pairOkAfter(partner, dId, eId)) continue;
            const wkP = weekKeyFor(dayInfoByDate.get(partner).date);
            // ren överföring
            if (canTake(eId, partner)) {
              applyMove(dId, eId, partner);
              if (score() < before) { progressed = true; done = true; break; }
              applyMove(eId, dId, partner); // återställ
            }
            if (done) break;
            // byteshandel: donatorn tar en av extras andra dagar
            const myDays = [...b].filter(d3 => dayInfoByDate.has(d3) && d3 !== worked && d3 !== partner && !busyOf(dId).has(d3));
            for (const d3 of myDays) {
              if (!canTake(dId, d3, wkP)) continue;
              if (!pairOkAfter(d3, eId, dId)) continue;
              if (!canTake(eId, partner, weekKeyFor(dayInfoByDate.get(d3).date))) continue;
              applyMove(dId, eId, partner);
              applyMove(eId, dId, d3);
              if (score() < before) { progressed = true; done = true; break; }
              applyMove(eId, dId, partner); // återställ
              applyMove(dId, eId, d3);
            }
          }
          if (done) break;
          // (b) extra kan inte ta partner → flytta ensam-dagen till fast anställd
          if (moveToFaste(eId, worked)) {
            if (score() < before) { progressed = true; done = true; break; }
            const now = assignments.find(a => a.date === worked && String(a.employeeId) !== eId && !extraIds.includes(String(a.employeeId)));
            if (now) applyMove(String(now.employeeId), eId, worked);
          }
        }
      }
      if (!progressed) break;
    }
  }

  // Pass 3k: HELGANSATTE TAR RÖDA DAGAR FRÅN FASTA + VARTANNAN HELG (per Bjørn:
  // "en extra ansatt ska få varannan helg och ta vakter från fast ansatta").
  // För varje röd dags grupp (helg/helligdag): målet är att EN helgansatt täcker
  // hela gruppen — helst den som INTE jobbade föregående grupp (varannan helg
  // växlas mellan extra). Flytta därför alla genererade vakter i gruppen
  // (från fasta OCH från andra extra) till mål-extra så långt det går.
  // Hårda regler + par gäller. Körs efter 3j (hela/växlande helger), före 3l och 3i.
  {
    const dS = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); return toDateStr(new Date(y, m - 1, d + n)); };
    const busyOf = (id) => busyDatesByEmp.get(String(id)) || new Set();
    const extraIds = candidates.filter(e => weekendOnly.has(String(e.id))).map(e => String(e.id));
    const pairOkAfter = (ds, removeId, addId) => {
      if (pairEmps.length === 0) return true;
      return pairEmps.some(pe => {
        const pid = String(pe.id);
        if (addId && pid === String(addId)) return true;
        if (removeId && pid === String(removeId)) return false;
        return runBusyByEmpDate.has(`${pid}_${ds}`);
      });
    };
    const canTake = (empId, ds) => {
      const info = dayInfoByDate.get(ds);
      if (!info) return false;
      if (busyByEmpDate.has(`${String(empId)}_${ds}`)) return false;
      const wk = weekKeyFor(info.date);
      if ((workDaysByEmpWeek.get(`${String(empId)}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return false;
      if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(String(empId)))) return false;
      if (!weekendOk(empId, info)) return false;
      if (!consecOk(empId, ds)) return false;
      return true;
    };
    const applyMove = (fromId, toId, ds) => {
      if ((shifts || []).some(sh => sh.date === ds && String(sh.employeeId) === String(fromId))) return false;
      const ai = assignments.findIndex(x => String(x.employeeId) === String(fromId) && x.date === ds);
      if (ai < 0) return false;
      const wk = weekKeyFor(dayInfoByDate.get(ds).date);
      const fromEmp = candidates.find(c => String(c.id) === String(fromId));
      const toEmp = candidates.find(c => String(c.id) === String(toId));
      assignments[ai].employeeId = toEmp.id;
      assignments[ai].employeeName = toEmp.name;
      busyOf(fromId).delete(ds);
      busyByEmpDate.delete(`${fromId}_${ds}`);
      runBusyByEmpDate.delete(`${fromId}_${ds}`);
      if (weekendIdx.has(ds) && workedWeekendByEmp.get(String(fromId))) workedWeekendByEmp.get(String(fromId)).delete(ds);
      noteBusy(toId, ds);
      busyByEmpDate.add(`${toId}_${ds}`);
      runBusyByEmpDate.add(`${toId}_${ds}`);
      workDaysByEmpWeek.set(`${fromId}_${wk}`, (workDaysByEmpWeek.get(`${fromId}_${wk}`) || 1) - 1);
      workDaysByEmpWeek.set(`${toId}_${wk}`, (workDaysByEmpWeek.get(`${toId}_${wk}`) || 0) + 1);
      plannedCount.set(String(fromId), (plannedCount.get(String(fromId)) || 1) - 1);
      plannedCount.set(String(toId), (plannedCount.get(String(toId)) || 0) + 1);
      if (weekendIdx.has(ds)) {
        holidayCountByEmp.set(String(fromId), (holidayCountByEmp.get(String(fromId)) || 1) - 1);
        holidayCountByEmp.set(String(toId), (holidayCountByEmp.get(String(toId)) || 0) + 1);
        noteWeekendWork(toId, ds);
      }
      const names = namesByDate.get(ds);
      if (names && fromEmp) {
        const ni = names.indexOf(fromEmp.name);
        if (ni >= 0) names[ni] = toEmp.name; else names.push(toEmp.name);
      }
      return true;
    };
    if (extraIds.length > 0) {
      // röda dags grupper: helger (lör+sön) + enstaka röda vardagar (t.ex. juldagen)
      const groups = [];
      const seen = new Set();
      for (const info of dayInfos) {
        if (!info.isSunday) continue;
        const sat = dS(info.dateStr, -1);
        const satInfo = dayInfoByDate.get(sat);
        if (satInfo && satInfo.isWeekend && !seen.has(sat)) {
          groups.push([sat, info.dateStr]);
          seen.add(sat); seen.add(info.dateStr);
        }
      }
      for (const info of dayInfos) {
        if ((info.isHoliday || info.isWeekend) && !seen.has(info.dateStr)) {
          groups.push([info.dateStr]);
          seen.add(info.dateStr);
        }
      }
      // enkelriktad genomgång: håll reda på vem som tog FÖRRA gruppen (varannan helg)
      let lastExtra = null;
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        // mål-extra för gruppen: helst den som INTE tog förra gruppen, annars mest kapacitet
        const cand = extraIds
          .map(rId => ({ rId, n: g.filter(d => canTake(rId, d)).length }))
          .filter(x => x.n > 0)
          .sort((a, b) => ((a.rId === lastExtra ? 1 : 0) - (b.rId === lastExtra ? 1 : 0)) || b.n - a.n);
        if (cand.length === 0) continue;
        const tId = cand[0].rId;
        let moved = false;
          for (const ds of g) {
            if (!canTake(tId, ds)) continue;
            // alla andra som har en GENERERAD vakt denna dag (fasta eller andra extra) försöker flyttas till tId
            const donors = [...new Set(assignments.filter(a => a.date === ds).map(a => String(a.employeeId)))]
              .filter(dId => dId !== tId && pairOkAfter(ds, dId, tId))
              .filter(dId => {
                // helgansatt donator: flytta bara hela helgen (partnerdag också till tId), aldrig splittrad
                if (!weekendOnly.has(dId)) return true;
                const partner = weekendPartnerOf(ds);
                if (partner && busyOf(dId).has(partner)) return canTake(tId, partner) && pairOkAfter(partner, dId, tId);
                return true;
              })
              .sort((a, b) => {
                // andra extra först (konsolidera till mål-extra), sedan fasta med flest dagar
                const aX = weekendOnly.has(a) ? 0 : 1, bX = weekendOnly.has(b) ? 0 : 1;
                return aX - bX || (plannedCount.get(b) || 0) - (plannedCount.get(a) || 0);
              });
            if (donors.length === 0) continue;
            if (applyMove(donors[0], tId, ds)) moved = true;
          }
        if (moved) lastExtra = tId;
      }
    }
  }

  // Pass 3l: INGEN FAST ANSTÄLLD MED >3 FRIDAGAR I RAD (per Bjørn, mjuk regel:
  // "helst ska ingen fast ansatt ha mer än 3 dager fri på rad"). Hitta följder
  // av ≥4 lediga dagar hos fasta och försök flytta en vakt från någon som jobbar
  // en dag i följden till den anställde (kantdagar först). Hårda regler + par
  // gäller; fast donator får inte själv >3 fri i rad efter flytten och
  // %-rättvisan (3i) får inte brytas; helgansatt donator flyttas bara hela
  // helgen (aldrig splittrad). Körs efter 3k, före 3i.
  {
    const dS = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); return toDateStr(new Date(y, m - 1, d + n)); };
    const busyOf = (id) => busyDatesByEmp.get(String(id)) || new Set();
    const pctOf = (emp) => { const p = Number(emp && emp.contractPercent); return p > 0 ? p : 100; };
    const totalOf = (id) => (busyDatesByEmp.get(String(id)) || new Set()).size;
    const maxFreeRun = (id) => {
      let run = 0, max = 0;
      for (const info of dayInfos) {
        if (busyOf(id).has(info.dateStr)) run = 0;
        else { run++; if (run > max) max = run; }
      }
      return max;
    };
    const pairOkAfter = (ds, removeId, addId) => {
      if (pairEmps.length === 0) return true;
      return pairEmps.some(pe => {
        const pid = String(pe.id);
        if (addId && pid === String(addId)) return true;
        if (removeId && pid === String(removeId)) return false;
        return runBusyByEmpDate.has(`${pid}_${ds}`);
      });
    };
    const canTake = (empId, ds) => {
      const info = dayInfoByDate.get(ds);
      if (!info) return false;
      if (busyByEmpDate.has(`${String(empId)}_${ds}`)) return false;
      const wk = weekKeyFor(info.date);
      if ((workDaysByEmpWeek.get(`${String(empId)}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return false;
      if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(String(empId)))) return false;
      if (!weekendOk(empId, info)) return false;
      if (!consecOk(empId, ds)) return false;
      return true;
    };
    const applyMove = (fromId, toId, ds) => {
      if ((shifts || []).some(sh => sh.date === ds && String(sh.employeeId) === String(fromId))) return false;
      const ai = assignments.findIndex(x => String(x.employeeId) === String(fromId) && x.date === ds);
      if (ai < 0) return false;
      const wk = weekKeyFor(dayInfoByDate.get(ds).date);
      const fromEmp = candidates.find(c => String(c.id) === String(fromId));
      const toEmp = candidates.find(c => String(c.id) === String(toId));
      assignments[ai].employeeId = toEmp.id;
      assignments[ai].employeeName = toEmp.name;
      busyOf(fromId).delete(ds);
      busyByEmpDate.delete(`${fromId}_${ds}`);
      runBusyByEmpDate.delete(`${fromId}_${ds}`);
      if (weekendIdx.has(ds) && workedWeekendByEmp.get(String(fromId))) workedWeekendByEmp.get(String(fromId)).delete(ds);
      noteBusy(toId, ds);
      busyByEmpDate.add(`${toId}_${ds}`);
      runBusyByEmpDate.add(`${toId}_${ds}`);
      workDaysByEmpWeek.set(`${fromId}_${wk}`, (workDaysByEmpWeek.get(`${fromId}_${wk}`) || 1) - 1);
      workDaysByEmpWeek.set(`${toId}_${wk}`, (workDaysByEmpWeek.get(`${toId}_${wk}`) || 0) + 1);
      plannedCount.set(String(fromId), (plannedCount.get(String(fromId)) || 1) - 1);
      plannedCount.set(String(toId), (plannedCount.get(String(toId)) || 0) + 1);
      if (weekendIdx.has(ds)) {
        holidayCountByEmp.set(String(fromId), (holidayCountByEmp.get(String(fromId)) || 1) - 1);
        holidayCountByEmp.set(String(toId), (holidayCountByEmp.get(String(toId)) || 0) + 1);
        noteWeekendWork(toId, ds);
      }
      const names = namesByDate.get(ds);
      if (names && fromEmp) {
        const ni = names.indexOf(fromEmp.name);
        if (ni >= 0) names[ni] = toEmp.name; else names.push(toEmp.name);
      }
      return true;
    };
    let guard = 0;
    while (guard++ < 200) {
      let fixedAny = false;
      for (const emp of candidates) {
        if (weekendOnly.has(String(emp.id))) continue;
        const id = String(emp.id);
        if (maxFreeRun(id) <= 3) continue;
        // första följd av ≥4 lediga dagar
        let runStart = null, runLen = 0;
        for (const info of dayInfos) {
          if (busyOf(id).has(info.dateStr)) { runLen = 0; runStart = null; continue; }
          if (runLen === 0) runStart = info.dateStr;
          runLen++;
          if (runLen >= 4) break;
        }
        if (runLen < 4) continue;
        const runDays = [];
        for (let i = 0; i < runLen; i++) runDays.push(dS(runStart, i));
        const bn = (ds) => (busyOf(id).has(dS(ds, -1)) ? 1 : 0) + (busyOf(id).has(dS(ds, 1)) ? 1 : 0);
        const tryDays = [...runDays].sort((a, b) => bn(b) - bn(a)); // kantdagar först
        let fixed = false;
        for (const ds of tryDays) {
          if (fixed) break;
          if (!canTake(id, ds)) continue;
          const donors = [...new Set(assignments.filter(a => a.date === ds).map(a => String(a.employeeId)))]
            .filter(dId => dId !== id && pairOkAfter(ds, dId, id))
            .sort((a, b) => (plannedCount.get(b) || 0) - (plannedCount.get(a) || 0));
          for (const dId of donors) {
            if (fixed) break;
            const dEmp = candidates.find(c => String(c.id) === dId);
            // %-rättvisa (samma regel som 3i): högre % får aldrig färre totalt än lägre %
            if (pctOf(dEmp) > pctOf(emp) && totalOf(dId) - 1 < totalOf(id) + 1) continue;
            if (weekendOnly.has(dId)) {
              // helgansatt donator: flytta bara hela helgen (aldrig splittrad)
              const partner = weekendPartnerOf(ds);
              const partnerWorked = partner && busyOf(dId).has(partner);
              if (partnerWorked) {
                if (!canTake(id, partner) || !pairOkAfter(partner, dId, id)) continue;
                applyMove(dId, id, ds);
                applyMove(dId, id, partner);
                fixed = true; fixedAny = true;
              } else {
                applyMove(dId, id, ds);
                fixed = true; fixedAny = true;
              }
            } else {
              applyMove(dId, id, ds);
              if (maxFreeRun(dId) > 3) { applyMove(id, dId, ds); continue; } // donatorn får inte heller >3 fri i rad
              fixed = true; fixedAny = true;
            }
          }
        }
      }
      if (!fixedAny) break;
    }
  }

  // Pass 3i: GLOBAL kontrakts%-rättvisa över hela perioden — körs SIST (efter 3j).
  // En med HÖGRE kontrakts% får ALDRIG färre dagar TOTALT (befintliga + nya vakter)
  // än en med lägre % (per Bjørn: "Pauls 80 % fick færre vakter enn Vidar 70 %").
  // Jämförelsen gäller alltså hela schemat, inte bara denna körnings nya vakter.
  // Flytta dagar från lägre till högre % tills det gäller; helgansattes (weekendOnly)
  // dagar rörs inte här (hanteras av pass 3j). Hårda regler + par-täckning gäller.
  // Föredra dagar där mottagaren redan jobbar intill (block förlängs) och kant-dagar
  // hos donatorn (block splittas inte).
  {
    const pctOf = (emp) => {
      const p = Number(emp && emp.contractPercent);
      return p > 0 ? p : 100;
    };
    const dS = (ds, n) => {
      const [y, m, d] = ds.split('-').map(Number);
      return toDateStr(new Date(y, m - 1, d + n));
    };
    let guard = 0;
    while (guard++ < 300) {
      let moved = false;
      const sorted = [...candidates].sort((a, b) => pctOf(b) - pctOf(a));
      const totalOf = (id) => (busyDatesByEmp.get(String(id)) || new Set()).size; // befintliga + planerade
      for (const hi of sorted) {
        if (moved) break;
        for (const lo of sorted) {
          if (pctOf(lo) >= pctOf(hi)) continue;
          if (weekendOnly.has(String(lo.id))) continue; // helgansattes dagar hanteras i 3j
          const hId = String(hi.id);
          const lId = String(lo.id);
          if (totalOf(hId) >= totalOf(lId)) continue;
          const busyH = busyDatesByEmp.get(hId) || new Set();
          const busyL = busyDatesByEmp.get(lId) || new Set();
          const tryDays = [...busyL]
            .filter(ds => dayInfoByDate.has(ds))
            .filter(ds => !busyByEmpDate.has(`${hId}_${ds}`))
            .filter(ds => {
              const info = dayInfoByDate.get(ds);
              const wk = weekKeyFor(info.date);
              if ((workDaysByEmpWeek.get(`${hId}_${wk}`) || 0) >= MAX_DAYS_PER_WEEK) return false;
              if (!(info.isWeekend || info.isHoliday || isJuleferie(ds) || !weekendOnly.has(hId))) return false;
              if (!weekendOk(hId, info)) return false;
              if (!consecOk(hId, ds)) return false;
              if (pairEmps.length > 0) {
                const hIsPair = pairEmps.some(pe => String(pe.id) === hId);
                const lIsPair = pairEmps.some(pe => String(pe.id) === lId);
                if (lIsPair && !hIsPair) {
                  // paret måste fortfarande täckas om lo lämnar dagen
                  const other = pairEmps.find(pe => String(pe.id) !== lId);
                  if (!other || !runBusyByEmpDate.has(`${other.id}_${ds}`)) return false;
                }
              }
              return true;
            })
            .sort((a, b) => {
              const adjH = (ds) => (busyH.has(dS(ds, -1)) || busyH.has(dS(ds, 1)) ? 1 : 0);
              const edgeL = (ds) => (busyL.has(dS(ds, -1)) ? 0 : 1) + (busyL.has(dS(ds, 1)) ? 0 : 1);
              return adjH(b) - adjH(a) || edgeL(b) - edgeL(a);
            });
          const ds = tryDays[0];
          if (!ds) continue;
          const ai = assignments.findIndex(x => String(x.employeeId) === lId && x.date === ds);
          if (ai < 0) continue;
          const wk = weekKeyFor(dayInfoByDate.get(ds).date);
          const loEmp = candidates.find(c => String(c.id) === lId);
          assignments[ai].employeeId = hi.id;
          assignments[ai].employeeName = hi.name;
          busyL.delete(ds);
          busyByEmpDate.delete(`${lId}_${ds}`);
          runBusyByEmpDate.delete(`${lId}_${ds}`);
          if (weekendIdx.has(ds) && workedWeekendByEmp.get(lId)) workedWeekendByEmp.get(lId).delete(ds);
          noteBusy(hId, ds);
          busyByEmpDate.add(`${hId}_${ds}`);
          runBusyByEmpDate.add(`${hId}_${ds}`);
          workDaysByEmpWeek.set(`${lId}_${wk}`, (workDaysByEmpWeek.get(`${lId}_${wk}`) || 1) - 1);
          workDaysByEmpWeek.set(`${hId}_${wk}`, (workDaysByEmpWeek.get(`${hId}_${wk}`) || 0) + 1);
          plannedCount.set(lId, (plannedCount.get(lId) || 1) - 1);
          plannedCount.set(hId, (plannedCount.get(hId) || 0) + 1);
          if (weekendIdx.has(ds)) {
            holidayCountByEmp.set(lId, (holidayCountByEmp.get(lId) || 1) - 1);
            holidayCountByEmp.set(hId, (holidayCountByEmp.get(hId) || 0) + 1);
            noteWeekendWork(hId, ds);
          }
          const names = namesByDate.get(ds);
          if (names && loEmp) {
            const ni = names.indexOf(loEmp.name);
            if (ni >= 0) names[ni] = hi.name; else names.push(hi.name);
          }
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }
  }

  const perDate = dayInfos.map(info => ({
    date: info.dateStr,
    recommended: info.recommended,
    need: info.fullNeed,
    isSunday: info.isSunday,
    isWeekend: info.isWeekend,
    isHoliday: info.isHoliday,
    existing: info.existing0,
    generated: namesByDate.get(info.dateStr).length,
    names: namesByDate.get(info.dateStr)
  }));

  return { assignments, warnings, perDate };
};

export default generateAutoFill;
