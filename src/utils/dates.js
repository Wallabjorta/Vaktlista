// Lokal-dato-hjelpere. VIKTIG: använd ALDRIG toISOString() på lokala Date-objekt —
// i norsk tid (UTC+1/+2) blir lokal midnatt gårsdagens dato i UTC, så datum
// "hoppar" en dag bakåt (särskilt tidigt på morgonen 00:00–02:00).
export const toLocalYMD = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Parsar 'YYYY-MM-DD' till lokal midnatt (inte UTC-midnight som new Date(str))
export const parseLocalYMD = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d);
};
