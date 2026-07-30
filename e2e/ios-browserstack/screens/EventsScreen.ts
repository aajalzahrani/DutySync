import { $, browser } from '@wdio/globals';
import { BaseScreen } from './BaseScreen.js';
import { textElement, textExists } from '../support/selectors.js';

export class EventsScreen extends BaseScreen {
  async open(): Promise<void> {
    await this.tap('Events, tab');
    await this.waitForAny(['Shift Events']);
  }

  async verifyFilters(): Promise<void> {
    await this.tap('Filters');
    await this.waitForAny(['Event filters']);
    await this.tap('All Leave');
    await this.tap('Apply Filters');
    await this.waitForAny(['Shift Events']);

    await this.tap('Filters');
    await this.waitForAny(['Event filters']);
    await this.tap('Clear All');
    await this.tap('Apply Filters');
    await this.waitForAny(['Shift Events']);
  }

  async verifyNewEventFooter(): Promise<void> {
    await this.tap('New Event');
    await this.waitForAny(['New Shift Event']);
    await this.tap('Next');
    await this.waitForAny(['Start date']);
    await this.tap('Back');
    await this.waitForAny(['Sick Leave']);
    await this.tap('Close event form');
    if (await textExists('Discard event?', 1_500)) {
      await this.tap('Discard');
    }
    await this.waitForAny(['Shift Events']);
  }

  async openFirstLoadedEvent(): Promise<void> {
    for (const range of ['This Month', 'Previous 30 Days', 'Next 30 Days']) {
      await this.tap(range);
      await browser.pause(1_500);
      const event = await $('-ios predicate string:type == "XCUIElementTypeButton" AND visible == 1 AND (label CONTAINS " for " AND label CONTAINS " to ")');
      if (await event.isDisplayed().catch(() => false)) {
        await event.click();
        await this.waitForAny(['Timeline']);
        return;
      }
    }
    throw new Error('No real Event card was available in the tested production date ranges.');
  }

  async verifyActionConfirmationWithoutMutation(): Promise<void> {
    const candidates = ['LM Approve', 'Approve', 'LM Reject', 'Reject', 'Cancel Event'];
    for (const label of candidates) {
      if (!(await textExists(label, 1_000))) continue;
      const action = await textElement(label);
      await action.click();
      await this.waitForAny(['Confirm']);
      await this.tap('Back from Event confirmation');
      if (await textExists('Confirm', 1_000)) {
        throw new Error(`Event ${label} confirmation did not close after Back.`);
      }
      return;
    }
    throw new Error('The real test account has no actionable Event; action-button coverage was not performed.');
  }

  async closeDetails(): Promise<void> {
    await this.tap('Close Event details');
    await this.waitForAny(['Shift Events']);
  }
}
