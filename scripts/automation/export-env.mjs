// Reads the production variables pulled by `vercel env pull` and hands them to
// the rest of the job through $GITHUB_ENV. The repository is public, so every
// value is registered as a secret (::add-mask::) BEFORE it can reach a log.
import { readFileSync, appendFileSync } from 'node:fs'

const [file] = process.argv.slice(2)
const out = process.env.GITHUB_ENV
if (!file || !out) throw new Error('usage: export-env.mjs <env-file> (with GITHUB_ENV set)')

let count = 0
for (const raw of readFileSync(file, 'utf8').split('\n')) {
  const line = raw.trim()
  if (!line || line.startsWith('#')) continue
  const eq = line.indexOf('=')
  if (eq < 1) continue
  const key = line.slice(0, eq)
  let value = line.slice(eq + 1)
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || value === '') continue
  // Short values (flags such as "true", numbers) are not secrets, and masking them would blank
  // every occurrence of the same characters in the log.
  for (const part of value.split('\n')) if (part.length >= 8) console.log(`::add-mask::${part}`)
  appendFileSync(out, `${key}<<__GT_EOF__\n${value}\n__GT_EOF__\n`)
  count++
}
console.log(`exported ${count} variables (values masked)`)
