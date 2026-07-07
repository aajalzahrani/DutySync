import React from "react";
import {
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import SchedulingProfileReviewScreen from "./SchedulingProfileReviewScreen";
import { getSchedulingLocalPreviewGate } from "./schedulingEngine";

/**
 * Hidden local preview wrapper.
 *
 * Not wired into navigation.
 * Not connected to Firebase.
 * Intended only for manual developer import/testing later.
 */
export default function SchedulingProfileReviewPreviewScreen() {
  const gate = getSchedulingLocalPreviewGate();

  if (!gate.canRenderPreview) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.title}>Scheduling Preview Locked</Text>
          <Text style={styles.body}>{gate.reason}</Text>
          <Text style={styles.subtle}>
            Feature flag is still false. This preview wrapper is intentionally hidden.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return <SchedulingProfileReviewScreen />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F7F8FA",
  },
  card: {
    margin: 16,
    padding: 16,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#E5E7EB",
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#111827",
  },
  body: {
    marginTop: 8,
    fontSize: 15,
    color: "#374151",
  },
  subtle: {
    marginTop: 6,
    fontSize: 13,
    color: "#6B7280",
  },
});
