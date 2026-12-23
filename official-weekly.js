// Weekly HQ services supplied by the ministry on 23 December 2026.
// Start times are Ghana time; no finishing times were supplied.
export const weeklyScheduleVersion = 1;
export const officialWeekly = [
  { day: 'Sunday', time: '8:00 AM', title: 'Sunday Morning Diplomatic Service', image: 'assets/images/FB_IMG_1790281497257.jpg' },
  { day: 'Sunday', time: '6:00 PM', title: 'Sunday Evening Prophetic Service', image: 'assets/images/FB_IMG_1790280315271.jpg' },
  { day: 'Tuesday', time: '6:00 PM', title: 'Tuesday Teaching Service', image: 'assets/images/FB_IMG_1790280284954.jpg' },
  { day: 'Friday', time: '6:00 PM', title: 'Friday Prophetic Service', image: 'assets/images/FB_IMG_1790281482379.jpg' },
].map(activity => ({ ...activity, startsOn: '2026-12-23', location: 'Prayer Army International HQ, Wa', description: '' }));

// Seed once, only if there is no existing schedule. Preserve every later
// admin edit, including deliberately clearing all weekly activities.
export function applyOfficialWeekly(settings) {
  if (settings.weeklyScheduleVersion >= weeklyScheduleVersion) return settings;
  if (settings.weekly != null && !Array.isArray(settings.weekly)) return settings;
  return {
    ...settings,
    weekly: settings.weekly?.length ? settings.weekly : officialWeekly.map(a => ({ ...a })),
    weeklyScheduleVersion
  };
}
export async function upgradeOfficialWeekly(read, write) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { settings, revision } = await read();
    const next = applyOfficialWeekly(settings);
    if (next === settings) return false;
    if (await write(next, revision)) return true;
  }
  return false;
}
