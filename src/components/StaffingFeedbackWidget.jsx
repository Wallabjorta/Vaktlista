import React, { useEffect, useMemo, useState } from 'react';
import { parseLocalYMD, toLocalYMD } from '../utils/dates';

const RATING_OPTIONS = [-3, -2, -1, 0, 1, 2, 3];
const LOCATION_OPTIONS = [
  { value: 'øst', label: 'Øst' },
  { value: 'st', label: 'Vest' }
];

const formatRating = (rating) => rating > 0 ? `+${rating}` : `${rating}`;
const ratingText = (rating) => rating < 0 ? 'for få på jobb' : rating > 0 ? 'for mange på jobb' : 'passe bemanning';

function StaffingFeedbackWidget({ currentUser, staffingFeedback = [], onRateStaffing, getStaffingSummary }) {
  const availableLocations = currentUser?.isSuperadmin
    ? LOCATION_OPTIONS
    : LOCATION_OPTIONS.filter(option => option.value === currentUser?.rateLocation);
  const [date, setDate] = useState(() => toLocalYMD(new Date()));
  const [location, setLocation] = useState(() => currentUser?.rateLocation || 'øst');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  const [isOpen, setIsOpen] = useState(false);

  const dayFeedback = useMemo(() => (staffingFeedback || [])
    .filter(item => item.date === date && item.location === location)
    .sort((a, b) => (a.employeeName || '').localeCompare(b.employeeName || '', 'no')), [staffingFeedback, date, location]);
  const mine = currentUser
    ? dayFeedback.find(item => String(item.employeeId) === String(currentUser.id))
    : null;
  const mineUpdatedAt = mine?.updatedAt;

  useEffect(() => {
    if (!availableLocations.some(option => option.value === location)) {
      setLocation(availableLocations[0]?.value || '');
    }
  }, [currentUser?.id, currentUser?.isSuperadmin, currentUser?.rateLocation]);

  useEffect(() => {
    setRating(mine ? Number(mine.rating) || 0 : 0);
    setComment(mine?.comment || '');
  }, [date, location, currentUser?.id, mineUpdatedAt]);

  if (!currentUser?.id || !onRateStaffing || availableLocations.length === 0) return null;

  const summary = getStaffingSummary?.(date, location) || { actual: 0, recommended: null };
  const recommended = summary.recommended;
  const formattedDate = date
    ? parseLocalYMD(date).toLocaleDateString('no-NO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!date || !location || saving) return;
    setSaving(true);
    setStatus(null);
    try {
      await onRateStaffing(date, location, rating, comment.trim());
      setStatus({ type: 'success', text: 'Vurderingen er lagret.' });
    } catch (error) {
      setStatus({ type: 'error', text: error.message || 'Kunne ikke lagre vurderingen.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="m-2 p-3 rounded-lg border border-amber-300 bg-amber-50 shrink-0" aria-labelledby="staffing-feedback-title">
      <h3 id="staffing-feedback-title" className="font-semibold text-gray-800">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls="staffing-feedback-form"
          onClick={() => setIsOpen(open => !open)}
          className="w-full flex items-center justify-between gap-2 text-left"
        >
          <span>
            <span className="block">Vurder bemanning</span>
            <span className="block mt-0.5 text-xs font-normal text-gray-600">
              {isOpen ? 'Skjul widgeten for å se mer av kalenderen' : 'Åpne for vurdering og kommentar · kalenderen vises under'}
            </span>
          </span>
          <span aria-hidden="true" className="text-amber-700">{isOpen ? '▲' : '▼'}</span>
        </button>
      </h3>
      <p hidden={!isOpen} className="text-xs text-gray-600 mt-0.5">Din vurdering og kommentar er synlig for andre som vurderer bemanning.</p>
      <form id="staffing-feedback-form" hidden={!isOpen} onSubmit={handleSubmit} className="mt-3 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="staffing-feedback-date" className="block text-xs font-medium text-gray-700 mb-1">Dato</label>
            <input
              id="staffing-feedback-date"
              type="date"
              required
              value={date}
              onChange={(event) => { setDate(event.target.value); setStatus(null); }}
              className="w-full p-2 border rounded bg-white text-sm"
            />
          </div>
          <div>
            <label htmlFor="staffing-feedback-location" className="block text-xs font-medium text-gray-700 mb-1">Side</label>
            <select
              id="staffing-feedback-location"
              value={location}
              disabled={availableLocations.length === 1}
              onChange={(event) => { setLocation(event.target.value); setStatus(null); }}
              className="w-full p-2 border rounded bg-white text-sm disabled:text-gray-600"
            >
              {availableLocations.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded bg-white border border-amber-200 p-2 text-sm">
          <p className="font-medium text-gray-800 capitalize">{formattedDate}</p>
          <div className="flex gap-4 mt-1 text-gray-700">
            <span>Planlagt: <strong>{summary.actual}</strong></span>
            <span>Anbefalt: <strong>{recommended ? recommended.staff : '–'}</strong></span>
          </div>
          {recommended?.amount != null && (
            <p className="text-xs text-gray-500 mt-1">Omsetningsgrunnlag: {new Intl.NumberFormat('no-NO').format(recommended.amount)} kr</p>
          )}
        </div>

        <fieldset>
          <legend className="text-xs font-medium text-gray-700 mb-1">Din vurdering</legend>
          <div className="grid grid-cols-7 gap-1">
            {RATING_OPTIONS.map(value => {
              const selected = rating === value;
              const selectedClass = value < 0
                ? 'bg-red-600 border-red-600 text-white'
                : value > 0
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-green-600 border-green-600 text-white';
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${formatRating(value)}: ${ratingText(value)}`}
                  onClick={() => { setRating(value); setStatus(null); }}
                  className={`min-h-[2.75rem] px-1 py-2 rounded border text-sm font-bold ${selected ? selectedClass : 'bg-white border-gray-300 text-gray-700'}`}
                >
                  {formatRating(value).replace('-', '−')}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-600 mt-1">− = for få · 0 = passe · + = for mange</p>
        </fieldset>

        <div>
          <label htmlFor="staffing-feedback-comment" className="block text-xs font-medium text-gray-700 mb-1">Kommentar (valgfri)</label>
          <textarea
            id="staffing-feedback-comment"
            value={comment}
            maxLength={1000}
            rows={3}
            onChange={(event) => { setComment(event.target.value); setStatus(null); }}
            placeholder="Skriv en kommentar til vurderingen…"
            className="w-full p-2 border rounded bg-white text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving || !date || !location}
          className="w-full px-4 py-2.5 bg-amber-600 text-white rounded font-medium hover:bg-amber-700 disabled:opacity-50"
        >
          {saving ? 'Lagrer…' : 'Lagre vurdering'}
        </button>
        {status && (
          <p role="status" className={`text-sm ${status.type === 'error' ? 'text-red-700' : 'text-green-700'}`}>
            {status.text}
          </p>
        )}
      </form>

      {dayFeedback.length > 0 && (
        <div hidden={!isOpen} className="mt-4 pt-3 border-t border-amber-200">
          <h4 className="text-sm font-semibold text-gray-800">Vurderinger for valgt dag</h4>
          <ul className="mt-2 space-y-2">
            {dayFeedback.map(item => {
              const value = Number(item.rating) || 0;
              return (
                <li key={item.id || item.employeeId} className="rounded bg-white border border-amber-200 p-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-gray-800">{item.employeeName || 'Ukjent ansatt'}</span>
                    <span className={`font-bold ${value < 0 ? 'text-red-700' : value > 0 ? 'text-blue-700' : 'text-green-700'}`}>
                      {formatRating(value).replace('-', '−')}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">{ratingText(value)}</p>
                  {item.comment && <p className="mt-1 whitespace-pre-wrap text-gray-700">{item.comment}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

export default StaffingFeedbackWidget;
