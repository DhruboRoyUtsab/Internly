import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PremiumEntitlementService } from './premium-entitlement.service.js';
import { SubscriptionStatus } from '../common/enums/subscription-status.enum.js';
import { ForbiddenException } from '@nestjs/common';

describe('PremiumEntitlementService', () => {
  let service: PremiumEntitlementService;
  let mockRepository: any;

  beforeEach(() => {
    mockRepository = {
      find: vi.fn().mockResolvedValue([]),
    };
    service = new PremiumEntitlementService(mockRepository);
  });

  it('should return false if userId is not provided', async () => {
    const result = await service.isStudentPremium('');
    expect(result).toBe(false);
  });

  it('should return true when student has an active subscription', async () => {
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 15);

    mockRepository.find.mockResolvedValue([{
      id: 'sub-1',
      userId: 'user-123',
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: futureDate,
    }]);

    const result = await service.isStudentPremium('user-123');
    expect(result).toBe(true);
  });

  it('should return false when student has no subscription', async () => {
    mockRepository.find.mockResolvedValue([]);

    const result = await service.isStudentPremium('user-456');
    expect(result).toBe(false);
  });

  it('should throw ForbiddenException in assertPremium when student is not premium', async () => {
    mockRepository.find.mockResolvedValue([]);

    await expect(service.assertPremium('user-999')).rejects.toThrow(ForbiddenException);
  });
});
