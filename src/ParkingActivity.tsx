import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { bold, font, foregroundStyle, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export type ActivityProps = {
  lot: string; fee: string; since: number; sinceLabel: string;
  nextAt: number | null; nextFee: string; nextLabel: string; staleFee: string; staleLabel: string;
};

// iOS only redraws this when the app wakes or when staleDate (the next increase) passes.
// After that moment the card switches to "at least the next fee", which stays true until the app runs again.
const ParkingActivity = (p: ActivityProps, env: LiveActivityEnvironment) => {
  'widget';
  const stale = !!env.isStale && p.nextAt != null;
  const fee = stale ? p.staleFee : p.fee;
  const count = !stale && p.nextAt != null
    ? <Text timerInterval={{ lower: new Date(p.since), upper: new Date(p.nextAt) }} countsDown modifiers={[monospacedDigit(), bold()]} />
    : null;
  return {
    banner: (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ all: 16 })]}>
        <HStack>
          <Text modifiers={[font({ size: 15 })]}>{p.lot}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 15 })]}>{p.sinceLabel}</Text>
        </HStack>
        <HStack alignment="lastTextBaseline">
          <Text modifiers={[font({ size: 40, weight: 'heavy' })]}>{fee}</Text>
          <Spacer />
          <VStack alignment="trailing">
            <Text modifiers={[font({ size: 14 })]}>{stale ? p.staleLabel : p.nextLabel}</Text>
            {count}
          </VStack>
        </HStack>
      </VStack>
    ),
    compactLeading: <Image systemName="parkingsign.circle.fill" />,
    compactTrailing: <Text modifiers={[bold(), foregroundStyle('white')]}>{fee}</Text>,
    minimal: <Image systemName="parkingsign.circle.fill" />,
    expandedLeading: <Text modifiers={[font({ size: 28, weight: 'heavy' }), padding({ leading: 8 })]}>{fee}</Text>,
    expandedTrailing: count ?? <Text>{''}</Text>,
    expandedBottom: <Text modifiers={[font({ size: 14 })]}>{stale ? p.staleLabel : p.nextLabel}</Text>
  };
};
export default createLiveActivity('ParkingActivity', ParkingActivity);
