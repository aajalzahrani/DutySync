import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import Ionicons from '../icons/DutySyncIonicons';
import SemanticTextInput from '../components/SemanticTextInput';
import { colors } from '../theme';
import { useEducationalStyles } from './EducationalActivitiesUI';
import {
  EDUCATIONAL_ATTENDANCE_POLICY_OPTIONS,
  EDUCATIONAL_AUDIENCE_POLICY_OPTIONS,
  EDUCATIONAL_CAPACITY_POLICY_OPTIONS,
  EDUCATIONAL_COMPLETION_RULE_OPTIONS,
  EDUCATIONAL_REGISTRATION_OPTIONS,
  EDUCATIONAL_STRUCTURE_OPTIONS,
} from './educationalActivityPolicies';
import { EducationalActivityDraft } from './educationalActivityTypes';

export default function EducationalActivityPolicyEditor({
  draft,
  onChange,
}: {
  draft: EducationalActivityDraft;
  onChange: (changes: Partial<EducationalActivityDraft>) => void;
}) {
  const educationalStyles = useEducationalStyles();
  const course = draft.structureMode === 'multi_session_course';
  return (
    <>
      <PolicySection
        number="1"
        title="Activity Structure"
        subtitle="Define whether sessions are alternatives or required parts of one course."
      >
        {EDUCATIONAL_STRUCTURE_OPTIONS.map((option) => (
          <PolicyChoice
            key={option.key}
            label={option.label}
            description={option.description}
            selected={draft.structureMode === option.key}
            onPress={() => onChange(option.key === 'repeated_offering'
              ? {
                schemaVersion: 2,
                structureMode: option.key,
                registrationMode: 'self_booking',
                completionRule: 'attend_all_required',
                minimumAttendancePercentage: 100,
              }
              : { schemaVersion: 2, structureMode: option.key })}
          />
        ))}
      </PolicySection>

      <PolicySection
        number="2"
        title="Registration"
        subtitle={course
          ? 'Choose how employees become registered for every required session.'
          : 'Repeated offerings use employee self-booking for one selected session.'}
      >
        {EDUCATIONAL_REGISTRATION_OPTIONS.map((option) => {
          const disabled = !course && option.key !== 'self_booking';
          return (
            <PolicyChoice
              key={option.key}
              label={option.label}
              description={option.description}
              selected={draft.registrationMode === option.key}
              disabled={disabled}
              onPress={() => onChange({ registrationMode: option.key })}
            />
          );
        })}
      </PolicySection>

      <PolicySection
        number="3"
        title="Capacity"
        subtitle="Control what happens after the regular seats are filled."
      >
        {EDUCATIONAL_CAPACITY_POLICY_OPTIONS.map((option) => (
          <PolicyChoice
            key={option.key}
            label={option.label}
            description={option.description}
            selected={draft.capacityPolicy === option.key}
            onPress={() => onChange({
              capacityPolicy: option.key,
              maxExtraAttendees: option.key === 'approved_overbooking'
                ? Math.max(draft.maxExtraAttendees || 0, 1)
                : 0,
            })}
          />
        ))}
        {draft.capacityPolicy === 'approved_overbooking' && (
          <NumericPolicyField
            label="Maximum approved extra attendees"
            value={draft.maxExtraAttendees}
            minimum={1}
            maximum={1000}
            onChange={(maxExtraAttendees) => onChange({ maxExtraAttendees })}
          />
        )}
      </PolicySection>

      <PolicySection
        number="4"
        title="Attendance"
        subtitle="Choose who controls the QR window and how long it remains valid."
      >
        {EDUCATIONAL_ATTENDANCE_POLICY_OPTIONS.map((option) => (
          <PolicyChoice
            key={option.key}
            label={option.label}
            description={option.description}
            selected={draft.attendancePolicy === option.key}
            onPress={() => onChange({ attendancePolicy: option.key })}
          />
        ))}
        {draft.attendancePolicy === 'fixed_time_window' && (
          <View style={educationalStyles.fieldPair}>
            <View style={educationalStyles.fieldHalf}>
              <NumericPolicyField
                label="Open before start (minutes)"
                value={draft.attendanceOpenMinutesBefore}
                minimum={0}
                maximum={180}
                onChange={(attendanceOpenMinutesBefore) => onChange({ attendanceOpenMinutesBefore })}
              />
            </View>
            <View style={educationalStyles.fieldHalf}>
              <NumericPolicyField
                label="Close after start (minutes)"
                value={draft.attendanceCloseMinutesAfter}
                minimum={0}
                maximum={720}
                onChange={(attendanceCloseMinutesAfter) => onChange({ attendanceCloseMinutesAfter })}
              />
            </View>
          </View>
        )}
      </PolicySection>

      <PolicySection
        number="5"
        title="Audience Updates"
        subtitle="Choose when the participant list should stop changing."
      >
        {EDUCATIONAL_AUDIENCE_POLICY_OPTIONS.map((option) => (
          <PolicyChoice
            key={option.key}
            label={option.label}
            description={option.description}
            selected={draft.audiencePolicy === option.key}
            onPress={() => onChange({ audiencePolicy: option.key })}
          />
        ))}
      </PolicySection>

      {course && (
        <PolicySection
          number="6"
          title="Course Completion"
          subtitle="Define how attendance across the required sessions becomes a completed course."
        >
          {EDUCATIONAL_COMPLETION_RULE_OPTIONS.map((option) => (
            <PolicyChoice
              key={option.key}
              label={option.label}
              description={option.description}
              selected={draft.completionRule === option.key}
              onPress={() => onChange({ completionRule: option.key })}
            />
          ))}
          {draft.completionRule === 'minimum_attendance_percentage' && (
            <NumericPolicyField
              label="Minimum attendance percentage"
              value={draft.minimumAttendancePercentage}
              minimum={1}
              maximum={100}
              suffix="%"
              onChange={(minimumAttendancePercentage) => onChange({ minimumAttendancePercentage })}
            />
          )}
          <NumericPolicyField
            label="Half-session attendance credit"
            value={draft.halfAttendanceCreditPercentage}
            minimum={0}
            maximum={100}
            suffix="%"
            onChange={(halfAttendanceCreditPercentage) => onChange({ halfAttendanceCreditPercentage })}
          />
        </PolicySection>
      )}
    </>
  );
}

export function EducationalActivityPolicySummary({ draft }: { draft: EducationalActivityDraft }) {
  const educationalStyles = useEducationalStyles();
  const structure = draft.structureMode === 'multi_session_course'
    ? 'Multi-session Course'
    : 'Repeated Offering';
  const registration = EDUCATIONAL_REGISTRATION_OPTIONS.find((item) => item.key === draft.registrationMode)?.label
    || 'Self Booking';
  const capacity = EDUCATIONAL_CAPACITY_POLICY_OPTIONS.find((item) => item.key === draft.capacityPolicy)?.label
    || 'Approved Extra Attendance';
  const attendance = draft.attendancePolicy === 'fixed_time_window'
    ? `Fixed QR Window (-${draft.attendanceOpenMinutesBefore} / +${draft.attendanceCloseMinutesAfter} min)`
    : 'Manual Open / Close';
  const audience = draft.audiencePolicy === 'live_until_registration_close'
    ? 'Keep Audience Updated'
    : 'Fixed at Publish';
  const completion = draft.structureMode === 'multi_session_course'
    ? draft.completionRule === 'minimum_attendance_percentage'
      ? `${draft.minimumAttendancePercentage}% minimum attendance`
      : 'Attend all required sessions'
    : 'One selected session';
  return (
    <View style={educationalStyles.panel}>
      <Text style={educationalStyles.sectionTitle}>Activity Design</Text>
      <SummaryLine label="Structure" value={structure} />
      <SummaryLine label="Registration" value={registration} />
      <SummaryLine label="Capacity" value={capacity} />
      <SummaryLine label="Attendance" value={attendance} />
      <SummaryLine label="Audience" value={audience} />
      <SummaryLine label="Completion" value={completion} />
    </View>
  );
}

function PolicySection({
  number,
  title,
  subtitle,
  children,
}: {
  number: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const educationalStyles = useEducationalStyles();
  return (
    <View style={[educationalStyles.panel, { marginBottom: 14 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.white, fontWeight: '800' }}>{number}</Text>
        </View>
        <Text style={[educationalStyles.sectionTitle, { marginBottom: 0, flex: 1 }]}>{title}</Text>
      </View>
      <Text style={[educationalStyles.muted, { marginBottom: 10 }]}>{subtitle}</Text>
      {children}
    </View>
  );
}

function PolicyChoice({
  label,
  description,
  selected,
  disabled = false,
  onPress,
}: {
  label: string;
  description: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const educationalStyles = useEducationalStyles();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      style={{
        borderWidth: 1,
        borderColor: selected ? colors.coral : colors.border,
        backgroundColor: selected ? '#FFF4F1' : colors.white,
        borderRadius: 14,
        padding: 13,
        marginBottom: 9,
        opacity: disabled ? 0.45 : 1,
        flexDirection: 'row',
        gap: 10,
      }}
    >
      <Ionicons
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={22}
        color={selected ? colors.coral : colors.mutedText}
      />
      <View style={{ flex: 1 }}>
        <Text style={[educationalStyles.value, { marginBottom: 3 }]}>{label}</Text>
        <Text style={educationalStyles.muted}>{description}</Text>
      </View>
    </TouchableOpacity>
  );
}

function NumericPolicyField({
  label,
  value,
  minimum,
  maximum,
  suffix = '',
  onChange,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  const educationalStyles = useEducationalStyles();
  const commit = (candidate: unknown) => {
    const parsed = Number(candidate);
    const next = Number.isFinite(parsed) ? Math.round(parsed) : minimum;
    onChange(Math.min(Math.max(next, minimum), maximum));
  };
  return (
    <View style={{ marginTop: 8 }}>
      <Text style={educationalStyles.label}>{label}</Text>
      <View style={educationalStyles.stepper}>
        <TouchableOpacity
          style={[educationalStyles.stepperButton, value <= minimum && educationalStyles.stepperButtonDisabled]}
          disabled={value <= minimum}
          onPress={() => commit(value - 1)}
        >
          <Ionicons name="remove" size={20} color={colors.white} />
        </TouchableOpacity>
        <SemanticTextInput
          semanticType="number"
          minimum={minimum}
          maximum={maximum}
          step={1}
          value={String(value)}
          onChangeText={(text) => {
            if (/^\d+$/.test(text)) commit(text);
          }}
          keyboardType="number-pad"
          style={[educationalStyles.input, educationalStyles.stepperInput]}
          accessibilityLabel={label}
        />
        {!!suffix && <Text style={[educationalStyles.value, { marginHorizontal: 4 }]}>{suffix}</Text>}
        <TouchableOpacity
          style={[educationalStyles.stepperButton, value >= maximum && educationalStyles.stepperButtonDisabled]}
          disabled={value >= maximum}
          onPress={() => commit(value + 1)}
        >
          <Ionicons name="add" size={20} color={colors.white} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  const educationalStyles = useEducationalStyles();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 7 }}>
      <Text style={educationalStyles.muted}>{label}</Text>
      <Text style={[educationalStyles.value, { flex: 1, textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}
