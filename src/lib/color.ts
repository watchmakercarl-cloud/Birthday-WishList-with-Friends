/** Named colours an organizer can pick. null is the app's own violet. */
export const GROUP_COLORS: { name: string; value: string | null }[] = [
  { name: 'Violet', value: null },
  { name: 'Hot pink', value: '#ff3dc8' },
  { name: 'Red', value: '#ff5566' },
  { name: 'Orange', value: '#ff8a1f' },
  { name: 'Yellow', value: '#ffe600' },
  { name: 'Lime', value: '#b6ff2e' },
  { name: 'Green', value: '#2bff88' },
  { name: 'Cyan', value: '#00f0ff' },
  { name: 'Blue', value: '#3da2ff' },
];
export const DEFAULT_COLOR = '#c45cff';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The app is black, so a dark choice (navy, or black itself) would make links
 * vanish and buttons unreadable. Lightens a colour just enough to stand out
 * at 6:1 against black, and leaves bright colours exactly as chosen.
 */
export function readableOnBlack(hex: string): string {
  const base = channels(hex);
  for (let white = 0; white <= 1; white += 0.02) {
    const mixed = base.map((v) => Math.round(v + (255 - v) * white));
    if ((luminance(mixed) + 0.05) / 0.05 >= 6) {
      return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '#ffffff';
}

/** Recolours the whole app. null goes back to the stylesheet's own violet. */
export function applyAccent(color: string | null | undefined) {
  const { style } = document.documentElement;
  if (color) style.setProperty('--accent', readableOnBlack(color));
  else style.removeProperty('--accent');
}
