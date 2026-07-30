import { browser } from '@wdio/globals';
import { tapText, textExists } from '../support/selectors.js';

export class BaseScreen {
  async waitForAny(texts: string[], timeout = 30_000): Promise<string> {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      for (const text of texts) {
        if (await textExists(text, 800)) return text;
      }
      await browser.pause(500);
    }
    throw new Error(`None of the expected surfaces appeared: ${texts.join(', ')}`);
  }

  async tap(text: string): Promise<void> {
    await tapText(text);
  }
}
