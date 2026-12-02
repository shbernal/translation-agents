import { defineConfig } from 'charcheck/config';

// Em dashes must not be authored into this project's code, docs, prompts, or the
// header and label strings it renders into workbooks. The one legitimate place for an
// em dash is inside translated content carried over from a source text, and that lives
// in .xlsx data, never in these text files.
//
// Built from the code point rather than written literally, so this file stays clean
// under its own rule.
const EM_DASH = String.fromCodePoint(0x2014);

const TEXT = '*.{ts,md,json,mjs,cjs,txt,yml,yaml}';

export default defineConfig({
  rules: [
    {
      id: 'no-em-dash',
      chars: [EM_DASH],
      message: 'Use a hyphen or restructure.',
      // The second pattern reaches dotted directories such as .github. charcheck does
      // not enter one unless a pattern names it, and the workflow files are authored
      // text like any other.
      include: [`**/${TEXT}`, `.*/**/${TEXT}`],
    },
  ],
  ignore: [
    '**/dist/**',
    // Ephemeral and git-ignored subtrees: model output and generated workbooks may
    // legitimately hold em dashes.
    'data/work/**',
    'data/output/**',
    // Vendored third-party text, the same category as node_modules. `npx skills add`
    // copies a SKILL.md out of a dependency and `npx skills update` overwrites it, so
    // editing one to satisfy this rule would be undone by the next update.
    '.claude/skills/**',
    '.agents/skills/**',
  ],
});
