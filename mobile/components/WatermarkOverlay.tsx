import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, View } from 'react-native';

interface WatermarkOverlayProps {
  label: string;
}

const ANCHOR_POSITIONS = [
  { top: '12%', left: '8%' },
  { top: '20%', left: '52%' },
  { top: '48%', left: '26%' },
  { top: '68%', left: '10%' },
  { top: '64%', left: '50%' },
  { top: '34%', left: '58%' },
] as const;

/**
 * Anti-piracy floating watermark rendered over live & VOD video surfaces.
 * Periodically repositions across the video frame while passing touches through.
 */
export const WatermarkOverlay: React.FC<WatermarkOverlayProps> = ({ label }) => {
  const [posIndex, setPosIndex] = useState(0);
  const fadeAnim = useRef(new Animated.Value(0.32)).current;

  useEffect(() => {
    const interval = setInterval(() => {
      Animated.sequence([
        Animated.timing(fadeAnim, {
          toValue: 0.08,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 0.34,
          duration: 320,
          useNativeDriver: true,
        }),
      ]).start();

      setPosIndex((prev) => (prev + 1) % ANCHOR_POSITIONS.length);
    }, 4500);

    return () => clearInterval(interval);
  }, [fadeAnim]);

  const pos = ANCHOR_POSITIONS[posIndex] ?? ANCHOR_POSITIONS[0];

  return (
    <View pointerEvents="none" className="absolute inset-0 overflow-hidden">
      <Animated.View
        style={{
          position: 'absolute',
          top: pos.top,
          left: pos.left,
          opacity: fadeAnim,
        }}
        className="rounded-md bg-black/30 px-2.5 py-1"
      >
        <Text className="text-[10px] font-extrabold tracking-widest text-white">
          {label}
        </Text>
      </Animated.View>
    </View>
  );
};
