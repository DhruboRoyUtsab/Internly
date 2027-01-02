import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { Application } from './entities/application.entity.js';
import { ApplicationStatusHistory } from './entities/application-status-history.entity.js';
import { ResumeFile } from './entities/resume-file.entity.js';
import { CreateApplicationDto } from './dto/create-application.dto.js';
import { UpdateApplicationStatusDto } from './dto/update-application-status.dto.js';
import { ApplicationQueryDto } from './dto/application-query.dto.js';
import { Internship } from '../internships/entities/internship.entity.js';
import { InternshipVisibility } from '../internships/enums/internships.enum.js';
import { PremiumEntitlementService } from '../subscriptions/premium-entitlement.service.js';
import { StudentProfiles } from '../student-profile/entity/student-profile.entity.js';
import { StudentVerifications } from '../student-verification/entity/student-verification.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { AlertPreferencesService } from '../alert-preferences/alert-preferences.service.js';
import { EmailIntegrationService } from '../email-integration/email-integration.service.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { APPLICATION_STATUS_TRANSITIONS } from './constants/application-status.constant.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { DocumentFile } from '../student-verification/document-file.js';
import {
  APPLICANT_SUMMARY,
  APPLICATION_FIELDS,
  INTERNSHIP_SUMMARY,
} from './application.select.js';

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectRepository(Application)
    private readonly applicationsRepository: Repository<Application>,
    @InjectRepository(ApplicationStatusHistory)
    private readonly statusHistoryRepository: Repository<ApplicationStatusHistory>,
    @InjectRepository(ResumeFile)
    private readonly resumeFilesRepository: Repository<ResumeFile>,
    @InjectRepository(Internship)
    private readonly internshipsRepository: Repository<Internship>,
    @InjectRepository(StudentProfiles)
    private readonly studentProfilesRepository: Repository<StudentProfiles>,
    @InjectRepository(StudentVerifications)
    private readonly verificationsRepository: Repository<StudentVerifications>,
    @InjectRepository(Notification)
    private readonly notificationsRepository: Repository<Notification>,
    private readonly dataSource: DataSource,
    private readonly alertPreferences: AlertPreferencesService,
    private readonly emailIntegrationService: EmailIntegrationService,
    private readonly entitlementService: PremiumEntitlementService,
  ) {}

  async submitApplication(
    user: AuthenticatedUser,
    internshipId: string,
    dto: CreateApplicationDto,
    resume: DocumentFile | null,
  ) {
    const profile = await this.studentProfilesRepository.findOne({
      where: { userId: user.id },
      relations: { user: true },
    });
    if (!profile) {
      throw new ForbiddenException(
        'You must create your student profile before applying.',
      );
    }

    const verification = await this.verificationsRepository.findOne({
      where: { userId: user.id },
    });
    if (!verification || verification.status !== 'APPROVED') {
      throw new ForbiddenException(
        'Your student account is not verified yet. You cannot apply for internships.',
      );
    }

    const internship = await this.internshipsRepository.findOne({
      where: { id: internshipId },
      relations: { recruiter: { user: true } },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found.');
    }
    const { recruiter } = internship;
    // `user` is missing when the account is hidden.
    const recruiterGone =
      recruiter &&
      (recruiter.user?.status !== 'ACTIVE' || recruiter.user.role !== UserRole.RECRUITER);
    if (internship.status !== 'ACTIVE' || recruiterGone) {
      throw new ConflictException(
        'This internship is not accepting applications.',
      );
    }
    if (new Date(internship.deadline).getTime() < Date.now()) {
      throw new ConflictException('The application deadline has passed.');
    }

    if (
      internship.visibility === InternshipVisibility.PREMIUM_EXCLUSIVE &&
      !(await this.entitlementService.isStudentPremium(user.id))
    ) {
      throw new ForbiddenException(
        'This internship is exclusive to students with an active Premium subscription.',
      );
    }

    const existing = await this.applicationsRepository.findOne({
      where: { studentProfileId: profile.id, internshipId },
    });
    if (existing) {
      throw new ConflictException(
        'You have already applied to this internship.',
      );
    }

    const channels = await this.studentChannels(profile.id);
    const studentName = profile.user?.fullName ?? user.email;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Together with the application, so a refused one leaves no file behind.
      const resumeFile = resume
        ? await queryRunner.manager.save(
            ResumeFile,
            queryRunner.manager.create(ResumeFile, {
              ...resume,
              studentProfileId: profile.id,
            }),
          )
        : null;

      const application = await queryRunner.manager.save(
        Application,
        queryRunner.manager.create(Application, {
          studentProfileId: profile.id,
          internshipId,
          coverLetterText: dto.coverLetterText,
          resumeFileId: resumeFile?.id ?? null,
        }),
      );

      await queryRunner.manager.save(
        ApplicationStatusHistory,
        queryRunner.manager.create(ApplicationStatusHistory, {
          applicationId: application.id,
          fromStatus: null,
          toStatus: 'APPLIED',
        }),
      );

      if (channels.inApp) {
        await queryRunner.manager.save(
          Notification,
          queryRunner.manager.create(Notification, {
            recipientUserId: user.id,
            type: 'APPLICATION_SUBMITTED',
            title: 'Application Submitted',
            message: `Your application for "${internship.title}" at ${internship.companyName} was submitted successfully.`,
            relatedEntityId: application.id,
          }),
        );
      }

      // In the app only. Alert preferences are for students, so this is always sent.
      if (internship.recruiter?.userId) {
        await queryRunner.manager.save(
          Notification,
          queryRunner.manager.create(Notification, {
            recipientUserId: internship.recruiter.userId,
            type: 'APPLICATION_RECEIVED',
            title: 'New applicant',
            message: `${studentName} applied to "${internship.title}".`,
            relatedEntityId: application.id,
          }),
        );
      }

      await queryRunner.commitTransaction();

      if (channels.email) {
        void this.emailIntegrationService.sendApplicationSubmittedEmail(
          user.email,
          {
            studentName,
            applicationId: application.id,
            internshipTitle: internship.title,
            companyName: internship.companyName,
          },
        );
      }

      return application;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async findStudentApplications(
    user: AuthenticatedUser,
    query: ApplicationQueryDto,
  ) {
    const profile = await this.studentProfilesRepository.findOne({
      where: { userId: user.id },
    });
    if (!profile) {
      throw new ForbiddenException(
        'You must create your student profile first.',
      );
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const [items, total] = await this.applicationsRepository.findAndCount({
      select: { ...APPLICATION_FIELDS, internship: INTERNSHIP_SUMMARY },
      relations: { internship: true, resumeFile: true },
      where: {
        studentProfileId: profile.id,
        ...(query.status ? { status: query.status } : {}),
      },
      order: { appliedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findInternshipApplications(
    user: AuthenticatedUser,
    internshipId: string,
    query: ApplicationQueryDto,
  ) {
    if (user.role !== UserRole.ADMIN) {
      const internship = await this.internshipsRepository.findOne({
        where: { id: internshipId },
        relations: { recruiter: true },
      });
      if (!internship) {
        throw new NotFoundException('Internship not found.');
      }
      if (internship.recruiter?.userId !== user.id) {
        throw new ForbiddenException(
          'You can only view applicants for your own internships.',
        );
      }
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const [items, total] = await this.applicationsRepository.findAndCount({
      select: { ...APPLICATION_FIELDS, studentProfile: APPLICANT_SUMMARY },
      relations: { studentProfile: { user: true }, resumeFile: true },
      where: {
        internshipId,
        ...(query.status ? { status: query.status } : {}),
      },
      order: { appliedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async updateStatus(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateApplicationStatusDto,
  ) {
    const application = await this.applicationsRepository.findOne({
      where: { id },
    });
    if (!application) {
      throw new NotFoundException('Application not found.');
    }

    const internship = await this.internshipsRepository.findOne({
      where: { id: application.internshipId },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found.');
    }
    if (internship.recruiter?.userId !== user.id) {
      throw new ForbiddenException(
        'You can only manage applications for your own internships.',
      );
    }

    const previousStatus = application.status;
    const allowedStatuses =
      APPLICATION_STATUS_TRANSITIONS[previousStatus] ?? [];
    if (!allowedStatuses.includes(dto.status)) {
      throw new ConflictException(
        `Illegal status transition: ${previousStatus} to ${dto.status}.`,
      );
    }

    const reason = dto.status === 'REJECTED' ? dto.reason : undefined;
    if (dto.status === 'REJECTED' && !reason) {
      throw new BadRequestException('Choose a reason for the rejection.');
    }
    if (reason === 'OTHER' && !dto.note?.trim()) {
      throw new BadRequestException('Explain the other reason in the note.');
    }

    const studentProfile = await this.studentProfilesRepository.findOne({
      where: { id: application.studentProfileId },
      relations: { user: true },
    });
    const channels = await this.studentChannels(application.studentProfileId);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Only from the status that was checked above: of two changes at the same moment,
      // the second finds no row.
      const { affected } = await queryRunner.manager.update(
        Application,
        { id, status: previousStatus },
        { status: dto.status },
      );
      if (!affected) {
        throw new ConflictException(
          'The status was changed in the meantime. Reload the application and try again.',
        );
      }
      application.status = dto.status;

      await queryRunner.manager.save(
        ApplicationStatusHistory,
        queryRunner.manager.create(ApplicationStatusHistory, {
          applicationId: application.id,
          fromStatus: previousStatus,
          toStatus: dto.status,
          note: dto.note ?? null,
          reason: reason ?? null,
        }),
      );

      if (studentProfile && channels.inApp) {
        await queryRunner.manager.save(
          Notification,
          queryRunner.manager.create(Notification, {
            recipientUserId: studentProfile.userId,
            type: 'APPLICATION_STATUS_UPDATED',
            title: 'Application Status Updated',
            message: `Your application for "${internship.title}" at ${internship.companyName} is now ${dto.status}.`,
            relatedEntityId: application.id,
          }),
        );
      }

      await queryRunner.commitTransaction();

      if (studentProfile?.user && channels.email) {
        void this.emailIntegrationService.sendApplicationStatusUpdatedEmail(
          studentProfile.user.email,
          {
            studentName: studentProfile.user.fullName,
            internshipTitle: internship.title,
            companyName: internship.companyName,
            newStatus: dto.status,
            note: dto.note,
            reason,
          },
        );
      }

      return application;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  private async studentChannels(studentProfileId: string) {
    const channels = await this.alertPreferences.channelsFor(
      [studentProfileId],
      'applicationUpdates',
    );
    return channels.get(studentProfileId)!;
  }

  private async findApplicationForViewer(user: AuthenticatedUser, id: string) {
    const application = await this.applicationsRepository.findOne({
      where: { id },
    });
    if (!application) {
      throw new NotFoundException('Application not found.');
    }

    if (user.role === UserRole.ADMIN) {
      return application;
    }

    // Before the internship is looked up, because students keep their applications
    // when it is deleted.
    if (user.role !== UserRole.RECRUITER) {
      const profile = await this.studentProfilesRepository.findOne({
        where: { userId: user.id },
      });
      if (!profile || application.studentProfileId !== profile.id) {
        throw new ForbiddenException('You can only view your own applications.');
      }
      return application;
    }

    const internship = await this.internshipsRepository.findOne({
      where: { id: application.internshipId },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found.');
    }

    if (internship.recruiter?.userId !== user.id) {
      throw new ForbiddenException(
        'You can only view applications for your own internships.',
      );
    }
    return application;
  }

  async findApplicationDetail(user: AuthenticatedUser, id: string) {
    await this.findApplicationForViewer(user, id);

    return this.applicationsRepository.findOneOrFail({
      select: {
        ...APPLICATION_FIELDS,
        internship: INTERNSHIP_SUMMARY,
        studentProfile: APPLICANT_SUMMARY,
      },
      relations: {
        internship: true,
        studentProfile: { user: true },
        resumeFile: true,
      },
      where: { id },
    });
  }

  /** The resume itself, for everyone who may see the application. */
  async getResume(user: AuthenticatedUser, id: string): Promise<DocumentFile> {
    const { resumeFileId } = await this.findApplicationForViewer(user, id);
    const resume =
      resumeFileId &&
      (await this.resumeFilesRepository.findOne({
        select: { id: true, fileName: true, mimeType: true, size: true, data: true },
        where: { id: resumeFileId },
      }));
    if (!resume) {
      throw new NotFoundException('This application has no resume.');
    }
    return resume;
  }

  async findApplicationHistory(user: AuthenticatedUser, id: string) {
    const application = await this.findApplicationForViewer(user, id);

    return this.statusHistoryRepository.find({
      where: { applicationId: application.id },
      order: { createdAt: 'ASC' },
    });
  }
}
