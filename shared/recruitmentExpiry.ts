/** Japanese calendar months, preserving time and clamping month-end dates. */
export function recruitmentExpiry(start = new Date(), months = 2) {
  const end = new Date(start.getTime() + 9 * 3600000);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, last));
  return new Date(end.getTime() - 9 * 3600000);
}
