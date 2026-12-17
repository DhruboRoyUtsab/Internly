import { Internship } from './entities/internship.entity.js';
import {
  InternshipVisibility,
  WorkMode,
} from './enums/internships.enum.js';

export enum PublicAccessTier {
  /** No bearer token sent. */
  GUEST = 'GUEST',
  /** Signed-in student without an active Premium subscription. */
  FREE = 'FREE',
  /** Student with an active Premium subscription. */
  PREMIUM = 'PREMIUM',
  /** Admin or recruiter: already has full internship access elsewhere. */
  STAFF = 'STAFF',
}

export interface PublicInternshipAccess {
  tier: PublicAccessTier;
  hasFullAccess: boolean;
  upgradeMessage: string | null;
}

/** Fields only Premium (or staff) viewers receive. */
export const PREMIUM_ONLY_FIELDS = [
  'description',
  'stipend',
  'openings',
  'skills',
  'recruiter',
] as const;

const DESCRIPTION_PREVIEW_LENGTH = 160;

export interface PublicInternshipPreview {
  id: string;
  title: string;
  companyName: string;
  location: string | null;
  workMode: WorkMode;
  duration: string | null;
  deadline: Date;
  visibility: InternshipVisibility;
  isPremiumExclusive: boolean;
  createdAt: Date;
  descriptionPreview: string;
  isLocked: true;
  lockedFields: readonly string[];
}

export interface PublicInternshipFull {
  id: string;
  title: string;
  companyName: string;
  location: string | null;
  workMode: WorkMode;
  duration: string | null;
  deadline: Date;
  visibility: InternshipVisibility;
  isPremiumExclusive: boolean;
  createdAt: Date;
  updatedAt: Date;
  description: string;
  stipend: number | null;
  openings: number;
  skills: string | null;
  recruiter: {
    fullName: string | null;
    bio: string | null;
    imageUrl: string | null;
  } | null;
  isLocked: false;
}

export type PublicInternshipView = PublicInternshipPreview | PublicInternshipFull;

export function buildAccess(tier: PublicAccessTier): PublicInternshipAccess {
  switch (tier) {
    case PublicAccessTier.PREMIUM:
    case PublicAccessTier.STAFF:
      return { tier, hasFullAccess: true, upgradeMessage: null };
    case PublicAccessTier.FREE:
      return {
        tier,
        hasFullAccess: false,
        upgradeMessage:
          'Upgrade to Premium to see the full description, stipend, openings, required skills and recruiter details.',
      };
    case PublicAccessTier.GUEST:
    default:
      return {
        tier: PublicAccessTier.GUEST,
        hasFullAccess: false,
        upgradeMessage:
          'Sign in as a student with an active Premium subscription to see the full description, stipend, openings, required skills and recruiter details.',
      };
  }
}

function previewText(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= DESCRIPTION_PREVIEW_LENGTH) {
    return normalized;
  }
  const cut = normalized.slice(0, DESCRIPTION_PREVIEW_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function toPublicView(
  internship: Internship,
  hasFullAccess: boolean,
): PublicInternshipView {
  const base = {
    id: internship.id,
    title: internship.title,
    companyName: internship.companyName,
    location: internship.location,
    workMode: internship.workMode,
    duration: internship.duration,
    deadline: internship.deadline,
    visibility: internship.visibility,
    isPremiumExclusive:
      internship.visibility === InternshipVisibility.PREMIUM_EXCLUSIVE,
    createdAt: internship.createdAt,
  };

  if (!hasFullAccess) {
    return {
      ...base,
      descriptionPreview: previewText(internship.description ?? ''),
      isLocked: true,
      lockedFields: PREMIUM_ONLY_FIELDS,
    };
  }

  const recruiter = internship.recruiter;
  return {
    ...base,
    updatedAt: internship.updatedAt,
    description: internship.description,
    // Postgres returns `numeric` columns as strings.
    stipend: internship.stipend == null ? null : Number(internship.stipend),
    openings: internship.openings,
    skills: internship.skills,
    recruiter: recruiter
      ? {
          fullName: recruiter.user?.fullName ?? null,
          bio: recruiter.bio ?? null,
          imageUrl: recruiter.ImageURL ?? null,
        }
      : null,
    isLocked: false,
  };
}
