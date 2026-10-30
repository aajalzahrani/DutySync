import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import DateTimePicker from './components/SemanticDateTimePicker';
import SemanticTextInput from './components/SemanticTextInput';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PremiumCard, useDutySyncUI } from './DutySyncUI';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { isDemoUser } from './demoData';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import {
  calculateAaGradient,
  calculateAnionGap,
  calculateArterialOxygenContent,
  calculatePredictedIncentiveSpirometryMl,
  calculatePredictedPefrLpm,
  calculateDrivingPressure,
  calculateDynamicCompliance,
  calculateOxygenationIndex,
  calculatePao2Fio2Ratio,
  calculateStaticCompliance,
  estimateInhaledNitricOxideSourceFlow,
  estimateMeanInspiratoryFlow,
  interpretAaGradient,
  interpretDrivingPressure,
  interpretOxygenContent,
  interpretOxygenationIndex,
  type ClinicalTone,
} from './helpfulTools/respiratoryCalculators';

type HelpfulSection =
  | 'ibw'
  | 'rr'
  | 'tidal'
  | 'driving'
  | 'cstat'
  | 'cdyn'
  | 'ino'
  | 'rox'
  | 'aa'
  | 'oi'
  | 'cao2'
  | 'pf'
  | 'oxygen'
  | 'ag'
  | 'ispred'
  | 'medication'
  | 'date'
  | 'currency';

type ToolTone = 'coral' | 'sage' | 'blue' | 'purple' | 'amber';

type ToolDefinition = { key: HelpfulSection; label: string; icon: any };
type ToolGroupDefinition = { title: string; icon: any; tone: ToolTone; tools: ToolDefinition[] };

const toolGroups: ToolGroupDefinition[] = [
  {
    title: 'Ventilation',
    icon: 'pulse-outline',
    tone: 'coral',
    tools: [
      { key: 'ibw', label: 'IBW / TV', icon: 'body-outline' },
      { key: 'rr', label: 'RR Adjust', icon: 'pulse-outline' },
      { key: 'tidal', label: 'TV Adjust', icon: 'analytics-outline' },
      { key: 'driving', label: 'Driving Pressure', icon: 'swap-vertical-outline' },
      { key: 'cstat', label: 'Static Compliance', icon: 'analytics-outline' },
      { key: 'cdyn', label: 'Dynamic Compliance', icon: 'pulse-outline' },
      { key: 'ispred', label: 'IS / PEFR', icon: 'body-outline' },
      { key: 'ino', label: 'iNO', icon: 'cloud-outline' },
    ],
  },
  {
    title: 'Oxygenation',
    icon: 'water-outline',
    tone: 'blue',
    tools: [
      { key: 'rox', label: 'ROX Index', icon: 'speedometer-outline' },
      { key: 'pf', label: 'P/F Ratio', icon: 'stats-chart-outline' },
      { key: 'aa', label: 'A-a Gradient', icon: 'git-compare-outline' },
      { key: 'oi', label: 'Oxygenation Index', icon: 'stats-chart-outline' },
      { key: 'cao2', label: 'O2 Content', icon: 'water-outline' },
      { key: 'oxygen', label: 'O2 Duration', icon: 'timer-outline' },
    ],
  },
  {
    title: 'Acid–Base',
    icon: 'analytics-outline',
    tone: 'amber',
    tools: [
      { key: 'ag', label: 'Anion Gap', icon: 'analytics-outline' },
    ],
  },
  {
    title: 'Utilities',
    icon: 'apps-outline',
    tone: 'purple',
    tools: [
      { key: 'medication', label: 'Medication', icon: 'medkit-outline' },
      { key: 'date', label: 'Calendar', icon: 'calendar-outline' },
      { key: 'currency', label: 'Currency', icon: 'cash-outline' },
    ],
  },
];

const toolTonePalette: Record<ToolTone, { accent: string; soft: string; soft2: string }> = {
  coral: { accent: colors.coral, soft: colors.coralSoft, soft2: '#FFF5F2' },
  sage: { accent: colors.sage, soft: colors.sageSoft, soft2: '#F4FBF7' },
  blue: { accent: colors.blue, soft: colors.blueSoft, soft2: '#F4FBFE' },
  purple: { accent: colors.purple, soft: colors.purpleSoft, soft2: '#F8F6FF' },
  amber: { accent: colors.amber, soft: colors.amberSoft, soft2: '#FFF9ED' },
};

const currencies = ['SAR', 'USD', 'EUR', 'GBP', 'AED', 'QAR', 'KWD', 'BHD', 'OMR', 'PHP', 'INR', 'PKR', 'EGP', 'JPY'];
const defaultManualRates: Record<string, number> = {
  SAR_USD: 0.2666,
  USD_SAR: 3.75,
  SAR_PHP: 15.6,
  PHP_SAR: 0.064,
};

export default function HelpfulToolsScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  const ui = useDutySyncUI();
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

  const [drivingPlateau, setDrivingPlateau] = useState('28');
  const [drivingPeep, setDrivingPeep] = useState('12');

  const [complianceTidalVolume, setComplianceTidalVolume] = useState('500');
  const [compliancePlateau, setCompliancePlateau] = useState('25');
  const [compliancePeak, setCompliancePeak] = useState('35');
  const [compliancePeep, setCompliancePeep] = useState('5');

  const [inoTidalVolume, setInoTidalVolume] = useState('500');
  const [inoInspiratoryTime, setInoInspiratoryTime] = useState('1.0');
  const [inoDesiredPpm, setInoDesiredPpm] = useState('20');
  const [inoCylinderPpm, setInoCylinderPpm] = useState('800');

  const [aaAge, setAaAge] = useState('');
  const [aaFio2, setAaFio2] = useState('0.21');
  const [aaPaco2, setAaPaco2] = useState('40');
  const [aaPao2, setAaPao2] = useState('80');
  const [aaBarometricPressure, setAaBarometricPressure] = useState('760');

  const [pfPao2, setPfPao2] = useState('80');
  const [pfFio2, setPfFio2] = useState('0.40');

  const [oiFio2, setOiFio2] = useState('0.60');
  const [oiMap, setOiMap] = useState('15');
  const [oiPao2, setOiPao2] = useState('80');
  const [oiContext, setOiContext] = useState<'adult' | 'pediatric'>('adult');

  const [oxygenHb, setOxygenHb] = useState('12');
  const [oxygenSao2, setOxygenSao2] = useState('95');
  const [oxygenPao2, setOxygenPao2] = useState('80');

  const [anionSodium, setAnionSodium] = useState('140');
  const [anionChloride, setAnionChloride] = useState('104');
  const [anionBicarbonate, setAnionBicarbonate] = useState('24');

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
  const [currencyNote, setCurrencyNote] = useState('Ready');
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

  const drivingPressure = useMemo(
    () => calculateDrivingPressure(number(drivingPlateau), number(drivingPeep)),
    [drivingPlateau, drivingPeep],
  );
  const drivingInterpretation = useMemo(() => interpretDrivingPressure(drivingPressure), [drivingPressure]);

  const staticCompliance = useMemo(
    () => calculateStaticCompliance(number(complianceTidalVolume), number(compliancePlateau), number(compliancePeep)),
    [complianceTidalVolume, compliancePlateau, compliancePeep],
  );
  const dynamicCompliance = useMemo(
    () => calculateDynamicCompliance(number(complianceTidalVolume), number(compliancePeak), number(compliancePeep)),
    [complianceTidalVolume, compliancePeak, compliancePeep],
  );
  const staticComplianceValidation = useMemo(() => {
    if (!complianceTidalVolume.trim() || !compliancePlateau.trim() || !compliancePeep.trim()) return '';
    if (number(complianceTidalVolume) <= 0) return 'Tidal volume must be greater than 0 mL.';
    if (number(compliancePeep) < 0) return 'Total PEEP cannot be negative.';
    if (number(compliancePlateau) <= number(compliancePeep)) return 'Plateau pressure must be greater than Total PEEP.';
    return '';
  }, [complianceTidalVolume, compliancePlateau, compliancePeep]);
  const dynamicComplianceValidation = useMemo(() => {
    if (!complianceTidalVolume.trim() || !compliancePeak.trim() || !compliancePeep.trim()) return '';
    if (number(complianceTidalVolume) <= 0) return 'Tidal volume must be greater than 0 mL.';
    if (number(compliancePeep) < 0) return 'Total PEEP cannot be negative.';
    if (number(compliancePeak) <= number(compliancePeep)) return 'Peak inspiratory pressure must be greater than Total PEEP.';
    return '';
  }, [complianceTidalVolume, compliancePeak, compliancePeep]);
  const predictedIncentiveSpirometryMl = useMemo(
    () => calculatePredictedIncentiveSpirometryMl(ibw),
    [ibw],
  );
  const predictedPefrLpm = useMemo(
    () => calculatePredictedPefrLpm(number(heightCm)),
    [heightCm],
  );
  const predictedIsValidation = useMemo(() => {
    if (!heightCm.trim()) return '';
    if (number(heightCm) <= 100) return 'Height must be above 100 cm for a meaningful IBW.';
    return '';
  }, [heightCm]);

  const inoEstimatedFlow = useMemo(
    () => estimateMeanInspiratoryFlow(number(inoTidalVolume), number(inoInspiratoryTime)),
    [inoTidalVolume, inoInspiratoryTime],
  );
  const inoSourceFlow = useMemo(
    () => estimateInhaledNitricOxideSourceFlow(inoEstimatedFlow || 0, number(inoDesiredPpm), number(inoCylinderPpm)),
    [inoEstimatedFlow, inoDesiredPpm, inoCylinderPpm],
  );
  const inoValidation = useMemo(() => {
    if (!inoTidalVolume.trim() || !inoInspiratoryTime.trim() || !inoDesiredPpm.trim() || !inoCylinderPpm.trim()) return '';
    if (number(inoTidalVolume) <= 0) return 'Tidal volume must be greater than 0 mL.';
    if (number(inoInspiratoryTime) <= 0) return 'Inspiratory time must be greater than 0 seconds.';
    if (number(inoDesiredPpm) <= 0) return 'Desired iNO dose must be greater than 0 ppm.';
    if (number(inoCylinderPpm) <= number(inoDesiredPpm)) return 'Cylinder concentration must be higher than the desired iNO dose.';
    return '';
  }, [inoTidalVolume, inoInspiratoryTime, inoDesiredPpm, inoCylinderPpm]);

  const aaAgeValue = aaAge.trim() ? number(aaAge) : null;
  const aaGradient = useMemo(() => calculateAaGradient({
    ageYears: aaAgeValue,
    fio2: number(aaFio2),
    paco2: number(aaPaco2),
    pao2: number(aaPao2),
    barometricPressure: number(aaBarometricPressure),
  }), [aaAgeValue, aaFio2, aaPaco2, aaPao2, aaBarometricPressure]);
  const aaInterpretation = useMemo(
    () => interpretAaGradient(aaGradient, number(aaFio2), number(aaBarometricPressure)),
    [aaGradient, aaFio2, aaBarometricPressure],
  );
  const aaShowsAgeReference = !!aaGradient
    && aaGradient.expectedAgeGradient !== null
    && number(aaFio2) >= 0.2
    && number(aaFio2) <= 0.22
    && number(aaBarometricPressure) >= 740
    && number(aaBarometricPressure) <= 780;
  const aaAgeReferenceValue = aaShowsAgeReference ? aaGradient?.expectedAgeGradient ?? null : null;

  const pfRatio = useMemo(
    () => calculatePao2Fio2Ratio(number(pfPao2), number(pfFio2)),
    [pfPao2, pfFio2],
  );
  const pfValidation = useMemo(() => {
    if (!pfPao2.trim() || !pfFio2.trim()) return '';
    if (number(pfPao2) <= 0) return 'PaO2 must be greater than 0 mmHg.';
    if (number(pfFio2) <= 0 || number(pfFio2) > 1) return 'Enter FiO2 as a decimal between 0 and 1, for example 0.40 for 40%.';
    return '';
  }, [pfPao2, pfFio2]);

  const oxygenationIndex = useMemo(
    () => calculateOxygenationIndex(number(oiFio2), number(oiMap), number(oiPao2)),
    [oiFio2, oiMap, oiPao2],
  );
  const oiInterpretation = useMemo(
    () => interpretOxygenationIndex(oxygenationIndex, oiContext),
    [oxygenationIndex, oiContext],
  );

  const arterialOxygenContent = useMemo(
    () => calculateArterialOxygenContent(number(oxygenHb), number(oxygenSao2), number(oxygenPao2)),
    [oxygenHb, oxygenSao2, oxygenPao2],
  );
  const oxygenContentInterpretation = useMemo(() => interpretOxygenContent(arterialOxygenContent), [arterialOxygenContent]);

  const anionGap = useMemo(
    () => calculateAnionGap(number(anionSodium), number(anionChloride), number(anionBicarbonate)),
    [anionSodium, anionChloride, anionBicarbonate],
  );
  const anionGapValidation = useMemo(() => {
    if (!anionSodium.trim() || !anionChloride.trim() || !anionBicarbonate.trim()) return '';
    if (number(anionSodium) <= 0 || number(anionChloride) < 0 || number(anionBicarbonate) < 0) return 'Enter valid electrolyte values.';
    return '';
  }, [anionSodium, anionChloride, anionBicarbonate]);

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
      setCurrencyNote(`1 ${fromCurrency} = ${round4(demoRate)} ${toCurrency}`);
      return;
    }

    setCurrencyLoading(true);
    setCurrencyNote('Fetching...');
    try {
      const response = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(fromCurrency)}`);
      const data = await response.json();
      const rate = Number(data?.rates?.[toCurrency]);
      if (!response.ok || !Number.isFinite(rate) || rate <= 0) throw new Error('Rate unavailable');
      setCurrencyResult(`${formatAmount(numericAmount * rate)} ${toCurrency}`);
      setManualRate(String(round4(rate)));
      setCurrencyNote(`1 ${fromCurrency} = ${round4(rate)} ${toCurrency}`);
    } catch (error) {
      const fallbackRate = number(manualRate);
      if (fallbackRate > 0) {
        setCurrencyResult(`${formatAmount(numericAmount * fallbackRate)} ${toCurrency}`);
        setCurrencyNote(`Manual: 1 ${fromCurrency} = ${round4(fallbackRate)} ${toCurrency}`);
      } else {
        setCurrencyResult('');
        setCurrencyNote('Enter a manual rate');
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

  const activeTool = (
    <>
      {section === 'ibw' && (
            <ToolCard title="IBW / Tidal Volume" icon="body-outline" tone="coral">
              <Segmented value={sex} onChange={setSex} options={[{ value: 'male', label: 'Men' }, { value: 'female', label: 'Women' }]} />
              <ToolInput label="Height in cm" suffix="cm" value={heightCm} onChangeText={setHeightCm} />
              <ToolInput label="Desired tidal volume" suffix="ml/kg" value={mlPerKg} onChangeText={setMlPerKg} />
              {number(heightCm) > 0 && number(heightCm) <= 100 ? <Text style={s.validationText}>Height must be above 100 cm for a meaningful IBW.</Text> : null}
              <ResultGrid rows={[['IBW', `${ibw.toFixed(1)} kg`], ['Tidal volume', `${tidalVolume} ml`]]} />
            </ToolCard>
          )}

          {section === 'rr' && (
            <ToolCard title="RR Adjustment" icon="pulse-outline" tone="coral">
              <ToolInput label="Current PaCO2" suffix="mmHg" value={rrCurrentPaco2} onChangeText={setRrCurrentPaco2} />
              <ToolInput label="Current RR" suffix="/min" value={rrCurrentRate} onChangeText={setRrCurrentRate} />
              <ToolInput label="Desired PaCO2" suffix="mmHg" value={rrDesiredPaco2} onChangeText={setRrDesiredPaco2} />
              <ResultGrid rows={[['Target RR', `${rrTarget.toFixed(1)} /min`]]} />
            </ToolCard>
          )}

          {section === 'tidal' && (
            <ToolCard title="Tidal Volume Adjustment" icon="analytics-outline" tone="coral">
              <ToolInput label="Current PaCO2" suffix="mmHg" value={tvCurrentPaco2} onChangeText={setTvCurrentPaco2} />
              <ToolInput label="Current tidal volume" suffix="ml" value={tvCurrentVolume} onChangeText={setTvCurrentVolume} />
              <ToolInput label="Desired PaCO2" suffix="mmHg" value={tvDesiredPaco2} onChangeText={setTvDesiredPaco2} />
              <ResultGrid rows={[['Target tidal volume', `${tvTarget} ml`]]} />
            </ToolCard>
          )}

          {section === 'driving' && (
            <ToolCard
              title="Driving Pressure"
              icon="swap-vertical-outline"
              tone="coral"
            >
              <View style={s.twoCol}>
                <ToolInput label="Plateau pressure" suffix="cmH2O" value={drivingPlateau} onChangeText={setDrivingPlateau} />
                <ToolInput label="Total PEEP" suffix="cmH2O" value={drivingPeep} onChangeText={setDrivingPeep} />
              </View>
              <ResultGrid rows={[['Driving pressure', drivingPressure === null ? 'Check inputs' : `${round1(drivingPressure).toFixed(1)} cmH2O`]]} />
              <ClinicalStatus interpretation={drivingInterpretation} />
            </ToolCard>
          )}

          {section === 'cstat' && (
            <ToolCard
              title="Static Compliance"
              subtitle="Respiratory-system static compliance"
              icon="analytics-outline"
              tone="coral"
            >
              <View style={s.twoCol}>
                <ToolInput label="Tidal volume" suffix="mL" value={complianceTidalVolume} onChangeText={setComplianceTidalVolume} />
                <ToolInput label="Plateau pressure" suffix="cmH2O" value={compliancePlateau} onChangeText={setCompliancePlateau} />
              </View>
              <ToolInput label="Total PEEP" suffix="cmH2O" value={compliancePeep} onChangeText={setCompliancePeep} />
              {staticComplianceValidation ? <Text style={s.validationText}>{staticComplianceValidation}</Text> : null}
              <ResultGrid rows={[['Static compliance', staticCompliance === null ? 'Check inputs' : `${round1(staticCompliance).toFixed(1)} mL/cmH2O`]]} />
              <SafetyStrip text="Cstat = VT / (Pplat - Total PEEP) · Use a reliable plateau pressure" />
            </ToolCard>
          )}

          {section === 'cdyn' && (
            <ToolCard
              title="Dynamic Compliance"
              subtitle="Respiratory-system dynamic compliance"
              icon="pulse-outline"
              tone="coral"
            >
              <View style={s.twoCol}>
                <ToolInput label="Tidal volume" suffix="mL" value={complianceTidalVolume} onChangeText={setComplianceTidalVolume} />
                <ToolInput label="Peak inspiratory pressure" suffix="cmH2O" value={compliancePeak} onChangeText={setCompliancePeak} />
              </View>
              <ToolInput label="Total PEEP" suffix="cmH2O" value={compliancePeep} onChangeText={setCompliancePeep} />
              {dynamicComplianceValidation ? <Text style={s.validationText}>{dynamicComplianceValidation}</Text> : null}
              <ResultGrid rows={[['Dynamic compliance', dynamicCompliance === null ? 'Check inputs' : `${round1(dynamicCompliance).toFixed(1)} mL/cmH2O`]]} />
              <SafetyStrip text="Cdyn = VT / (PIP - Total PEEP) · Peak pressure includes resistive load" />
            </ToolCard>
          )}

          {section === 'ispred' && (
            <ToolCard
              title="Predicted IS / PEFR"
              subtitle="Uses the same IBW inputs as IBW / TV"
              icon="body-outline"
              tone="sage"
            >
              <Text style={s.label}>Sex</Text>
              <Segmented
                value={sex}
                onChange={setSex}
                options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]}
              />
              <ToolInput label="Height in cm" suffix="cm" value={heightCm} onChangeText={setHeightCm} />
              {predictedIsValidation ? <Text style={s.validationText}>{predictedIsValidation}</Text> : null}
              <ResultGrid rows={[
                ['IBW', ibw > 0 ? `${ibw.toFixed(1)} kg` : 'Check inputs'],
                ['Predicted IS', predictedIncentiveSpirometryMl === null ? 'Check inputs' : `${round0(predictedIncentiveSpirometryMl)} mL`],
                ['Predicted PEFR', predictedPefrLpm === null ? 'Check inputs' : `${round0(predictedPefrLpm)} L/min`],
              ]} />
              <SafetyStrip text="Predicted IS = IBW × 20 · Predicted PEFR = (Height cm - 80) × 5" />
            </ToolCard>
          )}

          {section === 'ino' && (
            <ToolCard
              title="iNO Flow Rate Estimation"
              icon="cloud-outline"
              tone="sage"
            >
              <View style={s.twoCol}>
                <ToolInput label="Tidal volume" suffix="mL" value={inoTidalVolume} onChangeText={setInoTidalVolume} />
                <ToolInput label="Inspiratory time" suffix="sec" value={inoInspiratoryTime} onChangeText={setInoInspiratoryTime} />
              </View>
              <Text style={s.label}>Desired iNO dose</Text>
              <View style={s.quickRow}>
                {['5', '10', '20', '40'].map((value) => (
                  <SmallChip key={value} label={`${value} ppm`} active={inoDesiredPpm === value} onPress={() => setInoDesiredPpm(value)} />
                ))}
              </View>
              <View style={s.twoCol}>
                <ToolInput label="Desired iNO" suffix="ppm" value={inoDesiredPpm} onChangeText={setInoDesiredPpm} />
                <ToolInput label="Cylinder concentration" suffix="ppm" value={inoCylinderPpm} onChangeText={setInoCylinderPpm} integer />
              </View>
              {inoValidation ? <Text style={s.validationText}>{inoValidation}</Text> : null}
              <ResultGrid rows={[
                ['Mean inspiratory flow', inoEstimatedFlow === null ? 'Check inputs' : `${round2(inoEstimatedFlow).toFixed(2)} L/min`],
                ['iNO gas flow', inoSourceFlow === null ? 'Check inputs' : `${round2(inoSourceFlow).toFixed(2)} L/min`],
              ]} />
              <SafetyStrip text="Estimate only · Verify on delivery system" />
            </ToolCard>
          )}

          {section === 'rox' && (
            <ToolCard title="ROX Index" icon="speedometer-outline" tone="blue">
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
              <ToolInput label="FiO2 (0-1)" suffix="" value={fio2} onChangeText={setFio2} />
              {fio2Validation ? <Text style={s.validationText}>{fio2Validation}</Text> : null}
              <ToolInput label="Respiratory rate" suffix="/min" value={roxRate} onChangeText={setRoxRate} />
              <ResultGrid rows={[
                ['ROX Index', rox.toFixed(2)],
                ['Risk category', roxInterpretation.risk],
                ['Suggested action', roxInterpretation.action],
                ['Time point', roxInterpretation.timePoint],
              ]} />
            </ToolCard>
          )}

          {section === 'pf' && (
            <ToolCard
              title="PaO2 / FiO2 Ratio"
              subtitle="P/F ratio"
              icon="stats-chart-outline"
              tone="blue"
            >
              <View style={s.twoCol}>
                <ToolInput label="PaO2" suffix="mmHg" value={pfPao2} onChangeText={setPfPao2} />
                <ToolInput label="FiO2 (0-1)" value={pfFio2} onChangeText={setPfFio2} />
              </View>
              {pfValidation ? <Text style={s.validationText}>{pfValidation}</Text> : null}
              <ResultGrid rows={[['P/F ratio', pfRatio === null ? 'Check inputs' : `${round0(pfRatio)} mmHg`]]} />
              <SafetyStrip text="P/F = PaO2 / FiO2 · Ratio alone does not establish ARDS" />
            </ToolCard>
          )}

          {section === 'aa' && (
            <ToolCard
              title="A-a Gradient"
              icon="git-compare-outline"
              tone="blue"
            >
              <View style={s.twoCol}>
                <ToolInput label="FiO2 (0-1)" value={aaFio2} onChangeText={setAaFio2} />
                <ToolInput label="Age (optional)" suffix="years" value={aaAge} onChangeText={setAaAge} integer />
              </View>
              <View style={s.twoCol}>
                <ToolInput label="PaCO2" suffix="mmHg" value={aaPaco2} onChangeText={setAaPaco2} />
                <ToolInput label="PaO2" suffix="mmHg" value={aaPao2} onChangeText={setAaPao2} />
              </View>
              <ToolInput label="Barometric pressure" suffix="mmHg" value={aaBarometricPressure} onChangeText={setAaBarometricPressure} />
              <ResultGrid rows={[
                ['Alveolar PO2 (PAO2)', aaGradient ? `${round1(aaGradient.alveolarOxygen).toFixed(1)} mmHg` : 'Check inputs'],
                ['A-a gradient', aaGradient ? `${round1(aaGradient.gradient).toFixed(1)} mmHg` : 'Check inputs'],
                ...(aaAgeReferenceValue !== null
                  ? [['Age reference', `${round1(aaAgeReferenceValue).toFixed(1)} mmHg`] as [string, string]]
                  : []),
              ]} />
              <ClinicalStatus interpretation={aaInterpretation} />
            </ToolCard>
          )}

          {section === 'oi' && (
            <ToolCard
              title="Oxygenation Index"
              icon="stats-chart-outline"
              tone="purple"
            >
              <Text style={s.label}>Context</Text>
              <Segmented
                value={oiContext}
                onChange={setOiContext}
                options={[
                  { value: 'adult', label: 'Adult' },
                  { value: 'pediatric', label: 'Pediatric IMV' },
                ]}
              />
              <View style={s.twoCol}>
                <ToolInput label="FiO2 (0-1)" value={oiFio2} onChangeText={setOiFio2} />
                <ToolInput label="Mean airway pressure" suffix="cmH2O" value={oiMap} onChangeText={setOiMap} />
              </View>
              <ToolInput label="PaO2" suffix="mmHg" value={oiPao2} onChangeText={setOiPao2} />
              <ResultGrid rows={[['Oxygenation Index', oxygenationIndex === null ? 'Check inputs' : round2(oxygenationIndex).toFixed(2)]]} />
              <ClinicalStatus
                interpretation={oiContext === 'adult'
                  ? { ...oiInterpretation, title: 'Adult · No universal severity cutoff' }
                  : oiInterpretation}
              />
            </ToolCard>
          )}

          {section === 'cao2' && (
            <ToolCard
              title="Arterial Oxygen Content (CaO2)"
              icon="water-outline"
              tone="sage"
            >
              <View style={s.twoCol}>
                <ToolInput label="Hemoglobin" suffix="g/dL" value={oxygenHb} onChangeText={setOxygenHb} />
                <ToolInput label="SaO2" suffix="%" value={oxygenSao2} onChangeText={setOxygenSao2} />
              </View>
              <ToolInput label="PaO2" suffix="mmHg" value={oxygenPao2} onChangeText={setOxygenPao2} />
              <ResultGrid rows={[
                ['Total CaO2', arterialOxygenContent ? `${round2(arterialOxygenContent.total).toFixed(2)} mL O2/dL` : 'Check inputs'],
                ['Hb-bound O2', arterialOxygenContent ? `${round2(arterialOxygenContent.hemoglobinBound).toFixed(2)} mL O2/dL` : 'Check inputs'],
                ['Dissolved O2', arterialOxygenContent ? `${round2(arterialOxygenContent.dissolved).toFixed(2)} mL O2/dL` : 'Check inputs'],
              ]} />
              <ClinicalStatus interpretation={oxygenContentInterpretation} />
            </ToolCard>
          )}

          {section === 'oxygen' && (
            <ToolCard title="Oxygen Cylinder Duration" icon="timer-outline" tone="blue">
              <Segmented value={cylinderType} onChange={setCylinderType} options={[{ value: 'E', label: 'E cylinder' }, { value: 'H', label: 'H cylinder' }]} />
              <ToolInput label="Pressure" suffix="psi" value={cylinderPressure} onChangeText={setCylinderPressure} />
              <ToolInput label="Flow" suffix="L/min" value={oxygenFlow} onChangeText={setOxygenFlow} />
              <ResultGrid rows={[['Estimated duration', `${oxygenDuration.toFixed(1)} min`], ['Formula factor', cylinderType === 'E' ? '0.28' : '3.14']]} />
            </ToolCard>
          )}

          {section === 'ag' && (
            <ToolCard
              title="Anion Gap"
              subtitle="Standard calculation without potassium"
              icon="analytics-outline"
              tone="amber"
            >
              <ToolInput label="Sodium (Na)" suffix="mEq/L" value={anionSodium} onChangeText={setAnionSodium} />
              <View style={s.twoCol}>
                <ToolInput label="Chloride (Cl)" suffix="mEq/L" value={anionChloride} onChangeText={setAnionChloride} />
                <ToolInput label="Bicarbonate (HCO3)" suffix="mEq/L" value={anionBicarbonate} onChangeText={setAnionBicarbonate} />
              </View>
              {anionGapValidation ? <Text style={s.validationText}>{anionGapValidation}</Text> : null}
              <ResultGrid rows={[['Anion gap', anionGap === null ? 'Check inputs' : `${round1(anionGap).toFixed(1)} mEq/L`]]} />
              <SafetyStrip text="AG = Na - (Cl + HCO3) · Reference interval varies by laboratory; albumin affects interpretation" />
            </ToolCard>
          )}

          {section === 'medication' && (
            <ToolCard title="Medication Dose" icon="medkit-outline" tone="purple">
              <ToolInput label="Desired dose" suffix="mg" value={desiredDose} onChangeText={setDesiredDose} />
              <ToolInput label="Concentration" suffix="mg/ml" value={concentration} onChangeText={setConcentration} />
              <ResultGrid rows={[['Volume to give', `${medicationMl.toFixed(2)} ml`]]} />
            </ToolCard>
          )}

          {section === 'date' && (
            <>
              <ToolCard title="Gregorian to Hijri" icon="calendar-outline" tone="purple">
                <TouchableOpacity style={s.pickBtn} onPress={() => setShowGregorianPicker(true)} activeOpacity={0.88}>
                  <Text style={s.pickBtnText}>{formatGregorianDate(gregorianDate)}</Text>
                  <Ionicons name="chevron-down" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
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

              <ToolCard title="Hijri to Gregorian" icon="calendar-number-outline" tone="purple">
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
            <ToolCard title="Currency Converter" icon="cash-outline" tone="purple">
              <ToolInput label="Amount" value={amount} onChangeText={setAmount} />
              <View style={s.rowBetween}>
                <Text style={s.label}>From</Text>
                <TouchableOpacity onPress={swapCurrencies} style={s.swapBtn} activeOpacity={0.86}>
                  <Ionicons name="swap-horizontal" size={16} color={appearance.color(colors.navy, 'text')} />
                  <Text style={s.swapText}>Swap</Text>
                </TouchableOpacity>
              </View>
              <CurrencyStrip selected={fromCurrency} onSelect={setFromCurrency} />
              <Text style={s.label}>To</Text>
              <CurrencyStrip selected={toCurrency} onSelect={setToCurrency} />
              <ToolInput label={`Manual rate: 1 ${fromCurrency}`} suffix={toCurrency} value={manualRate} onChangeText={setManualRate} />
              <ActionButton label={currencyLoading ? 'Converting...' : 'Convert'} onPress={convertCurrency} disabled={currencyLoading} />
              {currencyLoading ? <ActivityIndicator color={appearance.color(colors.coral, 'accent')} style={{ marginTop: 12 }} /> : null}
              <ResultGrid rows={[['Converted amount', currencyResult || 'Waiting for conversion'], ['Rate note', currencyNote]]} />
            </ToolCard>
          )}
    </>
  );

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: 40 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <ProfileJourneyHero
            title="Helpful Tools"
            subtitle="Calculators & utilities"
            eyebrow="TOOLS"
            kind="tools"
            tone="teal"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          />

          <View style={s.toolGroups}>
            {toolGroups.map((group) => {
              const palette = toolTonePalette[group.tone];
              const activeGroup = group.tools.some((item) => item.key === section);
              return (
                <React.Fragment key={group.title}>
                  <PremiumCard>
                    <View style={[s.toolGroupPanel, { backgroundColor: appearance.color(palette.soft2, group.tone === 'sage' ? 'successSoft' : group.tone === 'amber' ? 'warningSoft' : group.tone === 'purple' ? 'violetSoft' : group.tone === 'blue' ? 'infoSoft' : 'accentSoft') }]}>
                      <View style={s.toolGroupHeader}>
                        <View style={[s.toolGroupIcon, { backgroundColor: appearance.color(palette.soft, group.tone === 'sage' ? 'successSoft' : group.tone === 'amber' ? 'warningSoft' : group.tone === 'purple' ? 'violetSoft' : group.tone === 'blue' ? 'infoSoft' : 'accentSoft') }]}>
                          <Ionicons name={group.icon} size={17} color={appearance.color(palette.accent, group.tone === 'sage' ? 'success' : group.tone === 'amber' ? 'warning' : group.tone === 'purple' ? 'violet' : group.tone === 'blue' ? 'info' : 'accent')} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.toolGroupTitle}>{group.title}</Text>
                        </View>
                        <View style={[s.toolGroupCount, { backgroundColor: appearance.color(palette.soft, group.tone === 'sage' ? 'successSoft' : group.tone === 'amber' ? 'warningSoft' : group.tone === 'purple' ? 'violetSoft' : group.tone === 'blue' ? 'infoSoft' : 'accentSoft') }]}>
                          <Text style={[s.toolGroupCountText, { color: appearance.color(palette.accent, group.tone === 'sage' ? 'success' : group.tone === 'amber' ? 'warning' : group.tone === 'purple' ? 'violet' : group.tone === 'blue' ? 'info' : 'accent') }]}>{group.tools.length}</Text>
                        </View>
                      </View>
                      <View style={s.toolGrid}>
                        {group.tools.map((item) => (
                          <ToolChip
                            key={item.key}
                            label={item.label}
                            icon={item.icon}
                            tone={group.tone}
                            active={section === item.key}
                            onPress={() => setSection(item.key)}
                          />
                        ))}
                      </View>
                    </View>
                  </PremiumCard>
                  {activeGroup ? <View style={s.inlineToolBranch}>{activeTool}</View> : null}
                </React.Fragment>
              );
            })}
          </View>

          <DutySyncAdBanner placement="default" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ToolCard({ title, subtitle, icon, children, tone = 'coral' }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  const palette = toolTonePalette[tone as ToolTone] || toolTonePalette.coral;
  return (
    <PremiumCard>
      <View style={s.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{title}</Text>
          {subtitle ? <Text style={s.cardSub}>{subtitle}</Text> : null}
        </View>
        <View style={[s.headerVisual, { backgroundColor: appearance.color(palette.soft, tone === 'sage' ? 'successSoft' : tone === 'amber' ? 'warningSoft' : tone === 'purple' ? 'violetSoft' : tone === 'blue' ? 'infoSoft' : 'accentSoft') }]}>
          <View style={[s.headerVisualDotLarge, { backgroundColor: appearance.color(palette.accent, tone === 'sage' ? 'success' : tone === 'amber' ? 'warning' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'accent') }]} />
          <View style={[s.headerVisualDotSmall, { backgroundColor: appearance.color(palette.accent, tone === 'sage' ? 'success' : tone === 'amber' ? 'warning' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'accent') }]} />
          <View style={s.headerVisualIcon}>
            <Ionicons name={icon} size={22} color={appearance.color(palette.accent, tone === 'sage' ? 'success' : tone === 'amber' ? 'warning' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'accent')} />
          </View>
        </View>
      </View>
      {children}
    </PremiumCard>
  );
}

function ToolChip({ label, icon, tone = 'coral', active, onPress }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  const palette = toolTonePalette[tone as ToolTone] || toolTonePalette.coral;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.86}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={[
        s.toolChip,
        !active && { backgroundColor: appearance.color(palette.soft, tone === 'sage' ? 'successSoft' : tone === 'amber' ? 'warningSoft' : tone === 'purple' ? 'violetSoft' : tone === 'blue' ? 'infoSoft' : 'accentSoft'), borderColor: appearance.color(`${palette.accent}22`, 'border') },
        active && s.toolChipActive,
      ]}
    >
      <Ionicons name={icon} size={16} color={active ? '#fff' : appearance.color(palette.accent, tone === 'sage' ? 'success' : tone === 'amber' ? 'warning' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'accent')} />
      <Text style={[s.toolChipText, active && s.toolChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

const clinicalTonePalette: Record<ClinicalTone, { accent: string; soft: string }> = {
  info: { accent: colors.blue, soft: colors.blueSoft },
  positive: { accent: colors.sage, soft: colors.sageSoft },
  caution: { accent: colors.coral, soft: colors.coralSoft },
  neutral: { accent: colors.mutedText, soft: colors.cream2 },
};

function ClinicalStatus({ interpretation }: { interpretation: { title: string; body: string; tone: ClinicalTone } }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  const palette = clinicalTonePalette[interpretation.tone];
  return (
    <View style={[s.statusStrip, { backgroundColor: appearance.color(palette.soft, interpretation.tone === 'positive' ? 'successSoft' : interpretation.tone === 'caution' ? 'warningSoft' : interpretation.tone === 'neutral' ? 'elevated' : 'infoSoft') }]}>
      <Ionicons
        name={interpretation.tone === 'caution'
          ? 'alert-circle-outline'
          : interpretation.tone === 'positive'
            ? 'checkmark-circle-outline'
            : interpretation.tone === 'neutral'
              ? 'ellipse-outline'
              : 'information-circle-outline'}
        size={17}
        color={appearance.color(palette.accent, interpretation.tone === 'positive' ? 'success' : interpretation.tone === 'caution' ? 'warning' : interpretation.tone === 'neutral' ? 'secondary' : 'info')}
      />
      <Text style={[s.statusText, { color: appearance.color(palette.accent, interpretation.tone === 'positive' ? 'success' : interpretation.tone === 'caution' ? 'warning' : interpretation.tone === 'neutral' ? 'secondary' : 'info') }]}>{interpretation.title}</Text>
    </View>
  );
}

function SafetyStrip({ text }: { text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  return (
    <View style={s.safetyStrip}>
      <Ionicons name="shield-outline" size={17} color={appearance.color(colors.navy, 'text')} />
      <Text style={s.safetyText}>{text}</Text>
    </View>
  );
}

function SmallChip({ label, active, onPress }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.86} style={[s.smallChip, active && s.smallChipActive]}>
      <Text style={[s.smallChipText, active && s.smallChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Segmented({ value, onChange, options }: { value: any; onChange: (value: any) => void; options: Array<{ value: any; label: string }> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  return (
    <View style={s.segmentRow}>
      {options.map((option) => (
        <SmallChip key={String(option.value)} label={option.label} active={value === option.value} onPress={() => onChange(option.value)} />
      ))}
    </View>
  );
}

function ToolInput({ label, suffix, value, onChangeText, integer }: { label: string; suffix?: string; value: string; onChangeText: (value: string) => void; integer?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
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
          placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
          style={s.input}
        />
        {!!suffix && <Text style={s.suffix}>{suffix}</Text>}
      </View>
    </View>
  );
}

function ResultGrid({ rows }: { rows: Array<[string, string]> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
  return (
    <TouchableOpacity style={[s.actionBtn, disabled && { opacity: 0.6 }]} onPress={onPress} disabled={disabled} activeOpacity={0.88}>
      <Text style={s.actionText}>{label}</Text>
    </TouchableOpacity>
  );
}

function CurrencyStrip({ selected, onSelect }: { selected: string; onSelect: (currency: string) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.helpfulTools);
  const s = appearance.styles;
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
  if ([
    'ibw', 'rr', 'tidal', 'driving', 'cstat', 'cdyn', 'ino', 'rox', 'pf', 'aa', 'oi', 'cao2', 'oxygen', 'ag', 'ispred', 'medication', 'date', 'currency',
  ].includes(v)) return v as HelpfulSection;
  if (v === 'driving-pressure') return 'driving';
  if (v === 'static-compliance' || v === 'static') return 'cstat';
  if (v === 'dynamic-compliance' || v === 'dynamic') return 'cdyn';
  if (v === 'pf-ratio' || v === 'p/f' || v === 'pao2-fio2' || v === 'pao2/fio2') return 'pf';
  if (v === 'anion-gap' || v === 'anion') return 'ag';
  if (v === 'predicted-is' || v === 'incentive-spirometry' || v === 'predicted-incentive-spirometry' || v === 'pefr' || v === 'predicted-pefr' || v === 'is-pefr' || v === 'predicted-is-pefr') return 'ispred';
  if (v === 'a-a' || v === 'aa-gradient' || v === 'a-a-gradient') return 'aa';
  if (v === 'oxygenation-index') return 'oi';
  if (v === 'oxygen-content' || v === 'o2-content' || v === 'cao₂') return 'cao2';
  if (v === 'nitric-oxide' || v === 'inhaled-no') return 'ino';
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

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  toolGroups: { gap: 12 },
  inlineToolBranch: { gap: 12, marginTop: -2, marginBottom: 2 },
  toolGroupPanel: { borderRadius: 20, padding: 12, borderWidth: 1, borderColor: 'rgba(16,33,61,0.055)' },
  toolGroupHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toolGroupIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  toolGroupTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  toolGroupCount: { minWidth: 28, height: 28, paddingHorizontal: 8, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  toolGroupCountText: { fontSize: 11.5, fontWeight: '900' },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 10 },
  toolChip: { flexGrow: 1, flexBasis: '47%', minWidth: 132, minHeight: 50, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  toolChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  toolChipText: { color: colors.text, fontSize: 12.25, fontWeight: '900', lineHeight: 16, flexShrink: 1, textAlign: 'center' },
  toolChipTextActive: { color: '#fff' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 10 },
  headerVisual: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  headerVisualDotLarge: { position: 'absolute', width: 28, height: 28, borderRadius: 14, opacity: 0.10, right: -4, top: -5 },
  headerVisualDotSmall: { position: 'absolute', width: 11, height: 11, borderRadius: 6, opacity: 0.18, left: 7, bottom: 7 },
  headerVisualIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.76)', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: 3 },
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
  validationText: { color: colors.coral, fontSize: 12, fontWeight: '900', lineHeight: 17, marginTop: 8 },
  pickBtn: { minHeight: 50, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  pickBtnText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  threeCol: { flexDirection: 'row', gap: 8 },
  statusStrip: { minHeight: 42, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { flex: 1, fontSize: 12.5, fontWeight: '900', lineHeight: 17 },
  safetyStrip: { minHeight: 42, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.cream2, borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)' },
  safetyText: { flex: 1, color: colors.navy, fontSize: 12.5, fontWeight: '900', lineHeight: 17 },
  actionBtn: { minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 6 },
  swapBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.blueSoft },
  swapText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  currencyStrip: { gap: 8, paddingVertical: 6, paddingRight: 8 },
});
