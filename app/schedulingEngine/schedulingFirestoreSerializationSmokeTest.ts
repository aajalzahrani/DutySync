import {
  APPROVED_SCHEDULING_SETUP_COLLECTIONS,
  assertApprovedSchedulingSetupPath,
  assertNoUndefinedSchedulingData,
  sanitizeSchedulingFirestoreData,
} from "../schedulingFirestoreSerialization";
import { createDefaultScheduleGroups } from "./settingsSchema";
import { createDefaultSchedulingRuleSet } from "./schedulingRuleDefaults";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function collectUndefinedPaths(value: unknown, path = "payload"): string[] {
  if (typeof value === "undefined") return [path];

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectUndefinedPaths(item, `${path}[${index}]`));
  }

  if (!value || typeof value !== "object") return [];
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return [];

  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    collectUndefinedPaths(child, `${path}.${key}`),
  );
}

export function runSchedulingFirestoreSerializationSmokeTest() {
  const ruleSetPayload = sanitizeSchedulingFirestoreData({
    ...createDefaultSchedulingRuleSet(),
    id: "rca-default",
    localOnly: false,
    updatedAt: { __serverTimestampSentinel: true },
    updatedBy: undefined,
  });

  assertNoUndefinedSchedulingData(ruleSetPayload, "schedulingRuleSets/rca-default");
  assert(
    collectUndefinedPaths(ruleSetPayload).length === 0,
    "Rule set seed payload must not contain undefined values.",
  );

  const nestedPayload = sanitizeSchedulingFirestoreData({
    root: {
      keepString: "value",
      removeUndefined: undefined,
      child: {
        keepNumber: 7,
        removeNestedUndefined: undefined,
      },
    },
    list: ["A", undefined, { keepBoolean: true, removeFromObject: undefined }],
  });

  assertNoUndefinedSchedulingData(nestedPayload, "nestedPayload");
  assert(Array.isArray((nestedPayload as any).list), "Arrays must remain arrays after sanitization.");
  assert((nestedPayload as any).list.length === 3, "Array length must be preserved.");
  assert((nestedPayload as any).list[1] === null, "Undefined array entries must become null to keep array shape.");
  assert(!("removeUndefined" in (nestedPayload as any).root), "Undefined object fields must be removed.");
  assert(!("removeNestedUndefined" in (nestedPayload as any).root.child), "Nested undefined fields must be removed.");

  const approvedPaths = [
    ["schedulingRuleSets", "rca-default"],
    ["schedulingCodeCatalog", "D"],
    ["schedulingGroups", createDefaultScheduleGroups()[0]?.homeGroup || "CC_SHIFTS"],
    ["schedulingWorkingAreas", "CC"],
  ];

  approvedPaths.forEach(([collectionPath, documentId]) => {
    assertApprovedSchedulingSetupPath(collectionPath, documentId);
  });

  assert(
    APPROVED_SCHEDULING_SETUP_COLLECTIONS.every((path) =>
      ["schedulingRuleSets", "schedulingCodeCatalog", "schedulingGroups", "schedulingWorkingAreas"].includes(path),
    ),
    "Approved scheduling setup collections changed unexpectedly.",
  );

  try {
    assertApprovedSchedulingSetupPath("employeeRosters", "bad");
    throw new Error("Legacy schedule collection must not be approved for scheduling setup writes.");
  } catch (error: any) {
    assert(
      String(error?.message || "").includes("Unapproved scheduling setup collection"),
      "Legacy collection rejection should use the approved-path guard.",
    );
  }
}
