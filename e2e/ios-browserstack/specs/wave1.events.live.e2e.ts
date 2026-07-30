import { requiredEnvironment } from '../support/environment.js';
import { EventsScreen } from '../screens/EventsScreen.js';
import { LoginScreen } from '../screens/LoginScreen.js';
import { StartupScreen } from '../screens/StartupScreen.js';

const startup = new StartupScreen();
const login = new LoginScreen();
const events = new EventsScreen();

describe('DutySync iOS real Events acceptance', () => {
  it('[W1-EVENTS-001] signs in to the real app with the dedicated test account', async () => {
    await startup.reachLogin();
    await login.enterLive(
      requiredEnvironment('DUTYSYNC_TEST_EMAIL'),
      requiredEnvironment('DUTYSYNC_TEST_PASSWORD'),
    );
  });

  it('[W1-EVENTS-002] operates the real Event filters', async () => {
    await events.open();
    await events.verifyFilters();
  });

  it('[W1-EVENTS-003] operates New Event Back, Next, and Close without submitting', async () => {
    await events.verifyNewEventFooter();
  });

  it('[W1-EVENTS-004] opens a real Event and exercises an action confirmation without changing data', async () => {
    await events.openFirstLoadedEvent();
    await events.verifyActionConfirmationWithoutMutation();
    await events.closeDetails();
  });
});
