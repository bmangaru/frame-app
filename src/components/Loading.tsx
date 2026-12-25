import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ACCENT, C } from '../theme';
import Photo from './Photo';

/** "Opening Maxima UnEdit · 1,199 photos": shown while photos open, so it never looks like nothing is happening. */
export default function Loading({ title, detail, coverId, onCancel }: { title: string; detail?: string; coverId?: string | null; onCancel?: () => void }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} style={{ flex: 1, minHeight: 320, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 }}>
      {coverId ? (
        <View style={{ width: 160, height: 112, borderRadius: 16, overflow: 'hidden', opacity: 0.9 }}>
          <Photo assetId={coverId} maxPx={400} style={{ width: '100%', height: '100%' }} />
        </View>
      ) : null}
      <ActivityIndicator size="large" color={ACCENT} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: '800', textAlign: 'center' }}>{title}</Text>
        {detail ? <Text style={{ color: C.sub, fontSize: 14, textAlign: 'center' }}>{detail}</Text> : null}
      </View>
      {onCancel ? (
        <Pressable accessibilityRole="button" onPress={onCancel} style={{ marginTop: 6, paddingHorizontal: 18, height: 40, borderRadius: 999, backgroundColor: C.card, justifyContent: 'center' }}>
          <Text style={{ color: C.sub, fontSize: 14, fontWeight: '600' }}>Cancel</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 1199 → "1,199". */
export const count = (n: number) => n.toLocaleString('en-US');
