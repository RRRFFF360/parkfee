import Sense from '../modules/parking-sense';
import { setOffsetProvider } from '../core/engine';
if (Sense) setOffsetProvider((ms: number, tz: string) => Sense!.utcOffset(ms, tz));
