import { test, expect } from '../../src/fixtures/fixtures';
import { validUser, invalidUsers } from '../../src/data/users';
import { allure } from 'allure-playwright';

/**
 * Login Test Suite — Checkster UAT
 *
 * Covers:
 *  ✅ Positive: valid credentials → dashboard redirect
 *  ❌ Negative: wrong password
 *  ❌ Negative: non-existent email
 *  ❌ Negative: empty fields (form validation)
 */
test.describe('Login', () => {
  // Allure suite metadata applied to all tests in this describe block
  test.beforeEach(async () => {
    await allure.epic('Authentication');
    await allure.feature('Login');
  });

  // ─── Positive Tests ─────────────────────────────────────────────────────────

  test.describe('Positive Scenarios', () => {
    test('TC-LOGIN-001: Valid credentials should redirect to the dashboard', async ({
      loginPage,
      page,
    }, testInfo) => {
      await allure.story('Successful Login');
      await allure.severity('critical');
      await allure.description(
        'A registered user with valid credentials should be able to log in ' +
          'and be redirected to the /dashboard/home page.'
      );

      // Step 1 — Verify the login page is loaded
      await allure.step('Step 1: Verify login page is displayed', async () => {
        await loginPage.assertOnLoginPage();
        expect(await loginPage.getCurrentUrl()).toContain('uat.checkster.app');
      });

      // Step 2 — Fill in valid credentials
      await allure.step('Step 2: Enter valid email and password', async () => {
        await loginPage.fillEmail(validUser.email);
        await loginPage.fillPassword(validUser.password);
      });

      // Step 3 — Submit the login form
      await allure.step('Step 3: Click the Log in button', async () => {
        await loginPage.clickLoginButton();
      });

      // Step 4 — Assert successful redirect and authenticated state
      await allure.step('Step 4: Verify redirect to dashboard', async () => {
        await loginPage.assertLoggedIn();
        const url = await loginPage.getCurrentUrl();
        expect(url).toContain('/dashboard');
      });

      // Attach post-login screenshot to the Allure report
      const screenshot = await loginPage.takeScreenshot('TC-LOGIN-001-post-login');
      await testInfo.attach('Post Login Screenshot', { body: screenshot, contentType: 'image/png' });
    });
  });

  // ─── Negative Tests ─────────────────────────────────────────────────────────

  test.describe('Negative Scenarios', () => {
    test('TC-LOGIN-002: Wrong password should show an error alert', async ({
      loginPage,
    }, testInfo) => {
      await allure.story('Failed Login');
      await allure.severity('critical');
      await allure.description(
        'A correct email with an incorrect password should display an error ' +
          'alert and keep the user on the login page.'
      );

      await allure.step('Step 1: Enter correct email and wrong password', async () => {
        await loginPage.loginExpectingFailure(invalidUsers.wrongPassword);
      });

      await allure.step('Step 2: Verify error alert is displayed', async () => {
        await loginPage.assertErrorVisible();
        const message = await loginPage.getErrorMessage();
        expect(message).toBeTruthy();
        console.log(`Error message received: ${message}`);
      });

      await allure.step('Step 3: Verify user remains on login page', async () => {
        await loginPage.assertOnLoginPage();
        expect(await loginPage.isLoggedIn()).toBe(false);
      });

      const screenshot = await loginPage.takeScreenshot('TC-LOGIN-002-error-state');
      await testInfo.attach('Error State Screenshot', { body: screenshot, contentType: 'image/png' });
    });

    test('TC-LOGIN-003: Non-existent email should show an error alert', async ({
      loginPage,
    }, testInfo) => {
      await allure.story('Failed Login');
      await allure.severity('normal');
      await allure.description(
        'An email address that is not registered in the system should display ' +
          'an error alert indicating an invalid login attempt.'
      );

      await allure.step('Step 1: Enter non-existent email and a password', async () => {
        await loginPage.loginExpectingFailure(invalidUsers.wrongEmail);
      });

      await allure.step('Step 2: Verify error alert is displayed', async () => {
        await loginPage.assertErrorVisible();
      });

      await allure.step('Step 3: Verify user stays on login page', async () => {
        expect(await loginPage.isLoggedIn()).toBe(false);
      });

      const screenshot = await loginPage.takeScreenshot('TC-LOGIN-003-invalid-email');
      await testInfo.attach('Error State Screenshot', { body: screenshot, contentType: 'image/png' });
    });

    test('TC-LOGIN-004: Empty credentials should not proceed past login page', async ({
      loginPage,
    }, testInfo) => {
      await allure.story('Form Validation');
      await allure.severity('minor');
      await allure.description(
        'Clicking Log in with empty email and password fields should either ' +
          'show a validation error or remain on the login page.'
      );

      await allure.step('Step 1: Click Log in without entering credentials', async () => {
        await loginPage.clickLoginButtonWithoutNavigation();
        // Allow brief time for any validation UI to appear
        await loginPage.waitForTimeout(2000);
      });

      await allure.step('Step 2: Verify user has not been logged in', async () => {
        expect(await loginPage.isLoggedIn()).toBe(false);
      });

      const screenshot = await loginPage.takeScreenshot('TC-LOGIN-004-empty-fields');
      await testInfo.attach('Empty Fields Screenshot', { body: screenshot, contentType: 'image/png' });
    });

    test('TC-LOGIN-005: Invalid email format should show validation or login error', async ({
      loginPage,
    }, testInfo) => {
      await allure.story('Form Validation');
      await allure.severity('normal');
      await allure.description(
        'Submitting a malformed email address should prevent successful login ' +
          'and keep the user on the login page with validation or error feedback.'
      );

      await allure.step('Step 1: Enter invalid email format and valid password', async () => {
        await loginPage.loginExpectingFailure(invalidUsers.invalidEmailFormat);
      });

      await allure.step('Step 2: Verify user is not authenticated', async () => {
        expect(await loginPage.isLoggedIn()).toBe(false);
      });

      await allure.step('Step 3: Verify login page is still visible', async () => {
        await loginPage.assertOnLoginPage();
      });

      const screenshot = await loginPage.takeScreenshot('TC-LOGIN-005-invalid-email-format');
      await testInfo.attach('Invalid Email Format Screenshot', {
        body: screenshot,
        contentType: 'image/png',
      });
    });
  });
});
