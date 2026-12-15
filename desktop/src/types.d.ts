interface Window {
  electronAPI: {
    dbRun(sql: string, params?: any[]): Promise<{ id: number; changes: number }>;
    dbGet(sql: string, params?: any[]): Promise<any>;
    dbAll(sql: string, params?: any[]): Promise<any[]>;
    getDbPath(): Promise<string>;
    getAppVersion(): Promise<string>;
    hashSecret(secret: string): Promise<{ salt: string; hash: string }>;
    verifySecret(opts: { secret: string; salt: string; hash: string }): Promise<boolean>;
    checkForUpdates(): Promise<{ supported: boolean; version?: string; reason?: string; error?: string }>;
    downloadUpdate(): Promise<boolean>;
    installUpdate(): Promise<void>;
    onUpdateStatus(callback: (payload: any) => void): () => void;
    saveBackupFile(opts: {
      defaultName: string;
      content: string;
      filters?: { name: string; extensions: string[] }[];
    }): Promise<{ canceled: boolean; filePath?: string }>;
    openBackupFile(): Promise<{ canceled: boolean; filePath?: string; content?: string }>;
    encryptBackup(opts: { plainText: string; password: string }): Promise<string>;
    decryptBackup(opts: { cipherText: string; password: string }): Promise<string>;
  };
}
