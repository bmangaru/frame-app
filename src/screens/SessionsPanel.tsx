import React from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Go } from '../../App';
import Photo from '../components/Photo';
import { useFrame } from '../frame';
import * as haptic from '../haptics';
import { sessionTitle } from '../sessions';
import { ACCENT, C } from '../theme';

/** Pick a shoot to review. Newest first. */
export default function SessionsPanel({ go }: { go: Go }) {
  const f = useFrame();
  const list = f.sessions.slice(0, 60);
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: C.text, fontSize: 24, fontWeight: '700' }}>Shoots</Text>
      {list.map((s, i) => {
        const on = s.id === f.session?.id;
        const done = s.photos.filter((p) => {
          const r = f.rec(p.key);
          return r.verdict || Object.keys(r.crops).length;
        }).length;
        return (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptic.tick();
              go.show(s.photos[0].key);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: on ? C.tealDeep : C.card }}
          >
            <View style={{ width: 72, height: 48, borderRadius: 8, overflow: 'hidden' }}>
              <Photo assetId={s.photos[0].id} maxPx={240} style={{ width: '100%', height: '100%' }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{sessionTitle(s.start, Date.now())}</Text>
              <Text style={{ color: C.sub, fontSize: 13 }}>
                {s.photos.length} photo{s.photos.length === 1 ? '' : 's'}
                {done ? ` · ${done} sorted` : ''}
                {i === 0 ? ' · latest' : ''}
              </Text>
            </View>
            {on ? <Text style={{ color: ACCENT, fontSize: 13, fontWeight: '700' }}>Open</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
