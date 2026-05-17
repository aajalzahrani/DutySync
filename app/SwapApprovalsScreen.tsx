import React, { useEffect, useState } from 'react';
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
    status: String(raw?.status || 'pending_supervisor'),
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

export default function SwapApprovalsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const focusSwapId = route?.params?.swapId || route?.params?.relatedId || '';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [swaps, setSwaps] = useState<SwapRow[]>([]);

  useEffect(() => {
    loadSwaps();
  }, []);

  async function loadSwaps(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const snap = await getDocs(query(collection(db, 'swaps'), where('status', '==', 'pending_supervisor'), limit(50)));
      const list = snap.docs.map((d) => normalizeSwap(d.id, d.data())).sort((a, b) => sortableTime(b) - sortableTime(a));
      if (focusSwapId) list.sort((a, b) => (a.id === focusSwapId ? -1 : b.id === focusSwapId ? 1 : 0));
      setSwaps(list);
    } catch (error) {
      console.log('Swap approvals load error:', error);
      setSwaps([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function decide(item: SwapRow, decision: 'approved' | 'rejected_by_supervisor') {
    const approved = decision === 'approved';
    Alert.alert(approved ? 'Approve swap?' : 'Reject swap?', approved ? 'Both employees will be notified.' : 'Both employees will be notified that Operation rejected the swap.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: approved ? 'Approve' : 'Reject',
        style: approved ? 'default' : 'destructive',
        onPress: async () => {
          try {
            await updateDoc(doc(db, 'swaps', item.id), {
              status: decision,
              operationDecision: approved ? 'Approved' : 'Rejected',
              decisionBy: user?.fullName || user?.employeeId || 'Operation',
              supervisorDecisionAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            await Promise.all([
              addNotification(item.fromUserId, {
                title: approved ? 'Swap Approved by Operation' : 'Swap Rejected by Operation',
                message: approved ? `Your swap with ${item.toUserName} was approved.` : `Your swap with ${item.toUserName} was rejected by Operation.`,
                relatedId: item.id,
                requestId: item.id,
                status: decision,
              }),
              addNotification(item.toUserId, {
                title: approved ? 'Swap Approved' : 'Swap Rejected',
                message: approved ? `Your swap with ${item.fromUserName} was approved.` : `Your swap with ${item.fromUserName} was rejected by Operation.`,
                relatedId: item.id,
                requestId: item.id,
                status: decision,
              }),
            ]);

            Alert.alert(approved ? 'Approved' : 'Rejected', 'Both employees have been notified.');
            loadSwaps(true);
          } catch (error) {
            console.log('Swap decision error:', error);
            Alert.alert('Error', 'Could not update the swap request.');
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
            <Text style={s.title}>Swap Approvals</Text>
            
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : swaps.length === 0 ? (
          <EmptyBox title="No pending swap approvals" subtitle="Accepted swaps will appear here for Operation review." />
        ) : (
          swaps.map((item) => (
            <PremiumCard key={item.id} style={focusSwapId === item.id ? s.focusedCard : undefined}>
              <View style={s.cardHead}>
                <View style={s.iconBox}>
                  <Ionicons name="git-compare-outline" size={22} color={colors.coral} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>{item.fromUserName}  {item.toUserName}</Text>
                  
                </View>
                <StatusBadge status="Pending Operation Approval" />
              </View>

              <View style={s.detailBox}>
                <Text style={s.detailTitle}>Employee A Shift</Text>
                <Text style={s.detailText}>{item.yourShiftType}  {formatHumanDate(item.yourShiftDate)}</Text>
                <Text style={[s.detailTitle, { marginTop: 10 }]}>Employee B Shift</Text>
                <Text style={s.detailText}>{item.colleagueShiftType}  {formatHumanDate(item.colleagueShiftDate)}</Text>
              </View>

              {!!item.note && <Text style={s.note}>Note: {item.note}</Text>}

              <View style={s.actions}>
                <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.sage }]} onPress={() => decide(item, 'approved')}>
                  <Text style={s.primaryText}>Approve</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.primaryBtn, { backgroundColor: colors.red }]} onPress={() => decide(item, 'rejected_by_supervisor')}>
                  <Text style={s.primaryText}>Reject</Text>
                </TouchableOpacity>
              </View>
            </PremiumCard>
          ))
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
  iconBox: { width: 46, height: 46, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  detailBox: { backgroundColor: 'rgba(16,33,61,0.035)', borderRadius: 18, padding: 14, marginTop: 14 },
  detailTitle: { color: colors.mutedText, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  detailText: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  note: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: { flex: 1, borderRadius: 16, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '900' },
});
