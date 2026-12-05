/**
 * "Not a fit" on a scan/ranking idea (no stored row): dismissTopic writes it as REJECTED,
 * rejects a pending twin, deletes nothing; its route authenticates before it writes.
 * Run: npx tsx lib/content/strategy/__qa__/dismiss-board-idea.qa.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FakeAdmin } from '../../../__qa__/_fake-admin'
import { dismissTopic, topicIdeaFingerprint } from '../../recommendations/topic-idea-store'

let pass = 0, fail = 0
function check(name: string, cond: boolean) { if (cond) { pass++; console.log(`  ✓ ${name}`) } else { fail++; console.log(`  ✗ ${name}`) } }
const TITLE = '5 טיפים לבחירת חלונות אלומיניום לבית חדש'

async function main() {
  console.log('Dismissing a board idea')
  {
    const a = new FakeAdmin({ content_topic_ideas: [] })
    const ok = await dismissTopic(a as never, { projectId: 'p1', userId: 'u1', title: TITLE, keyword: null })
    const rows = a.tables.content_topic_ideas
    check('D1: a rejected row is stored with the owner and project', ok && rows.length === 1 && rows[0].status === 'rejected' && rows[0].user_id === 'u1' && rows[0].project_id === 'p1' && !!rows[0].rejected_at)
    check('D2: its fingerprint is the engine\'s, so the engine will not suggest it again', rows[0].fingerprint === topicIdeaFingerprint(null, TITLE))
    check('D3: it is never stored as pending', rows[0].status !== 'pending')
  }
  {
    const fp = topicIdeaFingerprint(null, TITLE)
    const a = new FakeAdmin({ content_topic_ideas: [
      { id: 'i1', project_id: 'p1', fingerprint: fp, status: 'pending', title: TITLE },
      { id: 'i2', project_id: 'p2', fingerprint: fp, status: 'pending', title: TITLE },
    ] })
    await dismissTopic(a as never, { projectId: 'p1', userId: 'u1', title: TITLE })
    const rows = a.tables.content_topic_ideas
    check('D4: a pending twin in the same project ends rejected, nothing deleted', rows.find((r) => r.id === 'i1')?.status === 'rejected' && rows.length === 2)
    check('D5: another project\'s idea is untouched', rows.find((r) => r.id === 'i2')?.status === 'pending')
    check('D6: an empty title writes nothing', (await dismissTopic(a as never, { projectId: 'p1', userId: 'u1', title: '  ' })) === false)
  }
  {
    const src = readFileSync(join(process.cwd(), 'app/api/content/automation/topic-ideas/dismiss/route.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const authFirst = (s: string) => s.indexOf('authContentProject(') > 0 && s.indexOf('authContentProject(') < s.indexOf('dismissTopic(')
    check('D7: the route authenticates the owner before it writes', authFirst(src))
    check('D7-MUT: a route that writes first fails D7', !authFirst('dismissTopic(1)\n' + src))
    check('D8: it never deletes', !/\.delete\(/.test(src) && !/\.delete\(/.test(readFileSync(join(process.cwd(), 'lib/content/recommendations/topic-idea-store.ts'), 'utf8').split('export async function dismissTopic')[1].split('export async function rejectIdeas')[0]))
  }
  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail > 0) process.exit(1)
}
main()

export {}
