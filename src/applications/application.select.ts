import type { FindOptionsSelect } from 'typeorm';
import type { Internship } from '../internships/entities/internship.entity.js';
import type { Application } from './entities/application.entity.js';

/**
 * What a list or card shows about an internship. Description, stipend, openings and
 * skills are left out on purpose: only Premium students may see those.
 */
export const INTERNSHIP_SUMMARY = {
  id: true,
  title: true,
  companyName: true,
  location: true,
  workMode: true,
  duration: true,
  status: true,
  visibility: true,
  deadline: true,
} satisfies FindOptionsSelect<Internship>;

export const APPLICATION_FIELDS = {
  id: true,
  studentProfileId: true,
  internshipId: true,
  coverLetterText: true,
  resumeFileId: true,
  status: true,
  appliedAt: true,
  createdAt: true,
  updatedAt: true,
  resumeFile: { id: true, fileName: true, mimeType: true, size: true },
} satisfies FindOptionsSelect<Application>;

/** Only for the student, the recruiter who posted the internship, and admins. */
export const APPLICANT_SUMMARY = {
  id: true,
  userId: true,
  institution: true,
  degreeProgram: true,
  department: true,
  studyYear: true,
  graduationYear: true,
  skills: true,
  portfolioUrl: true,
  user: { id: true, fullName: true, email: true },
} satisfies FindOptionsSelect<Application>['studentProfile'];
