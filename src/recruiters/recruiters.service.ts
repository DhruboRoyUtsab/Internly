import { Injectable, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { RecruiterProfileEntities } from './entities/recruiter.profile.entities.js';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileDto } from './dtos/recruiter.profile.dto.js';

@Injectable()
export class RecruitersService {
  constructor(
    @InjectRepository(RecruiterProfileEntities)
    private readonly recruiterRepo: Repository<RecruiterProfileEntities>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
  ) {}


  async getRecruiterProfile(
    userId: string,
  ): Promise<RecruiterProfileEntities | null> {
    const profile = await this.recruiterRepo.findOne({
      where: { userId: userId },
      relations: { user: true },
    });
    return profile;
  }

   async updateRecruiterProfile(userId: string, dto: { fullname?: string } & RecruiterProfileDto) {
    const profile = await this.recruiterRepo.findOne({
        where: { userId },
        relations: { user: true },
    });

    if (!profile) {
        throw new NotFoundException('Recruiter profile not found for this user');
    }

    const { fullname, ...profileData } = dto;

    if (fullname && profile.user) {
        await this.userRepo.update(profile.user.id, { fullName: fullname });
    }

    const cleanData = Object.fromEntries(
        Object.entries(profileData).filter(([_, value]) => value !== undefined)
    );

    if (Object.keys(cleanData).length > 0) {
        await this.recruiterRepo.update(profile.id, cleanData);
    }

    return this.getRecruiterProfile(userId);
}


}
