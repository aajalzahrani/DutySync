import { $, browser } from '@wdio/globals';

function predicateLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export async function textElement(text: string, timeout = 15_000) {
  const escaped = predicateLiteral(text);
  const selector = [
    '-ios predicate string:visible == 1 AND (',
    `name == "${escaped}" OR label == "${escaped}" OR value == "${escaped}" OR `,
    `name CONTAINS "${escaped}" OR label CONTAINS "${escaped}" OR value CONTAINS "${escaped}")`,
  ].join('');
  const element = await $(selector);

  if (await element.waitForDisplayed({ timeout, interval: 250 }).catch(() => false)) {
    return element;
  }

  throw new Error(`Visible or accessible element not found: ${text}`);
}

export async function textExists(text: string, timeout = 3_000): Promise<boolean> {
  return textElement(text, timeout).then(() => true).catch(() => false);
}

export async function tapText(text: string, timeout = 15_000): Promise<void> {
  const escaped = predicateLiteral(text);
  const exactSelector = [
    '-ios predicate string:visible == 1 AND (',
    `name == "${escaped}" OR label == "${escaped}" OR value == "${escaped}")`,
  ].join('');
  const exact = await $(exactSelector);
  if (await exact.isDisplayed().catch(() => false)) {
    const elementType = await exact.getAttribute('type').catch(() => '');
    if (elementType === 'XCUIElementTypeButton') {
      await exact.click();
    } else {
      const location = await exact.getLocation();
      const size = await exact.getSize();
      await browser.execute('mobile: tap', {
        x: Math.round(location.x + (size.width / 2)),
        y: Math.round(location.y + (size.height / 2)),
      });
    }
    return;
  }

  const buttonSelector = [
    '-ios predicate string:type == "XCUIElementTypeButton" AND visible == 1 AND (',
    `name CONTAINS "${escaped}" OR label CONTAINS "${escaped}" OR value CONTAINS "${escaped}")`,
  ].join('');
  const button = await $(buttonSelector);
  const element = await button.isDisplayed().catch(() => false)
    ? button
    : await textElement(text, timeout);
  await element.click();
}

export async function tapTopRightHeaderAction(): Promise<void> {
  const size = await browser.getWindowSize();
  await browser.execute('mobile: tap', {
    x: Math.round(size.width - 44),
    y: 105,
  });
}

export async function inputByPlaceholder(placeholder: string, secure = false) {
  const escaped = predicateLiteral(placeholder);
  const type = secure ? 'XCUIElementTypeSecureTextField' : 'XCUIElementTypeTextField';
  const selector = `-ios predicate string:type == "${type}" AND visible == 1 AND (value == "${escaped}" OR name == "${escaped}" OR label == "${escaped}")`;
  const element = await $(selector);
  await element.waitForDisplayed({ timeout: 15_000 });
  return element;
}
