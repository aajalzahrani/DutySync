import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  FLOATING_TAB_BAR_GAP,
  FLOATING_TAB_BAR_HEIGHT,
  RESPONSIVE_FONT_SCALES,
  RESPONSIVE_PHONE_WIDTHS,
  getBalancedGridItemWidth,
  getFloatingTabBarLayout,
  getResponsiveColumnCount,
  getTabScreenContentBottomPadding,
  scaledReadableWidth,
} from '../app/layout/responsiveLayout';

const root = path.resolve(process.cwd());
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('required phone-width and font-scale matrices are complete', () => {
  assert.deepEqual([...RESPONSIVE_PHONE_WIDTHS], [320, 340, 360, 375, 390, 393, 402, 414, 430, 440]);
  assert.deepEqual([...RESPONSIVE_FONT_SCALES], [1, 1.15, 1.3]);
});

test('responsive columns never overflow across the full matrix', () => {
  const viewportMatrix = [...RESPONSIVE_PHONE_WIDTHS, 330, 350, 370, 380, 400, 420];
  const profiles = [
    { minItemWidth: 92, maxColumns: 3, itemCount: 6, gap: 10 },
    { minItemWidth: 112, maxColumns: 3, itemCount: 6, gap: 10 },
    { minItemWidth: 130, maxColumns: 2, itemCount: 5, gap: 10 },
    { minItemWidth: 150, maxColumns: 2, itemCount: 5, gap: 12 },
  ];
  for (const viewportWidth of viewportMatrix) {
    const containerWidth = viewportWidth - 36;
    for (const fontScale of RESPONSIVE_FONT_SCALES) {
      for (const profile of profiles) {
        const columns = getResponsiveColumnCount({ containerWidth, fontScale, ...profile });
        const itemWidth = getBalancedGridItemWidth({
          containerWidth,
          gap: profile.gap,
          columns,
          itemCount: profile.itemCount,
          index: 0,
        });
        const rowWidth = (itemWidth * columns) + (profile.gap * (columns - 1));
        assert.ok(rowWidth <= containerWidth + 0.001, `${viewportWidth}/${fontScale}/${profile.minItemWidth}`);
        if (columns > 1) assert.ok(itemWidth >= scaledReadableWidth(profile.minItemWidth, fontScale) - 0.001);
      }
    }
  }
});

test('odd final rows rebalance instead of leaving a half-width orphan', () => {
  const width = 360;
  const fiveItemLastRow = [3, 4].map((index) => getBalancedGridItemWidth({
    containerWidth: width,
    gap: 10,
    columns: 3,
    itemCount: 5,
    index,
  }));
  assert.deepEqual(fiveItemLastRow, [175, 175]);
  assert.equal(getBalancedGridItemWidth({ containerWidth: width, gap: 10, columns: 2, itemCount: 5, index: 4 }), 360);
});

test('floating tab bar respects bottom safe area and content clears it', () => {
  for (const viewportWidth of RESPONSIVE_PHONE_WIDTHS) {
    for (const bottomInset of [0, 16, 21, 34]) {
      const tab = getFloatingTabBarLayout({ viewportWidth, bottomInset });
      assert.equal(tab.bottom, bottomInset + FLOATING_TAB_BAR_GAP);
      assert.equal(tab.height, FLOATING_TAB_BAR_HEIGHT);
      const outsideSafeArea = getTabScreenContentBottomPadding({ bottomInset, includesBottomSafeArea: false });
      const insideSafeArea = getTabScreenContentBottomPadding({ bottomInset, includesBottomSafeArea: true });
      assert.ok(outsideSafeArea >= tab.bottom + tab.height);
      assert.ok(insideSafeArea >= FLOATING_TAB_BAR_GAP + FLOATING_TAB_BAR_HEIGHT);
    }
  }
});

test('known high-risk grids use the production adaptive-grid path', () => {
  const expectations: Record<string, string[]> = {
    'app/HomeScreen.tsx': ['<AdaptiveGrid', 'getTabScreenContentBottomPadding'],
    'app/OperationsDashboardScreen.tsx': ['<AdaptiveGrid', 'getTabScreenContentBottomPadding'],
    'app/operationsPulse/OperationsPulseContent.tsx': ['<AdaptiveGrid', 'waterfallCompact'],
    'app/EventsScreen.tsx': ['<AdaptiveGrid minItemWidth={130}'],
    'app/LoadStatsScreen.tsx': ['<AdaptiveGrid minItemWidth={134}'],
    'app/RequestAccessScreen.tsx': ['<AdaptiveGrid minItemWidth={126}'],
    'app/StaffPersonnelFileLookupScreen.tsx': ['<AdaptiveGrid minItemWidth={100}'],
    'app/StaffScheduleLookupScreen.tsx': ['<AdaptiveGrid minItemWidth={128}'],
    'app/viewAs/ViewAsSheet.tsx': ['<AdaptiveGrid minItemWidth={132}'],
  };
  for (const [file, snippets] of Object.entries(expectations)) {
    const source = read(file);
    for (const snippet of snippets) assert.ok(source.includes(snippet), `${file} missing ${snippet}`);
  }
  const pulse = read('app/operationsPulse/OperationsPulseContent.tsx');
  const profile = read('app/ProfileScreen.tsx');
  assert.equal(pulse.includes('paddingBottom: 148'), false);
  assert.ok(profile.includes('contentBottomPadding={getTabScreenContentBottomPadding'));
});

test('adaptive grid uses a non-overflowing first layout before measurement', () => {
  const source = read('app/components/AdaptiveGrid.tsx');
  assert.ok(source.includes("measuredWidth > 0"));
  assert.ok(source.includes(": '100%'"));
  assert.equal(source.includes('measuredWidth || viewportWidth'), false);
});

test('shared alert and onboarding own safe-area and overflow behavior', () => {
  const app = read('App.tsx');
  const alert = read('app/AppAlert.tsx');
  assert.ok(app.includes('useSafeAreaInsets'));
  assert.ok(app.includes('getFloatingTabBarLayout'));
  assert.ok(app.includes("<SafeAreaView style={onboarding.screen} edges={['top', 'bottom']}>"));
  assert.ok(alert.includes('<SafeAreaView'));
  assert.ok(alert.includes('<ScrollView'));
  assert.ok(alert.includes("maxHeight: '100%'"));
});

test('input-heavy screens share keyboard-aware scrolling', () => {
  for (const file of [
    'app/EducationalActivityEditorScreen.tsx',
    'app/LoadStatsScreen.tsx',
    'app/IdealSettingsScreen.tsx',
    'app/ScheduleBuilderScreen.tsx',
    'app/SchedulingEmployeeProfileEditorScreen.tsx',
    'app/SchedulingEmployeeProfilesReadinessScreen.tsx',
    'app/SchedulingOwnerWorkflowScreen.tsx',
    'app/appControl/AppControlScreen.tsx',
  ]) {
    const source = read(file);
    assert.ok(source.includes('keyboardAwareScrollProps'), `${file} does not use keyboardAwareScrollProps`);
  }
});

test('responsive behavior does not branch on device model names', () => {
  const files = [
    'App.tsx',
    'app/layout/responsiveLayout.ts',
    'app/components/AdaptiveGrid.tsx',
    'app/HomeScreen.tsx',
    'app/OperationsDashboardScreen.tsx',
    'app/operationsPulse/OperationsPulseContent.tsx',
  ];
  const forbidden = /DeviceInfo|deviceName|iPhone\s*\d|Pixel\s*\d|Galaxy\s*S\d/i;
  for (const file of files) assert.equal(forbidden.test(read(file)), false, file);
});

console.log(`\nCross-device responsive layout smoke passed: ${passed} assertions.`);
