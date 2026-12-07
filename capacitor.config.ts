import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tonedial.mobile',
  appName: 'ToneDial',
  webDir: 'dist',
  ios: {
    contentInset: 'always',
    backgroundColor: '#07080f',
    preferredContentMode: 'mobile'
  }
};

export default config;
