import React, { useEffect, useState } from 'react';
import { Image, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import Native from '../../modules/frame-photos';
import type { Go } from '../../App';
import DragBar from '../components/DragBar';
import Page from '../components/Page';
import Photo from '../components/Photo';
import { Group, Row } from '../components/SettingsList';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { ACCENT, C } from '../theme';
import type { Profile } from '../types';
import { Toggle } from './SetupScreen';

const PROFILES: { id: Profile | 'auto'; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'haze', label: 'Haze' },
  { id: 'clear', label: 'Clear' },
];

/** Your set color grade: before and after on a photo, the light it's made for, and how strong. */
export default function LookScreen({ photoKey, go }: { photoKey: string | null; go: Go }) {
  const f = useFrame();
  const s = f.settings;
  const { width } = useWindowDimensions();
  const p = (photoKey ? f.byKey.get(photoKey) : null) ?? f.workPhotos[f.work?.index ?? 0] ?? f.session?.photos[0] ?? null;
  const [after, setAfter] = useState('');
  const [auto, setAuto] = useState<Profile | null>(null);
  const [split, setSplit] = useState(0.5);
  const [holding, setHolding] = useState(false);
  const w = Math.min(width - 40, 560);
  const h = p ? (w * p.h) / p.w : 0;

  useEffect(() => {
    if (!p || !Native) return;
    Native.autoLook(p.id, p.key).then(setAuto).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.key]);
  useEffect(() => {
    if (!p || !Native) return;
    let gone = false;
    Native.lookPreview(p.id, s.look.profile, s.look.strength, 1600)
      .then((uri) => !gone && setAfter(uri))
      .catch(() => {});
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.key, s.look.profile, s.look.strength]);

  const drag = Gesture.Pan().onUpdate((e) => {
    scheduleOnRN(setSplit, Math.min(1, Math.max(0, e.x / w)));
  });
  const hold = Gesture.LongPress()
    .minDuration(200)
    .onStart(() => scheduleOnRN(setHolding, true))
    .onFinalize(() => scheduleOnRN(setHolding, false));

  return (
    <Page title="Frame look" onBack={go.back}>
      {p ? (
        <View style={{ gap: 8 }}>
          <GestureDetector gesture={Gesture.Race(drag, hold)}>
            <View style={{ width: w, height: h, borderRadius: 14, overflow: 'hidden', alignSelf: 'center' }}>
              <Photo assetId={p.id} maxPx={1600} style={{ width: w, height: h }} />
              {!holding ? (
                <View style={{ position: 'absolute', left: w * split, top: 0, width: w * (1 - split), height: h, overflow: 'hidden' }}>
                  {after ? (
                    <Image source={{ uri: after }} style={{ position: 'absolute', left: -w * split, top: 0, width: w, height: h }} />
                  ) : (
                    // In a browser there's no Core Image, so the after side is only tinted.
                    <View style={{ position: 'absolute', left: -w * split, top: 0, width: w, height: h }}>
                      <Photo assetId={p.id} maxPx={1600} style={{ width: w, height: h }} />
                      <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(255,160,80,0.16)' }} />
                    </View>
                  )}
                </View>
              ) : null}
              {!holding ? <View style={{ position: 'absolute', left: w * split - 1, top: 0, width: 2, height: h, backgroundColor: C.text }} /> : null}
              <Tag text="ORIGINAL" left />
              {!holding ? <Tag text="FRAME LOOK" /> : null}
            </View>
          </GestureDetector>
          <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center' }}>Drag to compare · hold to see the original</Text>
        </View>
      ) : null}

      <Group label="LIGHT IN THE PHOTO" note="Auto picks sunset, haze or clear for each photo, from the color of its sky.">
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, flexWrap: 'wrap' }}>
          {PROFILES.map((x) => {
            const on = s.look.profile === x.id;
            return (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  haptic.tick();
                  f.setSettings({ look: { ...s.look, profile: x.id } });
                }}
                style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: on ? ACCENT : C.line }}
              >
                <Text style={{ color: on ? C.bg : C.faint, fontSize: 14, fontWeight: on ? '800' : '600' }}>
                  {x.id === 'auto' && auto ? `Auto: ${auto[0].toUpperCase()}${auto.slice(1)}` : x.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      <Group label={`STRENGTH · ${s.look.strength}%`} note="100% is your usual. It also lightly sharpens, so zoomed crops stay crisp.">
        <View style={{ padding: 14 }}>
          <DragBar value={s.look.strength} min={10} max={150} color={ACCENT} height={44} label="Strength" onDone={(v) => f.setSettings({ look: { ...s.look, strength: Math.round(v / 5) * 5 } })} />
        </View>
      </Group>

      <Group>
        <Row title="Use on new crops" sub="You can still turn it off for one crop in Crop" right={<Toggle value={s.look.on} onChange={(v) => f.setSettings({ look: { ...s.look, on: v } })} />} />
      </Group>
    </Page>
  );
}

function Tag({ text, left }: { text: string; left?: boolean }) {
  return (
    <View style={{ position: 'absolute', top: 10, [left ? 'left' : 'right']: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(14,17,22,0.8)' }}>
      <Text style={{ color: left ? C.faint : ACCENT, fontSize: 11, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}
