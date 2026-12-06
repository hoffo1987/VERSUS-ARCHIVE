#!/usr/bin/env node
/**
 * Safely install a choreography draft into src/ while the dev server is running.
 *   node scripts/fx-install.cjs <draft.ts> <dest.ts>
 * A syntax error in any entrance module breaks the whole FX lab (every module is statically
 * imported), so the draft is parsed first and only copied into place when it is syntactically valid.
 * Exit 1 with the diagnostics otherwise.
 */
const fs = require('node:fs');
const ts = require('typescript');

const [draft, dest] = process.argv.slice(2);
if (!draft || !dest) {
  console.error('usage: fx-install.cjs <draft.ts> <dest.ts>');
  process.exit(2);
}
const src = fs.readFileSync(draft, 'utf8');
const out = ts.transpileModule(src, {
  reportDiagnostics: true,
  fileName: dest,
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const diags = (out.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
if (diags.length) {
  for (const d of diags) {
    const { line, character } = d.file ? d.file.getLineAndCharacterOfPosition(d.start ?? 0) : { line: 0, character: 0 };
    console.error(`${dest}:${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  }
  process.exit(1);
}
fs.writeFileSync(dest, src);
console.log(`installed ${dest}`);
