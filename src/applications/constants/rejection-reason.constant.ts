/**
 * Why a recruiter rejected an application. The student sees the text in the email; the
 * website has the same list with a next step for each one.
 */
export const REJECTION_REASONS = {
  MISSING_SKILL: 'Missing a skill',
  LESS_EXPERIENCE: 'Others had more experience',
  POSITION_FILLED: 'Position filled',
  NOT_AVAILABLE: 'Dates or hours do not fit',
  STUDY_MISMATCH: 'Study program or year does not fit',
  UNCLEAR_APPLICATION: 'Application too short or unclear',
  OTHER: 'Another reason',
} as const;

export type RejectionReason = keyof typeof REJECTION_REASONS;
