import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';
import { CalendarClock } from 'lucide-react-native';
import Modal from './ui/Modal';
import { Text } from './ui/Text';
import { TouchableOpacity } from './ui/Touchable';
import IsoIcon from './iso/IsoIcon';
import { useTheme } from '../context/ThemeContext';
import { jobService } from '../services/jobService';
import { TIME_SLOTS, isSlotOver, jobTimeText, nextDays } from '../utils/jobTime';

const SLOTS = TIME_SLOTS.filter((s) => s.startHour);

/**
 * The booked time with "Change time". Before a worker is hired the customer changes it at once; after that
 * the other person has to accept. onChanged gets the changed job fields.
 */
const RescheduleCard = ({ job, role, onChanged, style }) => {
  const { theme, isDarkMode } = useTheme();
  const styles = createStyles(theme, isDarkMode);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(null);
  const [slotId, setSlotId] = useState(null);

  const isOpenJob = role === 'CUSTOMER' && ['BROADCASTING', 'QUOTES_RECEIVED'].includes(job?.status);
  if (!job?._id || !(isOpenJob || job.status === 'ALLOCATED')) return null;

  const asked = job.reschedule?.requestedAt ? job.reschedule : null;
  const isMine = asked?.requestedBy === role;
  const days = nextDays(7);
  const slot = SLOTS.find((s) => s.id === slotId);
  const ready = day && slot && !isSlotOver(slot, day);

  const openSheet = () => {
    const booked = job.preferredDate ? new Date(job.preferredDate).toDateString() : '';
    setDay(days.find((d) => d.toDateString() === booked) || days[0]);
    setSlotId(null);
    setOpen(true);
  };

  const send = async (call, done) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await call();
      // A closed request is missing in the answer, so it is cleared here
      onChanged?.({ reschedule: null, ...(res?.data?.data || {}) });
      setOpen(false);
      if (done) Alert.alert(done.title, done.message);
    } catch (e) {
      Alert.alert('Could not change the time', e?.response?.data?.message || 'Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = () => send(
    () => jobService.reschedule(job._id, { preferredDate: day.toISOString(), timeSlot: slot.id }),
    isOpenJob
      ? { title: 'Time changed', message: 'Workers will see the new time.' }
      : { title: 'Request sent', message: 'The time changes when the other person accepts it.' }
  );
  const respond = (accept) => send(() => jobService.respondReschedule(job._id, { accept, requestedAt: asked.requestedAt }));

  return (
    <View style={[styles.card, style]}>
      <View style={styles.row}>
        <View style={styles.icon}><CalendarClock size={20} color={theme.colors.primary} /></View>
        <View style={styles.flex}>
          <Text style={styles.label}>Booked time</Text>
          <Text style={styles.value}>{jobTimeText(job.preferredDate || job.createdAt, job.timeSlot)}</Text>
        </View>
        {!asked && (
          <TouchableOpacity style={styles.changeBtn} onPress={openSheet} accessibilityRole="button">
            <Text style={styles.changeText}>Change time</Text>
          </TouchableOpacity>
        )}
      </View>

      {asked && (
        <View style={styles.request}>
          <Text style={styles.requestTitle}>{isMine ? 'You asked for a new time' : 'New time requested'}</Text>
          <Text style={styles.value}>{jobTimeText(asked.preferredDate, asked.timeSlot)}</Text>
          {isMine ? (
            <Text style={styles.hint}>Waiting for the other person to accept. Until then the booked time stays.</Text>
          ) : null}
          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, styles.btnPlain]} onPress={() => respond(false)} disabled={busy}>
              <Text style={styles.btnPlainText}>{isMine ? 'Take back request' : 'Decline'}</Text>
            </TouchableOpacity>
            {!isMine && (
              <TouchableOpacity style={[styles.btn, styles.btnMain]} onPress={() => respond(true)} disabled={busy}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.btnMainText}>Accept</Text>}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text style={styles.sheetTitle}>Choose a new time</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
              {days.map((d, i) => {
                const on = day?.toDateString() === d.toDateString();
                return (
                  <TouchableOpacity key={i} style={[styles.day, on && styles.dayOn]} onPress={() => setDay(d)} activeOpacity={0.8}>
                    <Text style={[styles.dayText, on && styles.onText]}>
                      {i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}
                    </Text>
                    <Text style={[styles.dayNum, on && styles.onText]}>{d.getDate()}</Text>
                    <Text style={[styles.dayText, on && styles.onText]}>{d.toLocaleDateString('en-US', { month: 'short' })}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={styles.slots}>
              {SLOTS.map((s) => {
                const over = Boolean(day) && isSlotOver(s, day);
                const on = slotId === s.id && !over;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.slot, on && styles.slotOn, over && styles.off]}
                    onPress={() => setSlotId(s.id)}
                    disabled={over}
                    activeOpacity={0.8}
                  >
                    <IsoIcon name={s.icon} size={32} />
                    <Text style={[styles.slotText, on && { color: theme.colors.primary }]}>{s.label}</Text>
                    <Text style={styles.slotSub}>{s.sub}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity
              style={[styles.btn, styles.btnMain, styles.sheetBtn, !ready && styles.off]}
              onPress={submit}
              disabled={!ready || busy}
            >
              {busy
                ? <ActivityIndicator color="#FFFFFF" />
                : <Text style={styles.btnMainText}>{isOpenJob ? 'Change time' : 'Ask for this time'}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (theme, isDarkMode) => StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: theme.colors.surface, borderRadius: 18, borderWidth: 1, borderColor: theme.colors.border,
    padding: 14, marginBottom: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: {
    width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: isDarkMode ? 'rgba(108, 71, 255, 0.2)' : '#F1EDFF',
  },
  label: { fontSize: 12, color: theme.colors.textDim },
  value: { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginTop: 2 },
  changeBtn: { borderRadius: 12, borderWidth: 1.5, borderColor: theme.colors.primary, paddingHorizontal: 12, paddingVertical: 9 },
  changeText: { fontSize: 13, fontWeight: '800', color: theme.colors.primary },
  request: {
    marginTop: 12, borderRadius: 14, padding: 12,
    backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
  },
  requestTitle: { fontSize: 13, fontWeight: '700', color: isDarkMode ? '#FCD34D' : '#92400E' },
  hint: { fontSize: 12, color: theme.colors.textDim, marginTop: 4, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnPlain: { borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
  btnPlainText: { fontSize: 14, fontWeight: '700', color: theme.colors.text, textAlign: 'center' },
  btnMain: { backgroundColor: theme.colors.primary },
  btnMainText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  off: { opacity: 0.4 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: theme.colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 20, paddingBottom: 36, width: '100%', maxWidth: 540, alignSelf: 'center',
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: theme.colors.border, alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: theme.colors.text },
  days: { flexDirection: 'row', gap: 10, paddingVertical: 16 },
  day: {
    width: 62, height: 84, borderRadius: 16, borderWidth: 1.5, borderColor: theme.colors.border,
    alignItems: 'center', justifyContent: 'center', gap: 2,
  },
  dayOn: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  dayText: { fontSize: 11, fontWeight: '600', color: theme.colors.textDim },
  dayNum: { fontSize: 22, fontWeight: '800', color: theme.colors.text },
  onText: { color: '#FFFFFF' },
  slots: { flexDirection: 'row', gap: 10 },
  slot: {
    flex: 1, borderRadius: 16, borderWidth: 1.5, borderColor: theme.colors.border,
    alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4,
  },
  slotOn: { borderColor: theme.colors.primary, backgroundColor: isDarkMode ? 'rgba(108, 71, 255, 0.16)' : '#F5F2FF' },
  slotText: { fontSize: 13, fontWeight: '700', color: theme.colors.text, marginTop: 4, textAlign: 'center' },
  slotSub: { fontSize: 10.5, color: theme.colors.textDim, marginTop: 2, textAlign: 'center' },
  sheetBtn: { flex: 0, minHeight: 52, borderRadius: 16, marginTop: 18 },
});

export default RescheduleCard;
