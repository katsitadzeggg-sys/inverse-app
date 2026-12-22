/** 📊 Shelf fill: the steps a receiver taps, and the map colours. */
export const FILL_STEPS = [0, 25, 50, 75, 100];

/** Green — room; yellow — little room; red — full; grey — not known. */
export const fillColor = (pct: number | null | undefined) =>
  pct == null ? '#c9d1db' : pct >= 80 ? '#e5484d' : pct >= 50 ? '#f5b324' : '#2fbf71';

export const FILL_LEGEND = [
  { color: '#2fbf71', label: 'ადგილია (<50%)' },
  { color: '#f5b324', label: 'ცოტაა (50–79%)' },
  { color: '#e5484d', label: 'სავსეა (80%+)' },
  { color: '#c9d1db', label: 'არ ვიცით' },
];
