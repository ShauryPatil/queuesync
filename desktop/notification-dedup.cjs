function createNotificationDeduper(maxEntries = 256) {
  let activeAccountId = null;
  const seen = new Set();
  return {
    setAccount(accountId) {
      activeAccountId = typeof accountId === "string" ? accountId : null;
    },
    markSeen(accountId, eventId) {
      if (!accountId || accountId !== activeAccountId || !eventId) return false;
      const key = `${accountId}:${eventId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      if (seen.size > maxEntries) seen.delete(seen.values().next().value);
      return true;
    },
  };
}

module.exports = { createNotificationDeduper };
