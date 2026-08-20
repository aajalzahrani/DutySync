import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePicker from './components/SemanticDateTimePicker';
import SemanticTextInput from './components/SemanticTextInput';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PremiumCard, ui } from './DutySyncUI';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { isDemoUser } from './demoData';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

type HelpfulSection = 'ibw' | 'rr' | 'tidal' | 'rox' | 'oxygen' | 'medication' | 'date' | 'currency';

const toolSections: Array<{ key: HelpfulSection; label: string; icon: any }> = [
  { key: 'ibw', label: 'IBW / TV', icon: 'body-outline' },
  { key: 'rr', label: 'RR Adjust', icon: 'pulse-outline' },
  { key: 'tidal', label: 'TV Adjust', icon: 'analytics-outline' },
  { key: 'rox', label: 'ROX Index', icon: 'speedometer-outline' },
  { key: 'oxygen', label: 'O2 Duration', icon: 'timer-outline' },
  { key: 'medication', label: 'Medication', icon: 'medkit-outline' },
  { key: 'date', label: 'Calendar', icon: 'calendar-outline' },
  { key: 'currency', label: 'Currency', icon: 'cash-outline' },
];

const currencies = ['SAR', 'USD', 'EUR', 'GBP', 'AED', 'QAR', 'KWD', 'BHD', 'OMR', 'PHP', 'INR', 'PKR', 'EGP', 'JPY'];
const defaultManualRates: Record<string, number> = {
  SAR_USD: 0.2666,
  USD_SAR: 3.75,
  SAR_PHP: 15.6,
  PHP_SAR: 0.064,
};

export default function HelpfulToolsScreen({ navigation, route }: any) {
  const demo = isDemoUser(route?.params?.user);
  const [section, setSection] = useState<HelpfulSection>(normalizeSection(route?.params?.section));

  const [heightCm, setHeightCm] = useState('170');
  const [sex, setSex] = useState<'male' | 'female'>('male');
  const [mlPerKg, setMlPerKg] = useState('6');

  const [rrCurrentPaco2, setRrCurrentPaco2] = useState('60');
  const [rrCurrentRate, setRrCurrentRate] = useState('18');
  const [rrDesiredPaco2, setRrDesiredPaco2] = useState('40');

  const [tvCurrentPaco2, setTvCurrentPaco2] = useState('60');
  const [tvCurrentVolume, setTvCurrentVolume] = useState('400');
  const [tvDesiredPaco2, setTvDesiredPaco2] = useState('40');

  const [spo2, setSpo2] = useState('95');
  const [fio2, setFio2] = useState('0.60');
  const [roxRate, setRoxRate] = useState('22');
  const [roxTimepoint, setRoxTimepoint] = useState<'2h' | '6h' | '12h' | 'other'>('2h');

  const [cylinderType, setCylinderType] = useState<'E' | 'H'>('E');
  const [cylinderPressure, setCylinderPressure] = useState('2000');
  const [oxygenFlow, setOxygenFlow] = useState('10');

  const [desiredDose, setDesiredDose] = useState('50');
  const [concentration, setConcentration] = useState('10');

  const [gregorianDate, setGregorianDate] = useState(new Date());
  const [showGregorianPicker, setShowGregorianPicker] = useState(false);
  const todayHijri = useMemo(() => getHijriParts(new Date()), []);
  const [hijriDay, setHijriDay] = useState(String(todayHijri.day));
  const [hijriMonth, setHijriMonth] = useState(String(todayHijri.month));
  const [hijriYear, setHijriYear] = useState(String(todayHijri.year));
  const [hijriResult, setHijriResult] = useState('');

  const [amount, setAmount] = useState('100');
  const [fromCurrency, setFromCurrency] = useState('SAR');
  const [toCurrency, setToCurrency] = useState('PHP');
  const [manualRate, setManualRate] = useState(String(defaultManualRates.SAR_PHP));
  const [currencyResult, setCurrencyResult] = useState('');
  const [currencyNote, setCurrencyNote] = useState('Live rates are fetched only when you tap Convert.');
  const [currencyLoading, setCurrencyLoading] = useState(false);

  useEffect(() => {
    setSection(normalizeSection(route?.params?.section));
  }, [route?.params?.section]);

  const ibw = useMemo(() => {
    const height = number(heightCm);
    if (height <= 100) return 0;
    return round1((height - 100) * (sex === 'male' ? 0.94 : 0.88));
  }, [heightCm, sex]);
  const tidalVolume = useMemo(() => number(mlPerKg) > 0 ? round0(ibw * number(mlPerKg)) : 0, [ibw, mlPerKg]);
  const rrTarget = useMemo(() => number(rrDesiredPaco2) ? round1((number(rrCurrentPaco2) * number(rrCurrentRate)) / number(rrDesiredPaco2)) : 0, [rrCurrentPaco2, rrCurrentRate, rrDesiredPaco2]);
  const tvTarget = useMemo(() => number(tvDesiredPaco2) ? round0((number(tvCurrentPaco2) * number(tvCurrentVolume)) / number(tvDesiredPaco2)) : 0, [tvCurrentPaco2, tvCurrentVolume, tvDesiredPaco2]);
  const rox = useMemo(() => {
    const rate = number(roxRate);
    const fio2Value = number(fio2);
    if (!rate || !fio2Value || fio2Value > 1) return 0;
    return round2((number(spo2) / fio2Value) / rate);
  }, [spo2, fio2, roxRate]);
  const fio2Validation = useMemo(() => {
    const value = number(fio2);
    if (!fio2.trim()) return '';
    if (value <= 0 || value > 1) return 'Enter FiO2 as a decimal, for example 0.60 for 60%.';
    return '';
  }, [fio2]);
  const roxInterpretation = useMemo(() => interpretRox(rox, roxTimepoint), [rox, roxTimepoint]);
  const oxygenDuration = useMemo(() => {
    const factor = cylinderType === 'E' ? 0.28 : 3.14;
    const flow = number(oxygenFlow);
    return flow ? round1((factor * number(cylinderPressure)) / flow) : 0;
  }, [cylinderType, cylinderPressure, oxygenFlow]);
  const medicationMl = useMemo(() => number(concentration) ? round2(number(desiredDose) / number(concentration)) : 0, [desiredDose, concentration]);
  const gregorianToHijri = useMemo(() => getHijriParts(gregorianDate), [gregorianDate]);

  async function convertCurrency() {
    const numericAmount = number(amount);
    if (!numericAmount) {
      Alert.alert('Missing amount', 'Enter an amount to convert.');
      return;
    }

    if (demo) {
      const demoRate = number(manualRate) || Number(defaultManualRates[`${fromCurrency}_${toCurrency}`]) || 1;
      setCurrencyResult(`${formatAmount(numericAmount * demoRate)} ${toCurrency}`);
      setCurrencyNote(`Demo rate used. 1 ${fromCurrency} = ${round4(demoRate)} ${toCurrency}.`);
      return;
    }

    setCurrencyLoading(true);
    setCurrencyNote('Fetching live rate...');
    try {
      const response = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(fromCurrency)}`);
      const data = await response.json();
      const rate = Number(data?.rates?.[toCurrency]);
      if (!response.ok || !Number.isFinite(rate) || rate <= 0) throw new Error('Rate unavailable');
      setCurrencyResult(`${formatAmount(numericAmount * rate)} ${toCurrency}`);
      setManualRate(String(round4(rate)));
      setCurrencyNote(`Live rate used. 1 ${fromCurrency} = ${round4(rate)} ${toCurrency}.`);
    } catch (error) {
      const fallbackRate = number(manualRate);
      if (fallbackRate > 0) {
        setCurrencyResult(`${formatAmount(numericAmount * fallbackRate)} ${toCurrency}`);
        setCurrencyNote(`Live rate unavailable. Manual rate used: 1 ${fromCurrency} = ${round4(fallbackRate)} ${toCurrency}.`);
      } else {
        setCurrencyResult('');
        setCurrencyNote('Live rate unavailable. Enter a manual rate and try again.');
      }
    } finally {
      setCurrencyLoading(false);
    }
  }

  function swapCurrencies() {
    setFromCurrency(toCurrency);
    setToCurrency(fromCurrency);
    const reverseRate = number(manualRate);
    if (reverseRate > 0) setManualRate(String(round4(1 / reverseRate)));
    setCurrencyResult('');
  }

  function handleHijriConvert() {
    const matched = convertHijriToGregorian(number(hijriDay), number(hijriMonth), number(hijriYear));
    if (!matched) {
      setHijriResult('');
      Alert.alert('Date not found', 'Please check the Hijri date and try again.');
      return;
    }
    setHijriResult(formatGregorianDate(matched));
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: 40 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <ProfileJourneyHero
            title="Helpful Tools"
            subtitle="Clinical and operational utilities for everyday work."
            eyebrow="PERSONAL TOOLKIT"
            kind="tools"
            tone="teal"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          />

          <PremiumCard>
            <Text style={s.heroTitle}>Quick tools for every shift</Text>
            <Text style={s.heroSub}>For clinical reference only. Verify with local policy.</Text>
            <View style={s.toolGrid}>
              {toolSections.map((item) => (
                <ToolChip
                  key={item.key}
                  label={item.label}
                  icon={item.icon}
                  active={section === item.key}
                  onPress={() => setSection(item.key)}
                />
              ))}
            </View>
          </PremiumCard>

          {section === 'ibw' && (
            <ToolCard title="IBW / Tidal Volume Calculator" subtitle="Estimate IBW, then calculate target tidal volume." icon="body-outline">
              <Segmented value={sex} onChange={setSex} options={[{ value: 'male', label: 'Men' }, { value: 'female', label: 'Women' }]} />
              <ToolInput label="Height in cm" suffix="cm" value={heightCm} onChangeText={setHeightCm} />
              <ToolInput label="Desired tidal volume" suffix="ml/kg" value={mlPerKg} onChangeText={setMlPerKg} />
              {number(heightCm) > 0 && number(heightCm) <= 100 ? <Text style={s.validationText}>Height must be above 100 cm for a meaningful IBW.</Text> : null}
              <ResultGrid rows={[['IBW', `${ibw.toFixed(1)} kg`], ['Tidal volume', `${tidalVolume} ml`]]} />
            </ToolCard>
          )}

          {section === 'rr' && (
            <ToolCard title="RR Adjustment Calculator" subtitle="Target RR = current PaCO2 x current RR / desired PaCO2." icon="pulse-outline">
              <ToolInput label="Current PaCO2" suffix="mmHg" value={rrCurrentPaco2} onChangeText={setRrCurrentPaco2} />
              <ToolInput label="Current RR" suffix="/min" value={rrCurrentRate} onChangeText={setRrCurrentRate} />
              <ToolInput label="Desired PaCO2" suffix="mmHg" value={rrDesiredPaco2} onChangeText={setRrDesiredPaco2} />
              <ResultGrid rows={[['Target RR', `${rrTarget.toFixed(1)} /min`]]} />
            </ToolCard>
          )}

          {section === 'tidal' && (
            <ToolCard title="Tidal Volume Adjustment" subtitle="Target TV = current PaCO2 x current TV / desired PaCO2." icon="analytics-outline">
              <ToolInput label="Current PaCO2" suffix="mmHg" value={tvCurrentPaco2} onChangeText={setTvCurrentPaco2} />
              <ToolInput label="Current tidal volume" suffix="ml" value={tvCurrentVolume} onChangeText={setTvCurrentVolume} />
              <ToolInput label="Desired PaCO2" suffix="mmHg" value={tvDesiredPaco2} onChangeText={setTvDesiredPaco2} />
              <ResultGrid rows={[['Target tidal volume', `${tvTarget} ml`]]} />
            </ToolCard>
          )}

          {section === 'rox' && (
            <ToolCard title="ROX Index" subtitle="ROX = SpO2 / FiO2 / respiratory rate." icon="speedometer-outline">
              <ToolInput label="SpO2" suffix="%" value={spo2} onChangeText={setSpo2} />
              <Text style={s.label}>Time since HFNC started</Text>
              <Segmented
                value={roxTimepoint}
                onChange={setRoxTimepoint}
                options={[
                  { value: '2h', label: '2 hours' },
                  { value: '6h', label: '6 hours' },
                  { value: '12h', label: '12 hours' },
                  { value: 'other', label: 'Other' },
                ]}
              />
              <Text style={s.label}>FiO2 helper</Text>
              <View style={s.quickRow}>
                {[
                  ['Room air', '0.21'],
                  ['NC 1L', '0.25'],
                  ['NC 2L', '0.29'],
                  ['NC 3L', '0.33'],
                  ['NC 4L', '0.37'],
                  ['NC 5L', '0.41'],
                  ['NC 6L', '0.45'],
                  ['Mask', '0.60'],
                  ['NRB', '0.90'],
                  ['HFNC', '1.00'],
                ].map(([label, value]) => (
                  <SmallChip key={`${label}-${value}`} label={`${label} ${value}`} active={fio2 === value} onPress={() => setFio2(value)} />
                ))}
              </View>
              <ToolInput label="FiO2" suffix="" value={fio2} onChangeText={setFio2} />
              <Text style={s.noteText}>Use decimal format, e.g. 0.60.</Text>
              {fio2Validation ? <Text style={s.validationText}>{fio2Validation}</Text> : null}
              <ToolInput label="Respiratory rate" suffix="/min" value={roxRate} onChangeText={setRoxRate} />
              <ResultGrid rows={[
                ['ROX Index', rox.toFixed(2)],
                ['Risk category', roxInterpretation.risk],
                ['Suggested action', roxInterpretation.action],
                ['Time point', roxInterpretation.timePoint],
              ]} />
              <Text style={s.noteText}>Simple face mask: 0.35-0.60. Non-rebreather: 0.70-0.90. HFNC: 0.30-1.00.</Text>
              <Text style={s.noteText}>For clinical reference only. Use patient condition, work of breathing, mental status, oxygenation trend, and local policy.</Text>
            </ToolCard>
          )}

          {section === 'oxygen' && (
            <ToolCard title="Oxygen Cylinder Duration" subtitle="Estimate duration from cylinder factor, pressure, and flow." icon="timer-outline">
              <Segmented value={cylinderType} onChange={setCylinderType} options={[{ value: 'E', label: 'E cylinder' }, { value: 'H', label: 'H cylinder' }]} />
              <ToolInput label="Pressure" suffix="psi" value={cylinderPressure} onChangeText={setCylinderPressure} />
              <ToolInput label="Flow" suffix="L/min" value={oxygenFlow} onChangeText={setOxygenFlow} />
              <ResultGrid rows={[['Estimated duration', `${oxygenDuration.toFixed(1)} min`], ['Formula factor', cylinderType === 'E' ? '0.28' : '3.14']]} />
            </ToolCard>
          )}

          {section === 'medication' && (
            <ToolCard title="Medication Dose Calculator" subtitle="Volume = desired dose / concentration." icon="medkit-outline">
              <ToolInput label="Desired dose" suffix="mg" value={desiredDose} onChangeText={setDesiredDose} />
              <ToolInput label="Concentration" suffix="mg/ml" value={concentration} onChangeText={setConcentration} />
              <ResultGrid rows={[['Volume to give', `${medicationMl.toFixed(2)} ml`]]} />
            </ToolCard>
          )}

          {section === 'date' && (
            <>
              <ToolCard title="Gregorian to Hijri" subtitle="Pick a Gregorian date and view the Hijri equivalent." icon="calendar-outline">
                <TouchableOpacity style={s.pickBtn} onPress={() => setShowGregorianPicker(true)} activeOpacity={0.88}>
                  <Text style={s.pickBtnText}>{formatGregorianDate(gregorianDate)}</Text>
                  <Ionicons name="chevron-down" size={18} color={colors.mutedText} />
                </TouchableOpacity>
                {showGregorianPicker && (
                  <DateTimePicker
                    value={gregorianDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                    onChange={(_, selectedDate) => {
                      if (selectedDate) setGregorianDate(selectedDate);
                      if (Platform.OS !== 'ios') setShowGregorianPicker(false);
                    }}
                  />
                )}
                <ResultGrid rows={[['Hijri date', formatHijriParts(gregorianToHijri)]]} />
              </ToolCard>

              <ToolCard title="Hijri to Gregorian" subtitle="Enter Hijri date and convert back to Gregorian." icon="calendar-number-outline">
                <View style={s.threeCol}>
                  <ToolInput label="Day" value={hijriDay} onChangeText={setHijriDay} integer />
                  <ToolInput label="Month" value={hijriMonth} onChangeText={setHijriMonth} integer />
                  <ToolInput label="Year" value={hijriYear} onChangeText={setHijriYear} integer />
                </View>
                <ActionButton label="Convert date" onPress={handleHijriConvert} />
                <ResultGrid rows={[['Gregorian date', hijriResult || 'Waiting for conversion']]} />
              </ToolCard>
            </>
          )}

          {section === 'currency' && (
            <ToolCard title="Currency Converter" subtitle="Live conversion on demand with manual fallback." icon="cash-outline">
              <ToolInput label="Amount" value={amount} onChangeText={setAmount} />
              <View style={s.rowBetween}>
                <Text style={s.label}>From</Text>
                <TouchableOpacity onPress={swapCurrencies} style={s.swapBtn} activeOpacity={0.86}>
                  <Ionicons name="swap-horizontal" size={16} color={colors.navy} />
                  <Text style={s.swapText}>Swap</Text>
                </TouchableOpacity>
              </View>
              <CurrencyStrip selected={fromCurrency} onSelect={setFromCurrency} />
              <Text style={s.label}>To</Text>
              <CurrencyStrip selected={toCurrency} onSelect={setToCurrency} />
              <ToolInput label={`Manual rate: 1 ${fromCurrency}`} suffix={toCurrency} value={manualRate} onChangeText={setManualRate} />
              <ActionButton label={currencyLoading ? 'Converting...' : 'Convert'} onPress={convertCurrency} disabled={currencyLoading} />
              {currencyLoading ? <ActivityIndicator color={colors.coral} style={{ marginTop: 12 }} /> : null}
              <ResultGrid rows={[['Converted amount', currencyResult || 'Waiting for conversion'], ['Rate note', currencyNote]]} />
            </ToolCard>
          )}

          <DutySyncAdBanner placement="default" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ToolCard({ title, subtitle, icon, children }: any) {
  return (
    <PremiumCard>
      <View style={s.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{title}</Text>
          <Text style={s.cardSub}>{subtitle}</Text>
        </View>
        <View style={s.headerIcon}><Ionicons name={icon} size={22} color={colors.coral} /></View>
      </View>
      {children}
    </PremiumCard>
  );
}

function ToolChip({ label, icon, active, onPress }: any) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.86} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={[s.toolChip, active && s.toolChipActive]}>
      <Ionicons name={icon} size={16} color={active ? '#fff' : colors.coral} />
      <Text style={[s.toolChipText, active && s.toolChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function SmallChip({ label, active, onPress }: any) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.86} style={[s.smallChip, active && s.smallChipActive]}>
      <Text style={[s.smallChipText, active && s.smallChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Segmented({ value, onChange, options }: { value: any; onChange: (value: any) => void; options: Array<{ value: any; label: string }> }) {
  return (
    <View style={s.segmentRow}>
      {options.map((option) => (
        <SmallChip key={String(option.value)} label={option.label} active={value === option.value} onPress={() => onChange(option.value)} />
      ))}
    </View>
  );
}

function ToolInput({ label, suffix, value, onChangeText, integer }: { label: string; suffix?: string; value: string; onChangeText: (value: string) => void; integer?: boolean }) {
  return (
    <View style={s.inputWrap}>
      <Text style={s.label}>{label}</Text>
      <View style={s.inputRow}>
        <SemanticTextInput
          semanticType="number"
          minimum={0}
          step={integer ? 1 : 'any'}
          value={value}
          onChangeText={(text) => onChangeText(cleanNumber(text, integer))}
          keyboardType={integer ? 'number-pad' : 'decimal-pad'}
          placeholder="0"
          placeholderTextColor={colors.mutedText}
          style={s.input}
        />
        {!!suffix && <Text style={s.suffix}>{suffix}</Text>}
      </View>
    </View>
  );
}

function ResultGrid({ rows }: { rows: Array<[string, string]> }) {
  return (
    <View style={s.resultGrid}>
      {rows.map(([label, value]) => (
        <View key={label} style={s.resultBox}>
          <Text style={s.resultLabel}>{label}</Text>
          <Text style={s.resultValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function ActionButton({ label, onPress, disabled }: any) {
  return (
    <TouchableOpacity style={[s.actionBtn, disabled && { opacity: 0.6 }]} onPress={onPress} disabled={disabled} activeOpacity={0.88}>
      <Text style={s.actionText}>{label}</Text>
    </TouchableOpacity>
  );
}

function CurrencyStrip({ selected, onSelect }: { selected: string; onSelect: (currency: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.currencyStrip}>
      {currencies.map((currency) => (
        <SmallChip key={currency} label={currency} active={selected === currency} onPress={() => onSelect(currency)} />
      ))}
    </ScrollView>
  );
}

function normalizeSection(value: any): HelpfulSection {
  const v = String(value || '').trim().toLowerCase();
  if (['ibw', 'rr', 'tidal', 'rox', 'oxygen', 'medication', 'date', 'currency'].includes(v)) return v as HelpfulSection;
  if (v === 'dates' || v === 'calendar') return 'date';
  return 'ibw';
}

function cleanNumber(text: string, integer?: boolean) {
  const cleaned = String(text || '').replace(integer ? /[^0-9]/g : /[^0-9.]/g, '');
  if (integer) return cleaned;
  const [first, ...rest] = cleaned.split('.');
  return rest.length ? `${first}.${rest.join('')}` : first;
}

function number(value: string) {
  const parsed = Number(String(value || '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function round0(value: number) {
  return Math.round(Number.isFinite(value) ? value : 0);
}

function round1(value: number) {
  return Math.round((Number.isFinite(value) ? value : 0) * 10) / 10;
}

function round2(value: number) {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function round4(value: number) {
  return Math.round((Number.isFinite(value) ? value : 0) * 10000) / 10000;
}

function formatAmount(value: number) {
  if (!Number.isFinite(value)) return '0.00';
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function interpretRox(value: number, timepoint: '2h' | '6h' | '12h' | 'other') {
  if (!value) {
    return {
      risk: 'Waiting for inputs',
      action: 'Enter SpO2, FiO2, and respiratory rate.',
      timePoint: formatRoxTimepoint(timepoint),
    };
  }

  const failureThreshold = timepoint === '2h' ? 2.85 : timepoint === '6h' ? 3.47 : timepoint === '12h' ? 3.85 : null;

  if (value >= 4.88) {
    return {
      risk: 'Lower risk / likely HFNC success',
      action: timepoint === 'other'
        ? 'Use trend and clinical status.'
        : 'Continue close monitoring.',
      timePoint: formatRoxTimepoint(timepoint),
    };
  }

  if (failureThreshold !== null && value < failureThreshold) {
    return {
      risk: 'High risk of HFNC failure',
      action: 'Escalate assessment and discuss intubation/ICU review based on clinical status.',
      timePoint: formatRoxTimepoint(timepoint),
    };
  }

  if (timepoint === 'other' && value < 3.85) {
    return {
      risk: 'Concerning value',
      action: 'Interpret by timing and clinical status.',
      timePoint: formatRoxTimepoint(timepoint),
    };
  }

  return {
    risk: 'Indeterminate zone',
    action: 'Repeat assessment and monitor trend.',
    timePoint: formatRoxTimepoint(timepoint),
  };
}

function formatRoxTimepoint(value: '2h' | '6h' | '12h' | 'other') {
  if (value === '2h') return '2 hours';
  if (value === '6h') return '6 hours';
  if (value === '12h') return '12 hours';
  return 'Other / not sure';
}

function formatGregorianDate(date: Date) {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function getHijriParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(date);
  const getPart = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { day: getPart('day'), month: getPart('month'), year: getPart('year') };
}

function formatHijriParts(parts: { day: number; month: number; year: number }) {
  if (!parts.day || !parts.month || !parts.year) return 'Not available';
  return `${parts.day}/${parts.month}/${parts.year} AH`;
}

function convertHijriToGregorian(day: number, month: number, year: number) {
  if (!day || !month || !year) return null;
  const approx = new Date(year + 579, month - 1, day);
  const start = new Date(approx.getTime() - 400 * 86400000);
  const end = new Date(approx.getTime() + 400 * 86400000);
  for (let current = start.getTime(); current <= end.getTime(); current += 86400000) {
    const candidate = new Date(current);
    const parts = getHijriParts(candidate);
    if (parts.day === day && parts.month === month && parts.year === year) return candidate;
  }
  return null;
}

const s = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  heroTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  heroSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 6 },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 14 },
  toolChip: { flexGrow: 1, flexBasis: '47%', minWidth: 132, minHeight: 46, paddingHorizontal: 13, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  toolChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  toolChipText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  toolChipTextActive: { color: '#fff' },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14, marginBottom: 14 },
  headerIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 18, marginTop: 4 },
  label: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 7 },
  inputWrap: { marginTop: 12, flex: 1 },
  inputRow: { minHeight: 50, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  input: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '900', paddingHorizontal: 14, minHeight: 50 },
  suffix: { color: colors.mutedText, fontSize: 12, fontWeight: '900', paddingRight: 14 },
  segmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 2 },
  smallChip: { minHeight: 38, paddingHorizontal: 13, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  smallChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  smallChipText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  smallChipTextActive: { color: '#fff' },
  resultGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  resultBox: { flexGrow: 1, flexBasis: '46%', borderRadius: 18, padding: 14, backgroundColor: colors.cream2, borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  resultLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  resultValue: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 6, lineHeight: 25 },
  noteText: { color: colors.mutedText, fontSize: 11, fontWeight: '800', lineHeight: 16, marginTop: 10 },
  validationText: { color: colors.coral, fontSize: 12, fontWeight: '900', lineHeight: 17, marginTop: 8 },
  pickBtn: { minHeight: 50, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  pickBtnText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  threeCol: { flexDirection: 'row', gap: 8 },
  actionBtn: { minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 6 },
  swapBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.blueSoft },
  swapText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  currencyStrip: { gap: 8, paddingVertical: 6, paddingRight: 8 },
});
