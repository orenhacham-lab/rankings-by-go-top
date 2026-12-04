/**
 * QA — .github/workflows/supabase-backup.yml.
 * Proved (by reading the file): the schedule and the manual trigger exist, both secrets are
 * read through `env` (never inlined in a script), the dump is ENCRYPTED before the artifact
 * step stores it, no step prints a secret or traces commands, the size warning line is 400 MB,
 * and the large Search Console table's data is excluded. NOT proved: that a run succeeds
 * against the real database (that needs the two repository secrets).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; process.stdout.write(`  PASS ${name}\n`) } else { failed++; process.stdout.write(`  FAIL ${name}${detail ? ` — ${detail}` : ''}\n`) }
}
const strip = (s: string) => s.replace(/^\s*#.*$/gm, '')
const SRC = readFileSync(join(process.cwd(), '.github/workflows/supabase-backup.yml'), 'utf8')

function verdicts(raw: string) {
  const s = strip(raw)
  const iEncrypt = s.indexOf('--symmetric')
  const iUpload = s.indexOf('actions/upload-artifact')
  return {
    schedule: /schedule:\s*\n\s*-\s*cron:/.test(s) && /workflow_dispatch:/.test(s),
    secretsViaEnv: /PGURL:\s*\$\{\{\s*secrets\.SUPABASE_DB_URL\s*\}\}/.test(s) && /BACKUP_PASSPHRASE:\s*\$\{\{\s*secrets\.BACKUP_PASSPHRASE\s*\}\}/.test(s)
      && (s.match(/secrets\./g) ?? []).length === 2,
    encryptedBeforeUpload: iEncrypt > -1 && iUpload > -1 && iEncrypt < iUpload && /path:\s*backup\.tar\.gz\.gpg/.test(s),
    nothingPrinted: !/set\s+-x/.test(s) && !/echo[^\n]*\$\{?(PGURL|BACKUP_PASSPHRASE)/.test(s) && !/cat\s+dump/.test(s),
    warnAt400: /-gt\s+400\b/.test(s),
    gscDataExcluded: /--exclude-table-data=public\.gsc_query_page_metrics/.test(s),
    pinnedRetention: /retention-days:\s*30/.test(s),
  }
}

const base = verdicts(SRC)
check('A1 daily schedule and manual trigger', base.schedule)
check('A2 both secrets only through env, nothing else uses secrets', base.secretsViaEnv)
check('A3 encrypted before the artifact step, and only the .gpg is stored', base.encryptedBeforeUpload)
check('A4 no step traces commands or prints a secret or a dump', base.nothingPrinted)
check('A5 size warning at 400 MB', base.warnAt400)
check('A6 the large re-fetchable table data is excluded', base.gscDataExcluded)
check('A7 30-day retention', base.pinnedRetention)

// Mutation controls: break the file on purpose and show each guard fails.
const mut = (from: RegExp | string, to: string) => verdicts(SRC.replace(from, to))
check('M1 mutation: no encryption step is caught', !mut('--symmetric', '--armor-noop').encryptedBeforeUpload)
check('M2 mutation: tracing on is caught', !verdicts(SRC.replace('mkdir -p dump', 'set -x\n          mkdir -p dump')).nothingPrinted)
check('M3 mutation: secret inlined in a script is caught', !verdicts(SRC.replace('mkdir -p dump', 'echo ${{ secrets.SUPABASE_DB_URL }}\n          mkdir -p dump')).secretsViaEnv)
check('M4 mutation: threshold raised is caught', !mut('-gt 400', '-gt 480').warnAt400)

process.stdout.write(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed ? 1 : 0)
export {}
