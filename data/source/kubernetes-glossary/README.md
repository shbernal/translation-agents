# kubernetes-glossary source

The only corpus in this repository that may be redistributed. Everything else
under `data/source/` belongs to a client or to a standards body; this one is
here so that the whole lifecycle - ingest, translate, export, review - can be
demonstrated, tested and debugged without any of that.

## Provenance

- **Upstream**: <https://github.com/kubernetes/website>,
  `content/<lang>/docs/reference/glossary/<id>.md`
- **Commit**: `30e44e23d4dca48f4ee5f0c74574016f5c4d8130`
- **Retrieved**: 2026-08-07
- **License**: CC BY 4.0 (`corpus/LICENSE`)
- **Attribution**: The Kubernetes Authors. Kubernetes documentation, licensed
  under CC BY 4.0.

`corpus/meta.json` is carried over verbatim from the extraction, including the
SHA-256 of each language file and the row counts. `test/kubernetes-glossary.test.ts`
re-checks the two files committed here against it, so an edit to upstream
material fails the suite instead of quietly becoming ours.

Only `en` and `fr` are carried. The extraction has five languages; the other
three have nothing to do here, and `meta.json` still records their hashes
because it is a record of what was extracted rather than of what was copied.

## What is in it

`corpus/en.jsonl` is the source: 79 glossary entries, one JSON object per line,
each with an `identifier` (the upstream file stem, which is the term id) and four
fields - `title`, `shortDescription`, `definition`, `detail`.

`corpus/fr.jsonl` is **not** a translation this project produced or commissioned.
It is upstream's own French edition of the same entries, 78 of them, and it is
here as an independent reference to hold output against.

Two things about it are worth knowing before trusting it as one:

- **It lags the English.** The French pages track an older revision, so on
  entries like `container-runtime` and `cluster-operator` the two languages
  describe different content rather than the same content twice. Eleven of the
  78 drop or redirect a link the English source carries.
- **It keeps most terms in English.** 54 of the 78 `title` values are byte
  identical to the English, which is why `title` is a passthrough field in this
  target rather than a translated one.

Upstream text is not held to this repository's authoring rules. It contains
characters the em-dash guard forbids in anything we write, and it is out of that
guard's scope because `.jsonl` is not a format we author.

## Regenerating the workbook

`kubernetes-glossary.xlsx` is generated from `corpus/en.jsonl`, not received from
anyone. It is committed anyway, so that a fresh clone can `ingest` with no build
step in front of it.

```bash
node scripts/build-glossary-workbook.ts
```

The builder is `src/targets/kubernetes-glossary/corpus.ts`, and the test
regenerates the sheet in memory and compares it cell by cell with what is
committed. Editing the workbook by hand, or editing the corpus without
regenerating, fails the suite.
