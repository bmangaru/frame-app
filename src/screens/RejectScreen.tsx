import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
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
  const proof = !!f.settings.proofCopy;
  const go2 = (trash: boolean) => {
    go.back();
    f.reject(p, note, trash);
    // Crop steps to the very next photo, like Memory (not the next one missing a size).
    if (f.workPhotos.some((x) => x.key === p.key)) f.next();
  };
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
            <Text style={{ color: C.sub, fontSize: 12, fontWeight: '600', letterSpacing: 0.8 }}>{proof ? 'PROOF COPY · SAVED WITH THE REJECT' : 'WHAT FRAME MARKED'}</Text>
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
                <Text style={{ color: C.sub, fontSize: 15, paddingVertical: 14, lineHeight: 21 }}>Nothing marked on this photo. Mark the car and boat in Crop to have Frame measure it.</Text>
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
            <Text style={{ color: C.sub, fontSize: 12, lineHeight: 17 }}>
              {proof ? "Saved with the photo in Frame and in the proof copy's caption in Photos." : 'Saved with the photo in Frame. You see it on this photo in Crop (Rejected filter on the Start screen).'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Save a proof copy</Text>
                <Text style={{ color: C.sub, fontSize: 12, lineHeight: 17 }}>A marked-up copy next to the original. It also shows in your Photos timeline.</Text>
              </View>
              <Switch value={proof} onValueChange={(v) => f.setSettings({ proofCopy: v })} trackColor={{ true: C.red }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10, backgroundColor: C.redDeep, borderRadius: 16, padding: 14 }}>
              <Ionicons name="albums-outline" size={18} color={C.red} />
              <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, flex: 1 }}>
                <Text style={{ fontWeight: '700' }}>Reject</Text> puts it in the Rejected album{proof ? ' with its proof copy' : ''}; nothing is deleted until you tap Clean up. <Text style={{ fontWeight: '700' }}>Delete</Text> sends it
                straight to Recently Deleted in Photos (30 days to get it back).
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete: move to Recently Deleted in Photos"
                onPress={() => go2(true)}
                style={({ pressed }) => ({ flex: 1, height: 54, borderRadius: 16, borderWidth: 2, borderColor: C.red, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: pressed ? 0.7 : 1 })}
              >
                <Ionicons name="trash-outline" size={18} color={C.red} />
                <Text style={{ color: C.red, fontSize: 17, fontWeight: '700' }}>Delete</Text>
              </Pressable>
              <Button label="Reject" onPress={() => go2(false)} style={{ flex: 1, backgroundColor: C.red }} />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
