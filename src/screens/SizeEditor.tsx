import React, { useState } from 'react';
import { Text, View } from 'react-native';
import type { Go } from '../../App';
import Page from '../components/Page';
import { Group, Row } from '../components/SettingsList';
import { Button, Field, Pill } from '../components/ui';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { describeSize, moveSize, nameProblem, newSize, parseSize } from '../sizes';
import { ACCENT, C } from '../theme';
import type { StampSpot } from '../types';
import { Toggle } from './SetupScreen';

export const SPOTS: { id: StampSpot; label: string }[] = [
  { id: 'br', label: 'Bottom right' },
  { id: 'bm', label: 'Above swipe bar' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'off', label: 'Off' },
];

/** Add a crop size, or change one: name, shape, show or hide, where the date stamp goes. */
export default function SizeEditor({ id, go }: { id: string | null; go: Go }) {
  const f = useFrame();
  const sizes = f.settings.sizes;
  const size = id ? sizes.find((s) => s.id === id) ?? null : null;
  const [name, setName] = useState(size?.name ?? '');
  const [shape, setShape] = useState(size && !size.builtIn ? (size.w && size.h ? `${size.w}x${size.h}` : describeSize(size).split(' ')[0]) : '');
  const [stamp, setStamp] = useState<StampSpot>(size?.stamp ?? 'br');
  const nameIssue = name.trim() ? nameProblem(name, sizes, size?.id ?? null) : null;
  const spec = size?.builtIn ? null : parseSize(shape);
  const shapeIssue = size?.builtIn || !shape.trim() ? null : spec ? null : 'Type a shape like 4:3, or exact pixels like 2048x1536';
  const ok = !!name.trim() && !nameIssue && (size?.builtIn || !!spec);

  const save = () => {
    if (!ok) return;
    haptic.success();
    if (!size) {
      const made = newSize(name, spec!, `s${Date.now().toString(36)}`);
      f.setSettings({ sizes: [...sizes, { ...made, stamp }] });
    } else {
      // The album and iCloud Drive folder follow a new name.
      if (name.trim() !== size.name) f.renameSize(size, name.trim());
      const changed = { ...size, name: name.trim(), stamp, ...(spec ? { w: spec.w, h: spec.h, ratio: spec.ratio } : null) };
      f.setSettings({ sizes: sizes.map((s) => (s.id === size.id ? changed : s)) });
    }
    go.back();
  };

  return (
    <Page title={size ? size.name : 'Add a size'} onBack={go.back} right={<Pill label="Save" color={ok ? ACCENT : C.line} textColor={ok ? C.bg : C.sub} onPress={save} />}>
      <View style={{ gap: 14 }}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Four by three" autoCorrect={false} maxLength={24} />
        {nameIssue ? <Text style={{ color: C.orange, fontSize: 13 }}>{nameIssue}</Text> : null}
        {size?.builtIn ? (
          <Text style={{ color: C.sub, fontSize: 14 }}>{describeSize(size)}{size.from ? ' · made from your iPad crop' : ''}</Text>
        ) : (
          <>
            <Field label="Shape" value={shape} onChangeText={setShape} placeholder="4:3  or  2048x1536" autoCorrect={false} autoCapitalize="none" />
            <Text style={{ color: shapeIssue ? C.orange : C.sub, fontSize: 13 }}>{shapeIssue ?? (spec ? (spec.w ? `Saves at exactly ${spec.w} × ${spec.h}` : 'Saves as big as the photo allows') : 'A ratio saves as big as the photo allows; pixels save at exactly that size.')}</Text>
          </>
        )}
      </View>

      <Group label="DATE STAMP GOES">
        {SPOTS.map((s) => (
          <Row
            key={s.id}
            title={s.label}
            onPress={() => {
              haptic.tick();
              setStamp(s.id);
            }}
            right={stamp === s.id ? <Text style={{ color: ACCENT, fontSize: 17, fontWeight: '700' }}>✓</Text> : <View />}
          />
        ))}
      </Group>

      {size ? (
        <Group label="THIS SIZE">
          <Row title="Show in Crop" sub={size.hidden ? 'Hidden: its album and crops stay in Photos' : undefined} right={<Toggle value={!size.hidden} onChange={(v) => f.setSettings({ sizes: sizes.map((s) => (s.id === size.id ? { ...s, hidden: !v } : s)) })} />} />
          <Row
            title="Move up"
            onPress={() => f.setSettings({ sizes: moveSize(sizes, size.id, -1) })}
            right={<View />}
          />
          <Row title="Move down" onPress={() => f.setSettings({ sizes: moveSize(sizes, size.id, 1) })} right={<View />} />
        </Group>
      ) : null}

      {size && !size.builtIn ? (
        <Button
          label="Delete this size"
          kind="danger"
          onPress={() => {
            const before = sizes;
            haptic.thud();
            f.setSettings({ sizes: sizes.filter((s) => s.id !== size.id) });
            f.say(`Deleted ${size.name}. Its album and crops stay in Photos.`, () => f.setSettings({ sizes: before }));
            go.back();
          }}
        />
      ) : null}
    </Page>
  );
}
