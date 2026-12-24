import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Go } from '../../App';
import Photo from '../components/Photo';
import { Field } from '../components/ui';
import { useFrame } from '../frame';
import { clock } from '../sessions';
import { findByStamp, stampText } from '../stamp';
import { C } from '../theme';

/** Type the date you see on a wallpaper's stamp to jump to that photo. */
export default function FindPanel({ go }: { go: Go }) {
  const f = useFrame();
  const [q, setQ] = useState('');
  const found = q.trim().length >= 3 ? findByStamp(q, f.photos).slice(0, 40) : [];
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: C.text, fontSize: 24, fontWeight: '700' }}>Find a photo</Text>
      <Field label="Date on the stamp" value={q} onChangeText={setQ} placeholder="Oct 19, 2025  or  10/19/2025 2:14 PM" autoFocus autoCorrect={false} returnKeyType="search" />
      {q.trim().length >= 3 && !found.length ? <Text style={{ color: C.sub, fontSize: 14 }}>No photos from that day.</Text> : null}
      {found.map((p) => {
        const r = f.rec(p.key);
        const sizes = f.settings.sizes.filter((s) => r.crops[s.id]).map((s) => s.name);
        return (
          <Pressable key={p.key} accessibilityRole="button" onPress={() => go.show(p.key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: C.card }}>
            <View style={{ width: 72, height: 48, borderRadius: 8, overflow: 'hidden' }}>
              <Photo assetId={p.id} maxPx={240} style={{ width: '100%', height: '100%' }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>
                {stampText(p.t, false)} · {clock(new Date(p.t))}
              </Text>
              <Text style={{ color: C.sub, fontSize: 13 }} numberOfLines={1}>
                {sizes.length ? `Crops: ${sizes.join(', ')}` : r.verdict === 'memory' ? 'Memory' : r.verdict === 'reject' ? 'Rejected' : 'Not sorted yet'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
