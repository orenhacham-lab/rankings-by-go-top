/**
 * THE TWO FLAGS. Both default OFF; with both off the learning code performs zero reads and zero writes.
 *   LEARNING_RECORD_ENABLED    record actions and take measurements (writes ONLY the two learning tables).
 *   LEARNING_FEEDBACK_ENABLED  let measured outcomes change the ORDER of recommendations. Needs the first.
 */
export function isLearningRecordEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.LEARNING_RECORD_ENABLED === 'true'
}
export function isLearningFeedbackEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return isLearningRecordEnabled(env) && env.LEARNING_FEEDBACK_ENABLED === 'true'
}
