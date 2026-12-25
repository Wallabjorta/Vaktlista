import { useState, useEffect, useCallback } from 'react';
import ShiftCalendar from './components/ShiftCalendar';
import OverviewCalendar from './components/OverviewCalendar';
import GroupOverviewCalendar from './components/GroupOverviewCalendar';
import LoginModal from './components/LoginModal';
import PublicRescueOverview from './components/PublicRescueOverview';
import AddShiftModal from './components/AddShiftModal';
import EditShiftModal from './components/EditShiftModal';
import EditEmployeeModal from './components/EditEmployeeModal';
import EmployeeDetailsModal from './components/EmployeeDetailsModal';
import AddEmployeeModal from './components/AddEmployeeModal';
import DeleteConfirmModal from './components/DeleteConfirmModal';
import AdminStats from './components/AdminStats';
import StaffingPlanner from './components/StaffingPlanner';
import LeaveRequestModal from './components/LeaveRequestModal';
import ChangePasswordModal from './components/ChangePasswordModal';
import LeaveRequestList from './components/LeaveRequestList';
import DepartmentModal from './components/DepartmentModal';
import ShiftTemplateModal from './components/ShiftTemplateModal';

import useNorwegianHolidays from './hooks/useNorwegianHolidays';
import useWorkLawValidation, { validateShift } from './hooks/useWorkLawValidation';
import useFirebaseData from './hooks/useFirebaseData';
import {
  addLeaveRequest,
  getLeaveRequests,
  getLeaveRequestsByEmployee,
  updateLeaveRequestStatus,
  deleteLeaveRequest,
  updateSwapRequestStatus,
  deleteSwapRequest,
  approveSwapRequest,
  rejectSwapRequest,
  addSwapRequest,
  getSwapRequests,
  getSwapRequestsByEmployee,
  logAdminAction,
  getAuditLogs,
  functionsUrl,
  signIn,
  signOutUser,
  createAuthUser,
  updateAuthPassword,
  callSyncMyClaims,
  refreshIdToken,
  onAuthChange,
  sendPasswordResetEmailByAddress,
  callResetAuthPassword,
  subscribeToStaffingFeedback,
  saveStaffingFeedback,
  deleteStaffingFeedback
} from './firebase';
import AuditLogView from './components/AuditLogView';
import GroupEventModal from './components/GroupEventModal';
import AutoFillModal from './components/AutoFillModal';
import { addGroupEvent, updateGroupEvent, deleteGroupEvent } from './firebase';
import { hashPassword, verifyPassword } from './utils/passwords';

// Kun denne administratoren kan se endringsloggen
const AUDIT_LOG_VIEWER = "Bjørn Waldenstrøm";

// Standard start- og sluttid for nye vakter (endre her)
export const DEFAULT_SHIFT_TIMES = { start: "08:45", end: "16:00" };

// Skoleferier for Norge
const VACATIONS = {
  "2026-06-20": "Sommerferie", "2026-06-21": "Sommerferie", "2026-06-22": "Sommerferie",
  "2026-06-23": "Sommerferie", "2026-06-24": "Sommerferie", "2026-06-25": "Sommerferie",
  "2026-06-26": "Sommerferie", "2026-06-27": "Sommerferie", "2026-06-28": "Sommerferie",
  "2026-06-29": "Sommerferie", "2026-06-30": "Sommerferie", "2026-07-01": "Sommerferie",
  "2026-07-02": "Sommerferie", "2026-07-03": "Sommerferie", "2026-07-04": "Sommerferie",
  "2026-07-05": "Sommerferie", "2026-07-06": "Sommerferie", "2026-07-07": "Sommerferie",
  "2026-07-08": "Sommerferie", "2026-07-09": "Sommerferie", "2026-07-10": "Sommerferie",
  "2026-07-11": "Sommerferie", "2026-07-12": "Sommerferie", "2026-07-13": "Sommerferie",
  "2026-07-14": "Sommerferie", "2026-07-15": "Sommerferie", "2026-07-16": "Sommerferie",
  "2026-07-17": "Sommerferie", "2026-07-18": "Sommerferie", "2026-07-19": "Sommerferie",
  "2026-07-20": "Sommerferie", "2026-07-21": "Sommerferie", "2026-07-22": "Sommerferie",
  "2026-07-23": "Sommerferie", "2026-07-24": "Sommerferie", "2026-07-25": "Sommerferie",
  "2026-07-26": "Sommerferie", "2026-07-27": "Sommerferie", "2026-07-28": "Sommerferie",
  "2026-07-29": "Sommerferie", "2026-07-30": "Sommerferie", "2026-07-31": "Sommerferie",
  "2026-08-01": "Sommerferie", "2026-08-02": "Sommerferie", "2026-08-03": "Sommerferie",
  "2026-08-04": "Sommerferie", "2026-08-05": "Sommerferie", "2026-08-06": "Sommerferie",
  "2026-08-07": "Sommerferie", "2026-08-08": "Sommerferie", "2026-08-09": "Sommerferie",
  "2026-08-10": "Sommerferie", "2026-08-11": "Sommerferie", "2026-08-12": "Sommerferie",
  "2026-08-13": "Sommerferie", "2026-08-14": "Sommerferie", "2026-08-15": "Sommerferie",
  "2026-09-28": "H\u00f8stferie", "2026-09-29": "H\u00f8stferie", "2026-09-30": "H\u00f8stferie",
  "2026-10-01": "H\u00f8stferie", "2026-10-02": "H\u00f8stferie",
  "2026-12-20": "Juleferie", "2026-12-21": "Juleferie", "2026-12-22": "Juleferie",
  "2026-12-23": "Juleferie", "2026-12-27": "Juleferie", "2026-12-28": "Juleferie",
  "2026-12-29": "Juleferie", "2026-12-30": "Juleferie", "2026-12-31": "Juleferie",
  "2027-01-02": "Juleferie", "2027-01-03": "Juleferie", "2027-01-04": "Juleferie",
  "2027-01-05": "Juleferie",
  "2027-02-15": "Vinterferie", "2027-02-16": "Vinterferie", "2027-02-17": "Vinterferie",
  "2027-02-18": "Vinterferie", "2027-02-19": "Vinterferie", "2027-02-20": "Vinterferie",
  "2027-02-21": "Vinterferie", "2027-02-22": "Vinterferie", "2027-02-23": "Vinterferie",
  "2027-02-24": "Vinterferie", "2027-02-25": "Vinterferie", "2027-02-26": "Vinterferie",
  "2027-02-27": "Vinterferie", "2027-02-28": "Vinterferie",
  "2027-04-12": "P\u00e5skeferie", "2027-04-13": "P\u00e5skeferie", "2027-04-14": "P\u00e5skeferie",
  "2027-04-15": "P\u00e5skeferie", "2027-04-16": "P\u00e5skeferie", "2027-04-17": "P\u00e5skeferie",
  "2027-04-18": "P\u00e5skeferie", "2027-04-19": "P\u00e5skeferie", "2027-04-20": "P\u00e5skeferie",
  "2027-04-21": "P\u00e5skeferie", "2027-04-22": "P\u00e5skeferie", "2027-04-23": "P\u00e5skeferie",
  "2027-06-19": "Sommerferie", "2027-06-20": "Sommerferie", "2027-06-21": "Sommerferie",
  "2027-06-22": "Sommerferie", "2027-06-23": "Sommerferie", "2027-06-24": "Sommerferie",
  "2027-06-25": "Sommerferie", "2027-06-26": "Sommerferie", "2027-06-27": "Sommerferie",
  "2027-06-28": "Sommerferie", "2027-06-29": "Sommerferie", "2027-06-30": "Sommerferie",
  "2027-07-01": "Sommerferie", "2027-07-02": "Sommerferie", "2027-07-03": "Sommerferie",
  "2027-07-04": "Sommerferie", "2027-07-05": "Sommerferie", "2027-07-06": "Sommerferie",
  "2027-07-07": "Sommerferie", "2027-07-08": "Sommerferie", "2027-07-09": "Sommerferie",
  "2027-07-10": "Sommerferie", "2027-07-11": "Sommerferie", "2027-07-12": "Sommerferie",
  "2027-07-13": "Sommerferie", "2027-07-14": "Sommerferie", "2027-07-15": "Sommerferie",
  "2027-07-16": "Sommerferie", "2027-07-17": "Sommerferie", "2027-07-18": "Sommerferie",
  "2027-07-19": "Sommerferie", "2027-07-20": "Sommerferie", "2027-07-21": "Sommerferie",
  "2027-07-22": "Sommerferie", "2027-07-23": "Sommerferie", "2027-07-24": "Sommerferie",
  "2027-07-25": "Sommerferie", "2027-07-26": "Sommerferie", "2027-07-27": "Sommerferie",
  "2027-07-28": "Sommerferie", "2027-07-29": "Sommerferie", "2027-07-30": "Sommerferie",
  "2027-07-31": "Sommerferie", "2027-08-01": "Sommerferie", "2027-08-02": "Sommerferie",
  "2027-08-03": "Sommerferie", "2027-08-04": "Sommerferie", "2027-08-05": "Sommerferie",
  "2027-08-06": "Sommerferie", "2027-08-07": "Sommerferie", "2027-08-08": "Sommerferie",
  "2027-08-09": "Sommerferie", "2027-08-10": "Sommerferie", "2027-08-11": "Sommerferie",
  "2027-08-12": "Sommerferie", "2027-08-13": "Sommerferie", "2027-08-14": "Sommerferie",
  "2027-08-15": "Sommerferie"
};

const calendarShiftsUntil = (currentDate) => {
  const end = new Date(currentDate || new Date());
  end.setHours(0, 0, 0, 0);
  // Kalendern visar 32 veckor från aktuellt datum; lägg till en veckas marginal
  end.setDate(end.getDate() + 33 * 7);
  return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
};

function App() {
  const [currentDate, setCurrentDate] = useState(new Date());

  // Firebase data hook - now includes departments
  // Dynamiskt lasningsfönster så vakt/fri långt fram i tid syns i kalendern
  const {
    employees,
    shifts,
    departments,
    shiftTemplates,
    loading,
    error,
    addEmployee: addEmployeeFirebase,
    updateEmployee: updateEmployeeFirebase,
    deleteEmployee: deleteEmployeeFirebase,
    addShift: addShiftFirebase,
    updateShift: updateShiftFirebase,
    deleteShift: deleteShiftFirebase,
    addDepartment: addDepartmentFirebase,
    updateDepartment: updateDepartmentFirebase,
    deleteDepartment: deleteDepartmentFirebase,
    addShiftTemplate: addShiftTemplateFirebase,
    deleteShiftTemplate: deleteShiftTemplateFirebase,
    migrateData
  } = useFirebaseData({ shiftsUntil: calendarShiftsUntil(currentDate) });

  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [staffingFeedback, setStaffingFeedback] = useState([]);
  useEffect(() => {
    const unsub = subscribeToStaffingFeedback((fb) => setStaffingFeedback(fb || []));
    return () => unsub && unsub();
  }, []);

  // Daglig bemanningsvurdering: samma klikk på samme verdi igjen fjerner vurderingen
  const handleRateStaffing = useCallback(async (dateStr, location, rating) => {
    if (!currentUser?.id) return;
    const mine = (staffingFeedback || []).find(f => f.date === dateStr && f.location === location && String(f.employeeId) === String(currentUser.id));
    if (mine && Number(mine.rating) === Number(rating)) {
      await deleteStaffingFeedback(dateStr, location, currentUser.id);
    } else {
      await saveStaffingFeedback({ date: dateStr, location, employeeId: currentUser.id, employeeName: currentUser.name, rating });
    }
  }, [currentUser, staffingFeedback]);

  const [showHistory, setShowHistory] = useState(false);
  const [employeeSort, setEmployeeSort] = useState('name');
  const [showLoginModal, setShowLoginModal] = useState(false);
  // Midlertidige innloggingsdata (ved for kort passord) — vises i modal som KAN kopieres
  const [tempCreds, setTempCreds] = useState(null);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showAddShiftModal, setShowAddShiftModal] = useState(false);
  const [shiftToEdit, setShiftToEdit] = useState(null);
  const [showEditEmployeeModal, setShowEditEmployeeModal] = useState(false);
  const [showEmployeeDetailsModal, setShowEmployeeDetailsModal] = useState(false);
  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);
  const [showDepartmentModal, setShowDepartmentModal] = useState(false);
  const [showShiftTemplateModal, setShowShiftTemplateModal] = useState(false);
  const [showRescueOverview, setShowRescueOverview] = useState(false); // skjult som standard når innlogget
  const [showLeaveRequestModal, setShowLeaveRequestModal] = useState(false);
  const [showGroupEventModal, setShowGroupEventModal] = useState(false);
  const [groupEventToEdit, setGroupEventToEdit] = useState(null);
  const [showOverviewCalendar, setShowOverviewCalendar] = useState(false);
  const [showGroupOverview, setShowGroupOverview] = useState(false);
  const [autoFillDates, setAutoFillDates] = useState(null);
  const [savingAutoFill, setSavingAutoFill] = useState(false);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [swapRequests, setSwapRequests] = useState([]);

  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [employeeToDelete, setEmployeeToDelete] = useState(null);
  const [selectedDates, setSelectedDates] = useState([]);
  const [selectedEmployeeForBulk, setSelectedEmployeeForBulk] = useState(null);
  const [newShift, setNewShift] = useState({
    employeeId: "",
    departmentId: "",
    date: new Date().toISOString().split('T')[0],
    startTime: DEFAULT_SHIFT_TIMES.start,
    endTime: DEFAULT_SHIFT_TIMES.end,
    comment: ""
  });

  // Hent norske helligdager dynamisk
  const { holidays: holidaysObj } = useNorwegianHolidays([2024, 2025, 2026, 2027]);
  const holidays = Object.keys(holidaysObj);
  
  // Validering av norske arbeidslover
  const { validate } = useWorkLawValidation(shifts, holidaysObj, departments);

  // Synka custom claims (admin/superadmin) ved hver sesjonsstart — også når brukeren
  // gjenopprettes fra localStorage (onAuthStateChanged). Ellers kan en gammel ID-token
  // uten admin-claim brukes mot de hardede Firestore-reglene, og skriv på shifts feiler
  // med "Missing or insufficient permissions" selv om brukeren er admin.
  useEffect(() => {
    const unsub = onAuthChange(async (u) => {
      if (!u) return;
      try {
        await callSyncMyClaims();
        await refreshIdToken();
      } catch (e) {
        console.error('Kunne ikke synke claims ved sesjonsstart:', e);
      }
    });
    return () => unsub();
  }, []);

  // Load user from localStorage on initial render
  useEffect(() => {
    const savedUser = localStorage.getItem('currentUser');
    if (savedUser) {
      setCurrentUser(JSON.parse(savedUser));
    }
    
    // Check if we need to migrate data from localStorage to Firebase
    const hasLocalData = localStorage.getItem('employees') || localStorage.getItem('shifts');
    if (hasLocalData && employees.length === 0 && shifts.length === 0 && !loading) {
      // Auto-migrate if Firebase is empty but localStorage has data
      migrateData().then(result => {
        console.log('Migration result:', result);
      });
    }
  }, [employees.length, shifts.length, loading, migrateData]);

  // Load requests when user changes
  useEffect(() => {
    if (currentUser) loadRequests();
  }, [currentUser]);

  // Fallback: Load default employees if Firebase returns empty
  useEffect(() => {
    if (!loading && employees.length === 0) {
      const defaultEmployees = [
        { id: "4", name: "Admin Adminsson", deptIds: ["dept-1", "dept-2", "dept-3", "dept-4"], email: "admin@vaktlista.no", phone: "", isAdmin: true, password: "admin123" }
      ];
      
      // Add default employees to Firebase
      defaultEmployees.forEach(async (emp) => {
        try {
          await addEmployeeFirebase(emp);
        } catch (e) {
          console.log('Default employee already exists or error:', e.message);
        }
      });
    }
  }, [loading, employees.length, addEmployeeFirebase]);

  const handleLogin = useCallback(async (email, password) => {
    // Find user in employees list
    const user = employees.find(emp => emp.id === email || emp.email === email);
    if (!user) {
      alert('Ogiltig ansatt! Vennligst velg en ansatt fra listen.');
      return false;
    }
    
    if (!password) {
      alert('Passord er påkrevd!');
      return false;
    }

    const authEmail = (user.email || '').trim();
    if (!authEmail.includes('@')) {
      alert('Denne ansatte mangler e-postadresse. Be admin legge til e-post på ansattkortet for innlogging.');
      return false;
    }
    if (!user.passwordHash && !user.passwordSalt && !user.password) {
      alert('Ingen passord satt for denne ansatte. Be admin sette passord.');
      return false;
    }

    // Firebase Auth er kilde for passord (kreves av de hardede Firestore-reglene).
    // employees-hash brukes til førstegangsmigrering og som fallback hvis Auth-passordet
    // er ute av sync (f.eks. konto opprettet i konsollen) — da sendes reset-lenke på e-post.
    const hashMatches = async () => {
      if (user.passwordHash && user.passwordSalt) return verifyPassword(password, user.passwordSalt, user.passwordHash);
      if (user.password) return user.password === password;
      return false;
    };

    try {
      try {
        await signIn(authEmail, password);
      } catch (e) {
        const code = e && e.code;
        if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
          if (!(await hashMatches())) { alert('Feil passord!'); return false; }
          try {
            // Migrer legacy plaintext-passord til hash (best effort — synkes uansett etter innlogging)
            if (user.password && !(user.passwordHash && user.passwordSalt)) {
              try {
                const { salt, hash } = await hashPassword(password);
                await updateEmployeeFirebase(user.id, { passwordSalt: salt, passwordHash: hash, password: '' });
              } catch (err) { console.log('Hash-migrering utsettes til etter innlogging:', err.message); }
            }
            await createAuthUser(authEmail, password); // første innlogging migrerer til Auth
            await signIn(authEmail, password);
          } catch (e2) {
            if (e2 && (e2.code === 'auth/email-already-exists' || e2.code === 'auth/weak-password')) {
              if (e2.code === 'auth/weak-password') {
                // Passordet på ansattkortet er for svakt for Firebase Auth (minst 6 tegn), så kontoen
                // kunne ikke opprettes med det. Prøv midlertidig sterkt passord — vises direkte i alert
                // (ingen e-post kreves; enumeration protection gjør at reset-mail ellers er taus).
                const temp = 'Tmp-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
                try {
                  await createAuthUser(authEmail, temp);
                  setTempCreds({ email: authEmail, password: temp });
                  return false;
                } catch (e3) {
                  if (e3 && e3.code === 'auth/email-already-exists') {
                    // Konto finnes allerede med et annet passord — reset via e-post (sendes faktisk når konto eksisterer)
                    try { await sendPasswordResetEmailByAddress(authEmail); } catch (re) { console.log('reset-mail feilet:', re.code || re.message); }
                    alert('Innloggingssystemet har allerede et passord for ' + authEmail + ' (kanskje et midlertidig passord fra tidligere).\n\nBruk «Glemt passord?» for reset-länk på e-post (sjekk søppelpost), eller be en superadmin sette nytt passord under «Rediger ansatt», eller sett det selv i Firebase Console → Authentication.');
                    return false;
                  }
                  throw e3;
                }
              }
              // email-already-exists: konto finnes med annet passord enn ansattkortet
              try { await sendPasswordResetEmailByAddress(authEmail); } catch (re) { console.log('reset-mail feilet:', re.code || re.message); }
              alert('Passordet på ansattkortet er riktig, men innloggingssystemet har et annet passord for ' + authEmail + '.\n\nEn tilbakestillingslenke er sendt til e-posten (sjekk også søppelpost) — eller be en superadmin nullstille passordet ditt. Passordet på ansattkortet synkroniseres automatisk ved innlogging.');
              return false;
            }
            throw e2;
          }
        } else {
          throw e;
        }
      }
      await callSyncMyClaims();
      await refreshIdToken();
      // Synk employees-hash med det fungerende Auth-passordet slik at de aldri avviker igjen
      try {
        if (!(await hashMatches())) {
          const { salt, hash } = await hashPassword(password);
          await updateEmployeeFirebase(user.id, { passwordSalt: salt, passwordHash: hash, password: '' });
        }
      } catch (e) {
        console.log('Klarte ikke å synke passord-hash:', e.message);
      }
    } catch (e) {
      console.error('Auth-innlogging feilet:', e);
      if (e && e.code === 'auth/too-many-requests') {
        alert('For mange innloggingsforsøk — Firebase har låst kontoen midlertidig (auth/too-many-requests).\n\nVent 15–60 minutter før du prøver igjen, og ikke klikk flere ganger (hvert nytt forsøk forlenger sperren).\n\nBruk det midlertidige passordet du fikk tidligere, eller be en superadmin nullstille passordet ditt under «Rediger ansatt».');
      } else {
        alert('Kunne ikke logge inn i sikkerhetslaget: ' + (e.code || e.message || e));
      }
      return false;
    }

    setCurrentUser(user);
    localStorage.setItem('currentUser', JSON.stringify(user));
    setShowLoginModal(false);
    return true;
  }, [employees, updateEmployeeFirebase]);

  const handleSaveGroupEvent = useCallback(async (data) => {
    try {
      if (groupEventToEdit) {
        await updateGroupEvent(groupEventToEdit.id, data);
        await logAdminAction(currentUser, 'group_event_update', {
          groupEventId: groupEventToEdit.id,
          name: data.groupName,
          pickupDate: data.pickupDate,
          dropoffDate: data.dropoffDate
        });
      } else {
        await addGroupEvent(data);
        await logAdminAction(currentUser, 'group_event_add', {
          name: data.groupName,
          pickupDate: data.pickupDate,
          dropoffDate: data.dropoffDate
        });
      }
      setShowGroupEventModal(false);
      setGroupEventToEdit(null);
    } catch (error) {
      console.error('Error saving group event:', error);
      alert('Feil ved lagring av grupperevent: ' + error.message);
    }
  }, [groupEventToEdit, currentUser]);

  const handleDeleteGroupEvent = useCallback(async (id) => {
    try {
      await deleteGroupEvent(id);
      await logAdminAction(currentUser, 'group_event_delete', { groupEventId: id });
    } catch (error) {
      console.error('Error deleting group event:', error);
      alert('Feil ved sletting av grupperevent: ' + error.message);
    }
  }, [currentUser]);

  const handleChangePassword = useCallback(async (currentPassword, newPassword) => {
    const user = employees.find(emp => emp.id === currentUser.id);
    if (!user) {
      alert('Fant ikke brukeren!');
      return false;
    }
    const valid = await verifyPassword(currentPassword, user.passwordSalt, user.passwordHash);
    if (!valid) {
      alert('Feil nåværende passord!');
      return false;
    }
    try {
      const { salt, hash } = await hashPassword(newPassword);
      await updateEmployeeFirebase(user.id, { passwordSalt: salt, passwordHash: hash, password: '' });
      try { await updateAuthPassword(newPassword); } catch (e) { console.warn('Auth-passord ikke oppdatert:', e); }
      const updated = { ...currentUser, passwordSalt: salt, passwordHash: hash, password: '' };
      setCurrentUser(updated);
      localStorage.setItem('currentUser', JSON.stringify(updated));
      return true;
    } catch (e) {
      alert('Klarte ikke å lagre det nye passordet: ' + e.message);
      return false;
    }
  }, [employees, currentUser, updateEmployeeFirebase]);

  const handleLogout = useCallback(() => {
    setCurrentUser(null);
    localStorage.removeItem('currentUser');
    signOutUser().catch(() => {});
  }, []);

  const handleAddShift = useCallback(async () => {
    if (!newShift.employeeId) {
      alert('Velg en ansatt!');
      return;
    }
    if (!newShift.departmentId) {
      alert('Velg en avdeling!');
      return;
    }
    if (!newShift.date || !newShift.startTime || !newShift.endTime) {
      alert('Fyll ut alle felter!');
      return;
    }
    if (newShift.startTime >= newShift.endTime) {
      alert('Sluttid m\u00e5 v\u00e6re etter starttid!');
      return;
    }

    // Varning for norsk arbeidslov (men till\u00e5t \u00e5nd\u00e5)
    const validation = validate(newShift.employeeId, newShift.date, newShift.departmentId);
    if (!validation.isValid) {
      alert(`\u26a0\ufe0f Advarsel: ${validation.errors.join(', ')}. Vakt lagt til likevel.`);
    }

    const shiftToSave = {
      ...newShift,
      breaks: []
    };

    try {
      await addShiftFirebase(shiftToSave);
      await logAdminAction(currentUser, 'shift_add', {
        employeeId: shiftToSave.employeeId,
        date: shiftToSave.date,
        startTime: shiftToSave.startTime,
        endTime: shiftToSave.endTime,
        departmentId: shiftToSave.departmentId
      });
      setShowAddShiftModal(false);
      setNewShift({
        employeeId: "",
        departmentId: selectedDepartment || "",
        date: new Date().toISOString().split('T')[0],
        startTime: DEFAULT_SHIFT_TIMES.start,
        endTime: DEFAULT_SHIFT_TIMES.end,
        comment: ""
      });
      setSelectedDates([]);
      setSelectedEmployeeForBulk(null);
    } catch (error) {
      console.error('Error saving shift:', error);
      alert('Feil ved lagring av vakt: ' + error.message);
    }
  }, [newShift, selectedDepartment, addShiftFirebase, validate, currentUser]);

  const handleBulkAddShift = useCallback(async () => {
    if (!newShift.departmentId) {
      alert('Velg en avdeling!');
      return;
    }
    if (!newShift.startTime || !newShift.endTime) {
      alert('Fyll ut start- og sluttid!');
      return;
    }
    if (newShift.startTime >= newShift.endTime) {
      alert('Sluttid m\u00e5 v\u00e6re etter starttid!');
      return;
    }
    if (selectedDates.length === 0) {
      alert('Velg minst en dato!');
      return;
    }

    // Hoppe over celler som allerede har vakt (vald kombinasjon ansatt x dag)
    const cellsToCreate = selectedDates.filter(cell =>
      !shifts.some(shift => shift.date === cell.date && shift.employeeId === cell.employeeId)
    );
    if (cellsToCreate.length === 0) {
      alert('Alle valgte kombinasjoner har allerede vakter. Ingen vakter opprettet.');
      return;
    }

    // Opprett vakter for alle valgte kombinasjoner
    const shiftsToSave = cellsToCreate.map(cell => ({
      employeeId: cell.employeeId,
      departmentId: newShift.departmentId,
      date: cell.date,
      startTime: newShift.startTime,
      endTime: newShift.endTime,
      comment: newShift.comment || "",
      breaks: []
    }));

    try {
      // Validering for norsk arbeidslov - samle advarsler for alle dager
      const warnings = [];
      const validatedSoFar = [...shifts];
      const sortedShifts = [...shiftsToSave].sort((a, b) => a.date.localeCompare(b.date));
      for (const shift of sortedShifts) {
        const validation = validateShift(shift.employeeId, shift.date, validatedSoFar, holidaysObj, departments, shift.departmentId);
        if (!validation.isValid) {
          warnings.push(`${shift.date}: ${validation.errors.join(', ')}`);
        }
        validatedSoFar.push(shift);
      }

      for (const shift of shiftsToSave) {
        await addShiftFirebase(shift);
      }
      await logAdminAction(currentUser, 'shift_add', {
        bulk: true,
        count: shiftsToSave.length,
        employeeIds: [...new Set(shiftsToSave.map(s => s.employeeId))],
        dates: [...new Set(shiftsToSave.map(s => s.date))]
      });
      setShowAddShiftModal(false);
      setSelectedDates([]);
      setSelectedEmployeeForBulk(null);
      setNewShift(prev => ({
        ...prev,
        employeeId: "",
        date: new Date().toISOString().split('T')[0],
        startTime: DEFAULT_SHIFT_TIMES.start,
        endTime: DEFAULT_SHIFT_TIMES.end,
        comment: ""
      }));
      if (warnings.length > 0) {
        alert(`\u26a0\ufe0f ${shiftsToSave.length} vakter opprettet, men merk advarsler:\n\n${warnings.join('\n')}`);
      } else {
        alert(`✅ ${shiftsToSave.length} vakter opprettet!`);
      }
    } catch (error) {
      console.error('Error saving bulk shifts:', error);
      alert('Feil ved lagring av vakter: ' + error.message);
    }
  }, [selectedDates, newShift, shifts, holidaysObj, addShiftFirebase, validate, currentUser]);

  // Bulkvakter fra oversiktskalenderen: flera ansatte × valda datum
  const handleBulkAddShiftsFromOverview = useCallback(async (selectedCells, bulkForm) => {
    if (!bulkForm.departmentId) {
      alert('Velg en avdeling!');
      return;
    }
    if (!bulkForm.startTime || !bulkForm.endTime) {
      alert('Fyll ut start- og sluttid!');
      return;
    }
    if (bulkForm.startTime >= bulkForm.endTime) {
      alert('Sluttid må være etter starttid!');
      return;
    }
    if (selectedCells.length === 0) {
      alert('Velg minst en dato!');
      return;
    }
    // Hopp over celler der ansatte allerede har vakt
    const cellsToCreate = selectedCells.filter(cell =>
      !shifts.some(s => s.date === cell.date && s.employeeId === cell.employeeId)
    );
    if (cellsToCreate.length === 0) {
      alert('Alle valgte kombinasjoner har allerede vakter. Ingen vakter opprettet.');
      return;
    }
    const shiftsToSave = cellsToCreate.map(cell => ({
      employeeId: cell.employeeId,
      departmentId: bulkForm.departmentId,
      date: cell.date,
      startTime: bulkForm.startTime,
      endTime: bulkForm.endTime,
      comment: bulkForm.comment || '',
      breaks: []
    }));
    try {
      const warnings = [];
      const validatedSoFar = [...shifts];
      const sortedShifts = [...shiftsToSave].sort((a, b) => a.date.localeCompare(b.date));
      for (const shift of sortedShifts) {
        const validation = validateShift(shift.employeeId, shift.date, validatedSoFar, holidaysObj, departments, shift.departmentId);
        if (!validation.isValid) {
          warnings.push(`${shift.date}: ${validation.errors.join(', ')}`);
        }
        validatedSoFar.push(shift);
      }
      for (const shift of shiftsToSave) {
        await addShiftFirebase(shift);
      }
      const uniqueDates = [...new Set(shiftsToSave.map(s => s.date))];
      await logAdminAction(currentUser, 'shift_add', {
        bulk: true,
        count: shiftsToSave.length,
        employeeIds: [...new Set(shiftsToSave.map(s => s.employeeId))],
        dates: uniqueDates
      });
      if (warnings.length > 0) {
        alert(`⚠️ ${shiftsToSave.length} vakter opprettet, men merk advarsler:\n\n${warnings.join('\n')}`);
      } else {
        alert(`✅ ${shiftsToSave.length} vakter opprettet på ${uniqueDates.length} dag${uniqueDates.length !== 1 ? 'er' : ''}!`);
      }
    } catch (error) {
      console.error('Error saving bulk shifts from overview:', error);
      alert('Feil ved lagring av vakter: ' + error.message);
    }
  }, [shifts, holidaysObj, departments, addShiftFirebase, currentUser]);

  // Auto-utfylling: lagre godkjent forslag (validerar mot arbetsmarknadslagen som bulk)
  const handleAutoFillSave = useCallback(async (assignments) => {
    if (!assignments || assignments.length === 0) return;
    setSavingAutoFill(true);
    try {
      const warnings = [];
      const validatedSoFar = [...shifts];
      const validDeptIds = new Set((departments || []).filter(Boolean).map(d => d.id));
      const sorted = [...assignments]
        .filter(shift => {
          if (shift.departmentId && validDeptIds.has(shift.departmentId)) return true;
          warnings.push(`${shift.date} (${shift.employeeName || shift.employeeId}): vakt utan giltig avdeling — HOPPAT ÖVER (syns annars ikke i kalendern).`);
          return false;
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      if (sorted.length === 0) {
        alert(`⚠️ Inga vakter sparade — alla saknar giltig avdeling:\n\n${warnings.join('\n')}`);
        return;
      }
      for (const shift of sorted) {
        const validation = validateShift(shift.employeeId, shift.date, validatedSoFar, holidaysObj, departments, shift.departmentId);
        if (!validation.isValid) {
          warnings.push(`${shift.date} (${shift.employeeName || shift.employeeId}): ${validation.errors.join(', ')}`);
        }
        validatedSoFar.push(shift);
      }
      for (const shift of sorted) {
        await addShiftFirebase(shift);
      }
      await logAdminAction(currentUser, 'shift_add', {
        autoFill: true,
        count: sorted.length,
        dates: [...new Set(sorted.map(s => s.date))],
        employeeIds: [...new Set(sorted.map(s => s.employeeId))]
      });
      setAutoFillDates(null);
      if (warnings.length > 0) {
        alert(`⚠️ ${sorted.length} vakter opprettet, men merk advarsler:\n\n${warnings.join('\n')}`);
      } else {
        alert(`✅ ${sorted.length} vakter opprettet!`);
      }
    } catch (error) {
      console.error('Error saving auto-filled shifts:', error);
      alert('Feil ved lagring av vakter: ' + error.message);
    } finally {
      setSavingAutoFill(false);
    }
  }, [shifts, holidaysObj, departments, addShiftFirebase, currentUser]);

  const handleDateSelection = useCallback((newDates) => {
    // newDates is now an array of { date: string, employeeId: string } objects
    setSelectedDates(newDates);
    
    if (newDates.length === 1) {
      setSelectedEmployeeForBulk(newDates[0].employeeId);
    } else {
      setSelectedEmployeeForBulk(null);
    }
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedDates([]);
    setSelectedEmployeeForBulk(null);
  }, []);

  const loadRequests = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [leaveReqs, swapReqs] = await Promise.all([
        currentUser.isAdmin ? getLeaveRequests() : getLeaveRequestsByEmployee(currentUser.id),
        currentUser.isAdmin ? getSwapRequests() : getSwapRequestsByEmployee(currentUser.id)
      ]);
      setLeaveRequests(leaveReqs);
      setSwapRequests(swapReqs);
    } catch (error) {
      console.error("Error loading requests:", error);
    }
  }, [currentUser]);

  const handleSubmitRequest = useCallback(async (request) => {
    try {
      if (request.type === "leave") {
        await addLeaveRequest({ ...request, employeeId: currentUser.id, employeeName: currentUser.name });
      } else {
        await addSwapRequest({ ...request, employeeId: currentUser.id, employeeName: currentUser.name });
      }
      alert("Foresprsel sendt inn!");
      loadRequests();
    } catch (error) {
      alert("Feil: " + error.message);
    }
  }, [currentUser, loadRequests]);

  const handleApproveLeaveRequest = useCallback(async (requestId, adminId, requestType) => {
    try {
      if (requestType === 'swap') {
        await approveSwapRequest(requestId, adminId);
        await logAdminAction(currentUser, 'swap_status', {
          requestId,
          status: 'approved'
        });
      } else {
        const request = leaveRequests.find(req => req.id === requestId);
        await updateLeaveRequestStatus(requestId, "approved", adminId);
        await logAdminAction(currentUser, 'leave_status', {
          requestId,
          status: 'approved',
          employeeId: request?.employeeId,
          date: request?.date,
          endDate: request?.endDate
        });

        if (request && request.date) {
          const start = new Date(request.date + 'T00:00:00');
          const end = new Date((request.endDate || request.date) + 'T00:00:00');
          for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            const dateStr = d.toISOString().split('T')[0];
            const hasExistingShift = shifts.some(shift =>
              shift.date === dateStr &&
              String(shift.employeeId) === String(request.employeeId)
            );
            if (hasExistingShift) continue;
            await addShiftFirebase({
              employeeId: request.employeeId,
              departmentId: "dept-6",
              date: dateStr,
              startTime: DEFAULT_SHIFT_TIMES.start,
              endTime: DEFAULT_SHIFT_TIMES.end,
              comment: "Fridag (godkjent forespørsel)",
              breaks: []
            });
          }
        }
      }
      loadRequests();
    } catch (error) {
      alert("Feil: " + error.message);
    }
  }, [loadRequests, leaveRequests, shifts, addShiftFirebase, currentUser]);

  const handleRejectLeaveRequest = useCallback(async (requestId, adminId, requestType) => {
    try {
      if (requestType === 'swap') {
        await rejectSwapRequest(requestId, adminId);
        await logAdminAction(currentUser, 'swap_status', {
          requestId,
          status: 'rejected'
        });
      } else {
        await updateLeaveRequestStatus(requestId, "rejected", adminId);
        await logAdminAction(currentUser, 'leave_status', {
          requestId,
          status: 'rejected'
        });
      }
      loadRequests();
    } catch (error) {
      alert("Feil: " + error.message);
    }
  }, [loadRequests]);

  const handleDeleteLeaveRequest = useCallback(async (requestId, requestType = 'leave') => {
    try {
      if (requestType === 'swap') {
        await deleteSwapRequest(requestId);
      } else {
        await deleteLeaveRequest(requestId);
      }
      loadRequests();
    } catch (error) {
      alert("Feil: " + error.message);
    }
  }, [loadRequests]);

  // Handle single shift from calendar cell
  const handleSingleShiftFromCalendar = useCallback((employeeId, date, deptId) => {
    if (!currentUser?.isAdmin) return;
    const validation = validate(employeeId, date);
    if (!validation.isValid) {
      alert(`\u26a0\ufe0f Advarsel: ${validation.errors.join(', ')}. Du kan likevel legge til vakten.`);
    }
    // Nullstill eventuelle valgte dager
    setSelectedDates([]);
    setSelectedEmployeeForBulk(null);
    setNewShift({
      employeeId: employeeId,
      departmentId: deptId || selectedDepartment || "",
      date: date,
      startTime: DEFAULT_SHIFT_TIMES.start,
      endTime: DEFAULT_SHIFT_TIMES.end
    });
    setShowAddShiftModal(true);
  }, [currentUser?.isAdmin, selectedDepartment, validate]);

  const handleDeleteShift = useCallback(async (shiftId) => {
    const shift = shifts.find(s => s.id === shiftId);
    try {
      await deleteShiftFirebase(shiftId);
      await logAdminAction(currentUser, 'shift_delete', {
        employeeId: shift?.employeeId,
        date: shift?.date,
        startTime: shift?.startTime,
        endTime: shift?.endTime
      });
    } catch (error) {
      console.error('Error deleting shift:', error);
      alert('Feil ved sletting av vakt: ' + error.message);
    }
  }, [deleteShiftFirebase, shifts, currentUser]);

  const handleSaveShiftEdit = useCallback(async (shiftId, updates) => {
    try {
      await updateShiftFirebase(shiftId, {
        date: updates.date,
        startTime: updates.startTime,
        endTime: updates.endTime,
        comment: updates.comment || "",
        departmentId: updates.departmentId
      });
      await logAdminAction(currentUser, 'shift_update', {
        shiftId,
        date: updates.date,
        startTime: updates.startTime,
        endTime: updates.endTime,
        comment: updates.comment || "",
        departmentId: updates.departmentId
      });
      setShiftToEdit(null);
    } catch (error) {
      console.error('Error updating shift:', error);
      alert('Feil ved lagring av vakt: ' + error.message);
    }
  }, [updateShiftFirebase, currentUser]);

  const handleSaveEmployee = useCallback(async (updatedEmployee) => {
    try {
      const toSave = { ...updatedEmployee };
      toSave.contractHours = updatedEmployee.contractHours !== '' && updatedEmployee.contractHours != null
        ? Number(updatedEmployee.contractHours) || 0
        : null;
      toSave.contractPercent = updatedEmployee.contractPercent !== '' && updatedEmployee.contractPercent != null
        ? Number(updatedEmployee.contractPercent) || 0
        : null;
      await updateEmployeeFirebase(updatedEmployee.id, toSave);
      if (currentUser && String(currentUser.id) === String(updatedEmployee.id)) {
        setCurrentUser(toSave);
        localStorage.setItem('currentUser', JSON.stringify(toSave));
      }
      await logAdminAction(currentUser, 'employee_update', {
        employeeId: updatedEmployee.id,
        name: updatedEmployee.name
      });
      setShowEditEmployeeModal(false);
      alert('Ansatt oppdatert!');
    } catch (error) {
      console.error('Error updating employee:', error);
      alert('Feil ved oppdatering av ansatt: ' + error.message);
    }
  }, [updateEmployeeFirebase, currentUser]);

  const handleAddEmployee = useCallback(async (newEmployee) => {
    try {
      const toSave = { ...newEmployee };
      toSave.contractHours = newEmployee.contractHours !== '' && newEmployee.contractHours != null
        ? Number(newEmployee.contractHours) || 0
        : null;
      toSave.contractPercent = newEmployee.contractPercent !== '' && newEmployee.contractPercent != null
        ? Number(newEmployee.contractPercent) || 0
        : null;
      await addEmployeeFirebase(toSave);
      await logAdminAction(currentUser, 'employee_add', {
        employeeId: newEmployee.id,
        name: newEmployee.name
      });
      setShowAddEmployeeModal(false);
      alert('Ny ansatt lagt til!');
    } catch (error) {
      console.error('Error adding employee:', error);
      alert('Feil ved oppretting av ansatt: ' + error.message);
    }
  }, [addEmployeeFirebase, currentUser]);

  const handleDeleteEmployee = useCallback(async () => {
    if (!employeeToDelete) return;

    const hasShifts = shifts.some(shift => shift.employeeId === employeeToDelete.id);
    if (hasShifts) {
      alert('Kan ikke slette ansatt som har vakter! Slett vaktene f\u00f8rst.');
      setShowDeleteConfirmModal(false);
      setEmployeeToDelete(null);
      return;
    }

    if (currentUser?.id === employeeToDelete.id) {
      alert('Kan ikke slette den innloggede brukeren! Logg ut f\u00f8rst.');
      setShowDeleteConfirmModal(false);
      setEmployeeToDelete(null);
      return;
    }

    try {
      await deleteEmployeeFirebase(employeeToDelete.id);
      await logAdminAction(currentUser, 'employee_delete', {
        employeeId: employeeToDelete.id,
        name: employeeToDelete.name
      });
      setShowDeleteConfirmModal(false);
      setEmployeeToDelete(null);
      alert('Ansatt slettet!');
    } catch (error) {
      console.error('Error deleting employee:', error);
      alert('Feil ved sletting av ansatt: ' + error.message);
    }
  }, [employeeToDelete, shifts, currentUser, deleteEmployeeFirebase]);

  const handleShowEmployeeDetails = useCallback((employee) => {
    setSelectedEmployee(employee);
    setShowEmployeeDetailsModal(true);
  }, []);

  const handleRequestDeleteEmployee = useCallback((employee) => {
    setEmployeeToDelete(employee);
    setShowDeleteConfirmModal(true);
  }, []);

  // Department handlers
  const handleSaveDepartment = useCallback(async (department) => {
    try {
      if (department.id) {
        // Update existing department
        await updateDepartmentFirebase(department.id, department);
        await logAdminAction(currentUser, 'department_update', {
          departmentId: department.id,
          name: department.name
        });
        alert('Avdeling oppdatert!');
      } else {
        // Add new department
        await addDepartmentFirebase(department);
        await logAdminAction(currentUser, 'department_add', {
          name: department.name
        });
        alert('Ny avdeling lagt til!');
      }
      setShowDepartmentModal(false);
    } catch (error) {
      console.error('Error saving department:', error);
      alert('Feil ved lagring av avdeling: ' + error.message);
    }
  }, [addDepartmentFirebase, updateDepartmentFirebase, currentUser]);

  const handleDeleteDepartment = useCallback(async (departmentId) => {
    try {
      await deleteDepartmentFirebase(departmentId);
      await logAdminAction(currentUser, 'department_delete', {
        departmentId
      });
      alert('Avdeling slettet!');
    } catch (error) {
      console.error('Error deleting department:', error);
      alert('Feil ved sletting av avdeling: ' + error.message);
    }
  }, [deleteDepartmentFirebase]);

  const handleAddShiftTemplate = useCallback(async (template) => {
    try {
      await addShiftTemplateFirebase(template);
      await logAdminAction(currentUser, 'shift_template_add', {
        name: template.name || '',
        startTime: template.startTime,
        endTime: template.endTime
      });
    } catch (error) {
      console.error('Error adding shift template:', error);
      alert('Feil ved lagring av vaktmal: ' + error.message);
    }
  }, [addShiftTemplateFirebase, currentUser]);

  const handleDeleteShiftTemplate = useCallback(async (id) => {
    try {
      await deleteShiftTemplateFirebase(id);
      await logAdminAction(currentUser, 'shift_template_delete', { templateId: id });
    } catch (error) {
      console.error('Error deleting shift template:', error);
      alert('Feil ved sletting av vaktmal: ' + error.message);
    }
  }, [deleteShiftTemplateFirebase, currentUser]);

  return (
    <div className="p-4 bg-gray-50 min-h-screen">
      <div className="mb-4 flex justify-between items-center">
        <div></div>
        <div className="flex gap-2 items-center">
          {currentUser ? (
            <>
              <span className="text-sm">
                Innlogget som: <strong>{currentUser.name}</strong>
                {currentUser.isAdmin && <span className="ml-1 text-xs bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded">Admin</span>}
              </span>
              <button onClick={() => setShowChangePasswordModal(true)} className="px-3 py-1 bg-gray-100 text-gray-700 rounded border border-gray-300 hover:bg-gray-200">
                Endre passord
              </button>
              <button onClick={handleLogout} className="px-3 py-1 bg-red-100 text-red-700 rounded border border-red-200 hover:bg-red-200">
                Logg ut
              </button>
            </>
          ) : (
            <button onClick={() => setShowLoginModal(true)} className="px-3 py-1 bg-blue-600 text-white rounded border border-blue-600 hover:bg-blue-700">
              Logg inn
            </button>
          )}
        </div>
      </div>

      <header className="mb-6 p-4 bg-white border rounded-lg shadow-sm">
        <div className="flex justify-between items-center flex-wrap gap-2">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              {selectedDepartment ? `Vaktlista - ${departments.find(d => d.id === selectedDepartment)?.name}` : 'Vaktlista - Alle avdelinger'}
            </h1>
            <p className="text-gray-600">Visning: 30 uker</p>
          </div>
        </div>
      </header>

      {currentUser && (
        <div className="relative z-20 flex justify-end mb-1 bg-gray-50">
          <button
            onClick={() => setShowRescueOverview(v => !v)}
            className="px-2.5 py-1 text-xs font-medium bg-red-50 text-red-700 border border-red-300 rounded-full shadow-sm hover:bg-red-100"
            title="Vis/skjul oversikt over redningsmenn på jobb"
          >
            🚑 {showRescueOverview ? 'Skjul redningsmenn ▲' : 'Vis redningsmenn ▼'}
          </button>
        </div>
      )}
      {(!currentUser || showRescueOverview) && (
        <PublicRescueOverview employees={employees} shifts={shifts} departments={departments} />
      )}

      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <button
          onClick={() => setSelectedDepartment(null)}
          className="px-4 py-2 rounded border"
          style={!selectedDepartment ? { backgroundColor: '#3B82F6', color: 'white', borderColor: '#3B82F6' } : { backgroundColor: '#f3f4f6' }}
        >
          Oversikt (Alle)
        </button>
        {departments
          .slice()
          .sort((a, b) => (a.order || 999) - (b.order || 999) || a.name.localeCompare(b.name, 'no-NO'))
          .map(dept => (
          <button
            key={dept.id}
            onClick={() => setSelectedDepartment(dept.id)}
            className="px-4 py-2 rounded border"
            style={selectedDepartment === dept.id ? { backgroundColor: dept.color, color: 'white', borderColor: dept.color } : { backgroundColor: dept.color, color: 'white', borderColor: dept.color, opacity: 0.7 }}
          >
            {dept.name}
          </button>
        ))}
        <button
          onClick={() => setShowHistory(!showHistory)}
          className="px-4 py-2 rounded border bg-gray-100 hover:bg-gray-200"
        >
          {showHistory ? 'Skjul historikk' : 'Vis historikk'}
        </button>
      </div>

      <div className="mb-6 p-4 bg-white border rounded-lg shadow-sm">
        <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
          <h2 className="text-lg font-semibold">
            {selectedDepartment ? `Ansatte (${departments.find(d => d.id === selectedDepartment)?.name})` : 'Ansatte (Alle)'}
          </h2>
          <div className="flex gap-2">
            <button onClick={() => setEmployeeSort('name')} className={`px-2 py-1 text-xs rounded border ${employeeSort === 'name' ? 'bg-blue-600 text-white' : 'bg-gray-100 hover:bg-gray-200'}`}>A-Å</button>
            <button onClick={() => setEmployeeSort('department')} className={`px-2 py-1 text-xs rounded border ${employeeSort === 'department' ? 'bg-blue-600 text-white' : 'bg-gray-100 hover:bg-gray-200'}`}>Avdeling</button>
          </div>
          {currentUser?.isAdmin && (
            <div className="flex gap-2">
              {selectedDates.length > 0 ? (
                <button
                  onClick={handleClearSelection}
                  className="px-3 py-1 bg-orange-600 text-white rounded border border-orange-600 hover:bg-orange-700"
                >
                  Avbryt valgte dager ({selectedDates.length})
                </button>
              ) : null}
              {currentUser?.isAdmin && (
                <button
                  onClick={() => {
                    if (selectedDates.length > 0) {
                      setNewShift(prev => ({
                        ...prev,
                        employeeId: selectedEmployeeForBulk,
                        departmentId: selectedDepartment || "",
                        date: selectedDates[0]
                      }));
                    } else {
                      setNewShift({
                        employeeId: "",
                        departmentId: selectedDepartment || "",
                        date: new Date().toISOString().split('T')[0],
                        startTime: DEFAULT_SHIFT_TIMES.start,
                        endTime: DEFAULT_SHIFT_TIMES.end
                      });
                    }
                    setShowAddShiftModal(true);
                  }}
                  className="px-3 py-1 bg-green-600 text-white rounded border border-green-600 hover:bg-green-700"
                  disabled={false}
                >
                  {selectedDates.length > 0 ? `+ Legg til vakt (${selectedDates.length} valgte)` : '+ Legg til vakt'}
                </button>
              )}
              {currentUser?.isAdmin && (
                <>
                  <button
                    onClick={() => setShowAddEmployeeModal(true)}
                    className="px-3 py-1 bg-blue-600 text-white rounded border border-blue-600 hover:bg-blue-700"
                  >
                    + Ny ansatt
                  </button>
                  <button
                    onClick={() => {
                      const apiUrl = functionsUrl;
                      window.open(`${apiUrl}/ical`, '_blank');
                    }}
                    className="px-3 py-1 bg-purple-600 text-white rounded border border-purple-600 hover:bg-purple-700"
                  >
                    📅 Eksporter til iCal
                  </button>
                  <button
                    onClick={() => setShowDepartmentModal(true)}
                    className="px-3 py-1 bg-orange-600 text-white rounded border border-orange-600 hover:bg-orange-700"
                  >
                    ⚙️ Avdelinger
                  </button>
                  <button
                    onClick={() => setShowShiftTemplateModal(true)}
                    className="px-3 py-1 bg-indigo-600 text-white rounded border border-indigo-600 hover:bg-indigo-700"
                  >
                    🕐 Vaktmaler
                  </button>
                </>
              )}
            </div>
          )}
            {currentUser && (
              <button
                onClick={() => setShowLeaveRequestModal(true)}
                className="px-3 py-1 bg-teal-600 text-white rounded border border-teal-600 hover:bg-teal-700"
              >
                Forespørsler
              </button>
            )}
        </div>
        {currentUser && (
          <>
            <ShiftCalendar
              employees={employees.filter(employee => !selectedDepartment || employee.deptIds?.includes(selectedDepartment))}
              shifts={shifts}
              selectedDepartment={selectedDepartment}
              currentDate={currentDate}
              departments={departments}
              holidays={holidays}
              vacations={VACATIONS}
              currentUser={currentUser}
              showHistory={showHistory}
              selectedDates={selectedDates}
              selectedEmployeeForBulk={selectedEmployeeForBulk}
              onDateSelection={handleDateSelection}
              onClearSelection={handleClearSelection}
              onAddShift={handleSingleShiftFromCalendar}
              onDeleteShift={handleDeleteShift}
              onEditShift={(shift, employeeName) => setShiftToEdit({ shift, employeeName })}
              onNavigateWeek={(action) => {
                const newDate = new Date(currentDate);
                if (action === 'today') {
                  setCurrentDate(new Date());
                } else {
                  newDate.setDate(newDate.getDate() + action);
                  setCurrentDate(newDate);
                }
              }}
              onAddGroupEvent={() => setShowGroupEventModal(true)}
              onEditGroupEvent={(ev) => { setGroupEventToEdit(ev); setShowGroupEventModal(true); }}
              onDeleteGroupEvent={handleDeleteGroupEvent}
              onShowGroupOverview={() => setShowGroupOverview(true)}
            />
            <div className="flex items-center gap-2 my-2 flex-wrap">
              <button
                onClick={() => setShowOverviewCalendar(true)}
                className="px-3 py-1 bg-purple-600 text-white rounded border border-purple-600 hover:bg-purple-700 text-sm"
              >
                3-måneders oversikt
              </button>
              <span className="text-sm text-gray-600">Sorter:</span>
              <select
                value={employeeSort}
                onChange={(e) => setEmployeeSort(e.target.value)}
                className="p-1 text-sm rounded border bg-white"
              >
                <option value="name">A-Å (navn)</option>
                <option value="department">Avdeling</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1 md:gap-2">
          {employees
            .slice()
            .sort((a, b) => {
              if (employeeSort === 'department') {
                const aDept = (a.deptIds || []).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(', ') || '';
                const bDept = (b.deptIds || []).map(id => departments.find(d => d.id === id)?.name).filter(Boolean).join(', ') || '';
                if (aDept !== bDept) return aDept.localeCompare(bDept, 'no-NO');
                return (a.name || '').localeCompare(b.name || '', 'no-NO');
              }
              return (a.name || '').localeCompare(b.name || '', 'no-NO');
            })
            .map(emp => (
            <div
              key={emp.id}
              className="flex items-center gap-2 bg-gray-50 px-2 md:px-3 py-1 rounded-full border cursor-pointer hover:bg-gray-100 group"
              onClick={() => handleShowEmployeeDetails(emp)}
              title="Klikk for \u00e5 se detaljer"
            >
              <span>{emp.name}</span>
              {emp.isAdmin && <span className="text-xs bg-yellow-100 text-yellow-800 px-1 md:px-1.5 py-0.5 rounded">Admin</span>}
              {emp.deptIds?.map(deptId => (
                <span key={deptId} className="w-2 h-2 rounded-full ml-1" style={{ backgroundColor: departments.find(d => d.id === deptId)?.color }} title={departments.find(d => d.id === deptId)?.name}></span>
              ))}
              {currentUser?.isAdmin && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedEmployee(emp);
                      setShowEditEmployeeModal(true);
                    }}
                    className="text-blue-500 hover:text-blue-700 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Rediger ansatt"
                  >
                    💏
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRequestDeleteEmployee(emp);
                    }}
                    className="text-red-500 hover:text-red-700 text-xs opacity-0 group-hover:opacity-100 transition-opacity ml-1"
                    title="Slett ansatt"
                  >
                    ❌
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        </>
      )}
      </div>

      {currentUser && (
        <LeaveRequestList
          requests={[...leaveRequests, ...swapRequests]}
          onApprove={handleApproveLeaveRequest}
          onReject={handleRejectLeaveRequest}
          onDelete={handleDeleteLeaveRequest}
          currentUser={currentUser}
        />
      )}

      {currentUser?.isAdmin && (
        <div className="mt-6">
          <AdminStats
            employees={employees}
            shifts={shifts}
            holidays={holidays}
            departments={departments}
          />
        </div>
      )}
      {currentUser?.isSuperadmin && (
        <StaffingPlanner employees={employees} shifts={shifts} departments={departments} currentUser={currentUser} />
      )}


      {showChangePasswordModal && (
        <ChangePasswordModal
          currentUser={currentUser}
          onSubmit={handleChangePassword}
          onClose={() => setShowChangePasswordModal(false)}
        />
      )}
            {tempCreds && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[80]">
          <div className="bg-white p-6 rounded-lg shadow-lg max-w-md w-full border">
            <h3 className="text-lg font-semibold mb-2">Midlertidig innlogging</h3>
            <p className="text-sm text-gray-700 mb-3">
              Passordet på ansattkortet er for kort for innloggingssystemet (minst 6 tegn), så vi opprettet kontoen med et midlertidig passord.
              Logg inn med det nå, og bytt deretter passord via «Endre passord».
            </p>
            <label className="block text-sm font-medium mb-1">E-post</label>
            <input readOnly value={tempCreds.email} onFocus={(e) => e.target.select()}
              className="w-full p-2 border rounded mb-3 bg-gray-50 text-sm" />
            <label className="block text-sm font-medium mb-1">Midlertidig passord (trykk for å velge, eller Kopier)</label>
            <div className="flex gap-2 mb-4">
              <input readOnly value={tempCreds.password} onFocus={(e) => e.target.select()}
                className="flex-1 p-2 border rounded bg-yellow-50 font-mono text-sm" />
              <button
                type="button"
                onClick={() => { try { navigator.clipboard?.writeText(tempCreds.password); } catch (e) {} }}
                className="px-3 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 whitespace-nowrap"
              >
                Kopier
              </button>
            </div>
            <button onClick={() => setTempCreds(null)} className="w-full px-4 py-2 bg-gray-200 rounded hover:bg-gray-300">
              Lukk
            </button>
          </div>
        </div>
      )}

{showLoginModal && (
        <LoginModal
          employees={employees}
          onLogin={handleLogin}
          onClose={() => setShowLoginModal(false)}
        />
      )}

      {showAddShiftModal && (
        <AddShiftModal
          employees={employees}
          departments={departments}
          shiftTemplates={shiftTemplates}
          newShift={newShift}
          onChange={(field, value) => setNewShift(prev => ({ ...prev, [field]: value }))}
          onSave={selectedDates.length > 0 ? handleBulkAddShift : handleAddShift}
          onClose={() => {
            setShowAddShiftModal(false);
            setSelectedDates([]);
            setSelectedEmployeeForBulk(null);
          }}
          isBulkMode={selectedDates.length > 0}
          bulkCount={selectedDates.length}
          bulkCells={selectedDates}
          selectedEmployeeForBulk={selectedEmployeeForBulk}
        />
      )}

      {showEmployeeDetailsModal && selectedEmployee && (
        <EmployeeDetailsModal
          employee={selectedEmployee}
          departments={departments}
          currentUser={currentUser}
          onClose={() => setShowEmployeeDetailsModal(false)}
          onEdit={(emp) => {
            setSelectedEmployee(emp);
            setShowEmployeeDetailsModal(false);
            setShowEditEmployeeModal(true);
          }}
        />
      )}

      {showEditEmployeeModal && selectedEmployee && (
        <EditEmployeeModal
          employee={selectedEmployee}
          departments={departments}
          employees={employees}
          currentUser={currentUser}
          onSave={handleSaveEmployee}
          onClose={() => setShowEditEmployeeModal(false)}
          onResetAuthPassword={async (email, pw) => { await callResetAuthPassword(email, pw); }}
        />
      )}

      {showAddEmployeeModal && (
        <AddEmployeeModal
          departments={departments}
          onSave={handleAddEmployee}
          onClose={() => setShowAddEmployeeModal(false)}
        />
      )}

      
      {showOverviewCalendar && (
        <OverviewCalendar
          employees={employees}
          shifts={shifts}
          departments={departments}
          shiftTemplates={shiftTemplates}
          holidays={Object.keys(holidaysObj || {})}
          vacations={VACATIONS}
          selectedDepartment={selectedDepartment}
          currentDate={currentDate}
          onBulkAddShifts={handleBulkAddShiftsFromOverview}
          onDeleteShift={handleDeleteShift}
          onClose={() => setShowOverviewCalendar(false)}
          currentUser={currentUser}
          onAddGroupEvent={() => setShowGroupEventModal(true)}
          onEditGroupEvent={(ev) => { setGroupEventToEdit(ev); setShowGroupEventModal(true); }}
          onDeleteGroupEvent={handleDeleteGroupEvent}
          onShowGroupOverview={() => setShowGroupOverview(true)}
          onAutoFill={(dates) => setAutoFillDates(dates)}
          staffingFeedback={staffingFeedback}
          onRateStaffing={handleRateStaffing}
        />
      )}

      {autoFillDates && currentUser?.isSuperadmin && (
        <AutoFillModal
          dates={autoFillDates}
          employees={employees}
          allEmployees={employees}
          shifts={shifts}
          departments={departments}
          holidays={Object.keys(holidaysObj || {})}
          currentUser={currentUser}
          saving={savingAutoFill}
          onSave={handleAutoFillSave}
          onClose={() => setAutoFillDates(null)}
        />
      )}

      {showGroupOverview && (
        <GroupOverviewCalendar
          currentDate={currentDate}
          currentUser={currentUser}
          onClose={() => setShowGroupOverview(false)}
          onAddEvent={() => setShowGroupEventModal(true)}
          onEditEvent={(ev) => { setGroupEventToEdit(ev); setShowGroupEventModal(true); }}
        />
      )}

      {showDeleteConfirmModal && employeeToDelete && (
        <DeleteConfirmModal
          itemType="ansatt"
          itemName={employeeToDelete.name}
          onConfirm={handleDeleteEmployee}
          onClose={() => {
            setShowDeleteConfirmModal(false);
            setEmployeeToDelete(null);
          }}
        />
      )}

      {showLeaveRequestModal && (
        <LeaveRequestModal
          employee={currentUser}
          onClose={() => setShowLeaveRequestModal(false)}
          onSubmit={handleSubmitRequest}
        />
      )}

      {shiftToEdit && (
        <EditShiftModal
          shift={shiftToEdit.shift}
          employeeName={shiftToEdit.employeeName}
          departments={departments}
          shiftTemplates={shiftTemplates}
          onSave={handleSaveShiftEdit}
          onClose={() => setShiftToEdit(null)}
        />
      )}

      {currentUser?.isAdmin && currentUser.name === AUDIT_LOG_VIEWER && (
        <AuditLogView employees={employees} />
      )}

      {showGroupEventModal && (
        <GroupEventModal
          event={groupEventToEdit}
          onSave={handleSaveGroupEvent}
          onClose={() => { setShowGroupEventModal(false); setGroupEventToEdit(null); }}
        />
      )}
      {showDepartmentModal && (
        <DepartmentModal
          departments={departments}
          onSave={handleSaveDepartment}
          onDelete={handleDeleteDepartment}
          onClose={() => setShowDepartmentModal(false)}
        />
      )}

      {showShiftTemplateModal && (
        <ShiftTemplateModal
          templates={shiftTemplates}
          onAdd={handleAddShiftTemplate}
          onDelete={handleDeleteShiftTemplate}
          onClose={() => setShowShiftTemplateModal(false)}
        />
      )}


    </div>
  );
}

export default App;
