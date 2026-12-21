// Every swatch has its own value: duplicates made several swatches look selected and saved a different colour.
// Values stay within the backend's 20-character limit; existing departments keep their saved theme colours.
export const DEPARTMENT_COLOR_OPTIONS = [
  { value: '#14B8A6', label: 'Teal' },
  { value: '#8B5CF6', label: 'Purple' },
  { value: 'hsl(var(--warning))', label: 'Amber' },
  { value: '#EC4899', label: 'Pink' },
  { value: 'hsl(var(--success))', label: 'Emerald' },
  { value: 'hsl(var(--info))', label: 'Blue' },
  { value: '#EF4444', label: 'Red' }, // hsl(var(--destructive)) is 23 characters and was rejected on save
  { value: 'hsl(var(--primary))', label: 'Indigo' },
  { value: '#CA8A04', label: 'Gold' },
];
