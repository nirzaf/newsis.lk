import { Geolocation } from '@capacitor/geolocation'

export async function currentFix(demo: boolean) {
  if (demo) return { latitude: 7.2906, longitude: 80.6337, accuracy: 10 }
  try {
    const {
      coords: { latitude, longitude, accuracy },
    } = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000,
    })
    if (
      ![latitude, longitude, accuracy].every(Number.isFinite) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      accuracy < 0 ||
      accuracy > 10000
    )
      throw Error()
    return { latitude, longitude, accuracy }
  } catch {
    throw Error('No location fix. Enable precise location and retry outdoors.')
  }
}
