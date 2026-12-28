import type { CapacitorConfig } from '@capacitor/cli'

const live = process.env.VITE_FIELD_ENV === 'production'
const config: CapacitorConfig = {
  appId: live ? 'lk.newsis.sales.live' : 'lk.newsis.sales',
  appName: live ? 'NEWSIS Sales Live' : 'NEWSIS Sales',
  webDir: '../../dist/client',
  loggingBehavior: 'none',
  server: { androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
}
export default config
