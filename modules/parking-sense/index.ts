import { requireOptionalNativeModule } from 'expo';
export type Activity = { t: number; value: 'vehicle' | 'walking' | 'still' | 'unknown'; confidence: 0 | 1 | 2 };
export type CarRoute = { id: string; name: string; carPlay: boolean };
export type TextLine = { text: string; conf: number; box: [number, number][] };
type Sense = {
  utcOffset(ms: number, tz: string): number | null;
  motionStatus(): 'granted' | 'denied' | 'undetermined' | 'unavailable';
  queryActivities(from: number, to: number): Promise<Activity[]>;
  carRoute(): CarRoute | null;
  modelStatus?(): string;
  askModel?(instructions: string, prompt: string): Promise<string>;
  askAboutPhoto?(instructions: string, prompt: string, uri: string, names: string[], choices: string[][]): Promise<Record<string, string>>;
  nearbyParking?(lat: number, lng: number, radius: number): Promise<{ name: string; distance: number }[]>;
  recognizeText(uri: string): Promise<TextLine[][]>;
};
export default requireOptionalNativeModule<Sense>('ParkingSense');
