import { Given, When, Then } from '@cucumber/cucumber';
import { expect } from 'chai';
import { UIWorld } from '../support/world';

Given('I set the browser viewport to {int} by {int}', async function (this: UIWorld, width: number, height: number) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  await this.page.setViewportSize({ width, height });
});

Then('the mobile hamburger toggle should be visible', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const toggle = this.page.getByTestId('menu-hamburger-toggle');
  await toggle.waitFor({ state: 'visible', timeout: 15000 });
  expect(await toggle.isVisible()).to.be.true;
});

Then('the mobile hamburger toggle should be hidden', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const toggle = this.page.getByTestId('menu-hamburger-toggle');
  await toggle.waitFor({ state: 'hidden', timeout: 15000 });
  expect(await toggle.isVisible()).to.be.false;
});

Then('the application title {string} should stay inside the menu bar header', async function (this: UIWorld, expectedTitle: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const menuBar = this.page.getByTestId('menu-bar');
  const appTitle = this.page.getByTestId('app-title');

  await menuBar.waitFor({ state: 'visible', timeout: 15000 });
  await appTitle.waitFor({ state: 'visible', timeout: 15000 });

  expect((await appTitle.innerText()).trim()).to.equal(expectedTitle);

  const barBox = await menuBar.boundingBox();
  const titleBox = await appTitle.boundingBox();
  expect(barBox).to.not.be.null;
  expect(titleBox).to.not.be.null;

  if (barBox && titleBox) {
    expect(titleBox.x).to.be.at.least(barBox.x);
    expect(titleBox.y).to.be.at.least(barBox.y);
    expect(titleBox.x + titleBox.width).to.be.at.most(barBox.x + barBox.width + 1);
    expect(titleBox.y + titleBox.height).to.be.at.most(barBox.y + barBox.height + 1);
  }
});

When('I click the mobile hamburger toggle', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const toggle = this.page.getByTestId('menu-hamburger-toggle');
  await toggle.waitFor({ state: 'visible', timeout: 15000 });
  await toggle.click();
});

Then('the mobile menu drawer should be open', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  await drawer.waitFor({ state: 'visible', timeout: 15000 });
  expect(await drawer.isVisible()).to.be.true;
});

Then('the mobile menu drawer should be closed', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  await drawer.waitFor({ state: 'hidden', timeout: 15000 });
  expect(await drawer.isVisible()).to.be.false;
});

Then('the logout button should be inside the mobile menu drawer', async function (this: UIWorld) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const logoutBtn = drawer.getByTestId('btn-logout');
  await logoutBtn.waitFor({ state: 'visible', timeout: 15000 });
  expect(await logoutBtn.isVisible()).to.be.true;
});

When('I click the mobile menu group {string}', async function (this: UIWorld, groupLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const groupBtn = drawer.getByTestId(`menu-${groupLabel}`);
  await groupBtn.waitFor({ state: 'visible', timeout: 15000 });
  await groupBtn.click();
});

Then('the mobile menu group {string} should be expanded', async function (this: UIWorld, groupLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const groupBtn = drawer.getByTestId(`menu-${groupLabel}`);
  await groupBtn.waitFor({ state: 'visible', timeout: 15000 });
  await this.page.waitForFunction(
    (el) => el?.getAttribute('aria-expanded') === 'true',
    await groupBtn.elementHandle(),
    { timeout: 10000 }
  );
  expect(await groupBtn.getAttribute('aria-expanded')).to.equal('true');
});

Then('the mobile menu group {string} should be collapsed', async function (this: UIWorld, groupLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const groupBtn = drawer.getByTestId(`menu-${groupLabel}`);
  await groupBtn.waitFor({ state: 'visible', timeout: 15000 });
  await this.page.waitForFunction(
    (el) => el?.getAttribute('aria-expanded') === 'false',
    await groupBtn.elementHandle(),
    { timeout: 10000 }
  );
  expect(await groupBtn.getAttribute('aria-expanded')).to.equal('false');
});

Then('the mobile menu item {string} should be visible', async function (this: UIWorld, itemLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const item = drawer.getByTestId(`menu-item-${itemLabel}`);
  await item.waitFor({ state: 'visible', timeout: 15000 });
  expect(await item.isVisible()).to.be.true;
});

When('I click the mobile menu item {string}', async function (this: UIWorld, itemLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const item = drawer.getByTestId(`menu-item-${itemLabel}`);
  await item.waitFor({ state: 'visible', timeout: 15000 });
  await item.click();
});

When('I click the single mobile menu link {string}', async function (this: UIWorld, linkLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const drawer = this.page.getByTestId('mobile-menu-drawer');
  const link = drawer.getByTestId(`menu-${linkLabel}`);
  await link.waitFor({ state: 'visible', timeout: 15000 });
  await link.click();
});

Then('the URL should contain {string}', async function (this: UIWorld, pathFragment: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  await this.page.waitForURL((url) => url.pathname.includes(pathFragment), { timeout: 15000 });
  expect(this.page.url()).to.include(pathFragment);
});

Then('the desktop menu {string} should be visible', async function (this: UIWorld, menuLabel: string) {
  if (!this.page) throw new Error('Playwright page is not initialized');
  const desktopMenu = this.page.locator('.menu-items-desktop').getByTestId(`menu-${menuLabel}`);
  await desktopMenu.waitFor({ state: 'visible', timeout: 15000 });
  expect(await desktopMenu.isVisible()).to.be.true;
});
