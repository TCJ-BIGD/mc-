/**
 * 16x16 bitmap glyphs for the pixel clock.
 *
 * The digits come from a classic 5x7 bitmap font, scaled 2x into a 10x14
 * block and centred in a 16x16 grid (offset 3,1). Every one of the 256 cells
 * is drawn as a visible dot — lit cells solid white, unlit cells a faint white
 * pinprick — so the time reads as an LED dot-matrix, not a smooth font.
 *
 * Keeping the grid at exactly 16x16 also matches the launcher's other pixel
 * art (the mascot block uses a 16x16 texture atlas).
 */
const SIZE = 16;
const SCALE = 2;
const OFF_X = 3; // (16 - 5 * 2) / 2
const OFF_Y = 1; // (16 - 7 * 2) / 2

const FONT_5X7: Record<string, readonly string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
};

export type PixelGrid = readonly (readonly boolean[])[];

const blank = (): boolean[][] =>
  Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));

const fromRows = (rows: readonly string[]): PixelGrid => {
  const grid = blank();
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] !== "1") continue;
      for (let dy = 0; dy < SCALE; dy++) {
        for (let dx = 0; dx < SCALE; dx++) {
          grid[OFF_Y + ry * SCALE + dy][OFF_X + rx * SCALE + dx] = true;
        }
      }
    }
  });
  return grid;
};

/** Two 3x3 dot blocks, vertically stacked — the ":" separator. */
const colon = (): PixelGrid => {
  const grid = blank();
  for (const cy of [4, 10]) {
    for (let y = cy; y < cy + 3; y++) {
      for (let x = 7; x < 10; x++) grid[y][x] = true;
    }
  }
  return grid;
};

const EMPTY: PixelGrid = blank();
const GLYPHS: Record<string, PixelGrid> = { ":": colon() };
Object.entries(FONT_5X7).forEach(([char, rows]) => {
  GLYPHS[char] = fromRows(rows);
});

/** Unknown characters render as an all-dim 16x16 dot field. */
export const getPixelGrid = (char: string): PixelGrid => GLYPHS[char] ?? EMPTY;
