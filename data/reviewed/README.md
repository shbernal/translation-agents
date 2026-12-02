# data/reviewed/

Persistent home for **human-validated review workbooks** - the input to
`review-finalize`. Unlike `data/output/` and `data/work/` (both git-ignored and
regenerable), this directory is checked in: the manual validation captured here
is real work product that must survive.

## Workflow

```powershell
# 1. Generate the review workbook (ephemeral, in data/output/)
node src/cli.ts --target nist-sp800-53 review-export --run-id <id>

# 2. Open it, and for every field pick a value in the "… - décision" dropdown:
#      Option 1 - corpus (traduction actuelle)   keep the current translation
#      Option 2 - proposition (revue)             take the reviewer's proposal
#      Option 3 - traduction personnalisée        use your own rewrite
#    Rows the reviewer changed default to Option 2; the rest default to Option 1.
#    For Option 3, type your text in the "… - traduction personnalisée" column.

# 3. Save the validated workbook here as:
#      data/reviewed/nist-sp800-53/nist-sp800-53-review.xlsx
#    and commit it.

# 4. Produce the final publication workbook from your decisions:
node src/cli.ts --target nist-sp800-53 review-finalize
```

`review-finalize` reads only the decision + custom columns, resolves the chosen
text per field, and republishes through the standard export layout (re-checking
source drift). It never mutates the registry, so it is safe to re-run after
editing the workbook. Pass `--input` / `--output` to override the defaults.

`export-external` and `export-combined` read the same file when it is present,
so an external or combined render publishes the validated translations and says
which corpus it used.

## Layout

```text
data/reviewed/<target>/<target>-review.xlsx   your validated workbook (checked in)
data/reviewed/<target>/<target>-final.xlsx    a published final workbook, when one is kept (NIST)
```
