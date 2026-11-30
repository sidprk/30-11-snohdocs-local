function isSimilarMetadata(newMeta = {}, oldMeta = {}) {
  if (!newMeta || !oldMeta) return false;

  const newKeys = Object.keys(newMeta);
  const oldKeys = Object.keys(oldMeta);

  if (!newKeys.length || !oldKeys.length) return false;

  let matchCount = 0;

  for (const key of newKeys) {
    if (
      oldMeta[key] &&
      String(oldMeta[key]).toLowerCase() ===
        String(newMeta[key]).toLowerCase()
    ) {
      matchCount++;
    }
  }

  // 2 ya zyada matching fields → SAME DOCUMENT
  return matchCount >= 1;
}

module.exports = { isSimilarMetadata };
