import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { LyricSearchCandidate, LyricsPayload, Track, UserData } from '../types';
import { ToneDialNative, IS_CAPACITOR_NATIVE } from './toneDialNative';
import { trackHash } from './sha1';

const PREF_KEY = 'tonedial_drive_auth_v1';
const LOCAL_DATA_DIR = 'tonedial_data';
const REDIRECT_URI = 'com.tonedial.mobile:/oauth2redirect';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

export interface DriveAuthState {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userEmail: string;
  displayName: string;
}

export interface OfflineSyncProgress {
  active: boolean;
  done: number;
  total: number;
  currentFile: string;
  offlineCount: number;
  offlineBytes: number;
  error: string | null;
}

export interface MobileDriveSnapshot {
  connected: boolean;
  clientId: string;
  userEmail: string;
  displayName: string;
  syncing: boolean;
  musicFolderFound: boolean;
  dataFolderFound: boolean;
  driveTrackCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  offline: OfflineSyncProgress;
}

const DEFAULT_USER_DATA: UserData = {
  version: 1,
  favorites: [],
  playlists: [],
  playCounts: {},
  recent: [],
  lyricOffsets: {}
};

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const rand = new Uint8Array(48);
  crypto.getRandomValues(rand);
  const verifier = base64UrlEncode(rand);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

function parseFilenameParts(filename: string): {
  prefix: string;
  isFeaturedArtist: boolean;
  titleFromName: string;
} {
  const base = filename.replace(/\.mp3$/i, '');
  const m = base.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (!m) {
    return { prefix: 'OTHER', isFeaturedArtist: false, titleFromName: base.trim() };
  }
  const prefix = m[1].trim();
  const titleFromName = m[2].trim();
  const genericTags = new Set([
    'VIE', 'ENG', 'JAPAN', 'KOREA', 'CHINA', 'CHILL', 'THAI', 'FRENCH',
    'RUSSIA', 'SPAIN', 'SPANISH', 'POR', 'PHI', 'OTHER'
  ]);
  const isFeaturedArtist = !genericTags.has(prefix.toUpperCase());
  return { prefix, isFeaturedArtist, titleFromName };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

class GoogleDriveMobileService {
  private auth: DriveAuthState = {
    clientId: (import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID as string) || '',
    accessToken: '',
    refreshToken: '',
    expiresAt: 0,
    userEmail: '',
    displayName: ''
  };

  private musicFolderId: string | null = null;
  private dataFolderId: string | null = null;
  private lyricsFolderId: string | null = null;
  private coversFolderId: string | null = null;
  private translationsFolderId: string | null = null;

  private musicFileIds = new Map<string, string>();
  private lyricsFileIds = new Map<string, string>();
  private coverFileIds = new Map<string, string>();
  private translationFileIds = new Map<string, string>();
  private userDataFileId: string | null = null;

  private tracks: Track[] = [];
  private userData: UserData = { ...DEFAULT_USER_DATA };
  private offlineFiles = new Set<string>();
  private offlineBytes = 0;

  private coverUrlCache = new Map<string, string>();
  private coverInFlight = new Map<string, Promise<string | null>>();

  private syncing = false;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private offlineCancelRequested = false;
  private offlineProgress: OfflineSyncProgress = {
    active: false,
    done: 0,
    total: 0,
    currentFile: '',
    offlineCount: 0,
    offlineBytes: 0,
    error: null
  };

  private listeners = new Set<(snap: MobileDriveSnapshot) => void>();
  private userDataUploadTimer: number | null = null;
  private initialized = false;

  subscribe(cb: (snap: MobileDriveSnapshot) => void): () => void {
    this.listeners.add(cb);
    cb(this.getSnapshot());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    for (const cb of this.listeners) cb(snap);
  }

  getSnapshot(): MobileDriveSnapshot {
    return {
      connected: Boolean(this.auth.refreshToken || this.auth.accessToken),
      clientId: this.auth.clientId,
      userEmail: this.auth.userEmail,
      displayName: this.auth.displayName,
      syncing: this.syncing,
      musicFolderFound: Boolean(this.musicFolderId),
      dataFolderFound: Boolean(this.dataFolderId),
      driveTrackCount: this.tracks.length,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      offline: {
        ...this.offlineProgress,
        offlineCount: this.offlineFiles.size,
        offlineBytes: this.offlineBytes
      }
    };
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    try {
      const pref = await Preferences.get({ key: PREF_KEY });
      if (pref.value) {
        const parsed = JSON.parse(pref.value) as Partial<DriveAuthState>;
        this.auth = { ...this.auth, ...parsed };
      }
    } catch {
      // ignore invalid saved auth
    }

    await this.ensureLocalFolders();
    await this.loadLocalCache();
    await this.refreshOfflineInventory();
    this.emit();
  }

  private async ensureLocalFolders() {
    for (const sub of [
      LOCAL_DATA_DIR,
      `${LOCAL_DATA_DIR}/lyrics`,
      `${LOCAL_DATA_DIR}/covers`,
      `${LOCAL_DATA_DIR}/translations`
    ]) {
      try {
        await Filesystem.mkdir({ path: sub, directory: Directory.Documents, recursive: true });
      } catch {
        // already exists
      }
    }
  }

  private async readLocalJson<T>(relPath: string, fallback: T): Promise<T> {
    try {
      const res = await Filesystem.readFile({
        path: `${LOCAL_DATA_DIR}/${relPath}`,
        directory: Directory.Documents,
        encoding: Encoding.UTF8
      });
      if (typeof res.data === 'string' && res.data.trim()) {
        return JSON.parse(res.data) as T;
      }
    } catch {
      // ignore missing file
    }
    return fallback;
  }

  private async writeLocalJson(relPath: string, data: unknown): Promise<void> {
    await this.ensureLocalFolders();
    await Filesystem.writeFile({
      path: `${LOCAL_DATA_DIR}/${relPath}`,
      directory: Directory.Documents,
      data: JSON.stringify(data),
      encoding: Encoding.UTF8,
      recursive: true
    });
  }

  private async loadLocalCache() {
    const cachedLib = await this.readLocalJson<{ tracks?: Record<string, Track> } | null>(
      'library-cache.json',
      null
    );
    if (cachedLib && cachedLib.tracks && typeof cachedLib.tracks === 'object') {
      const list = Object.values(cachedLib.tracks).filter(t => t && t.file);
      list.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
      this.tracks = list;
    }

    const fileMap = await this.readLocalJson<Record<string, string>>('drive-file-map.json', {});
    for (const [name, id] of Object.entries(fileMap)) {
      if (id) this.musicFileIds.set(name, id);
    }

    const ud = await this.readLocalJson<UserData>('user-data.json', DEFAULT_USER_DATA);
    this.userData = {
      version: 1,
      favorites: Array.isArray(ud.favorites) ? ud.favorites : [],
      playlists: Array.isArray(ud.playlists) ? ud.playlists : [],
      playCounts: ud.playCounts && typeof ud.playCounts === 'object' ? ud.playCounts : {},
      recent: Array.isArray(ud.recent) ? ud.recent : [],
      lyricOffsets: ud.lyricOffsets && typeof ud.lyricOffsets === 'object' ? ud.lyricOffsets : {}
    };
  }

  async saveClientId(clientId: string): Promise<void> {
    this.auth.clientId = clientId.trim();
    await Preferences.set({ key: PREF_KEY, value: JSON.stringify(this.auth) });
    this.emit();
  }

  async loginWithGoogle(clientIdInput?: string): Promise<void> {
    const cid = (clientIdInput ?? this.auth.clientId).trim();
    if (!cid) {
      throw new Error(
        'Chưa nhập Google OAuth Client ID (iOS). Hãy dán Client ID vào ô cấu hình trước khi đăng nhập.'
      );
    }
    this.auth.clientId = cid;

    const { verifier, challenge } = await createPkcePair();
    const state = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
    const params = new URLSearchParams({
      client_id: cid,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: DRIVE_SCOPE,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      state
    });

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    const { url: callbackUrl } = await ToneDialNative.startOAuth({
      authUrl,
      callbackScheme: 'com.tonedial.mobile'
    });

    const parsed = new URL(callbackUrl);
    const err = parsed.searchParams.get('error');
    if (err) throw new Error(`Google từ chối đăng nhập: ${err}`);
    const code = parsed.searchParams.get('code');
    if (!code) throw new Error('Không nhận được mã xác thực OAuth từ Google.');

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cid,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code',
        code_verifier: verifier
      })
    });

    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || 'Đổi token Google thất bại.');
    }

    this.auth.accessToken = tokenJson.access_token;
    if (tokenJson.refresh_token) this.auth.refreshToken = tokenJson.refresh_token;
    this.auth.expiresAt = Date.now() + Number(tokenJson.expires_in || 3600) * 1000;

    try {
      const aboutRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
        { headers: { Authorization: `Bearer ${this.auth.accessToken}` } }
      );
      if (aboutRes.ok) {
        const about = await aboutRes.json();
        this.auth.userEmail = about?.user?.emailAddress || '';
        this.auth.displayName = about?.user?.displayName || '';
      }
    } catch {
      // optional profile fetch
    }

    await Preferences.set({ key: PREF_KEY, value: JSON.stringify(this.auth) });
    this.lastError = null;
    this.emit();
    await this.syncFromDrive();
  }

  async logout(): Promise<void> {
    this.auth = {
      clientId: this.auth.clientId,
      accessToken: '',
      refreshToken: '',
      expiresAt: 0,
      userEmail: '',
      displayName: ''
    };
    await Preferences.set({ key: PREF_KEY, value: JSON.stringify(this.auth) });
    this.emit();
  }

  async getValidAccessToken(): Promise<string> {
    if (!this.auth.accessToken && !this.auth.refreshToken) {
      throw new Error('Chưa kết nối Google Drive.');
    }
    if (this.auth.accessToken && Date.now() < this.auth.expiresAt - 60000) {
      return this.auth.accessToken;
    }
    if (!this.auth.refreshToken || !this.auth.clientId) {
      throw new Error('Phiên đăng nhập Google Drive đã hết hạn. Vui lòng đăng nhập lại.');
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.auth.clientId,
        refresh_token: this.auth.refreshToken,
        grant_type: 'refresh_token'
      })
    });
    const json = await res.json();
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || 'Không thể gia hạn token Google Drive.');
    }
    this.auth.accessToken = json.access_token;
    this.auth.expiresAt = Date.now() + Number(json.expires_in || 3600) * 1000;
    await Preferences.set({ key: PREF_KEY, value: JSON.stringify(this.auth) });
    return this.auth.accessToken;
  }

  private async driveJson<T>(url: string): Promise<T> {
    const token = await this.getValidAccessToken();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Drive API ${res.status}: ${txt.slice(0, 120)}`);
    }
    return (await res.json()) as T;
  }

  private async driveText(fileId: string): Promise<string> {
    const token = await this.getValidAccessToken();
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) throw new Error(`Drive download ${res.status}`);
    return res.text();
  }

  private async driveBytes(fileId: string): Promise<ArrayBuffer> {
    const token = await this.getValidAccessToken();
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) throw new Error(`Drive binary download ${res.status}`);
    return res.arrayBuffer();
  }

  private async findChildFolder(name: string, parentId?: string): Promise<string | null> {
    const escaped = name.replace(/'/g, "\\'");
    const qParts = [
      `name = '${escaped}'`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      'trashed = false'
    ];
    if (parentId) qParts.push(`'${parentId}' in parents`);
    const q = encodeURIComponent(qParts.join(' and '));
    const data = await this.driveJson<{ files?: { id: string; name: string }[] }>(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=10`
    );
    return data.files && data.files[0] ? data.files[0].id : null;
  }

  private async listAllFolderFiles(folderId: string): Promise<{ id: string; name: string }[]> {
    const out: { id: string; name: string }[] = [];
    let pageToken = '';
    do {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name)&pageSize=1000${
        pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
      }`;
      const page = await this.driveJson<{
        nextPageToken?: string;
        files?: { id: string; name: string }[];
      }>(url);
      if (Array.isArray(page.files)) out.push(...page.files);
      pageToken = page.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  private async locateDriveFolders(): Promise<void> {
    if (!this.musicFolderId) {
      this.musicFolderId =
        (await this.findChildFolder('Music', 'root')) || (await this.findChildFolder('Music'));
    }
    if (!this.dataFolderId) {
      const programId =
        (await this.findChildFolder('Program', 'root')) || (await this.findChildFolder('Program'));
      if (programId) {
        const toneDialId = await this.findChildFolder('ToneDial', programId);
        if (toneDialId) {
          this.dataFolderId = await this.findChildFolder('data', toneDialId);
        }
      }
      if (!this.dataFolderId) {
        const tdFallback = await this.findChildFolder('ToneDial');
        if (tdFallback) this.dataFolderId = await this.findChildFolder('data', tdFallback);
      }
    }
    if (this.dataFolderId) {
      const [lyrId, covId, trId] = await Promise.all([
        this.lyricsFolderId ? Promise.resolve(this.lyricsFolderId) : this.findChildFolder('lyrics', this.dataFolderId),
        this.coversFolderId ? Promise.resolve(this.coversFolderId) : this.findChildFolder('covers', this.dataFolderId),
        this.translationsFolderId
          ? Promise.resolve(this.translationsFolderId)
          : this.findChildFolder('translations', this.dataFolderId)
      ]);
      this.lyricsFolderId = lyrId;
      this.coversFolderId = covId;
      this.translationsFolderId = trId;
    }
  }

  async syncFromDrive(): Promise<Track[]> {
    if (this.syncing) return this.tracks;
    if (!this.auth.accessToken && !this.auth.refreshToken) return this.tracks;

    this.syncing = true;
    this.lastError = null;
    this.emit();

    try {
      await this.locateDriveFolders();

      // Index Music/*.mp3 file IDs for instant stream & offline downloads
      if (this.musicFolderId) {
        const musicEntries = await this.listAllFolderFiles(this.musicFolderId);
        const nextMap = new Map<string, string>();
        for (const f of musicEntries) {
          if (f.name.toLowerCase().endsWith('.mp3') && !f.name.startsWith('__temp_')) {
            nextMap.set(f.name, f.id);
          }
        }
        this.musicFileIds = nextMap;
        const mapObj: Record<string, string> = {};
        for (const [k, v] of nextMap.entries()) mapObj[k] = v;
        await this.writeLocalJson('drive-file-map.json', mapObj);
      }

      // Sync data/ metadata (library-cache.json, user-data.json) + subfolder IDs
      const tracksByFile = new Map<string, Track>();
      for (const t of this.tracks) tracksByFile.set(t.file, t);

      if (this.dataFolderId) {
        const dataFiles = await this.listAllFolderFiles(this.dataFolderId);
        const libItem = dataFiles.find(f => f.name === 'library-cache.json');
        const userItem = dataFiles.find(f => f.name === 'user-data.json');
        if (userItem) this.userDataFileId = userItem.id;

        if (libItem) {
          try {
            const raw = await this.driveText(libItem.id);
            const parsed = JSON.parse(raw) as { tracks?: Record<string, Track> };
            if (parsed?.tracks) {
              tracksByFile.clear();
              for (const t of Object.values(parsed.tracks)) {
                if (t && t.file) tracksByFile.set(t.file, t);
              }
              await this.writeLocalJson('library-cache.json', parsed);
            }
          } catch {
            // keep local cache if parse fails
          }
        }

        if (userItem) {
          try {
            const rawUd = await this.driveText(userItem.id);
            const remoteUd = JSON.parse(rawUd) as UserData;
            this.userData = this.mergeUserData(this.userData, remoteUd);
            await this.writeLocalJson('user-data.json', this.userData);
          } catch {
            // keep local user data
          }
        }
      }

      // Build unified track list (every MP3 present in Music folder on Drive, enriched by library-cache.json)
      if (this.musicFileIds.size > 0) {
        const list: Track[] = [];
        for (const filename of this.musicFileIds.keys()) {
          const cached = tracksByFile.get(filename);
          if (cached) {
            list.push(cached);
          } else {
            const parts = parseFilenameParts(filename);
            list.push({
              file: filename,
              prefix: parts.prefix,
              isFeaturedArtist: parts.isFeaturedArtist,
              title: parts.titleFromName,
              artist: parts.isFeaturedArtist ? parts.prefix : 'Unknown Artist',
              genre: parts.isFeaturedArtist ? 'OTHER' : parts.prefix.toUpperCase(),
              duration: 0,
              size: 0,
              mtimeMs: 0
            });
          }
        }
        list.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
        this.tracks = list;
      }

      // Index covers/ & lyrics/ & translations/ in background
      await Promise.all([
        this.coversFolderId
          ? this.listAllFolderFiles(this.coversFolderId).then(arr => {
              this.coverFileIds = new Map(arr.map(x => [x.name, x.id]));
            })
          : Promise.resolve(),
        this.lyricsFolderId
          ? this.listAllFolderFiles(this.lyricsFolderId).then(arr => {
              this.lyricsFileIds = new Map(arr.map(x => [x.name, x.id]));
            })
          : Promise.resolve(),
        this.translationsFolderId
          ? this.listAllFolderFiles(this.translationsFolderId).then(arr => {
              this.translationFileIds = new Map(arr.map(x => [x.name, x.id]));
            })
          : Promise.resolve()
      ]);

      this.lastSyncedAt = Date.now();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Lỗi đồng bộ Google Drive.';
    } finally {
      this.syncing = false;
      this.emit();
    }

    return this.tracks;
  }

  private mergeUserData(local: UserData, remote: UserData): UserData {
    const favs = new Set<string>([...(remote.favorites || []), ...(local.favorites || [])]);
    const playlistsMap = new Map<string, UserData['playlists'][number]>();
    for (const p of remote.playlists || []) playlistsMap.set(p.id, p);
    for (const p of local.playlists || []) {
      const prev = playlistsMap.get(p.id);
      if (!prev) playlistsMap.set(p.id, p);
      else {
        const mergedTracks = Array.from(new Set([...prev.tracks, ...p.tracks]));
        playlistsMap.set(p.id, { ...prev, ...p, tracks: mergedTracks });
      }
    }
    const playCounts: Record<string, number> = { ...(remote.playCounts || {}) };
    for (const [k, v] of Object.entries(local.playCounts || {})) {
      playCounts[k] = Math.max(playCounts[k] || 0, v || 0);
    }
    const recentMap = new Map<string, number>();
    for (const r of [...(local.recent || []), ...(remote.recent || [])]) {
      recentMap.set(r.file, Math.max(recentMap.get(r.file) || 0, r.playedAt || 0));
    }
    const recent = Array.from(recentMap.entries())
      .map(([file, playedAt]) => ({ file, playedAt }))
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, 60);

    return {
      version: 1,
      favorites: Array.from(favs),
      playlists: Array.from(playlistsMap.values()),
      playCounts,
      recent,
      lyricOffsets: { ...(remote.lyricOffsets || {}), ...(local.lyricOffsets || {}) }
    };
  }

  getTracks(): Track[] {
    return this.tracks;
  }

  getUserData(): UserData {
    return this.userData;
  }

  async updateUserData(mutator: (draft: UserData) => UserData): Promise<UserData> {
    this.userData = mutator({
      ...this.userData,
      favorites: [...this.userData.favorites],
      playlists: this.userData.playlists.map(p => ({ ...p, tracks: [...p.tracks] })),
      playCounts: { ...this.userData.playCounts },
      recent: [...this.userData.recent],
      lyricOffsets: { ...this.userData.lyricOffsets }
    });
    await this.writeLocalJson('user-data.json', this.userData);
    this.scheduleUserDataDriveUpload();
    return this.userData;
  }

  private scheduleUserDataDriveUpload() {
    if (!this.userDataFileId || (!this.auth.accessToken && !this.auth.refreshToken)) return;
    if (this.userDataUploadTimer !== null) window.clearTimeout(this.userDataUploadTimer);
    this.userDataUploadTimer = window.setTimeout(async () => {
      this.userDataUploadTimer = null;
      if (!this.userDataFileId) return;
      try {
        const token = await this.getValidAccessToken();
        await fetch(
          `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
            this.userDataFileId
          )}?uploadType=media`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json; charset=utf-8'
            },
            body: JSON.stringify(this.userData, null, 2)
          }
        );
      } catch {
        // retry on next update or manual sync
      }
    }, 1500);
  }

  async refreshOfflineInventory(): Promise<void> {
    if (!IS_CAPACITOR_NATIVE) return;
    try {
      const res = await ToneDialNative.listOfflineFiles();
      this.offlineFiles = new Set(res.files || []);
      this.offlineBytes = Number(res.totalBytes || 0);
      this.emit();
    } catch {
      // ignore
    }
  }

  isTrackOffline(file: string): boolean {
    return this.offlineFiles.has(file);
  }

  async getAudioSourceForTrack(file: string): Promise<{
    localRelativePath?: string;
    url?: string;
    authHeader?: string;
  }> {
    if (this.offlineFiles.has(file)) {
      return { localRelativePath: file };
    }
    const driveId = this.musicFileIds.get(file);
    if (!driveId) {
      throw new Error('Không tìm thấy tệp MP3 này trên Google Drive. Hãy bấm Đồng bộ Drive.');
    }
    const token = await this.getValidAccessToken();
    return {
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`,
      authHeader: `Bearer ${token}`
    };
  }

  async downloadTracksOffline(files: string[], concurrency = 3): Promise<void> {
    const queue = files.filter(f => !this.offlineFiles.has(f) && this.musicFileIds.has(f));
    if (queue.length === 0) {
      this.offlineProgress = {
        active: false,
        done: files.length,
        total: files.length,
        currentFile: '',
        offlineCount: this.offlineFiles.size,
        offlineBytes: this.offlineBytes,
        error: null
      };
      this.emit();
      return;
    }

    this.offlineCancelRequested = false;
    this.offlineProgress = {
      active: true,
      done: 0,
      total: queue.length,
      currentFile: queue[0],
      offlineCount: this.offlineFiles.size,
      offlineBytes: this.offlineBytes,
      error: null
    };
    this.emit();

    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (idx < queue.length && !this.offlineCancelRequested) {
        const file = queue[idx++];
        const driveId = this.musicFileIds.get(file);
        if (!driveId) continue;

        this.offlineProgress.currentFile = file;
        this.emit();
        try {
          const token = await this.getValidAccessToken();
          const res = await ToneDialNative.downloadOfflineFile({
            url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`,
            authHeader: `Bearer ${token}`,
            relativePath: file
          });
          if (res.ok) {
            this.offlineFiles.add(file);
            if (!res.cached) this.offlineBytes += Number(res.bytes || 0);
          }
        } catch (err) {
          this.offlineProgress.error =
            err instanceof Error ? err.message : `Lỗi tải ${file}`;
        }
        this.offlineProgress.done++;
        this.emit();
      }
    });

    await Promise.all(workers);
    await this.refreshOfflineInventory();
    this.offlineProgress.active = false;
    this.offlineProgress.currentFile = '';
    this.emit();
  }

  cancelOfflineDownload() {
    this.offlineCancelRequested = true;
  }

  async deleteOfflineTrack(file: string): Promise<void> {
    await ToneDialNative.deleteOfflineFile({ relativePath: file });
    this.offlineFiles.delete(file);
    await this.refreshOfflineInventory();
  }

  async clearAllOffline(): Promise<void> {
    this.offlineCancelRequested = true;
    await ToneDialNative.clearOfflineFiles();
    this.offlineFiles.clear();
    this.offlineBytes = 0;
    this.emit();
  }

  async getCoverUrl(track: Track): Promise<string | null> {
    if (!track?.file) return null;
    const hit = this.coverUrlCache.get(track.file);
    if (hit) return hit;

    const inflight = this.coverInFlight.get(track.file);
    if (inflight) return inflight;

    const task = (async () => {
      const hash = trackHash(track.file);
      const localRel = `${LOCAL_DATA_DIR}/covers/${hash}.jpg`;

      // 1. Check local iPhone filesystem first
      try {
        const uriRes = await Filesystem.getUri({
          path: localRel,
          directory: Directory.Documents
        });
        await Filesystem.stat({ path: localRel, directory: Directory.Documents });
        const webUrl = Capacitor.convertFileSrc(uriRes.uri);
        this.coverUrlCache.set(track.file, webUrl);
        return webUrl;
      } catch {
        // Not cached on iPhone yet
      }

      // 2. Fetch from Google Drive data/covers/<hash>.jpg
      const coverName = `${hash}.jpg`;
      let driveCoverId = this.coverFileIds.get(coverName);
      if (!driveCoverId && this.coversFolderId && (this.auth.accessToken || this.auth.refreshToken)) {
        try {
          const q = encodeURIComponent(
            `'${this.coversFolderId}' in parents and name = '${coverName}' and trashed = false`
          );
          const found = await this.driveJson<{ files?: { id: string }[] }>(
            `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`
          );
          driveCoverId = found.files?.[0]?.id;
          if (driveCoverId) this.coverFileIds.set(coverName, driveCoverId);
        } catch {
          // ignore
        }
      }

      if (driveCoverId) {
        try {
          const buf = await this.driveBytes(driveCoverId);
          await Filesystem.writeFile({
            path: localRel,
            directory: Directory.Documents,
            data: arrayBufferToBase64(buf),
            recursive: true
          });
          const uriRes = await Filesystem.getUri({
            path: localRel,
            directory: Directory.Documents
          });
          const webUrl = Capacitor.convertFileSrc(uriRes.uri);
          this.coverUrlCache.set(track.file, webUrl);
          return webUrl;
        } catch {
          // fall through
        }
      }

      // 3. Fallback to public iTunes Search artwork
      try {
        const term = encodeURIComponent(`${track.artist} ${track.title}`.trim());
        const res = await fetch(`https://itunes.apple.com/search?term=${term}&media=music&limit=1`);
        if (res.ok) {
          const data = await res.json();
          const art100 = data?.results?.[0]?.artworkUrl100 as string | undefined;
          if (art100) {
            const artUrl = art100.replace('100x100bb', '600x600bb');
            this.coverUrlCache.set(track.file, artUrl);
            return artUrl;
          }
        }
      } catch {
        // ignore offline
      }

      return null;
    })().finally(() => {
      this.coverInFlight.delete(track.file);
    });

    this.coverInFlight.set(track.file, task);
    return task;
  }

  async getLyrics(track: Track): Promise<LyricsPayload | null> {
    if (!track?.file) return null;
    const hash = trackHash(track.file);

    // 1. Local iPhone cache
    let payload = await this.readLocalJson<LyricsPayload | null>(`lyrics/${hash}.json`, null);

    // 2. Google Drive data/lyrics/<hash>.json
    if (!payload && (this.auth.accessToken || this.auth.refreshToken)) {
      const lyrName = `${hash}.json`;
      let driveLyrId = this.lyricsFileIds.get(lyrName);
      if (!driveLyrId && this.lyricsFolderId) {
        try {
          const q = encodeURIComponent(
            `'${this.lyricsFolderId}' in parents and name = '${lyrName}' and trashed = false`
          );
          const found = await this.driveJson<{ files?: { id: string }[] }>(
            `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`
          );
          driveLyrId = found.files?.[0]?.id;
          if (driveLyrId) this.lyricsFileIds.set(lyrName, driveLyrId);
        } catch {
          // ignore
        }
      }
      if (driveLyrId) {
        try {
          const txt = await this.driveText(driveLyrId);
          payload = JSON.parse(txt) as LyricsPayload;
          await this.writeLocalJson(`lyrics/${hash}.json`, payload);
        } catch {
          payload = null;
        }
      }
    }

    // Attach cached translation if available locally or on Drive
    if (payload && payload.status === 'found' && !payload.hasTranslation) {
      let trCache = await this.readLocalJson<{ lines?: string[] } | null>(
        `translations/${hash}.json`,
        null
      );
      if (!trCache && this.translationsFolderId && (this.auth.accessToken || this.auth.refreshToken)) {
        const trName = `${hash}.json`;
        let trId = this.translationFileIds.get(trName);
        if (!trId) {
          try {
            const q = encodeURIComponent(
              `'${this.translationsFolderId}' in parents and name = '${trName}' and trashed = false`
            );
            const found = await this.driveJson<{ files?: { id: string }[] }>(
              `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`
            );
            trId = found.files?.[0]?.id;
          } catch {
            // ignore
          }
        }
        if (trId) {
          try {
            trCache = JSON.parse(await this.driveText(trId)) as { lines?: string[] };
            await this.writeLocalJson(`translations/${hash}.json`, trCache);
          } catch {
            // ignore
          }
        }
      }
      if (trCache?.lines && Array.isArray(trCache.lines) && payload.lines?.length) {
        payload = {
          ...payload,
          hasTranslation: true,
          lines: payload.lines.map((l, idx) => ({
            ...l,
            translated: trCache?.lines?.[idx] || l.translated
          }))
        };
      }
    }

    if (payload) return payload;

    // 3. Fallback quick LRCLIB lookup
    try {
      const q = encodeURIComponent(`${track.artist} ${track.title}`.trim());
      const res = await fetch(`https://lrclib.net/api/search?q=${q}`);
      if (res.ok) {
        const list = (await res.json()) as LyricSearchCandidate[];
        const best = list.find(c => c.syncedLyrics) || list[0];
        if (best) {
          const parsed = this.parseCandidateToPayload(best);
          await this.writeLocalJson(`lyrics/${hash}.json`, parsed);
          return parsed;
        }
      }
    } catch {
      // ignore offline
    }

    return {
      status: 'not_found',
      source: 'mobile-miss',
      synced: false,
      wordSynced: false,
      lines: [],
      plainText: '',
      fetchedAt: Date.now()
    };
  }

  parseCandidateToPayload(cand: LyricSearchCandidate): LyricsPayload {
    const raw = cand.syncedLyrics || cand.plainLyrics || '';
    const synced = Boolean(cand.syncedLyrics);
    const lines: LyricsPayload['lines'] = [];
    if (synced) {
      for (const row of raw.split(/\r?\n/)) {
        const m = row.match(/^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/);
        if (!m) continue;
        const mins = Number(m[1]);
        const secs = Number(m[2]);
        const frac = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0;
        lines.push({ time: mins * 60 + secs + frac, text: m[4] || '' });
      }
    } else {
      for (const row of raw.split(/\r?\n/)) {
        if (row.trim()) lines.push({ time: 0, text: row.trim() });
      }
    }
    return {
      status: lines.length > 0 ? 'found' : 'not_found',
      source: 'lrclib',
      matchedTitle: cand.trackName,
      matchedArtist: cand.artistName,
      matchedDuration: cand.duration,
      synced,
      wordSynced: false,
      rawLrc: synced ? raw : '',
      lines,
      plainText: lines.map(l => l.text).join('\n'),
      fetchedAt: Date.now()
    };
  }

  async saveCustomLyrics(
    trackFile: string,
    payload: {
      lrclibCandidate?: LyricSearchCandidate;
      text?: string;
      matchedTitle?: string;
      matchedArtist?: string;
      instrumental?: boolean;
    }
  ): Promise<LyricsPayload> {
    const hash = trackHash(trackFile);
    let saved: LyricsPayload;
    if (payload.instrumental) {
      saved = {
        status: 'not_found',
        source: 'custom-instrumental',
        synced: false,
        wordSynced: false,
        rawLrc: '',
        rawYrc: '',
        lines: [],
        plainText: '',
        fetchedAt: Date.now()
      };
    } else if (payload.lrclibCandidate) {
      saved = this.parseCandidateToPayload(payload.lrclibCandidate);
    } else {
      const text = String(payload.text || '').trim();
      const hasSynced = /\[\d{1,3}:\d{2}/.test(text);
      saved = this.parseCandidateToPayload({
        id: 0,
        trackName: payload.matchedTitle || '',
        artistName: payload.matchedArtist || '',
        albumName: '',
        duration: 0,
        hasSynced,
        syncedLyrics: hasSynced ? text : '',
        plainLyrics: text
      });
      saved.source = 'custom';
    }
    await this.writeLocalJson(`lyrics/${hash}.json`, saved);
    return saved;
  }
}

export const mobileDriveService = new GoogleDriveMobileService();
