// Official statements supplied and approved by the ministry, 22 December 2026.
const previous = {
  "missionTitle": "To raise people of prayer, faith and spiritual purpose.",
  "missionText": "Prayer Army International exists to proclaim Jesus Christ, cultivate a life of prayer, teach God's Word, develop believers for purposeful Christian living, and equip people to serve their generation with faith, courage and love.",
  "visionTitle": "To raise generals who transform generations.",
  "visionText": "We envision a growing community of Spirit-filled believers who know God, walk in truth, pray with confidence, live with integrity and become a positive spiritual influence in their families, communities and nations."
};
export const officialFoundation = {
  "missionTitle": "Sharing the Good News",
  "missionText": "To be and to share the Good News of Jesus Christ, witnessing, loving and serving from our doorsteps “to the ends of the earth.” Acts 1:8.",
  "visionTitle": "A faithful, growing church",
  "visionText": "To be a faithful, growing church that demonstrates the true love of Christ, deep Christian spirituality and a passion for lost souls. Micah 6:8.",
  "confessionTitle": "Jesus Christ is Lord",
  "confessionText": "As members of this church, we confess that Jesus is the Christ, the Son of the Living God, and proclaim Him Lord and Saviour of the world. Colossians 4:2–18."
};

// Change only the exact provisional values (or absent values). Never overwrite
// later custom edits, other foundation fields, or unrelated site settings.
export function applyOfficialFoundation(settings) {
  const foundation = settings.foundation;
  if (foundation != null && (typeof foundation !== "object" || Array.isArray(foundation))) return settings;
  const next = { ...foundation };
  let changed = false;
  for (const [key, value] of Object.entries(officialFoundation)) {
    const current = next[key];
    if ((current == null || current === previous[key]) && current !== value) {
      next[key] = value; changed = true;
    }
  }
  return changed ? { ...settings, foundation: next } : settings;
}

// A revision-guarded write prevents replacing simultaneous admin edits.
export async function upgradeOfficialFoundation(read, write) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const {settings, revision} = await read();
    const next = applyOfficialFoundation(settings);
    if (next === settings) return false;
    if (await write(next, revision)) return true;
  }
  return false;
}
