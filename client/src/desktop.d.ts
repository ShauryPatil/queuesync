interface Window {
  QueueSyncDesktop?: {
    notify: (eventId: string, title: string, body: string) => Promise<boolean>;
    notificationsSupported: () => Promise<boolean>;
    clearSession: () => Promise<boolean>;
    readSettings: () => Promise<{ desktopNotifications: boolean }>;
    writeSettings: (settings: { desktopNotifications: boolean }) => Promise<boolean>;
    retry: () => Promise<boolean>;
    readOfflineCache: () => Promise<string | null>;
    writeOfflineCache: (snapshot: string) => Promise<boolean>;
    clearOfflineCache: () => Promise<boolean>;
    setCacheAccount: (userId: string | null) => Promise<boolean>;
    isDesktop: boolean;
    workspace: "merchant-operations";
  };
}
