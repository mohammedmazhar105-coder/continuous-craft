import { describe, expect, it } from 'vitest';
import { adminTabFromPath, reviewIdFromPath } from './consoleNavigation.js';

describe('admin console notification destinations', () => {
  it('opens the review moderation page linked from review notifications', () => {
    expect(adminTabFromPath('/admin/reviews/review-123')).toBe('reviews');
    expect(reviewIdFromPath('/admin/reviews/review-123')).toBe('review-123');
  });

  it('keeps existing admin paths on their usual tab', () => {
    expect(adminTabFromPath('/admin/issues')).toBe('overview');
    expect(reviewIdFromPath('/admin/issues')).toBe('');
  });
});
