import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Go } from '../../App';
import { bestOf, tagOf, type Tag } from '../checks';
import Photo from '../components/Photo';
import { Button, TopBar } from '../components/ui';
import { useFrame } from '../frame';
import { sessionTitle } from '../sessions';
import { ACCENT, C } from '../theme';

const TAG: Record<Exclude<Tag, null> | 'best', { label: string; fg: string; bg: string }> = {
  best: { label: 'Best', fg: ACCENT, bg: C.tealDeep },
  close: { label: 'Close', fg: C.green, bg: C.greenDeep },
  middle: { label: 'Middle', fg: C.green, bg: C.greenDeep },
  lined: { label: 'Lined up', fg: C.green, bg: C.greenDeep },
  far: { label: 'Too far', fg: C.red, bg: C.redDeep },
  off: { label: 'Off center', fg: C.red, bg: C.redDeep },
  turned: { label: 'Turned', fg: C.red, bg: C.redDeep },
};

/** One shoot at a glance: what Frame found in each photo, and Clean up at the end. */
export default function SessionScreen({ id, go }: { id: string; go: Go }) {
  const f = useFrame();
  const { width } = useWindowDimensions();
  const s = f.sessions.find((x) => x.id === id);
  if (!s) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar title="Shoot" onBack={go.back} />
      </SafeAreaView>
    );
  }
  const keys = s.photos.map((p) => p.key);
  const best = bestOf(keys, f.state.photos, f.settings);
  const tags = s.photos.map((p) => (p.key === best ? 'best' : tagOf(f.rec(p.key).marks, f.settings)));
  const good = tags.filter((t) => t === 'close' || t === 'middle' || t === 'lined').length;
  const flagged = tags.filter((t) => t === 'far' || t === 'off' || t === 'turned').length;
  const marked = s.photos.filter((p) => f.rec(p.key).marks).length;
  const n = f.cleanupCount(s);
  const cols = width >= 900 ? 8 : width >= 600 ? 6 : 4;
  const cell = (Math.min(width, 1100) - 32 - (cols - 1) * 6) / cols;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      <TopBar title="Shoot" onBack={go.back} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, width: '100%', maxWidth: 1100, alignSelf: 'center' }}>
        <View style={{ gap: 2 }}>
          <Text style={{ color: C.sub, fontSize: 12, fontWeight: '600', letterSpacing: 0.8, textTransform: 'uppercase' }}>
            {s.id === f.sessions[0]?.id ? 'Latest shoot · ' : ''}
            {sessionTitle(s.start, Date.now())}
          </Text>
          <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{s.photos.length} photos</Text>
        </View>
        {marked ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 16, backgroundColor: C.tealDeep }}>
            <Ionicons name={f.tracking[s.id] ? 'sync-outline' : 'checkmark'} size={18} color={ACCENT} />
            <Text style={{ color: C.text, fontSize: 13, flex: 1, lineHeight: 18 }}>
              {f.tracking[s.id] ? 'Following the car and boat through this shoot…' : `Car and boat on ${marked} of ${s.photos.length} photos, from what you marked.`}
            </Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat value={best ? 1 : 0} label="Best" color={ACCENT} />
          <Stat value={good} label="Good" color={C.green} />
          <Stat value={flagged} label="Flagged" color={C.red} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {s.photos.map((p, i) => {
            const r = f.rec(p.key);
            const t = tags[i];
            const look = t ? TAG[t] : null;
            const edge = r.verdict === 'reject' ? C.red : r.verdict === 'memory' ? C.purple : t === 'best' ? ACCENT : 'transparent';
            return (
              <Pressable key={p.key} accessibilityRole="button" accessibilityLabel={`Photo ${i + 1}${look ? `, ${look.label}` : ''}`} onPress={() => go.show(p.key)} style={{ width: cell, height: cell * 0.68, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: edge }}>
                <Photo assetId={p.id} maxPx={360} style={{ width: '100%', height: '100%' }} />
                {look ? (
                  <View style={{ position: 'absolute', left: 4, bottom: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: look.bg }}>
                    <Text style={{ color: look.fg, fontSize: 10, fontWeight: '800' }}>{look.label}</Text>
                  </View>
                ) : null}
                {Object.keys(r.crops).length ? <Ionicons name="checkmark-circle" size={16} color={C.green} style={{ position: 'absolute', right: 4, top: 4 }} /> : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={{ padding: 16, paddingTop: 8, gap: 8, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="Review" onPress={() => go.show(s.photos[0].key)} style={{ flex: 1, backgroundColor: ACCENT }} />
          <Button label={n ? `Clean up ${n}` : 'Nothing to clean up'} kind="danger" disabled={!n} onPress={() => f.cleanup(s)} style={{ flex: 1, backgroundColor: C.redDeep }} />
        </View>
        <Text style={{ color: C.sub, fontSize: 12, textAlign: 'center', lineHeight: 17 }}>
          Clean up moves this shoot's rejects, their proofs and any crops you redid to Recently Deleted. iOS asks first, and you have 30 days to get them back.
        </Text>
      </View>
    </SafeAreaView>
  );
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.card, borderRadius: 16, padding: 12, gap: 2 }}>
      <Text style={{ color, fontSize: 24, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: C.sub, fontSize: 12 }}>{label}</Text>
    </View>
  );
}
