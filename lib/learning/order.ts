/**
 * Orders customer recommendation cards by this website's measured history. The same cards come out as went in
 * (a QA guard proves it); only their order changes, and only when LEARNING_FEEDBACK_ENABLED (and the record flag) are on.
 */
import type { createAdminClient } from '@/lib/supabase/admin'
import type { ClientRecommendation } from '@/lib/gsc/client-recommendations/types'
import { isLearningFeedbackEnabled } from './config'
import { reorder, type FeedbackHistory } from './feedback'
import { loadFeedbackHistory } from './store'

type Admin = ReturnType<typeof createAdminClient>
const TIER: Record<string, number> = { high: 0, good: 1, review: 2 }

export function orderCards(cards: readonly ClientRecommendation[], history: FeedbackHistory | null, now = Date.now()): ClientRecommendation[] {
  return reorder(cards, (c) => ({ strategyKey: c.category, targetUrl: c.affectedPage, tier: TIER[c.priority] ?? 1 }), history, now).items
}

export async function orderByLearning(admin: Admin, projectId: string, cards: ClientRecommendation[], env: Record<string, string | undefined> = process.env): Promise<ClientRecommendation[]> {
  if (!isLearningFeedbackEnabled(env) || cards.length < 2) return cards
  try {
    const history = await loadFeedbackHistory(admin, projectId)
    const ordered = orderCards(cards, history)
    return ordered.length === cards.length ? ordered : cards
  } catch {
    return cards
  }
}
