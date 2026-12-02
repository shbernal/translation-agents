// Read a target's source workbook into normalized rows and compute the stable
// per-row input hash the registry uses to detect source drift.

import { join } from 'node:path';
import type { FieldValue } from 'translation-harness';
import { hashInput } from 'translation-harness';
import type { TargetConfig } from './types.ts';
import { loadSheet } from './xlsx.ts';

export interface SourceRow {
  /** Worksheet row number - stable primary key across re-ingestion. */
  readonly rowNumber: number;
  readonly identifier: string;
  /** Every mapped field (translatable + passthrough), by key. */
  readonly source: Record<string, FieldValue>;
  /** Pre-existing target-language values (from `preTranslated`), by key. */
  readonly target?: Record<string, FieldValue>;
  /** True when the row arrives fully translated and should seed as `succeeded`. */
  readonly seedSucceeded: boolean;
  readonly inputHash: string;
}

/** Absolute path to a target's source workbook. */
export function sourceWorkbookPath(dataRoot: string, target: TargetConfig): string {
  return join(dataRoot, 'source', target.id, target.source.workbook);
}

/** Read and normalize every data row of a target's source workbook. */
export function ingestSource(dataRoot: string, target: TargetConfig): SourceRow[] {
  const spec = target.source;
  const path = sourceWorkbookPath(dataRoot, target);
  const loaded = loadSheet(path, spec.sheet);

  if (spec.dimensions?.rows && loaded.rowCount !== spec.dimensions.rows) {
    throw new Error(
      `[${target.id}] expected ${spec.dimensions.rows} rows, source has ${loaded.rowCount}`,
    );
  }
  if (spec.dimensions?.cols && loaded.columnCount < spec.dimensions.cols) {
    throw new Error(
      `[${target.id}] expected >= ${spec.dimensions.cols} columns, source has ${loaded.columnCount}`,
    );
  }

  const translatable = spec.fields.filter((f) => f.translate);
  const rows: SourceRow[] = [];
  for (let row = spec.headerRow + 1; row <= loaded.rowCount; row++) {
    const identifier = loaded.text(row, spec.identifierColumn);
    if (identifier === null) continue; // skip fully blank trailing rows

    const source: Record<string, FieldValue> = {};
    for (const field of spec.fields) {
      const value = loaded.text(row, field.sourceColumn);
      if (field.required && value === null) {
        throw new Error(
          `[${target.id}] row ${row} (${identifier}): required field '${field.key}' is blank`,
        );
      }
      source[field.key] = value;
    }

    let target_: Record<string, FieldValue> | undefined;
    let seedSucceeded = false;
    if (spec.preTranslated) {
      target_ = {};
      seedSucceeded = true;
      for (const field of translatable) {
        const col = spec.preTranslated[field.key];
        const provided = col ? loaded.text(row, col) : null;
        // Blank source => translation must be null; otherwise carry the value.
        const expected = source[field.key] === null ? null : provided;
        target_[field.key] = expected;
        if (source[field.key] !== null && expected === null) seedSucceeded = false;
      }
    }

    rows.push({
      rowNumber: row,
      identifier,
      source,
      target: target_,
      seedSucceeded,
      inputHash: hashInput(identifier, source),
    });
  }

  const ids = new Set<string>();
  for (const r of rows) {
    if (ids.has(r.identifier))
      throw new Error(`[${target.id}] duplicate identifier: ${r.identifier}`);
    ids.add(r.identifier);
  }
  return rows;
}
