import { requireNativeView } from 'expo';
import React from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';
import { DEMO_SCENES } from '../demo';
import { C } from '../theme';

type Props = { assetId: string; maxPx?: number; fit?: boolean; style?: ViewStyle };

const NativePhoto: React.ComponentType<Props> | null = Platform.OS === 'ios' ? requireNativeView<Props>('FramePhotos') : null;

/**
 * One photo from your library, shown straight from Photos. `fit` shows all of it; otherwise it fills.
 * In a browser (pretend data) it draws a simple scene instead.
 */
export default function Photo({ assetId, maxPx = 2048, fit = false, style }: Props) {
  // The black goes on a plain view behind the photo, not on the photo view itself, so it can never cover the picture.
  if (NativePhoto)
    return (
      <View style={[{ backgroundColor: C.photo, overflow: 'hidden' }, style]}>
        <NativePhoto assetId={assetId} maxPx={maxPx} fit={fit} style={{ flex: 1 }} />
      </View>
    );
  return (
    <View style={[{ backgroundColor: C.photo, overflow: 'hidden' }, style]}>
      <DemoPicture id={assetId} />
    </View>
  );
}

/** A drawn stand-in for a photo: sky, hills, river, wall, the car and the boat. */
function DemoPicture({ id }: { id: string }) {
  const s = DEMO_SCENES[id];
  if (!s) return null;
  const W = 4032;
  const H = 2268;
  const bx = s.boatX * W;
  const bw = s.boatW * W;
  const by = 0.52 * H;
  const bh = bw * 0.3;
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
      <Rect width={W} height={H} fill={s.sky} />
      <Path d={`M0 ${0.42 * H} L${0.3 * W} ${0.38 * H} L${0.6 * W} ${0.44 * H} L${W} ${0.4 * H} L${W} ${0.53 * H} L0 ${0.53 * H} Z`} fill={s.hills} />
      <Rect y={0.53 * H} width={W} height={0.17 * H} fill="#5C7286" />
      <Path d={`M${bx} ${by - bh * 0.2} L${bx + bw} ${by - bh * 0.2} L${bx + bw * 0.94} ${by + bh * 0.5} L${bx + bw * 0.05} ${by + bh * 0.5} Z`} fill="#22282E" />
      <Rect x={bx + bw * 0.12} y={by - bh * 1.1} width={bw * 0.22} height={bh * 0.9} fill="#E9ECEF" />
      <Rect x={bx + bw * 0.14} y={by - bh * 1.5} width={bw * 0.08} height={bh * 0.45} fill="#FF8A3D" />
      <Rect y={0.7 * H} width={W} height={0.3 * H} fill="#6F7377" />
      <Rect y={0.62 * H} width={W} height={0.08 * H} fill="#7E7F7C" />
      {s.view === 'front' ? (
        <>
          <Path d={`M${0.65 * W} ${0.79 * H} L${0.67 * W} ${0.6 * H} L${0.7 * W} ${0.54 * H} L${0.86 * W} ${0.54 * H} L${0.89 * W} ${0.6 * H} L${0.91 * W} ${0.79 * H} Z`} fill="#C9CDD1" />
          <Path d={`M${0.7 * W} ${0.56 * H} L${0.86 * W} ${0.56 * H} L${0.88 * W} ${0.63 * H} L${0.68 * W} ${0.63 * H} Z`} fill="#2A3036" />
          <Ellipse cx={0.7 * W} cy={0.7 * H} rx={0.03 * W} ry={0.018 * H} fill="#F2F4F7" />
          <Ellipse cx={0.86 * W} cy={0.7 * H} rx={0.03 * W} ry={0.018 * H} fill="#F2F4F7" />
          <Rect x={s.badge * W - 0.012 * W} y={0.705 * H} width={0.024 * W} height={0.024 * H} rx={20} fill="#8A9096" />
        </>
      ) : (
        <>
          <Path d={`M${0.25 * W} ${0.8 * H} L${0.28 * W} ${0.7 * H} L${0.38 * W} ${0.63 * H} L${0.62 * W} ${0.62 * H} L${0.72 * W} ${0.69 * H} L${0.76 * W} ${0.8 * H} Z`} fill="#C9CDD1" />
          <Path d={`M${0.38 * W} ${0.645 * H} L${0.48 * W} ${0.64 * H} L${0.48 * W} ${0.69 * H} L${0.33 * W} ${0.7 * H} Z M${0.5 * W} ${0.64 * H} L${0.6 * W} ${0.64 * H} L${0.67 * W} ${0.69 * H} L${0.5 * W} ${0.69 * H} Z`} fill="#2A3036" />
          <Ellipse cx={0.33 * W} cy={0.8 * H} rx={0.045 * W} ry={0.08 * H} fill="#1C1F22" />
          <Ellipse cx={0.68 * W} cy={0.8 * H} rx={0.045 * W} ry={0.08 * H} fill="#1C1F22" />
        </>
      )}
    </Svg>
  );
}
