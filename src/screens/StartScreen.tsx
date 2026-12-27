import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Go } from '../../App';
import Photo from '../components/Photo';
import Loading from '../components/Loading';
import { Button, IconButton } from '../components/ui';
import { useFrame } from '../frame';
import type { PhotoInfo } from '../types';
import * as haptic from '../haptics';
import { ACCENT, C } from '../theme';

/** Where Frame opens: pick photos with Apple's picker, or open a whole album. Then you work through them in Crop. */
export default function StartScreen({ go }: { go: Go }) {
  const f = useFrame();
  const [picking, setPicking] = useState(false);
  if (f.access !== 'full' && f.access !== 'limited') return <AccessGate />;
  if (picking)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <Loading title="Getting your photos" detail="Pick in Apple's window, then Add" />
      </SafeAreaView>
    );

  const pick = async () => {
    haptic.tap();
    setPicking(true);
    try {
      const list = await f.pickPhotos();
      if (f.openWork(`Picked · ${list.length} ${list.length === 1 ? 'photo' : 'photos'}`, list)) go.page({ name: 'work' });
    } finally {
      setPicking(false);
    }
  };

  const cur = f.work && f.workPhotos.length ? f.workPhotos[Math.min(f.work.index, f.workPhotos.length - 1)] : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8 }}>
        <View style={{ gap: 2 }}>
          <Text style={st.kicker}>FRAME</Text>
          <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>Choose photos</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <IconButton name="search-outline" label="Find by date" onPress={() => go.sheet({ name: 'find' })} />
          <IconButton name="settings-outline" label="Setup" onPress={() => go.page({ name: 'setup' })} />
        </View>
      </View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {cur && f.work ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Continue ${f.work.title}`} onPress={() => go.page({ name: 'work' })} style={[st.card, { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }]}>
            <View style={{ width: 72, height: 54, borderRadius: 10, overflow: 'hidden' }}>
              <Photo assetId={cur.id} maxPx={240} style={{ width: '100%', height: '100%' }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>CONTINUE</Text>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>
                {f.work.title}
              </Text>
              <Text style={{ color: C.sub, fontSize: 13 }}>
                {Math.min(f.work.index, f.workPhotos.length - 1) + 1} of {f.workPhotos.length}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={C.sub} />
          </Pressable>
        ) : null}
        <BigButton label="Pick photos" icon="images-outline" strong onPress={pick} busy={picking} />
        <BigButton
          label="Open an album"
          icon="albums-outline"
          onPress={() => {
            haptic.tap();
            go.sheet({ name: 'albums' });
          }}
        />
        <Filters go={go} />
        {f.access === 'limited' ? (
          <Text style={{ color: C.sub, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>Frame can only see some of your photos. Settings › Apps › Frame › Photos › Full Access lets it see them all.</Text>
        ) : null}
        {f.cleanupAllCount ? (
          <Pressable accessibilityRole="button" onPress={() => f.cleanupEverything()} style={[st.card, { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }]}>
            <Ionicons name="trash-outline" size={18} color={C.red} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>Clean up {f.cleanupAllCount}</Text>
              <Text style={{ color: C.sub, fontSize: 13, lineHeight: 18 }}>Rejects, their proofs and old crops go to Recently Deleted. iOS asks first, and you have 30 days to undo.</Text>
            </View>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Quick filters: every photo you've cropped for a size (to go back and redo them), plus Memories and Rejected.
 * Each opens in Crop like an album, and remembers where you were.
 */
function Filters({ go }: { go: Go }) {
  const f = useFrame();
  const groups = useMemo(() => {
    const recs = Object.entries(f.state.photos);
    const pick = (test: (r: (typeof recs)[number][1]) => boolean) =>
      recs
        .filter(([, r]) => test(r))
        .map(([k]) => f.byKey.get(k))
        .filter((p): p is PhotoInfo => !!p)
        .sort((a, b) => a.t - b.t);
    const out: { id: string; label: string; list: PhotoInfo[]; tone: 'size' | 'memory' | 'reject' }[] = [];
    for (const s of f.settings.sizes.filter((x) => !x.hidden)) {
      const list = pick((r) => !!r.crops?.[s.id]);
      if (list.length) out.push({ id: `crops:${s.id}`, label: s.name, list, tone: 'size' });
    }
    const mem = pick((r) => r.verdict === 'memory');
    if (mem.length) out.push({ id: 'verdict:memory', label: 'Memories', list: mem, tone: 'memory' });
    const rej = pick((r) => r.verdict === 'reject');
    if (rej.length) out.push({ id: 'verdict:reject', label: 'Rejected', list: rej, tone: 'reject' });
    return out;
  }, [f.state.photos, f.byKey, f.settings.sizes]);
  if (!groups.length) return null;
  return (
    <View style={{ gap: 10, marginTop: 10 }}>
      <Text style={st.kicker}>CROPPED FOR</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {groups.map((g) => {
          const fg = g.tone === 'memory' ? C.purple : g.tone === 'reject' ? C.red : ACCENT;
          const bg = g.tone === 'memory' ? C.purpleDeep : g.tone === 'reject' ? C.redDeep : C.tealDeep;
          return (
            <Pressable
              key={g.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${g.list.length} ${g.label} photos`}
              onPress={() => {
                haptic.tap();
                if (f.openWork(g.tone === 'size' ? `${g.label} crops` : g.label, g.list, undefined, g.id)) go.page({ name: 'work' });
              }}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: bg, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={{ color: fg, fontSize: 15, fontWeight: '700' }}>{g.label}</Text>
              <Text style={{ color: fg, fontSize: 13, opacity: 0.8 }}>{g.list.length.toLocaleString('en-US')}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function BigButton({ label, icon, onPress, strong, busy }: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void; strong?: boolean; busy?: boolean }) {
  const fg = strong ? C.bg : ACCENT;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [{ height: 72, borderRadius: 20, backgroundColor: strong ? ACCENT : C.tealDeep, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, opacity: pressed ? 0.8 : 1 }]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Ionicons name={icon} size={24} color={fg} />}
      <Text style={{ color: fg, fontSize: 18, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}

function AccessGate() {
  const f = useFrame();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 24, justifyContent: 'center' }}>
      <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 18, backgroundColor: C.tealDeep, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="images-outline" size={34} color={ACCENT} />
        </View>
        <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>Frame needs your photos</Text>
        <Text style={{ color: C.sub, fontSize: 16, lineHeight: 23 }}>
          You pick photos or open an album, then crop, keep or reject each one. Frame keeps its albums (Memories, Rejected and your crop sizes) in a Frame folder in Photos.
        </Text>
        {f.access === 'denied' ? (
          <Text style={{ color: C.orange, fontSize: 15, lineHeight: 21 }}>Photos access is off for Frame. Turn it on in the Settings app › Apps › Frame › Photos › Full Access.</Text>
        ) : (
          <Button label="Allow Photos" onPress={f.askAccess} style={{ backgroundColor: ACCENT }} />
        )}
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  kicker: { color: C.sub, fontSize: 12, fontWeight: '600', letterSpacing: 0.8 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14 },
});
