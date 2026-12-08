// ── Half-filled type-along ──
// A TYPE IT exercise does not start on an empty editor. The spec lists the
// line numbers (1-based, of `show`) the learner must type: `typeLines: [2, 5]`.
// Every other line is already in the editor; each listed line is replaced by a
// ✎ placeholder comment at the same indentation. The editor swaps a placeholder
// for whatever is typed on it (see CodeEditor), and the reference code
// highlights the lines to type. Rules for picking lines: CLAUDE.md, "TYPE IT
// exercises".

export const GAP_MARK = "# ✎";
export const GAP_RE = /^(\s*)# ✎.*$/;

export function gapStarter(show, lines) {
  const set = new Set(lines);
  return show
    .split("\n")
    .map((l, i) => (set.has(i + 1) ? `${l.match(/^ */)[0]}${GAP_MARK} type line ${i + 1} here` : l))
    .join("\n");
}

// The code an exercise starts with (also used by Reset and selfTest).
export function starterOf(spec) {
  if (spec.typeLines?.length && spec.show) return gapStarter(spec.show, spec.typeLines);
  return spec.starter ?? "";
}
