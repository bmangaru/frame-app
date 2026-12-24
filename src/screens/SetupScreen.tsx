import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import React from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import Native from '../../modules/frame-photos';
import type { Go } from '../../App';
import Page from '../components/Page';
import { Group, Row } from '../components/SettingsList';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { describeSize } from '../sizes';
import { ACCENT, C } from '../theme';

export default function SetupScreen({ go }: { go: Go }) {
  const f = useFrame();
  const s = f.settings;
  const lookText = s.look.on ? `${s.look.profile === 'auto' ? 'Auto' : s.look.profile[0].toUpperCase() + s.look.profile.slice(1)}, ${s.look.strength}%` : 'Off';
  return (
    <Page title="Setup" onBack={go.back}>
      <Group label="CROP SIZES" note="Built-in sizes can be hidden but not deleted. Each size has its own album in Photos and folder in iCloud Drive › Frame.">
        {s.sizes.map((z) => (
          <Row
            key={z.id}
            icon={z.ratio < 1 ? 'phone-portrait-outline' : z.from ? 'desktop-outline' : z.ratio > 1.7 ? 'tablet-landscape-outline' : 'square-outline'}
            color={z.hidden ? C.sub : ACCENT}
            bg={z.hidden ? C.line : C.tealDeep}
            title={z.name}
            sub={z.from ? `${describeSize(z)} · made from ${s.sizes.find((x) => x.id === z.from)?.name ?? 'iPad'}` : describeSize(z)}
            value={z.hidden ? 'Hidden' : z.builtIn ? 'Built in' : 'Yours'}
            onPress={() => go.page({ name: 'size', id: z.id })}
          />
        ))}
        <Row icon="add" color={ACCENT} bg={C.tealDeep} title="Add a size" onPress={() => go.page({ name: 'size', id: null })} />
      </Group>

      <Group label="REJECT WHEN" note="Corner shots get 2% extra on the car angle, since a car near the edge of a wide photo looks slightly turned even when it's straight.">
        <Row title="Boat off center by more than" sub="Side views, % of the photo's width" right={<Stepper value={s.boatOff} min={1} max={20} onChange={(v) => f.setSettings({ boatOff: v })} />} />
        <Row title="Boat smaller than" sub="Front views, % of the photo's width" right={<Stepper value={s.boatFar} min={1} max={30} onChange={(v) => f.setSettings({ boatFar: v })} />} />
        <Row title="Car turned more than" sub="Badge off the middle of the lights" right={<Stepper value={s.carTurn} min={1} max={20} onChange={(v) => f.setSettings({ carTurn: v })} />} />
      </Group>

      <Group label="SAVING" note="Crops go to Photos as HEIC (full quality) and to iCloud Drive › Frame as JPEG, which Windows can use for the wallpaper slideshow.">
        <Row icon="color-wand-outline" color={ACCENT} bg={C.tealDeep} title="Frame look" value={lookText} onPress={() => go.page({ name: 'look', key: null })} />
        <Row icon="calendar-outline" color={C.text} bg={C.line} title="Date stamp" value={s.stamp.on ? (s.stamp.time ? 'Date and time' : 'Date') : 'Off'} onPress={() => go.page({ name: 'stamp' })} />
        <Row icon="location-outline" color={C.text} bg={C.line} title="Keep date and location" sub="On crops and proof copies" right={<Toggle value={s.keepPlace} onChange={(v) => f.setSettings({ keepPlace: v })} />} />
      </Group>

      <Group label="PHOTOS">
        <Row
          icon="images-outline"
          color={f.access === 'full' ? C.green : C.orange}
          bg={f.access === 'full' ? C.greenDeep : C.orangeDeep}
          title="Photos access"
          value={f.access === 'full' ? 'Full' : f.access === 'limited' ? 'Some photos' : 'Off'}
          onPress={f.access === 'limited' ? () => Native?.pickMore().then(f.refresh) : undefined}
        />
        <Row icon="albums-outline" color={C.text} bg={C.line} title="Albums" sub="Photos › Albums › Frame: your crop sizes, Memories and Rejected" />
      </Group>

      <Group label="BACKUP" note="Your marks, crops and sorting are shared between your iPhone and iPad through iCloud.">
        <Row
          icon="cloud-outline"
          color={f.cloud === 'on' ? C.green : C.orange}
          bg={f.cloud === 'on' ? C.greenDeep : C.orangeDeep}
          title="iCloud"
          value={f.cloud === 'on' ? 'Synced' : f.cloud === 'waiting' ? 'Trying again soon' : 'Off'}
        />
      </Group>

      <Text style={{ color: '#6B7482', fontSize: 12, textAlign: 'center' }}>
        {`Frame ${Constants.expoConfig?.version ?? ''}${Updates.updateId ? ` · update ${Updates.updateId.slice(0, 6)}` : ''}`}
      </Text>
    </Page>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic.tick();
        onChange(v);
      }}
      trackColor={{ true: ACCENT, false: C.line }}
      thumbColor="#FFFFFF"
    />
  );
}

/** − 7% + : exact numbers, half a percent at a time. */
export function Stepper({ value, min, max, onChange, unit = '%' }: { value: number; min: number; max: number; onChange: (v: number) => void; unit?: string }) {
  const step = (d: number) => {
    const v = Math.round(Math.min(max, Math.max(min, value + d)) * 2) / 2;
    if (v !== value) {
      haptic.tick();
      onChange(v);
    }
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Less" onPress={() => step(-0.5)} hitSlop={6} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="remove" size={18} color={C.text} />
      </Pressable>
      <Text style={{ color: ACCENT, fontSize: 16, fontWeight: '700', minWidth: 52, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {value}
        {unit}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => step(0.5)} hitSlop={6} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="add" size={18} color={C.text} />
      </Pressable>
    </View>
  );
}

