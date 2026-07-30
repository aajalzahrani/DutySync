import { browser } from '@wdio/globals';
import { BaseScreen } from './BaseScreen.js';
import { inputByPlaceholder, textElement } from '../support/selectors.js';

export class LoginScreen extends BaseScreen {
  async assertVersion(): Promise<void> {
    const source = await browser.getPageSource();
    if (!source.includes('1.28.84') || !source.includes('134')) {
      throw new Error('Login source does not expose version 1.28.84 and build 134.');
    }
  }

  async openActivation(): Promise<void> {
    await this.tap('First time login?');
    await this.waitForAny(['Activate Account']);
  }

  async verifyLeadingZeroInput(): Promise<void> {
    const field = await inputByPlaceholder('Employee ID');
    await field.setValue('001306');
    const preserved = await browser.$('-ios predicate string:type == "XCUIElementTypeTextField" AND value == "001306"');
    if (!(await preserved.waitForExist({ timeout: 10_000 }).catch(() => false))) {
      throw new Error('Employee ID 001306 was not preserved in the native accessibility tree.');
    }
  }

  async verifyMultiFieldKeyboard(): Promise<void> {
    const email = await inputByPlaceholder('Work Email');
    await email.setValue('synthetic.ios.audit@example.invalid');
    const password = await inputByPlaceholder('New Password', true);
    await password.setValue('Synthetic-Only-123!');
    const confirm = await inputByPlaceholder('Confirm New Password', true);
    await confirm.scrollIntoView();
    await confirm.click();
    await confirm.setValue('Synthetic-Only-123!');
    if (!(await browser.isKeyboardShown())) {
      throw new Error('iOS keyboard was not visible for the lowest form field.');
    }
    const secureFields = await browser.$$('XCUIElementTypeSecureTextField') as unknown as WebdriverIO.Element[];
    const lowestField = secureFields[secureFields.length - 1];
    if (!lowestField || !(await lowestField.isDisplayed())) {
      throw new Error('Lowest form field was obscured while the keyboard was visible.');
    }
    await browser.hideKeyboard().catch(() => undefined);
  }

  async goBack(): Promise<void> {
    await this.tap('Go back');
    await this.waitForAny(['Sign In']);
  }

  async openRequestAccess(): Promise<void> {
    await this.tap('Request Access');
    await this.waitForAny(['Full name']);
  }

  async verifyMixedScriptInput(): Promise<void> {
    const field = await inputByPlaceholder('Full name');
    const sample = 'مستخدم Demo 001306';
    await field.setValue(sample);
    const source = await browser.getPageSource();
    if (!source.includes(sample)) {
      throw new Error('Mixed-script input was not preserved in the native accessibility tree.');
    }
    await browser.hideKeyboard().catch(() => undefined);
  }

  async closeRequestAccess(): Promise<void> {
    await this.tap('Go back');
    await this.waitForAny(['Sign In']);
  }

  async enterDemo(): Promise<void> {
    await this.tap('Explore Demo');
    await this.waitForAny(['Home']);
  }

  async enterLive(email: string, password: string): Promise<void> {
    const emailField = await inputByPlaceholder('Username or Work Email');
    await emailField.setValue(email);
    const passwordField = await inputByPlaceholder('Password', true);
    await passwordField.setValue(password);
    await browser.hideKeyboard().catch(() => undefined);
    await this.tap('Sign In');
    await this.waitForAny(['Home']);
  }
}
