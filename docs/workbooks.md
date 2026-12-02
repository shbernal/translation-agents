---
doc-schema-version: 1
title: "Workbook styling"
summary: "One palette module behind every exported workbook, and why each data row has to state its own height."
read_when:
  - Writing or restyling an exported workbook
  - Touching src/core/theme.ts, export.ts, export-external.ts, export-combined.ts or the row-height estimate in xlsx.ts
  - Rendering a deliverable for someone outside the project
  - Debugging a sheet that opens with blank or misdrawn columns
doc_type: "reference"
---

# Workbook styling

Every workbook this project writes draws its colours from one module
(`src/core/theme.ts`), so a colour means the same thing in the plain export, the
external-review render, the review workbook and the staged chain.

## Three renders of one corpus (`export.ts`, `export-external.ts`, `export-combined.ts`)

The publication workbook, the **external-review** workbook and the **combined**
workbook are the same document laid out three times, and they are held to that
by construction: `resolveExportCorpus` settles what every cell holds - review
overrides merged, source drift refused, vocabularies checked, the derived hook
made to answer every row - and each renderer only lays the result out. Nothing
about a translation is decided in a renderer, so the three can never disagree
about a value. Each render's test asserts exactly that, cell for cell, against
the plain export.

What the external render adds is two things:

- a free-text **comments** column at the very front, warm and boxed - the one
  cell on the sheet a human is invited to type into;
- an Excel **outline group**, collapsed on open, over the columns the layout
  marks `intermediate`.

So the file opens looking like the deliverable, and a reviewer who wants to see
how a value was reached expands the group instead of opening a second file. It
is a render, not a lifecycle: nothing reads a review run, and what comes back in
the comments column is prose, acted on by hand.

**The comments header is chosen, not read.** It is the one column no layout
states a header for, so `commentsHeader` in `export.ts` picks it by the language
the target publishes - `Comments`, `Commentaires`, French as the fallback,
exactly as the termbase picks its own labels (`termbase.ts`). It lives in
`export.ts` rather than in either render because a reviewer handed both files
should not find the same column headed two different ways, and an English
sheet such as `nis2-nl-en`'s should not open on `Commentaires`.

**`intermediate` marks a working column, not a hidden one.** A column is
intermediate when the document is composed *from* it rather than containing it -
Cyber Essentials' `preamble` and `stem`, in both languages, which its published
text is built out of. The publication workbook ignores the flag entirely and
renders every column plainly; only the external render acts on it.

**Mark a contiguous run.** An Excel outline group is a range, and with
`summaryRight` its expand toggle lives on the column immediately to the right of
the run - which therefore has to exist. A layout that marks a scattered set, or
that ends on an intermediate column, describes a group Excel cannot draw;
`test/export-external.test.ts` checks the property for every target that uses the
flag, so a layout edit fails there rather than in a reviewer's Excel.

## The combined render: one source, every destination

`export-combined` is the deliverable for a corpus that has more than one
destination. It resolves each target's corpus separately and renders them on one
sheet, so a reader comparing the English and the French of one provision opens
one file rather than two and never has to trust that row 342 is the same
provision in both. The pipeline stays per target: this joins finished corpora and
translates nothing.

```powershell
node src/cli.ts --target nis2-nl-en export-combined --with-target nis2-nl-fr
```

**The layout is interleaved, and inferred rather than declared.** Each source
column is followed immediately by every destination's reading of it -
`Hoofdstuk`, `Chapter - EN`, `Chapitre - FR` - because concatenating the two
layouts would put a provision's Dutch and its French forty columns apart, which
is the one thing the sheet exists to fix. A destination column is anchored by the
*field* it reads: `target` and `vocabulary` columns sit beside the `source`
column of the same field, `derived` columns beside the primary's `derived` column
of the same field. Declaring a combined layout somewhere instead would be a third
place to keep in step with the two target layouts, and would drift the first time
a column was added to one of them. A column that cannot be anchored throws,
naming the target and the header; it is never dropped.

**A header is what says which language a column holds**, so two columns that
would be headed the same are refused. That check is also what stops two targets
publishing the *same* language from being joined, without a rule having to say
so: their layouts would have headed both columns identically.

**The join is checked, not assumed.** Each target ingests its own copy of the
generated workbook under `data/source/<id>/`, and `resolveExportCorpus` holds
each one against the copy it was ingested from. What it cannot see is the two
copies differing from *each other*, which is what happens when a corpus is
rebuilt for one target and not the other: both registries are internally
consistent, and the joined sheet would state one target's Dutch beside another
target's translation of a different sentence. So the renderer refuses unless the
corpora agree on the row count, on the identifier of every row in order, and on
every source field of every row.

**The first target named is the primary**, and it decides how the sheet presents
itself: the sheet name, the identifier and source headers (each target states the
Dutch ones in its own tongue), the title, the subject and the creator. A workbook
has one of each, so somebody has to own them, and composing a third voice out of
N layouts would put wording on the deliverable that no target's layout was
reviewed for.

Every destination contributes its validated review workbook when it has one,
which is the default `export-external` takes and for the same reason: without it
a joined sheet could state a superseded translation beside a validated one, and
nothing on the sheet would say which was which. The command prints, per target,
which corpus it used.

**Its furniture is the external render's, not the plain export's.** A sheet
holding every destination is read by a human comparing them, so it carries a
comments column at the very front and the same collapsed outline group over the
columns the layouts mark `intermediate`. Two differences from `export-external`:

- The outline is read off the **combined** column list, so a group is a source
  atom together with every destination's answer to it. On NIS2 NL that is one run
  of six - `Eigen tekst` and both renderings of it, `Aanhef` and both renderings
  of it - collapsing toward `Tekst (nested)`, which leaves the file open on the
  three full-text columns it exists for. Destinations that disagree about which
  of their columns are working ones produce more than one group rather than a
  broken one, and nothing has to refuse it: every group is still a run.
- The comments header is the **primary's** language, because the primary decides
  the sheet's presentation throughout. `export-external` renders a single target
  and asks that target.

**Each destination gets a colour of its own** (`DESTINATION` in `theme.ts`),
header *and* body: emerald for the first target named, indigo for the second,
slate neutral for a third, and a fourth is refused rather than handed a colour
already in use. `ROLE.target` is enough when everything emerald is the translation;
here the reader's question is not "is this a translation" but "which language is
this", which one colour cannot answer. The tint runs down the body because a
header identifies a column only while it is on screen, and these are
70-character columns scrolled a long way down. The source keeps `ROLE.source` and
is the one untinted content column, so the sheet reads in threes: white is what
was received, each colour is one destination's answer to it. The order is the
palette's and not a language's - naming the targets the other way round swaps the
colours with them, exactly as it swaps the sheet name and the headers.

**Nothing is frozen**, in this render or the other two. A pinned header row
fights the tall wrapped cells these sheets are made of: a reader who scrolls a
300-pixel row into view loses it again to the header.

## Palette and roles

- **The palette is Tailwind's default.** Four cool ramps (`blue`, `indigo`,
  `emerald`, `slate`) and a few warm stops, as sRGB hex. To restyle the exports,
  replace the ramps in `src/core/theme.ts`; exporters only name roles, so
  nothing else changes.
- **Role, not literal.** Exporters name a `ROLE.*` (`source`, `corpus`,
  `review`, `final`, `comments`, ...); no exporter writes a hex. Cool blues are
  read-only reference, emerald is the authoritative French value, slate
  neutrals are scanning aids and context, and warm marks a cell a human types
  into.
- **`rejected` is the one warm role that is not an input cell.** The reference ramps
  are cool by construction and all read as "reference", so a column carrying a
  superseded value needs a hue none of them own to read as "not this one".
  It is red in the body as well as the header, because the warning has to hold
  wherever in a 2000-character column the eye lands.
- Export header fills distinguish the column's role: source-language columns
  dark blue, translation columns (`target`, `vocabulary` and `derived`) dark
  emerald, the identifier the darkest slate neutral (`styleFor` in `export.ts`).
- **`DESTINATION` is the one place a role is chosen by position rather than by
  kind.** It is a list, indexed by the order the targets were named, and only
  the combined render reads it: on a sheet with one destination the kind is the
  whole answer, and on a sheet with several it says only *that* a column is a
  destination's when the reader needs to know *whose*
  (`combinedStyleFor` in `export-combined.ts`).

## What `xlsx.ts` is, and what it is not

`src/core/xlsx.ts` holds only what `@shbernal/ts-xlsx` deliberately does not: the
identity of a new workbook, the geometry defaults every sheet shares, the
row-height *policy*, and disk access. Anything the library states about the
spreadsheet format itself is imported from it, at the call site, rather than
re-exported here.

| Do not reintroduce | Use the library's | Note |
|---|---|---|
| `columnLetter`, `cellRef` | `numberToColumn`, `encodeAddress` | `encodeAddress(col, row)` - the axes are the other way round |
| `autoFilterRef(cols, rows)` | `sheet.usedRange?.address` | Read it after the rows *and* their styling exist |
| `cellText(value)` | `cell.text`, `cellValueToText` | Yields `""` where ours yielded null; `LoadedSheet.text` still maps a blank to null, because ingestion decides on one |
| the wrap arithmetic | `estimateWrappedLines` | Also counts a lone `\r` as a break |
| `MAX_ROW_HEIGHT` | `MAX_ROW_HEIGHT` | Same 409.5, stated once |
| `getWorksheet` + a throw | `requireWorksheet` | Its message names every sheet the file does have |

`DEFAULT_COLUMN_WIDTH` stayed. The library declines to publish an 8.43 because a
width is counted in digits of the *default font's* maximum digit width, so the
familiar value is Calibri 11's and not every workbook's. Ours is a fallback for
the height estimate alone, and no target's layout leaves a column widthless.

**An autofilter must span the data.** Excel filters exactly the ref it is given,
so a header-only `A1:AE1` yields dropdowns that sort and filter nothing. The used
range is that block by definition, which is why the exporters ask for it instead
of assembling a ref.

**No sheet freezes its header row**, the staged review export included. A pinned
header reads as an obvious convenience and is the
wrong one for these sheets specifically: **every column wraps and a data row can
be 300 pixels tall**, so scrolling a row up far enough to read it puts it
straight back under the pinned header, and the row the reader was reaching for
is the row they lose. The autofilter is what actually makes a long sheet
navigable here, and it is untouched.

## Each style at its own scope

Width and outline state something about a whole axis, so they go on the `Column`
handle. A tint or an input box is true of the data rows only, so it goes on a
`Range` (`styleBlock`, in `xlsx.ts`): a column-level fill is one attribute Excel
renders down to row 1048576, ending the sheet in a stripe of colour under the
last row.

**Paint after `addRow`.** A range materializes the cells it covers, and a cell
materialized first would push the next row past it. Materializing is the point
for an input column, since an empty cell renders a fill only if it exists.

## The body face is the workbook's default font

`setDefaultFont(BODY_FONT)` writes the styles part's font 0, which is the one
knob that reaches an untouched cell in an unformatted column, and which a
rich-text run falls back to. So a diff run states only its departure from the
face (colour, and strike or bold) and an unchanged run carries no font at all.
**Do not restate the face on a run**: a run's format element is complete in
itself, so it inherits from font 0, never from its cell.

`newWorkbook()` is the only constructor. It stamps the creator, the created
date, `setTheme(WORKBOOK_THEME)` so the reader's own charts and colour picker
follow the palette rather than Office default blue, and the default font above.

## Every data row states its own height (`estimateRowHeight`, in `xlsx.ts`)

A row written without one carries no `ht`/`customHeight`, which leaves Excel to
auto-fit it at paint time. On a sheet where every column wraps and cells run to
a couple of thousand characters, that auto-fit is done lazily and incompletely:
a staged review workbook opened with the two rightmost columns blank, and
clicking one of them drew it but blanked columns A to I. Laying one band out
cost another its layout.

Two limits are behind it:

- A row cannot exceed **409.5 pt**, and three rows of that workbook wanted up to
  ~728. Asked for a height it cannot give, Excel has no layout solution and
  leaves parts of the sheet undrawn.
- Excel draws at most **1024 characters** of a cell in the grid however tall the
  row (the whole value stays readable in the formula bar), and six rows were
  past that.

So each exporter computes a height per data row from the text and the column
widths and writes it. The line count is the library's `estimateWrappedLines`;
what stays here is the policy over it - the tallest column wins, and the result
is clamped to `BODY_ROW_HEIGHT_CAP` (21 lines, ~273 pt). The cap is set by the
1024-character limit, not the 409.5 pt one: at the 48-character width the content
columns use, 1024 characters is about 21 lines, so a taller row would buy no more
visible text and only more layout for Excel to do.

**Hidden columns pass a null width** and drop out of the estimate. A collapsed
diff of a 2000-character field would otherwise pin every row on the sheet to the
cap. Screening those out is the caller's job here rather than the library's:
`estimateWrappedLines` refuses a non-positive width instead of answering
`Infinity`, so a dropped column has to be recognized before the call.
