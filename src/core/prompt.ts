// Where a target's domain prompt lives on disk.
//
// This is the whole of the model contract that stays in this repo. The library
// takes prompt text and builds the payload, the field list and the output
// schema from a job's field specs; resolving a path inside a target directory
// is this project's layout, and a library that read files from a directory it
// was handed would have quietly taken ownership of it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Read a target's domain prompt template from its target directory. */
export function loadPromptTemplate(targetDir: string, promptPath: string): string {
  return readFileSync(join(targetDir, promptPath), 'utf8');
}
