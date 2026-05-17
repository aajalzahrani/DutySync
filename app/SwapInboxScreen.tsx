import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatHumanDate, ui } from './DutySyncUI';

type SwapRow = {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  yourShiftType: string;
  colleagueShiftDate: string;
  colleagueShiftType: string;
  note: string;
  status: string;
  employeeBResponse?: string;
  operationDecision?: string;
  createdAt?: any;
  updatedAt?: any;
};

function normalizeSwap(id: string, raw: any): SwapRow {
  return {
    id,
    fromUserId: String(raw?.fromUserId || ''),
    fromUserName: String(raw?.fromUserName || 'Employee A'),
    toUserId: String(raw?.toUserId || ''),
    toUserName: String(raw?.toUserName || 'Employee B'),
    yourShiftDate: String(raw?.yourShiftDate || ''),
    yourShiftType: String(raw?.yourShiftType || 'Day'),
    colleagueShiftDate: String(raw?.colleagueShiftDate || ''),
    colleagueShiftType: String(raw?.colleagueShiftType || 'Day'),
    note: String(raw?.note || ''),
    status: String(raw?.status || 'pending_b'),
    employeeBResponse: String(raw?.employeeBResponse || ''),
    operationDecision: String(raw?.operationDecision || ''),
    createdAt: raw?.createdAt || null,
    updatedAt: raw?.updatedAt || null,
  };
}

function sortableTime(item: SwapRow) {
  const value = item.updatedAt || item.createdAt;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function displayStatus(status: string) {
  if (status === 'pending_b') return 'Pending Your Response';
  if (status === 'pending_supervisor') return 'Pending Approval';
  if (status === 'rejected_by_b') return 'Rejected by Employee';
  if (status === 'rejected_by_supervisor') return 'Rejected by Operation';
  if (status === 'approved') return 'Approved';
  return status || 'Pending';
}

async function addNotification(userId: string, data: any) {
  if (!userId) return;
  await addDoc(collection(db, 'notifications'), {
    userId,
    employeeId: userId,
    type: 'swap',
    isRead: false,
    createdAt: serverTimestamp(),
    ...data,
  });
}

async function loadOperationRecipients() {
  const recipients = new Map<string, any>();
  const roles = ['operation', 'owner'];

  for (const role of roles) {
    const snap = await getDocs(query(collection(db, 'employees'), where('role', '==', role), limit(30)));
    snap.docs.forEach((d) => {
      const employee: any = { id: d.id, ...d.data() };
      const key = String(employee.employeeId || employee.id || '').trim();
      if (key) recipients.set(key, employee);
    });
  }

  return Array.from(recipients.values());
}

export default function ShiftSwapInboxScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const focusSwapId = route?.params?.swapId || route?.params?.relatedId || '';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [swaps, setSwaps] = useState<SwapRow[]>([]);

  useEffect(() => {
    loadSwaps();
  }, [user?.employeeId]);

  async function loadSwaps(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const employeeId = String(user?.employeeId || '').trim();
      if (!employeeId) {
        setSwaps([]);
        return;
      }

      const snap = await getDocs(query(collection(db, 'swaps'), where('toUserId', '==', employeeId), limit(50)));
      const list = snap.docs.map((d) => normalizeSwap(d.id, d.data())).sort((a, b) => sortableTime(b) - sortableTime(a));

      if (focusSwapId) {
        list.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
      }

      setSwaps(list);
    } catch (error) {
      console.log('Swap inbox load error:', error);
      setSwaps([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function acceptSwap(item: SwapRow) {
    Alert.alert('Accept swap?', 'This will send the swap request to Operation for final approval.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Accept',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'swaps', item.id), {
              status: 'pending_supervisor',
              employeeBResponse: 'Accepted',
              respondedByBAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            await addNotification(item.fromUserId, {
              title: 'Swap Accepted by Employee',
              message: `${user?.fullName || item.toUserName || 'Employee B'} accepted your swap. It is now pending Operation approval.`,
              relatedId: item.id,
              requestId: item.id,
              status: 'pending_supervisor',
            });

            const operations = await loadOperationRecipients();
            await Promise.all(
              operations.map((op: any) => addNotification(String(op.employeeId || op.id || ''), {
                title: 'Swap Pending Operation Approval',
                message: `${item.fromUserName} and ${item.toUserName || user?.fullName || 'Employee B'} accepted a swap request.`,
                relatedId: item.id,
                requestId: item.id,
                status: 'pending_supervisor',
              }))
            );

            Alert.alert('Sent to Operation', 'The swap is now pending Operation approval.');
            loadSwaps(true);
          } catch (error) {
            console.log('Accept swap error:', error);
            Alert.alert('Error', 'Could not accept the swap request.');
          }
        },
      },
    ]);
  }

  async function rejectSwap(item: SwapRow) {
    Alert.alert('Reject swap?', '', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'swaps', item.id), {
              status: 'rejected_by_b',
              employeeBResponse: 'Rejected',
              respondedByBAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            await addNotification(item.fromUserId, {
              title: 'Swap Rejected by Employee',
              message: `${user?.fullName || item.toUserName || 'Employee B'} rejected your swap request.`,
              relatedId: item.id,
              requestId: item.id,
              status: 'rejected_by_b',
            });

            Alert.alert('Rejected', 'The requester has been notified.');
            loadSwaps(true);
          } catch (error) {
            console.log('Reject swap error:', error);
            Alert.alert('Error', 'Could not reject the swap request.');
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadSwaps(true)} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Shift Swap Inbox</Text>
            <Text style={s.sub}>Accept or reject swap requests sent to you</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : swaps.length === 0 ? (
          <EmptyBox title="No swap requests" subtitle="Requests sent to you will appear here." />
        ) : (
          swaps.map((item) => {
            const pending = item.status === 'pending_b';
            return (
              <PremiumCard key={item.id} style={focusSwapId === item.id ? s.focusedCard : undefined}>
                <View style={s.cardHead}>
                  <View style={s.iconBox}>
                    <Ionicons name="swap-horizontal-outline" size={22} color={colors.purple} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>Swap Request</Text>
                    <Text style={s.cardSub}>Requested by {item.fromUserName || item.fromUserId}</Text>
                  </View>
                  <StatusBadge status={displayStatus(item.status)} />
                </View>

                <View style={s.detailBox}>
                  <Text style={s.detailTitle}>Requester Shift</Text>
                  <Text style={s.detailText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate)} </Text>
                  <Text style={[s.detailTitle, { marginTop: 10 }]}>Your Shift</Text>
                  <Text style={s.detailText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate)}</Text>
                </View>

                {!!item.note && <Text style={s.note}>Note: {item.note}</Text>}

                {pending ? (
                  <View style={s.actions}>
                    <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.sage }]} onPress={() => acceptSwap(item)}>
                      <Text style={s.primaryText}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.red }]} onPress={() => rejectSwap(item)}>
                      <Text style={s.primaryText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={s.infoPill}>
                    <Text style={s.infoText}>{displayStatus(item.status)}</Text>
                  </View>
                )}
              </PremiumCard>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  focusedCard: { borderColor: colors.coral, borderWidth: 2 },
  cardHead: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  iconBox: { width: 46, height: 46, borderRadius: 18, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  detailBox: { backgroundColor: 'rgba(16,33,61,0.035)', borderRadius: 18, padding: 14, marginTop: 14 },
  detailTitle: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  detailText: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  note: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: { flex: 1, borderRadius: 16, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  infoPill: { marginTop: 14, borderRadius: 16, paddingVertical: 12, alignItems: 'center', backgroundColor: colors.cream2 },
  infoText: { color: colors.text, fontSize: 13, fontWeight: '900' },
});
