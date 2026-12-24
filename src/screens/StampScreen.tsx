import React from 'react';
import { Text, View } from 'react-native';
import type { Go } from '../../App';
import Page from '../components/Page';
import { Group, Row } from '../components/SettingsList';
import { useFrame } from '../frame';
import { stampText } from '../stamp';
import { C } from '../theme';
import { Toggle } from './SetupScreen';
import { SPOTS } from './SizeEditor';

/** The date stamp: white and quiet, so you can tell which photo is on your wallpaper. */
export default function StampScreen({ go }: { go: Go }) {
  const f = useFrame();
  const s = f.settings;
  const sample = stampText(new Date(2025, 9, 19, 14, 14).getTime(), s.stamp.time);
  return (
    <Page title="Date stamp" onBack={go.back}>
      <View style={{ height: 120, borderRadius: 18, backgroundColor: '#2B3440', overflow: 'hidden' }}>
        <Text style={{ position: 'absolute', left: 14, top: 12, color: C.faint, fontSize: 12 }}>Preview</Text>
        {s.stamp.on ? (
          <Text style={{ position: 'absolute', right: 16, bottom: 14, color: 'rgba(255,255,255,0.88)', fontSize: 14, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>{sample}</Text>
        ) : null}
      </View>
      <Group note="It's drawn into new crops; your originals never get one. Change it here and redo a crop to update it.">
        <Row title="Date stamp on new crops" right={<Toggle value={s.stamp.on} onChange={(v) => f.setSettings({ stamp: { ...s.stamp, on: v } })} />} />
        <Row title="Add the time" sub="Tells apart shots from the same day" right={<Toggle value={s.stamp.time} onChange={(v) => f.setSettings({ stamp: { ...s.stamp, time: v } })} />} />
      </Group>
      <Group label="WHERE IT GOES" note="These are the defaults for each size. In Crop you can drag the stamp to move it on any one photo.">
        {s.sizes
          .filter((z) => !z.hidden)
          .map((z) => (
            <Row key={z.id} title={z.name} value={SPOTS.find((x) => x.id === z.stamp)?.label ?? ''} onPress={() => go.page({ name: 'size', id: z.id })} />
          ))}
      </Group>
    </Page>
  );
}
