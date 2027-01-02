import { Injectable, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { RecruiterProfileEntities } from './entities/recruiter.profile.entities.js';
import { Users } from '../users/entity/user.entity.js';
import { RecruiterProfileDto } from './dtos/recruiter.profile.dto.js';
import { RecruiterImage } from './entities/recruiter-image.entity.js';
import { readProfileImage } from './profile-image.js';

@Injectable()
export class RecruitersService {
  constructor(
    @InjectRepository(RecruiterProfileEntities)
    private readonly recruiterRepo: Repository<RecruiterProfileEntities>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
    @InjectRepository(RecruiterImage)
    private readonly imageRepo: Repository<RecruiterImage>,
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

  async updateRecruiterProfile(userId: string, dto: RecruiterProfileDto) {
    const profile = await this.recruiterRepo.findOne({
        where: { userId },
        relations: { user: true },
    });

    if (!profile) {
        throw new NotFoundException('Recruiter profile not found for this user');
    }

    const { fullname, ImageUrl, ...profileData } = dto;

    if (fullname && profile.user) {
        await this.userRepo.update(profile.user.id, { fullName: fullname });
    }

    // The DTO field is `ImageUrl` but the entity property is `ImageURL`;
    // passing `ImageUrl` straight to update() made TypeORM throw (500).
    const cleanData = Object.fromEntries(
        Object.entries({ ...profileData, ImageURL: ImageUrl }).filter(
            ([, value]) => value !== undefined,
        ),
    );

    // A link, or no photo at all, replaces an uploaded one.
    if (ImageUrl !== undefined) {
        await this.imageRepo.delete({ recruiterProfileId: profile.id });
    }

    if (Object.keys(cleanData).length > 0) {
        await this.recruiterRepo.update(profile.id, cleanData);
    }

    return this.getRecruiterProfile(userId);
}

  /** Stores the photo and points the profile at it, replacing any earlier one. */
  async saveImage(userId: string, file: { buffer: Buffer } | undefined) {
    const image = readProfileImage(file);
    const profile = await this.requireProfile(userId);

    await this.recruiterRepo.manager.transaction(async (manager) => {
      await manager.delete(RecruiterImage, { recruiterProfileId: profile.id });
      const saved = await manager.save(
        manager.create(RecruiterImage, { ...image, recruiterProfileId: profile.id }),
      );
      await manager.update(RecruiterProfileEntities, profile.id, {
        ImageURL: `/public/recruiter-images/${saved.id}`,
      });
    });
    return this.getRecruiterProfile(userId);
  }

  async removeImage(userId: string) {
    const profile = await this.requireProfile(userId);
    await this.imageRepo.delete({ recruiterProfileId: profile.id });
    // TypeORM writes NULL; the entity types the column as a plain string.
    await this.recruiterRepo.update(profile.id, { ImageURL: null as unknown as string });
    return this.getRecruiterProfile(userId);
  }

  async getImage(id: string) {
    const image = await this.imageRepo.findOne({
      where: { id },
      select: { id: true, mimeType: true, size: true, data: true },
    });
    if (!image) {
      throw new NotFoundException('Photo not found');
    }
    return image;
  }

  private async requireProfile(userId: string): Promise<RecruiterProfileEntities> {
    const profile = await this.recruiterRepo.findOne({ where: { userId } });
    if (!profile) {
      throw new NotFoundException('Recruiter profile not found for this user');
    }
    return profile;
  }

}
