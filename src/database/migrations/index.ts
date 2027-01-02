import { RotateRefreshTokens1798899972301 } from './1798899972301-RotateRefreshTokens.js';
import { CorrectPlanDescription1798898400000 } from './1798898400000-CorrectPlanDescription.js';
import { AddRecruiterImages1798646592248 } from './1798646592248-AddRecruiterImages.js';
import { AddResumeFiles1798554093274 } from './1798554093274-AddResumeFiles.js';
import { InitialSchema1798552001071 } from './1798552001071-InitialSchema.js';

/** Every migration, oldest first. `npm run migration:generate` adds new ones here. */
export const migrations = [InitialSchema1798552001071, AddResumeFiles1798554093274, AddRecruiterImages1798646592248, CorrectPlanDescription1798898400000, RotateRefreshTokens1798899972301];
