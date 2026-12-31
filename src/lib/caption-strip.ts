/**
 * The black strip caption.ts puts under a photo (date, who took it, the client,
 * the shelf, GPS). For teaching it has to come off: it names people and places.
 */

/** How tall the strip is under a picture w × ch, as caption.ts makes it. */
export function stripHeight(w: number, ch: number, lines: number): number {
  const font = Math.max(16, Math.round(Math.min(w, ch) * 0.032));
  return lines * Math.round(font * 1.35) + Math.round(font * 0.6) * 2;
}

/** The picture's own height in a captioned file w × h with so many lines. */
export function pictureHeight(w: number, h: number, lines: number): number | null {
  for (let ch = Math.floor(h * 0.6); ch < h; ch++)
    if (ch + stripHeight(w, ch, lines) === h) return ch;
  return null;
}

/**
 * Where to cut. `isBlack(y)`: is row y black at its left margin, where the
 * strip never has text. The most lines that fit are taken: on a dark photo a
 * little of the picture goes rather than a line of the caption staying.
 */
export function cutAt(w: number, h: number, isBlack: (y: number) => boolean): number | null {
  for (const lines of [5, 4, 3, 2]) {
    const ch = pictureHeight(w, h, lines);
    if (ch === null) continue;
    let black = true;
    // The first rows can carry the picture's colour (JPEG blocks).
    for (let y = Math.min(ch + 8, h - 1); y < h && black; y++) black = isBlack(y);
    if (black) return ch;
  }
  return null;
}
