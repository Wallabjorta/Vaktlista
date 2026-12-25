import React, { useState, useEffect } from 'react';
import { hashPassword } from '../utils/passwords';
import { EMPLOYEE_SKILLS } from '../utils/skills';
import { EMPLOYEE_CATEGORIES } from './ShiftCalendar';

function EditEmployeeModal({ employee, departments, employees = [], currentUser, onSave, onClose, onResetAuthPassword }) {
  const [authPw, setAuthPw] = useState('');
  const [editedEmployee, setEditedEmployee] = useState({
    id: employee?.id || '',
    name: employee?.name || '',
    deptIds: employee?.deptIds || [],
    category: employee?.category || 'Skiutleie',
    email: employee?.email || '',
    phone: employee?.phone || '',
    isAdmin: employee?.isAdmin || false,
    password: employee?.password || '',
    contractHours: employee?.contractHours != null ? String(employee.contractHours) : '',
    contractPercent: employee?.contractPercent != null ? String(employee.contractPercent) : '',
    contractStart: employee?.contractStart || '',
    contractEnd: employee?.contractEnd || '',
    skills: employee?.skills || []
  });

  // Update state when employee changes
  useEffect(() => {
    if (employee) {
      setEditedEmployee({
        id: employee.id,
        name: employee.name,
        deptIds: employee.deptIds || [],
        category: employee.category || 'Skiutleie',
        email: employee.email || '',
        phone: employee.phone || '',
        isAdmin: employee.isAdmin || false,
        password: employee.password || '',
        contractHours: employee.contractHours != null ? String(employee.contractHours) : '',
        contractPercent: employee.contractPercent != null ? String(employee.contractPercent) : '',
        contractStart: employee.contractStart || '',
        contractEnd: employee.contractEnd || '',
        skills: employee.skills || []
      });
    }
  }, [employee]);

  const handleResetAuth = async () => {
    const mail = (editedEmployee.email || '').trim();
    if (!mail.includes('@')) { alert('Ansatt mangler e-postadresse.'); return; }
    if (!authPw || authPw.length < 6) { alert('Nytt passord må være minst 6 tegn!'); return; }
    try {
      await onResetAuthPassword?.(mail, authPw);
      alert('Innloggingspassord (Firebase Auth) nullstilt for ' + mail + '!');
      setAuthPw('');
    } catch (e) {
      alert('Kunne ikke nullstille passord: ' + (e.code || e.message || e));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    let employeeToSave = editedEmployee;
    if (editedEmployee.password && editedEmployee.password.length > 0) {
      if (editedEmployee.password.length < 4) {
        alert('Passord må være minst 4 tegn!');
        return;
      }
      const { salt, hash } = await hashPassword(editedEmployee.password);
      employeeToSave = {
        ...editedEmployee,
        passwordSalt: salt,
        passwordHash: hash,
        password: ''
      };
    }
    onSave(employeeToSave);
  };

  const handleSkillToggle = (skill) => {
    setEditedEmployee(prev => {
      const list = prev.skills || [];
      return { ...prev, skills: list.includes(skill) ? list.filter(s => s !== skill) : [...list, skill] };
    });
  };

  const handleDeptToggle = (deptId) => {
    setEditedEmployee(prev => {
      const newDeptIds = [...prev.deptIds];
      const index = newDeptIds.indexOf(deptId);
      if (index > -1) {
        newDeptIds.splice(index, 1);
      } else {
        newDeptIds.push(deptId);
      }
      return { ...prev, deptIds: newDeptIds };
    });
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white p-3 rounded-lg shadow-lg w-full border" style={{ maxWidth: '85vw', maxHeight: '70vh', overflowY: 'auto' }}>
        <div className="flex justify-between items-center mb-4 border-b pb-2">
          <h2 className="text-xl font-semibold">Rediger ansatt</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-4">
            {/* Navn */}
            <div>
              <label className="block text-sm font-medium mb-1">Navn *</label>
              <input
                type="text"
                value={editedEmployee.name}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, name: e.target.value }))}
                className="w-full p-2 border rounded"
                required
              />
            </div>

            {/* E-post */}
            <div>
              <label className="block text-sm font-medium mb-1">E-post</label>
              <input
                type="email"
                value={editedEmployee.email}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, email: e.target.value }))}
                className="w-full p-2 border rounded"
                placeholder="E-postadresse"
              />
            </div>

            {/* Telefon */}
            <div>
              <label className="block text-sm font-medium mb-1">Telefon</label>
              <input
                type="tel"
                value={editedEmployee.phone}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, phone: e.target.value }))}
                className="w-full p-2 border rounded"
                placeholder="Telefonnummer"
              />
            </div>

            {/* Kategori */}
            <div>
              <label className="block text-sm font-medium mb-1">Kategori *</label>
              <select
                value={editedEmployee.category}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, category: e.target.value }))}
                className="w-full p-2 border rounded"
              >
                {EMPLOYEE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            {/* Avdelinger */}
            <div>
              <label className="block text-sm font-medium mb-1">Avdelinger *</label>
              <div className="flex flex-wrap gap-2 max-h-20 overflow-y-auto">
                {departments.map(dept => (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => handleDeptToggle(dept.id)}
                    className={`px-3 py-1 rounded text-sm transition-colors whitespace-nowrap ${
                      editedEmployee.deptIds?.includes(dept.id)
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-200 hover:bg-gray-300'
                    }`}
                    style={editedEmployee.deptIds?.includes(dept.id) ? { backgroundColor: dept.color } : {}}
                  >
                    {dept.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Kunnskaper / kompetanse */}
            <div>
              <label className="block text-sm font-medium mb-1">Kunnskaper / kompetanse</label>
              <div className="flex flex-wrap gap-2">
                {EMPLOYEE_SKILLS.map(sk => (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => handleSkillToggle(sk)}
                    className={`px-3 py-1 rounded text-sm border whitespace-nowrap ${(editedEmployee.skills || []).includes(sk) ? 'bg-blue-600 text-white border-blue-600' : 'bg-gray-200 hover:bg-gray-300'}`}
                  >
                    {sk}
                  </button>
                ))}
              </div>
            </div>

            {/* Kontrakt */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Kontraktsprosent</label>
                <input
                  type="number"
                  min="0"
                  max="200"
                  step="5"
                  value={editedEmployee.contractPercent}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, contractPercent: e.target.value }))}
                  className="w-full p-2 border rounded"
                  placeholder="F.eks. 80"
                />
                <p className="text-xs text-gray-500 mt-1">100 % = 1762,5 t/år (Kvitfjell)</p>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Kontraktstimer</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editedEmployee.contractHours}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, contractHours: e.target.value }))}
                  className="w-full p-2 border rounded"
                  placeholder="Timer per sesong"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Kontraktstart</label>
                <input
                  type="date"
                  value={editedEmployee.contractStart}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, contractStart: e.target.value }))}
                  className="w-full p-2 border rounded"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Kontraktslutt</label>
                <input
                  type="date"
                  value={editedEmployee.contractEnd}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, contractEnd: e.target.value }))}
                  className="w-full p-2 border rounded"
                />
              </div>
            </div>

            {/* Admin */}
            <div className="flex items-center gap-2">
              <label className="block text-sm font-medium">Admin</label>
              <input
                type="checkbox"
                checked={editedEmployee.isAdmin}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, isAdmin: e.target.checked }))}
                className="w-4 h-4"
              />
            </div>

            {/* Superadmin — bara synlig för superadmin, eller innan någon superadmin finns (första installationen) */}
            {(currentUser?.isSuperadmin || !employees.some(e => e?.isSuperadmin)) && (
              <div className="flex items-center gap-2">
                <label className="block text-sm font-medium">Superadmin</label>
                <input
                  type="checkbox"
                  checked={editedEmployee.isSuperadmin || false}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, isSuperadmin: e.target.checked }))}
                  className="w-4 h-4"
                />
              </div>
            )}

            {currentUser?.isSuperadmin && (
              <div>
                <label className="block text-sm font-medium mb-1">Kan vurdere bemanning — hvilken side? (−1/0/+1 per dag i oversikten)</label>
                <select
                  value={editedEmployee.rateLocation || ''}
                  onChange={(e) => setEditedEmployee(prev => ({ ...prev, rateLocation: e.target.value || undefined }))}
                  className="w-full p-2 border rounded"
                >
                  <option value="">Ingen</option>
                  <option value="øst">Øst-siden (Skiutleie Øst / Butikk Øst)</option>
                  <option value="st">Vest-siden (Skiutleie Vest / Butikk Vest)</option>
                </select>
              </div>
            )}

            {/* Passord */}
            <div>
              <label className="block text-sm font-medium mb-1">Passord</label>
              <input
                type="password"
                value={editedEmployee.password}
                onChange={(e) => setEditedEmployee(prev => ({ ...prev, password: e.target.value }))}
                className="w-full p-2 border rounded"
                placeholder="Passord"
              />
            </div>

            {currentUser?.isSuperadmin && (editedEmployee.email || '').includes('@') && (
              <div className="border rounded p-2 bg-orange-50">
                <label className="block text-sm font-medium mb-1">Nullstill innloggingspassord (Firebase Auth)</label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={authPw}
                    onChange={(e) => setAuthPw(e.target.value)}
                    className="flex-1 p-2 border rounded"
                    placeholder="Nytt passord (minst 6 tegn)"
                  />
                  <button
                    type="button"
                    onClick={handleResetAuth}
                    className="px-3 py-2 bg-orange-600 text-white rounded text-sm hover:bg-orange-700 whitespace-nowrap"
                  >
                    Nullstill passord
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Setter nytt innloggingspassord direkte for {editedEmployee.email} — nyttig hvis reset-e-post ikke kommer fram.
                </p>
              </div>
            )}

            <div className="flex gap-2 pt-4 border-t">
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 text-white rounded border border-blue-600 hover:bg-blue-700 flex-1"
              >
                Lagre
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-gray-200 rounded border hover:bg-gray-300 flex-1"
              >
                Avbryt
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default EditEmployeeModal;