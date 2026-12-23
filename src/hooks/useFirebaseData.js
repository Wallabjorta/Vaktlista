// Custom hook for managing Firebase data in React components
// Usage: const { employees, shifts, departments, loading, error, addEmployee, addShift, addDepartment, ... } = useFirebaseData();

import { toLocalYMD } from '../utils/dates';
import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getEmployees,
  getDepartments,
  addEmployee,
  updateEmployee,
  deleteEmployee,
  addShift,
  updateShift,
  deleteShift,
  addDepartment,
  updateDepartment,
  deleteDepartment,
  subscribeToEmployees,
  subscribeToShifts,
  subscribeToDepartments,
  addShiftTemplate,
  updateShiftTemplate,
  deleteShiftTemplate,
  subscribeToShiftTemplates,
  subscribeToDefaultShiftTimes,
  migrateFromLocalStorage,
  normalizeDepartments
} from '../firebase';

// Default departments for initial setup
const DEFAULT_DEPARTMENTS = [
  { id: "dept-1", name: "Vest", color: "#3B82F6" },
  { id: "dept-2", name: "Øst", color: "#10B981" },
  { id: "dept-3", name: "Skiskole", color: "#F59E0B" },
  { id: "dept-4", name: "Butikk", color: "#EF4444" },
  { id: "dept-5", name: "Skolegrupper", color: "#8B5CF6" },
  { id: "dept-6", name: "Fri", color: "#6B7280" },
  { id: "dept-7", name: "Ferie", color: "#0EA5E9" }
];

// Shifts lasning: rullerande fönster från kontraktsårets start (senaste ~24 mån bakåt)
// till 92 dagar framåt. Täcker kalender, historik och AdminStats alla periodlägen,
// utan att läsa hela shifts-samlingen vid varje klientstart.
const shiftsWindowStart = () => {
  const now = new Date();
  const startYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  return `${startYear}-10-01`;
};
const shiftsWindowEnd = () => {
  const d = new Date();
  d.setDate(d.getDate() + 92);
  return toLocalYMD(d);
};

export default function useFirebaseData({ shiftsUntil = null } = {}) {
  const [employees, setEmployees] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [shiftTemplates, setShiftTemplates] = useState([]);
  const [defaultShiftTimes, setDefaultShiftTimes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [migrated, setMigrated] = useState(false);

  // Load initial data from Firebase
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    
    try {
      // Check if we should migrate from localStorage
      const hasLocalData = localStorage.getItem('employees') || localStorage.getItem('shifts');
      
      // Always try to load from Firebase first
      let [emps, depts] = await Promise.all([
        getEmployees(),
        getDepartments()
      ]);
      
      setEmployees(emps);
      setDepartments(depts);
      
      // Migrera avdelingar med auto-genererat dokument-ID till stabilt ID
      const changed = await normalizeDepartments();
      if (changed) {
        depts = await getDepartments();
        setDepartments(depts);
      }
      // Ensure the Ferie department exists (added after initial setup)
      if (depts && depts.length > 0 && !depts.some(d => d && d.name === 'Ferie')) {
        try {
          await addDepartment({ id: "dept-7", name: "Ferie", color: "#0EA5E9" });
          depts = await getDepartments();
          setDepartments(depts);
        } catch (e) {
          console.log('Could not add Ferie department:', e.message);
        }
      }
      // If no departments in Firebase, add defaults
      if (!depts || depts.length === 0) {
        for (const dept of DEFAULT_DEPARTMENTS) {
          try {
            await addDepartment(dept);
          } catch (e) {
            console.log('Default department already exists:', e.message);
          }
        }
        // Reload departments
        const updatedDepts = await getDepartments();
        setDepartments(updatedDepts);
      }
      
      // If no Firebase data but localStorage has data, offer migration
      if ((!emps || emps.length === 0) && hasLocalData && !migrated) {
        console.log('Firebase data is empty but localStorage has data. Consider migrating.');
      }
      
    } catch (err) {
      console.error('Error loading data:', err);
      setError(err.message);
      
      // Fallback to localStorage if Firebase fails
      const localEmployees = localStorage.getItem('employees');
      const localShifts = localStorage.getItem('shifts');
      
      if (localEmployees) {
        setEmployees(JSON.parse(localEmployees));
      }
      if (localShifts) {
        setShifts(JSON.parse(localShifts));
      }
      
    } finally {
      setLoading(false);
    }
  }, [migrated]);

  // Dynamiskt lasningsfönster: minst 92 dagar framåt, men alltid så långt
  // fram som kalendern visar (32 veckor från aktuellt navigeringsdatum),
  // så vaktposter och fri langt fram i tid alltid laddas in.
  // STatiskt, brett fönster per montering: om fönstret ändrades vid varje navigering
  // skulle onSnapshot-prenumerationen läggas ner och byggas upp igen med nytt
  // query-intervall — varje nytt intervall är en cache-miss och läser hela
  // fönstret från servern igen (detta var huvudorsaken till miljonläsningarna).
  const windowEnd = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 400); // täcker hela säsongen + marginal, räcker för 32-veckorsvyn
    return d.toISOString().split('T')[0];
  }, []); // medvetet tom beroendelista — fönstret ska INTE ändras vid navigering

  // Set up realtime subscriptions
  useEffect(() => {
    // Subscribe to realtime updates
    const unsubscribeEmployees = subscribeToEmployees((emps) => {
      setEmployees(emps);
      localStorage.setItem('employees', JSON.stringify(emps));
    });
    
    const unsubscribeShifts = subscribeToShifts((shfts) => {
      setShifts(shfts);
      localStorage.setItem('shifts', JSON.stringify(shfts));
    }, { start: shiftsWindowStart(), end: windowEnd });
    
    const unsubscribeDepartments = subscribeToDepartments((depts) => {
      setDepartments(depts);
      localStorage.setItem('departments', JSON.stringify(depts));
    });

    const unsubscribeShiftTemplates = subscribeToShiftTemplates((tpls) => {
      setShiftTemplates(tpls);
    });

    const unsubscribeDefaultShiftTimes = subscribeToDefaultShiftTimes((d) => {
      setDefaultShiftTimes(d);
    });
    
    // Initial load
    loadData();
    
    // Cleanup subscriptions
    return () => {
      unsubscribeEmployees();
      unsubscribeShifts();
      unsubscribeDepartments();
      unsubscribeShiftTemplates();
    unsubscribeDefaultShiftTimes();
    };
  }, [loadData, windowEnd]);

  // Migrate data from localStorage to Firebase
  const migrateData = useCallback(async () => {
    setLoading(true);
    setError(null);
    
    try {
      const result = await migrateFromLocalStorage();
      setMigrated(true);
      await loadData();
      
      // Clear localStorage after successful migration
      localStorage.removeItem('employees');
      localStorage.removeItem('shifts');
      
      return result;
    } catch (err) {
      setError(err.message);
      console.error('Migration failed:', err);
      return { employees: 0, shifts: 0, errors: [err.message] };
    } finally {
      setLoading(false);
    }
  }, [loadData]);

  // Employee CRUD operations
  const addEmployeeFunc = useCallback(async (employee) => {
    try {
      const newEmployee = await addEmployee(employee);
      return newEmployee;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const updateEmployeeFunc = useCallback(async (id, updates) => {
    try {
      await updateEmployee(id, updates);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const deleteEmployeeFunc = useCallback(async (id) => {
    try {
      await deleteEmployee(id);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  // Shift CRUD operations
  const addShiftFunc = useCallback(async (shift) => {
    try {
      const newShift = await addShift(shift);
      return newShift;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const updateShiftFunc = useCallback(async (id, updates) => {
    try {
      await updateShift(id, updates);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const deleteShiftFunc = useCallback(async (id) => {
    try {
      await deleteShift(id);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  // Department CRUD operations
  const addDepartmentFunc = useCallback(async (department) => {
    try {
      const newDept = await addDepartment(department);
      return newDept;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const updateDepartmentFunc = useCallback(async (id, updates) => {
    try {
      await updateDepartment(id, updates);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const deleteDepartmentFunc = useCallback(async (id) => {
    try {
      await deleteDepartment(id);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  // Shift template CRUD operations
  const addShiftTemplateFunc = useCallback(async (template) => {
    try {
      const newTemplate = await addShiftTemplate(template);
      return newTemplate;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const updateShiftTemplateFunc = useCallback(async (id, updates) => {
    try {
      await updateShiftTemplate(id, updates);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  const deleteShiftTemplateFunc = useCallback(async (id) => {
    try {
      await deleteShiftTemplate(id);
      return true;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, []);

  // Save to localStorage as fallback
  const saveToLocalStorage = useCallback(() => {
    localStorage.setItem('employees', JSON.stringify(employees));
    localStorage.setItem('shifts', JSON.stringify(shifts));
    localStorage.setItem('departments', JSON.stringify(departments));
  }, [employees, shifts, departments]);

  return {
    employees,
    shifts,
    departments,
    shiftTemplates,
    defaultShiftTimes,
    loading,
    error,
    migrated,
    
    // Data loading
    loadData,
    migrateData,
    saveToLocalStorage,
    
    // Employee operations
    addEmployee: addEmployeeFunc,
    updateEmployee: updateEmployeeFunc,
    deleteEmployee: deleteEmployeeFunc,
    
    // Shift operations
    addShift: addShiftFunc,
    updateShift: updateShiftFunc,
    deleteShift: deleteShiftFunc,
    
    // Department operations
    addDepartment: addDepartmentFunc,
    updateDepartment: updateDepartmentFunc,
    deleteDepartment: deleteDepartmentFunc,

    // Shift template operations
    addShiftTemplate: addShiftTemplateFunc,
    updateShiftTemplate: updateShiftTemplateFunc,
    deleteShiftTemplate: deleteShiftTemplateFunc,
  };
}
