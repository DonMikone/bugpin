import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasReportFilters,
  readStoredReportFilters,
  storeReportFilters,
} from '../../lib/reportFilters';

describe('reportFilters', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stores only filter params, without page or empty values', () => {
    storeReportFilters(
      'user-1',
      new URLSearchParams('page=3&status=open&priority=&search=login%20bug&foo=bar')
    );

    expect(localStorage.getItem('bugpin:report-filters:user-1')).toBe(
      'status=open&search=login+bug'
    );
    expect(readStoredReportFilters('user-1').get('search')).toBe('login bug');
  });

  it('keeps filters separate per user', () => {
    storeReportFilters('user-1', new URLSearchParams('status=open'));

    expect(readStoredReportFilters('user-2').toString()).toBe('');
  });

  it('removes the stored entry when no filter is set', () => {
    storeReportFilters('user-1', new URLSearchParams('status=open'));
    storeReportFilters('user-1', new URLSearchParams('page=2'));

    expect(localStorage.getItem('bugpin:report-filters:user-1')).toBeNull();
  });

  it('drops unknown keys from a tampered entry', () => {
    localStorage.setItem('bugpin:report-filters:user-1', 'source=manual&page=9&evil=1');

    expect(readStoredReportFilters('user-1').toString()).toBe('source=manual');
  });

  it('treats unavailable storage as having nothing stored', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() => storeReportFilters('user-1', new URLSearchParams('status=open'))).not.toThrow();
    expect(readStoredReportFilters('user-1').toString()).toBe('');
  });

  it('detects whether any filter is set', () => {
    expect(hasReportFilters(new URLSearchParams('page=2'))).toBe(false);
    expect(hasReportFilters(new URLSearchParams('status='))).toBe(false);
    expect(hasReportFilters(new URLSearchParams('assignedTo=__unassigned__'))).toBe(true);
  });
});
