interface Window {
  QueueSyncDesktop?: {
    notify: (title: string, body: string) => Promise<boolean>;
    notificationsSupported: () => Promise<boolean>;
    retry: () => Promise<boolean>;
    readOfflineCache: () => Promise<string | null>;
    writeOfflineCache: (snapshot: string) => Promise<boolean>;
    clearOfflineCache: () => Promise<boolean>;
    isDesktop: boolean;
    workspace: "merchant-operations";
  };
}
