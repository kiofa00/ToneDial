import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';

export const IS_CAPACITOR_NATIVE =
  typeof window !== 'undefined' && Capacitor.isNativePlatform();

export interface ToneDialNativePlugin {
  startOAuth(options: { authUrl: string; callbackScheme: string }): Promise<{ url: string }>;
  loadAudio(options: {
    url?: string;
    localRelativePath?: string;
    authHeader?: string;
    title: string;
    artist: string;
    album: string;
    coverUrl?: string;
    duration?: number;
    rate: number;
    volume: number;
    autoPlay: boolean;
  }): Promise<{ ok: boolean }>;
  play(): Promise<{ ok: boolean }>;
  pause(): Promise<{ ok: boolean }>;
  seek(options: { time: number }): Promise<{ ok: boolean }>;
  setRate(options: { rate: number }): Promise<{ ok: boolean }>;
  setVolume(options: { volume: number }): Promise<{ ok: boolean }>;
  updateNowPlaying(options: {
    title?: string;
    artist?: string;
    album?: string;
    coverUrl?: string;
  }): Promise<{ ok: boolean }>;
  downloadOfflineFile(options: {
    url: string;
    authHeader?: string;
    relativePath: string;
  }): Promise<{ ok: boolean; bytes: number; cached: boolean }>;
  deleteOfflineFile(options: { relativePath: string }): Promise<{ ok: boolean }>;
  listOfflineFiles(): Promise<{ files: string[]; totalBytes: number }>;
  clearOfflineFiles(): Promise<{ ok: boolean }>;

  addListener(
    eventName: 'time',
    listenerFunc: (data: { time: number; duration: number; isPlaying: boolean }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'metadata',
    listenerFunc: (data: { duration: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(eventName: 'ended', listenerFunc: () => void): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'error',
    listenerFunc: (data: { message: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'playbackState',
    listenerFunc: (data: { isPlaying: boolean }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'remoteCommand',
    listenerFunc: (data: { command: 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'seek'; time?: number }) => void
  ): Promise<PluginListenerHandle>;
}

export const ToneDialNative = registerPlugin<ToneDialNativePlugin>('ToneDialNative');
