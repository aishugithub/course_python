# Foothold Python: rules for building lessons

Lessons live in `src/lessons/UnitX_Y.jsx`; each exports `EXERCISES` (specs read by
`src/kit/CodeExercise.jsx`). See `.claude/skills/foothold-code-lesson/SKILL.md` for
the full lesson format and `FOOTHOLD_TRACKER.md` for what is done.

## TYPE IT exercises: half-filled, never a blank editor

Students type slowly, and an empty editor where they must type a whole shown
program is slow and daunting. A TYPE IT exercise (`kind: "type"`) therefore
starts with most of the program already in the editor. The spec lists the
lines the student must type:

```js
id: "evenodd", kind: "type", typeLines: [1, 2, 4], title: "...",
show: CODE, solution: CODE,
```

- `typeLines` are 1-based line numbers of `show`. Those lines become
  `# ✎ type line N here` placeholders (same indentation) in the editor and are
  highlighted (amber bar + ✎) in the reference code. Whatever the student types
  on a placeholder replaces it, from the keyboard or a phone keyboard. Do not
  also set `starter`: `starterOf()` in `src/kit/typeLines.js` builds it, and
  Reset returns to it.
- **Always blank the key line(s):** the line(s) that carry the new idea of the
  lesson (the `if`, the loop header, the `try`/`except`, the method call, the
  `def`, the slice). Never pre-fill the line the lesson is about.
- **Plus one rotating everyday line**, taking turns lesson by lesson within a
  module: a `print(...)` line → an assignment → a block header (`for`/`while`/
  `if`/`def`/`class`/`with`) → an `input(...)`, `import` or `return` line. If the
  program has none of that kind (or the key lines already are that kind), take
  the next one in the cycle. Over a module the student types every kind.
- Aim for about a third to a half of the non-blank lines in a short program. In
  a long program, blank only the key lines and the rotating line. Leave long or
  symbol-heavy lines that are not the point of the lesson pre-filled.
- A one-line program (4.1 "hello") stays full typing: there is nothing to
  pre-fill.
- The pre-filled starter must still FAIL and the solution PASS (`selfTest`).
  Placeholders are comments, so blanking a line that prints, defines a name or
  draws the plot makes the starter fail; check plot lessons with `selfTest`.
- WRITE IT, MAKE IT, FIX IT, COMPLETE IT, MODIFY IT and TRACE IT stay as they
  are: they test writing or reading, not copying.

Lines chosen so far (keep the rotation going in new modules):

| Module | Lesson: exercise → typeLines |
|---|---|
| 4 | 4.1 textnum [2] (hello: one line, full) · 4.2 counter [1,3], tags [2,3], types [1,3,5] · 4.3 hello [1], convert [1,4] · 4.4 ops [1,7,8,9], rounding [1,4], mathmod [1,2] · 4.5 hi [2,3], decimals [1,2,4] |
| 5 | 5.1 compare [1,3,4], text [2,5], truthy [1,3,6] · 5.2 evenodd [1,2,4] |
| 6 | 6.1 count5 [2,4,5] · 6.2 first [1,3], ranges [1,4,7] · 6.3 firstmult [1,2,5], skip3 [2,3], grid [2,4] |
| 7 | 7.1 index [2,4,5], steps [2,4,5], methods [2,3,7] · 7.2 make [1,3], methods [2,3,5,6], alias [2,4,6] · 7.3 builtins [2,3,5], splitjoin [2,5,8] · 7.4 basics [1,3,4], unpack [2,3,6], records [3,4] · 7.4D basics [2,3,4], loop [2,4], table [5,6] · 7.5 dedupe [2,3,6], ops [3,4,5] |
| 8 | 8.1 first [1,2,5], order [1,6,8] · 8.2 area [1,2,5], defaults [1,5], docstring [2,6] · 8.3 mystery [1,4,8], readglobal [1,4], mutate [2,5,7], stack [3,9,13] |
| 9 | 9.1 first [1,2,5] · 9.2 ase [1,4,5], elsefinally [1,6,8] · 9.3 roundtrip [1,2,6], modes [5,8], csvmod [1,5,7] |
| 10 | 10.1 first [1,4,5], alias [1,6,8] · 10.2 init [2,3,6] · 10.3 method [6,12,15] · 10.4 inherit [9,13,14] · 10.5 shapes [4,10,15], builtin [2,3] · 10.6 define [1,6,12] |
| 11 | 11.1 tour [1,3,6] · 11.2 listcomp [1,2,5], sortkey [3,7], unpack [2,3,5], args [1,3,5], hintsdemo [1,4], jsondemo [1,4,6] |
| 12 | 12.1 series [1,5,7], frame [1,8,10], select [3,4,5] · 12.2 revenue [3,4,6], groupby [5,7,8] |
| 13 | 13.1 line [1,6,10], legend [7,8,10] · 13.2 barplot [2,7,9] · 13.3 first [2,8,9], style [6,7,8] |
| CT | CT2.5 ordchr [1,2,4] · CT3.1 countdown [2,4,6] · CT3.2 count [2,5,7] |

## Type-friendly characters

Checking is character by character, so every line a student types must use
only keys a beginner can find and see clearly.

- No decorative runs of symbols in code the student types or in output they
  must reproduce by typing: `=== TITLE ===`, `*****`, `-----`, `~~~`,
  box-drawing characters, long padded spaces. Write a plain title instead
  (`print("FOOTHOLD CINEMAS")`). A line drawn by Python (`"=" * 25`) is fine:
  the student types `"=" * 25`, not the run. Star patterns and tables that are
  the lesson's own output (pattern printing, pandas, aligned f-string columns)
  are fine too.
- Plain ASCII only in code the student types: no ₹ (write `Rs`), emoji, curly
  quotes, en/em dashes or other Unicode.
- Code fonts must never show ligatures (`==` as one bar, `!=` as ≠, `<=` as ≤,
  `->` as →). `src/index.css` turns them off for `pre`, `code`, `textarea`,
  `kbd`, `samp` and any element with an inline monospace font; the editor and
  exercise panes also set it inline. Keep it that way for any new code display.
- Operators the lesson needs (`==`, `!=`, `<=`, `**`, `//`, `->`) are fine. If a
  line is long or symbol-heavy and is not the point of the lesson, leave it
  pre-filled instead of in `typeLines`.

## Before every push

In the preview pane (dev server `foothold-dev` in `.claude/launch.json`), run
for every changed lesson:

```js
const { selfTest, renderCheck } = await import("/course_python/src/kit/selfTest.js");
await selfTest("Unit4_1");          // every solution passes, every starter fails
await renderCheck(["Unit4_1"]);     // no React errors
```

Then `npm run build`, commit (never the Office `~$` temp files), push to `main`.
