/**
 * Content automation — POST /api/content/automation/topic-ideas/dismiss
 *
 * "Not a fit" on a board idea that has no stored row (a topic from the seeding scan, a
 * ranking). It is stored as an already-rejected idea so it is not offered again.
 * Owner-gated. Creates/generates/publishes nothing, deletes nothing.
 *
 * Body: { projectId, title, keyword? }.
 */

import { authContentProject, isContentAutomationEnabled } from '@/lib/content/api-auth'
import { dismissTopic } from '@/lib/content/recommendations/topic-idea-store'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!isContentAutomationEnabled()) return Response.json({ error: 'Not found' }, { status: 404 })

  let body: { projectId?: unknown; title?: unknown; keyword?: unknown }
  try { body = await request.json() } catch { return Response.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const projectId = typeof body.projectId === 'string' ? body.projectId : null
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const keyword = typeof body.keyword === 'string' && body.keyword.trim() ? body.keyword.trim().slice(0, 200) : null

  const auth = await authContentProject(projectId)
  if ('error' in auth) return Response.json({ error: auth.error }, { status: auth.status })
  if (title.length < 2 || title.length > 300) return Response.json({ error: 'invalid_title' }, { status: 400 })

  const ok = await dismissTopic(auth.admin, { projectId: auth.project.id, userId: auth.user.id, title, keyword })
  return Response.json({ ok })
}
