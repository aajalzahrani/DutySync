import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';

type Props = {
  enabled: boolean;
  maxCreditHours: string;
  ownerMarginMinutes: number;
  locked?: boolean;
  unavailable?: boolean;
  readOnly?: boolean;
  onToggle: (enabled: boolean) => void;
  onMaxCreditHoursChange: (value: string) => void;
};

function hoursLabel(minutes: number) {
  const hours = Math.max(Number(minutes || 0), 0) / 60;
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}h`;
}

export default function EducationTimeBalancePanel({
  enabled,
  maxCreditHours,
  ownerMarginMinutes,
  locked = false,
  unavailable = false,
  readOnly = false,
  onToggle,
  onMaxCreditHoursChange,
}: Props) {
  const disabled = locked || unavailable || readOnly;
  return (
    <View style={{
      marginTop: 14,
      borderRadius: 22,
      padding: 16,
      backgroundColor: '#F8F3EA',
      borderWidth: 1,
      borderColor: '#E6DCCD',
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{
          width: 44,
          height: 44,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#071C38',
        }}>
          <Ionicons name="time-outline" size={21} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#071C38', fontSize: 16.5, fontWeight: '800' }}>Time Balance Credit</Text>
          <Text style={{ color: '#5F6C80', fontSize: 13, lineHeight: 18, marginTop: 2 }}>
            Credit only the part of attendance that occurs outside the employee's actual duty.
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="switch"
          accessibilityState={{ checked: enabled, disabled }}
          accessibilityLabel="Time Balance credit"
          disabled={disabled}
          onPress={() => onToggle(!enabled)}
          style={{
            minWidth: 64,
            minHeight: 44,
            borderRadius: 22,
            paddingHorizontal: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: enabled ? '#2B7655' : '#E6E0D7',
            opacity: disabled ? 0.55 : 1,
          }}
        >
          <Text style={{ color: enabled ? '#FFFFFF' : '#526073', fontSize: 12.5, fontWeight: '800' }}>
            {enabled ? 'ON' : 'OFF'}
          </Text>
        </TouchableOpacity>
      </View>

      {locked ? (
        <View style={{ marginTop: 14, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Ionicons name="lock-closed-outline" size={18} color="#5F6C80" />
          <Text style={{ flex: 1, color: '#5F6C80', fontSize: 12.5, lineHeight: 18 }}>
            Credit settings are locked because a session has already started.
          </Text>
        </View>
      ) : unavailable ? (
        <View style={{ marginTop: 14, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Ionicons name="alert-circle-outline" size={18} color="#B35D4F" />
          <Text style={{ flex: 1, color: '#7A4F48', fontSize: 12.5, lineHeight: 18 }}>
            Time Balance settings are temporarily unavailable. Activity editing can continue without changing these settings.
          </Text>
        </View>
      ) : enabled ? (
        <>
          <View style={{ marginTop: 16 }}>
            <Text style={{ color: '#071C38', fontSize: 13, fontWeight: '800', marginBottom: 7 }}>Maximum session credit</Text>
            <View style={{
              minHeight: 52,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#D8CEBF',
              backgroundColor: '#FFFFFF',
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 8,
              gap: 8,
            }}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Decrease maximum Time Balance credit"
                disabled={disabled || Number(maxCreditHours || 0) <= 0.5}
                onPress={() => {
                  const current = Number(maxCreditHours || 0) || 0.5;
                  onMaxCreditHoursChange(String(Math.max(0.5, current - 0.5)));
                }}
                style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1ECE5', opacity: disabled || Number(maxCreditHours || 0) <= 0.5 ? 0.45 : 1 }}
              >
                <Ionicons name="remove" size={20} color="#071C38" />
              </TouchableOpacity>
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Text accessibilityLabel="Maximum Time Balance credit hours" style={{ color: '#071C38', fontSize: 18, fontWeight: '900' }}>
                  {Number(maxCreditHours || 0) > 0 ? `${Number(maxCreditHours)}h` : '0.5h'}
                </Text>
                <Text style={{ color: '#6A7688', fontSize: 11.5, fontWeight: '700', marginTop: 1 }}>0.5-hour steps</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Increase maximum Time Balance credit"
                disabled={disabled || Number(maxCreditHours || 0) >= 24}
                onPress={() => {
                  const current = Number(maxCreditHours || 0) || 0;
                  onMaxCreditHoursChange(String(Math.min(24, current + 0.5)));
                }}
                style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E8F6EE', opacity: disabled || Number(maxCreditHours || 0) >= 24 ? 0.45 : 1 }}
              >
                <Ionicons name="add" size={20} color="#2B7655" />
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ marginTop: 14, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="add-circle-outline" size={18} color="#2B7655" />
              <Text style={{ flex: 1, color: '#38485D', fontSize: 12.5, lineHeight: 18 }}>
                Owner margin is added automatically: <Text style={{ fontWeight: '800', color: '#2B7655' }}>{hoursLabel(ownerMarginMinutes)}</Text>.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="pie-chart-outline" size={18} color="#6D5BA8" />
              <Text style={{ flex: 1, color: '#38485D', fontSize: 12.5, lineHeight: 18 }}>
                Half attendance receives 50% of the eligible credit, including the margin.
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="people-outline" size={18} color="#5B7DA8" />
              <Text style={{ flex: 1, color: '#38485D', fontSize: 12.5, lineHeight: 18 }}>
                Orientees are excluded from Time Balance credit.
              </Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}
