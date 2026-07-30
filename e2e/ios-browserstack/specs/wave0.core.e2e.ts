import { browser, expect } from '@wdio/globals';
import { IOS_DEVICE_MATRIX } from '../config/devices.js';
import { LoginScreen } from '../screens/LoginScreen.js';
import { MainTabsScreen } from '../screens/MainTabsScreen.js';
import { StartupScreen } from '../screens/StartupScreen.js';
import { textExists } from '../support/selectors.js';

const startup = new StartupScreen();
const login = new LoginScreen();
const tabs = new MainTabsScreen();

function currentDevice() {
  const capabilities = browser.capabilities as Record<string, unknown>;
  const options = (capabilities['bstack:options'] || {}) as Record<string, unknown>;
  const name = String(options.deviceName || capabilities['appium:deviceName'] || '');
  return IOS_DEVICE_MATRIX.find((device) => device.deviceName === name) || IOS_DEVICE_MATRIX[0];
}

describe('DutySync iOS BrowserStack Wave 0', () => {
  it('[W0-001] starts from a clean install surface', async () => {
    const surface = await startup.waitForAny(['Skip', 'Sign In']);
    await expect(['Skip', 'Sign In']).toContain(surface);
  });

  it('[W0-002] completes onboarding and reaches login', async () => {
    await startup.reachLogin();
    await expect(await textExists('Sign In')).toBe(true);
  });

  it('[W0-005] shows app version 1.28.84 and build 134', async () => {
    await login.assertVersion();
  });

  it('[W0-020] preserves employee ID 001306 as a string', async () => {
    await login.openActivation();
    try {
      await login.verifyLeadingZeroInput();
    } finally {
      await browser.hideKeyboard().catch(() => undefined);
      await login.goBack();
    }
  });

  it('[W0-008] keeps the lowest multi-field form input visible with keyboard', async () => {
    await login.openActivation();
    try {
      await login.verifyMultiFieldKeyboard();
    } finally {
      await browser.hideKeyboard().catch(() => undefined);
      await login.goBack();
    }
  });

  it('[W0-019] preserves Arabic and mixed-script input', async () => {
    await login.openRequestAccess();
    try {
      await login.verifyMixedScriptInput();
    } finally {
      await browser.hideKeyboard().catch(() => undefined);
      await login.closeRequestAccess();
    }
  });

  it('[W0-003] enters the app with the synthetic Demo account', async () => {
    await login.enterDemo();
  });

  it('[W0-006] renders and traverses primary tabs within iOS insets', async () => {
    await tabs.verifyTabs();
    await tabs.traverseTabs();
    await tabs.verifyProfileVersion();
  });

  it('[W0-017] survives background and resume', async () => {
    await browser.execute('mobile: pressButton', { name: 'home' });
    await browser.pause(3_000);
    await browser.activateApp('com.aajalzahrani.dutysyncios');
    await startup.waitForAny(['Home', 'Profile', 'App Version']);
  });

  it('[W0-021] opens, searches, selects, and closes EmployeeSearchPicker', async () => {
    await tabs.openEmployeeSelector();
    await tabs.searchSelectAndCloseEmployee();
  });

  it('[W0-022] exposes and executes the employee selector close control', async () => {
    await tabs.verifyEmployeeSelectorCloseContract();
  });

  it('[W0-024] exercises the configured camera permission decision', async () => {
    await tabs.openRespiratoryScanner();
    const decision = currentDevice().cameraPermissionDecision;
    const alertAppeared = await browser.waitUntil(
      () => browser.isAlertOpen().catch(() => false),
      { timeout: 15_000, interval: 500 },
    ).catch(() => false);

    if (alertAppeared) {
      if (decision === 'allow') await browser.acceptAlert();
      else await browser.dismissAlert();
    }

    if (decision === 'allow') {
      await tabs.waitForAny(['Scan Device Identifier', 'Camera permission needed']);
    } else {
      await tabs.waitForAny(['Camera permission needed', 'Scan']);
    }
  });

  it('[W0-004] logs out and prevents authenticated back navigation', async () => {
    await tabs.returnToMainTabs();
    await tabs.logout();
    await browser.back().catch(() => undefined);
    await expect(await textExists('Sign In')).toBe(true);
  });
});
