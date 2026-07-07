import React, { useMemo, useState } from "react";
import {
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  buildProfileReviewViewModel,
  buildSchedulingProfileReview,
  SCHEDULING_FEATURES,
  type ProfileReviewFilter,
  type ProfileReviewRowViewModel,
  type StaffDirectoryRow,
} from "./schedulingEngine";

const SAMPLE_ROWS: StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "001306",
    "E mail Display Name": "Sample CC Staff",
    "Working Areas": "(CC);#(GC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "009999",
    "E mail Display Name": "Sample Admin",
    "Working Areas": "(Admin Support)",
    Religion: "Non-Muslim",
    Position: "Admin Support",
    Department: "Respiratory Administration",
  },
];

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

function ReviewRow({ row }: { row: ProfileReviewRowViewModel }) {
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
    </View>
  );
}

export default function SchedulingProfileReviewScreen() {
  const [activeFilter, setActiveFilter] = useState<ProfileReviewFilter>("needs_action");
  const [searchText, setSearchText] = useState("");

  const review = useMemo(() => buildSchedulingProfileReview(SAMPLE_ROWS), []);
  const viewModel = useMemo(
    () => buildProfileReviewViewModel(review, activeFilter, "priority", searchText),
    [activeFilter, review, searchText],
  );

  if (!SCHEDULING_FEATURES.schedulingEngineV1) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.disabledCard}>
          <Text style={styles.title}>Scheduling Engine</Text>
          <Text style={styles.disabledText}>
            Scheduling Engine is disabled by feature flag.
          </Text>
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
        <Text style={styles.subtitle}>Read-only preview â€¢ local sample data only</Text>
      </View>

      <View style={styles.summaryGrid}>
        <SummaryCard label="Total" value={viewModel.counts.total} />
        <SummaryCard label="Needs Action" value={viewModel.counts.needsAction} />
        <SummaryCard label="Ready" value={viewModel.counts.readyToConfirm} />
        <SummaryCard label="Unassigned" value={viewModel.counts.unassigned} />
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
        renderItem={({ item }) => <ReviewRow row={item} />}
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
  empty: {
    padding: 16,
    textAlign: "center",
    color: "#6B7280",
  },
});
