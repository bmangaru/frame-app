import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import OverlayFrame from './src/components/Overlay';
import Sheet from './src/components/Sheet';
import { FrameProvider, useFrame } from './src/frame';
import { FLICK, listEnter, listExit, MOTION, timing } from './src/motion';
import AlbumsPanel from './src/screens/AlbumsPanel';
import CropScreen from './src/screens/CropScreen';
import FindPanel from './src/screens/FindPanel';
import LookScreen from './src/screens/LookScreen';
import RejectScreen from './src/screens/RejectScreen';
import SetupScreen from './src/screens/SetupScreen';
import SizeEditor from './src/screens/SizeEditor';
import StartScreen from './src/screens/StartScreen';
import StampScreen from './src/screens/StampScreen';
import { sessionTitle } from './src/sessions';
import { ACCENT, C } from './src/theme';
import UpdateGate from './src/UpdateGate';

/** Full pages that slide in from the right. Add new ones here and in renderPage. */
export type PageName =
  | { name: 'work' }
  | { name: 'reject'; key: string }
  | { name: 'setup' }
  | { name: 'size'; id: string | null }
  | { name: 'stamp' }
  | { name: 'look'; key: string | null };
/** Sheets that rise from the bottom. */
export type SheetName = { name: 'albums' } | { name: 'find' };

export type Go = {
  page: (p: PageName) => void;
  sheet: (s: SheetName) => void;
  back: () => void;
  /** Open a photo's shoot in Crop, at that photo. */
  show: (key: string) => void;
};

type Entry = { key: number; page: PageName };

function Router() {
  const frame = useFrame();
  const [pages, setPages] = useState<Entry[]>([]);
  const [closing, setClosing] = useState<number | null>(null);
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [shown, setShown] = useState<SheetName | null>(null);
  const nextKey = useRef(1);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);

  /** iOS can't open a sheet while another is closing, so wait for it. */
  const afterSheet = useCallback((fn: () => void) => {
    clearTimeout(later.current);
    if (!sheetRef.current) return fn();
    setSheet(null);
    later.current = setTimeout(fn, MOTION.base + 150);
  }, []);

  const go: Go = useMemo(
    () => ({
      page: (page) => afterSheet(() => setPages((s) => [...s, { key: nextKey.current++, page }])),
      sheet: (next) =>
        afterSheet(() => {
          setShown(next);
          setSheet(next);
        }),
      back: () => {
        const top = pagesRef.current[pagesRef.current.length - 1];
        if (top) setClosing((c) => c ?? top.key);
      },
      show: (key) => {
        const s = frame.sessions.find((x) => x.photos.some((p) => p.key === key));
        const p = frame.byKey.get(key);
        const list = s?.photos ?? (p ? [p] : []);
        if (!frame.openWork(s ? `Shoot · ${sessionTitle(s.start, Date.now())}` : 'Shared photo', list, key)) return;
        afterSheet(() => setPages([{ key: nextKey.current++, page: { name: 'work' } }]));
      },
    }),
    [afterSheet, frame],
  );

  // A photo sent with the share button opens straight in Crop, with the rest of its shoot.
  useEffect(() => {
    if (!frame.opened) return;
    go.show(frame.opened.key);
    frame.clearOpened();
  }, [frame.opened, frame, go]);

  if (!frame.ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StartScreen go={go} />
      {pages.map((e) => (
        <OverlayFrame
          key={e.key}
          kind="push"
          closing={closing === e.key}
          onClosed={() => {
            setPages((s) => s.filter((x) => x.key !== e.key));
            setClosing(null);
          }}
          onDismiss={() => setPages((s) => s.filter((x) => x.key !== e.key))}
        >
          {renderPage(e.page, go)}
        </OverlayFrame>
      ))}
      <Sheet visible={!!sheet} onClose={() => setSheet(null)}>
        <SheetBody>
          {shown?.name === 'albums' ? <AlbumsPanel go={go} /> : null}
          {shown?.name === 'find' ? <FindPanel go={go} /> : null}
        </SheetBody>
      </Sheet>
      <NoticeBar />
      <BusyBar />
    </View>
  );
}

function SheetBody({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: Math.max(20, insets.bottom) + 8 }}>
      {children}
    </ScrollView>
  );
}

/** How far down from the top notices sit: under the screen's title row. */
const NOTICE_TOP = 64;

/** A short line at the top ("Added to Memories"), sometimes with Undo. Swipe it up, or tap it, to close it. */
function NoticeBar() {
  const { notice, clearNotice, busy } = useFrame();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice?.id]);
  const swipe = Gesture.Pan()
    .activeOffsetY([-8, 8])
    .onUpdate((e) => {
      y.value = Math.min(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY < -24 || e.velocityY < -FLICK) {
        y.value = withTiming(-160, timing(MOTION.fast), (done) => {
          if (done) scheduleOnRN(clearNotice);
        });
      } else {
        y.value = withTiming(0, timing(MOTION.fast));
      }
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: 1 + y.value / 160 }));
  if (!notice || busy) return null;
  return (
    <Animated.View key={notice.id} entering={listEnter} exiting={listExit} style={{ position: 'absolute', left: 16, right: 16, top: insets.top + NOTICE_TOP, alignItems: 'center' }}>
      <GestureDetector gesture={swipe}>
        <Animated.View style={[{ width: '100%', maxWidth: 520 }, style]}>
          {notice.undo ? (
            <View style={[nb.box, { paddingLeft: 18, paddingRight: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
              <Text accessibilityRole="alert" style={{ color: C.text, fontSize: 15, flexShrink: 1 }}>
                {notice.text}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  notice.undo?.();
                  clearNotice();
                }}
                style={{ height: 44, paddingHorizontal: 14, justifyContent: 'center' }}
              >
                <Text style={{ color: ACCENT, fontSize: 15, fontWeight: '700' }}>Undo</Text>
              </Pressable>
              <View style={nb.grip} />
            </View>
          ) : (
            <Pressable accessibilityRole="alert" accessibilityHint="Swipe up or tap to close" onPress={clearNotice} style={[nb.box, { paddingHorizontal: 18, paddingVertical: 14, justifyContent: 'center' }]}>
              <Text style={{ color: C.text, fontSize: 15, lineHeight: 20, textAlign: 'center' }}>{notice.text}</Text>
              <View style={nb.grip} />
            </Pressable>
          )}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** "Saving Vertical…" while a crop or proof is being made. Sits at the top, out of the way of your buttons. */
function BusyBar() {
  const { busy } = useFrame();
  const insets = useSafeAreaInsets();
  if (!busy) return null;
  return (
    <Animated.View pointerEvents="none" entering={listEnter} exiting={listExit} style={{ position: 'absolute', left: 16, right: 16, top: insets.top + NOTICE_TOP, alignItems: 'center' }}>
      <View accessibilityRole="progressbar" style={[nb.box, { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18 }]}>
        <ActivityIndicator color={ACCENT} />
        <Text style={{ color: C.text, fontSize: 15 }}>{busy}</Text>
      </View>
    </Animated.View>
  );
}

const nb = StyleSheet.create({
  box: { minHeight: 56, backgroundColor: '#2A313B', borderRadius: 16, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  grip: { position: 'absolute', left: '50%', bottom: 5, width: 36, height: 4, marginLeft: -18, borderRadius: 2, backgroundColor: '#5A6472' },
});

function renderPage(page: PageName, go: Go) {
  switch (page.name) {
    case 'work':
      return <CropScreen go={go} />;
    case 'reject':
      return <RejectScreen photoKey={page.key} go={go} />;
    case 'setup':
      return <SetupScreen go={go} />;
    case 'size':
      return <SizeEditor id={page.id} go={go} />;
    case 'stamp':
      return <StampScreen go={go} />;
    case 'look':
      return <LookScreen photoKey={page.key} go={go} />;
  }
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <SafeAreaProvider>
        <UpdateGate>
          <FrameProvider>
            <Router />
          </FrameProvider>
        </UpdateGate>
        <StatusBar style="light" />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
