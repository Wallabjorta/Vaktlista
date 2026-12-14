// ISO 8601-veckenummer (korrekt). 2026 har 53 veckor, så 2027 börjar med vecka 1
// (måndag 2027-01-04); 2027-01-01..03 ligger i vecka 53 (2026). Tidigare formel i
// komponenterna gav 2027-01-04 = vecka 2 (off-by-one: week1 normaliserades inte
// till torsdag).
export const getISOWeekNumber = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); // torsdag i samma vecka
  const week1 = new Date(d.getFullYear(), 0, 4);       // 4 januari ligger alltid i vecka 1
  week1.setHours(0, 0, 0, 0);
  week1.setDate(week1.getDate() + 3 - (week1.getDay() + 6) % 7); // torsdag i vecka 1
  return 1 + Math.round((d - week1) / 604800000);
};
