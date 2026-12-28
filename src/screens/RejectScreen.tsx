import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Go } from '../../App';
import { assess } from '../checks';
import { ShapesLayer } from '../components/Overlays';
import Photo from '../components/Photo';
import { Button, TopBar } from '../components/ui';
import { useFrame } from '../frame';
import { proofShapes } from '../proof';
import { C } from '../theme';

/** Before rejecting: the proof copy Frame will save, and why. */
export default function RejectScreen({ photoKey, go }: { photoKey: string; go: Go }) {
  const f = useFrame();
  const p = f.byKey.get(photoKey);
  const { width } = useWindowDimensions();
  const done = p ? f.rec(p.key).verdict === 'reject' : false;
  const [note, setNote] = useState(() => (p ? (f.rec(p.key).note ?? '') : ''));
  if (!p) return null;
  const m = f.rec(p.key).marks;
  const flags = assess(m, f.settings);
  const bad = flags.filter((x) => x.bad);
  const w = Math.min(width - 32, 720);
  const h = (w * p.h) / p.w;
  const title = bad[0]
    ? bad[0].kind === 'boatFar'
      ? `Boat too far · ${Math.round(bad[0].value * 10) / 10}%`
      : bad[0].kind === 'carTurn'
        ? `Car turned · ${Math.round(bad[0].value * 10) / 10}%`
        : `Boat off by ${Math.round(bad[0].value * 10) / 10}%`
    : done
      ? 'Rejected'
      : 'Reject this photo?';
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      <TopBar title="Reject" onBack={go.back} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, alignItems: 'center' }}>
          <View style={{ width: '100%', maxWidth: 720, gap: 4 }}>
            <Text style={{ color: C.sub, fontSize: 12, fontWeight: '600', letterSpacing: 0.8 }}>PROOF COPY · SAVED WITH THE REJECT</Text>
            <Text style={{ color: C.text, fontSize: 28, fontWeight: '800' }}>{title}</Text>
          </View>
          <View style={{ width: w, height: h, borderRadius: 12, overflow: 'hidden' }}>
            <Photo assetId={p.id} maxPx={2000} style={{ width: w, height: h }} />
            <ShapesLayer shapes={proofShapes(m, f.settings, p.w / p.h)} w={w} h={h} />
          </View>
          <View style={{ width: '100%', maxWidth: 720, gap: 10 }}>
            <Text style={{ color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 }}>{bad.length ? 'WHY IT FAILED' : 'WHAT FRAME MEASURED'}</Text>
            <View style={{ backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 16 }}>
              {flags.length ? (
                flags.map((x, i) => (
                  <View key={x.kind} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 13, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                    <Ionicons name={x.bad ? 'alert-circle' : 'checkmark-circle'} size={18} color={x.bad ? C.red : C.green} />
                    <Text style={{ color: x.bad ? C.red : C.text, fontSize: 15, flex: 1 }}>{x.text}</Text>
                  </View>
                ))
              ) : (
                <Text style={{ color: C.sub, fontSize: 15, paddingVertical: 14, lineHeight: 21 }}>Nothing marked on this photo, so the proof copy just says Rejected. Mark the car and boat in Crop to have Frame measure it.</Text>
              )}
            </View>
            <Text style={{ color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 6 }}>YOUR NOTE</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Why are you rejecting it? (optional)"
              placeholderTextColor={C.sub}
              multiline
              maxLength={500}
              style={{ backgroundColor: C.card, color: C.text, borderRadius: 18, padding: 16, paddingTop: 14, fontSize: 15, lineHeight: 21, minHeight: 96, textAlignVertical: 'top' }}
            />
            <Text style={{ color: C.sub, fontSize: 12, lineHeight: 17 }}>Saved with the photo and in the proof copy's caption in Photos, so you'll see it when you clean up.</Text>
            <View style={{ flexDirection: 'row', gap: 10, backgroundColor: C.redDeep, borderRadius: 16, padding: 14 }}>
              <Ionicons name="albums-outline" size={18} color={C.red} />
              <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, flex: 1 }}>
                The original and this marked copy both go to <Text style={{ fontWeight: '700' }}>Rejected</Text>, side by side. Nothing is deleted until you tap Clean up.
              </Text>
            </View>
          </View>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 10, padding: 16, paddingTop: 8, width: '100%', maxWidth: 752, alignSelf: 'center' }}>
          {done ? (
            <Button
              label="Save note"
              onPress={() => {
                f.setNote(p, note);
                go.back();
              }}
              style={{ flex: 1 }}
            />
          ) : (
            <>
              <Button label="Keep it" kind="secondary" onPress={go.back} style={{ flex: 1 }} />
              <Button
                label="Reject"
                onPress={() => {
                  go.back();
                  f.reject(p, note);
                  // Crop moves on to the next photo, like Memory.
                  if (f.workPhotos.some((x) => x.key === p.key)) f.next(f.lastSize ?? undefined);
                }}
                style={{ flex: 1, backgroundColor: C.red }}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
