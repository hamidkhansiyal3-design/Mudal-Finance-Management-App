import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useThemeStore from '../../store/themeStore';
import useAssistantStore from '../../store/assistantStore';
import useAuthStore from '../../store/authStore';
import typography from '../../constants/typography';

const SUGGESTIONS = [
  'I spent 1,200 on lunch today',
  'Set a 15,000 food budget for this month',
  'Create a goal to save 200,000 for a laptop in 8 months',
  'Make my Netflix subscription recurring monthly, 1,500',
  'How much did I spend on travel last month?',
  'Delete my last transaction',
];

const CARD_ICONS = {
  expense: 'arrow-up-circle',
  income: 'arrow-down-circle',
  budget: 'wallet',
  goal: 'flag',
  recurring: 'repeat',
  deleted: 'trash',
};

// The model is told to use plain text; strip stray markdown just in case.
const clean = (t) => (t || '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1').replace(/`/g, '').replace(/^#+\s*/gm, '');

// ─── small pieces ────────────────────────────────────────────────────────────
const TypingDots = ({ colors }) => {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(d, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.delay(320 - i * 160),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, []);
  return (
    <View style={{ flexDirection: 'row', gap: 5, paddingVertical: 6, paddingHorizontal: 4 }}>
      {dots.map((d, i) => (
        <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textSecondary, opacity: d }} />
      ))}
    </View>
  );
};

const ActionCard = ({ card, colors, styles }) => {
  const danger = card.kind === 'deleted';
  return (
    <View style={styles.actionCard}>
      <View style={[styles.actionIcon, { backgroundColor: danger ? colors.dangerLight : colors.primaryMuted }]}>
        <Ionicons name={CARD_ICONS[card.kind] || 'checkmark-circle'} size={18} color={danger ? colors.danger : colors.primaryDark} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.actionTitle} numberOfLines={1}>{card.title}</Text>
        {!!card.subtitle && <Text style={styles.actionSub} numberOfLines={2}>{card.subtitle}</Text>}
      </View>
      <Ionicons name="checkmark-circle" size={20} color={colors.success} />
    </View>
  );
};

const ConfirmCard = ({ item, onResolve, colors, styles }) => {
  const busy = item.status === 'loading';
  const settled = ['done', 'cancelled'].includes(item.status);
  const confirmBg = item.destructive ? colors.danger : colors.primaryDark;
  return (
    <View style={[styles.confirmCard, item.destructive && !settled && { borderColor: colors.danger }]}>
      <View style={styles.confirmHead}>
        <Ionicons name={item.destructive ? 'warning' : 'shield-checkmark'} size={18} color={item.destructive ? colors.danger : colors.primaryDark} />
        <Text style={styles.confirmTitle}>{item.title}</Text>
      </View>
      <Text style={styles.confirmBody}>{item.body}</Text>
      {item.status === 'error' && <Text style={[styles.confirmBody, { color: colors.danger, marginTop: 6 }]}>{item.error}</Text>}
      {settled ? (
        <Text style={styles.confirmDone}>{item.status === 'done' ? 'Confirmed' : 'Cancelled'}</Text>
      ) : (
        <View style={styles.confirmRow}>
          <TouchableOpacity style={[styles.confirmBtn, styles.confirmCancel]} disabled={busy} onPress={() => onResolve(item.token, false)}>
            <Text style={[styles.confirmBtnText, { color: colors.text }]}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: confirmBg }]} disabled={busy} onPress={() => onResolve(item.token, true)}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={[styles.confirmBtnText, { color: '#fff' }]}>{item.status === 'error' ? 'Retry' : item.confirmLabel || 'Yes'}</Text>}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const Message = React.memo(({ msg, colors, styles, onResolve }) => {
  const isUser = msg.role === 'user';
  return (
    <View style={[styles.msgRow, isUser ? styles.rowUser : styles.rowBot]}>
      {!isUser && (
        <View style={styles.avatar}>
          <Ionicons name="sparkles" size={14} color={colors.textOnPrimary} />
        </View>
      )}
      <View style={{ maxWidth: '82%' }}>
        {!!msg.text && (
          <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot, msg.isError && styles.bubbleError]}>
            <Text style={[styles.bubbleText, isUser ? styles.textUser : { color: msg.isError ? colors.danger : colors.text }]}>{clean(msg.text)}</Text>
          </View>
        )}
        {(msg.actions || []).map((c, i) => (
          <ActionCard key={`a${i}`} card={c} colors={colors} styles={styles} />
        ))}
        {(msg.pending || []).map((p) => (
          <ConfirmCard key={p.token} item={p} colors={colors} styles={styles} onResolve={(token, ok) => onResolve(msg.id, token, ok)} />
        ))}
      </View>
    </View>
  );
});

// ─── main sheet ──────────────────────────────────────────────────────────────
const AssistantChat = () => {
  const { colors } = useThemeStore();
  const styles = getStyles(colors);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const { isOpen, messages, isSending, close, sendMessage, resolvePending, clearChat, reset } = useAssistantStore();

  const [mounted, setMounted] = useState(false);
  const [input, setInput] = useState('');
  const anim = useRef(new Animated.Value(0)).current;
  const listRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      Animated.timing(anim, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(anim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => finished && setMounted(false));
    }
  }, [isOpen]);

  // Android back button closes the sheet
  useEffect(() => {
    if (!isOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [isOpen]);

  // Wipe the conversation on logout
  useEffect(() => {
    if (!token) reset();
  }, [token]);

  const scrollToEnd = useCallback(() => requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true })), []);
  useEffect(() => {
    scrollToEnd();
  }, [messages.length, isSending]);

  const send = (text) => {
    const t = (text ?? input).trim();
    if (!t || isSending) return;
    setInput('');
    sendMessage(t);
  };

  if (!mounted) return null;

  const firstName = user?.name?.split(' ')[0] || 'there';
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [height, 0] });
  const canSend = input.trim().length > 0 && !isSending;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.sheet, { transform: [{ translateY }] }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <View style={styles.headerBadge}>
            <Ionicons name="sparkles" size={20} color={colors.textOnPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Mudal Assistant</Text>
            <Text style={styles.headerSub}>Add, budget & track by chatting</Text>
          </View>
          {messages.length > 0 && (
            <TouchableOpacity onPress={clearChat} style={styles.headerBtn} accessibilityLabel="Clear chat">
              <Ionicons name="refresh" size={20} color={colors.text} />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={close} style={styles.headerBtn} accessibilityLabel="Close assistant">
            <Ionicons name="chevron-down" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        {/* Conversation */}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <Message msg={item} colors={colors} styles={styles} onResolve={resolvePending} />}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={scrollToEnd}
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyBadge}>
                <Ionicons name="sparkles" size={30} color={colors.textOnPrimary} />
              </View>
              <Text style={styles.emptyTitle}>Hi {firstName}! What can I do for you?</Text>
              <Text style={styles.emptySub}>Tell me in plain words. Try one of these:</Text>
              <View style={styles.chips}>
                {SUGGESTIONS.map((s) => (
                  <TouchableOpacity key={s} style={styles.chip} activeOpacity={0.7} onPress={() => send(s)}>
                    <Text style={styles.chipText}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
          ListFooterComponent={
            isSending ? (
              <View style={[styles.msgRow, styles.rowBot]}>
                <View style={styles.avatar}>
                  <Ionicons name="sparkles" size={14} color={colors.textOnPrimary} />
                </View>
                <View style={[styles.bubble, styles.bubbleBot]}>
                  <TypingDots colors={colors} />
                </View>
              </View>
            ) : null
          }
        />

        {/* Composer */}
        <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="e.g. I spent 500 on groceries"
            placeholderTextColor={colors.textTertiary}
            multiline
            maxLength={500}
            editable={!isSending}
            {...(Platform.OS === 'web' ? { rows: 1 } : {})}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={() => Platform.OS === 'web' && send()}
          />
          <TouchableOpacity
            onPress={() => send()}
            disabled={!canSend}
            activeOpacity={0.8}
            style={[styles.sendBtn, { backgroundColor: canSend ? colors.primary : colors.surfaceMuted }]}
            accessibilityLabel="Send message"
          >
            <Ionicons name="arrow-up" size={22} color={canSend ? colors.textOnPrimary : colors.textTertiary} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
};

const getStyles = (colors) =>
  StyleSheet.create({
    sheet: { backgroundColor: colors.background, zIndex: 100, elevation: 100 },

    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 20,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
      backgroundColor: colors.background,
    },
    headerBadge: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { ...typography.h3, color: colors.text },
    headerSub: { ...typography.caption, color: colors.textSecondary },
    headerBtn: {
      width: 40, height: 40, borderRadius: 13, backgroundColor: colors.surface,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderLight,
    },

    listContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },

    empty: { alignItems: 'center', paddingTop: 28, paddingHorizontal: 4 },
    emptyBadge: { width: 64, height: 64, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
    emptyTitle: { ...typography.h2, color: colors.text, textAlign: 'center' },
    emptySub: { ...typography.body, color: colors.textSecondary, marginTop: 6, marginBottom: 20, textAlign: 'center' },
    chips: { width: '100%', gap: 10 },
    chip: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 16 },
    chipText: { ...typography.bodyMedium, color: colors.primaryDark },

    msgRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 12, gap: 8 },
    rowUser: { justifyContent: 'flex-end' },
    rowBot: { justifyContent: 'flex-start' },
    avatar: { width: 26, height: 26, borderRadius: 9, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },

    bubble: { borderRadius: 20, paddingVertical: 10, paddingHorizontal: 14 },
    bubbleUser: { backgroundColor: colors.primary, borderBottomRightRadius: 6, alignSelf: 'flex-end' },
    bubbleBot: { backgroundColor: colors.surface, borderBottomLeftRadius: 6, borderWidth: 1, borderColor: colors.borderLight },
    bubbleError: { backgroundColor: colors.dangerLight, borderColor: colors.danger },
    bubbleText: { ...typography.body },
    textUser: { color: colors.textOnPrimary },

    actionCard: {
      flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8,
      backgroundColor: colors.surface, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.borderLight,
    },
    actionIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    actionTitle: { ...typography.bodySemibold, color: colors.text },
    actionSub: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },

    confirmCard: { marginTop: 8, backgroundColor: colors.surface, borderRadius: 18, padding: 14, borderWidth: 1.5, borderColor: colors.border },
    confirmHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    confirmTitle: { ...typography.bodySemibold, color: colors.text },
    confirmBody: { ...typography.small, color: colors.textSecondary },
    confirmRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
    confirmBtn: { flex: 1, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    confirmCancel: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
    confirmBtnText: { ...typography.buttonSmall },
    confirmDone: { ...typography.captionMedium, color: colors.textSecondary, marginTop: 10 },

    composer: {
      flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 10,
      backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.borderLight,
    },
    input: {
      flex: 1, maxHeight: 120, minHeight: 46, borderRadius: 23, paddingHorizontal: 18,
      paddingTop: Platform.OS === 'ios' ? 13 : 10, paddingBottom: Platform.OS === 'ios' ? 13 : 10,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, color: colors.text, ...typography.body,
    },
    sendBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  });

export default AssistantChat;
