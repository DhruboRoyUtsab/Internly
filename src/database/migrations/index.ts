import { AddRejectionReason1798815262127 } from './1798815262127-AddRejectionReason.js';
import { AddApplicationRemindedAt1798732483605 } from './1798732483605-AddApplicationRemindedAt.js';
import { AddRecruiterImages1798646592248 } from './1798646592248-AddRecruiterImages.js';
import { AddResumeFiles1798554093274 } from './1798554093274-AddResumeFiles.js';
import { InitialSchema1798552001071 } from './1798552001071-InitialSchema.js';

/** Every migration, oldest first. `npm run migration:generate` adds new ones here. */
export const migrations = [
  InitialSchema1798552001071,
  AddResumeFiles1798554093274,
  AddRecruiterImages1798646592248,
  AddApplicationRemindedAt1798732483605,
  AddRejectionReason1798815262127,
];
