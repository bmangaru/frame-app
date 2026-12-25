import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { Go } from '../../App';
import Loading, { count } from '../components/Loading';
import Photo from '../components/Photo';
import { type AlbumInfo, useFrame } from '../frame';
import * as haptic from '../haptics';
import { ACCENT, C } from '../theme';

/** Your albums. Open all opens every photo in one, ready to work through in Crop. */
export default function AlbumsPanel({ go }: { go: Go }) {
  const f = useFrame();
  const [list, setList] = useState<AlbumInfo[] | null>(null);
  const [opening, setOpening] = useState<AlbumInfo | null>(null);
  useEffect(() => {
    let gone = false;
    f.albums().then((a) => !gone && setList(a));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (a: AlbumInfo) => {
    haptic.tap();
    setOpening(a);
    try {
      const photos = await f.albumPhotos(a);
      if (f.openWork(a.name, photos, undefined, `album:${a.id}`)) go.page({ name: 'work' });
      else f.say(`There are no photos in ${a.name}.`);
    } finally {
      setOpening(null);
    }
  };

  if (opening) return <Loading title={`Opening ${opening.name}`} detail={`${count(opening.count)} ${opening.count === 1 ? 'photo' : 'photos'}`} coverId={opening.cover} />;

  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text, fontSize: 24, fontWeight: '700' }}>Open an album</Text>
      <Text style={{ color: C.sub, fontSize: 14, marginBottom: 4 }}>One tap opens every photo in the album.</Text>
      {!list ? <ActivityIndicator color={ACCENT} style={{ marginVertical: 24 }} /> : null}
      {list && !list.length ? <Text style={{ color: C.sub, fontSize: 15 }}>No albums with photos yet.</Text> : null}
      {list?.map((a) => (
        <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`Open all ${a.count} photos in ${a.name}`} onPress={() => open(a)} disabled={!!opening} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: C.card }}>
          <View style={{ width: 54, height: 54, borderRadius: 12, overflow: 'hidden', backgroundColor: C.photo }}>
            {a.cover ? <Photo assetId={a.cover} maxPx={200} style={{ width: '100%', height: '100%' }} /> : <Ionicons name="albums-outline" size={24} color={C.sub} style={{ margin: 15 }} />}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>
              {a.name}
            </Text>
            <Text style={{ color: C.sub, fontSize: 13 }}>
              {count(a.count)} {a.count === 1 ? 'photo' : 'photos'}
            </Text>
          </View>
          <View style={{ paddingHorizontal: 12, height: 34, borderRadius: 999, backgroundColor: C.tealDeep, justifyContent: 'center' }}>
            <Text style={{ color: ACCENT, fontSize: 13, fontWeight: '700' }}>Open all</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}
