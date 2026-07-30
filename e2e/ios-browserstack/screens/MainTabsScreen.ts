import { browser } from '@wdio/globals';
import { BaseScreen } from './BaseScreen.js';
import {
  inputByPlaceholder,
  tapTopRightHeaderAction,
  textElement,
  textExists,
} from '../support/selectors.js';

export class MainTabsScreen extends BaseScreen {
  readonly tabs = ['Home', 'Requests', 'Bookings', 'Events', 'Dashboard', 'Profile'];

  private async tapTab(tab: string): Promise<void> {
    await this.tap(`${tab}, tab`);
  }

  private async swipeBack(): Promise<void> {
    const size = await browser.getWindowSize();
    await browser
      .action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ x: 5, y: Math.round(size.height / 2) })
      .down()
      .pause(200)
      .move({ duration: 800, x: Math.round(size.width * 0.88), y: Math.round(size.height / 2) })
      .up()
      .perform();
  }

  async verifyTabs(): Promise<void> {
    for (const tab of this.tabs) {
      const element = await textElement(tab);
      await element.waitForDisplayed({ timeout: 15_000 });
    }
  }

  async traverseTabs(): Promise<void> {
    for (const tab of this.tabs) {
      await this.tapTab(tab);
      await browser.pause(600);
    }
  }

  async verifyProfileVersion(): Promise<void> {
    await this.tapTab('Profile');
    await this.waitForAny(['App Version']);
    const version = await textElement('1.28.84 (134)');
    await version.waitForDisplayed({ timeout: 15_000 });
  }

  async openEmployeeSelector(): Promise<void> {
    await this.tapTab('Requests');
    await this.waitForAny(['Shift Swap Inbox']);
    await this.tap('Shift Swap Inbox');
    await this.waitForAny(['With you', 'Waiting 2', 'Done 1']);
    await tapTopRightHeaderAction();
    await this.waitForAny(['Manual', 'Smart Shifter']);
    await this.tap('Manual');
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (await textExists('Search by employee name', 1_000)) break;
      await browser.execute('mobile: scroll', { direction: 'down' });
    }
    await this.waitForAny(['Search by employee name']);
    await this.tap('Search by employee name');
    await this.waitForAny(['Close employee selector']);
  }

  async searchSelectAndCloseEmployee(): Promise<void> {
    const input = await inputByPlaceholder('Search by employee name');
    await input.setValue('Demo Employee');
    await this.waitForAny(['Demo Employee 01']);
    await this.tap('Demo Employee 01');
    await this.waitForAny(['Demo Employee 01']);
  }

  async verifyEmployeeSelectorCloseContract(): Promise<void> {
    if (await textExists('Search by employee name', 2_000)) {
      await this.tap('Search by employee name');
      await this.waitForAny(['Close employee selector']);
    } else if (await textExists('Demo Employee 01', 2_000)) {
      await this.tap('EMPLOYEE');
      await this.waitForAny(['Close employee selector']);
    } else {
      await this.openEmployeeSelector();
    }
    const close = await textElement('Close employee selector');
    const label = await close.getAttribute('label');
    if (label !== 'Close employee selector') {
      throw new Error(`Unexpected close accessibility label: ${label}`);
    }
    await close.click();
    if (await textExists('Close employee selector', 2_000)) {
      throw new Error('Employee selector remained open after close.');
    }
  }

  async returnToMainTabs(): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (await textExists('Home, tab', 1_000)) return;
      if (await textExists('Close employee selector', 500)) {
        await this.tap('Close employee selector');
      } else if (await textExists('Go back', 500)) {
        await this.tap('Go back');
      } else {
        await this.swipeBack().catch(() => undefined);
      }
      await browser.pause(750);
    }
    throw new Error('Could not return to the primary tab navigator.');
  }

  async openRespiratoryScanner(): Promise<void> {
    await this.returnToMainTabs();
    await this.tapTab('Home');
    await this.waitForAny(['Respiratory Equipment']);
    await this.tap('Respiratory Equipment');
    await this.waitForAny(['Update Device Location']);
    await this.tap('Update Device Location');
    await this.waitForAny(['Scan']);
    await this.tap('Scan');
  }

  async logout(): Promise<void> {
    await this.returnToMainTabs();
    await this.tapTab('Profile');
    await this.waitForAny(['Log out']);
    await this.tap('Log out');
    await this.waitForAny(['Sign In']);
  }
}
