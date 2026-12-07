const path = require('path');
const crypto = require('crypto');
const { getLocalDataDir, getPortableDataDir, safeReadJson, atomicWriteJson } = require('./paths');

const DEFAULT_USER_DATA = {
  version: 1,
  favorites: [],
  playlists: [],
  playCounts: {},
  recent: [],
  lyricOffsets: {}
};

const DEFAULT_LOCAL_CONFIG = {
  customMusicDir: '',
  volume: 0.85,
  shuffle: false,
  repeatMode: 'off', // 'off' | 'all' | 'one'
  playbackRate: 1,
  showRomanization: true,
  showTranslation: true,
  karaokeMode: true,
  autoMiniPlayer: false,
  gear5Mode: false,
  aiLyricsProvider: 'gemini',
  geminiApiKey: '',
  groqApiKey: ''
};

class UserDataService {
  constructor() {
    this.userDataPath = path.join(getPortableDataDir(), 'user-data.json');
    this.localConfigPath = path.join(getLocalDataDir(), 'local-config.json');
    this.userData = this.loadUserData();
    this.localConfig = this.loadLocalConfig();
  }

  loadUserData() {
    const raw = safeReadJson(this.userDataPath, DEFAULT_USER_DATA);
    return {
      version: 1,
      favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
      playlists: Array.isArray(raw.playlists) ? raw.playlists : [],
      playCounts: raw.playCounts && typeof raw.playCounts === 'object' ? raw.playCounts : {},
      recent: Array.isArray(raw.recent) ? raw.recent : [],
      lyricOffsets: raw.lyricOffsets && typeof raw.lyricOffsets === 'object' ? raw.lyricOffsets : {}
    };
  }

  loadLocalConfig() {
    const raw = safeReadJson(this.localConfigPath, DEFAULT_LOCAL_CONFIG);
    return { ...DEFAULT_LOCAL_CONFIG, ...(raw || {}) };
  }

  getUserData() {
    return this.userData;
  }

  getLocalConfig() {
    return this.localConfig;
  }

  async updateLocalConfig(patch) {
    this.localConfig = { ...this.localConfig, ...patch };
    await atomicWriteJson(this.localConfigPath, this.localConfig);
    return this.localConfig;
  }

  async saveUserData() {
    await atomicWriteJson(this.userDataPath, this.userData);
    return this.userData;
  }

  async toggleFavorite(file) {
    const idx = this.userData.favorites.indexOf(file);
    if (idx >= 0) {
      this.userData.favorites.splice(idx, 1);
    } else {
      this.userData.favorites.unshift(file);
    }
    return this.saveUserData();
  }

  async createPlaylist(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return this.userData;
    const pl = {
      id: crypto.randomUUID ? crypto.randomUUID() : `pl_${Date.now()}`,
      name: trimmed,
      createdAt: Date.now(),
      tracks: []
    };
    this.userData.playlists.push(pl);
    return this.saveUserData();
  }

  async renamePlaylist(id, name) {
    const trimmed = String(name || '').trim();
    const pl = this.userData.playlists.find(p => p.id === id);
    if (pl && trimmed) {
      pl.name = trimmed;
      await this.saveUserData();
    }
    return this.userData;
  }

  async deletePlaylist(id) {
    this.userData.playlists = this.userData.playlists.filter(p => p.id !== id);
    return this.saveUserData();
  }

  async addTrackToPlaylist(id, file) {
    const pl = this.userData.playlists.find(p => p.id === id);
    if (pl && !pl.tracks.includes(file)) {
      pl.tracks.push(file);
      await this.saveUserData();
    }
    return this.userData;
  }

  async removeTrackFromPlaylist(id, file) {
    const pl = this.userData.playlists.find(p => p.id === id);
    if (pl) {
      pl.tracks = pl.tracks.filter(t => t !== file);
      await this.saveUserData();
    }
    return this.userData;
  }

  async recordPlay(file) {
    if (!file) return this.userData;
    this.userData.playCounts[file] = (this.userData.playCounts[file] || 0) + 1;
    this.userData.recent = [
      { file, playedAt: Date.now() },
      ...this.userData.recent.filter(r => r.file !== file)
    ].slice(0, 60);
    return this.saveUserData();
  }

  async setLyricOffset(file, offsetSec) {
    const rounded = Math.round(Number(offsetSec || 0) * 10) / 10;
    if (rounded === 0) {
      delete this.userData.lyricOffsets[file];
    } else {
      this.userData.lyricOffsets[file] = rounded;
    }
    return this.saveUserData();
  }

  async removeTrackReferences(file) {
    if (!file) return this.userData;
    this.userData.favorites = this.userData.favorites.filter(f => f !== file);
    this.userData.playlists = this.userData.playlists.map(pl => ({
      ...pl,
      tracks: Array.isArray(pl.tracks) ? pl.tracks.filter(t => t !== file) : []
    }));
    this.userData.recent = this.userData.recent.filter(r => r.file !== file);
    delete this.userData.playCounts[file];
    delete this.userData.lyricOffsets[file];
    return this.saveUserData();
  }
}

module.exports = { UserDataService };
