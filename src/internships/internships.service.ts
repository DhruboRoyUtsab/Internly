import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Internship } from './entities/internship.entity.js';
import { CreateInternshipDto } from './dtos/create.internship.dto.js';
import { UpdateInternshipDto } from './dtos/update.internship.dto.js';
import { RecruitersService } from '../recruiters/recruiters.service.js';
import { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { UserRole } from '../common/enums/userRole.js';

@Injectable()
export class InternshipsService {
  constructor(
    @InjectRepository(Internship)
    private readonly repo: Repository<Internship>,
    private readonly recruitersService: RecruitersService,
  ) {}

  async getInternships(): Promise<Internship[]> {
    return await this.repo.find({
      order: { createdAt: 'DESC' },
    });
  }

  async getInternship(id: string): Promise<Internship> {
    const internship = await this.repo.findOne({ where: { id } });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }
    return internship;
  }

  async createInternship(userId: string, dto: CreateInternshipDto): Promise<Internship> {
    const recruiterProfile = await this.recruitersService.getRecruiterProfile(userId);
    if (!recruiterProfile) {
      throw new NotFoundException('Recruiter profile not found');
    }

    const internship = this.repo.create({
      ...dto,
      deadline: new Date(dto.deadline),
      recruiter: recruiterProfile,
    });
    return await this.repo.save(internship);
  }

  async updateInternship(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateInternshipDto,
  ): Promise<Internship | null> {
    const internship = await this.repo.findOne({
      where: { id },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }

    if (
      user.role !== UserRole.ADMIN &&
      internship.recruiter.userId !== user.id
    ) {
      throw new ForbiddenException('You can only update your own internships');
    }

    const { deadline, ...rest } = dto;
    const changes: Record<string, unknown> = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    );
    if (deadline !== undefined) {
      changes.deadline = new Date(deadline);
    }

    // An empty PATCH body would make TypeORM throw UpdateValuesMissingError (500).
    if (Object.keys(changes).length > 0) {
      await this.repo.update({ id }, changes);
    }

    return await this.repo.findOne({ where: { id } });
  }


  async deleteInternship(user: AuthenticatedUser, id: string): Promise<void> {
    const internship = await this.repo.findOne({
      where: { id },
      relations: { recruiter: true },
    });
    if (!internship) {
      throw new NotFoundException('Internship not found');
    }

    if (
      user.role !== UserRole.ADMIN &&
      internship.recruiter.userId !== user.id
    ) {
      throw new ForbiddenException('You can only delete your own internships');
    }

    await this.repo.delete({ id });
  }
}
