function cacheSnapshotMatchesAccount(rawSnapshot, accountId, maxBytes) {
  if (typeof rawSnapshot !== "string" || typeof accountId !== "string" || !accountId || Buffer.byteLength(rawSnapshot, "utf8") > maxBytes) return false;
  try {
    const snapshot = JSON.parse(rawSnapshot);
    return snapshot?.version === 1 && snapshot.userId === accountId && Number.isFinite(snapshot.savedAt) && snapshot.state !== null && typeof snapshot.state === "object";
  } catch {
    return false;
  }
}

module.exports = { cacheSnapshotMatchesAccount };
