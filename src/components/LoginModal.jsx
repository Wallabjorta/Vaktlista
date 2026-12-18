import React, { useState } from 'react';
import { sendPasswordResetEmailByAddress } from '../firebase';

function LoginModal({ employees, onLogin, onClose }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const handleForgotPassword = async () => {
    const selectedUser = employees.find(emp => emp.id === email);
    const mail = (selectedUser?.email || '').trim();
    if (!mail.includes('@')) {
      alert('Velg en ansatt med e-postadresse først — da kan vi sende tilbakestillingslenke.');
      return;
    }
    try {
      await sendPasswordResetEmailByAddress(mail);
      alert('Tilbakestillingslenke sendt til ' + mail + '!\n\nÅpne e-posten, sett nytt passord (minst 6 tegn) og logg inn på nytt.');
    } catch (e) {
      alert('Kunne ikke sende tilbakestillingslenke: ' + (e.code || e.message || e) +
        (e.code === 'auth/user-not-found' ? '\n\nIngen innloggingskonto ennå — prøv å logge inn én gang først (da opprettes kontoen), eller be admin sette passord.' : ''));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!email) {
      alert('Velg en ansatt!');
      return;
    }
    const selectedUser = employees.find(emp => emp.id === email);
    if (!selectedUser) {
      alert('Ogiltig ansatt! Vennligst velg en ansatt fra listen.');
      return;
    }
    if (!password) {
      alert('Passord er pkrevd!');
      return;
    }
    setBusy(true);
    try {
      await onLogin(email, password);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="login-modal" className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white p-6 rounded-lg shadow-lg max-w-md w-full border">
        <div className="flex justify-between items-center mb-4 border-b pb-2">
          <h2 className="text-xl font-semibold">Logg inn</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Velg ansatt</label>
              <select
                id="login-email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full p-2 border rounded"
              >
                <option value="">Velg en ansatt</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} {emp.isAdmin && '(Admin)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Passord</label>
              <input
                type="password"
                id="login-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full p-2 border rounded"
                placeholder="Oppgi passord"
                required
              />
            </div>
            <div className="flex gap-2 pt-4 border-t">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 bg-blue-600 text-white rounded border border-blue-600 hover:bg-blue-700 flex-1 disabled:opacity-50"
              >
                {busy ? 'Logger inn…' : 'Logg inn'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-gray-200 rounded border hover:bg-gray-300 flex-1"
              >
                Avbryt
              </button>
            </div>
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-sm text-blue-600 hover:text-blue-800 underline"
              >
                Glemt passord? Send tilbakestillingslenke på e-post
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default LoginModal;
