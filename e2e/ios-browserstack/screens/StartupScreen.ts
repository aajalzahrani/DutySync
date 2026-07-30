import { BaseScreen } from './BaseScreen.js';
import { textExists } from '../support/selectors.js';

export class StartupScreen extends BaseScreen {
  async reachLogin(): Promise<'onboarding' | 'login'> {
    const surface = await this.waitForAny(['Skip', 'Sign In']);
    if (surface === 'Skip') {
      await this.tap('Skip');
      await this.waitForAny(['Sign In']);
      return 'onboarding';
    }
    return 'login';
  }

  async isOnboardingVisible(): Promise<boolean> {
    return textExists('Skip');
  }
}
