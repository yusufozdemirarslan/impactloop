// Every question the evaluations ask (FR-25's routing, decline and causal sets in scripts/eval.ts, and eval:loopy's two
// sets), for tests that fixed rules never take one of them from the model (P4, A3). The eval script builds its sets from
// the data, so its question templates are read from its source with each ${...} filled by a team id.
import { readFileSync } from 'node:fs'

export function evalQuestions(): string[] {
  const script = readFileSync('scripts/eval.ts', 'utf8')
  const sets = script.slice(script.indexOf('// ---------------- question sets'), script.indexOf('// ---------------- run'))
  const literals = [...sets.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\\n]|\\.)*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, 'C'))
  const fromScript = literals.filter((q) => /[?.]$/.test(q) && q.split(' ').length > 2)
  const fromJson = ['tests/eval/loopy-questions.json', 'tests/eval/loopy-actions.json'].flatMap((f) => (JSON.parse(readFileSync(f, 'utf8')) as { question: string }[]).map((c) => c.question))
  return [...new Set([...fromScript, ...fromJson])]
}
