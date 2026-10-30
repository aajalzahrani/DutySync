import React, { useMemo, useState } from "react";
import { TextInput } from './components/AppearanceTextInput';
import {
  FlatList,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  buildProfileReviewControllerState,
  controllerBulkConfirmReadyProfiles,
  controllerConfirmProfile,
  controllerResetProfileToReview,
  controllerSetHomeGroup,
  rebuildProfileReviewControllerState,
  type ProfileReviewControllerState,
} from "./schedulingEngine/profileReviewController";
import { SCHEDULING_ENGINE_SAMPLE_STAFF_ROWS } from "./schedulingEngine/devSampleData";
import { getSchedulingFeatureGate } from "./schedulingEngine/featureGate";
import { buildProfileReviewReadinessNavigationAction } from "./schedulingEngine/profileReviewReadinessHandoff";
import {
  type ProfileReviewFilter,
  type ProfileReviewRowViewModel,
} from "./schedulingEngine/profileReviewViewModel";
import type { SchedulingHomeGroupValue } from "./schedulingEngine/types";

const FILTERS: ProfileReviewFilter[] = [
  "needs_action",
  "ready_to_confirm",
  "confirmed",
  "admin_auto_mapped",
  "unassigned",
  "warnings",
  "errors",
  "all",
];

const QUICK_HOME_GROUPS: SchedulingHomeGroupValue[] = [
  "CC_SHIFTS",
  "GC_SHIFTS",
  "AMBULATORY",
  "RESPIRATORY_EDUCATION",
  "RESPIRATORY_ASSISTANT",
  "ADMIN",
  "UNASSIGNED",
];

function formatFilterLabel(filter: ProfileReviewFilter): string {
  return filter
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function FilterChip({
  filter,
  activeFilter,
  onPress,
}: {
  filter: ProfileReviewFilter;
  activeFilter: ProfileReviewFilter;
  onPress: (filter: ProfileReviewFilter) => void;
}) {
  const active = filter === activeFilter;

  return (
    <Text
      onPress={() => onPress(filter)}
      style={[styles.filterChip, active && styles.filterChipActive]}
    >
      {formatFilterLabel(filter)}
    </Text>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function ActionButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.actionButton, disabled && styles.actionButtonDisabled]}
    >
      <Text style={[styles.actionButtonText, disabled && styles.actionButtonTextDisabled]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ReviewRow({
  row,
  onSetHomeGroup,
  onConfirm,
  onReset,
}: {
  row: ProfileReviewRowViewModel;
  onSetHomeGroup: (employeeId: string, homeGroup: SchedulingHomeGroupValue) => void;
  onConfirm: (employeeId: string) => void;
  onReset: (employeeId: string) => void;
}) {
  return (
    <View style={styles.rowCard}>
      <View style={styles.rowHeader}>
        <View style={styles.rowTitleBlock}>
          <Text style={styles.rowName}>{row.displayName}</Text>
          <Text style={styles.rowSubtle}>{row.employeeId}</Text>
        </View>

        <View style={styles.statusPill}>
          <Text style={styles.statusText}>{row.reviewStatus}</Text>
        </View>
      </View>

      <View style={styles.rowGrid}>
        <Text style={styles.rowMeta}>Home Group: {row.homeGroup}</Text>
        <Text style={styles.rowMeta}>Role: {row.role}</Text>
        <Text style={styles.rowMeta}>Schedule: {row.scheduleType}</Text>
        <Text style={styles.rowMeta}>Religion: {row.religionGroup}</Text>
      </View>

      <Text style={styles.rowSmall}>Suggested: {row.suggestedGroupsText}</Text>
      <Text style={styles.rowSmall}>Issues: {row.issueText}</Text>
      <Text style={styles.rowSmall}>Warnings: {row.warningText}</Text>
      <Text style={styles.rowSmall}>Errors: {row.errorText}</Text>

      <View style={styles.quickGroups}>
        {QUICK_HOME_GROUPS.map((homeGroup) => (
          <Text
            key={`${row.employeeId}-${homeGroup}`}
            onPress={() => onSetHomeGroup(row.employeeId, homeGroup)}
            style={[
              styles.quickGroupChip,
              row.homeGroup === homeGroup && styles.quickGroupChipActive,
            ]}
          >
            {homeGroup}
          </Text>
        ))}
      </View>

      <View style={styles.rowActions}>
        <ActionButton
          label="Confirm"
          disabled={!row.canConfirm}
          onPress={() => onConfirm(row.employeeId)}
        />
        <ActionButton
          label="Reset Review"
          onPress={() => onReset(row.employeeId)}
        />
      </View>
    </View>
  );
}

export default function SchedulingProfileReviewScreen({ navigation, route }: any) {
  const [activeFilter, setActiveFilter] = useState<ProfileReviewFilter>("needs_action");
  const [searchText, setSearchText] = useState("");
  const [controllerState, setControllerState] = useState<ProfileReviewControllerState>(() =>
    buildProfileReviewControllerState(SCHEDULING_ENGINE_SAMPLE_STAFF_ROWS),
  );

  const featureGate = getSchedulingFeatureGate("schedulingEngineV1");

  const viewModel = useMemo(
    () =>
      rebuildProfileReviewControllerState(controllerState, {
        filter: activeFilter,
        sort: "priority",
        searchText,
      }).viewModel,
    [activeFilter, controllerState, searchText],
  );

  function applyControllerResult(next: ReturnType<typeof controllerSetHomeGroup>) {
    setControllerState(next.state);
  }

  function handleSetHomeGroup(employeeId: string, homeGroup: SchedulingHomeGroupValue) {
    applyControllerResult(controllerSetHomeGroup(controllerState, employeeId, homeGroup));
  }

  function handleConfirm(employeeId: string) {
    applyControllerResult(controllerConfirmProfile(controllerState, employeeId));
  }

  function handleReset(employeeId: string) {
    applyControllerResult(controllerResetProfileToReview(controllerState, employeeId));
  }

  function handleBulkConfirm() {
    applyControllerResult(controllerBulkConfirmReadyProfiles(controllerState));
  }

  function handleOpenReadinessSummary() {
    const action = buildProfileReviewReadinessNavigationAction({
      user: route?.params?.user,
      profileReview: controllerState.review,
      sourceLabel: "Current Profile Review",
    });

    if (action.disabledReason || !action.params) {
      setControllerState({
        ...controllerState,
        lastMessage: action.disabledReason ?? "Readiness summary is not available yet.",
      });
      return;
    }

    navigation.navigate(action.routeName, action.params);
  }

  if (!featureGate.enabled) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.disabledCard}>
          <Text style={styles.title}>Scheduling Engine</Text>
          <Text style={styles.disabledText}>{featureGate.reason}</Text>
          <Text style={styles.disabledSubtle}>
            This screen is read-only and not connected to Firebase.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Scheduling Profile Review</Text>
        <Text style={styles.subtitle}>Local controller preview - sample data only</Text>
      </View>

      <View style={styles.summaryGrid}>
        <SummaryCard label="Total" value={viewModel.counts.total} />
        <SummaryCard label="Needs Action" value={viewModel.counts.needsAction} />
        <SummaryCard label="Ready" value={viewModel.counts.readyToConfirm} />
        <SummaryCard label="Unassigned" value={viewModel.counts.unassigned} />
      </View>

      <View style={styles.toolbar}>
        <ActionButton
          label="Bulk Confirm Ready"
          disabled={viewModel.counts.readyToConfirm === 0}
          onPress={handleBulkConfirm}
        />
        <ActionButton
          label="View Readiness Summary"
          disabled={controllerState.review.items.length === 0}
          onPress={handleOpenReadinessSummary}
        />
        {controllerState.lastMessage ? (
          <Text style={styles.messageText}>{controllerState.lastMessage}</Text>
        ) : null}
      </View>

      <TextInput
        value={searchText}
        onChangeText={setSearchText}
        placeholder="Search employee, group, role..."
        style={styles.search}
      />

      <View style={styles.filters}>
        {FILTERS.map((filter) => (
          <FilterChip
            key={filter}
            filter={filter}
            activeFilter={activeFilter}
            onPress={setActiveFilter}
          />
        ))}
      </View>

      <FlatList
        data={viewModel.filteredRows}
        keyExtractor={(item) => item.employeeId}
        renderItem={({ item }) => (
          <ReviewRow
            row={item}
            onSetHomeGroup={handleSetHomeGroup}
            onConfirm={handleConfirm}
            onReset={handleReset}
          />
        )}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={<Text style={styles.empty}>No rows match the current filter.</Text>}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F7F8FA",
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    color: "#111827",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    color: "#6B7280",
  },
  disabledCard: {
    margin: 16,
    padding: 16,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E5E7EB",
  },
  disabledText: {
    marginTop: 8,
    fontSize: 15,
    color: "#374151",
  },
  disabledSubtle: {
    marginTop: 4,
    fontSize: 13,
    color: "#6B7280",
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  summaryCard: {
    flexGrow: 1,
    flexBasis: "45%",
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E5E7EB",
  },
  summaryValue: {
    fontSize: 22,
    fontWeight: "700",
    color: "#111827",
  },
  summaryLabel: {
    marginTop: 4,
    fontSize: 12,
    color: "#6B7280",
  },
  toolbar: {
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  messageText: {
    fontSize: 12,
    color: "#374151",
  },
  search: {
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D1D5DB",
    color: "#111827",
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D1D5DB",
    color: "#374151",
    overflow: "hidden",
  },
  filterChipActive: {
    backgroundColor: "#111827",
    borderColor: "#111827",
    color: "#FFFFFF",
  },
  listContent: {
    padding: 16,
    paddingTop: 8,
  },
  rowCard: {
    marginBottom: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E5E7EB",
  },
  rowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  rowTitleBlock: {
    flex: 1,
  },
  rowName: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },
  rowSubtle: {
    marginTop: 2,
    fontSize: 12,
    color: "#6B7280",
  },
  statusPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#EEF2FF",
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#3730A3",
  },
  rowGrid: {
    marginTop: 10,
    gap: 4,
  },
  rowMeta: {
    fontSize: 13,
    color: "#374151",
  },
  rowSmall: {
    marginTop: 6,
    fontSize: 12,
    color: "#6B7280",
  },
  quickGroups: {
    marginTop: 10,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  quickGroupChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D1D5DB",
    color: "#374151",
    fontSize: 11,
    overflow: "hidden",
  },
  quickGroupChipActive: {
    backgroundColor: "#DCFCE7",
    borderColor: "#22C55E",
    color: "#166534",
  },
  rowActions: {
    marginTop: 10,
    flexDirection: "row",
    gap: 8,
  },
  actionButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#111827",
  },
  actionButtonDisabled: {
    backgroundColor: "#E5E7EB",
  },
  actionButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  actionButtonTextDisabled: {
    color: "#9CA3AF",
  },
  empty: {
    padding: 16,
    textAlign: "center",
    color: "#6B7280",
  },
});


