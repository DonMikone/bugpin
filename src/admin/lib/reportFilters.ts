/**
 * Filters of the reports list live in the URL. The last used set is also kept in
 * localStorage per user, so opening the list without filters in the URL restores it.
 * The page number is not kept.
 */
export const REPORT_FILTER_KEYS = [
  'status',
  'priority',
  'projectId',
  'assignedTo',
  'source',
  'search',
] as const;

const STORAGE_KEY_PREFIX = 'bugpin:report-filters:';

/** Returns only the non-empty filter params, in a stable order. */
function pickReportFilters(params: URLSearchParams): URLSearchParams {
  const filters = new URLSearchParams();
  for (const key of REPORT_FILTER_KEYS) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  return filters;
}

export function hasReportFilters(params: URLSearchParams): boolean {
  return REPORT_FILTER_KEYS.some((key) => Boolean(params.get(key)));
}

export function readStoredReportFilters(userId: string): URLSearchParams {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PREFIX + userId);
    return pickReportFilters(new URLSearchParams(raw ?? ''));
  } catch {
    // localStorage may be unavailable (private mode); nothing to restore
    return new URLSearchParams();
  }
}

/** Saves the filter params of `params`; removes the entry when no filter is set. */
export function storeReportFilters(userId: string, params: URLSearchParams): void {
  const key = STORAGE_KEY_PREFIX + userId;
  const serialized = pickReportFilters(params).toString();
  try {
    if (serialized) {
      window.localStorage.setItem(key, serialized);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // localStorage may be unavailable (private mode, quota); the URL still holds the filters
  }
}
